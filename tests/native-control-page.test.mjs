import test from 'node:test';
import assert from 'node:assert/strict';
import { createControlPageWidget } from '../lib/native-control-page.mjs';

function makeMockDom() {
  const docState = { activeElement: null };
  const scrollCalls = [];

  class MockClassList {
    constructor(el) {
      this.el = el;
      this.set = new Set();
    }
    syncFromString(str) {
      this.set = new Set(String(str || '').split(/\s+/).filter(Boolean));
    }
    _flush() {
      this.el._className = [...this.set].join(' ');
    }
    add(...names) {
      for (const n of names) if (n) this.set.add(n);
      this._flush();
    }
    remove(...names) {
      for (const n of names) this.set.delete(n);
      this._flush();
    }
    toggle(name, force) {
      if (force === undefined) {
        if (this.set.has(name)) this.set.delete(name);
        else this.set.add(name);
      } else if (force) {
        this.set.add(name);
      } else {
        this.set.delete(name);
      }
      this._flush();
    }
    contains(name) {
      return this.set.has(name);
    }
  }

  class MockEl {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.children = [];
      this.parentElement = null;
      this.attrs = new Map();
      this.listeners = new Map();
      this.style = {
        setProperty(k, v) { this[k] = v; },
        removeProperty(k) { delete this[k]; }
      };
      this.classList = new MockClassList(this);
      this._className = '';
      this._text = '';
      this.scrollTop = 0;
      this.value = '';
      this.selectionStart = 0;
      this.selectionEnd = 0;
      this.checked = false;
      this.disabled = false;
      this.open = false;
    }
    focus() {
      docState.activeElement = this;
    }
    setSelectionRange(start, end) {
      this.selectionStart = Number(start || 0);
      this.selectionEnd = Number(end || 0);
    }
    scrollIntoView(opts) {
      scrollCalls.push({ el: this, opts });
    }
    dispatchInput(nextValue) {
      if (nextValue !== undefined) this.value = String(nextValue);
      for (const fn of this.listeners.get('input') || []) {
        fn({ target: this });
      }
    }
    get id() { return this.attrs.get('id') || ''; }
    set id(v) { this.attrs.set('id', String(v)); }
    get className() { return this._className; }
    set className(v) {
      this._className = String(v || '');
      this.classList.syncFromString(this._className);
    }
    get textContent() {
      return this.children.length ? this.children.map(c => c.textContent).join('') : this._text;
    }
    set textContent(v) {
      this.children = [];
      this._text = String(v ?? '');
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === root) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    get nextSibling() {
      const i = this.parentElement?.children.indexOf(this) ?? -1;
      return i >= 0 ? this.parentElement.children[i + 1] || null : null;
    }
    setAttribute(k, v) {
      const val = String(v);
      this.attrs.set(k, val);
      if (k === 'class') this.className = val;
    }
    getAttribute(k) {
      if (k === 'class') return this._className;
      return this.attrs.get(k) ?? null;
    }
    removeAttribute(k) {
      this.attrs.delete(k);
    }
    appendChild(c) {
      c.parentElement = this;
      this.children.push(c);
      return c;
    }
    insertBefore(c, r) {
      c.parentElement = this;
      const i = r ? this.children.indexOf(r) : -1;
      if (i === -1) this.children.push(c);
      else this.children.splice(i, 0, c);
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
      for (const fn of this.listeners.get('click') || []) {
        fn({ target: this, stopPropagation() {} });
      }
      docListeners.get('click')?.forEach(fn => fn({ target: this, stopPropagation() {} }));
    }
    toggleChecked(nextVal) {
      if (this.disabled) return;
      this.checked = nextVal === undefined ? !this.checked : Boolean(nextVal);
      for (const fn of this.listeners.get('change') || []) {
        fn({ target: this });
      }
    }
    dispatchChange(nextVal) {
      if (nextVal !== undefined) this.value = String(nextVal);
      for (const fn of this.listeners.get('change') || []) {
        fn({ target: this });
      }
    }
    _matchesSingle(sel) {
      let rest = sel;
      if (!rest) return false;
      const tagMatch = rest.match(/^[a-zA-Z0-9_-]+/);
      if (tagMatch) {
        if (this.tagName !== tagMatch[0].toUpperCase()) return false;
        rest = rest.slice(tagMatch[0].length);
        if (!rest) return true;
      }
      while (rest.length > 0) {
        if (rest.startsWith('.')) {
          const m = rest.match(/^\.([a-zA-Z0-9_-]+)/);
          if (!m || !this.classList.contains(m[1])) return false;
          rest = rest.slice(m[0].length);
        } else if (rest.startsWith('#')) {
          const m = rest.match(/^#([a-zA-Z0-9_-]+)/);
          if (!m || this.id !== m[1]) return false;
          rest = rest.slice(m[0].length);
        } else if (rest.startsWith('[')) {
          const m = rest.match(/^\[([^=\]]+)(?:="([^"]*)")?\]/);
          if (!m) return false;
          const ok = m[2] === undefined ? this.attrs.has(m[1]) : this.attrs.get(m[1]) === m[2];
          if (!ok) return false;
          rest = rest.slice(m[0].length);
        } else {
          return false;
        }
      }
      return true;
    }
    matches(sel) {
      return String(sel)
        .split(',')
        .map(s => s.trim())
        .filter(Boolean)
        .some(part => {
          const tokens = part.split(/\s+/);
          if (tokens.length > 1) {
            const tail = tokens[tokens.length - 1];
            const headSel = tokens.slice(0, -1).join(' ');
            return this._matchesSingle(tail) && Boolean(this.parentElement?.closest(headSel));
          }
          return this._matchesSingle(part);
        });
    }
    closest(sel) {
      for (let c = this; c; c = c.parentElement) if (c.matches(sel)) return c;
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = n => {
        for (const c of n.children) {
          if (c.matches(sel)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }
  }

  const root = new MockEl('html');
  const head = new MockEl('head');
  const body = new MockEl('body');
  root.appendChild(head);
  root.appendChild(body);
  const docListeners = new Map();
  return { root, head, body, MockEl, docListeners, docState, scrollCalls };
}

test('createControlPageWidget mounts nav after plugins, opens standalone page, toggles settings, and auto-closes', async () => {
  const saved = {
    document: globalThis.document,
    location: globalThis.location,
    MutationObserver: globalThis.MutationObserver,
    hot: globalThis.__agyControlPageHotState
  };

  let widget = null;
  let restored = null;
  try {
    const { root, head, body, MockEl, docListeners } = makeMockDom();
    const nav = new MockEl('nav');
    nav.setAttribute('role', 'navigation');
    const navItems = new MockEl('div');
    navItems.setAttribute('data-testid', 'sidebar-navigation-items');

    const autoLink = new MockEl('a');
    autoLink.setAttribute('href', '/automations');
    const pluginsRow = new MockEl('div');
    const pluginsLink = new MockEl('a');
    pluginsLink.setAttribute('href', '/plugins');
    pluginsRow.appendChild(pluginsLink);

    navItems.appendChild(autoLink);
    navItems.appendChild(pluginsRow);
    nav.appendChild(navItems);

    const sheet = new MockEl('div');
    sheet.className = 'agy-sheet';

    body.appendChild(nav);
    body.appendChild(sheet);

    globalThis.document = {
      documentElement: root,
      head,
      body,
      visibilityState: 'visible',
      createElement: t => new MockEl(t),
      getElementById: id => body.querySelector(`[id="${id}"]`) || head.querySelector(`[id="${id}"]`),
      querySelectorAll: s => body.querySelectorAll(s),
      querySelector: s => body.querySelector(s),
      addEventListener(t, fn) {
        if (!docListeners.has(t)) docListeners.set(t, []);
        docListeners.get(t).push(fn);
      },
      removeEventListener(t, fn) {
        const list = docListeners.get(t) || [];
        docListeners.set(t, list.filter(f => f !== fn));
      }
    };
    globalThis.location = { pathname: '/c/conv-1' };
    globalThis.MutationObserver = class { observe() {} disconnect() {} };

    const settings = {
      enabled: true,
      sidebarHoverRail: true,
      keepEmptyWorkspaces: true,
      topBarUnifiedTabs: true,
      browserToolbar: true,
      skillCopilot: true,
      terminalConversations: true
    };
    const bridgeCalls = [];
    const optionUpdates = [];
    let terminalPageOpened = 0;

    widget = createControlPageWidget({
      version: '0.1.0',
      bundleHash: 'abc12345',
      onOptionsUpdated: next => optionUpdates.push(next),
      onOpenTerminalPage: () => { terminalPageOpened += 1; },
      callBridge: async (action, params) => {
        bridgeCalls.push({ action, params });
        if (action === 'kit.state') {
          return {
            ok: true,
            settings: { ...settings },
            health: {
              connected: true,
              connectionState: 'connected',
              windowCount: 1,
              debugPort: 9222,
              bundleHash: 'abc12345',
              featureStates: {
                sidebarHoverRail: 'collapsed',
                keepEmptyWorkspaces: 'active',
                topBarUnifiedTabs: 'conversation',
                browserToolbar: 'mounted',
                skillCopilot: 'mounted',
                terminalConversations: 'mounted'
              }
            },
            launch: { canRelaunch: true },
            update: { hasUpdate: false }
          };
        }
        if (action === 'kit.settings.set') {
          Object.assign(settings, params);
          return {
            ok: true,
            settings: { ...settings },
            health: { connected: true, connectionState: 'connected', windowCount: 1 },
            launch: { canRelaunch: true }
          };
        }
        if (action === 'terminal.config.get') {
          return { ok: true, config: { defaultPreset: 'pi', customCommand: '', fontSize: 13 } };
        }
        if (action === 'terminal.config.set') {
          return { ok: true, config: { defaultPreset: params.defaultPreset || 'pi', customCommand: params.customCommand || '', fontSize: params.fontSize || 13 } };
        }
        if (action === 'speed.stats') {
          return {
            ok: true,
            range: params.range || 'today',
            scope: params.scope || 'all',
            conversationId: params.conversationId || 'conv-1',
            summary: {
              llmCount: 6,
              toolCount: 4,
              errorCount: 1,
              conversationCount: 2,
              medianLatencyMs: 12000,
              avgLatencyMs: 13500,
              p90LatencyMs: 24000,
              maxLatencyMs: 28000,
              medianTtftMs: 4500,
              p90TtftMs: 8000,
              effectiveTps: 48.2,
              streamTps: 110.4,
              medianToolMs: 900,
              cacheHitRatio: 88.5,
              status: 'slow',
              statusLabel: '偏慢',
              diagnosis: '检测到 1 次 API 断流或异常重试；本地工具中位 900ms',
              contextAlert: {
                scope: 'current',
                level: 'warn',
                tokens: 245000,
                formattedTokens: '245k',
                threshold: 200000,
                message: '当前会话上下文已达 245k，建议执行 /compact 或新开会话以降低首字等待'
              }
            },
            buckets: [
              { key: '2026-12-07 15:00', label: '15:00', llmCount: 3, medianLatencyMs: 10000, effectiveTps: 52.1, medianTtftMs: 4000, errorCount: 0 },
              { key: '2026-12-07 16:00', label: '16:00', llmCount: 3, medianLatencyMs: 14000, effectiveTps: 44.1, medianTtftMs: 5000, errorCount: 1 }
            ],
            models: [
              { modelKey: 'gemini-4-neon-high', label: 'Gemini 4 Neon (High)', llmCount: 6, medianLatencyMs: 12000, p90LatencyMs: 24000, effectiveTps: 48.2 }
            ],
            recentErrors: [
              { at: 1796632000000, conversationId: 'conv-1', conversationTitle: 'Test Chat', category: 'network', categoryLabel: '链路断连', message: 'API error: EOF' },
              { at: 1796631900000, conversationId: 'conv-2', conversationTitle: 'Other Chat', message: 'unknown failure' }
            ],
            slowestSteps: [
              { at: 1796632000000, conversationId: 'conv-1', conversationTitle: 'Test Chat', modelLabel: 'Gemini 4 Neon (High)', totalMs: 28000, ttftMs: 8000, out: 900 }
            ]
          };
        }
        return { ok: true };
      }
    });

    // Mounted right after pluginsRow inside sidebar-navigation-items
    const styleText = head.querySelector('#agy-control-page-style').textContent;
    assert.match(styleText, /container:\s*agy-cp\s*\/\s*inline-size/);
    assert.match(styleText, /\.agy-cp-shell/);
    assert.match(styleText, /\.agy-cp-sidebar/);
    assert.match(styleText, /box-sizing:\s*border-box/);
    assert.match(styleText, /flex-shrink:\s*0/);
    assert.match(styleText, /isolation:\s*isolate/);
    assert.match(styleText, /\[data-agy-control-host="true"\]\s*>\s*:not\(\[data-agy-control-page="true"\]\)/);

    assert.equal(navItems.children.length, 3);
    const navBtn = navItems.children[2];
    assert.equal(navBtn.getAttribute('data-agy-control-nav'), 'true');
    assert.equal(navBtn.getAttribute('data-testid'), 'agy-kit-nav-item');
    assert.equal(navBtn.getAttribute('aria-current'), 'false');
    assert.equal(widget.status().navMounted, true);

    // Click nav button opens standalone split-pane page inside .agy-sheet on default overview section
    navBtn.click();
    assert.equal(widget.status().open, true);
    assert.equal(widget.status().activeSection, 'overview');
    assert.equal(root.getAttribute('data-agy-control-page-open'), 'true');
    assert.equal(navBtn.getAttribute('aria-current'), 'page');
    const page = sheet.querySelector('[data-agy-control-page="true"]');
    assert.ok(page);
    assert.equal(page.getAttribute('data-browser-occluder'), 'true');
    assert.equal(sheet.getAttribute('data-agy-control-host'), 'true');
    assert.equal(page.querySelector('[data-cp-section="overview"]').getAttribute('aria-selected'), 'true');

    await new Promise(r => setTimeout(r, 15));
    assert.equal(page.querySelector('[data-testid="agy-kit-page-context-card"]'), null);
    assert.equal(page.querySelector('#agy-cp-opt-contextMeter'), null);
    assert.ok(page.querySelector('#agy-cp-opt-keepEmptyWorkspaces'));
    assert.ok(page.querySelector('#agy-cp-opt-terminalConversations'));
    assert.ok(page.querySelector('[data-testid="agy-cp-term-preset"]'));
    const customInput = page.querySelector('[data-testid="agy-cp-term-custom"]');
    customInput.dispatchInput('pi --resume');
    const presetSelect = page.querySelector('[data-testid="agy-cp-term-preset"]');
    presetSelect.dispatchChange('custom');
    await new Promise(r => setTimeout(r, 15));
    assert.ok(bridgeCalls.some(c =>
      c.action === 'terminal.config.set' &&
      c.params.defaultPreset === 'custom' &&
      c.params.customCommand === 'pi --resume'
    ));
    page.querySelector('[data-testid="agy-cp-open-terminal"]').click();
    assert.equal(terminalPageOpened, 1);
    assert.equal(page.querySelector('#agy-cp-opt-speedStats'), null);

    // Toggle a feature switch calls kit.settings.set and notifies parent
    const railToggle = page.querySelector('#agy-cp-opt-sidebarHoverRail');
    railToggle.toggleChecked(false);
    await new Promise(r => setTimeout(r, 15));
    assert.ok(bridgeCalls.some(c => c.action === 'kit.settings.set' && c.params.sidebarHoverRail === false));
    assert.equal(optionUpdates.at(-1)?.sidebarHoverRail, false);

    // Clicking a section tab switches to the Speed pane without closing the page
    page.querySelector('[data-cp-section="speed"]').click();
    assert.equal(widget.status().open, true);
    assert.equal(widget.status().activeSection, 'speed');
    assert.equal(page.querySelector('[data-cp-section="speed"]').getAttribute('aria-selected'), 'true');

    const speedCard = page.querySelector('[data-testid="agy-kit-page-speed-card"]');
    assert.ok(speedCard);
    const ctxAlert = speedCard.querySelector('[data-cp-context-alert="true"]');
    assert.ok(ctxAlert);
    assert.match(ctxAlert.textContent, /245k.*\/compact/);
    assert.match(speedCard.textContent, /48\.2 tok\/s/);
    assert.match(speedCard.textContent, /Gemini 4 Neon/);
    assert.match(speedCard.textContent, /\[链路断连\] Test Chat: API error: EOF/);
    assert.match(speedCard.textContent, /\[异常\] Other Chat: unknown failure/);

    // Switch speed filter to 7d and current conversation, and toggle metric
    const filter7d = page.querySelector('[data-cp-speed-filter="7d"]');
    filter7d.click();
    await new Promise(r => setTimeout(r, 15));
    assert.ok(bridgeCalls.some(c => c.action === 'speed.stats' && c.params.range === '7d' && c.params.scope === 'all'));

    const filterCur = page.querySelector('[data-cp-speed-filter="current"]');
    filterCur.click();
    await new Promise(r => setTimeout(r, 15));
    assert.ok(bridgeCalls.some(c => c.action === 'speed.stats' && c.params.scope === 'current'));

    // Lightweight speed pane omits the interactive bar chart & metric toggle
    assert.equal(speedCard.querySelector('[data-cp-speed-metric]'), null);
    assert.equal(speedCard.querySelector('[data-cp-speed-bucket]'), null);

    // open({ section: 'speed' }) opens directly on the speed pane and resets scroll
    sheet.querySelector('[data-testid="agy-kit-page-close"]').click();
    assert.equal(widget.status().open, false);
    widget.open({ section: 'speed' });
    assert.equal(widget.status().activeSection, 'speed');
    assert.equal(page.querySelector('[data-cp-section="speed"]').getAttribute('aria-selected'), 'true');
    assert.ok(page.querySelector('[data-testid="agy-kit-page-speed-card"]'));
    assert.equal(page.querySelector('.agy-cp-main-body').scrollTop, 0);

    // Clicking another sidebar nav link closes the standalone page
    autoLink.click();
    assert.equal(widget.status().open, false);
    assert.equal(root.getAttribute('data-agy-control-page-open'), null);
    assert.equal(sheet.querySelector('[data-agy-control-page="true"]'), null);
    assert.equal(navBtn.getAttribute('aria-current'), 'false');

    // Reopen and close via route change
    navBtn.click();
    assert.equal(widget.status().open, true);
    globalThis.location.pathname = '/automations';
    widget.onRouteChange('/automations');
    assert.equal(widget.status().open, false);

    // Reopen and close via Escape key
    navBtn.click();
    assert.equal(widget.status().open, true);
    for (const fn of docListeners.get('keydown') || []) {
      fn({ key: 'Escape', target: body });
    }
    assert.equal(widget.status().open, false);

    // Reopen, close via close button
    navBtn.click();
    sheet.querySelector('[data-testid="agy-kit-page-close"]').click();
    assert.equal(widget.status().open, false);

    // Hot-state preservation across dispose({ preserveHotState: true })
    navBtn.click();
    assert.equal(widget.status().open, true);
    widget.dispose({ preserveHotState: true });
    assert.equal(sheet.querySelector('[data-agy-control-page="true"]'), null);
    assert.equal(navItems.children.length, 2);

    restored = createControlPageWidget({
      version: '0.1.0',
      bundleHash: 'def67890',
      callBridge: async () => ({ ok: true, found: false, settings, health: { connected: true, connectionState: 'connected', windowCount: 1 } })
    });
    assert.equal(restored.status().open, true);
    assert.ok(sheet.querySelector('[data-agy-control-page="true"]'));

    // Full dispose cleans up nav item, page, host attribute, and style tag
    restored.dispose({ preserveHotState: false });
    assert.equal(navItems.children.length, 2);
    assert.equal(sheet.querySelector('[data-agy-control-page="true"]'), null);
    assert.equal(sheet.getAttribute('data-agy-control-host'), null);
    assert.equal(root.getAttribute('data-agy-control-page-open'), null);
    assert.equal(head.querySelector('#agy-control-page-style'), null);
  } finally {
    widget?.dispose({ preserveHotState: false });
    restored?.dispose({ preserveHotState: false });
    Object.assign(globalThis, saved);
  }
});

test('createControlPageWidget falls back to automations link when plugins link is absent', () => {
  const saved = {
    document: globalThis.document,
    location: globalThis.location,
    MutationObserver: globalThis.MutationObserver
  };

  let widget = null;
  try {
    const { root, head, body, MockEl } = makeMockDom();
    const navItems = new MockEl('div');
    navItems.setAttribute('data-testid', 'sidebar-navigation-items');
    const autoLink = new MockEl('a');
    autoLink.setAttribute('href', '/automations');
    const trailingLink = new MockEl('a');
    trailingLink.setAttribute('href', '/settings');
    navItems.appendChild(autoLink);
    navItems.appendChild(trailingLink);
    body.appendChild(navItems);

    globalThis.document = {
      documentElement: root,
      head,
      body,
      visibilityState: 'visible',
      createElement: t => new MockEl(t),
      getElementById: id => body.querySelector(`[id="${id}"]`) || head.querySelector(`[id="${id}"]`),
      querySelectorAll: s => body.querySelectorAll(s),
      querySelector: s => body.querySelector(s),
      addEventListener() {},
      removeEventListener() {}
    };
    globalThis.location = { pathname: '/' };
    globalThis.MutationObserver = class { observe() {} disconnect() {} };

    widget = createControlPageWidget({
      version: '0.1.0',
      bundleHash: 'hash',
      callBridge: async () => ({ ok: true })
    });

    assert.equal(navItems.children.length, 3);
    assert.equal(navItems.children[1].getAttribute('data-agy-control-nav'), 'true');
  } finally {
    widget?.dispose({ preserveHotState: false });
    Object.assign(globalThis, saved);
  }
});

test('createControlPageWidget mounts inside inner list container directly after plugins link', () => {
  const saved = {
    document: globalThis.document,
    location: globalThis.location,
    MutationObserver: globalThis.MutationObserver
  };

  let widget = null;
  try {
    const { root, head, body, MockEl } = makeMockDom();
    const navItems = new MockEl('div');
    navItems.setAttribute('data-testid', 'sidebar-navigation-items');
    const innerList = new MockEl('div');
    innerList.className = 'inner-list';
    const autoLink = new MockEl('a');
    autoLink.setAttribute('href', '/automations');
    const pluginsLink = new MockEl('a');
    pluginsLink.setAttribute('href', '/plugins');
    innerList.appendChild(autoLink);
    innerList.appendChild(pluginsLink);
    navItems.appendChild(innerList);
    body.appendChild(navItems);

    globalThis.document = {
      documentElement: root,
      head,
      body,
      visibilityState: 'visible',
      createElement: t => new MockEl(t),
      getElementById: id => body.querySelector(`[id="${id}"]`) || head.querySelector(`[id="${id}"]`),
      querySelectorAll: s => body.querySelectorAll(s),
      querySelector: s => body.querySelector(s),
      addEventListener() {},
      removeEventListener() {}
    };
    globalThis.location = { pathname: '/' };
    globalThis.MutationObserver = class { observe() {} disconnect() {} };

    widget = createControlPageWidget({
      version: '0.1.0',
      bundleHash: 'hash-inner',
      callBridge: async () => ({ ok: true })
    });

    assert.equal(navItems.children.length, 1);
    assert.equal(innerList.children.length, 3);
    assert.equal(innerList.children[2].getAttribute('data-agy-control-nav'), 'true');
  } finally {
    widget?.dispose({ preserveHotState: false });
    Object.assign(globalThis, saved);
  }
});

test('createControlPageWidget falls back to v2.39 automations button when links are absent', () => {
  const saved = {
    document: globalThis.document,
    location: globalThis.location,
    MutationObserver: globalThis.MutationObserver
  };

  let widget = null;
  try {
    const { root, head, body, MockEl } = makeMockDom();
    const navItems = new MockEl('div');
    navItems.setAttribute('data-testid', 'sidebar-navigation-items');
    const autoBtn = new MockEl('button');
    autoBtn.setAttribute('data-testid', 'automations-button');
    const trailingBtn = new MockEl('button');
    trailingBtn.setAttribute('data-testid', 'trailing-button');
    navItems.appendChild(autoBtn);
    navItems.appendChild(trailingBtn);
    body.appendChild(navItems);

    globalThis.document = {
      documentElement: root,
      head,
      body,
      visibilityState: 'visible',
      createElement: t => new MockEl(t),
      getElementById: id => body.querySelector(`[id="${id}"]`) || head.querySelector(`[id="${id}"]`),
      querySelectorAll: s => body.querySelectorAll(s),
      querySelector: s => body.querySelector(s),
      addEventListener() {},
      removeEventListener() {}
    };
    globalThis.location = { pathname: '/' };
    globalThis.MutationObserver = class { observe() {} disconnect() {} };

    widget = createControlPageWidget({
      version: '0.1.0',
      bundleHash: 'hash-v239',
      callBridge: async () => ({ ok: true })
    });

    assert.equal(navItems.children.length, 3);
    assert.equal(navItems.children[1].getAttribute('data-agy-control-nav'), 'true');
  } finally {
    widget?.dispose({ preserveHotState: false });
    Object.assign(globalThis, saved);
  }
});

test('createControlPageWidget renders full-width Skill card with action count, background collapse, search focus preservation, translation, and copy toast', async () => {
  const saved = {
    document: globalThis.document,
    location: globalThis.location,
    MutationObserver: globalThis.MutationObserver,
    hot: globalThis.__agyControlPageHotState
  };
  const origNavDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

  let widget = null;
  try {
    const { root, head, body, MockEl, docListeners, docState, scrollCalls } = makeMockDom();
    const sheet = new MockEl('div');
    sheet.className = 'agy-sheet';
    body.appendChild(sheet);

    const copiedTexts = [];
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        clipboard: {
          writeText: async txt => { copiedTexts.push(txt); }
        }
      }
    });

    globalThis.document = {
      documentElement: root,
      head,
      body,
      visibilityState: 'visible',
      get activeElement() { return docState.activeElement; },
      createElement: t => new MockEl(t),
      getElementById: id => body.querySelector(`[id="${id}"]`) || head.querySelector(`[id="${id}"]`),
      querySelectorAll: s => body.querySelectorAll(s),
      querySelector: s => body.querySelector(s),
      addEventListener(t, fn) {
        if (!docListeners.has(t)) docListeners.set(t, []);
        docListeners.get(t).push(fn);
      },
      removeEventListener(t, fn) {
        const list = docListeners.get(t) || [];
        docListeners.set(t, list.filter(f => f !== fn));
      }
    };
    globalThis.location = { pathname: '/c/conv-skills-cp' };
    globalThis.MutationObserver = class { observe() {} disconnect() {} };

    let skillsItems = [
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
    ];
    const guidesCalls = [];

    widget = createControlPageWidget({
      version: '0.1.0',
      bundleHash: 'skills-cp-1',
      callBridge: async (action, params) => {
        if (action === 'kit.state') {
          return {
            ok: true,
            settings: { enabled: true, skillCopilot: true },
            health: { connected: true, connectionState: 'connected', windowCount: 1 },
            launch: {}
          };
        }
        if (action === 'speed.stats') {
          return { ok: true, summary: { totalReplies: 0 }, bins: [], byModel: [], recentAnomalies: [] };
        }
        if (action === 'skills.list') {
          return { ok: true, items: skillsItems, stats: { pendingEnabled: 1 } };
        }
        if (action === 'guides.generate') {
          guidesCalls.push(params);
          skillsItems = skillsItems.map(it => it.name === 'pstack-architect' ? { ...it, displayTitle: '架构设计（已翻译）' } : it);
          return { ok: true, items: skillsItems, stats: { pendingEnabled: 0 }, remainingPending: 0, generatedCount: 1 };
        }
        if (action === 'usage.stats') {
          return { ok: true, summary: { totalUses: 0, uniqueSkills: 0, totalConversations: 0 }, ranking: [], recent: [] };
        }
        return { ok: false };
      }
    });

    widget.open({ section: 'skills' });
    await new Promise(r => setTimeout(r, 15));

    const skillsCard = sheet.querySelector('[data-testid="agy-kit-page-skills-card"]');
    assert.ok(skillsCard);
    assert.equal(sheet.querySelector('[data-cp-section="skills"]').getAttribute('aria-selected'), 'true');
    assert.equal(sheet.querySelector('[data-cp-skills-count="true"]').textContent, '1 个可用');
    assert.deepEqual(skillsCard.querySelectorAll('.agy-cp-skill-title').map(el => el.textContent), ['架构设计']);

    // Expanding background skills reveals 2 background items (1 prompt button + 1 auto-enabled note)
    const bgToggle = skillsCard.querySelector('[data-cp-skill-bg-toggle="true"]');
    assert.ok(bgToggle);
    assert.match(bgToggle.textContent, /后台自动 \(2\)/);
    bgToggle.click();
    assert.deepEqual(skillsCard.querySelectorAll('.agy-cp-skill-title').map(el => el.textContent), ['架构设计', 'Ego 浏览器', '会话管理']);
    assert.equal(skillsCard.querySelectorAll('.agy-cp-skill-cmd').length, 2);
    assert.equal(skillsCard.querySelectorAll('.agy-cp-skill-note').length, 1);

    // Collapsing + searching preserves focus & hides internalOnly
    skillsCard.querySelector('[data-cp-skill-bg-toggle="true"]').click();
    const searchEl = skillsCard.querySelector('[data-cp-skill-search="true"]');
    searchEl.focus();
    searchEl.setSelectionRange(2, 4);
    searchEl.dispatchInput('swarm_monitor');
    assert.equal(skillsCard.querySelectorAll('.agy-cp-skill-title').length, 0);
    assert.equal(docState.activeElement, searchEl);

    searchEl.dispatchInput('ego');
    assert.deepEqual(skillsCard.querySelectorAll('.agy-cp-skill-title').map(el => el.textContent), ['Ego 浏览器']);
    assert.match(skillsCard.textContent, /后台自动 \(1\)/);

    // Clearing search restores full view and triggers translation
    skillsCard.querySelector('[data-cp-skill-search-clear="true"]').click();
    const genBtn = skillsCard.querySelector('[data-cp-guides-generate="true"]');
    assert.ok(genBtn);
    genBtn.click();
    await new Promise(r => setTimeout(r, 15));
    assert.equal(guidesCalls.length, 1);
    assert.equal(skillsCard.querySelector('[data-cp-guides-generate="true"]'), null);
    assert.deepEqual(skillsCard.querySelectorAll('.agy-cp-skill-title').map(el => el.textContent), ['架构设计（已翻译）']);

    // Clicking a command button copies prompt and renders toast
    skillsCard.querySelector('.agy-cp-skill-cmd').click();
    await new Promise(r => setTimeout(r, 10));
    assert.deepEqual(copiedTexts, ['/pstack-architect']);
    assert.match(sheet.querySelector('[data-testid="agy-kit-page-msg"]').textContent, /已复制：\/pstack-architect/);
  } finally {
    widget?.dispose({ preserveHotState: false });
    if (origNavDesc) Object.defineProperty(globalThis, 'navigator', origNavDesc);
    else delete globalThis.navigator;
    Object.assign(globalThis, saved);
  }
});

