import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  CONVERSATION_ID_RE,
  decodeProtoFields,
  findLatestConversationId,
  formatModelLabel,
  isValidConversationId,
  normalizeModelSlug
} from '../lib/conversation-utils.mjs';
import {
  clampSingleLine,
  createBoundedJsonMapStore,
  createConversationJsonCache,
  createJsonConfigStore,
  createMtimeJsonStore,
  readJsonFileSafe,
  safeRealpath,
  stripControlChars,
  unwrapArgValue
} from '../lib/storage-utils.mjs';
import { DEFAULT_SETTINGS, SETTING_KEYS, sanitizeSettings } from '../lib/settings.mjs';
import {
  fetchDevToolsTargets,
  isLoopbackHttpsOrigin,
  normalizeLoopbackHttpsOrigin
} from '../lib/cdp-host.mjs';

function encodeVarint(value) {
  let v = BigInt(value);
  const bytes = [];
  while (v >= 0x80n) {
    bytes.push(Number((v & 0x7fn) | 0x80n));
    v >>= 7n;
  }
  bytes.push(Number(v));
  return Buffer.from(bytes);
}

function encodeProtoFieldVarint(fieldNum, value) {
  return Buffer.concat([encodeVarint((fieldNum << 3) | 0), encodeVarint(value)]);
}

function encodeProtoFieldBytes(fieldNum, buf) {
  return Buffer.concat([encodeVarint((fieldNum << 3) | 2), encodeVarint(buf.length), buf]);
}

test('decodeProtoFields parses nested varints/bytes and tolerates truncated or malformed payloads', () => {
  const inner = encodeProtoFieldVarint(5, 512000);
  const mid = encodeProtoFieldBytes(2, inner);
  const root = encodeProtoFieldBytes(10, mid);

  const decodedRoot = decodeProtoFields(new Uint8Array(root));
  const decodedMid = decodeProtoFields(decodedRoot.get(10)[0]);
  const decodedInner = decodeProtoFields(decodedMid.get(2)[0]);
  assert.equal(decodedInner.get(5)[0], 512000);

  // Truncated varint & oversized length-delimited field should not throw
  assert.doesNotThrow(() => decodeProtoFields(new Uint8Array([0x80, 0x80])));
  assert.doesNotThrow(() => decodeProtoFields(new Uint8Array([0x12, 0xff, 0x01, 0xaa])));
  assert.equal(decodeProtoFields(new Uint8Array([])).size, 0);
});

test('decodeProtoFields safely handles malformed, overlong, BigInt, fixed-width, and non-Uint8Array byte streams', () => {
  // Non-Uint8Array inputs return empty Map without throwing
  for (const invalid of [null, undefined, 'abc', [0x08, 0x01], new ArrayBuffer(4)]) {
    assert.equal(decodeProtoFields(invalid).size, 0);
  }

  // Zero field number stops cleanly
  assert.equal(decodeProtoFields(new Uint8Array([0x00, 0x08, 0x01])).size, 0);
  assert.equal(decodeProtoFields(new Uint8Array([0x02, 0x01, 0x41])).size, 0);

  // Overlong varint (>10 continuation bytes) for tag or value stops cleanly
  const overlongVarint = new Uint8Array([0x08, ...Array(12).fill(0x80), 0x01]);
  assert.equal(decodeProtoFields(overlongVarint).size, 0);
  assert.equal(decodeProtoFields(new Uint8Array([...Array(12).fill(0x80), 0x01])).size, 0);

  // >53-bit varint: preserved as BigInt for wire 0 value, stops cleanly for tag/length
  const bigVal = encodeProtoFieldVarint(1, (1n << 60n) + 7n);
  const bigDecoded = decodeProtoFields(new Uint8Array(bigVal));
  assert.equal(bigDecoded.get(1)[0], (1n << 60n) + 7n);

  const hugeTag = Buffer.concat([encodeVarint((1n << 56n) | 0n), encodeVarint(1)]);
  assert.equal(decodeProtoFields(new Uint8Array(hugeTag)).size, 0);

  const hugeLen = Buffer.concat([encodeVarint((1 << 3) | 2), encodeVarint(1n << 56n), Buffer.from([1, 2, 3])]);
  assert.equal(decodeProtoFields(new Uint8Array(hugeLen)).size, 0);

  // Unsupported wire types (3, 4, 6, 7) stop cleanly while keeping earlier valid fields
  const validPrefix = encodeProtoFieldVarint(1, 42);
  for (const wire of [3, 4, 6, 7]) {
    const buf = Buffer.concat([validPrefix, Buffer.from([(2 << 3) | wire, 0x01, 0x10, 0x01])]);
    const decoded = decodeProtoFields(new Uint8Array(buf));
    assert.deepEqual(decoded.get(1), [42]);
    assert.equal(decoded.has(2), false);
  }

  // Truncated fixed64 (wire 1) & fixed32 (wire 5) stop cleanly, while valid ones advance offset
  assert.equal(decodeProtoFields(new Uint8Array([0x09, 1, 2, 3])).size, 0);
  assert.equal(decodeProtoFields(new Uint8Array([0x0d, 1, 2])).size, 0);
  const fixedThenVarint = Buffer.concat([
    Buffer.from([(1 << 3) | 1, 1, 2, 3, 4, 5, 6, 7, 8]),
    Buffer.from([(2 << 3) | 5, 1, 2, 3, 4]),
    encodeProtoFieldVarint(3, 99)
  ]);
  const afterFixed = decodeProtoFields(new Uint8Array(fixedThenVarint));
  assert.deepEqual(afterFixed.get(3), [99]);

  // Truncated wire-0 value after valid tag preserves prior fields
  const truncatedTail = Buffer.concat([validPrefix, Buffer.from([0x10])]);
  assert.deepEqual(decodeProtoFields(new Uint8Array(truncatedTail)).get(1), [42]);

  // Arbitrary binary noise never throws
  assert.doesNotThrow(() => decodeProtoFields(new Uint8Array(Array(64).fill(0xff))));
  assert.doesNotThrow(() => decodeProtoFields(Uint8Array.from({ length: 64 }, (_, i) => (i * 73) & 0xff)));
});

