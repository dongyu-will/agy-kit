import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildXtermTheme,
  createTerminalPageWidget,
  extractWorkspacesFromSidebar,
  normalizeCssColorForXterm,
  TERMINAL_OPEN_HTML_ATTR,
  TERMINAL_PAGE_ATTR,
  TERMINAL_SIDEBAR_ATTR,
  TERMINAL_STYLE_ATTR,
  WS_TERM_GROUP_ATTR
} from '../lib/native-terminal-page.mjs';

function makeElement(tag, doc) {
  const attrs = new Map();
  const listeners = new Map();
  const children = [];
  const el = {
    tagName: String(tag).toUpperCase(),
    isConnected: true,
    children,
    parentNode: null,
    get parentElement() {
      return el.parentNode;
    },
    get nextElementSibling() {
      if (!el.parentNode) return null;
      const idx = el.parentNode.children.indexOf(el);
      return idx >= 0 && idx + 1 < el.parentNode.children.length ? el.parentNode.children[idx + 1] : null;
    },
    style: {},
    value: '',
    _text: '',
    get textContent() {
      if (children.length === 0) return el._text;
      return el._text + children.map(c => c.textContent).join('');
    },
    set textContent(v) {
      el._text = String(v ?? '');
      if (v === '') {
        for (const c of children) c.parentNode = null;
        children.length = 0;
      }
    },
    className: '',
    setAttribute(k, v) {
      attrs.set(k, String(v));
      if (k === 'class') el.className = String(v);
    },
    getAttribute(k) {
      return attrs.has(k) ? attrs.get(k) : null;
    },
    hasAttribute(k) {
      return attrs.has(k);
    },
    removeAttribute(k) {
      attrs.delete(k);
    },
    appendChild(child) {
      if (child.parentNode && child.parentNode !== el) {
        const idx = child.parentNode.children.indexOf(child);
        if (idx >= 0) child.parentNode.children.splice(idx, 1);
      }
      child.parentNode = el;
      child.isConnected = el.isConnected;
      children.push(child);
      return child;
    },
    insertBefore(child, ref) {
      if (!ref) return el.appendChild(child);
      if (child.parentNode) {
        const idx = child.parentNode.children.indexOf(child);
        if (idx >= 0) child.parentNode.children.splice(idx, 1);
      }
      const refIdx = children.indexOf(ref);
      child.parentNode = el;
      child.isConnected = el.isConnected;
      if (refIdx < 0) children.push(child);
      else children.splice(refIdx, 0, child);
      return child;
    },
    replaceChild(newChild, oldChild) {
      const idx = children.indexOf(oldChild);
      if (idx < 0) return el.appendChild(newChild);
      if (newChild.parentNode) {
        const prevIdx = newChild.parentNode.children.indexOf(newChild);
        if (prevIdx >= 0) newChild.parentNode.children.splice(prevIdx, 1);
      }
      oldChild.parentNode = null;
      oldChild.isConnected = false;
      newChild.parentNode = el;
      newChild.isConnected = el.isConnected;
      children[idx] = newChild;
      return oldChild;
    },
    remove() {
      el.isConnected = false;
      if (el.parentNode) {
        const idx = el.parentNode.children.indexOf(el);
        if (idx >= 0) el.parentNode.children.splice(idx, 1);
        el.parentNode = null;
      }
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      for (const fn of listeners.get(ev.type) || []) fn(ev);
    },
    click() {
      const ev = { type: 'click', target: el, stopPropagation() {}, preventDefault() {} };
      for (const fn of listeners.get('click') || []) fn(ev);
    },
    dblclick() {
      const ev = { type: 'dblclick', target: el, stopPropagation() {}, preventDefault() {} };
      for (const fn of listeners.get('dblclick') || []) fn(ev);
    },
    focus() {},
    select() {},
    contains(node) {
      let cur = node;
      while (cur) {
        if (cur === el) return true;
        cur = cur.parentNode;
      }
      return false;
    },
    closest(sel) {
      let cur = el;
      while (cur) {
        if (matchesSimpleSelector(cur, sel)) return cur;
        cur = cur.parentNode;
      }
      return null;
    },
    querySelector(sel) {
      return el.querySelectorAll(sel)[0] || null;
    },
    querySelectorAll(sel) {
      const out = [];
      const walk = node => {
        for (const child of node.children) {
          if (matchesSimpleSelector(child, sel)) out.push(child);
          walk(child);
        }
      };
      walk(el);
      return out;
    }
  };
  return el;
}

function matchesSimpleSelector(el, sel) {
  if (!el || !sel) return false;
  const parts = sel.split(',').map(s => s.trim()).filter(Boolean);
  if (parts.length > 1) return parts.some(p => matchesSimpleSelector(el, p));
  if (sel.startsWith('.')) {
    return String(el.className || '').split(/\s+/).includes(sel.slice(1));
  }
  const attrMatch = sel.match(/^([a-z]+)?\[([^=\]]+)(?:="([^"]*)")?\]$/i);
  if (attrMatch) {
    const [, tag, attr, val] = attrMatch;
    if (tag && el.tagName !== tag.toUpperCase()) return false;
    if (!el.hasAttribute(attr)) return false;
    if (val !== undefined && el.getAttribute(attr) !== val) return false;
    return true;
  }
  return el.tagName === sel.toUpperCase();
}

function createMockDoc() {
  const docListeners = new Map();
  const doc = {
    head: null,
    body: null,
    documentElement: null,
    defaultView: {
      matchMedia: () => ({ matches: true }),
      getComputedStyle: () => ({ backgroundColor: '#181a1f', color: '#e6edf3' }),
      navigator: { clipboard: { writeText: async () => {} } }
    },
    createElement: tag => makeElement(tag, doc),
    createElementNS: (_ns, tag) => makeElement(tag, doc),
    createTextNode: txt => {
      const t = makeElement('#text', doc);
      t._text = String(txt ?? '');
      return t;
    },
    querySelector: sel => doc.documentElement.querySelector(sel),
    querySelectorAll: sel => doc.documentElement.querySelectorAll(sel),
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchClick(target) {
      const ev = { type: 'click', target, stopPropagation() {}, preventDefault() {} };
      for (const fn of docListeners.get('click') || []) fn(ev);
    }
  };
  doc.documentElement = makeElement('html', doc);
  doc.documentElement.className = 'dark';
  doc.head = makeElement('head', doc);
  doc.body = makeElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  return doc;
}

test('buildXtermTheme provides dark and light palettes', () => {
  const dark = buildXtermTheme(true);
  assert.equal(dark.background, '#181a1f');
  const light = buildXtermTheme(false);
  assert.equal(light.background, '#fafafa');

  assert.equal(normalizeCssColorForXterm('#1e1e1e'), '#1e1e1e');
  assert.equal(normalizeCssColorForXterm('rgb(24, 26, 31)'), 'rgb(24, 26, 31)');
  assert.equal(normalizeCssColorForXterm('rgba(0, 0, 0, 0)'), '');
  assert.equal(normalizeCssColorForXterm('transparent'), '');
  assert.equal(normalizeCssColorForXterm('oklch(0.2 0.01 250)', {}), '');
});