test('createControlPageWidget Skill usage tab handles rapid filter switches without races and restores hot skillsTab', async () => {
  const saved = {
    document: globalThis.document,
    location: globalThis.location,
    MutationObserver: globalThis.MutationObserver,
    hot: globalThis.__agyControlPageHotState
  };

  let widget1 = null;
  let widget2 = null;
  try {
    const { root, head, body, MockEl, docListeners, scrollCalls } = makeMockDom();
    const sheet = new MockEl('div');
    sheet.className = 'agy-sheet';
    body.appendChild(sheet);

    globalThis.document = {
      documentElement: root,
      head,
      body,
      visibilityState: 'visible',
      createElement: t => new MockEl(t),
      getElementById: id => body.querySelector(`[id="${id}"]`) || head.querySelector(`[id="${id}"]`),
      querySelectorAll: s => body.querySelectorAll(s),
      querySelector: s => body.querySelector(s),
      addEventListener(t, fn) {
        if (!docListeners.has(t)) docListeners.set(t, []);
        docListeners.get(t).push(fn);
      },
      removeEventListener(t, fn) {
        const list = docListeners.get(t) || [];
        docListeners.set(t, list.filter(f => f !== fn));
      }
    };
    globalThis.location = { pathname: '/c/conv-usage-cp' };
    globalThis.MutationObserver = class { observe() {} disconnect() {} };

    const usageResolvers = [];
    const usageRequests = [];

    widget1 = createControlPageWidget({
      version: '0.1.0',
      bundleHash: 'usage-cp-1',
      callBridge: (action, params) => {
        if (action === 'kit.state') {
          return Promise.resolve({
            ok: true,
            settings: { enabled: true },
            health: { connected: true, connectionState: 'connected', windowCount: 1 },
            launch: {}
          });
        }
        if (action === 'speed.stats') {
          return Promise.resolve({ ok: true, summary: { totalReplies: 0 }, bins: [], byModel: [], recentAnomalies: [] });
        }
        if (action === 'skills.list') {
          return Promise.resolve({ ok: true, items: [], stats: { pendingEnabled: 0 } });
        }
        if (action === 'usage.stats') {
          usageRequests.push(params);
          return new Promise(resolve => { usageResolvers.push(resolve); });
        }
        return Promise.resolve({ ok: false });
      }
    });

    widget1.open({ section: 'usage' });
    await new Promise(r => setTimeout(r, 10));

    const usageCard = sheet.querySelector('[data-testid="agy-kit-page-usage-card"]');
    assert.ok(usageCard);
    assert.equal(sheet.querySelector('[data-cp-section="usage"]').getAttribute('aria-selected'), 'true');

    sheet.querySelector('[data-cp-usage-range="7d"]').click();
    sheet.querySelector('[data-cp-usage-scope="current"]').click();
    assert.equal(usageRequests.length, 3);
    assert.deepEqual(usageRequests[2], { conversationId: 'conv-usage-cp', range: '7d', scope: 'current', force: false });

    const resolveInit = usageResolvers.shift();
    usageResolvers.shift();
    const resolveLatest = usageResolvers.shift();

    resolveLatest({
      ok: true,
      summary: { totalUses: 4, uniqueSkills: 2, totalConversations: 1 },
      ranking: [{ name: 'skill-latest', displayTitle: 'Skill Latest', slashCommand: '/latest', count: 4, lastUsedAt: new Date().toISOString() }],
      recent: [{ name: 'skill-latest', displayTitle: 'Skill Latest', kind: 'slash', isCurrentConversation: true, at: new Date().toISOString() }]
    });
    await new Promise(r => setTimeout(r, 10));

    resolveInit({
      ok: true,
      summary: { totalUses: 99, uniqueSkills: 9, totalConversations: 9 },
      ranking: [{ name: 'skill-stale', count: 99, lastUsedAt: new Date().toISOString() }],
      recent: []
    });
    await new Promise(r => setTimeout(r, 10));

    const latestUsageCard = sheet.querySelector('[data-testid="agy-kit-page-usage-card"]');
    assert.ok(latestUsageCard.querySelector('.agy-cp-usage-split.has-recent'));
    assert.deepEqual(latestUsageCard.querySelectorAll('.agy-cp-usage-kpis .agy-cp-kpi-val').map(k => k.textContent), ['4', '2', '1']);
    assert.match(latestUsageCard.textContent, /1\. Skill Latest/);
    assert.match(latestUsageCard.textContent, /斜杠/);
    assert.match(latestUsageCard.textContent, /当前/);

    // Hot-state restore preserves open state and activeSection ('usage')
    widget1.dispose({ preserveHotState: true });
    widget2 = createControlPageWidget({
      version: '0.1.0',
      bundleHash: 'usage-cp-2',
      callBridge: async action => {
        if (action === 'kit.state') {
          return { ok: true, settings: { enabled: true }, health: { connected: true, connectionState: 'connected', windowCount: 1 }, launch: {} };
        }
        if (action === 'usage.stats') {
          return { ok: true, summary: { totalUses: 4, uniqueSkills: 2, totalConversations: 1 }, ranking: [], recent: [] };
        }
        if (action === 'skills.list') {
          return { ok: true, items: [], stats: { pendingEnabled: 0 } };
        }
        return { ok: true };
      }
    });
    await new Promise(r => setTimeout(r, 15));
    const card2 = sheet.querySelector('[data-testid="agy-kit-page-usage-card"]');
    assert.ok(card2);
    assert.equal(widget2.status().activeSection, 'usage');
    assert.equal(sheet.querySelector('[data-cp-section="usage"]').getAttribute('aria-selected'), 'true');
    assert.deepEqual(card2.querySelectorAll('.agy-cp-usage-kpis .agy-cp-kpi-val').map(k => k.textContent), ['4', '2', '1']);
  } finally {
    widget1?.dispose({ preserveHotState: false });
    widget2?.dispose({ preserveHotState: false });
    Object.assign(globalThis, saved);
  }
});