test('normalizeModelSlug and formatModelLabel normalize and format model names', () => {
  assert.equal(normalizeModelSlug('Claude 4.5 Sonnet'), 'claude-sonnet-4-5');
  assert.equal(normalizeModelSlug('Gemini 4 Neon (High)'), 'gemini-4-neon-high');
  assert.equal(formatModelLabel('gemini-4-neon-high'), 'Gemini 4 Neon (High)');
  assert.equal(formatModelLabel('claude-sonnet-4-5'), 'Claude Sonnet 4.5');
  assert.equal(formatModelLabel('gemini-pro-orchestrator'), 'Orchestrator (Carbon)');
  assert.equal(formatModelLabel(''), 'Default model');
});

test('findLatestConversationId returns the conversation ID with newest transcript', () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-ctx-latest-'));
  try {
    assert.equal(findLatestConversationId({ appDataDir: root }), '');

    const c1 = join(root, 'brain', 'conv-older', '.system_generated', 'logs');
    const c2 = join(root, 'brain', 'conv-newer', '.system_generated', 'logs');
    mkdirSync(c1, { recursive: true });
    mkdirSync(c2, { recursive: true });
    const p1 = join(c1, 'transcript.jsonl');
    const p2 = join(c2, 'transcript_full.jsonl');
    writeFileSync(p1, '{"type":"USER_INPUT"}\n', 'utf8');
    writeFileSync(p2, '{"type":"USER_INPUT"}\n', 'utf8');
    utimesSync(p1, new Date(1000000), new Date(1000000));
    utimesSync(p2, new Date(2000000), new Date(2000000));

    assert.equal(findLatestConversationId({ appDataDir: root }), 'conv-newer');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('CONVERSATION_ID_RE and isValidConversationId validate conversation IDs safely', () => {
  assert.equal(CONVERSATION_ID_RE.test('conv-1234'), true);
  assert.equal(isValidConversationId('conv-1234'), true);
  assert.equal(isValidConversationId('..'), false);
  assert.equal(isValidConversationId('ab..cd'), false);
  assert.equal(isValidConversationId('abc'), false);
  assert.equal(isValidConversationId('conv/bad'), false);
});

test('storage-utils helpers handle text normalization, safe JSON/path ops, and stores', () => {
  assert.equal(stripControlChars(' \x00hello\x1f\nworld\x7f '), 'hello world');
  assert.equal(clampSingleLine('  hello   \n  world  ', 6), 'hello');
  assert.equal(clampSingleLine('  hello   \n  world  ', 7), 'hello w');
  assert.equal(clampSingleLine('  hello   world  '), 'hello world');
  assert.equal(unwrapArgValue('"/tmp/a\\"b.txt"'), '/tmp/a"b.txt');
  assert.equal(unwrapArgValue('/tmp/plain.txt'), '/tmp/plain.txt');
  assert.equal(unwrapArgValue(42), 42);

  const dir = mkdtempSync(join(tmpdir(), 'agy-core-utils-'));
  try {
    const missing = join(dir, 'missing.json');
    assert.equal(readJsonFileSafe(missing, null), null);
    const badJson = join(dir, 'bad.json');
    writeFileSync(badJson, '{bad', 'utf8');
    let errSeen = null;
    assert.deepEqual(readJsonFileSafe(badJson, { fallback: true }, e => { errSeen = e; }), { fallback: true });
    assert.ok(errSeen instanceof Error);

    const realTarget = join(dir, 'target.txt');
    const linkPath = join(dir, 'link.txt');
    writeFileSync(realTarget, 'ok', 'utf8');
    symlinkSync(realTarget, linkPath);
    const cache = new Map();
    assert.equal(safeRealpath(linkPath, { cache }), safeRealpath(realTarget));
    assert.equal(cache.size, 1);
    assert.equal(safeRealpath('./relative-missing.txt', { fallbackResolve: false }), './relative-missing.txt');
    assert.equal(safeRealpath(''), '');

    const mtimeFile = join(dir, 'mtime.json');
    const mStore = createMtimeJsonStore({
      filePath: mtimeFile,
      defaultValue: () => [],
      parse: raw => (Array.isArray(raw?.items) ? raw.items : []),
      serialize: items => ({ version: 1, items })
    });
    assert.deepEqual(mStore.get(), []);
    mStore.update(items => [...items, 'a']);
    assert.deepEqual(mStore.get(), ['a']);
    writeFileSync(mtimeFile, JSON.stringify({ version: 1, items: ['b', 'c'] }), 'utf8');
    utimesSync(mtimeFile, new Date(Date.now() + 2000), new Date(Date.now() + 2000));
    assert.deepEqual(mStore.get(), ['b', 'c']);
    mStore.set([]);
    assert.deepEqual(mStore.get(), []);

    const mapStore = createBoundedJsonMapStore({ filePath: join(dir, 'map.json'), rootKey: 'records', maxEntries: 2 });
    mapStore.set('id1', { updatedAt: '2026-01-01T00:00:00Z', val: 1 });
    mapStore.set('id2', { updatedAt: '2026-01-03T00:00:00Z', val: 2 });
    mapStore.set('id3', { updatedAt: '2026-01-02T00:00:00Z', val: 3 });
    assert.equal(mapStore.get('id1'), null);
    assert.equal(mapStore.get('id2')?.val, 2);
    assert.equal(mapStore.get('id3')?.val, 3);

    const cfgStore = createJsonConfigStore({
      filePath: join(dir, 'cfg.json'),
      sanitize: sanitizeSettings
    });
    assert.deepEqual(SETTING_KEYS, Object.keys(DEFAULT_SETTINGS));
    assert.deepEqual(cfgStore.get(), DEFAULT_SETTINGS);
    cfgStore.set({ enabled: false, unknown: 123 });
    assert.equal(cfgStore.get().enabled, false);
    assert.equal('unknown' in cfgStore.get(), false);

    const convCachePath = join(dir, 'conv-cache.json');
    const convCache = createConversationJsonCache({ filePath: convCachePath, version: 2, pretty: false });
    convCache.conversations['conv-keep'] = { n: 1 };
    convCache.conversations['conv-drop'] = { n: 2 };
    assert.equal(convCache.pruneMissing(new Set(['conv-keep'])), true);
    convCache.save();
    const persisted = JSON.parse(readFileSync(convCachePath, 'utf8'));
    assert.deepEqual(persisted, { version: 2, conversations: { 'conv-keep': { n: 1 } } });
    assert.equal(convCache.clear(), true);
    assert.equal(convCache.clear(), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('cdp-host loopback origin helpers and fetchDevToolsTargets cover valid and error states', async () => {
  assert.equal(normalizeLoopbackHttpsOrigin('https://127.0.0.1:55300/c/abc'), 'https://127.0.0.1:55300');
  assert.equal(normalizeLoopbackHttpsOrigin('http://127.0.0.1:55300/c/abc'), '');
  assert.equal(isLoopbackHttpsOrigin('https://localhost:8443'), true);
  assert.equal(isLoopbackHttpsOrigin('https://[::1]:443'), true);
  assert.equal(isLoopbackHttpsOrigin('https://127.0.0.1:8443/path'), false);
  assert.equal(isLoopbackHttpsOrigin('https://example.com:8443'), false);

  const missing = await fetchDevToolsTargets({ portFile: '/no/such/portfile', exists: () => false });
  assert.equal(missing.ok, false);
  assert.equal(missing.state, 'port-missing');

  const dir = mkdtempSync(join(tmpdir(), 'agy-cdp-targets-'));
  try {
    const portFile = join(dir, 'DevToolsActivePort');
    writeFileSync(portFile, 'not-a-port\n', 'utf8');
    const badPort = await fetchDevToolsTargets({ portFile });
    assert.equal(badPort.ok, false);
    assert.equal(badPort.state, 'error');

    writeFileSync(portFile, '55294\n/devtools/browser/abc\n', 'utf8');
    const stale = await fetchDevToolsTargets({
      portFile,
      fetchImpl: async () => { throw new Error('ECONNREFUSED'); }
    });
    assert.equal(stale.ok, false);
    assert.equal(stale.state, 'port-stale');
    assert.equal(stale.port, 55294);
    assert.equal(stale.fetchError, 'ECONNREFUSED');

    const okRes = await fetchDevToolsTargets({
      portFile,
      fetchImpl: async () => ({ ok: true, async json() { return [{ id: 't1' }]; } })
    });
    assert.equal(okRes.ok, true);
    assert.equal(okRes.port, 55294);
    assert.deepEqual(okRes.targets, [{ id: 't1' }]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