test('createTerminalPageWidget integrates new-conversation bar, workspace button, xterm page, background hide, and hot reload', async () => {
  const prevLocation = globalThis.location;
  const doc = createMockDoc();
  globalThis.location = { pathname: '/', search: '?project=proj-2' };

  const nav = doc.createElement('div');
  nav.setAttribute('role', 'navigation');
  const navLink = doc.createElement('a');
  navLink.setAttribute('href', '/plugins');
  nav.appendChild(navLink);

  const listEl = doc.createElement('div');
  listEl.setAttribute('data-testid', 'conversation-list-sidebar');
  const wsHeader = doc.createElement('div');
  wsHeader.setAttribute('data-sidebar-section-drop-id', 'proj-1');
  const wsCard = doc.createElement('button');
  wsCard.setAttribute('data-project-card', 'true');
  wsCard.setAttribute('data-project-label', 'alpha-repo');
  wsHeader.appendChild(wsCard);
  listEl.appendChild(wsHeader);
  nav.appendChild(listEl);

  const sheet = doc.createElement('div');
  sheet.className = 'agy-sheet';
  const composerCard = doc.createElement('div');
  composerCard.className = 'surface-composer-card';
  sheet.appendChild(composerCard);

  doc.body.appendChild(nav);
  doc.body.appendChild(sheet);

  const core = {
    storageService: { get: k => (k === 'new-convo-last-selected-project' ? 'proj-1' : null) },
    projectManagementService: {
      projectsStateProvider: {
        getState: () => [
          { project: { id: 'proj-1', name: 'alpha-repo', archived: false, sidecar: false, coordinator: false } },
          { project: { id: 'proj-2', name: 'beta-repo', archived: false, sidecar: false, coordinator: false } }
        ]
      }
    }
  };
  const store = {
    getState: () => ({
      sidebarProjects: {
        projects: [
          { id: 'proj-1', name: 'alpha-repo', folderUris: ['file:///tmp/alpha'] },
          { id: 'proj-2', name: 'beta-repo', folderUris: ['file:///tmp/beta'] }
        ]
      }
    })
  };
  listEl.__reactFiber$test = { memoizedProps: { value: { core, store } } };

  const extracted = extractWorkspacesFromSidebar(doc);
  assert.equal(extracted.workspaces.length, 2);
  assert.equal(extracted.lastProjectId, 'proj-1');

  const createdInstances = [];
  class MockTerminal {
    constructor(opts) {
      this.opts = opts;
      this.cols = 120;
      this.rows = 36;
      this.writes = [];
      this.cleared = 0;
      this.disposed = false;
      this._onData = null;
      this._keyHandler = null;
      this._hasSel = false;
      createdInstances.push(this);
    }
    loadAddon(addon) { this.addon = addon; }
    attachCustomKeyEventHandler(fn) { this._keyHandler = fn; }
    hasSelection() { return this._hasSel; }
    getSelection() { return 'copied-text'; }
    open(el) { this.container = el; }
    write(bytes) { this.writes.push(Buffer.from(bytes).toString('utf8')); }
    clear() { this.cleared += 1; }
    focus() {}
    onData(fn) {
      this._onData = fn;
      return { dispose: () => { this._onData = null; } };
    }
    dispose() { this.disposed = true; }
  }
  class MockFitAddon {
    fit() { this.fitted = true; }
  }

  const bridgeCalls = [];
  const sessions = [];
  let beforeOpenCalls = 0;

  const widget = createTerminalPageWidget({
    doc,
    version: '0.2.1',
    bundleHash: 'h1',
    enabled: () => true,
    onBeforeOpen: () => { beforeOpenCalls += 1; },
    TerminalClass: MockTerminal,
    FitAddonClass: MockFitAddon,
    callBridge: async (action, params) => {
      bridgeCalls.push({ action, params });
      if (action === 'terminal.list') {
        return { ok: true, sessions: [...sessions], config: { defaultPreset: 'pi', customCommand: '', fontSize: 13 } };
      }
      if (action === 'terminal.create') {
        const s = {
          id: `term_${sessions.length + 1}`,
          projectId: params.projectId || '',
          projectName: params.projectName || '',
          cwd: params.cwd || '/tmp/beta',
          title: `Pi · ${params.projectName || 'default'}`,
          preset: params.preset || 'pi',
          status: 'running',
          exitCode: null
        };
        sessions.push(s);
        return { ok: true, session: s, sessions: [...sessions], config: { defaultPreset: 'pi', customCommand: '', fontSize: 13 } };
      }
      if (action === 'terminal.attach') {
        const s = sessions.find(x => x.id === params.id);
        return {
          ok: Boolean(s),
          session: s,
          replayBase64: Buffer.from('welcome-pi\r\n').toString('base64'),
          sessions: [...sessions]
        };
      }
      if (action === 'terminal.rename') {
        const s = sessions.find(x => x.id === params.id);
        if (s) s.title = params.title;
        return { ok: true, session: s, sessions: [...sessions] };
      }
      if (action === 'terminal.close') {
        const idx = sessions.findIndex(x => x.id === params.id);
        if (idx >= 0) sessions.splice(idx, 1);
        return { ok: true, sessions: [...sessions] };
      }
      return { ok: true };
    }
  });

  try {
    // 1. New conversation mode bar and workspace button are mounted
    const openPiBtn = sheet.querySelector('[data-testid="agy-new-conv-open-pi"]');
    assert.ok(openPiBtn);
    const wsTermBtn = wsHeader.querySelector('[data-testid="agy-ws-term-btn"]');
    assert.ok(wsTermBtn);
    assert.equal(wsTermBtn.getAttribute('data-project-id'), 'proj-1');

    // 2. Clicking Pi 终端 on `/` creates a Pi terminal for ?project=proj-2
    openPiBtn.click();
    await new Promise(r => setTimeout(r, 20));

    assert.equal(beforeOpenCalls, 1);
    assert.equal(widget.status().open, true);
    assert.equal(doc.documentElement.getAttribute(TERMINAL_OPEN_HTML_ATTR), 'true');
    const page = sheet.querySelector(`[${TERMINAL_PAGE_ATTR}="true"]`);
    assert.ok(page);
    assert.equal(page.getAttribute('data-browser-occluder'), 'true');
    assert.ok(bridgeCalls.some(c => c.action === 'terminal.create' && c.params.projectId === 'proj-2' && c.params.preset === 'pi'));

    // 3. Replay and live stream data are written to xterm
    const term = createdInstances[0];
    assert.ok(term);
    assert.ok(term.writes.includes('welcome-pi\r\n'));

    widget.onTerminalEvent({
      type: 'data',
      id: 'term_1',
      dataBase64: Buffer.from('live-chunk').toString('base64')
    });
    assert.ok(term.writes.includes('live-chunk'));

    // 4. Key handling: Escape goes through to PTY; Cmd+K clears; Cmd+C copies selection
    assert.equal(term._keyHandler({ type: 'keydown', key: 'Escape' }), true);
    assert.equal(widget.status().open, true);
    assert.equal(term._keyHandler({ type: 'keydown', key: 'k', metaKey: true }), false);
    assert.equal(term.cleared, 1);
    term._hasSel = true;
    assert.equal(term._keyHandler({ type: 'keydown', key: 'c', metaKey: true }), false);

    // 5. Clicking native sidebar nav hides overlay (detaches, does NOT kill)
    doc.dispatchClick(navLink);
    assert.equal(widget.status().open, false);
    assert.equal(doc.documentElement.getAttribute(TERMINAL_OPEN_HTML_ATTR), null);
    assert.ok(bridgeCalls.some(c => c.action === 'terminal.detach' && c.params.id === 'term_1'));
    assert.equal(bridgeCalls.some(c => c.action === 'terminal.close'), false);

    // 6. Sidebar sessions section shows active terminal, supports rename and close
    const sb = nav.querySelector(`[${TERMINAL_SIDEBAR_ATTR}="true"]`);
    assert.ok(sb);
    const titleEl = sb.querySelector('.agy-term-sb-title');
    assert.ok(titleEl);
    titleEl.dblclick();
    const renameInput = sb.querySelector('[data-testid="agy-term-rename-input"]');
    assert.ok(renameInput);
    renameInput.value = 'Custom Pi';
    renameInput.dispatchEvent({ type: 'keydown', key: 'Enter', stopPropagation() {} });
    await new Promise(r => setTimeout(r, 15));
    assert.ok(bridgeCalls.some(c => c.action === 'terminal.rename' && c.params.title === 'Custom Pi'));

    // Re-open via workspace >_ button (should delegate preset to backend default)
    wsTermBtn.click();
    await new Promise(r => setTimeout(r, 20));
    assert.equal(widget.status().open, true);
    const wsCreateCall = bridgeCalls.findLast(c => c.action === 'terminal.create' && c.params.projectId === 'proj-1');
    assert.ok(wsCreateCall);
    assert.equal(wsCreateCall.params.preset, undefined);

    // Close active session via kill button
    const killBtn = sheet.querySelector('[data-testid="agy-term-kill"]');
    killBtn.click();
    await new Promise(r => setTimeout(r, 20));
    assert.ok(bridgeCalls.some(c => c.action === 'terminal.close'));

    // Hot-reload state preservation
    widget.dispose({ preserveHotState: true });
    assert.equal(sheet.querySelector(`[${TERMINAL_PAGE_ATTR}="true"]`), null);
    assert.equal(nav.querySelector(`[${TERMINAL_SIDEBAR_ATTR}="true"]`), null);
    delete globalThis.__agyTerminalHotState;
  } finally {
    widget.dispose({ preserveHotState: false });
    if (prevLocation === undefined) delete globalThis.location;
    else globalThis.location = prevLocation;
  }
});

