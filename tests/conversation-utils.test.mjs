import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  decodeProtoFields,
  findLatestConversationId,
  formatModelLabel,
  normalizeModelSlug
} from '../lib/conversation-utils.mjs';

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
