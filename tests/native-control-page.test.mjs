import test from 'node:test';
import assert from 'node:assert/strict';
import { createControlPageWidget } from '../lib/native-control-page.mjs';

function makeMockDom() {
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
      this.checked = false;
      this.disabled = false;
      this.open = false;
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
  return { root, head, body, MockEl, docListeners };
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
      speedStats: true
    };
    const bridgeCalls = [];
    const optionUpdates = [];

    widget = createControlPageWidget({
      version: '0.1.0',
      bundleHash: 'abc12345',
      onOptionsUpdated: next => optionUpdates.push(next),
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
                speedStats: 'mounted'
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

    // Click nav button opens standalone page inside .agy-sheet
    navBtn.click();
    assert.equal(widget.status().open, true);
    assert.equal(root.getAttribute('data-agy-control-page-open'), 'true');
    assert.equal(navBtn.getAttribute('aria-current'), 'page');
    const page = sheet.querySelector('[data-agy-control-page="true"]');
    assert.ok(page);
    assert.equal(page.getAttribute('data-browser-occluder'), 'true');
    assert.equal(sheet.getAttribute('data-agy-control-host'), 'true');

    await new Promise(r => setTimeout(r, 15));
    assert.equal(page.querySelector('[data-testid="agy-kit-page-context-card"]'), null);
    assert.equal(page.querySelector('#agy-cp-opt-contextMeter'), null);
    assert.ok(page.querySelector('#agy-cp-opt-keepEmptyWorkspaces'));
    const speedCard = page.querySelector('[data-testid="agy-kit-page-speed-card"]');
    assert.ok(speedCard);
    const ctxAlert = speedCard.querySelector('[data-cp-context-alert="true"]');
    assert.ok(ctxAlert);
    assert.match(ctxAlert.textContent, /245k.*\/compact/);
    assert.match(speedCard.textContent, /48\.2 tok\/s/);
    assert.match(speedCard.textContent, /Gemini 4 Neon/);
    assert.match(speedCard.textContent, /\[链路断连\] Test Chat: API error: EOF/);
    assert.match(speedCard.textContent, /\[异常\] Other Chat: unknown failure/);
    assert.ok(page.querySelector('#agy-cp-opt-speedStats'));

    // Switch speed filter to 7d and current conversation, and toggle metric
    const filter7d = speedCard.querySelector('[data-cp-speed-filter="7d"]');
    filter7d.click();
    await new Promise(r => setTimeout(r, 15));
    assert.ok(bridgeCalls.some(c => c.action === 'speed.stats' && c.params.range === '7d' && c.params.scope === 'all'));

    const filterCur = speedCard.querySelector('[data-cp-speed-filter="current"]');
    filterCur.click();
    await new Promise(r => setTimeout(r, 15));
    assert.ok(bridgeCalls.some(c => c.action === 'speed.stats' && c.params.scope === 'current'));

    const metricLat = speedCard.querySelector('[data-cp-speed-metric="latency"]');
    metricLat.click();
    assert.ok(page.querySelector('[data-cp-speed-metric="latency"]').classList.contains('is-active'));

    // open({ section: 'speed' }) scrolls speed card into view
    let scrolled = false;
    MockEl.prototype.scrollIntoView = function (opts) {
      if (this.getAttribute('data-testid') === 'agy-kit-page-speed-card' && opts?.block === 'start') {
        scrolled = true;
      }
    };
    sheet.querySelector('[data-testid="agy-kit-page-close"]').click();
    assert.equal(widget.status().open, false);
    widget.open({ section: 'speed' });
    assert.equal(scrolled, true);
    delete MockEl.prototype.scrollIntoView;

    // Toggle a feature switch calls kit.settings.set and notifies parent
    const railToggle = page.querySelector('#agy-cp-opt-sidebarHoverRail');
    railToggle.toggleChecked(false);
    await new Promise(r => setTimeout(r, 15));
    assert.ok(bridgeCalls.some(c => c.action === 'kit.settings.set' && c.params.sidebarHoverRail === false));
    assert.equal(optionUpdates.at(-1)?.sidebarHoverRail, false);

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