test('createTerminalPageWidget buffers attach chunks by seq, isolates tab-switch input, preserves outside-of-project, and shows external errors', async () => {
  const prevLocation = globalThis.location;
  const doc = createMockDoc();
  globalThis.location = { pathname: '/', search: '?project=outside-of-project' };

  const nav = doc.createElement('div');
  nav.setAttribute('role', 'navigation');
  const listEl = doc.createElement('div');
  listEl.setAttribute('data-testid', 'conversation-list-sidebar');
  nav.appendChild(listEl);

  const sheet = doc.createElement('div');
  sheet.className = 'agy-sheet';
  const composerCard = doc.createElement('div');
  composerCard.className = 'surface-composer-card';
  sheet.appendChild(composerCard);

  doc.body.appendChild(nav);
  doc.body.appendChild(sheet);

  const core = {
    storageService: { get: () => 'proj-1' },
    projectManagementService: {
      projectsStateProvider: {
        getState: () => [
          { project: { id: 'proj-1', name: 'alpha-repo', archived: false, sidecar: false, coordinator: false } }
        ]
      }
    }
  };
  const store = {
    getState: () => ({
      sidebarProjects: { projects: [{ id: 'proj-1', name: 'alpha-repo', folderUris: ['file:///tmp/alpha'] }] }
    })
  };
  listEl.__reactFiber$test2 = { memoizedProps: { value: { core, store } } };

  const instances = [];
  class MockTerm2 {
    constructor() {
      this.cols = 100;
      this.rows = 30;
      this.writes = [];
      this.disposed = false;
      this._onData = null;
      instances.push(this);
    }
    loadAddon() {}
    attachCustomKeyEventHandler() {}
    open() {}
    write(b) { this.writes.push(Buffer.from(b).toString('utf8')); }
    focus() {}
    onData(fn) {
      this._onData = fn;
      return { dispose: () => { this._onData = null; } };
    }
    dispose() { this.disposed = true; }
  }

  let resolveSecondAttach = null;
  let failCreate = false;
  const inputs = [];
  const createPayloads = [];
  const sessions = [
    { id: 't1', projectId: '', projectName: '', cwd: '/Users/test', title: 'Pi 1', preset: 'pi', status: 'running' },
    { id: 't2', projectId: 'proj-1', projectName: 'alpha-repo', cwd: '/tmp/alpha', title: 'Pi 2', preset: 'pi', status: 'running' }
  ];

  const widget = createTerminalPageWidget({
    doc,
    enabled: () => true,
    TerminalClass: MockTerm2,
    FitAddonClass: class { fit() {} },
    callBridge: async (action, params) => {
      if (action === 'terminal.list') {
        return { ok: true, available: true, sessions: [...sessions], config: { defaultPreset: 'pi', customCommand: '', fontSize: 13 } };
      }
      if (action === 'terminal.create') {
        createPayloads.push(params);
        if (failCreate) return { ok: false, error: '终端会话数量已达上限 (16)' };
        return { ok: true, session: sessions[0], sessions: [...sessions] };
      }
      if (action === 'terminal.attach') {
        if (params.id === 't1') {
          return {
            ok: true,
            session: sessions[0],
            seq: 2,
            replayBase64: Buffer.from('replay-2|').toString('base64'),
            sessions: [...sessions]
          };
        }
        return await new Promise(resolve => {
          resolveSecondAttach = () => resolve({
            ok: true,
            session: sessions[1],
            seq: 5,
            replayBase64: Buffer.from('replay-5|').toString('base64'),
            sessions: [...sessions]
          });
        });
      }
      if (action === 'terminal.input') {
        inputs.push(params);
        return { ok: true };
      }
      return { ok: true };
    }
  });

  try {
    await new Promise(r => setTimeout(r, 15));

    // outside-of-project must NOT substitute alpha-repo
    const openPiBtn = sheet.querySelector('[data-testid="agy-new-conv-open-pi"]');
    openPiBtn.click();
    await new Promise(r => setTimeout(r, 20));
    assert.equal(createPayloads[0].projectId, '');

    // Switching to t2 disables old t1 onData immediately and buffers chunks arriving mid-attach
    const switchPromise = widget.openSession('t2');
    assert.equal(instances[0]._onData, null);
    widget.onTerminalEvent({ type: 'data', id: 't2', seq: 4, dataBase64: Buffer.from('stale-4|').toString('base64') });
    widget.onTerminalEvent({ type: 'data', id: 't2', seq: 6, dataBase64: Buffer.from('fresh-6|').toString('base64') });
    resolveSecondAttach();
    await switchPromise;

    assert.equal(instances[1].writes.join(''), 'replay-5|fresh-6|');
    instances[1]._onData('abc');
    assert.equal(inputs.at(-1)?.id, 't2');

    // External create failure surfaces toast when overlay is closed
    widget.hide();
    failCreate = true;
    openPiBtn.click();
    await new Promise(r => setTimeout(r, 20));
    const toast = doc.body.querySelector('[data-testid="agy-terminal-toast"]');
    assert.ok(toast);
    assert.match(toast.textContent, /上限/);
  } finally {
    widget.dispose({ preserveHotState: false });
    if (prevLocation === undefined) delete globalThis.location;
    else globalThis.location = prevLocation;
  }
});