test('createControlPageWidget Skill settings tab persists two-tier model settings', async () => {
  const saved = {
    document: globalThis.document,
    location: globalThis.location,
    MutationObserver: globalThis.MutationObserver,
    hot: globalThis.__agyControlPageHotState
  };

  let widget = null;
  try {
    const { root, head, body, MockEl, docListeners, scrollCalls } = makeMockDom();
    const sheet = new MockEl('div');
    sheet.className = 'agy-sheet';
    body.appendChild(sheet);

    globalThis.document = {
      documentElement: root,
      head,
      body,
      visibilityState: 'visible',
      createElement: t => new MockEl(t),
      getElementById: id => body.querySelector(`[id="${id}"]`) || head.querySelector(`[id="${id}"]`),
      querySelectorAll: s => body.querySelectorAll(s),
      querySelector: s => body.querySelector(s),
      addEventListener(t, fn) {
        if (!docListeners.has(t)) docListeners.set(t, []);
        docListeners.get(t).push(fn);
      },
      removeEventListener(t, fn) {
        const list = docListeners.get(t) || [];
        docListeners.set(t, list.filter(f => f !== fn));
      }
    };
    globalThis.location = { pathname: '/c/conv-settings-cp' };
    globalThis.MutationObserver = class { observe() {} disconnect() {} };

    const updatePatches = [];
    let currentSettings = {
      provider: 'auto',
      antigravityModel: 'flash_lite',
      handoffAntigravityModel: 'flash',
      apiBaseUrl: '',
      apiModel: '',
      handoffApiModel: '',
      autoPredict: false,
      autoContextAdvice: false
    };

    widget = createControlPageWidget({
      version: '0.1.0',
      bundleHash: 'settings-cp-1',
      callBridge: async (action, params) => {
        if (action === 'kit.state') {
          return {
            ok: true,
            settings: { enabled: true, skillCopilot: true },
            health: { connected: true, connectionState: 'connected', windowCount: 1 },
            launch: {}
          };
        }
        if (action === 'speed.stats') {
          return { ok: true, summary: { totalReplies: 0 }, bins: [], byModel: [], recentAnomalies: [] };
        }
        if (action === 'skills.list') {
          return { ok: true, items: [], stats: { pendingEnabled: 0 } };
        }
        if (action === 'usage.stats') {
          return { ok: true, summary: { totalUses: 0, uniqueSkills: 0, totalConversations: 0 }, ranking: [], recent: [] };
        }
        if (action === 'predict.status') {
          return { ok: true, settings: currentSettings };
        }
        if (action === 'predict.settings.update') {
          const patch = params?.patch || {};
          updatePatches.push(patch);
          currentSettings = { ...currentSettings, ...patch };
          return { ok: true, settings: currentSettings };
        }
        return { ok: false };
      }
    });

    widget.open({ section: 'settings' });
    await new Promise(r => setTimeout(r, 15));

    const settingsCard = sheet.querySelector('[data-testid="agy-kit-page-settings-card"]');
    assert.ok(settingsCard);
    assert.equal(sheet.querySelector('[data-cp-section="settings"]').getAttribute('aria-selected'), 'true');

    const providerSel = settingsCard.querySelector('[data-cp-setting-provider="true"]');
    const agyGroup = settingsCard.querySelector('[data-cp-setting-group="antigravity"]');
    const apiGroup = settingsCard.querySelector('[data-cp-setting-group="api"]');
    const apiDisclosure = settingsCard.querySelector('[data-cp-api-disclosure="true"]');
    assert.ok(providerSel && agyGroup && apiGroup && apiDisclosure);
    assert.equal(agyGroup.style.display, '');
    assert.equal(apiGroup.style.display, '');
    assert.equal(apiDisclosure.open, false);

    providerSel.dispatchChange('antigravity');
    assert.equal(agyGroup.style.display, '');
    assert.equal(apiGroup.style.display, 'none');

    providerSel.dispatchChange('gemini');
    assert.equal(agyGroup.style.display, 'none');
    assert.equal(apiGroup.style.display, '');
    assert.equal(apiDisclosure.open, true);

    providerSel.dispatchChange('auto');
    assert.equal(agyGroup.style.display, '');
    assert.equal(apiGroup.style.display, '');

    const agySel = settingsCard.querySelector('[data-cp-setting-agy-model="true"]');
    const handoffAgySel = settingsCard.querySelector('[data-cp-setting-handoff-agy-model="true"]');
    const apiModelInput = settingsCard.querySelector('[data-cp-setting-api-model="true"]');
    const handoffApiModelInput = settingsCard.querySelector('[data-cp-setting-handoff-api-model="true"]');
    const autoPredChk = settingsCard.querySelector('[data-cp-setting-auto-predict="true"]');
    const autoCtxChk = settingsCard.querySelector('[data-cp-setting-auto-context="true"]');

    assert.equal(agySel.value, 'flash_lite');
    assert.equal(handoffAgySel.value, 'flash');

    handoffAgySel.value = 'pro';
    apiModelInput.value = 'gemini-2.5-flash-lite';
    handoffApiModelInput.value = 'gemini-2.5-flash';
    autoPredChk.toggleChecked(true);
    autoCtxChk.toggleChecked(true);

    settingsCard.querySelector('[data-cp-setting-save="true"]').click();
    await new Promise(r => setTimeout(r, 15));

    assert.equal(updatePatches.length, 1);
    assert.equal(updatePatches[0].antigravityModel, 'flash_lite');
    assert.equal(updatePatches[0].handoffAntigravityModel, 'pro');
    assert.equal(updatePatches[0].apiModel, 'gemini-2.5-flash-lite');
    assert.equal(updatePatches[0].handoffApiModel, 'gemini-2.5-flash');
    assert.equal(updatePatches[0].autoPredict, true);
    assert.equal(updatePatches[0].autoContextAdvice, true);
    assert.match(sheet.querySelector('[data-testid="agy-kit-page-msg"]').textContent, /模型设置已保存/);
  } finally {
    widget?.dispose({ preserveHotState: false });
    Object.assign(globalThis, saved);
  }
});

