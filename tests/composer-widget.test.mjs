import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildInjectedSource, devToolsPortFile, isHubTarget, startCdpHost } from '../lib/cdp-host.mjs';
import { extractConversationIdFromPath, insertTextIntoComposer } from '../lib/native-composer-widget.mjs';
import { resolveProjectWorkspaceDirs } from '../lib/scanner.mjs';

function encodeWsTextFrame(text) {
  const payload = Buffer.from(text, 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.from([0x81, len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function decodeWsFrames(buffer, onFrame) {
  let offset = 0;
  while (offset + 2 <= buffer.length) {
    const first = buffer[offset];
    const second = buffer[offset + 1];
    const opcode = first & 0x0f;
    const masked = Boolean(second & 0x80);
    let len = second & 0x7f;
    let headerLen = 2;
    if (len === 126) {
      if (offset + 4 > buffer.length) break;
      len = buffer.readUInt16BE(offset + 2);
      headerLen = 4;
    } else if (len === 127) {
      if (offset + 10 > buffer.length) break;
      len = Number(buffer.readBigUInt64BE(offset + 2));
      headerLen = 10;
    }
    const maskBytes = masked ? 4 : 0;
    if (offset + headerLen + maskBytes + len > buffer.length) break;
    const payloadStart = offset + headerLen + maskBytes;
    const data = Buffer.alloc(len);
    if (masked) {
      const mask = buffer.subarray(offset + headerLen, payloadStart);
      for (let i = 0; i < len; i += 1) {
        data[i] = buffer[payloadStart + i] ^ mask[i % 4];
      }
    } else {
      buffer.copy(data, 0, payloadStart, payloadStart + len);
    }
    onFrame({ opcode, text: data.toString('utf8') });
    offset = payloadStart + len;
  }
  return buffer.subarray(offset);
}

test('resolveProjectWorkspaceDirs reads projectResources folderUris and rejects invalid IDs', () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-proj-ws-'));
  try {
    const ws = join(root, 'my-repo');
    mkdirSync(ws, { recursive: true });
    mkdirSync(join(root, 'projects'), { recursive: true });
    writeFileSync(join(root, 'projects', 'proj-123.json'), JSON.stringify({
      id: 'proj-123',
      projectResources: {
        resources: [{ folderUri: pathToFileURL(ws).href }]
      }
    }), 'utf8');

    assert.deepEqual(resolveProjectWorkspaceDirs('proj-123', { configDir: root }), [ws]);
    assert.deepEqual(resolveProjectWorkspaceDirs('../bad', { configDir: root }), []);
    assert.deepEqual(resolveProjectWorkspaceDirs('missing-proj', { configDir: root }), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('extractConversationIdFromPath and insertTextIntoComposer handle Lexical and fallback editors', () => {
  assert.equal(extractConversationIdFromPath('/c/11111111-2222-3333-4444-555555555555'), '11111111-2222-3333-4444-555555555555');
  assert.equal(extractConversationIdFromPath('/c/conv_123/files'), 'conv_123');
  assert.equal(extractConversationIdFromPath('/settings'), '');

  let editorText = '已有文本';
  let focused = false;
  const lexicalEditor = {
    get textContent() { return editorText; },
    focus() { focused = true; },
    __lexicalEditor: {
      getEditorState() {
        return {
          _nodeMap: new Map([['root', {
            selectEnd() {
              return {
                insertText(t) { editorText += t; }
              };
            }
          }]])
        };
      },
      update(fn) { fn(); }
    }
  };
  const mockCard = { querySelector: () => lexicalEditor };
  const ok = insertTextIntoComposer(mockCard, '/ego-browser 检查页面');
  assert.equal(ok, true);
  assert.equal(focused, true);
  assert.equal(editorText, '已有文本 /ego-browser 检查页面');

  let fbText = '';
  const fallbackEditor = {
    get textContent() { return fbText; },
    focus() {}
  };
  const mockDoc = {
    getSelection: () => ({ removeAllRanges() {}, addRange() {} }),
    createRange: () => ({ selectNodeContents() {}, collapse() {} }),
    execCommand(cmd, _ui, val) {
      if (cmd === 'insertText') {
        fbText += val;
        return true;
      }
      return false;
    }
  };
  assert.equal(insertTextIntoComposer({ querySelector: () => fallbackEditor }, '/pstack-unslop', mockDoc), true);
  assert.equal(fbText, '/pstack-unslop');
});

test('devToolsPortFile, isHubTarget, and buildInjectedSource behave deterministically and compile cleanly', () => {
  assert.equal(devToolsPortFile({ portFile: '/custom/Port' }), '/custom/Port');
  assert.match(devToolsPortFile({ platform: 'darwin', home: '/Users/u', env: {} }), /Library\/Application Support\/Antigravity\/DevToolsActivePort$/);
  assert.equal(isHubTarget({ type: 'page', url: 'https://127.0.0.1:42000/c/abcd-1234', title: 'Workspace - Antigravity' }), true);
  assert.equal(isHubTarget({ type: 'page', url: 'https://example.com/c/abcd-1234', title: 'Example' }), false);

  const built = buildInjectedSource({ version: '0.1.0' });
  assert.match(built.bundleHash, /^[0-9a-f]{16}$/);
  assert.doesNotThrow(() => new Function(built.source));
  assert.doesNotMatch(built.source, /查看原文/);
  assert.doesNotMatch(built.source, /skills\.raw/);
  assert.doesNotMatch(built.source, /\.slice\(0,\s*60\)/);
  assert.match(built.source, /关闭 Skill 面板/);
  assert.match(built.source, /readyForAutoPredict/);
});

test('startCdpHost discovers mock hub target, injects script, and round-trips binding calls', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-cdp-host-'));
  let server = null;
  let host = null;
  const sockets = new Set();

  try {
    const cdpMethods = [];
    const evalExpressions = [];

    server = createServer((req, res) => {
      if (req.url === '/json/list') {
        const addr = server.address();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify([
          {
            id: 'page-1',
            type: 'page',
            title: 'Antigravity',
            url: 'https://127.0.0.1:443/c/conv-mock-1',
            webSocketDebuggerUrl: `ws://127.0.0.1:${addr.port}/devtools/page/page-1`
          }
        ]));
        return;
      }
      res.writeHead(404);
      res.end();
    });

    server.on('upgrade', (req, socket) => {
      sockets.add(socket);
      socket.on('close', () => sockets.delete(socket));
      const key = req.headers['sec-websocket-key'];
      const accept = createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
      socket.write([
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${accept}`,
        '',
        ''
      ].join('\r\n'));

      let buf = Buffer.alloc(0);
      socket.on('data', chunk => {
        buf = decodeWsFrames(Buffer.concat([buf, chunk]), frame => {
          if (frame.opcode === 0x8) {
            socket.end();
            return;
          }
          if (frame.opcode !== 0x1) return;
          const msg = JSON.parse(frame.text);
          cdpMethods.push(msg.method);
          if (msg.method === 'Runtime.evaluate') {
            evalExpressions.push(msg.params?.expression || '');
          }
          let result = {};
          if (msg.method === 'Page.addScriptToEvaluateOnNewDocument') {
            result = { identifier: 'script-1' };
          } else if (msg.method === 'Page.getFrameTree') {
            result = { frameTree: { frame: { id: 'frame-main' } } };
          } else if (msg.method === 'Runtime.evaluate' && String(msg.params?.expression || '').includes('__agyKit?.status?.()')) {
            result = { result: { value: { healthy: true, bundleHash: buildInjectedSource().bundleHash, mountedButtons: 1 } } };
          }
          socket.write(encodeWsTextFrame(JSON.stringify({ id: msg.id, result })));

          if (msg.method === 'Runtime.evaluate' && String(msg.params?.expression || '').includes('__agyKit?.status?.()')) {
            socket.write(encodeWsTextFrame(JSON.stringify({
              method: 'Runtime.executionContextCreated',
              params: { context: { id: 1, origin: 'https://127.0.0.1', auxData: { isDefault: true, frameId: 'frame-main' } } }
            })));
            socket.write(encodeWsTextFrame(JSON.stringify({
              method: 'Runtime.executionContextCreated',
              params: { context: { id: 2, origin: 'https://evil.example.com', auxData: { isDefault: true, frameId: 'frame-sub' } } }
            })));
            socket.write(encodeWsTextFrame(JSON.stringify({
              method: 'Runtime.bindingCalled',
              params: {
                name: '__agyKitBridge',
                executionContextId: 2,
                payload: JSON.stringify({ id: 'sg-bad', action: 'context.handoff.create', params: { conversationId: 'conv-mock-1', prompt: 'hijack' } })
              }
            })));
            socket.write(encodeWsTextFrame(JSON.stringify({
              method: 'Runtime.bindingCalled',
              params: {
                name: '__agyKitBridge',
                executionContextId: 1,
                payload: JSON.stringify({ id: 'sg-1', action: 'skills.list', params: { conversationId: 'conv-mock-1' } })
              }
            })));
          }
        });
      });
    });

    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const portFile = join(dir, 'DevToolsActivePort');
    writeFileSync(portFile, `${server.address().port}\n/devtools/browser/mock\n`, 'utf8');

    const bridgeRequests = [];
    host = startCdpHost({
      version: '0.1.0',
      portFile,
      pollIntervalMs: 5000,
      onBridgeRequest: async (action, params) => {
        bridgeRequests.push({ action, params });
        return { ok: true, items: [], scope: { workspaces: [] } };
      }
    });

    for (let i = 0; i < 40; i += 1) {
      if (evalExpressions.some(e => e.includes('resolveBridge')) && host.getHealth().connectionState === 'connected') break;
      await new Promise(r => setTimeout(r, 25));
    }

    const status = host.getHealth();
    assert.equal(status.connectionState, 'connected');
    assert.equal(status.windowCount, 1);
    assert.equal(cdpMethods.includes('Runtime.addBinding'), true);
    assert.deepEqual(bridgeRequests, [{ action: 'skills.list', params: { conversationId: 'conv-mock-1' } }]);
    assert.equal(evalExpressions.some(e => e.includes('resolveBridge') && e.includes('sg-1')), true);
  } finally {
    if (host) await host.stop();
    for (const s of sockets) s.destroy();
    if (server) await new Promise(resolve => server.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  }
});

test('startCdpHost validates native-composer-widget.mjs on reinject and preserves active bundle on syntax error', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-cdp-hot-'));
  const libDir = join(dir, 'lib');
  mkdirSync(libDir, { recursive: true });
  const srcLibDir = new URL('../lib/', import.meta.url).pathname;
  for (const f of ['ui-tokens.mjs', 'native-sidebar-rail.mjs', 'native-empty-workspaces.mjs', 'native-topbar-tabs.mjs', 'native-browser-toolbar.mjs', 'native-speed-widget.mjs', 'native-control-page.mjs', 'client-runtime.js']) {
    copyFileSync(join(srcLibDir, f), join(libDir, f));
  }
  const widgetPath = join(libDir, 'native-composer-widget.mjs');
  const makeWidget = marker => `export function createComposerSkillWidget({ version, bundleHash }) {
  return { version, bundleHash, marker: ${JSON.stringify(marker)}, status: () => ({ healthy: true, bundleHash, mountedButtons: 0 }), resolveBridge() {}, dispose() {} };
}\n`;
  writeFileSync(widgetPath, makeWidget('v1-hot'), 'utf8');

  let server = null;
  let host = null;
  const sockets = new Set();
  const evalExpressions = [];

  try {
    server = createServer((req, res) => {
      if (req.url === '/json/list') {
        const addr = server.address();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify([
          {
            id: 'page-hot',
            type: 'page',
            title: 'Antigravity',
            url: 'https://127.0.0.1:443/c/conv-hot-1',
            webSocketDebuggerUrl: `ws://127.0.0.1:${addr.port}/devtools/page/page-hot`
          }
        ]));
        return;
      }
      res.writeHead(404);
      res.end();
    });

    server.on('upgrade', (req, socket) => {
      sockets.add(socket);
      socket.on('close', () => sockets.delete(socket));
      const key = req.headers['sec-websocket-key'];
      const accept = createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
      socket.write([
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${accept}`,
        '',
        ''
      ].join('\r\n'));

      let buf = Buffer.alloc(0);
      socket.on('data', chunk => {
        buf = decodeWsFrames(Buffer.concat([buf, chunk]), frame => {
          if (frame.opcode === 0x8) {
            socket.end();
            return;
          }
          if (frame.opcode !== 0x1) return;
          const msg = JSON.parse(frame.text);
          if (msg.method === 'Runtime.evaluate') {
            evalExpressions.push(msg.params?.expression || '');
          }
          let result = {};
          if (msg.method === 'Page.addScriptToEvaluateOnNewDocument') {
            result = { identifier: 'script-hot' };
          } else if (msg.method === 'Runtime.evaluate' && String(msg.params?.expression || '').includes('status?.()')) {
            result = { result: { value: { healthy: true, bundleHash: host?.getHealth().bundleHash || '' } } };
          }
          socket.write(encodeWsTextFrame(JSON.stringify({ id: msg.id, result })));
        });
      });
    });

    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const portFile = join(dir, 'DevToolsActivePort');
    writeFileSync(portFile, `${server.address().port}\n/devtools/browser/mock\n`, 'utf8');

    host = startCdpHost({
      version: '0.1.0',
      libDir,
      portFile,
      pollIntervalMs: 60000
    });

    for (let i = 0; i < 40; i += 1) {
      if (evalExpressions.some(e => e.includes('v1-hot'))) break;
      await new Promise(r => setTimeout(r, 25));
    }
    const initialHash = host.getHealth().bundleHash;
    assert.equal(evalExpressions.some(e => e.includes('v1-hot')), true);

    writeFileSync(widgetPath, 'export function broken( {', 'utf8');
    await host.reinjectAll();
    assert.equal(host.getHealth().bundleHash, initialHash);
    assert.notEqual(host.getHealth().lastError, '');

    writeFileSync(widgetPath, makeWidget('v2-hot'), 'utf8');
    await host.reinjectAll();
    assert.notEqual(host.getHealth().bundleHash, initialHash);
    assert.equal(evalExpressions.some(e => e.includes('v2-hot')), true);
  } finally {
    if (host) await host.stop();
    for (const s of sockets) s.destroy();
    if (server) await new Promise(resolve => server.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  }
});

test('createComposerSkillWidget handles rapid usage filter switches, conversation switches, and hot-state restore without races', async () => {
  const { createComposerSkillWidget } = await import('../lib/native-composer-widget.mjs');
  const saved = {
    document: globalThis.document,
    window: globalThis.window,
    location: globalThis.location,
    getComputedStyle: globalThis.getComputedStyle,
    MutationObserver: globalThis.MutationObserver,
    setInterval: globalThis.setInterval,
    hotState: globalThis.__agySkillGuideHotState
  };

  class MockEl {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.children = [];
      this.parentElement = null;
      this.attrs = new Map();
      this.listeners = new Map();
      this.style = {};
      this._className = '';
      this._text = '';
      this.disabled = false;
      this.value = '';
      this.checked = false;
      this.classList = {
        toggle: (c, f) => {
          const set = new Set(this._className.split(/\s+/).filter(Boolean));
          const on = f === undefined ? !set.has(c) : Boolean(f);
          if (on) set.add(c); else set.delete(c);
          this._className = [...set].join(' ');
        },
        contains: c => this._className.split(/\s+/).includes(c),
        add: c => this.classList.toggle(c, true),
        remove: c => this.classList.toggle(c, false)
      };
    }
    get className() { return this._className; }
    set className(v) { this._className = String(v); }
    get id() { return this.attrs.get('id') || ''; }
    set id(v) { this.attrs.set('id', String(v)); }
    get textContent() { return this.children.length ? this.children.map(c => c.textContent).join('') : this._text; }
    set textContent(v) { this.children = []; this._text = String(v ?? ''); }
    get isConnected() { return true; }
    get nextSibling() {
      const i = this.parentElement?.children.indexOf(this) ?? -1;
      return i >= 0 ? this.parentElement.children[i + 1] || null : null;
    }
    setAttribute(k, v) { this.attrs.set(k, String(v)); }
    getAttribute(k) { return this.attrs.get(k) ?? null; }
    appendChild(c) { c.parentElement = this; this.children.push(c); return c; }
    insertBefore(c, r) {
      c.parentElement = this;
      const i = r ? this.children.indexOf(r) : -1;
      if (i === -1) this.children.push(c); else this.children.splice(i, 0, c);
      return c;
    }
    remove() {
      if (!this.parentElement) return;
      this.parentElement.children = this.parentElement.children.filter(c => c !== this);
      this.parentElement = null;
    }
    addEventListener(t, fn) {
      if (!this.listeners.has(t)) this.listeners.set(t, []);
      this.listeners.get(t).push(fn);
    }
    click() {
      if (this.disabled) return;
      for (const fn of (this.listeners.get('click') || [])) fn({ target: this, stopPropagation() {} });
    }
    getBoundingClientRect() { return { left: 20, top: 400, right: 300, bottom: 440, width: 280, height: 40 }; }
    matches(sel) {
      if (sel.startsWith('.')) {
        return sel.slice(1).split('.').every(c => this.classList.contains(c));
      }
      const m = sel.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
      return m ? (m[2] === undefined ? this.attrs.has(m[1]) : this.attrs.get(m[1]) === m[2]) : false;
    }
    closest(sel) {
      for (let c = this; c; c = c.parentElement) if (c.matches(sel)) return c;
      return null;
    }
    querySelectorAll(sel) {
      const parts = sel.trim().split(/\s+/);
      const out = [];
      const walk = n => {
        for (const c of n.children) {
          if (parts.length === 1 ? c.matches(parts[0]) : (c.matches(parts[1]) && c.parentElement?.closest(parts[0]))) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  }

  let widget1 = null;
  let widget2 = null;
  try {
    const head = new MockEl('head');
    const body = new MockEl('body');
    const card = new MockEl('div'); card.className = 'surface-composer-card';
    const bar = new MockEl('div');
    const trigger = new MockEl('button'); trigger.setAttribute('data-testid', 'model-selector-trigger');
    bar.appendChild(trigger); card.appendChild(bar); body.appendChild(card);

    globalThis.document = {
      head,
      body,
      visibilityState: 'visible',
      createElement: t => new MockEl(t),
      createTextNode: t => { const e = new MockEl('#text'); e.textContent = t; return e; },
      getElementById: id => body.querySelector(`[id="${id}"]`) || head.querySelector(`[id="${id}"]`),
      querySelectorAll: s => body.querySelectorAll(s),
      querySelector: s => body.querySelector(s),
      addEventListener() {},
      removeEventListener() {}
    };
    globalThis.window = { innerWidth: 1000, innerHeight: 800, addEventListener() {}, removeEventListener() {} };
    globalThis.location = { pathname: '/c/conv-A' };
    globalThis.getComputedStyle = () => ({ display: 'flex' });
    globalThis.MutationObserver = class { observe() {} disconnect() {} };

    let pollCb = null;
    const origSetInterval = saved.setInterval;
    globalThis.setInterval = (fn, ms) => {
      if (ms === 5000) { pollCb = fn; return 999; }
      return origSetInterval(fn, ms);
    };

    const pendingUsage = [];
    const usageCalls = [];
    widget1 = createComposerSkillWidget({
      bundleHash: 'v1',
      bridgeCall(raw) {
        const req = JSON.parse(raw);
        if (req.action === 'usage.stats') {
          usageCalls.push(req.params);
          pendingUsage.push(req);
        } else {
          queueMicrotask(() => widget1.resolveBridge(req.id, { ok: true, items: [], scope: { workspaces: [] }, stats: {} }));
        }
      }
    });

    document.querySelector('.agy-sg-trigger').click();
    const pop = document.getElementById('agy-skill-guide-popover');
    pop.querySelectorAll('.agy-sg-tab').find(b => b.textContent === '统计').click();
    await new Promise(r => setTimeout(r, 10));

    pop.querySelectorAll('.agy-sg-filter').find(b => b.textContent === '7天').click();
    pop.querySelectorAll('.agy-sg-filter').find(b => b.textContent === '当前对话').click();
    assert.equal(usageCalls.length, 3);
    assert.deepEqual(usageCalls[2], { conversationId: 'conv-A', range: '7d', scope: 'current', force: false });

    const reqInit = pendingUsage.shift();
    pendingUsage.shift();
    const reqLatest = pendingUsage.shift();
    widget1.resolveBridge(reqLatest.id, {
      ok: true,
      summary: { totalUses: 4, uniqueSkills: 2, totalConversations: 1 },
      ranking: [{ name: 'skill-latest', count: 4, lastUsedAt: new Date().toISOString() }],
      recent: []
    });
    await new Promise(r => setTimeout(r, 10));
    widget1.resolveBridge(reqInit.id, {
      ok: true,
      summary: { totalUses: 99, uniqueSkills: 9, totalConversations: 9 },
      ranking: [{ name: 'skill-stale', count: 99, lastUsedAt: new Date().toISOString() }],
      recent: []
    });
    await new Promise(r => setTimeout(r, 10));
    assert.deepEqual(pop.querySelectorAll('.agy-sg-kpi-val').map(k => k.textContent), ['4', '2', '1']);

    globalThis.location.pathname = '/c/conv-B';
    pollCb();
    await new Promise(r => setTimeout(r, 10));
    const reqConvB = pendingUsage.pop();
    assert.equal(reqConvB?.params?.conversationId, 'conv-B');
    widget1.resolveBridge(reqConvB.id, {
      ok: true,
      summary: { totalUses: 2, uniqueSkills: 1, totalConversations: 1 },
      ranking: [{ name: 'skill-b', count: 2, lastUsedAt: new Date().toISOString() }],
      recent: []
    });
    await new Promise(r => setTimeout(r, 10));
    assert.deepEqual(pop.querySelectorAll('.agy-sg-kpi-val').map(k => k.textContent), ['2', '1', '1']);

    widget1.dispose();
    const hotCalls = [];
    widget2 = createComposerSkillWidget({
      bundleHash: 'v2',
      bridgeCall(raw) {
        const req = JSON.parse(raw);
        if (req.action === 'usage.stats') {
          hotCalls.push(req.params);
          queueMicrotask(() => widget2.resolveBridge(req.id, {
            ok: true,
            summary: { totalUses: 2, uniqueSkills: 1, totalConversations: 1 },
            ranking: [{ name: 'skill-b', count: 2, lastUsedAt: new Date().toISOString() }],
            recent: []
          }));
        } else {
          queueMicrotask(() => widget2.resolveBridge(req.id, { ok: true, items: [], scope: { workspaces: [] }, stats: {} }));
        }
      }
    });
    await new Promise(r => setTimeout(r, 15));
    assert.equal(hotCalls.length, 1);
    assert.deepEqual(hotCalls[0], { conversationId: 'conv-B', range: '7d', scope: 'current', force: false });
    const pop2 = document.getElementById('agy-skill-guide-popover');
    assert.deepEqual(pop2.querySelectorAll('.agy-sg-kpi-val').map(k => k.textContent), ['2', '1', '1']);
  } finally {
    widget1?.dispose();
    widget2?.dispose();
    delete globalThis.__agySkillGuideHotState;
    if (saved.hotState !== undefined) globalThis.__agySkillGuideHotState = saved.hotState;
    globalThis.document = saved.document;
    globalThis.window = saved.window;
    globalThis.location = saved.location;
    globalThis.getComputedStyle = saved.getComputedStyle;
    globalThis.MutationObserver = saved.MutationObserver;
    globalThis.setInterval = saved.setInterval;
  }
});

test('createComposerSkillWidget preserves scroll position across polls, background auto-predict, and async refreshes', async () => {
  const { createComposerSkillWidget } = await import('../lib/native-composer-widget.mjs');
  const saved = {
    document: globalThis.document,
    window: globalThis.window,
    location: globalThis.location,
    getComputedStyle: globalThis.getComputedStyle,
    MutationObserver: globalThis.MutationObserver,
    setInterval: globalThis.setInterval,
    hotState: globalThis.__agySkillGuideHotState
  };

  const docState = { activeElement: null };

  class MockEl {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.children = [];
      this.parentElement = null;
      this.attrs = new Map();
      this.listeners = new Map();
      this.style = {};
      this._className = '';
      this._text = '';
      this.disabled = false;
      this._value = '';
      this.checked = false;
      this.scrollTop = 0;
      this.selectionStart = 0;
      this.selectionEnd = 0;
      this.selectionDirection = 'none';
      this.classList = {
        toggle: (c, f) => {
          const set = new Set(this._className.split(/\s+/).filter(Boolean));
          const on = f === undefined ? !set.has(c) : Boolean(f);
          if (on) set.add(c); else set.delete(c);
          this._className = [...set].join(' ');
        },
        contains: c => this._className.split(/\s+/).includes(c),
        add: c => this.classList.toggle(c, true),
        remove: c => this.classList.toggle(c, false)
      };
    }
    get value() { return this._value; }
    set value(v) {
      this._value = String(v ?? '');
      if (this.selectionStart > this._value.length) this.selectionStart = this._value.length;
      if (this.selectionEnd > this._value.length) this.selectionEnd = this._value.length;
    }
    get className() { return this._className; }
    set className(v) { this._className = String(v); }
    get id() { return this.attrs.get('id') || ''; }
    set id(v) { this.attrs.set('id', String(v)); }
    get textContent() { return this.children.length ? this.children.map(c => c.textContent).join('') : this._text; }
    set textContent(v) {
      const containsNode = (root, target) => {
        if (!target) return false;
        for (const c of root.children) {
          if (c === target || containsNode(c, target)) return true;
        }
        return false;
      };
      if (containsNode(this, docState.activeElement)) {
        docState.activeElement = null;
      }
      for (const c of this.children) c.parentElement = null;
      this.children = [];
      this._text = String(v ?? '');
    }
    get isConnected() {
      for (let c = this; c; c = c.parentElement) {
        if (c === docState.body || c === docState.head) return true;
      }
      return false;
    }
    get nextSibling() {
      const i = this.parentElement?.children.indexOf(this) ?? -1;
      return i >= 0 ? this.parentElement.children[i + 1] || null : null;
    }
    setAttribute(k, v) { this.attrs.set(k, String(v)); }
    getAttribute(k) { return this.attrs.get(k) ?? null; }
    appendChild(c) { c.parentElement = this; this.children.push(c); return c; }
    insertBefore(c, r) {
      c.parentElement = this;
      const i = r ? this.children.indexOf(r) : -1;
      if (i === -1) this.children.push(c); else this.children.splice(i, 0, c);
      return c;
    }
    remove() {
      if (!this.parentElement) return;
      if (docState.activeElement && (docState.activeElement === this || this.querySelectorAll('*').includes(docState.activeElement))) {
        docState.activeElement = null;
      }
      this.parentElement.children = this.parentElement.children.filter(c => c !== this);
      this.parentElement = null;
    }
    addEventListener(t, fn) {
      if (!this.listeners.has(t)) this.listeners.set(t, []);
      this.listeners.get(t).push(fn);
    }
    dispatch(t, ev = {}) {
      for (const fn of (this.listeners.get(t) || [])) fn({ target: this, stopPropagation() {}, ...ev });
    }
    click() {
      if (this.disabled) return;
      this.dispatch('click');
    }
    focus() {
      docState.activeElement = this;
    }
    setSelectionRange(start, end, direction = 'none') {
      this.selectionStart = Math.max(0, Math.min(this._value.length, start));
      this.selectionEnd = Math.max(0, Math.min(this._value.length, end));
      this.selectionDirection = direction;
    }
    getBoundingClientRect() { return { left: 20, top: 400, right: 300, bottom: 440, width: 280, height: 40 }; }
    matches(sel) {
      if (sel === '*') return true;
      if (sel.startsWith('.')) {
        return sel.slice(1).split('.').every(c => this.classList.contains(c));
      }
      const m = sel.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
      return m ? (m[2] === undefined ? this.attrs.has(m[1]) : this.attrs.get(m[1]) === m[2]) : false;
    }
    closest(sel) {
      for (let c = this; c; c = c.parentElement) if (c.matches(sel)) return c;
      return null;
    }
    querySelectorAll(sel) {
      const parts = sel.trim().split(/\s+/);
      const out = [];
      const walk = n => {
        for (const c of n.children) {
          if (parts.length === 1 ? c.matches(parts[0]) : (c.matches(parts[1]) && c.parentElement?.closest(parts[0]))) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  }

  let widget = null;
  try {
    const head = new MockEl('head');
    const body = new MockEl('body');
    docState.head = head;
    docState.body = body;
    const card = new MockEl('div'); card.className = 'surface-composer-card';
    const bar = new MockEl('div');
    const trigger = new MockEl('button'); trigger.setAttribute('data-testid', 'model-selector-trigger');
    bar.appendChild(trigger); card.appendChild(bar); body.appendChild(card);

    globalThis.document = {
      head,
      body,
      visibilityState: 'visible',
      get activeElement() { return docState.activeElement; },
      createElement: t => new MockEl(t),
      createTextNode: t => { const e = new MockEl('#text'); e.textContent = t; return e; },
      getElementById: id => body.querySelector(`[id="${id}"]`) || head.querySelector(`[id="${id}"]`),
      querySelectorAll: s => body.querySelectorAll(s),
      querySelector: s => body.querySelector(s),
      addEventListener() {},
      removeEventListener() {}
    };
    globalThis.window = { innerWidth: 1000, innerHeight: 800, addEventListener() {}, removeEventListener() {} };
    globalThis.location = { pathname: '/c/conv-scroll-1' };
    globalThis.getComputedStyle = () => ({ display: 'flex' });
    globalThis.MutationObserver = class { observe() {} disconnect() {} };

    let pollCb = null;
    const origSetInterval = saved.setInterval;
    globalThis.setInterval = (fn, ms) => {
      if (ms === 5000) { pollCb = fn; return 999; }
      return origSetInterval(fn, ms);
    };

    const cachedPred = {
      updatedAt: '2026-12-04T00:00:00.000Z',
      transcriptSignature: 'sig-1',
      stage: '排查问题',
      predictions: [{ name: 'skill-a', displayTitle: 'Skill A', confidence: 'high', reason: '理由', prompt: '/skill-a' }]
    };

    let statusReply = {
      ok: true,
      hasTranscript: true,
      readyForAutoPredict: true,
      transcriptSignature: 'sig-1',
      stale: false,
      busyReason: 'unknown_state',
      settings: { effectiveChannel: 'antigravity', effectiveModel: 'flash_lite', autoPredict: true },
      cachedPrediction: cachedPred
    };

    const pendingSkills = [];
    const pendingPredictRun = [];
    const pendingGuides = [];

    widget = createComposerSkillWidget({
      bundleHash: 'v-scroll',
      bridgeCall(raw) {
        const req = JSON.parse(raw);
        if (req.action === 'predict.status') {
          queueMicrotask(() => widget.resolveBridge(req.id, statusReply));
        } else if (req.action === 'skills.list') {
          pendingSkills.push(req);
        } else if (req.action === 'predict.run') {
          pendingPredictRun.push(req);
        } else if (req.action === 'guides.generate') {
          pendingGuides.push(req);
        } else if (req.action === 'usage.stats') {
          queueMicrotask(() => widget.resolveBridge(req.id, {
            ok: true,
            summary: { totalUses: 1, uniqueSkills: 1, totalConversations: 1 },
            ranking: [],
            recent: []
          }));
        }
      }
    });

    await new Promise(r => setTimeout(r, 10));
    document.querySelector('.agy-sg-trigger').click();
    await new Promise(r => setTimeout(r, 10));

    let pop = document.getElementById('agy-skill-guide-popover');
    const predBody1 = pop.querySelector('.agy-sg-pop-body');
    predBody1.scrollTop = 180;

    // 1. Unchanged predict.status on 5s poll (even if busyReason changes while stale === false) keeps exact same body node & scrollTop
    statusReply = { ...statusReply, busyReason: 'running' };
    pollCb();
    await new Promise(r => setTimeout(r, 10));
    assert.equal(pop.querySelector('.agy-sg-pop-body'), predBody1);
    assert.equal(predBody1.scrollTop, 180);

    // 1b. Manual predict.run returning { ...record, fromCache: false } followed by predict.status without fromCache preserves body node
    pop.querySelector('.agy-sg-btn.primary').click();
    const manualRun = pendingPredictRun.shift();
    const runRecord = {
      ...cachedPred,
      updatedAt: '2026-12-04T00:01:00.000Z',
      fromCache: false
    };
    const { fromCache: _drop, ...cachedNoFromCache } = runRecord;
    statusReply = { ...statusReply, cachedPrediction: cachedNoFromCache };
    widget.resolveBridge(manualRun.id, { ok: true, prediction: runRecord });
    await new Promise(r => setTimeout(r, 10));
    const predBodyAfterRun = pop.querySelector('.agy-sg-pop-body');
    predBodyAfterRun.scrollTop = 180;
    pollCb();
    await new Promise(r => setTimeout(r, 10));
    assert.equal(pop.querySelector('.agy-sg-pop-body'), predBodyAfterRun);
    assert.equal(predBodyAfterRun.scrollTop, 180);

    // 4. loadSkills finishing while on 'predict' tab updates Skill (0) -> Skill (2) in-place without touching body
    const reqSkills1 = pendingSkills.shift();
    widget.resolveBridge(reqSkills1.id, {
      ok: true,
      items: [
        { name: 'skill-one', displayTitle: 'Skill One', source: 'global', displaySummary: '说明1', displayPrompts: ['/skill-one'] },
        { name: 'skill-two', displayTitle: 'Skill Two', source: 'workspace', workspaceName: 'agy-skill-guide', displaySummary: '说明2', displayPrompts: ['/skill-two'] }
      ],
      scope: { workspaces: [{ name: 'agy-skill-guide', path: '/tmp/agy-skill-guide' }] },
      stats: { pendingEnabled: 1 }
    });
    await new Promise(r => setTimeout(r, 10));
    assert.equal(pop.querySelector('.agy-sg-pop-body'), predBodyAfterRun);
    assert.equal(predBodyAfterRun.scrollTop, 180);
    assert.equal(pop.querySelector('[data-sg-tab="skills"]').textContent, 'Skill (2)');
    assert.equal(pop.querySelector('.agy-sg-scope'), null);

    // 2. Changed predict.status (stale: true) updates view AND preserves scrollTop
    statusReply = {
      ...statusReply,
      stale: true,
      busyReason: 'running'
    };
    pollCb();
    await new Promise(r => setTimeout(r, 10));
    const predBody2 = pop.querySelector('.agy-sg-pop-body');
    assert.notEqual(predBody2, predBodyAfterRun);
    assert.equal(predBody2.scrollTop, 180);
    assert.equal(pop.querySelector('.agy-sg-tag.warn')?.textContent, '对话进行中');

    // Switch to 'skills' tab (resets scrollTop to 0)
    pop.querySelector('[data-sg-tab="skills"]').click();
    await new Promise(r => setTimeout(r, 10));
    const skillsBody1 = pop.querySelector('.agy-sg-pop-body');
    assert.equal(skillsBody1.scrollTop, 0);

    // 5. Focused search input with trailing space + backward selection + scrollTop preserved in-place across guides.generate refresh
    skillsBody1.scrollTop = 220;
    const searchEl = skillsBody1.querySelector('.agy-sg-search');
    searchEl.focus();
    searchEl.value = 'skill ';
    searchEl.setSelectionRange(6, 6, 'forward');
    searchEl.dispatch('input');

    skillsBody1.querySelector('.agy-sg-banner .agy-sg-btn.primary').click();
    assert.equal(pendingGuides.length, 1);
    widget.resolveBridge(pendingGuides.shift().id, {
      ok: true,
      items: [
        { name: 'skill-one', displayTitle: 'Skill One 中文', source: 'global', displaySummary: '说明1', displayPrompts: ['/skill-one'] },
        { name: 'skill-two', displayTitle: 'Skill Two 中文', source: 'workspace', workspaceName: 'agy-skill-guide', displaySummary: '说明2', displayPrompts: ['/skill-two'] }
      ],
      stats: { pendingEnabled: 0 },
      remainingPending: 0,
      generatedCount: 2
    });
    await new Promise(r => setTimeout(r, 10));
    assert.equal(pop.querySelector('.agy-sg-pop-body'), skillsBody1);
    assert.equal(skillsBody1.querySelector('.agy-sg-search'), searchEl);
    assert.equal(docState.activeElement, searchEl);
    assert.equal(searchEl.value, 'skill ');
    assert.equal(searchEl.selectionStart, 6);
    assert.equal(searchEl.selectionEnd, 6);
    assert.equal(skillsBody1.scrollTop, 220);

    // Also test leading spaces + backward selection during in-flight loadSkills on reopen
    searchEl.value = '  skill';
    searchEl.setSelectionRange(1, 5, 'backward');
    searchEl.dispatch('input');
    pop.querySelector('.agy-sg-icon-btn').click();
    document.querySelector('.agy-sg-trigger').click();
    pop = document.getElementById('agy-skill-guide-popover');
    const skillsBodyReopen = pop.querySelector('.agy-sg-pop-body');
    skillsBodyReopen.scrollTop = 240;
    const searchReopen = skillsBodyReopen.querySelector('.agy-sg-search');
    searchReopen.focus();
    searchReopen.setSelectionRange(1, 5, 'backward');
    widget.resolveBridge(pendingSkills.shift().id, {
      ok: true,
      items: [
        { name: 'skill-one', displayTitle: 'Skill One 新', source: 'global', displaySummary: '说明1', displayPrompts: ['/skill-one'] },
        { name: 'skill-two', displayTitle: 'Skill Two 新', source: 'workspace', workspaceName: 'agy-skill-guide', displaySummary: '说明2', displayPrompts: ['/skill-two'] }
      ],
      scope: { workspaces: [{ name: 'agy-skill-guide', path: '/tmp/agy-skill-guide' }] },
      stats: { pendingEnabled: 0 }
    });
    await new Promise(r => setTimeout(r, 10));
    assert.equal(pop.querySelector('.agy-sg-pop-body'), skillsBodyReopen);
    assert.equal(skillsBodyReopen.querySelector('.agy-sg-search'), searchReopen);
    assert.equal(searchReopen.value, '  skill');
    assert.equal(searchReopen.selectionStart, 1);
    assert.equal(searchReopen.selectionEnd, 5);
    assert.equal(searchReopen.selectionDirection, 'backward');
    assert.equal(skillsBodyReopen.scrollTop, 240);

    // 3. On 'skills' tab with scrollTop = 240, background auto-predict does NOT recreate body or reset scrollTop
    statusReply = {
      ...statusReply,
      stale: false,
      transcriptSignature: 'sig-2'
    };
    pollCb();
    await new Promise(r => setTimeout(r, 10));
    assert.equal(pendingPredictRun.length, 1);
    assert.equal(pop.querySelector('.agy-sg-pop-body'), skillsBodyReopen);
    assert.equal(skillsBodyReopen.scrollTop, 240);

    const reqPred = pendingPredictRun.shift();
    widget.resolveBridge(reqPred.id, {
      ok: true,
      prediction: {
        updatedAt: '2026-12-04T00:05:00.000Z',
        transcriptSignature: 'sig-2',
        stage: '修复完成',
        predictions: [{ name: 'skill-b', displayTitle: 'Skill B', confidence: 'high', reason: '新理由', prompt: '/skill-b' }]
      }
    });
    await new Promise(r => setTimeout(r, 10));
    assert.equal(pop.querySelector('.agy-sg-pop-body'), skillsBodyReopen);
    assert.equal(skillsBodyReopen.scrollTop, 240);

    // 6. Switching tabs resets body.scrollTop to 0
    pop.querySelectorAll('.agy-sg-tab').find(b => b.textContent === '统计').click();
    await new Promise(r => setTimeout(r, 10));
    assert.equal(pop.querySelector('.agy-sg-pop-body').scrollTop, 0);
  } finally {
    widget?.dispose();
    delete globalThis.__agySkillGuideHotState;
    if (saved.hotState !== undefined) globalThis.__agySkillGuideHotState = saved.hotState;
    globalThis.document = saved.document;
    globalThis.window = saved.window;
    globalThis.location = saved.location;
    globalThis.getComputedStyle = saved.getComputedStyle;
    globalThis.MutationObserver = saved.MutationObserver;
    globalThis.setInterval = saved.setInterval;
  }
});

function createWidgetTestDom(pathname = '/c/conv-A') {
  const saved = {
    document: globalThis.document,
    window: globalThis.window,
    location: globalThis.location,
    getComputedStyle: globalThis.getComputedStyle,
    MutationObserver: globalThis.MutationObserver,
    setInterval: globalThis.setInterval,
    hotState: globalThis.__agySkillGuideHotState
  };

  class MockEl {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.children = [];
      this.parentElement = null;
      this.attrs = new Map();
      this.listeners = new Map();
      this.style = {};
      this._className = '';
      this._text = '';
      this.disabled = false;
      this.value = '';
      this.checked = false;
      this.scrollTop = 0;
      this.classList = {
        toggle: (c, f) => {
          const set = new Set(this._className.split(/\s+/).filter(Boolean));
          const on = f === undefined ? !set.has(c) : Boolean(f);
          if (on) set.add(c); else set.delete(c);
          this._className = [...set].join(' ');
        },
        contains: c => this._className.split(/\s+/).includes(c),
        add: c => this.classList.toggle(c, true),
        remove: c => this.classList.toggle(c, false)
      };
    }
    get className() { return this._className; }
    set className(v) { this._className = String(v); }
    get id() { return this.attrs.get('id') || ''; }
    set id(v) { this.attrs.set('id', String(v)); }
    get textContent() { return this.children.length ? this.children.map(c => c.textContent).join('') : this._text; }
    set textContent(v) { for (const c of this.children) c.parentElement = null; this.children = []; this._text = String(v ?? ''); }
    get isConnected() { return true; }
    get nextSibling() {
      const i = this.parentElement?.children.indexOf(this) ?? -1;
      return i >= 0 ? this.parentElement.children[i + 1] || null : null;
    }
    setAttribute(k, v) { this.attrs.set(k, String(v)); }
    getAttribute(k) { return this.attrs.get(k) ?? null; }
    appendChild(c) { c.parentElement = this; this.children.push(c); return c; }
    insertBefore(c, r) {
      c.parentElement = this;
      const i = r ? this.children.indexOf(r) : -1;
      if (i === -1) this.children.push(c); else this.children.splice(i, 0, c);
      return c;
    }
    remove() {
      if (!this.parentElement) return;
      this.parentElement.children = this.parentElement.children.filter(c => c !== this);
      this.parentElement = null;
    }
    addEventListener(t, fn) {
      if (!this.listeners.has(t)) this.listeners.set(t, []);
      this.listeners.get(t).push(fn);
    }
    dispatch(t, ev = {}) {
      for (const fn of (this.listeners.get(t) || [])) fn({ target: this, stopPropagation() {}, ...ev });
    }
    click() { if (!this.disabled) this.dispatch('click'); }
    getBoundingClientRect() { return { left: 20, top: 400, right: 300, bottom: 440, width: 280, height: 40 }; }
    matches(sel) {
      if (sel.startsWith('.')) return sel.slice(1).split('.').every(c => this.classList.contains(c));
      const m = sel.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
      return m ? (m[2] === undefined ? this.attrs.has(m[1]) : this.attrs.get(m[1]) === m[2]) : false;
    }
    closest(sel) {
      for (let c = this; c; c = c.parentElement) if (c.matches(sel)) return c;
      return null;
    }
    querySelectorAll(sel) {
      const parts = sel.trim().split(/\s+/);
      const out = [];
      const walk = n => {
        for (const c of n.children) {
          if (parts.length === 1 ? c.matches(parts[0]) : (c.matches(parts[1]) && c.parentElement?.closest(parts[0]))) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  }

  const head = new MockEl('head');
  const body = new MockEl('body');
  const card = new MockEl('div'); card.className = 'surface-composer-card';
  const bar = new MockEl('div');
  const trigger = new MockEl('button'); trigger.setAttribute('data-testid', 'model-selector-trigger');
  bar.appendChild(trigger); card.appendChild(bar); body.appendChild(card);

  globalThis.document = {
    head,
    body,
    visibilityState: 'visible',
    createElement: t => new MockEl(t),
    createTextNode: t => { const e = new MockEl('#text'); e.textContent = t; return e; },
    getElementById: id => body.querySelector(`[id="${id}"]`) || head.querySelector(`[id="${id}"]`),
    querySelectorAll: s => body.querySelectorAll(s),
    querySelector: s => body.querySelector(s),
    addEventListener() {},
    removeEventListener() {}
  };
  globalThis.window = { innerWidth: 1000, innerHeight: 800, addEventListener() {}, removeEventListener() {} };
  globalThis.location = { pathname };
  globalThis.getComputedStyle = () => ({ display: 'flex' });
  globalThis.MutationObserver = class { observe() {} disconnect() {} };

  let pollCb = null;
  const origSetInterval = saved.setInterval;
  globalThis.setInterval = (fn, ms) => {
    if (ms === 5000) { pollCb = fn; return 999; }
    return origSetInterval(fn, ms);
  };

  return {
    getPollCb: () => pollCb,
    restore(widget) {
      widget?.dispose();
      delete globalThis.__agySkillGuideHotState;
      if (saved.hotState !== undefined) globalThis.__agySkillGuideHotState = saved.hotState;
      globalThis.document = saved.document;
      globalThis.window = saved.window;
      globalThis.location = saved.location;
      globalThis.getComputedStyle = saved.getComputedStyle;
      globalThis.MutationObserver = saved.MutationObserver;
      globalThis.setInterval = saved.setInterval;
    }
  };
}

test('createComposerSkillWidget keeps autoChk synced and isolates in-flight requests across conversation switches', async () => {
  const { createComposerSkillWidget } = await import('../lib/native-composer-widget.mjs');
  const dom = createWidgetTestDom('/c/conv-A');
  let widget = null;
  try {
    const pollCb = () => dom.getPollCb()?.();

    const statusByCid = {
      'conv-A': {
        ok: true,
        hasTranscript: true,
        readyForAutoPredict: false,
        transcriptSignature: 'sig-A',
        stale: false,
        settings: { effectiveChannel: 'antigravity', effectiveModel: 'flash_lite', autoPredict: false },
        cachedPrediction: {
          updatedAt: '2026-12-04T00:00:00.000Z',
          transcriptSignature: 'sig-A',
          stage: 'Stage A',
          predictions: [{ name: 'skill-a', displayTitle: 'Skill From A', confidence: 'high', reason: 'r', prompt: '/a' }]
        }
      },
      'conv-B': {
        ok: true,
        hasTranscript: false,
        readyForAutoPredict: false,
        transcriptSignature: '',
        stale: false,
        settings: { effectiveChannel: 'antigravity', effectiveModel: 'flash_lite', autoPredict: false },
        cachedPrediction: null
      }
    };
    const pendingUpdates = [];
    const pendingGuides = [];
    const pendingPredictRun = [];
    const guidesCalls = [];

    widget = createComposerSkillWidget({
      bundleHash: 'v-race',
      bridgeCall(raw) {
        const req = JSON.parse(raw);
        if (req.action === 'predict.status') {
          queueMicrotask(() => widget.resolveBridge(req.id, statusByCid[req.params.conversationId]));
        } else if (req.action === 'predict.settings.update') {
          pendingUpdates.push(req);
        } else if (req.action === 'guides.generate') {
          guidesCalls.push(req.params);
          pendingGuides.push(req);
        } else if (req.action === 'predict.run') {
          pendingPredictRun.push(req);
        } else if (req.action === 'skills.list') {
          const cid = req.params.conversationId;
          queueMicrotask(() => widget.resolveBridge(req.id, {
            ok: true,
            items: cid === 'conv-B'
              ? [{ name: 'only-b', displayTitle: 'Only B', source: 'workspace', workspaceName: 'ws-B', displaySummary: 'B', displayPrompts: ['/b'] }]
              : [{ name: 'only-a', displayTitle: 'Only A', source: 'workspace', workspaceName: 'ws-A', displaySummary: 'A', displayPrompts: ['/a'] }],
            scope: { workspaces: [{ name: cid === 'conv-B' ? 'ws-B' : 'ws-A', path: `/tmp/${cid}` }] },
            stats: { pendingEnabled: cid === 'conv-A' ? 2 : 0 }
          }));
        }
      }
    });

    await new Promise(r => setTimeout(r, 10));
    document.querySelector('.agy-sg-trigger').click();
    await new Promise(r => setTimeout(r, 10));
    let pop = document.getElementById('agy-skill-guide-popover');

    // 1. autoChk reverts on failed update and updates in-place on concurrent poll + succeeded update
    const chk = () => pop.querySelector('[data-sg-auto-predict="true"]');
    chk().checked = true;
    chk().dispatch('change');
    widget.resolveBridge(pendingUpdates.shift().id, { ok: false, error: 'boom' });
    await new Promise(r => setTimeout(r, 10));
    pollCb();
    await new Promise(r => setTimeout(r, 10));
    assert.equal(chk().checked, false);

    chk().checked = true;
    chk().dispatch('change');
    statusByCid['conv-A'] = { ...statusByCid['conv-A'], stale: true, busyReason: 'running' };
    pollCb();
    await new Promise(r => setTimeout(r, 10));
    assert.equal(chk().checked, false);
    statusByCid['conv-A'] = {
      ...statusByCid['conv-A'],
      settings: { ...statusByCid['conv-A'].settings, autoPredict: true }
    };
    widget.resolveBridge(pendingUpdates.shift().id, { ok: true, settings: statusByCid['conv-A'].settings });
    await new Promise(r => setTimeout(r, 10));
    assert.equal(chk().checked, true);

    // 2. Closing popover, switching to conv-B, and reopening via togglePopover clears conv-A's predictResult
    pop.querySelector('.agy-sg-icon-btn').click();
    globalThis.location.pathname = '/c/conv-B';
    document.querySelector('.agy-sg-trigger').click();
    pop = document.getElementById('agy-skill-guide-popover');
    await new Promise(r => setTimeout(r, 10));
    assert.equal(pop.querySelectorAll('.agy-sg-card-title').length, 0);

    // 3. Switching conversations while predict.run and guides.generate are in-flight isolates conv-B
    globalThis.location.pathname = '/c/conv-A';
    pollCb();
    await new Promise(r => setTimeout(r, 10));
    pop.querySelector('.agy-sg-btn.primary').click();
    assert.equal(pendingPredictRun.length, 1);

    pop.querySelector('[data-sg-tab="skills"]').click();
    await new Promise(r => setTimeout(r, 10));
    pop.querySelector('.agy-sg-banner .agy-sg-btn.primary').click();
    assert.equal(pendingGuides.length, 1);

    globalThis.location.pathname = '/c/conv-B';
    pollCb();
    await new Promise(r => setTimeout(r, 10));
    assert.equal(pop.querySelector('[data-sg-tab="skills"]').textContent, 'Skill (1)');
    assert.deepEqual(pop.querySelectorAll('.agy-sg-card-title').map(el => el.textContent), ['Only B']);

    // Resolving stale conv-A guides.generate must NOT corrupt conv-B or issue a conv-B guides call
    widget.resolveBridge(pendingGuides.shift().id, {
      ok: true,
      items: [
        { name: 'a1', displayTitle: 'A1 中文', source: 'global', displaySummary: 'A1', displayPrompts: ['/a1'] },
        { name: 'a2', displayTitle: 'A2', source: 'global', displaySummary: 'A2', displayPrompts: ['/a2'] }
      ],
      stats: { pendingEnabled: 1 },
      remainingPending: 1,
      generatedCount: 1
    });
    await new Promise(r => setTimeout(r, 10));
    assert.equal(pop.querySelector('[data-sg-tab="skills"]').textContent, 'Skill (1)');
    assert.deepEqual(pop.querySelectorAll('.agy-sg-card-title').map(el => el.textContent), ['Only B']);
    assert.equal(guidesCalls.some(c => c.conversationId === 'conv-B'), false);

    // Switching back to predict tab on conv-B must NOT be locked by conv-A's in-flight predict.run
    pop.querySelectorAll('.agy-sg-tab').find(b => b.textContent === '预测下一步').click();
    await new Promise(r => setTimeout(r, 10));
    const btnRun = pop.querySelector('.agy-sg-btn.primary');
    assert.equal(btnRun.textContent, '预测下一步');
    assert.equal(btnRun.disabled, false);

    widget.resolveBridge(pendingPredictRun.shift().id, {
      ok: true,
      prediction: {
        updatedAt: '2026-12-04T00:05:00.000Z',
        transcriptSignature: 'sig-A',
        stage: 'Late A',
        predictions: [{ name: 'late-a', displayTitle: 'Late A', confidence: 'high', reason: 'r', prompt: '/la' }]
      }
    });
    await new Promise(r => setTimeout(r, 10));
    assert.equal(pop.querySelectorAll('.agy-sg-card-title').length, 0);
  } finally {
    dom.restore(widget);
  }
});

test('createComposerSkillWidget renders stage and empty recommendation notice when predictions array is empty', async () => {
  const { createComposerSkillWidget } = await import('../lib/native-composer-widget.mjs');
  const dom = createWidgetTestDom('/c/conv-empty');
  let widget = null;
  try {
    widget = createComposerSkillWidget({
      bundleHash: 'v-empty',
      bridgeCall(raw) {
        const req = JSON.parse(raw);
        if (req.action === 'predict.status') {
          queueMicrotask(() => widget.resolveBridge(req.id, {
            ok: true,
            hasTranscript: true,
            readyForAutoPredict: false,
            transcriptSignature: 'sig-empty',
            stale: false,
            settings: { effectiveChannel: 'antigravity', effectiveModel: 'flash_lite', autoPredict: false },
            cachedPrediction: null
          }));
        } else if (req.action === 'predict.run') {
          queueMicrotask(() => widget.resolveBridge(req.id, {
            ok: true,
            prediction: {
              updatedAt: '2026-12-05T07:00:00.000Z',
              transcriptSignature: 'sig-empty',
              stage: '常规技术问答',
              predictions: []
            }
          }));
        } else if (req.action === 'skills.list') {
          queueMicrotask(() => widget.resolveBridge(req.id, {
            ok: true,
            items: [],
            scope: { workspaces: [] },
            stats: { pendingEnabled: 0 }
          }));
        }
      }
    });

    await new Promise(r => setTimeout(r, 10));
    const triggerBtn = document.querySelector('.agy-sg-trigger');
    triggerBtn.click();
    await new Promise(r => setTimeout(r, 10));
    const pop = document.getElementById('agy-skill-guide-popover');
    assert.match(pop.textContent, /点击「预测下一步」/);

    pop.querySelector('.agy-sg-btn.primary').click();
    await new Promise(r => setTimeout(r, 10));

    assert.match(pop.textContent, /当前阶段：常规技术问答/);
    assert.match(pop.textContent, /当前对话阶段暂无需推荐特定 Skill。/);
    assert.doesNotMatch(pop.textContent, /点击「预测下一步」/);
    assert.equal(triggerBtn.classList.contains('has-pred'), false);
  } finally {
    dom.restore(widget);
  }
});

test('createComposerSkillWidget counts only action skills in tab, collapses background skills by default, and reveals matches on search', async () => {
  const { createComposerSkillWidget } = await import('../lib/native-composer-widget.mjs');
  const dom = createWidgetTestDom('/c/conv-layered');
  let widget = null;
  try {
    widget = createComposerSkillWidget({
      bundleHash: 'v-layered',
      bridgeCall(raw) {
        const req = JSON.parse(raw);
        if (req.action === 'predict.status') {
          queueMicrotask(() => widget.resolveBridge(req.id, {
            ok: true,
            hasTranscript: false,
            readyForAutoPredict: false,
            settings: { effectiveChannel: 'antigravity', effectiveModel: 'flash_lite', autoPredict: false },
            cachedPrediction: null
          }));
        } else if (req.action === 'skills.list') {
          queueMicrotask(() => widget.resolveBridge(req.id, {
            ok: true,
            items: [
              {
                name: 'pstack-architect',
                displayTitle: '架构设计',
                slashCommand: '/pstack-architect',
                source: 'plugin',
                pluginName: 'pstack',
                triggerMode: 'manual',
                copilotRole: 'action',
                displaySummary: '主动调用的架构评审',
                displayPrompts: ['/pstack-architect']
              },
              {
                name: 'ego-browser',
                displayTitle: 'Ego 浏览器',
                slashCommand: '/ego-browser',
                source: 'global',
                triggerMode: 'both',
                copilotRole: 'background',
                displaySummary: '规则接管的浏览器自动化',
                displayPrompts: ['/ego-browser']
              },
              {
                name: 'conversations',
                displayTitle: '会话管理',
                slashCommand: '',
                source: 'builtin',
                triggerMode: 'auto',
                copilotRole: 'background',
                displaySummary: '后台会话工具',
                displayPrompts: ['帮我用 conversations']
              },
              {
                name: 'swarm_monitor',
                displayTitle: '群组监控',
                slashCommand: '',
                source: 'builtin',
                triggerMode: 'auto',
                internalOnly: true,
                copilotRole: 'background',
                displaySummary: '内部监控器',
                displayPrompts: []
              }
            ],
            scope: { workspaces: [] },
            stats: { pendingEnabled: 0 }
          }));
        }
      }
    });

    await new Promise(r => setTimeout(r, 10));
    document.querySelector('.agy-sg-trigger').click();
    await new Promise(r => setTimeout(r, 10));
    const pop = document.getElementById('agy-skill-guide-popover');
    pop.querySelector('[data-sg-tab="skills"]').click();
    await new Promise(r => setTimeout(r, 10));

    assert.equal(pop.querySelector('[data-sg-tab="skills"]').textContent, 'Skill (1)');
    assert.deepEqual(pop.querySelectorAll('.agy-sg-card-title').map(el => el.textContent), ['架构设计']);

    const bgToggle = pop.querySelector('[data-sg-bg-toggle="true"]');
    assert.ok(bgToggle);
    assert.match(bgToggle.textContent, /另有 2 个后台自动生效的能力/);

    // Clicking the toggle expands background skills, omitting prompt button on auto-only skills
    bgToggle.click();
    assert.deepEqual(pop.querySelectorAll('.agy-sg-card-title').map(el => el.textContent), ['架构设计', 'Ego 浏览器', '会话管理']);
    assert.equal(pop.querySelectorAll('.agy-sg-prompt').length, 2);
    assert.equal(pop.querySelectorAll('.agy-sg-bg-note').length, 1);

    // Collapsing and searching reveals matching background skill automatically, but keeps internalOnly hidden
    pop.querySelector('[data-sg-bg-toggle="true"]').click();
    assert.deepEqual(pop.querySelectorAll('.agy-sg-card-title').map(el => el.textContent), ['架构设计']);

    const searchInput = pop.querySelector('.agy-sg-search');
    searchInput.value = 'swarm_monitor';
    searchInput.dispatch('input');
    assert.equal(pop.querySelectorAll('.agy-sg-card-title').length, 0);

    searchInput.value = 'ego';
    searchInput.dispatch('input');
    assert.deepEqual(pop.querySelectorAll('.agy-sg-card-title').map(el => el.textContent), ['Ego 浏览器']);
    assert.match(pop.textContent, /后台自动生效（1）/);
  } finally {
    dom.restore(widget);
  }
});

test('createComposerSkillWidget skips predict.status polling on idle ticks when popover is closed and autoPredict is false', async () => {
  const { createComposerSkillWidget } = await import('../lib/native-composer-widget.mjs');
  const dom = createWidgetTestDom('/c/conv-idle-skip');
  let widget = null;
  try {
    let predictStatusCalls = 0;
    widget = createComposerSkillWidget({
      bundleHash: 'v-idle-skip',
      bridgeCall(raw) {
        const req = JSON.parse(raw);
        if (req.action === 'predict.status') {
          predictStatusCalls += 1;
          queueMicrotask(() => widget.resolveBridge(req.id, {
            ok: true,
            hasTranscript: false,
            readyForAutoPredict: false,
            settings: { effectiveChannel: 'antigravity', effectiveModel: 'flash_lite', autoPredict: false },
            cachedPrediction: null
          }));
        }
      }
    });

    await new Promise(r => setTimeout(r, 10));
    assert.equal(predictStatusCalls, 1);

    const pollCb = dom.getPollCb();
    assert.equal(typeof pollCb, 'function');
    pollCb();
    pollCb();
    await new Promise(r => setTimeout(r, 10));
    assert.equal(predictStatusCalls, 1);
  } finally {
    dom.restore(widget);
  }
});

test('createComposerSkillWidget renders Context Advisor card, inserts /compact focus, and creates handoff conversation', async () => {
  const { createComposerSkillWidget } = await import('../lib/native-composer-widget.mjs');
  const dom = createWidgetTestDom('/c/conv-ctx-ui');
  let widget = null;
  try {
    let insertedText = '';
    const card = document.querySelector('.surface-composer-card');
    const origCardQuery = card.querySelector.bind(card);
    card.querySelector = sel => {
      if (String(sel).includes('data-lexical-editor')) {
        return {
          get textContent() { return insertedText; },
          focus() {},
          __lexicalEditor: {
            getEditorState() {
              return { _nodeMap: new Map([['root', { selectEnd: () => ({ insertText(t) { insertedText += t; } }) }]]) };
            },
            update(fn) { fn(); }
          }
        };
      }
      return origCardQuery(sel);
    };

    const assignedUrls = [];
    globalThis.window.location = {
      assign: url => { assignedUrls.push(url); }
    };

    const createdRequests = [];
    let currentAdvice = {
      conversationId: 'conv-ctx-ui',
      transcriptSignature: 'sig-ctx-1',
      action: 'compact',
      timing: 'now',
      confidence: 0.88,
      reason: '当前步骤已完成，历史调试日志较多',
      compactFocus: '保留认证重构结论',
      shouldSurface: true,
      metrics: { formattedTokens: '160k', userTurns: 14, medianTtftMs: 4100, cacheHitRatio: 72 },
      updatedAt: '2026-12-09T02:00:00.000Z'
    };

    widget = createComposerSkillWidget({
      bundleHash: 'v-ctx-ui',
      bridgeCall(raw) {
        const req = JSON.parse(raw);
        if (req.action === 'predict.status') {
          queueMicrotask(() => widget.resolveBridge(req.id, {
            ok: true,
            hasTranscript: true,
            readyForAutoPredict: false,
            transcriptSignature: 'sig-ctx-1',
            settings: { effectiveChannel: 'antigravity', effectiveModel: 'flash_lite', autoPredict: false, autoContextAdvice: true },
            cachedPrediction: null
          }));
        } else if (req.action === 'context.status') {
          queueMicrotask(() => widget.resolveBridge(req.id, {
            ok: true,
            hasTranscript: true,
            transcriptSignature: 'sig-ctx-1',
            readyForAutoEvaluate: false,
            autoContextAdvice: true,
            gate: {
              shouldAutoEvaluate: false,
              triggers: ['high_tokens'],
              metrics: { formattedTokens: '160k', userTurns: 14, medianTtftMs: 4100, cacheHitRatio: 72 }
            },
            cachedAdvice: currentAdvice
          }));
        } else if (req.action === 'context.evaluate') {
          currentAdvice = {
            conversationId: 'conv-ctx-ui',
            transcriptSignature: 'sig-ctx-1',
            action: 'handoff',
            timing: 'now',
            confidence: 0.93,
            reason: '任务阶段切换，建议新开窗口交接',
            compactFocus: '',
            shouldSurface: true,
            metrics: { formattedTokens: '160k', userTurns: 14, medianTtftMs: 4100, cacheHitRatio: 72 },
            updatedAt: '2026-12-09T02:01:00.000Z'
          };
          queueMicrotask(() => widget.resolveBridge(req.id, { ok: true, advice: currentAdvice }));
        } else if (req.action === 'context.handoff.draft') {
          queueMicrotask(() => widget.resolveBridge(req.id, {
            ok: true,
            draft: {
              sourceConversationId: 'conv-ctx-ui',
              projectId: 'proj-ctx',
              title: '交接：完成前端验证',
              prompt: '**当前目标**\n接着验证上下文卡片 UI。'
            }
          }));
        } else if (req.action === 'context.handoff.create') {
          createdRequests.push(req.params);
          queueMicrotask(() => widget.resolveBridge(req.id, {
            ok: true,
            conversationId: 'conv-new-1',
            url: '/c/conv-new-1'
          }));
        } else if (req.action === 'skills.list') {
          queueMicrotask(() => widget.resolveBridge(req.id, {
            ok: true,
            items: [],
            scope: { workspaces: [] },
            stats: { pendingEnabled: 0 }
          }));
        }
      }
    });

    await new Promise(r => setTimeout(r, 15));
    const triggerBtn = document.querySelector('.agy-sg-trigger');
    assert.equal(triggerBtn.classList.contains('has-ctx-warn'), true);

    triggerBtn.click();
    await new Promise(r => setTimeout(r, 15));
    const pop = document.getElementById('agy-skill-guide-popover');
    const ctxCard = pop.querySelector('[data-sg-context-card="true"]');
    assert.ok(ctxCard);
    assert.equal(ctxCard.getAttribute('data-context-action'), 'compact');
    assert.match(ctxCard.textContent, /建议压缩上下文/);
    assert.match(ctxCard.textContent, /\/compact 保留认证重构结论/);

    // Dismissing clears warn dot and shows quiet state
    pop.querySelector('[data-sg-context-dismiss="true"]').click();
    assert.equal(triggerBtn.classList.contains('has-ctx-warn'), false);
    assert.equal(pop.querySelector('[data-sg-context-card="true"]').getAttribute('data-context-action'), 'dismissed');

    // Re-evaluate switches advice to handoff
    pop.querySelector('[data-sg-context-eval="true"]').click();
    await new Promise(r => setTimeout(r, 15));
    assert.equal(triggerBtn.classList.contains('has-ctx-warn'), true);
    assert.equal(pop.querySelector('[data-sg-context-card="true"]').getAttribute('data-context-action'), 'handoff');

    // Clicking secondary /compact button inserts /compact and closes popover
    pop.querySelector('[data-sg-context-compact="true"]').click();
    assert.equal(insertedText, '/compact');

    // Reopen and test full handoff draft -> edit -> create & navigate flow
    triggerBtn.click();
    await new Promise(r => setTimeout(r, 15));
    const pop2 = document.getElementById('agy-skill-guide-popover');
    pop2.querySelector('[data-sg-context-handoff="true"]').click();
    await new Promise(r => setTimeout(r, 15));

    const titleInput = pop2.querySelector('[data-sg-handoff-title="true"]');
    const modelSel = pop2.querySelector('[data-sg-handoff-model="true"]');
    const promptArea = pop2.querySelector('[data-sg-handoff-prompt="true"]');
    assert.equal(titleInput.value, '交接：完成前端验证');
    assert.match(promptArea.value, /当前目标/);

    titleInput.value = '自定义交接标题';
    titleInput.dispatch('input');
    modelSel.value = 'pro';
    modelSel.dispatch('change');
    promptArea.value = '更新后的交接 Prompt';
    promptArea.dispatch('input');

    pop2.querySelector('[data-sg-handoff-create="true"]').click();
    await new Promise(r => setTimeout(r, 15));

    assert.deepEqual(createdRequests, [{
      conversationId: 'conv-ctx-ui',
      title: '自定义交接标题',
      prompt: '更新后的交接 Prompt',
      model: 'pro',
      expectedProjectId: 'proj-ctx'
    }]);
    assert.deepEqual(assignedUrls, ['/c/conv-new-1']);

    // Stale cached advice suppresses warn dot and renders quiet updated state
    const staleDom = createWidgetTestDom('/c/conv-ctx-stale');
    let staleWidget = null;
    try {
      staleWidget = createComposerSkillWidget({
        bundleHash: 'v-ctx-stale',
        bridgeCall(raw) {
          const req = JSON.parse(raw);
          if (req.action === 'predict.status') {
            queueMicrotask(() => staleWidget.resolveBridge(req.id, {
              ok: true,
              hasTranscript: true,
              readyForAutoPredict: false,
              transcriptSignature: 'sig-new',
              settings: { effectiveChannel: 'antigravity', effectiveModel: 'flash_lite', autoPredict: false, autoContextAdvice: true },
              cachedPrediction: null
            }));
          } else if (req.action === 'context.status') {
            queueMicrotask(() => staleWidget.resolveBridge(req.id, {
              ok: true,
              hasTranscript: true,
              transcriptSignature: 'sig-new',
              stale: true,
              readyForAutoEvaluate: false,
              autoContextAdvice: true,
              gate: { shouldAutoEvaluate: false, triggers: [], metrics: { formattedTokens: '80k', userTurns: 15 } },
              cachedAdvice: {
                conversationId: 'conv-ctx-stale',
                transcriptSignature: 'sig-old',
                action: 'compact',
                timing: 'now',
                confidence: 0.9,
                reason: '旧的压缩建议',
                shouldSurface: true,
                updatedAt: '2026-12-09T01:00:00.000Z'
              }
            }));
          } else if (req.action === 'skills.list') {
            queueMicrotask(() => staleWidget.resolveBridge(req.id, {
              ok: true,
              items: [],
              scope: { workspaces: [] },
              stats: { pendingEnabled: 0 }
            }));
          }
        }
      });
      await new Promise(r => setTimeout(r, 15));
      const staleTrigger = document.querySelector('.agy-sg-trigger');
      assert.equal(staleTrigger.classList.contains('has-ctx-warn'), false);
      staleTrigger.click();
      await new Promise(r => setTimeout(r, 15));
      const stalePop = document.getElementById('agy-skill-guide-popover');
      const staleCard = stalePop.querySelector('[data-sg-context-card="true"]');
      assert.equal(staleCard.getAttribute('data-context-action'), 'compact');
      assert.match(staleCard.textContent, /上下文已更新/);
      assert.ok(stalePop.querySelector('[data-sg-context-eval="true"]'));
      assert.equal(stalePop.querySelector('[data-sg-context-compact="true"]'), null);
    } finally {
      staleDom.restore(staleWidget);
    }

    // Existing composer draft is preserved when clicking /compact (copied instead of appended) + create retry keeps edits + stale banner refreshes in place
    const origNavigatorDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    const draftDom = createWidgetTestDom('/c/conv-ctx-draft');
    let draftWidget = null;
    try {
      let draftText = '正在写一半的消息';
      let copiedText = '';
      const origExecCommand = document.execCommand;
      document.execCommand = (cmd, _ui, val) => {
        if (cmd === 'copy') return true;
        return origExecCommand ? origExecCommand(cmd, _ui, val) : false;
      };
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { clipboard: { async writeText(t) { copiedText = t; } } }
      });
      const dCard = document.querySelector('.surface-composer-card');
      const origDCardQuery = dCard.querySelector.bind(dCard);
      dCard.querySelector = sel => {
        if (String(sel).includes('data-lexical-editor')) {
          return {
            get textContent() { return draftText; },
            focus() {}
          };
        }
        return origDCardQuery(sel);
      };

      let ctxSig = 'sig-d1';
      let failCreateOnce = true;
      const createCalls = [];
      let draftCalls = 0;

      draftWidget = createComposerSkillWidget({
        bundleHash: 'v-ctx-draft',
        bridgeCall(raw) {
          const req = JSON.parse(raw);
          if (req.action === 'predict.status') {
            queueMicrotask(() => draftWidget.resolveBridge(req.id, {
              ok: true,
              hasTranscript: true,
              readyForAutoPredict: false,
              transcriptSignature: ctxSig,
              settings: { effectiveChannel: 'antigravity', effectiveModel: 'flash_lite', autoPredict: false, autoContextAdvice: false },
              cachedPrediction: null
            }));
          } else if (req.action === 'context.status') {
            queueMicrotask(() => draftWidget.resolveBridge(req.id, {
              ok: true,
              hasTranscript: true,
              transcriptSignature: ctxSig,
              readyForAutoEvaluate: false,
              autoContextAdvice: false,
              gate: { shouldAutoEvaluate: false, triggers: [], metrics: { formattedTokens: '130k', userTurns: 12 } },
              cachedAdvice: {
                conversationId: 'conv-ctx-draft',
                transcriptSignature: 'sig-d1',
                action: 'compact',
                timing: 'now',
                confidence: 0.9,
                reason: '断点适合压缩',
                compactFocus: '保留草稿测试',
                shouldSurface: true,
                updatedAt: '2026-12-09T02:00:00.000Z'
              }
            }));
          } else if (req.action === 'context.handoff.draft') {
            draftCalls += 1;
            queueMicrotask(() => draftWidget.resolveBridge(req.id, {
              ok: true,
              draft: {
                sourceConversationId: 'conv-ctx-draft',
                transcriptSignature: 'sig-d1',
                projectId: 'proj-d',
                title: '初始交接标题',
                prompt: '初始交接 Prompt'
              }
            }));
          } else if (req.action === 'context.handoff.create') {
            createCalls.push(req.params);
            if (failCreateOnce) {
              failCreateOnce = false;
              queueMicrotask(() => draftWidget.resolveBridge(req.id, { ok: false, error: '临时创建失败' }));
            } else {
              queueMicrotask(() => draftWidget.resolveBridge(req.id, { ok: true, conversationId: 'conv-d-new' }));
            }
          } else if (req.action === 'skills.list') {
            queueMicrotask(() => draftWidget.resolveBridge(req.id, {
              ok: true,
              items: [],
              scope: { workspaces: [] },
              stats: { pendingEnabled: 0 }
            }));
          }
        }
      });

      await new Promise(r => setTimeout(r, 15));
      document.querySelector('.agy-sg-trigger').click();
      await new Promise(r => setTimeout(r, 15));
      const dPop = document.getElementById('agy-skill-guide-popover');

      // Clicking /compact when composer has text copies instead of mutating draftText
      dPop.querySelector('[data-sg-context-compact="true"]').click();
      await new Promise(r => setTimeout(r, 10));
      assert.equal(draftText, '正在写一半的消息');
      assert.equal(copiedText, '/compact 保留草稿测试');

      // Open handoff, edit, hit transient create failure, verify stale banner updates in place and retry preserves edits
      dPop.querySelector('[data-sg-context-handoff="true"]').click();
      await new Promise(r => setTimeout(r, 15));
      assert.equal(draftCalls, 1);

      const dPrompt = dPop.querySelector('[data-sg-handoff-prompt="true"]');
      dPrompt.value = '用户手工编辑过的交接';
      dPrompt.dispatch('input');

      // Advance source signature while handoff editor is open -> stale banner inserted in place without losing dPrompt.value
      ctxSig = 'sig-d2';
      draftDom.getPollCb()();
      await new Promise(r => setTimeout(r, 15));
      assert.ok(dPop.querySelector('[data-sg-handoff-stale="true"]'));
      assert.equal(dPop.querySelector('[data-sg-handoff-prompt="true"]').value, '用户手工编辑过的交接');

      dPop.querySelector('[data-sg-handoff-create="true"]').click();
      await new Promise(r => setTimeout(r, 15));
      const retryCreateBtn = dPop.querySelector('[data-sg-handoff-retry-create="true"]');
      assert.ok(retryCreateBtn);
      assert.equal(dPop.querySelector('[data-sg-handoff-prompt="true"]').value, '用户手工编辑过的交接');

      retryCreateBtn.click();
      await new Promise(r => setTimeout(r, 15));
      assert.equal(draftCalls, 1);
      assert.equal(createCalls.length, 2);
      assert.equal(createCalls[1].prompt, '用户手工编辑过的交接');
    } finally {
      if (origNavigatorDesc) {
        Object.defineProperty(globalThis, 'navigator', origNavigatorDesc);
      } else {
        delete globalThis.navigator;
      }
      draftDom.restore(draftWidget);
    }
  } finally {
    dom.restore(widget);
  }
});