test('createTerminalPageWidget mounts project terminals inline beside conversation rows and collapses/cleans up properly', async () => {
  const prevLocation = globalThis.location;
  const doc = createMockDoc();
  globalThis.location = { pathname: '/c/conv-1', search: '' };

  const nav = doc.createElement('div');
  nav.setAttribute('role', 'navigation');
  const listEl = doc.createElement('div');
  listEl.setAttribute('data-testid', 'conversation-list-sidebar');

  const projHost = doc.createElement('div');
  projHost.setAttribute('data-sidebar-section-drop-id', 'proj-1');
  const projCard = doc.createElement('button');
  projCard.setAttribute('data-project-card', 'true');
  projCard.setAttribute('data-project-label', 'alpha-repo');
  projCard.setAttribute('aria-expanded', 'true');
  const convRow = doc.createElement('div');
  convRow.setAttribute('data-testid', 'conversation-row-sidebar');
  projHost.appendChild(projCard);
  projHost.appendChild(convRow);

  const emptyRoot = doc.createElement('div');
  emptyRoot.setAttribute('data-agy-empty-workspaces', 'true');
  const emptyItem = doc.createElement('div');
  emptyItem.setAttribute('data-agy-empty-workspace-id', 'proj-empty');
  const emptyDrawer = doc.createElement('div');
  emptyDrawer.setAttribute('data-testid', 'agy-ew-drawer');
  emptyItem.appendChild(emptyDrawer);
  emptyRoot.appendChild(emptyItem);

  listEl.appendChild(projHost);
  listEl.appendChild(emptyRoot);
  nav.appendChild(listEl);

  const sheet = doc.createElement('div');
  sheet.className = 'agy-sheet';
  doc.body.appendChild(nav);
  doc.body.appendChild(sheet);

  const sessions = [
    { id: 't-proj1', projectId: 'proj-1', projectName: 'alpha-repo', cwd: '/tmp/alpha', title: 'Pi · alpha-repo', preset: 'pi', status: 'running' },
    { id: 't-empty', projectId: 'proj-empty', projectName: 'empty-repo', cwd: '/tmp/empty', title: 'Shell · empty-repo', preset: 'shell', status: 'running' }
  ];

  let sessionNotifies = 0;
  const widget = createTerminalPageWidget({
    doc,
    enabled: () => true,
    onSessionsChange: () => { sessionNotifies += 1; },
    TerminalClass: class {
      constructor() { this.cols = 100; this.rows = 30; }
      loadAddon() {}
      attachCustomKeyEventHandler() {}
      open() {}
      write() {}
      focus() {}
      onData() { return { dispose() {} }; }
      dispose() {}
    },
    FitAddonClass: class { fit() {} },
    callBridge: async (action, params) => {
      if (action === 'terminal.list') {
        return { ok: true, available: true, sessions: [...sessions], config: { defaultPreset: 'pi', customCommand: '', fontSize: 13 } };
      }
      if (action === 'terminal.attach') {
        const s = sessions.find(x => x.id === params.id);
        return { ok: true, session: s, replayBase64: '', seq: 0, sessions: [...sessions] };
      }
      return { ok: true };
    }
  });

  try {
    await new Promise(r => setTimeout(r, 20));
    assert.ok(sessionNotifies >= 1);
    assert.equal(widget.hasSessionsForProject('proj-1'), true);
    assert.equal(widget.hasSessionsForProject('proj-unknown'), false);

    // Inline group placed inside projHost right before convRow, with compact title, and NO top fallback section
    const nativeGroup = projHost.querySelector(`[${WS_TERM_GROUP_ATTR}="proj-1"]`);
    assert.ok(nativeGroup);
    assert.equal(nativeGroup.getAttribute('data-inline-host'), 'native-project');
    assert.equal(nativeGroup.nextElementSibling, convRow);
    assert.equal(nativeGroup.querySelector('.agy-term-sb-title').textContent, 'Pi');

    const emptyGroup = emptyDrawer.querySelector(`[${WS_TERM_GROUP_ATTR}="proj-empty"]`);
    assert.ok(emptyGroup);
    assert.equal(emptyGroup.getAttribute('data-inline-host'), 'empty-workspace');
    assert.equal(emptyGroup.querySelector('.agy-term-sb-title').textContent, 'Shell');

    assert.equal(nav.querySelector(`[${TERMINAL_SIDEBAR_ATTR}="true"]`), null);

    // Clicking an inline terminal row opens overlay and onDocClick does NOT prematurely close it
    const inlineRow = nativeGroup.querySelector('[data-testid="agy-term-sidebar-row"]');
    inlineRow.click();
    await new Promise(r => setTimeout(r, 15));
    assert.equal(widget.status().open, true);
    doc.dispatchClick(inlineRow);
    assert.equal(widget.status().open, true);

    // Collapsing native project hides inline group without falling back to standalone section
    projCard.setAttribute('aria-expanded', 'false');
    widget.sync();
    assert.equal(projHost.querySelector(`[${WS_TERM_GROUP_ATTR}="proj-1"]`), null);
    assert.equal(nav.querySelector(`[${TERMINAL_SIDEBAR_ATTR}="true"]`), null);

    // Expanding restores it; adding an ungrouped session shows ONLY ungrouped session in fallback section
    projCard.setAttribute('aria-expanded', 'true');
    widget.onTerminalEvent({
      type: 'sessions',
      sessions: [
        ...sessions,
        { id: 't-free', projectId: '', projectName: '', cwd: '/Users/test', title: 'Pi', preset: 'pi', status: 'running' }
      ]
    });
    assert.ok(projHost.querySelector(`[${WS_TERM_GROUP_ATTR}="proj-1"]`));
    const fallbackSb = nav.querySelector(`[${TERMINAL_SIDEBAR_ATTR}="true"]`);
    assert.ok(fallbackSb);
    assert.equal(fallbackSb.querySelectorAll('[data-testid="agy-term-sidebar-row"]').length, 1);

    widget.dispose({ preserveHotState: false });
    assert.equal(doc.querySelectorAll(`[${WS_TERM_GROUP_ATTR}]`).length, 0);
  } finally {
    widget.dispose({ preserveHotState: false });
    if (prevLocation === undefined) delete globalThis.location;
    else globalThis.location = prevLocation;
  }
});

