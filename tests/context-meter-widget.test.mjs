import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildContextGridCells,
  createContextMeterWidget,
  formatContextTokens,
  getContextMeterLevel
} from '../lib/native-context-meter.mjs';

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
      for (const fn of this.listeners.get('click') || []) {
        fn({ target: this, stopPropagation() {} });
      }
    }
    contains(other) {
      for (let c = other; c; c = c.parentElement) if (c === this) return true;
      return false;
    }
    getBoundingClientRect() {
      return { left: 24, top: 520, right: 420, bottom: 560, width: 396, height: 40 };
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
    _matchesSingle(sel) {
      if (sel.startsWith('.')) {
        return sel.slice(1).split('.').every(c => this.classList.contains(c));
      }
      if (sel.startsWith('#')) {
        return this.id === sel.slice(1);
      }
      const m = sel.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
      return m ? (m[2] === undefined ? this.attrs.has(m[1]) : this.attrs.get(m[1]) === m[2]) : false;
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
  return { root, head, body, MockEl };
}

test('formatContextTokens, getContextMeterLevel, and buildContextGridCells behave accurately', () => {
  assert.equal(formatContextTokens(0), '0');
  assert.equal(formatContextTokens(850), '850');
  assert.equal(formatContextTokens(92500), '92.5k');
  assert.equal(formatContextTokens(512000), '512k');
  assert.equal(formatContextTokens(1048576), '1.05M');

  assert.equal(getContextMeterLevel(18), 'normal');
  assert.equal(getContextMeterLevel(65), 'warn');
  assert.equal(getContextMeterLevel(85), 'critical');

  const cells = buildContextGridCells([
    { key: 'messages', label: '用户消息', color: '#3b82f6', tokens: 100, pct: 0.1 },
    { key: 'agentResponses', label: '回复', color: '#10b981', tokens: 29900, pct: 29.9 },
    { key: 'freeSpace', label: '剩余', color: '#ccc', tokens: 70000, pct: 70.0 }
  ], 100);
  assert.equal(cells.length, 100);
  assert.ok(cells.some(c => c.key === 'messages'), 'tiny non-zero bucket keeps at least 1 cell');
  assert.equal(buildContextGridCells([], 100).length, 100);
});

test('createContextMeterWidget mounts after skill button, toggles bar/grid, inserts /compact, and discards stale responses', async () => {
  const saved = {
    document: globalThis.document,
    window: globalThis.window,
    location: globalThis.location,
    getComputedStyle: globalThis.getComputedStyle,
    MutationObserver: globalThis.MutationObserver
  };

  let widget = null;
  let widgetRestored = null;
  try {
    const { head, body, MockEl } = makeMockDom();
    const card = new MockEl('div');
    card.className = 'surface-composer-card';
    const bar = new MockEl('div');
    const modelBtn = new MockEl('button');
    modelBtn.setAttribute('data-testid', 'model-selector-trigger');
    const skillWrap = new MockEl('span');
    skillWrap.setAttribute('data-agy-skill-guide-btn-wrap', 'true');

    let editorText = '';
    const editor = new MockEl('div');
    editor.setAttribute('data-lexical-editor', 'true');
    Object.defineProperty(editor, 'textContent', {
      get() { return editorText; }
    });
    editor.focus = () => {};
    editor.__lexicalEditor = {
      getEditorState() {
        return {
          _nodeMap: new Map([['root', {
            selectEnd() {
              return { insertText(t) { editorText += t; } };
            }
          }]])
        };
      },
      update(fn) { fn(); }
    };

    bar.appendChild(modelBtn);
    bar.appendChild(skillWrap);
    card.appendChild(bar);
    card.appendChild(editor);
    body.appendChild(card);

    globalThis.document = {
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
    globalThis.window = { innerWidth: 1200, innerHeight: 900, addEventListener() {}, removeEventListener() {} };
    globalThis.location = { pathname: '/c/conv-A' };
    globalThis.getComputedStyle = () => ({ display: 'flex' });
    globalThis.MutationObserver = class { observe() {} disconnect() {} };

    const pending = [];
    widget = createContextMeterWidget({
      version: '0.1.0',
      bundleHash: 'hash1',
      callBridge: (action, params) => new Promise(resolve => {
        pending.push({ action, params, resolve });
      })
    });

    // Mounted right after skillWrap
    assert.equal(bar.children.length, 3);
    assert.equal(bar.children[2].getAttribute('data-agy-context-meter-wrap'), 'true');
    assert.equal(widget.status().mountedButtons, 1);

    // Resolve initial conv-A load with warn level (70% used -> 30% free)
    assert.equal(pending.length, 1);
    pending.shift().resolve({
      ok: true,
      found: true,
      conversationId: 'conv-A',
      model: { id: 'gemini-4-neon-high', label: 'Gemini 4 Neon (High)' },
      contextLimit: 512000,
      modelMaxTokens: 1048576,
      limitSource: 'antigravity',
      usedTokens: 358400,
      freeTokens: 153600,
      usedPercent: 70.0,
      freePercent: 30.0,
      level: 'warn',
      cache: { cacheHitRatio: 84.2, sessionCacheHitRatio: 78.5 },
      compaction: { count: 1, totalSavedTokens: 45000 },
      categories: {
        systemTools: 4800,
        systemPrompt: 5200,
        rulesFiles: 1200,
        skills: 600,
        customAgents: 400,
        mcpTools: 1000,
        mcpInstructions: 200,
        messages: 50000,
        agentResponses: 120000,
        toolCalls: 175200,
        freeSpace: 153600
      },
      deferred: { mcp: 40000, skills: 8000, rules: 2000, total: 50000 },
      details: { heavyToolCalls: [{ label: 'read_file: main.mjs', tokens: 24000 }] }
    });
    await new Promise(r => setTimeout(r, 10));

    const triggerBtn = bar.children[2].querySelector('.agy-cm-trigger');
    assert.equal(triggerBtn.querySelector('.agy-cm-trigger-label').textContent, '余 30%');
    assert.equal(triggerBtn.classList.contains('level-warn'), true);

    // Open popover -> triggers forced refresh
    triggerBtn.click();
    assert.equal(widget.status().popoverOpen, true);
    const pop = body.querySelector('#agy-context-meter-popover');
    assert.ok(pop);
    assert.match(pop.textContent, /剩余 153\.6k/);
    assert.match(pop.textContent, /84\.2%/);

    // Switch to grid view (100 cells)
    const gridBtn = pop.querySelector('[data-cm-view="grid"]');
    gridBtn.click();
    assert.equal(pop.querySelectorAll('.agy-cm-cell').length, 100);

    // Insert /compact closes popover and writes into Lexical editor
    const compactBtn = pop.querySelector('[data-cm-compact="true"]');
    compactBtn.click();
    assert.equal(editorText, '/compact');
    assert.equal(widget.status().popoverOpen, false);

    // Switch to conv-B -> stale conv-A response must be ignored
    const staleReq = pending.shift();
    globalThis.location.pathname = '/c/conv-B';
    widget.onConversationChange('conv-B');
    staleReq.resolve({
      ok: true,
      found: true,
      conversationId: 'conv-A',
      usedPercent: 90,
      freePercent: 10,
      level: 'critical',
      contextLimit: 512000,
      usedTokens: 460800,
      freeTokens: 51200
    });
    await new Promise(r => setTimeout(r, 10));
    assert.equal(triggerBtn.querySelector('.agy-cm-trigger-label').textContent, '上下文');

    // Hot-state preserve across dispose({ preserveHotState: true })
    triggerBtn.click();
    const convBReq = pending.find(p => p.params.conversationId === 'conv-B');
    convBReq?.resolve({ ok: true, found: false, conversationId: 'conv-B' });
    await new Promise(r => setTimeout(r, 10));
    widget.dispose({ preserveHotState: true });
    assert.equal(body.querySelector('#agy-context-meter-popover'), null);
    assert.equal(bar.children.length, 2);

    widgetRestored = createContextMeterWidget({
      version: '0.1.0',
      bundleHash: 'hash2',
      callBridge: async () => ({
        ok: true,
        found: true,
        conversationId: 'conv-B',
        contextLimit: 512000,
        usedTokens: 51200,
        freeTokens: 460800,
        usedPercent: 10,
        freePercent: 90,
        categories: { messages: 51200, freeSpace: 460800 }
      })
    });
    assert.equal(widgetRestored.status().popoverOpen, true);
    assert.equal(body.querySelector('#agy-context-meter-popover').querySelector('[data-cm-view="grid"]').classList.contains('active'), true);
    await new Promise(r => setTimeout(r, 10));
    assert.equal(body.querySelector('#agy-context-meter-popover').querySelectorAll('.agy-cm-cell').length, 100);
  } finally {
    widget?.dispose({ preserveHotState: false });
    widgetRestored?.dispose({ preserveHotState: false });
    Object.assign(globalThis, saved);
  }
});
