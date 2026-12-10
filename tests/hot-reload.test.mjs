import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventEmitter } from 'node:events';
import { startCdpHost } from '../lib/cdp-host.mjs';
import { classifyChangedFile, createHotReloader, isHotReloadEnabled, validateBackendEntry } from '../lib/hot-reload.mjs';

function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function createFakeWatch() {
  const watchers = new Map();
  const watchImpl = (dir, opts, listener) => {
    const emitter = new EventEmitter();
    emitter.dir = dir;
    emitter.opts = opts;
    emitter.closed = false;
    emitter.trigger = (eventType, filename) => {
      if (!emitter.closed) listener(eventType, filename);
    };
    emitter.close = () => {
      emitter.closed = true;
    };
    watchers.set(dir, emitter);
    return emitter;
  };
  return { watchImpl, watchers };
}

function encodeWsTextFrame(text) {
  const payload = Buffer.from(text, 'utf8');
  if (payload.length < 126) {
    return Buffer.concat([Buffer.from([0x81, payload.length]), payload]);
  }
  const header = Buffer.alloc(4);
  header[0] = 0x81;
  header[1] = 126;
  header.writeUInt16BE(payload.length, 2);
  return Buffer.concat([header, payload]);
}

function decodeWsFrames(chunk) {
  const messages = [];
  let offset = 0;
  while (offset + 2 <= chunk.length) {
    const opcode = chunk[offset] & 0x0f;
    const masked = (chunk[offset + 1] & 0x80) !== 0;
    let len = chunk[offset + 1] & 0x7f;
    let pos = offset + 2;
    if (len === 126) {
      if (pos + 2 > chunk.length) break;
      len = chunk.readUInt16BE(pos);
      pos += 2;
    } else if (len === 127) {
      if (pos + 8 > chunk.length) break;
      len = Number(chunk.readBigUInt64BE(pos));
      pos += 8;
    }
    const maskBytes = masked ? chunk.subarray(pos, pos + 4) : null;
    if (masked) pos += 4;
    if (pos + len > chunk.length) break;
    const data = Buffer.from(chunk.subarray(pos, pos + len));
    if (masked) {
      for (let i = 0; i < data.length; i++) {
        data[i] ^= maskBytes[i % 4];
      }
    }
    offset = pos + len;
    if (opcode === 0x1) {
      messages.push(JSON.parse(data.toString('utf8')));
    } else if (opcode === 0x8) {
      break;
    }
  }
  return { messages, remaining: chunk.subarray(offset) };
}