test('createTerminalPageWidget opens optimistically, skips redundant attach on create, and reuses cached xterm with incremental sinceSeq', async () => {
  const prevLocation = globalThis.location;
  const doc = createMockDoc();
  globalThis.location = { pathname: '/', search: '' };

  const nav = doc.createElement('div');
  nav.setAttribute('role', 'navigation');
  const listEl = doc.createElement('div');
  listEl.setAttribute('data-testid', 'conversation-list-sidebar');
  nav.appendChild(listEl);

  const sheet = doc.createElement('div');
  sheet.className = 'agy-sheet';
  const composerCard = doc.createElement('div');
  composerCard.className = 'surface-composer-card';
  sheet.appendChild(composerCard);

  doc.body.appendChild(nav);
  doc.body.appendChild(sheet);

  const instances = [];
  class MockCachedTerm {
    constructor() {
      this.cols = 120;
      this.rows = 36;
      this.options = {};
      this.writes = [];
      this.resets = 0;
      this.refreshes = 0;
      this.focuses = 0;
      this.disposed = false;
      this._onData = null;
      instances.push(this);
    }
    loadAddon() {}
    attachCustomKeyEventHandler() {}
    open(el) { this.container = el; }
    write(b) { this.writes.push(Buffer.from(b).toString('utf8')); }
    reset() { this.resets += 1; }
    refresh() { this.refreshes += 1; }
    focus() { this.focuses += 1; }
    onData(fn) {
      this._onData = fn;
      return { dispose: () => { this._onData = null; } };
    }
    dispose() { this.disposed = true; }
  }

  let resolveCreate = null;
  let createCounter = 0;
  const sessions = [];
  const bridgeCalls = [];
  let deltaForT1 = '';

  const widget = createTerminalPageWidget({
    doc,
    enabled: () => true,
    TerminalClass: MockCachedTerm,
    FitAddonClass: class { fit() {} },
    callBridge: async (action, params) => {
      bridgeCalls.push({ action, params });
      if (action === 'terminal.list') {
        return { ok: true, available: true, sessions: [...sessions], config: { defaultPreset: 'pi', customCommand: '', fontSize: 13 } };
      }
      if (action === 'terminal.create') {
        createCounter += 1;
        const s = {
          id: `t_fast_${createCounter}`,
          projectId: '',
          projectName: '',
          cwd: '/tmp',
          title: `Pi ${createCounter}`,
          preset: params.preset || 'pi',
          status: 'running',
          seq: 0
        };
        if (createCounter === 1) {
          return await new Promise(resolve => {
            resolveCreate = () => {
              sessions.push(s);
              resolve({
                ok: true,
                attached: true,
                seq: 0,
                replayBase64: '',
                session: s,
                sessions: [...sessions],
                config: { defaultPreset: 'pi', customCommand: '', fontSize: 13 }
              });
            };
          });
        }
        sessions.push(s);
        return {
          ok: true,
          attached: true,
          seq: 0,
          replayBase64: '',
          session: s,
          sessions: [...sessions]
        };
      }
      if (action === 'terminal.attach') {
        const s = sessions.find(x => x.id === params.id);
        return {
          ok: Boolean(s),
          session: s,
          incremental: true,
          seq: deltaForT1 ? 2 : 1,
          replayBase64: deltaForT1 ? Buffer.from(deltaForT1).toString('base64') : '',
          sessions: [...sessions]
        };
      }
      return { ok: true };
    }
  });

  try {
    await new Promise(r => setTimeout(r, 15));

    // Clicking opens terminal page & loading indicator optimistically BEFORE terminal.create resolves
    const openPiBtn = sheet.querySelector('[data-testid="agy-new-conv-open-pi"]');
    openPiBtn.click();
    assert.equal(widget.status().open, true);
    assert.ok(sheet.querySelector(`[${TERMINAL_PAGE_ATTR}="true"]`));
    assert.ok(sheet.querySelector('[data-testid="agy-term-loading"]'));

    resolveCreate();
    await new Promise(r => setTimeout(r, 20));

    // Skipped terminal.attach on fast attached create
    assert.equal(bridgeCalls.filter(c => c.action === 'terminal.attach').length, 0);
    assert.equal(instances.length, 1);
    assert.ok(sheet.querySelector('[data-testid="agy-term-loading"]'));

    // First PTY byte arrives and clears loading indicator
    widget.onTerminalEvent({
      type: 'data',
      id: 't_fast_1',
      seq: 1,
      dataBase64: Buffer.from('pi-ready\r\n').toString('base64')
    });
    assert.equal(sheet.querySelector('[data-testid="agy-term-loading"]'), null);
    assert.equal(instances[0].writes.join(''), 'pi-ready\r\n');

    // Create a second session, then switch back to t_fast_1 via hide + openSession
    await widget.createAndOpen({ preset: 'shell' });
    assert.equal(instances.length, 2);
    assert.equal(instances[0].disposed, false);

    widget.hide();
    deltaForT1 = 'missed-delta';
    await widget.openSession('t_fast_1');

    // Reused cached Terminal instance for t_fast_1, passed sinceSeq=1, applied only delta
    assert.equal(instances.length, 2);
    const attachCall = bridgeCalls.findLast(c => c.action === 'terminal.attach');
    assert.equal(attachCall.params.id, 't_fast_1');
    assert.equal(attachCall.params.sinceSeq, 1);
    assert.equal(instances[0].resets, 0);
    assert.equal(instances[0].writes.join(''), 'pi-ready\r\nmissed-delta');
  } finally {
    widget.dispose({ preserveHotState: false });
    if (prevLocation === undefined) delete globalThis.location;
    else globalThis.location = prevLocation;
  }
});

test('createTerminalPageWidget scopes CSS tokens to workspace groups and renders activity indicators in sidebar and topbar', async () => {
  const prevLocation = globalThis.location;
  const doc = createMockDoc();
  globalThis.location = { pathname: '/c/conv-1', search: '' };

  const nav = doc.createElement('div');
  nav.setAttribute('role', 'navigation');
  const listEl = doc.createElement('div');
  listEl.setAttribute('data-testid', 'conversation-list-sidebar');

  const projHost = doc.createElement('div');
  projHost.setAttribute('data-sidebar-section-drop-id', 'proj-1');
  const projCard = doc.createElement('button');
  projCard.setAttribute('data-project-card', 'true');
  projCard.setAttribute('data-project-label', 'alpha-repo');
  projCard.setAttribute('aria-expanded', 'true');
  const convRow = doc.createElement('div');
  convRow.setAttribute('data-testid', 'conversation-row-sidebar');
  projHost.appendChild(projCard);
  projHost.appendChild(convRow);
  listEl.appendChild(projHost);
  nav.appendChild(listEl);

  const sheet = doc.createElement('div');
  sheet.className = 'agy-sheet';
  doc.body.appendChild(nav);
  doc.body.appendChild(sheet);

  const sessions = [
    { id: 't1', projectId: 'proj-1', projectName: 'alpha-repo', cwd: '/tmp/alpha', title: 'Pi · alpha-repo', preset: 'pi', status: 'running', activity: 'idle', activityKind: '', activityMessage: '' },
    { id: 't2', projectId: '', projectName: '', cwd: '/tmp/free', title: 'Pi · free', preset: 'pi', status: 'running', activity: 'idle', activityKind: '', activityMessage: '' }
  ];

  const widget = createTerminalPageWidget({
    doc,
    enabled: () => true,
    TerminalClass: class {
      constructor() { this.cols = 100; this.rows = 30; }
      loadAddon() {}
      attachCustomKeyEventHandler() {}
      open() {}
      write() {}
      focus() {}
      onData() { return { dispose() {} }; }
      dispose() {}
    },
    FitAddonClass: class { fit() {} },
    callBridge: async (action, params) => {
      if (action === 'terminal.list') {
        return { ok: true, available: true, sessions: sessions.map(s => ({ ...s })), config: { defaultPreset: 'pi', customCommand: '', fontSize: 13 } };
      }
      if (action === 'terminal.attach') {
        const s = sessions.find(x => x.id === params.id);
        return { ok: Boolean(s), session: s, replayBase64: '', seq: 0, sessions: sessions.map(x => ({ ...x })) };
      }
      return { ok: true };
    }
  });

  try {
    await new Promise(r => setTimeout(r, 20));

    // CSS tokens must be scoped to [data-agy-ws-term-group] so inline status dots have --agy-ok
    // and terminal viewport must have layout/paint containment + overscroll containment
    const styleEl = doc.querySelector(`style[${TERMINAL_STYLE_ATTR}="true"]`);
    assert.ok(styleEl);
    assert.ok(styleEl.textContent.includes(`[${WS_TERM_GROUP_ATTR}]`));
    assert.ok(styleEl.textContent.includes('contain: layout paint style'));
    assert.ok(styleEl.textContent.includes('overscroll-behavior: contain'));

    const findRow = id => doc.querySelector(`[data-agy-term-session-id="${id}"]`);

    // Initial idle state: green icon dot, no right-side state pill/spinner
    assert.equal(findRow('t1').getAttribute('data-session-activity'), 'idle');
    assert.equal(findRow('t1').querySelector('.agy-term-sb-status-dot').className, 'agy-term-sb-status-dot');
    assert.equal(findRow('t1').querySelector('[data-testid="agy-term-sidebar-state"]'), null);

    // Transition ONLY activity to working -> sidebar row must re-render with spinner
    sessions[0].activity = 'working';
    widget.onTerminalEvent({ type: 'sessions', sessions: sessions.map(s => ({ ...s })) });
    const workingRow = findRow('t1');
    assert.equal(workingRow.getAttribute('data-session-activity'), 'working');
    assert.match(workingRow.querySelector('.agy-term-sb-status-dot').className, /\bis-working\b/);
    assert.ok(workingRow.querySelector('.agy-term-spinner'));

    // Open t2 while t1 transitions to blocked, then done (unread in background)
    await widget.openSession('t2');
    sessions[0].activity = 'blocked';
    sessions[0].activityKind = 'permission';
    sessions[0].activityMessage = 'Run tests?';
    widget.onTerminalEvent({ type: 'sessions', sessions: sessions.map(s => ({ ...s })) });
    const blockedRow = findRow('t1');
    assert.equal(blockedRow.getAttribute('data-session-activity'), 'blocked');
    assert.equal(blockedRow.querySelector('.agy-term-sb-pill').textContent, '待确认');
    assert.match(blockedRow.title, /Run tests\?/);

    // Topbar tab for t1 reflects working spinner when t1 becomes working again
    sessions[0].activity = 'working';
    sessions[0].activityKind = '';
    sessions[0].activityMessage = '';
    widget.onTerminalEvent({ type: 'sessions', sessions: sessions.map(s => ({ ...s })) });
    const t1Tab = sheet.querySelector('[data-session-id="t1"]');
    assert.ok(t1Tab.querySelector('.agy-term-spinner'));

    // Background completion marks t1 as unread done until user opens t1
    sessions[0].activity = 'done';
    widget.onTerminalEvent({ type: 'sessions', sessions: sessions.map(s => ({ ...s })) });
    assert.equal(findRow('t1').getAttribute('data-session-activity'), 'done');
    assert.match(findRow('t1').querySelector('.agy-term-sb-badge-dot').className, /\bis-done\b/);

    await widget.openSession('t1');
    assert.equal(findRow('t1').getAttribute('data-session-activity'), 'idle');
    assert.equal(findRow('t1').querySelector('[data-testid="agy-term-sidebar-state"]'), null);

    // Background error shows error indicator
    await widget.openSession('t2');
    sessions[0].activity = 'error';
    sessions[0].activityMessage = 'API failed';
    widget.onTerminalEvent({ type: 'sessions', sessions: sessions.map(s => ({ ...s })) });
    assert.equal(findRow('t1').getAttribute('data-session-activity'), 'error');
    assert.match(findRow('t1').querySelector('.agy-term-sb-badge-dot').className, /\bis-error\b/);

    // Collapsed fallback sidebar shows spinner when an unplaced session (t2) is working
    sessions[1].activity = 'working';
    widget.onTerminalEvent({ type: 'sessions', sessions: sessions.map(s => ({ ...s })) });
    const fallbackSb = nav.querySelector(`[${TERMINAL_SIDEBAR_ATTR}="true"]`);
    fallbackSb.querySelector('.agy-term-sb-toggle').click();
    assert.ok(fallbackSb.querySelector('.agy-term-sb-toggle').querySelector('.agy-term-spinner'));

    // Exit resets visual activity to exited
    sessions[0].status = 'exited';
    sessions[0].activity = 'idle';
    widget.onTerminalEvent({ type: 'exit', id: 't1', exitCode: 0, sessions: sessions.map(s => ({ ...s })) });
    assert.equal(findRow('t1').getAttribute('data-session-activity'), 'exited');
    assert.equal(findRow('t1').querySelector('.agy-term-sb-pill').textContent, '已退出');
  } finally {
    widget.dispose({ preserveHotState: false });
    if (prevLocation === undefined) delete globalThis.location;
    else globalThis.location = prevLocation;
  }
});