test('createControlPageWidget isolates settings form edits from kit.state updates, supports arrow-key tabs, legacy hotState, and global recovery banner', async () => {
  const saved = {
    document: globalThis.document,
    location: globalThis.location,
    MutationObserver: globalThis.MutationObserver,
    hot: globalThis.__agyControlPageHotState
  };

  let widget1 = null;
  let widget2 = null;
  try {
    const { root, head, body, MockEl, docListeners, docState } = makeMockDom();
    const sheet = new MockEl('div');
    sheet.className = 'agy-sheet';
    body.appendChild(sheet);

    globalThis.document = {
      documentElement: root,
      head,
      body,
      visibilityState: 'visible',
      get activeElement() { return docState.activeElement; },
      createElement: t => new MockEl(t),
      getElementById: id => body.querySelector(`[id="${id}"]`) || head.querySelector(`[id="${id}"]`),
      querySelectorAll: s => body.querySelectorAll(s),
      querySelector: s => body.querySelector(s),
      addEventListener(t, fn) {
        if (!docListeners.has(t)) docListeners.set(t, []);
        docListeners.get(t).push(fn);
      },
      removeEventListener(t, fn) {
        const list = docListeners.get(t) || [];
        docListeners.set(t, list.filter(f => f !== fn));
      }
    };
    globalThis.location = { pathname: '/c/conv-isolation' };
    globalThis.MutationObserver = class { observe() {} disconnect() {} };

    let kitResolver = null;
    widget1 = createControlPageWidget({
      version: '0.1.0',
      bundleHash: 'iso-1',
      callBridge: async action => {
        if (action === 'kit.state') {
          return new Promise(resolve => { kitResolver = resolve; });
        }
        if (action === 'predict.status') {
          return {
            ok: true,
            settings: {
              provider: 'auto',
              antigravityModel: 'flash_lite',
              handoffAntigravityModel: 'flash',
              apiBaseUrl: '',
              apiModel: '',
              handoffApiModel: '',
              autoPredict: false,
              autoContextAdvice: false
            }
          };
        }
        if (action === 'skills.list') {
          return { ok: true, items: [], stats: { pendingEnabled: 0 } };
        }
        if (action === 'speed.stats') {
          return { ok: true, summary: { llmCount: 0 }, buckets: [], models: [] };
        }
        if (action === 'usage.stats') {
          return { ok: true, summary: { totalUses: 0, uniqueSkills: 0, totalConversations: 0 }, ranking: [], recent: [] };
        }
        return { ok: true };
      }
    });

    // Open on settings, edit an unsaved field, then resolve kit.state with port-missing
    widget1.open({ section: 'settings' });
    await new Promise(r => setTimeout(r, 15));
    const apiInput = sheet.querySelector('[data-cp-setting-api-model="true"]');
    assert.ok(apiInput);
    apiInput.value = 'unsaved-draft-model';

    kitResolver({
      ok: true,
      settings: { enabled: true },
      health: { connected: false, connectionState: 'port-missing', windowCount: 0 },
      launch: { canRelaunch: false, manualCommand: 'open -a Antigravity --args --remote-debugging-port=0' }
    });
    await new Promise(r => setTimeout(r, 15));

    // Sidebar badge & global recovery banner updated without wiping settings inputs
    assert.match(sheet.querySelector('.agy-cp-badge').textContent, /未开启调试端口/);
    assert.ok(sheet.querySelector('[data-testid="agy-kit-page-recovery"]'));
    assert.equal(sheet.querySelector('[data-cp-setting-api-model="true"]').value, 'unsaved-draft-model');

    // Keyboard tab navigation resets main body scrollTop and moves focus
    const mainBody = sheet.querySelector('.agy-cp-main-body');
    mainBody.scrollTop = 240;
    const settingsTab = sheet.querySelector('[data-cp-section="settings"]');
    for (const fn of settingsTab.listeners.get('keydown') || []) {
      fn({ key: 'ArrowDown', preventDefault() {} });
    }
    assert.equal(widget1.status().activeSection, 'overview');
    assert.equal(mainBody.scrollTop, 0);
    assert.equal(docState.activeElement, sheet.querySelector('[data-cp-section="overview"]'));

    mainBody.scrollTop = 180;
    for (const fn of sheet.querySelector('[data-cp-section="overview"]').listeners.get('keydown') || []) {
      fn({ key: 'ArrowUp', preventDefault() {} });
    }
    assert.equal(widget1.status().activeSection, 'settings');
    assert.equal(mainBody.scrollTop, 0);

    widget1.dispose({ preserveHotState: false });

    // Legacy hot-state migration (skillsTab -> activeSection)
    globalThis.__agyControlPageHotState = { open: true, skillsTab: 'usage', savedAt: Date.now() };
    widget2 = createControlPageWidget({
      version: '0.1.0',
      bundleHash: 'iso-2',
      callBridge: async action => {
        if (action === 'kit.state') {
          return { ok: true, settings: { enabled: true }, health: { connected: true, connectionState: 'connected', windowCount: 1 }, launch: {} };
        }
        if (action === 'usage.stats') {
          return { ok: true, summary: { totalUses: 2, uniqueSkills: 1, totalConversations: 1 }, ranking: [], recent: [] };
        }
        return { ok: true };
      }
    });
    await new Promise(r => setTimeout(r, 15));
    assert.equal(widget2.status().open, true);
    assert.equal(widget2.status().activeSection, 'usage');
    assert.ok(sheet.querySelector('[data-testid="agy-kit-page-usage-card"]'));
  } finally {
    widget1?.dispose({ preserveHotState: false });
    widget2?.dispose({ preserveHotState: false });
    Object.assign(globalThis, saved);
  }
});