async function startMockCdpServer() {
  const calls = [];
  const sockets = new Set();
  const server = createServer((req, res) => {
    if (req.url === '/json/list') {
      const addr = server.address();
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify([{
        id: 'hub-1',
        type: 'page',
        title: 'Antigravity',
        url: 'https://127.0.0.1:9443/',
        webSocketDebuggerUrl: `ws://127.0.0.1:${addr.port}/devtools/page/hub-1`
      }]));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  server.on('upgrade', (req, socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    const key = req.headers['sec-websocket-key'];
    const accept = createHash('sha1')
      .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest('base64');
    socket.write([
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${accept}`,
      '',
      ''
    ].join('\r\n'));

    let buffer = Buffer.alloc(0);
    socket.on('data', chunk => {
      buffer = Buffer.concat([buffer, chunk]);
      const decoded = decodeWsFrames(buffer);
      buffer = decoded.remaining;
      for (const msg of decoded.messages) {
        calls.push({ method: msg.method, params: msg.params });
        let result = {};
        if (msg.method === 'Page.addScriptToEvaluateOnNewDocument') {
          result = { identifier: 'script-1' };
        } else if (msg.method === 'Runtime.evaluate') {
          result = { result: { type: 'undefined', value: null } };
        }
        socket.write(encodeWsTextFrame(JSON.stringify({ id: msg.id, result })));
      }
    });
  });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    port,
    calls,
    async close() {
      for (const socket of sockets) {
        try { socket.destroy(); } catch {}
      }
      await new Promise(resolve => server.close(resolve));
    }
  };
}

test('isHotReloadEnabled defaults to true and respects explicit opt-out values', () => {
  assert.equal(isHotReloadEnabled({}), true);
  assert.equal(isHotReloadEnabled({ AGY_KIT_HOT_RELOAD: '' }), true);
  assert.equal(isHotReloadEnabled({ AGY_KIT_HOT_RELOAD: '1' }), true);
  assert.equal(isHotReloadEnabled({ AGY_KIT_HOT_RELOAD: 'true' }), true);
  assert.equal(isHotReloadEnabled({ AGY_KIT_HOT_RELOAD: '0' }), false);
  assert.equal(isHotReloadEnabled({ AGY_KIT_HOT_RELOAD: 'false' }), false);
  assert.equal(isHotReloadEnabled({ AGY_KIT_HOT_RELOAD: 'OFF' }), false);
  assert.equal(isHotReloadEnabled({ AGY_KIT_HOT_RELOAD: ' 0 ' }), false);
});

test('classifyChangedFile distinguishes client bundle, backend, and ignored files', () => {
  assert.equal(classifyChangedFile('native-sidebar-rail.mjs', 'lib'), 'client');
  assert.equal(classifyChangedFile('native-empty-workspaces.mjs', 'lib'), 'client');
  assert.equal(classifyChangedFile('native-topbar-tabs.mjs', 'lib'), 'client');
  assert.equal(classifyChangedFile('native-browser-toolbar.mjs', 'lib'), 'client');
  assert.equal(classifyChangedFile('native-composer-widget.mjs', 'lib'), 'client');
  assert.equal(classifyChangedFile('native-terminal-page.mjs', 'lib'), 'client');
  assert.equal(classifyChangedFile('native-terminal-page-styles.mjs', 'lib'), 'client');
  assert.equal(classifyChangedFile('native-terminal-page-sidebar.mjs', 'lib'), 'client');
  assert.equal(classifyChangedFile('native-control-page.mjs', 'lib'), 'client');
  assert.equal(classifyChangedFile('native-control-page-styles.mjs', 'lib'), 'client');
  assert.equal(classifyChangedFile('native-control-page-sections.mjs', 'lib'), 'client');
  assert.equal(classifyChangedFile('terminal-manager.mjs', 'lib'), 'backend');
  assert.equal(classifyChangedFile('client-runtime.js', 'lib'), 'client');
  assert.equal(classifyChangedFile('ui-tokens.mjs', 'lib'), 'backend');
  assert.equal(classifyChangedFile('subdir/native-browser-toolbar.mjs', 'lib'), 'client');

  assert.equal(classifyChangedFile('cdp-host.mjs', 'lib'), 'backend');
  assert.equal(classifyChangedFile('web-ui.mjs', 'lib'), 'backend');
  assert.equal(classifyChangedFile('main.mjs', 'sidecar'), 'backend');
  assert.equal(classifyChangedFile('sidecar.json', 'sidecar'), 'backend');
  // Client filename inside sidecarDir does not exist as an injected bundle, so classify as backend
  assert.equal(classifyChangedFile('client-runtime.js', 'sidecar'), 'backend');

  assert.equal(classifyChangedFile(null, 'lib'), 'ignore');
  assert.equal(classifyChangedFile('', 'lib'), 'ignore');
  assert.equal(classifyChangedFile('.DS_Store', 'lib'), 'ignore');
  assert.equal(classifyChangedFile('.hidden.mjs', 'lib'), 'ignore');
  assert.equal(classifyChangedFile('web-ui.mjs.tmp', 'lib'), 'ignore');
  assert.equal(classifyChangedFile('web-ui.tmp.mjs', 'lib'), 'ignore');
  assert.equal(classifyChangedFile('main.swp', 'sidecar'), 'ignore');
  assert.equal(classifyChangedFile('main.mjs~', 'sidecar'), 'ignore');
  assert.equal(classifyChangedFile('README.md', 'lib'), 'ignore');
});

test('createHotReloader debounces rapid frontend edits into one deduplicated onClientChange', async () => {
  const { watchImpl, watchers } = createFakeWatch();
  const clientCalls = [];
  const backendCalls = [];

  const reloader = createHotReloader({
    libDir: '/fake/lib',
    sidecarDir: '/fake/sidecar',
    watchImpl,
    debounceMs: 30,
    startupGraceMs: 0,
    onClientChange: files => clientCalls.push(files),
    onBackendChange: files => backendCalls.push(files)
  });

  try {
    const libWatcher = watchers.get('/fake/lib');
    assert.deepEqual(libWatcher.opts, { persistent: false });

    libWatcher.trigger('change', 'native-browser-toolbar.mjs');
    libWatcher.trigger('change', 'native-browser-toolbar.mjs');
    libWatcher.trigger('change', 'client-runtime.js');

    await wait(70);
    assert.equal(backendCalls.length, 0);
    assert.equal(clientCalls.length, 1);
    assert.deepEqual(clientCalls[0], ['native-browser-toolbar.mjs', 'client-runtime.js']);
  } finally {
    reloader.close();
  }
});

test('createHotReloader prioritizes onBackendChange when frontend and backend change together', async () => {
  const { watchImpl, watchers } = createFakeWatch();
  const clientCalls = [];
  const backendCalls = [];

  const reloader = createHotReloader({
    libDir: '/fake/lib',
    sidecarDir: '/fake/sidecar',
    watchImpl,
    debounceMs: 30,
    startupGraceMs: 0,
    onClientChange: files => clientCalls.push(files),
    onBackendChange: files => backendCalls.push(files)
  });

  try {
    watchers.get('/fake/lib').trigger('change', 'native-topbar-tabs.mjs');
    watchers.get('/fake/sidecar').trigger('change', 'main.mjs');

    await wait(70);
    assert.equal(clientCalls.length, 0);
    assert.equal(backendCalls.length, 1);
    assert.deepEqual(backendCalls[0], ['native-topbar-tabs.mjs', 'main.mjs']);
  } finally {
    reloader.close();
  }
});

test('createHotReloader defers backend restart during startupGraceMs instead of dropping it', async () => {
  const { watchImpl, watchers } = createFakeWatch();
  const backendCalls = [];
  let fakeNow = 1000;

  const reloader = createHotReloader({
    libDir: '/fake/lib',
    sidecarDir: '/fake/sidecar',
    watchImpl,
    debounceMs: 20,
    startupGraceMs: 90,
    now: () => fakeNow,
    onBackendChange: files => backendCalls.push(files)
  });

  try {
    fakeNow = 1010; // 80ms of grace still remaining
    watchers.get('/fake/lib').trigger('change', 'cdp-host.mjs');

    await wait(45);
    assert.equal(backendCalls.length, 0);

    await wait(70);
    assert.equal(backendCalls.length, 1);
    assert.deepEqual(backendCalls[0], ['cdp-host.mjs']);
  } finally {
    reloader.close();
  }
});

test('createHotReloader.close cancels pending debounce timers and closes watchers', async () => {
  const { watchImpl, watchers } = createFakeWatch();
  const clientCalls = [];

  const reloader = createHotReloader({
    libDir: '/fake/lib',
    sidecarDir: '/fake/sidecar',
    watchImpl,
    debounceMs: 30,
    startupGraceMs: 0,
    onClientChange: files => clientCalls.push(files)
  });

  watchers.get('/fake/lib').trigger('change', 'native-sidebar-rail.mjs');
  reloader.close();

  await wait(60);
  assert.equal(clientCalls.length, 0);
  assert.equal(watchers.get('/fake/lib').closed, true);
  assert.equal(watchers.get('/fake/sidecar').closed, true);
});

test('startCdpHost.stop respects keepInjected option', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-shell-keep-'));
  const portFile = join(dir, 'DevToolsActivePort');
  const mockCdp = await startMockCdpServer();
  writeFileSync(portFile, `${mockCdp.port}\n/devtools/browser/fake\n`, 'utf8');

  let hostKeep = null;
  let hostDispose = null;
  try {
    hostKeep = startCdpHost({ portFile, pollIntervalMs: 60000 });
    await hostKeep.poll();
    mockCdp.calls.length = 0;

    await hostKeep.stop({ keepInjected: true });
    assert.ok(
      mockCdp.calls.some(c => c.method === 'Page.removeScriptToEvaluateOnNewDocument'),
      'should remove old new-document script registration on keepInjected stop'
    );
    assert.equal(
      mockCdp.calls.some(
        c => c.method === 'Runtime.evaluate' && String(c.params?.expression || '').includes('.dispose?.()')
      ),
      false,
      'should NOT dispose live injected runtime when keepInjected is true'
    );

    hostDispose = startCdpHost({ portFile, pollIntervalMs: 60000 });
    await hostDispose.poll();
    mockCdp.calls.length = 0;

    await hostDispose.stop();
    assert.ok(
      mockCdp.calls.some(c => c.method === 'Page.removeScriptToEvaluateOnNewDocument'),
      'should remove new-document script registration on normal stop'
    );
    assert.ok(
      mockCdp.calls.some(
        c => c.method === 'Runtime.evaluate' && String(c.params?.expression || '').includes('.dispose?.()')
      ),
      'should dispose live injected runtime on normal stop'
    );
  } finally {
    if (hostKeep) await hostKeep.stop({ keepInjected: true });
    if (hostDispose) await hostDispose.stop();
    await mockCdp.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('validateBackendEntry passes on valid graph and rejects missing imports or syntax errors', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-shell-validate-'));
  try {
    const mainFile = join(dir, 'main.mjs');
    const depFile = join(dir, 'dep.mjs');
    writeFileSync(depFile, 'export const answer = 42;\n', 'utf8');
    writeFileSync(mainFile, "import { answer } from './dep.mjs';\nconsole.log(answer);\n", 'utf8');

    const okRes = validateBackendEntry(mainFile);
    assert.equal(okRes.ok, true);
    assert.deepEqual(okRes.checkedFiles, [mainFile, depFile]);

    writeFileSync(mainFile, "import { x } from './missing.mjs';\nconsole.log(x);\n", 'utf8');
    const missingRes = validateBackendEntry(mainFile);
    assert.equal(missingRes.ok, false);
    assert.match(missingRes.error, /Missing module/);

    writeFileSync(mainFile, "import { answer } from './dep.mjs';\nconsole.log(answer);\n", 'utf8');
    writeFileSync(depFile, 'export const x = ;\n', 'utf8');
    const syntaxRes = validateBackendEntry(mainFile);
    assert.equal(syntaxRes.ok, false);

    const realEntry = new URL('../sidecars/kit/main.mjs', import.meta.url).pathname;
    const realRes = validateBackendEntry(realEntry);
    assert.equal(realRes.ok, true);
    assert.ok(realRes.checkedFiles.length >= 6);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('createHotReloader defers backend restart while terminals are running and flushes once allowed', async () => {
  const { watchImpl, watchers } = createFakeWatch();
  const clientCalls = [];
  const backendCalls = [];
  const deferredCalls = [];
  let canReload = false;

  const reloader = createHotReloader({
    libDir: '/fake/lib',
    sidecarDir: '/fake/sidecar',
    watchImpl,
    debounceMs: 25,
    startupGraceMs: 0,
    canReloadBackend: () => canReload,
    onClientChange: files => clientCalls.push(files),
    onBackendChange: files => backendCalls.push(files),
    onBackendDeferred: files => deferredCalls.push(files)
  });

  try {
    assert.equal(reloader.hasPendingBackendReload(), false);

    // Mixed frontend + backend edit while terminal is running:
    // backend restart is deferred, frontend bundle still hot-reloads
    watchers.get('/fake/lib').trigger('change', 'native-terminal-page.mjs');
    watchers.get('/fake/lib').trigger('change', 'terminal-manager.mjs');

    await wait(60);
    assert.equal(backendCalls.length, 0);
    assert.equal(deferredCalls.length, 1);
    assert.deepEqual(deferredCalls[0], ['native-terminal-page.mjs', 'terminal-manager.mjs']);
    assert.equal(clientCalls.length, 1);
    assert.deepEqual(clientCalls[0], ['native-terminal-page.mjs']);
    assert.equal(reloader.hasPendingBackendReload(), true);

    // Flushing while still blocked does nothing
    assert.equal(reloader.flushDeferredBackend(), false);
    assert.equal(reloader.hasPendingBackendReload(), true);

    // Once running terminals exit, flushDeferredBackend triggers onBackendChange with accumulated files
    canReload = true;
    assert.equal(reloader.flushDeferredBackend(), true);
    assert.equal(reloader.hasPendingBackendReload(), false);

    await wait(60);
    assert.equal(backendCalls.length, 1);
    assert.deepEqual(backendCalls[0], ['native-terminal-page.mjs', 'terminal-manager.mjs']);
  } finally {
    reloader.close();
  }
});