test('createTerminalPageWidget coalesces live writes per animation frame and mounts inline inside virtualized containers with additive translate shifts', async () => {
  const prevLocation = globalThis.location;
  const doc = createMockDoc();
  globalThis.location = { pathname: '/c/conv-1', search: '' };

  let rafSeq = 0;
  const rafQueue = new Map();
  doc.defaultView.requestAnimationFrame = cb => {
    rafSeq += 1;
    const id = rafSeq;
    rafQueue.set(id, cb);
    return id;
  };
  doc.defaultView.cancelAnimationFrame = id => {
    rafQueue.delete(id);
  };
  const flushRaf = () => {
    const entries = [...rafQueue.entries()];
    rafQueue.clear();
    for (const [, cb] of entries) cb();
  };

  doc.defaultView.getComputedStyle = el => el._computedStyle || { backgroundColor: '#181a1f', color: '#e6edf3' };

  const nav = doc.createElement('div');
  nav.setAttribute('role', 'navigation');
  const listEl = doc.createElement('div');
  listEl.setAttribute('data-testid', 'conversation-list-sidebar');
  const virtContainer = doc.createElement('div');

  const makeVirtRow = (idx, y, h, extraStyle = null) => {
    const row = doc.createElement('div');
    row.setAttribute('data-index', String(idx));
    row.style.position = 'absolute';
    row.style.transform = `translateY(${y}px)`;
    row.style.height = `${h}px`;
    row._computedStyle = { display: 'block', ...(extraStyle || {}) };
    row.getBoundingClientRect = () => ({ top: y, bottom: y + h, height: h, left: 0, right: 240, width: 240 });
    return row;
  };

  const makeProjRow = (idx, y, h, pid, label, extraStyle = null) => {
    const row = makeVirtRow(idx, y, h, extraStyle);
    const header = doc.createElement('div');
    header.setAttribute('data-sidebar-section-drop-id', `header-${pid}`);
    const card = doc.createElement('button');
    card.setAttribute('data-project-card', 'true');
    card.setAttribute('data-project-label', label);
    card.setAttribute('aria-expanded', 'true');
    header.appendChild(card);
    row.appendChild(header);
    return { row, card };
  };

  const agyProj = makeProjRow(0, 0, 32, 'proj-agy', 'agy-kit');
  const convA = makeVirtRow(1, 32, 36);
  convA.setAttribute('data-testid', 'conversation-row-sidebar');
  // figra header row is horizontal flex + overflow:hidden — must mount as sibling in virtContainer, NOT inside figra row
  const figraProj = makeProjRow(2, 68, 32, 'proj-figra', 'figra', { display: 'flex', flexDirection: 'row', overflowY: 'hidden' });
  const convFigra = makeVirtRow(3, 100, 36);
  convFigra.setAttribute('data-testid', 'conversation-row-sidebar');
  const daguanProj = makeProjRow(4, 136, 32, 'proj-daguan', 'daguan-2.0');

  virtContainer.appendChild(agyProj.row);
  virtContainer.appendChild(convA);
  virtContainer.appendChild(figraProj.row);
  virtContainer.appendChild(convFigra);
  virtContainer.appendChild(daguanProj.row);
  listEl.appendChild(virtContainer);
  nav.appendChild(listEl);

  const sheet = doc.createElement('div');
  sheet.className = 'agy-sheet';
  doc.body.appendChild(nav);
  doc.body.appendChild(sheet);

  const termInstances = [];
  class MockRafTerm {
    constructor() {
      this.cols = 100;
      this.rows = 30;
      this.writes = [];
      termInstances.push(this);
    }
    loadAddon() {}
    attachCustomKeyEventHandler() {}
    open() {}
    write(b) { this.writes.push(Buffer.from(b).toString('utf8')); }
    focus() {}
    onData() { return { dispose() {} }; }
    dispose() {}
  }

  const sessions = [
    { id: 't1', projectId: 'proj-figra', projectName: 'figra', cwd: '/tmp/figra', title: 'Pi · figra', preset: 'pi', status: 'running', activity: 'working' }
  ];

  const widget = createTerminalPageWidget({
    doc,
    enabled: () => true,
    TerminalClass: MockRafTerm,
    FitAddonClass: class { fit() {} },
    callBridge: async (action, params) => {
      if (action === 'terminal.list') {
        return { ok: true, available: true, sessions: sessions.map(s => ({ ...s })), config: { defaultPreset: 'pi', customCommand: '', fontSize: 13 } };
      }
      if (action === 'terminal.attach') {
        const s = sessions.find(x => x.id === params.id);
        return { ok: Boolean(s), session: s, replayBase64: '', seq: 0, sessions: sessions.map(x => ({ ...x })) };
      }
      return { ok: true };
    }
  });

  try {
    await new Promise(r => setTimeout(r, 20));

    // Pi · figra mounts inside virtContainer as sibling right below figra (y = 68 + 32 = 100px), not inside figra's flex/overflow row
    assert.equal(figraProj.row.querySelector(`[${WS_TERM_GROUP_ATTR}="proj-figra"]`), null);
    const figraGroup = virtContainer.querySelector(`[${WS_TERM_GROUP_ATTR}="proj-figra"]`);
    assert.ok(figraGroup);
    assert.equal(figraGroup.parentElement, virtContainer);
    assert.equal(figraGroup.getAttribute('data-virtual-inline'), 'true');
    assert.equal(figraGroup.querySelector('.agy-term-sb-title').textContent, 'Pi');
    assert.equal(figraGroup.style.transform, 'translateY(100px)');
    assert.equal(nav.querySelector(`[${TERMINAL_SIDEBAR_ATTR}="true"]`), null);

    // Rows above/equal figra are unshifted; rows below figra are shifted down via style.translate
    assert.equal(agyProj.row.getAttribute('data-agy-vshift'), null);
    assert.equal(convA.getAttribute('data-agy-vshift'), null);
    assert.equal(figraProj.row.getAttribute('data-agy-vshift'), null);
    assert.equal(convFigra.style.translate, '0px 32px');
    assert.equal(convFigra.getAttribute('data-agy-vshift'), '32');
    assert.equal(daguanProj.row.style.translate, '0px 32px');
    assert.equal(virtContainer.style.marginBottom, '32px');

    // Adding a Pi session under agy-kit accumulates shifts cleanly down the list
    sessions.push({
      id: 't2',
      projectId: 'proj-agy',
      projectName: 'agy-kit',
      cwd: '/tmp/agy-kit',
      title: 'Pi · agy-kit',
      preset: 'pi',
      status: 'running',
      activity: 'idle'
    });
    widget.onTerminalEvent({ type: 'sessions', sessions: sessions.map(s => ({ ...s })) });

    const agyGroup = virtContainer.querySelector(`[${WS_TERM_GROUP_ATTR}="proj-agy"]`);
    assert.ok(agyGroup);
    assert.equal(agyGroup.style.transform, 'translateY(32px)');
    assert.equal(convA.style.translate, '0px 32px');
    assert.equal(figraProj.row.style.translate, '0px 32px');
    assert.equal(figraGroup.style.transform, 'translateY(132px)');
    assert.equal(convFigra.style.translate, '0px 64px');
    assert.equal(daguanProj.row.style.translate, '0px 64px');
    assert.equal(virtContainer.style.marginBottom, '64px');

    // Collapsing figra removes figraGroup and updates shift offsets
    figraProj.card.setAttribute('aria-expanded', 'false');
    widget.sync();
    assert.equal(virtContainer.querySelector(`[${WS_TERM_GROUP_ATTR}="proj-figra"]`), null);
    assert.equal(convFigra.style.translate, '0px 32px');
    assert.equal(virtContainer.style.marginBottom, '32px');

    // Coalescing live data writes into one term.write per rAF
    await widget.openSession('t1');
    const term = termInstances[0];
    assert.equal(term.writes.length, 0);

    widget.onTerminalEvent({ type: 'data', id: 't1', seq: 1, dataBase64: Buffer.from('chunkA-').toString('base64') });
    widget.onTerminalEvent({ type: 'data', id: 't1', seq: 2, dataBase64: Buffer.from('chunkB').toString('base64') });
    assert.equal(term.writes.length, 0);

    flushRaf();
    assert.equal(term.writes.length, 1);
    assert.equal(term.writes[0], 'chunkA-chunkB');

    // Dispose cleans up groups, shifts, and container bottom margin
    widget.dispose({ preserveHotState: false });
    assert.equal(virtContainer.querySelector(`[${WS_TERM_GROUP_ATTR}]`), null);
    assert.equal(convA.style.translate, '');
    assert.equal(convA.getAttribute('data-agy-vshift'), null);
    assert.equal(virtContainer.style.marginBottom, '');
  } finally {
    widget.dispose({ preserveHotState: false });
    if (prevLocation === undefined) delete globalThis.location;
    else globalThis.location = prevLocation;
  }
});