test('createControlPageWidget resets clearApiKeyFlag/relaunchConfirm, scopes guides translation, syncs predict settings, and keeps nav focus', async () => {
  const saved = {
    document: globalThis.document,
    location: globalThis.location,
    MutationObserver: globalThis.MutationObserver,
    hot: globalThis.__agyControlPageHotState
  };

  let widget = null;
  try {
    const { root, head, body, MockEl, docListeners, docState } = makeMockDom();
    const sheet = new MockEl('div');
    sheet.className = 'agy-sheet';
    body.appendChild(sheet);

    globalThis.document = {
      documentElement: root,
      head,
      body,
      visibilityState: 'visible',
      get activeElement() { return docState.activeElement; },
      createElement: t => new MockEl(t),
      getElementById: id => body.querySelector(`[id="${id}"]`) || head.querySelector(`[id="${id}"]`),
      querySelectorAll: s => body.querySelectorAll(s),
      querySelector: s => body.querySelector(s),
      addEventListener(t, fn) {
        if (!docListeners.has(t)) docListeners.set(t, []);
        docListeners.get(t).push(fn);
      },
      removeEventListener(t, fn) {
        const list = docListeners.get(t) || [];
        docListeners.set(t, list.filter(f => f !== fn));
      }
    };
    globalThis.location = { pathname: '/c/conv-a' };
    globalThis.MutationObserver = class { observe() {} disconnect() {} };

    const savedPatches = [];
    const predictNotifications = [];
    let relaunchCalls = 0;
    let resolveGuidesA = null;
    let resolveKitRefresh = null;
    let kitCallCount = 0;

    widget = createControlPageWidget({
      version: '0.1.0',
      bundleHash: 'review-fixes',
      onPredictSettingsUpdated: next => predictNotifications.push(next),
      callBridge: async (action, params) => {
        if (action === 'kit.state') {
          kitCallCount += 1;
          if (kitCallCount === 1) {
            return {
              ok: true,
              settings: { enabled: true, skillCopilot: true },
              health: { connected: true, connectionState: 'connected', windowCount: 1 },
              launch: { canRelaunch: true }
            };
          }
          return new Promise(resolve => {
            resolveKitRefresh = resolve;
          });
        }
        if (action === 'kit.relaunch') {
          relaunchCalls += 1;
          return { ok: true };
        }
        if (action === 'predict.status') {
          return {
            ok: true,
            settings: {
              provider: 'gemini',
              hasApiKey: true,
              apiKeyMask: 'AIza***1234',
              apiModel: 'gemini-2.5-flash-lite',
              handoffApiModel: 'gemini-2.5-flash',
              autoPredict: false,
              autoContextAdvice: false
            }
          };
        }
        if (action === 'predict.settings.update') {
          savedPatches.push(params.patch);
          return {
            ok: true,
            settings: { ...params.patch, hasApiKey: !params.patch.clearApiKey }
          };
        }
        if (action === 'skills.list') {
          const cid = extractAgyConversationIdPlaceholder(globalThis.location.pathname);
          if (cid === 'conv-b') {
            return {
              ok: true,
              items: [{ name: 'fresh-b', displayTitle: 'Fresh B', source: 'global', triggerMode: 'manual', copilotRole: 'action' }],
              stats: { pendingEnabled: 0 }
            };
          }
          return {
            ok: true,
            items: [{ name: 'stale-a', displayTitle: 'Stale A', source: 'plugin', triggerMode: 'manual', copilotRole: 'action' }],
            stats: { pendingEnabled: 1 }
          };
        }
        if (action === 'guides.generate') {
          return new Promise(resolve => {
            resolveGuidesA = resolve;
          });
        }
        return { ok: true, summary: {}, ranking: [], recent: [], bins: [], byModel: [], recentAnomalies: [] };
      }
    });

    function extractAgyConversationIdPlaceholder(p) {
      const m = String(p || '').match(/^\/c\/([^/?#]+)/);
      return m ? m[1] : '';
    }

    // 1. Closing settings discards pending clearApiKeyFlag; saving notifies onPredictSettingsUpdated
    widget.open({ section: 'settings' });
    await new Promise(r => setTimeout(r, 15));
    const clearBtn = sheet.querySelector('.agy-cp-btn.danger');
    assert.ok(clearBtn);
    clearBtn.click();
    widget.close();
    widget.open({ section: 'settings' });
    await new Promise(r => setTimeout(r, 15));
    sheet.querySelector('[data-cp-setting-save="true"]').click();
    await new Promise(r => setTimeout(r, 15));
    assert.equal(savedPatches.length, 1);
    assert.equal(savedPatches[0].clearApiKey, false);
    assert.equal(predictNotifications.length, 1);

    // 2. Preserves sidebar keyboard focus across async renderSidebar refresh
    const settingsTab = sheet.querySelector('[data-cp-section="settings"]');
    settingsTab.focus();
    assert.equal(docState.activeElement, settingsTab);

    // 3. Arming relaunch on Overview does NOT carry over to a rebuilt Overview button after tab switch
    sheet.querySelector('[data-cp-section="overview"]').click();
    await new Promise(r => setTimeout(r, 15));
    sheet.querySelector('[data-cp-relaunch="true"]').click();
    sheet.querySelector('[data-cp-section="settings"]').click();
    sheet.querySelector('[data-cp-section="overview"]').click();
    const rebuiltRelaunchBtn = sheet.querySelector('[data-cp-relaunch="true"]');
    assert.equal(rebuiltRelaunchBtn.textContent, '重启调试端口');
    rebuiltRelaunchBtn.click();
    assert.equal(relaunchCalls, 0);

    // 4. Switching conversations cancels/ignores in-flight guides.generate from previous workspace
    sheet.querySelector('[data-cp-section="skills"]').click();
    await new Promise(r => setTimeout(r, 15));
    const genBtn = sheet.querySelector('[data-cp-guides-generate="true"]');
    assert.ok(genBtn);
    genBtn.click();
    assert.ok(resolveGuidesA);

    globalThis.location.pathname = '/c/conv-b';
    widget.onRouteChange('/c/conv-b');
    widget.open({ section: 'skills' });
    await new Promise(r => setTimeout(r, 15));
    resolveGuidesA({
      ok: true,
      items: [{ name: 'stale-a', displayTitle: 'Late A', source: 'plugin', triggerMode: 'manual', copilotRole: 'action' }],
      stats: { pendingEnabled: 0 },
      remainingPending: 0,
      generatedCount: 1
    });
    await new Promise(r => setTimeout(r, 15));
    assert.deepEqual(
      sheet.querySelectorAll('.agy-cp-skill-title').map(el => el.textContent),
      ['Fresh B']
    );

    // Trigger sidebar focus check on async refresh
    const skillsTab = sheet.querySelector('[data-cp-section="skills"]');
    skillsTab.focus();
    const focusedOnOpen = sheet.querySelector('[data-cp-section="skills"]');
    assert.equal(docState.activeElement, focusedOnOpen);
    assert.ok(resolveKitRefresh);
    resolveKitRefresh({
      ok: true,
      settings: { enabled: false },
      health: { connected: true, connectionState: 'connected', windowCount: 1 },
      launch: {}
    });
    await new Promise(r => setTimeout(r, 15));
    assert.equal(docState.activeElement?.getAttribute?.('data-cp-section'), 'skills');
    assert.notEqual(docState.activeElement, focusedOnOpen);
  } finally {
    widget?.dispose({ preserveHotState: false });
    Object.assign(globalThis, saved);
  }
});

test('createControlPageWidget history tab displays run metrics, adoption rate, details, filters, and clear action', async () => {
  const saved = {
    document: globalThis.document,
    location: globalThis.location,
    MutationObserver: globalThis.MutationObserver,
    hot: globalThis.__agyControlPageHotState
  };

  let widget = null;
  try {
    const { root, head, body, MockEl } = makeMockDom();
    const sheet = new MockEl('div');
    sheet.className = 'agy-sheet';
    body.appendChild(sheet);

    globalThis.document = {
      documentElement: root,
      head,
      body,
      visibilityState: 'visible',
      createElement: t => new MockEl(t),
      getElementById: id => body.querySelector(`[id="${id}"]`) || head.querySelector(`[id="${id}"]`),
      querySelectorAll: s => body.querySelectorAll(s),
      querySelector: s => body.querySelector(s),
      addEventListener() {},
      removeEventListener() {}
    };
    globalThis.location = { pathname: '/c/conv-hist-1' };
    globalThis.MutationObserver = class { observe() {} disconnect() {} };

    const historyRequests = [];
    let cleared = false;
    let mockRuns = [
      {
        id: 'run_pred_1',
        kind: 'predict',
        trigger: 'auto',
        status: 'ok',
        at: new Date().toISOString(),
        conversationId: 'conv-hist-1',
        conversationTitle: '实现运行记录面板',
        channel: 'antigravity',
        model: 'flash_lite',
        resolvedModelLabel: 'Gemini 2.5 Flash Lite',
        durationMs: 1400,
        promptChars: 600,
        responseChars: 120,
        inputTokens: 1200,
        outputTokens: 140,
        cachedTokens: 300,
        thinkingTokens: 0,
        totalTokens: 1340,
        usageSource: 'exact',
        summary: '推荐 界面审查',
        detail: {
          stage: '前端开发',
          predictions: [{ id: 'global:better-ui', name: 'better-ui', displayTitle: '界面审查', confidence: 'high', reason: '刚改完样式' }]
        },
        adopted: { skillId: 'global:better-ui', skillName: '界面审查', at: new Date().toISOString() }
      },
      {
        id: 'run_eval_1',
        kind: 'context_eval',
        trigger: 'manual',
        status: 'ok',
        at: new Date().toISOString(),
        conversationId: 'conv-hist-2',
        conversationTitle: '其他对话',
        channel: 'gemini',
        model: 'gemini-2.5-flash-lite',
        durationMs: 900,
        promptChars: 400,
        responseChars: 90,
        inputTokens: 400,
        outputTokens: 60,
        cachedTokens: 0,
        thinkingTokens: 0,
        totalTokens: 460,
        usageSource: 'estimated',
        summary: '建议压缩 · 调试日志较多',
        detail: { action: 'compact', reason: '调试日志较多', triggers: ['上下文达 135k'] },
        adopted: null
      }
    ];

    widget = createControlPageWidget({
      version: '0.1.0',
      bundleHash: 'hist-cp-1',
      callBridge: async (action, params) => {
        if (action === 'kit.state') {
          return { ok: true, settings: { enabled: true }, health: { connected: true, connectionState: 'connected', windowCount: 1 }, launch: {} };
        }
        if (action === 'predict.history.list') {
          historyRequests.push(params);
          const filtered = cleared
            ? []
            : mockRuns.filter(r => {
                if (params.scope === 'current' && r.conversationId !== params.conversationId) return false;
                if (params.kind !== 'all' && r.kind !== params.kind) return false;
                return true;
              });
          const totalTokens = filtered.reduce((acc, r) => acc + r.totalTokens, 0);
          const totalDurationMs = filtered.reduce((acc, r) => acc + r.durationMs, 0);
          const predictWithHits = filtered.filter(r => r.kind === 'predict' && r.detail?.predictions?.length).length;
          const predictAdopted = filtered.filter(r => r.kind === 'predict' && r.adopted).length;
          return {
            ok: true,
            summary: {
              totalRuns: filtered.length,
              okRuns: filtered.length,
              errorRuns: 0,
              autoRuns: filtered.filter(r => r.trigger === 'auto').length,
              manualRuns: filtered.filter(r => r.trigger === 'manual').length,
              totalDurationMs,
              avgDurationMs: filtered.length ? Math.round(totalDurationMs / filtered.length) : 0,
              totalInputTokens: filtered.reduce((acc, r) => acc + r.inputTokens, 0),
              totalOutputTokens: filtered.reduce((acc, r) => acc + r.outputTokens, 0),
              totalCachedTokens: 300,
              totalThinkingTokens: 0,
              totalTokens,
              exactTokenRuns: filtered.filter(r => r.usageSource === 'exact').length,
              estimatedTokenRuns: filtered.filter(r => r.usageSource === 'estimated').length,
              predictRuns: filtered.filter(r => r.kind === 'predict').length,
              predictWithHits,
              predictAdopted,
              adoptionRate: predictWithHits ? Math.round((predictAdopted / predictWithHits) * 100) : null,
              byKind: { predict: 1, context_eval: 1, handoff: 0, guides: 0 }
            },
            runs: filtered,
            totalMatched: filtered.length,
            totalStored: cleared ? 0 : mockRuns.length
          };
        }
        if (action === 'predict.history.clear') {
          cleared = true;
          return { ok: true };
        }
        return { ok: true, items: [], stats: { pendingEnabled: 0 }, summary: { llmCount: 0 } };
      }
    });

    widget.open({ section: 'history' });
    await new Promise(r => setTimeout(r, 15));

    const histCard = sheet.querySelector('[data-testid="agy-kit-page-history-card"]');
    assert.ok(histCard);
    assert.equal(sheet.querySelector('[data-cp-section="history"]').getAttribute('aria-selected'), 'true');
    assert.deepEqual(
      histCard.querySelectorAll('.agy-cp-history-kpis .agy-cp-kpi-val').map(el => el.textContent),
      ['2', '1.8k', '1.1s', '100%']
    );
    const items = histCard.querySelectorAll('[data-cp-history-item="true"]');
    assert.equal(items.length, 2);
    assert.match(items[0].textContent, /已采纳 · 界面审查/);
    assert.match(items[0].textContent, /精确统计/);
    assert.match(items[1].textContent, /调试日志较多/);

    // Filter by current conversation and predict kind
    sheet.querySelector('[data-cp-history-scope="current"]').click();
    await new Promise(r => setTimeout(r, 15));
    assert.equal(histCard.querySelectorAll('[data-cp-history-item="true"]').length, 1);
    assert.equal(historyRequests.at(-1).scope, 'current');
    assert.equal(historyRequests.at(-1).conversationId, 'conv-hist-1');

    sheet.querySelector('[data-cp-history-kind="predict"]').click();
    await new Promise(r => setTimeout(r, 15));
    assert.equal(historyRequests.at(-1).kind, 'predict');

    // Clear history
    sheet.querySelector('[data-cp-history-clear="true"]').click();
    await new Promise(r => setTimeout(r, 15));
    assert.equal(cleared, true);
    assert.equal(histCard.querySelectorAll('[data-cp-history-item="true"]').length, 0);
    assert.match(histCard.textContent, /暂无运行记录/);
  } finally {
    widget?.dispose({ preserveHotState: false });
    Object.assign(globalThis, saved);
  }
});
