import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildInjectedSource, devToolsPortFile, isHubTarget, startCdpHost } from '../lib/cdp-host.mjs';
import { extractConversationIdFromPath, insertPromptIntoComposer, insertTextIntoComposer, normalizeLeadingSlashPrompt } from '../lib/native-composer-widget.mjs';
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
  assert.doesNotMatch(built.source, /关闭 Skill 面板/);
  assert.match(built.source, /预测下一步/);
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
  for (const f of ['ui-tokens.mjs', 'native-sidebar-rail.mjs', 'native-empty-workspaces.mjs', 'native-topbar-tabs.mjs', 'native-browser-toolbar.mjs', 'native-terminal-page.mjs', 'native-control-page.mjs', 'client-runtime.js']) {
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

test('createComposerSkillWidget renders headerless native popover and delegates error settings button to onOpenControlPage', async () => {
  const { createComposerSkillWidget } = await import('../lib/native-composer-widget.mjs');
  const dom = createWidgetTestDom('/c/conv-A');
  let widget = null;
  try {
    const bridgeActions = [];
    const openedSections = [];
    widget = createComposerSkillWidget({
      bundleHash: 'v-slim-head',
      onOpenControlPage: section => openedSections.push(section),
      bridgeCall(raw) {
        const req = JSON.parse(raw);
        bridgeActions.push(req.action);
        if (req.action === 'predict.status') {
          queueMicrotask(() => widget.resolveBridge(req.id, {
            ok: true,
            hasTranscript: true,
            readyForAutoPredict: false,
            transcriptSignature: 'sig-slim',
            stale: false,
            settings: { effectiveChannel: 'antigravity', effectiveModel: 'flash_lite', autoPredict: false },
            cachedPrediction: null
          }));
        } else if (req.action === 'context.status') {
          queueMicrotask(() => widget.resolveBridge(req.id, {
            ok: true,
            hasTranscript: true,
            readyForAutoEvaluate: false,
            transcriptSignature: 'sig-slim',
            gate: { metrics: null },
            cachedAdvice: null
          }));
        } else if (req.action === 'predict.run') {
          queueMicrotask(() => widget.resolveBridge(req.id, { ok: false, error: '预测失败' }));
        }
      }
    });

    await new Promise(r => setTimeout(r, 10));
    const triggerBtn = document.querySelector('.agy-sg-trigger');
    assert.equal(triggerBtn.textContent, '');
    assert.equal(triggerBtn.getAttribute('aria-label'), 'Skill 助手');
    triggerBtn.click();
    await new Promise(r => setTimeout(r, 10));

    let pop = document.getElementById('agy-skill-guide-popover');
    assert.ok(pop);
    assert.equal(pop.querySelector('.agy-sg-pop-head'), null);
    assert.equal(pop.querySelector('.agy-sg-tabs'), null);
    assert.equal(pop.querySelector('[data-sg-open-skills-page="true"]'), null);
    assert.equal(pop.querySelector('[data-sg-open-settings="true"]'), null);
    assert.equal(pop.querySelector('[data-sg-close="true"]'), null);
    assert.equal(bridgeActions.includes('skills.list'), false);
    assert.equal(bridgeActions.includes('usage.stats'), false);

    // Re-clicking trigger toggles popover closed cleanly (native close affordance)
    triggerBtn.click();
    assert.equal(document.getElementById('agy-skill-guide-popover'), null);
    triggerBtn.click();
    await new Promise(r => setTimeout(r, 10));
    pop = document.getElementById('agy-skill-guide-popover');
    assert.ok(pop);

    // Error state '设置' button closes popover and opens Control Page settings tab
    pop.querySelector('[data-sg-predict-run="true"]').click();
    await new Promise(r => setTimeout(r, 10));
    const errSettingsBtn = pop.querySelector('[data-sg-error-settings="true"]');
    assert.ok(errSettingsBtn);
    errSettingsBtn.click();
    assert.deepEqual(openedSections, ['settings']);
    assert.equal(document.getElementById('agy-skill-guide-popover'), null);
  } finally {
    dom.restore(widget);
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
    pop.querySelector('[data-sg-predict-run="true"]').click();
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
    assert.equal(pop.querySelector('.agy-sg-predict-bar .agy-sg-tag.warn')?.textContent, '对话进行中');
    assert.equal(pop.querySelector('.agy-sg-stage-row'), null);
    assert.equal(pop.querySelector('.agy-sg-prompt'), null);
    assert.equal(pop.querySelector('.agy-sg-card')?.tagName, 'BUTTON');
    // 2b. Clicking a predicted skill card reports adoption with runId and skillId
    const adoptCalls = [];
    statusReply = {
      ...statusReply,
      stale: false,
      cachedPrediction: {
        ...cachedNoFromCache,
        runId: 'run_adopt_1',
        predictions: [
          { id: 'global:demo', name: 'demo', displayTitle: '演示 Skill', slashCommand: '/demo', confidence: 'high', reason: '合适', prompt: '/demo test' }
        ]
      }
    };
    const origBridgeCall = widget;
    void origBridgeCall;
    // Test adoption reporting via fresh widget instance with card click
    const adoptDom = createWidgetTestDom('/c/conv-adopt');
    let adoptWidget = null;
    try {
      adoptWidget = createComposerSkillWidget({
        bundleHash: 'v-adopt',
        bridgeCall(raw) {
          const req = JSON.parse(raw);
          if (req.action === 'predict.status') {
            queueMicrotask(() => adoptWidget.resolveBridge(req.id, {
              ok: true,
              hasTranscript: true,
              readyForAutoPredict: false,
              transcriptSignature: 'sig-adopt',
              settings: { autoPredict: false, autoContextAdvice: false },
              cachedPrediction: {
                transcriptSignature: 'sig-adopt',
                runId: 'run_adopt_1',
                predictions: [{ id: 'global:demo', name: 'demo', displayTitle: '演示 Skill', slashCommand: '/demo', confidence: 'high', reason: '合适', prompt: '/demo test' }]
              }
            }));
          } else if (req.action === 'predict.history.adopt') {
            adoptCalls.push(req.params);
            queueMicrotask(() => adoptWidget.resolveBridge(req.id, { ok: true, adopted: true }));
          }
        }
      });
      await new Promise(r => setTimeout(r, 10));
      document.querySelector('.agy-sg-trigger').click();
      await new Promise(r => setTimeout(r, 10));
      const adoptCard = document.getElementById('agy-skill-guide-popover')?.querySelector('.agy-sg-card');
      assert.ok(adoptCard);
      adoptCard.click();
      await new Promise(r => setTimeout(r, 10));
      assert.deepEqual(adoptCalls, [{
        runId: 'run_adopt_1',
        conversationId: 'conv-adopt',
        skillId: 'global:demo',
        skillName: '演示 Skill'
      }]);
    } finally {
      adoptDom.restore(adoptWidget);
    }

    assert.equal(pendingSkills.length, 0);
    assert.equal(pendingGuides.length, 0);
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
      const m = sel.match(/^([a-z]+)?\[([^=\]]+)(?:="([^"]*)")?\]$/i);
      if (m) {
        if (m[1] && this.tagName !== m[1].toUpperCase()) return false;
        return m[3] === undefined ? this.attrs.has(m[2]) : this.attrs.get(m[2]) === m[3];
      }
      return /^[a-z]+$/i.test(sel) ? this.tagName === sel.toUpperCase() : false;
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

    // 2. Closing popover via trigger toggle, switching to conv-B, and reopening clears conv-A's predictResult
    document.querySelector('.agy-sg-trigger').click();
    globalThis.location.pathname = '/c/conv-B';
    document.querySelector('.agy-sg-trigger').click();
    pop = document.getElementById('agy-skill-guide-popover');
    await new Promise(r => setTimeout(r, 10));
    assert.equal(pop.querySelectorAll('.agy-sg-card-title').length, 0);

    // 3. Switching conversations while predict.run is in-flight isolates conv-B
    globalThis.location.pathname = '/c/conv-A';
    pollCb();
    await new Promise(r => setTimeout(r, 10));
    pop.querySelector('[data-sg-predict-run="true"]').click();
    assert.equal(pendingPredictRun.length, 1);
    const loadingBtnRun = pop.querySelector('[data-sg-predict-run="true"]');
    assert.equal(loadingBtnRun.textContent, '预测');
    assert.equal(loadingBtnRun.disabled, true);
    assert.equal(loadingBtnRun.getAttribute('aria-busy'), 'true');

    globalThis.location.pathname = '/c/conv-B';
    pollCb();
    await new Promise(r => setTimeout(r, 10));
    const btnRun = pop.querySelector('[data-sg-predict-run="true"]');
    assert.equal(btnRun.textContent, '预测');
    assert.equal(btnRun.getAttribute('aria-label'), '预测下一步');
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
    assert.equal(pendingGuides.length, 0);
    assert.equal(guidesCalls.length, 0);
  } finally {
    dom.restore(widget);
  }
});

test('createComposerSkillWidget omits stage text and renders empty recommendation notice when predictions array is empty', async () => {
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
    assert.equal(triggerBtn.textContent, '');
    assert.equal(triggerBtn.getAttribute('aria-label'), 'Skill 助手');
    triggerBtn.click();
    await new Promise(r => setTimeout(r, 10));
    const pop = document.getElementById('agy-skill-guide-popover');
    assert.equal(pop.querySelector('[data-sg-model-chip="true"]'), null);
    assert.equal(pop.querySelector('.agy-sg-empty'), null);
    assert.doesNotMatch(pop.textContent, /点击「预测下一步」|内置 flash/);

    pop.querySelector('[data-sg-predict-run="true"]').click();
    await new Promise(r => setTimeout(r, 10));

    assert.doesNotMatch(pop.textContent, /当前阶段/);
    assert.equal(pop.querySelector('.agy-sg-stage-row'), null);
    assert.match(pop.textContent, /暂无需推荐 Skill/);
    assert.equal(triggerBtn.classList.contains('has-pred'), false);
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

test('createComposerSkillWidget renders Context Advisor card, inserts /compact focus, and creates new handoff conversation', async () => {
  const { createComposerSkillWidget } = await import('../lib/native-composer-widget.mjs');
  const dom = createWidgetTestDom('/c/conv-ctx-ui');
  let widget = null;
  try {
    const navigatedUrls = [];
    window.location = {
      assign(url) { navigatedUrls.push(url); }
    };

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

    const actions = [];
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
        actions.push(req.action);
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
        } else if (req.action === 'context.handoff.create') {
          queueMicrotask(() => widget.resolveBridge(req.id, {
            ok: true,
            sourceConversationId: 'conv-ctx-ui',
            conversationId: 'conv-handoff-new-1',
            url: '/c/conv-handoff-new-1',
            title: '交接：完成前端验证',
            prompt: '**当前目标**\n接着验证上下文卡片 UI。'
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
    assert.equal(pop.querySelector('[data-sg-context-handoff="true"]')?.textContent, '交接');

    // Dismissing clears warn dot, hides quiet bar, and keeps eval shortcut on predict bar (no standalone handoff)
    pop.querySelector('[data-sg-context-dismiss="true"]').click();
    assert.equal(triggerBtn.classList.contains('has-ctx-warn'), false);
    assert.equal(pop.querySelector('[data-sg-context-card="true"]'), null);
    assert.equal(pop.querySelector('[data-sg-context-handoff="true"]'), null);
    const evalBtn = pop.querySelector('[data-sg-context-eval="true"]');
    assert.equal(evalBtn?.textContent, '评估');
    assert.equal(evalBtn?.getAttribute('aria-label'), '评估上下文');
    assert.ok(evalBtn?.querySelector('svg'));

    // Re-evaluate switches advice to handoff
    pop.querySelector('[data-sg-context-eval="true"]').click();
    await new Promise(r => setTimeout(r, 15));
    assert.equal(triggerBtn.classList.contains('has-ctx-warn'), true);
    assert.equal(pop.querySelector('[data-sg-context-card="true"]').getAttribute('data-context-action'), 'handoff');
    assert.equal(pop.querySelector('[data-sg-context-handoff="true"]')?.textContent, '新建交接');

    // Clicking secondary /compact button inserts /compact and closes popover
    pop.querySelector('[data-sg-context-compact="true"]').click();
    assert.equal(insertedText, '/compact');

    // Reopen and click handoff -> calls context.handoff.create, closes popover, and navigates to new conversation
    insertedText = '';
    triggerBtn.click();
    await new Promise(r => setTimeout(r, 15));
    const pop2 = document.getElementById('agy-skill-guide-popover');
    pop2.querySelector('[data-sg-context-handoff="true"]').click();
    await new Promise(r => setTimeout(r, 15));

    assert.equal(document.getElementById('agy-skill-guide-popover'), null);
    assert.equal(insertedText, '');
    assert.deepEqual(navigatedUrls, ['/c/conv-handoff-new-1']);
    assert.match(document.body.querySelector('.agy-sg-toast')?.textContent || '', /已新建交接对话，正在跳转/);
    assert.equal(actions.includes('context.handoff.create'), true);
    assert.equal(actions.includes('context.handoff.draft'), false);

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
      assert.equal(stalePop.querySelector('[data-sg-context-card="true"]'), null);
      assert.doesNotMatch(stalePop.textContent, /上下文已更新/);
      assert.ok(stalePop.querySelector('[data-sg-context-eval="true"]'));
      assert.equal(stalePop.querySelector('[data-sg-context-compact="true"]'), null);
    } finally {
      staleDom.restore(staleWidget);
    }

    // Existing composer draft is preserved when clicking /compact (copied) + inline handoff error allows retry & prefers sidebar link navigation
    const origNavigatorDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    const draftDom = createWidgetTestDom('/c/conv-ctx-draft');
    let draftWidget = null;
    try {
      let sidebarClicked = false;
      const sidebarLink = document.createElement('a');
      sidebarLink.setAttribute('href', '/c/conv-handoff-retry-1');
      sidebarLink.addEventListener('click', () => { sidebarClicked = true; });
      document.body.appendChild(sidebarLink);

      const draftText = '正在写一半的消息';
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

      let failCreateOnce = true;
      let createCalls = 0;

      draftWidget = createComposerSkillWidget({
        bundleHash: 'v-ctx-draft',
        bridgeCall(raw) {
          const req = JSON.parse(raw);
          if (req.action === 'predict.status') {
            queueMicrotask(() => draftWidget.resolveBridge(req.id, {
              ok: true,
              hasTranscript: true,
              readyForAutoPredict: false,
              transcriptSignature: 'sig-d1',
              settings: { effectiveChannel: 'antigravity', effectiveModel: 'flash_lite', autoPredict: false, autoContextAdvice: false },
              cachedPrediction: null
            }));
          } else if (req.action === 'context.status') {
            queueMicrotask(() => draftWidget.resolveBridge(req.id, {
              ok: true,
              hasTranscript: true,
              transcriptSignature: 'sig-d1',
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
          } else if (req.action === 'context.handoff.create') {
            createCalls += 1;
            if (failCreateOnce) {
              failCreateOnce = false;
              queueMicrotask(() => draftWidget.resolveBridge(req.id, { ok: false, error: '临时创建失败' }));
            } else {
              queueMicrotask(() => draftWidget.resolveBridge(req.id, {
                ok: true,
                sourceConversationId: 'conv-ctx-draft',
                conversationId: 'conv-handoff-retry-1',
                url: '/c/conv-handoff-retry-1',
                title: '交接标题',
                prompt: '生成的交接摘要内容'
              }));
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

      // Clicking 交接 on transient error shows inline error without closing popover, and retrying creates + clicks sidebar link
      dPop.querySelector('[data-sg-context-handoff="true"]').click();
      await new Promise(r => setTimeout(r, 15));
      assert.equal(createCalls, 1);
      assert.equal(dPop.querySelector('[data-sg-handoff-error="true"]')?.textContent, '临时创建失败');
      assert.ok(document.getElementById('agy-skill-guide-popover'));

      dPop.querySelector('[data-sg-context-handoff="true"]').click();
      await new Promise(r => setTimeout(r, 15));
      assert.equal(createCalls, 2);
      assert.equal(document.getElementById('agy-skill-guide-popover'), null);
      assert.equal(sidebarClicked, true);
      assert.equal(draftText, '正在写一半的消息');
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

function createLexicalMockEnv({ initialText = '', trailingSpaceOnMention = true, menuMounted = true, doubleBuffered = false, populateInitialOptions = false } = {}) {
  const nodes = initialText
    ? [{ text: initialText, type: 'text' }]
    : [];
  const selectedMentions = [];
  const queryChanges = [];
  let focusCalls = 0;

  const getJoinedText = () => nodes.map(n => n.text).join('');
  const makeNodeHandle = idx => ({
    getTextContent: () => nodes[idx]?.text ?? '',
    splitText(offset) {
      const target = nodes[idx];
      if (!target || offset <= 0 || offset >= target.text.length) return [];
      const firstText = target.text.slice(0, offset);
      const secondText = target.text.slice(offset);
      target.text = firstText;
      nodes.splice(idx + 1, 0, { text: secondText, type: 'text' });
      return [makeNodeHandle(idx), makeNodeHandle(idx + 1)];
    },
    replace(replacement) {
      nodes[idx] = { text: replacement.text, type: 'mention', name: replacement.name };
    }
  });

  const editor = {
    get textContent() { return getJoinedText(); },
    focus() { focusCalls += 1; },
    __lexicalEditor: {
      getEditorState() {
        return {
          _nodeMap: new Map([['root', {
            getTextContent: () => getJoinedText(),
            getLastDescendant() {
              return nodes.length ? makeNodeHandle(nodes.length - 1) : null;
            },
            selectEnd() {
              return {
                insertText(t) {
                  if (nodes.length && nodes[nodes.length - 1].type === 'text') {
                    nodes[nodes.length - 1].text += t;
                  } else {
                    nodes.push({ text: t, type: 'text' });
                  }
                }
              };
            }
          }]]),
          read(fn) { return fn(); }
        };
      },
      update(fn) { fn(); }
    }
  };

  const makeOpt = (kind, name) => (kind === 'slashCommand'
    ? { key: name, item: { scopeItem: { case: 'slashCommand', value: { info: { name } } } } }
    : { key: name, item: { scopeItem: { case: 'recipe', value: { title: name, name } } } });

  const allOptions = [
    makeOpt('slashCommand', 'compact-extra'),
    makeOpt('slashCommand', 'compact'),
    makeOpt('recipe', 'interface-review'),
    makeOpt('recipe', 'pstack-blast-radius'),
    makeOpt('recipe', 'pstack-architect')
  ];

  const menuProps = menuMounted ? {
    options: [],
    selectOptionAndCleanUp(opt) {
      const names = [];
      const sc = opt.item?.scopeItem;
      if (sc?.case === 'slashCommand') names.push(sc.value.info.name);
      if (sc?.case === 'recipe') names.push(sc.value.title);
      const name = names[0] || opt.key;
      selectedMentions.push(name);
      // Replace trailing /<cmd> in the last text node with a mention node
      const lastIdx = nodes.length - 1;
      const suffix = trailingSpaceOnMention ? ' ' : '';
      if (lastIdx >= 0 && nodes[lastIdx].type === 'text') {
        const needle = `/${name}`;
        const pos = nodes[lastIdx].text.lastIndexOf(needle);
        if (pos >= 0) {
          const before = nodes[lastIdx].text.slice(0, pos);
          const replaced = [];
          if (before) replaced.push({ text: before, type: 'text' });
          replaced.push({ text: `[mention:/${name}]${suffix}`, type: 'mention', name });
          nodes.splice(lastIdx, 1, ...replaced);
        }
      }
    }
  } : null;

  const pluginProps = {
    options: populateInitialOptions ? [...allOptions] : [],
    triggerFn: p => (p ? ['/', p] : null),
    onQueryChange(q) {
      queryChanges.push(q);
      if (q) {
        const filtered = allOptions.filter(o => o.key.includes(q));
        pluginProps.options = filtered;
        if (menuProps) menuProps.options = filtered;
      } else {
        pluginProps.options = [];
        if (menuProps) menuProps.options = [];
      }
    },
    onSelectOption(opt, queryNode, cleanup) {
      const sc = opt.item?.scopeItem;
      const name = sc?.case === 'slashCommand' ? sc.value.info.name : sc?.value?.title;
      selectedMentions.push(name);
      const suffix = trailingSpaceOnMention ? ' ' : '';
      queryNode?.replace?.({ text: `[mention:/${name}]${suffix}`, name });
      cleanup?.();
    }
  };

  const makeTree = opts => {
    const rootStateNode = { current: null };
    const rootFiber = { return: null, stateNode: rootStateNode };
    const composerFiber = { return: rootFiber, memoizedProps: { initialConfig: {} } };
    const menuChildFiber = menuProps ? { return: null, memoizedProps: { menuProps }, child: null, sibling: null } : null;
    const pluginFiber = {
      return: composerFiber,
      memoizedProps: opts.active ? pluginProps : { ...pluginProps, options: [] },
      child: menuChildFiber,
      sibling: null
    };
    if (menuChildFiber) menuChildFiber.return = pluginFiber;
    composerFiber.child = pluginFiber;
    const editorFiber = { return: composerFiber };
    return { rootFiber, rootStateNode, editorFiber };
  };

  const treeA = makeTree({ active: !doubleBuffered });
  const treeB = doubleBuffered ? makeTree({ active: true }) : null;
  if (doubleBuffered) {
    treeA.rootStateNode.current = treeB.rootFiber;
    treeB.rootStateNode.current = treeB.rootFiber;
    treeA.editorFiber.alternate = treeB.editorFiber;
  } else {
    treeA.rootStateNode.current = treeA.rootFiber;
  }

  editor.__reactFiber$mock = treeA.editorFiber;
  const card = { querySelector: () => editor };

  return { card, editor, nodes, selectedMentions, queryChanges, getJoinedText, getFocusCalls: () => focusCalls };
}

test('insertPromptIntoComposer bypasses typeahead for plain text and file paths', async () => {
  const env = createLexicalMockEnv();
  assert.equal(await insertPromptIntoComposer(env.card, '普通说明文本'), true);
  assert.equal(env.getJoinedText(), '普通说明文本');
  assert.equal(env.selectedMentions.length, 0);

  const envPath = createLexicalMockEnv();
  assert.equal(await insertPromptIntoComposer(envPath.card, '/Users/foo/bar.js'), true);
  assert.equal(envPath.getJoinedText(), '/Users/foo/bar.js');
  assert.equal(envPath.selectedMentions.length, 0);
});

test('insertPromptIntoComposer commits exact slash mention for bare /compact and avoids double space', async () => {
  const bareEnv = createLexicalMockEnv({ trailingSpaceOnMention: true });
  assert.equal(await insertPromptIntoComposer(bareEnv.card, '/compact', undefined, { pollMs: 5, timeoutMs: 80 }), true);
  assert.deepEqual(bareEnv.selectedMentions, ['compact']);
  assert.equal(bareEnv.getJoinedText(), '[mention:/compact] ');
  assert.ok(bareEnv.getFocusCalls() >= 1);

  const focusTrailingSpaceEnv = createLexicalMockEnv({ trailingSpaceOnMention: true });
  assert.equal(await insertPromptIntoComposer(focusTrailingSpaceEnv.card, '/compact 保留要点', undefined, { pollMs: 5, timeoutMs: 80 }), true);
  assert.deepEqual(focusTrailingSpaceEnv.selectedMentions, ['compact']);
  assert.equal(focusTrailingSpaceEnv.getJoinedText(), '[mention:/compact] 保留要点');

  const focusNoTrailingSpaceEnv = createLexicalMockEnv({ trailingSpaceOnMention: false });
  assert.equal(await insertPromptIntoComposer(focusNoTrailingSpaceEnv.card, '/compact 保留要点', undefined, { pollMs: 5, timeoutMs: 80 }), true);
  assert.deepEqual(focusNoTrailingSpaceEnv.selectedMentions, ['compact']);
  assert.equal(focusNoTrailingSpaceEnv.getJoinedText(), '[mention:/compact] 保留要点');

  const existingTextEnv = createLexicalMockEnv({ initialText: '先看看', trailingSpaceOnMention: true });
  assert.equal(await insertPromptIntoComposer(existingTextEnv.card, '/interface-review 审查改动', undefined, { pollMs: 5, timeoutMs: 80 }), true);
  assert.deepEqual(existingTextEnv.selectedMentions, ['interface-review']);
  assert.equal(existingTextEnv.getJoinedText(), '先看看 [mention:/interface-review] 审查改动');
});

test('insertPromptIntoComposer handles double-buffered React fibers, direct fallback, and unknown commands', async () => {
  const dbEnv = createLexicalMockEnv({ doubleBuffered: true, trailingSpaceOnMention: true });
  assert.equal(await insertPromptIntoComposer(dbEnv.card, '/pstack-blast-radius 检查影响', undefined, { pollMs: 5, timeoutMs: 80 }), true);
  assert.deepEqual(dbEnv.selectedMentions, ['pstack-blast-radius']);
  assert.equal(dbEnv.getJoinedText(), '[mention:/pstack-blast-radius] 检查影响');

  const directEnv = createLexicalMockEnv({ initialText: '前缀', menuMounted: false, trailingSpaceOnMention: false });
  assert.equal(
    await insertPromptIntoComposer(directEnv.card, '/compact 收口上下文', undefined, { pollMs: 5, directFallbackMs: 10, timeoutMs: 80 }),
    true
  );
  assert.deepEqual(directEnv.selectedMentions, ['compact']);
  assert.equal(directEnv.nodes.some(n => n.type === 'mention' && n.name === 'compact'), true);
  assert.equal(directEnv.getJoinedText(), '前缀 [mention:/compact] 收口上下文');

  const unknownEnv = createLexicalMockEnv();
  assert.equal(
    await insertPromptIntoComposer(unknownEnv.card, '/nonexistent 继续', undefined, { pollMs: 10, timeoutMs: 40, directFallbackMs: 20 }),
    true
  );
  assert.deepEqual(unknownEnv.selectedMentions, []);
  assert.equal(unknownEnv.getJoinedText(), '/nonexistent 继续');
});

test('createComposerSkillWidget guards handoff navigation across route change and syncs closed-widget settings', async () => {
  const { createComposerSkillWidget } = await import('../lib/native-composer-widget.mjs');
  const dom = createWidgetTestDom('/c/conv-origin');
  let widget = null;
  try {
    const navigatedUrls = [];
    window.location = {
      assign(url) { navigatedUrls.push(url); }
    };

    let resolveCreate = null;
    const statusActions = [];

    widget = createComposerSkillWidget({
      bundleHash: 'v-sync-route',
      bridgeCall(raw) {
        const req = JSON.parse(raw);
        statusActions.push(req.action);
        if (req.action === 'predict.status') {
          queueMicrotask(() => widget.resolveBridge(req.id, {
            ok: true,
            hasTranscript: true,
            readyForAutoPredict: false,
            transcriptSignature: 'sig-1',
            settings: { effectiveChannel: 'antigravity', effectiveModel: 'flash_lite', autoPredict: false, autoContextAdvice: false },
            cachedPrediction: null
          }));
        } else if (req.action === 'context.status') {
          queueMicrotask(() => widget.resolveBridge(req.id, {
            ok: true,
            hasTranscript: true,
            transcriptSignature: 'sig-1',
            readyForAutoEvaluate: false,
            autoContextAdvice: false,
            gate: { shouldAutoEvaluate: false, triggers: [], metrics: { formattedTokens: '160k', userTurns: 14 } },
            cachedAdvice: {
              conversationId: 'conv-origin',
              transcriptSignature: 'sig-1',
              action: 'handoff',
              timing: 'now',
              confidence: 0.9,
              reason: '建议交接',
              shouldSurface: true,
              updatedAt: '2026-12-09T02:00:00.000Z'
            }
          }));
        } else if (req.action === 'context.handoff.create') {
          resolveCreate = () => widget.resolveBridge(req.id, {
            ok: true,
            sourceConversationId: 'conv-origin',
            conversationId: 'conv-stale-new',
            url: '/c/conv-stale-new',
            title: '旧会话标题',
            prompt: '旧会话交接内容'
          });
        }
      }
    });

    await new Promise(r => setTimeout(r, 15));
    statusActions.length = 0;

    // 1. Enabling automation settings from Control Page triggers status sync even when popover is closed
    widget.syncPredictSettings({ autoPredict: true, autoContextAdvice: true });
    await new Promise(r => setTimeout(r, 15));
    assert.ok(statusActions.includes('predict.status'));
    assert.ok(statusActions.includes('context.status'));

    // 2. Navigating to another conversation before context.handoff.create resolves drops stale navigation
    document.querySelector('.agy-sg-trigger').click();
    await new Promise(r => setTimeout(r, 15));
    const pop = document.getElementById('agy-skill-guide-popover');
    pop.querySelector('[data-sg-context-handoff="true"]').click();
    assert.ok(resolveCreate);

    globalThis.location.pathname = '/c/conv-other';
    resolveCreate();
    await new Promise(r => setTimeout(r, 15));
    assert.deepEqual(navigatedUrls, []);
  } finally {
    dom.restore(widget);
  }
});

test('createComposerSkillWidget lights up .has-pred dot only when high-confidence prediction exists', async () => {
  const { createComposerSkillWidget } = await import('../lib/native-composer-widget.mjs');
  const dom = createWidgetTestDom('/c/conv-dot-confidence');
  let widget = null;
  try {
    let nextConfidence = 'medium';
    widget = createComposerSkillWidget({
      bundleHash: 'v-dot-confidence',
      bridgeCall(raw) {
        const req = JSON.parse(raw);
        if (req.action === 'predict.status') {
          queueMicrotask(() => widget.resolveBridge(req.id, {
            ok: true,
            hasTranscript: true,
            readyForAutoPredict: false,
            transcriptSignature: 'sig-1',
            stale: false,
            settings: { effectiveChannel: 'antigravity', effectiveModel: 'flash_lite', autoPredict: false },
            cachedPrediction: {
              updatedAt: '2026-12-09T07:00:00.000Z',
              transcriptSignature: 'sig-1',
              stage: '微调',
              predictions: [{ name: 'better-writing', displayTitle: '文案优化', confidence: 'medium', reason: '轻量可选', prompt: '/better-writing' }]
            }
          }));
        } else if (req.action === 'context.status') {
          queueMicrotask(() => widget.resolveBridge(req.id, {
            ok: true,
            hasTranscript: true,
            transcriptSignature: 'sig-1',
            readyForAutoEvaluate: false,
            autoContextAdvice: false,
            gate: { shouldAutoEvaluate: false, triggers: [], metrics: {} },
            cachedAdvice: null
          }));
        } else if (req.action === 'predict.run') {
          queueMicrotask(() => widget.resolveBridge(req.id, {
            ok: true,
            prediction: {
              updatedAt: '2026-12-09T07:01:00.000Z',
              transcriptSignature: 'sig-2',
              stage: '推进',
              predictions: [{ name: 'toy', displayTitle: 'Toy 发布', confidence: nextConfidence, reason: '明确可发布', prompt: '/toy' }]
            }
          }));
        }
      }
    });

    await new Promise(r => setTimeout(r, 15));
    const triggerBtn = document.querySelector('.agy-sg-trigger');
    triggerBtn.click();
    await new Promise(r => setTimeout(r, 15));

    // Medium-only prediction renders inside popover but does NOT light up .has-pred
    const pop = document.getElementById('agy-skill-guide-popover');
    assert.match(pop.textContent, /文案优化/);
    assert.equal(triggerBtn.classList.contains('has-pred'), false);

    // High-confidence prediction DOES light up .has-pred
    nextConfidence = 'high';
    pop.querySelector('[data-sg-predict-run="true"]').click();
    await new Promise(r => setTimeout(r, 15));
    assert.match(pop.textContent, /Toy 发布/);
    assert.equal(triggerBtn.classList.contains('has-pred'), true);
  } finally {
    dom.restore(widget);
  }
});

test('normalizeLeadingSlashPrompt and insertPromptIntoComposer hoist inline or missing slash commands', async () => {
  assert.equal(normalizeLeadingSlashPrompt('使用 `/pstack-architect` 先梳理两套方案', '/pstack-architect'), '/pstack-architect 先梳理两套方案');
  assert.equal(normalizeLeadingSlashPrompt('先梳理两套方案', '/pstack-architect'), '/pstack-architect 先梳理两套方案');
  assert.equal(normalizeLeadingSlashPrompt('查看 /Users/foo/pstack-architect/SKILL.md', '/pstack-architect'), '/pstack-architect 查看 /Users/foo/pstack-architect/SKILL.md');
  assert.equal(normalizeLeadingSlashPrompt('无命令纯文本', ''), '无命令纯文本');

  // 1. Explicit slashCommand option hoists inline slash even when initial plugin options are empty
  const explicitInlineEnv = createLexicalMockEnv({ trailingSpaceOnMention: true, populateInitialOptions: false });
  assert.equal(
    await insertPromptIntoComposer(
      explicitInlineEnv.card,
      '使用 `/pstack-architect` 先梳理两套方案',
      undefined,
      { pollMs: 5, timeoutMs: 80, slashCommand: '/pstack-architect' }
    ),
    true
  );
  assert.deepEqual(explicitInlineEnv.selectedMentions, ['pstack-architect']);
  assert.equal(explicitInlineEnv.getJoinedText(), '[mention:/pstack-architect] 先梳理两套方案');

  // 2. Explicit slashCommand option prepends missing slash command
  const explicitMissingEnv = createLexicalMockEnv({ trailingSpaceOnMention: true, populateInitialOptions: false });
  assert.equal(
    await insertPromptIntoComposer(
      explicitMissingEnv.card,
      '先梳理两套方案',
      undefined,
      { pollMs: 5, timeoutMs: 80, slashCommand: '/pstack-architect' }
    ),
    true
  );
  assert.deepEqual(explicitMissingEnv.selectedMentions, ['pstack-architect']);
  assert.equal(explicitMissingEnv.getJoinedText(), '[mention:/pstack-architect] 先梳理两套方案');

  // 3. Without slashCommand option, known inline slash command in plugin options is hoisted
  const autoHoistEnv = createLexicalMockEnv({ trailingSpaceOnMention: true, populateInitialOptions: true });
  assert.equal(
    await insertPromptIntoComposer(
      autoHoistEnv.card,
      '使用 /pstack-blast-radius 检查影响',
      undefined,
      { pollMs: 5, timeoutMs: 80 }
    ),
    true
  );
  assert.deepEqual(autoHoistEnv.selectedMentions, ['pstack-blast-radius']);
  assert.equal(autoHoistEnv.getJoinedText(), '[mention:/pstack-blast-radius] 检查影响');

  // 4. Without slashCommand option, file path is NOT treated as a slash command or mangled
  const pathEnv = createLexicalMockEnv({ trailingSpaceOnMention: true, populateInitialOptions: true });
  assert.equal(
    await insertPromptIntoComposer(
      pathEnv.card,
      '查看 /Users/foo/pstack-blast-radius/SKILL.md',
      undefined,
      { pollMs: 5, timeoutMs: 80 }
    ),
    true
  );
  assert.deepEqual(pathEnv.selectedMentions, []);
  assert.equal(pathEnv.getJoinedText(), '查看 /Users/foo/pstack-blast-radius/SKILL.md');
});

test('createComposerSkillWidget normalizes prediction card tooltip and inserts leading slash mention on click', async () => {
  const { createComposerSkillWidget } = await import('../lib/native-composer-widget.mjs');
  const dom = createWidgetTestDom('/c/conv-card-slash');
  let widget = null;
  try {
    const lexEnv = createLexicalMockEnv({ trailingSpaceOnMention: true, populateInitialOptions: false });
    const cardEl = document.querySelector('.surface-composer-card');
    const origCardQuery = cardEl.querySelector.bind(cardEl);
    cardEl.querySelector = sel => (sel.includes('data-lexical-editor') ? lexEnv.editor : origCardQuery(sel));

    widget = createComposerSkillWidget({
      bundleHash: 'v-card-slash',
      bridgeCall(raw) {
        const req = JSON.parse(raw);
        if (req.action === 'predict.status') {
          queueMicrotask(() => widget.resolveBridge(req.id, {
            ok: true,
            hasTranscript: true,
            readyForAutoPredict: false,
            transcriptSignature: 'sig-card-slash',
            stale: false,
            settings: { effectiveChannel: 'antigravity', effectiveModel: 'flash_lite', autoPredict: false },
            cachedPrediction: {
              updatedAt: '2026-12-09T07:05:00.000Z',
              transcriptSignature: 'sig-card-slash',
              runId: 'run_slash_1',
              stage: '方案对比',
              predictions: [{
                id: 'plugin:agy-pstack/pstack-architect',
                name: 'pstack-architect',
                displayTitle: '架构对比',
                slashCommand: '/pstack-architect',
                confidence: 'high',
                reason: '先对比两套方案',
                prompt: '使用 /pstack-architect 先梳理两套方案'
              }]
            }
          }));
        } else if (req.action === 'context.status') {
          queueMicrotask(() => widget.resolveBridge(req.id, {
            ok: true,
            hasTranscript: true,
            transcriptSignature: 'sig-card-slash',
            readyForAutoEvaluate: false,
            autoContextAdvice: false,
            gate: { shouldAutoEvaluate: false, triggers: [], metrics: {} },
            cachedAdvice: null
          }));
        } else if (req.action === 'predict.history.adopt') {
          queueMicrotask(() => widget.resolveBridge(req.id, { ok: true, adopted: true }));
        }
      }
    });

    await new Promise(r => setTimeout(r, 15));
    document.querySelector('.agy-sg-trigger').click();
    await new Promise(r => setTimeout(r, 15));

    const predCard = document.getElementById('agy-skill-guide-popover')?.querySelector('.agy-sg-card');
    assert.ok(predCard);
    assert.equal(predCard.title, '/pstack-architect 先梳理两套方案');

    predCard.click();
    await new Promise(r => setTimeout(r, 80));
    assert.deepEqual(lexEnv.selectedMentions, ['pstack-architect']);
    assert.equal(lexEnv.getJoinedText(), '[mention:/pstack-architect] 先梳理两套方案');
  } finally {
    dom.restore(widget);
  }
});

test('createComposerSkillWidget navigates handoff conversations via SPA router or history without hard reload', async () => {
  const { createComposerSkillWidget, findAntigravityRouter } = await import('../lib/native-composer-widget.mjs');

  const runHandoffCase = async ({ setupEnv, newId }) => {
    const dom = createWidgetTestDom('/c/conv-spa-src');
    let widget = null;
    const hardAssigns = [];
    const origPopState = globalThis.PopStateEvent;
    try {
      window.location = {
        assign(url) { hardAssigns.push(url); }
      };
      setupEnv?.();

      widget = createComposerSkillWidget({
        bundleHash: 'v-spa-nav',
        bridgeCall(raw) {
          const req = JSON.parse(raw);
          if (req.action === 'predict.status') {
            queueMicrotask(() => widget.resolveBridge(req.id, {
              ok: true,
              hasTranscript: true,
              readyForAutoPredict: false,
              transcriptSignature: 'sig-spa',
              settings: { effectiveChannel: 'antigravity', effectiveModel: 'flash_lite', autoPredict: false, autoContextAdvice: false },
              cachedPrediction: null
            }));
          } else if (req.action === 'context.status') {
            queueMicrotask(() => widget.resolveBridge(req.id, {
              ok: true,
              hasTranscript: true,
              transcriptSignature: 'sig-spa',
              readyForAutoEvaluate: false,
              autoContextAdvice: false,
              gate: { shouldAutoEvaluate: false, triggers: [], metrics: {} },
              cachedAdvice: {
                conversationId: 'conv-spa-src',
                transcriptSignature: 'sig-spa',
                action: 'handoff',
                timing: 'now',
                confidence: 0.95,
                reason: '适合新开交接会话',
                shouldSurface: true,
                updatedAt: '2026-12-10T07:00:00.000Z'
              }
            }));
          } else if (req.action === 'context.handoff.create') {
            queueMicrotask(() => widget.resolveBridge(req.id, {
              ok: true,
              sourceConversationId: 'conv-spa-src',
              conversationId: newId,
              url: `/c/${newId}`,
              title: 'SPA Handoff'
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
      document.querySelector('.agy-sg-trigger').click();
      await new Promise(r => setTimeout(r, 15));
      document.querySelector('[data-sg-context-handoff="true"]').click();
      await new Promise(r => setTimeout(r, 20));
      return { hardAssigns, discoveredRouter: findAntigravityRouter(document) };
    } finally {
      globalThis.PopStateEvent = origPopState;
      dom.restore(widget);
    }
  };

  // 1. Fiber router.navigate with /c/$cascadeId route param (no sidebar link present)
  const navCalls = [];
  const res1 = await runHandoffCase({
    newId: 'conv-spa-1',
    setupEnv() {
      const card = document.querySelector('.surface-composer-card');
      card.__reactFiber$test = {
        return: {
          memoizedProps: {
            router: {
              routesByPath: { '/c/$cascadeId': {} },
              navigate(opts) { navCalls.push(opts); return Promise.resolve(); },
              history: { push() { throw new Error('should not use history.push'); } }
            }
          }
        }
      };
    }
  });
  assert.ok(res1.discoveredRouter);
  assert.deepEqual(navCalls, [{ to: '/c/$cascadeId', params: { cascadeId: 'conv-spa-1' } }]);
  assert.deepEqual(res1.hardAssigns, []);

  // 2. Rejected router.navigate falls back cleanly to router.history.push without hard reload
  const historyPushCalls = [];
  const res2 = await runHandoffCase({
    newId: 'conv-spa-2',
    setupEnv() {
      const card = document.querySelector('.surface-composer-card');
      card.__reactFiber$test = {
        return: {
          dependencies: {
            firstContext: {
              memoizedValue: {
                routesByPath: { '/c/$cascadeId': {} },
                navigate() { return Promise.reject(new Error('route error')); },
                history: { push(url) { historyPushCalls.push(url); } }
              }
            }
          }
        }
      };
    }
  });
  assert.deepEqual(historyPushCalls, ['/c/conv-spa-2']);
  assert.deepEqual(res2.hardAssigns, []);

  // 3. No fiber router -> falls back to window.history.pushState + popstate without hard reload
  const pushStates = [];
  const dispatched = [];
  const res3 = await runHandoffCase({
    newId: 'conv-spa-3',
    setupEnv() {
      globalThis.PopStateEvent = class MockPopState {
        constructor(type) { this.type = type; }
      };
      window.history = {
        pushState(state, title, url) { pushStates.push({ state, title, url }); }
      };
      window.dispatchEvent = ev => { dispatched.push(ev.type); };
    }
  });
  assert.equal(res3.discoveredRouter, null);
  assert.deepEqual(pushStates, [{ state: null, title: '', url: '/c/conv-spa-3' }]);
  assert.deepEqual(dispatched, ['popstate']);
  assert.deepEqual(res3.hardAssigns, []);
});