test('createTerminalPageWidget displays auto-extracted conversation titles in sidebar/topbar and fuller summary in hover tooltips', async () => {
  const prevLocation = globalThis.location;
  const doc = createMockDoc();
  globalThis.location = { pathname: '/c/conv-1', search: '' };

  const nav = doc.createElement('div');
  nav.setAttribute('role', 'navigation');
  const listEl = doc.createElement('div');
  listEl.setAttribute('data-testid', 'conversation-list-sidebar');

  const projHost = doc.createElement('div');
  projHost.setAttribute('data-sidebar-section-drop-id', 'proj-1');
  const projCard = doc.createElement('button');
  projCard.setAttribute('data-project-card', 'true');
  projCard.setAttribute('data-project-label', 'alpha-repo');
  projCard.setAttribute('aria-expanded', 'true');
  const convRow = doc.createElement('div');
  convRow.setAttribute('data-testid', 'conversation-row-sidebar');
  projHost.appendChild(projCard);
  projHost.appendChild(convRow);
  listEl.appendChild(projHost);
  nav.appendChild(listEl);

  const sheet = doc.createElement('div');
  sheet.className = 'agy-sheet';
  doc.body.appendChild(nav);
  doc.body.appendChild(sheet);

  const sessions = [
    {
      id: 't1',
      projectId: 'proj-1',
      projectName: 'alpha-repo',
      cwd: '/tmp/alpha',
      title: '修复 · alpha-repo',
      titleSource: 'pi-prompt',
      summary: '首问：修复 · alpha-repo 的状态同步 · 最近：补充单元测试',
      preset: 'pi',
      status: 'running',
      activity: 'working',
      activityKind: '',
      activityMessage: '修复 · alpha-repo'
    }
  ];

  const widget = createTerminalPageWidget({
    doc,
    enabled: () => true,
    TerminalClass: class {
      constructor() { this.cols = 100; this.rows = 30; }
      loadAddon() {}
      attachCustomKeyEventHandler() {}
      open() {}
      write() {}
      focus() {}
      onData() { return { dispose() {} }; }
      dispose() {}
    },
    FitAddonClass: class { fit() {} },
    callBridge: async (action, params) => {
      if (action === 'terminal.list') {
        return { ok: true, available: true, sessions: sessions.map(s => ({ ...s })), config: { defaultPreset: 'pi', customCommand: '', fontSize: 13 } };
      }
      if (action === 'terminal.attach') {
        const s = sessions.find(x => x.id === params.id);
        return { ok: Boolean(s), session: s, replayBase64: '', seq: 0, sessions: sessions.map(x => ({ ...x })) };
      }
      return { ok: true };
    }
  });

  try {
    await new Promise(r => setTimeout(r, 20));

    // Inline project row must preserve full conversation title (do NOT strip " · alpha-repo" when titleSource !== 'default')
    const sbRow = projHost.querySelector('[data-agy-term-session-id="t1"]');
    assert.ok(sbRow);
    assert.equal(sbRow.querySelector('.agy-term-sb-title').textContent, '修复 · alpha-repo');
    // Tooltip includes fuller summary and avoids repeating activityMessage === title
    assert.match(sbRow.title, /^修复 · alpha-repo · 运行中 — \/tmp\/alpha\n首问：修复 · alpha-repo 的状态同步 · 最近：补充单元测试$/);

    // Topbar tab also displays conversation title and hover summary tooltip
    await widget.openSession('t1');
    const tabEl = sheet.querySelector('[data-session-id="t1"]');
    assert.ok(tabEl);
    assert.equal(tabEl.querySelector('.agy-term-tab-label').textContent, '修复 · alpha-repo');
    assert.match(tabEl.title, /首问：修复 · alpha-repo 的状态同步 · 最近：补充单元测试/);

    // Updating only summary refreshes sidebar row tooltip and topbar tab tooltip
    sessions[0].summary = '首问：修复 · alpha-repo 的状态同步 · 最近：已完成验收';
    widget.onTerminalEvent({ type: 'sessions', sessions: sessions.map(s => ({ ...s })) });
    assert.match(projHost.querySelector('[data-agy-term-session-id="t1"]').title, /已完成验收/);
    assert.match(sheet.querySelector('[data-session-id="t1"]').title, /已完成验收/);
  } finally {
    widget.dispose({ preserveHotState: false });
    if (prevLocation === undefined) delete globalThis.location;
    else globalThis.location = prevLocation;
  }
});

test('createTerminalPageWidget retries list after initial failure, dedups superseded attaches, removes unmounted virtual rows, keeps failed closes, and gates disabled presence', async () => {
  const prevLocation = globalThis.location;
  const doc = createMockDoc();
  globalThis.location = { pathname: '/c/conv-1', search: '' };

  const nav = doc.createElement('div');
  nav.setAttribute('role', 'navigation');
  const listEl = doc.createElement('div');
  listEl.setAttribute('data-testid', 'conversation-list-sidebar');
  const virtContainer = doc.createElement('div');

  const makeProjRow = (idx, y, h, pid, label) => {
    const row = doc.createElement('div');
    row.setAttribute('data-index', String(idx));
    row.style.position = 'absolute';
    row.style.transform = `translateY(${y}px)`;
    row.style.height = `${h}px`;
    row.getBoundingClientRect = () => ({ top: y, bottom: y + h, height: h, left: 0, right: 240, width: 240 });
    const header = doc.createElement('div');
    header.setAttribute('data-sidebar-section-drop-id', `header-${pid}`);
    const card = doc.createElement('button');
    card.setAttribute('data-project-card', 'true');
    card.setAttribute('data-project-label', label);
    card.setAttribute('aria-expanded', 'true');
    header.appendChild(card);
    row.appendChild(header);
    return row;
  };

  const projRow = makeProjRow(0, 0, 32, 'proj-1', 'alpha-repo');
  virtContainer.appendChild(projRow);
  listEl.appendChild(virtContainer);
  nav.appendChild(listEl);

  const sheet = doc.createElement('div');
  sheet.className = 'agy-sheet';
  doc.body.appendChild(nav);
  doc.body.appendChild(sheet);

  let enabledFlag = true;
  let listAttempts = 0;
  let closeShouldFail = true;
  let attachResolvers = [];
  const termInstances = [];

  class MockHardenedTerm {
    constructor() {
      this.cols = 100;
      this.rows = 30;
      this.options = {};
      this.writes = [];
      this.resets = 0;
      this.disposed = false;
      termInstances.push(this);
    }
    loadAddon() {}
    attachCustomKeyEventHandler() {}
    open() {}
    write(b) { this.writes.push(Buffer.from(b).toString('utf8')); }
    reset() { this.resets += 1; }
    refresh() {}
    focus() {}
    onData() { return { dispose() {} }; }
    dispose() { this.disposed = true; }
  }

  const sessions = [
    { id: 't1', projectId: 'proj-1', projectName: 'alpha-repo', cwd: '/tmp/alpha', title: 'Pi · alpha-repo', preset: 'pi', status: 'running', generation: 1 }
  ];

  const widget = createTerminalPageWidget({
    doc,
    enabled: () => enabledFlag,
    TerminalClass: MockHardenedTerm,
    FitAddonClass: class { fit() {} },
    callBridge: async (action, params) => {
      if (action === 'terminal.list') {
        listAttempts += 1;
        if (listAttempts === 1) {
          return { ok: false, error: '未能验证 Antigravity Hub 身份' };
        }
        return { ok: true, available: true, sessions: sessions.map(s => ({ ...s })), config: { defaultPreset: 'pi', customCommand: '', fontSize: 13 } };
      }
      if (action === 'terminal.attach') {
        const s = sessions.find(x => x.id === params.id);
        return await new Promise(resolve => {
          attachResolvers.push(() => resolve({
            ok: Boolean(s),
            session: s,
            generation: s?.generation || 1,
            incremental: params.sinceGeneration === (s?.generation || 1) && params.sinceSeq !== undefined,
            replayBase64: Buffer.from(`gen${s?.generation || 1}-body`).toString('base64'),
            seq: 1,
            sessions: sessions.map(x => ({ ...x }))
          }));
        });
      }
      if (action === 'terminal.close') {
        if (closeShouldFail) return { ok: false, error: '关闭失败：桥接超时' };
        const idx = sessions.findIndex(x => x.id === params.id);
        if (idx >= 0) sessions.splice(idx, 1);
        return { ok: true, sessions: sessions.map(x => ({ ...x })) };
      }
      return { ok: true };
    }
  });

  try {
    await new Promise(r => setTimeout(r, 20));
    assert.equal(listAttempts, 1);
    assert.equal(widget.hasSessionsForProject('proj-1'), false);

    // Retry succeeds after Hub mounts
    await new Promise(r => setTimeout(r, 540));
    assert.ok(listAttempts >= 2);
    assert.equal(widget.hasSessionsForProject('proj-1'), true);
    assert.ok(virtContainer.querySelector(`[${WS_TERM_GROUP_ATTR}="proj-1"]`));

    // Virtualized project row unmounts (!host) -> stale inline group must be removed
    projRow.remove();
    widget.sync();
    assert.equal(virtContainer.querySelector(`[${WS_TERM_GROUP_ATTR}="proj-1"]`), null);

    // Re-attach project row and test concurrent openSession -> only latest mounts once
    virtContainer.appendChild(projRow);
    widget.sync();
    const p1 = widget.openSession('t1');
    const p2 = widget.openSession('t1');
    assert.equal(attachResolvers.length, 2);
    attachResolvers[0]();
    attachResolvers[1]();
    await Promise.all([p1, p2]);
    assert.equal(termInstances.length, 1);
    assert.equal(sheet.querySelectorAll('[data-agy-term-pane="t1"]').length, 1);

    // Failed terminal.close keeps session visible and surfaces error
    sheet.querySelector('[data-testid="agy-term-kill"]').click();
    await new Promise(r => setTimeout(r, 20));
    assert.equal(widget.hasSessionsForProject('proj-1'), true);
    assert.match(sheet.querySelector('.agy-term-banner')?.textContent || '', /关闭失败/);

    // Bumped generation invalidates cached xterm view on next attach
    sessions[0].generation = 2;
    widget.onTerminalEvent({ type: 'sessions', sessions: sessions.map(s => ({ ...s })) });
    assert.equal(termInstances[0].disposed, true);
    const p3 = widget.openSession('t1');
    attachResolvers[2]();
    await p3;
    assert.equal(termInstances.length, 2);
    assert.match(termInstances[1].writes.join(''), /gen2-body/);

    // Disabling widget makes hasSessionsForProject return false
    enabledFlag = false;
    assert.equal(widget.hasSessionsForProject('proj-1'), false);
  } finally {
    widget.dispose({ preserveHotState: false });
    if (prevLocation === undefined) delete globalThis.location;
    else globalThis.location = prevLocation;
  }
});
