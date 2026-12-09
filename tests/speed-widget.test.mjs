import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSpeedStatsWidget,
  formatSpeedWidgetDuration,
  formatSpeedWidgetTps
} from '../lib/native-speed-widget.mjs';
import { createComposerSkillWidget } from '../lib/native-composer-widget.mjs';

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
    dispatchEvent(evt) {
      for (const fn of this.listeners.get(evt.type) || []) {
        fn(evt);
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
          const m = part.match(/^([a-z0-9-]+)?(?:\.([a-z0-9_-]+))?(?:#([a-z0-9_-]+))?(?:\[([^=\]]+)(?:="([^"]*)")?\])?$/i);
          if (!m) return false;
          const [, tag, cls, id, attr, val] = m;
          if (tag && this.tagName !== tag.toUpperCase()) return false;
          if (cls && !this.classList.contains(cls)) return false;
          if (id && this.id !== id) return false;
          if (attr) {
            if (!this.attrs.has(attr)) return false;
            if (val !== undefined && this.attrs.get(attr) !== val) return false;
          }
          return true;
        });
    }
    closest(sel) {
      for (let cur = this; cur; cur = cur.parentElement) {
        if (cur.matches(sel)) return cur;
      }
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

test('formatSpeedWidgetDuration and formatSpeedWidgetTps format values accurately', () => {
  assert.equal(formatSpeedWidgetDuration(420), '420ms');
  assert.equal(formatSpeedWidgetDuration(15200), '15.2s');
  assert.equal(formatSpeedWidgetTps(48.33), '48.3 tok/s');
  assert.equal(formatSpeedWidgetTps(0), '—');
});

test('createSpeedStatsWidget mounts after skill button, renders popover, switches filters, and disposes cleanly', async () => {
  const saved = {
    document: globalThis.document,
    window: globalThis.window,
    location: globalThis.location,
    getComputedStyle: globalThis.getComputedStyle,
    MutationObserver: globalThis.MutationObserver
  };

  let skillWidget = null;
  let speedWidget = null;

  try {
    const { root, head, body, MockEl } = makeMockDom();
    const card = new MockEl('div');
    card.className = 'surface-composer-card';
    const toolbar = new MockEl('div');
    toolbar._display = 'flex';
    const modelBtn = new MockEl('button');
    modelBtn.setAttribute('data-testid', 'model-selector-trigger');
    toolbar.appendChild(modelBtn);
    card.appendChild(toolbar);
    body.appendChild(card);

    globalThis.document = {
      documentElement: root,
      head,
      body,
      visibilityState: 'visible',
      createElement: t => new MockEl(t),
      createElementNS: (_ns, t) => new MockEl(t),
      getElementById: id => body.querySelector(`[id="${id}"]`) || head.querySelector(`[id="${id}"]`),
      querySelectorAll: s => body.querySelectorAll(s),
      querySelector: s => body.querySelector(s),
      addEventListener() {},
      removeEventListener() {}
    };
    globalThis.window = {
      innerWidth: 1280,
      innerHeight: 800,
      addEventListener() {},
      removeEventListener() {}
    };
    globalThis.location = { pathname: '/c/conv-speed-1' };
    globalThis.getComputedStyle = el => ({ display: el._display || 'block' });
    globalThis.MutationObserver = class { observe() {} disconnect() {} };

    skillWidget = createComposerSkillWidget({
      version: '0.1.0',
      bundleHash: 'h1',
      callBridge: async () => ({ ok: true, items: [], pendingEnabled: 0 })
    });

    const openedSections = [];
    const bridgeCalls = [];
    let delayFirst = false;

    speedWidget = createSpeedStatsWidget({
      version: '0.1.0',
      bundleHash: 'h1',
      onOpenControlPage: section => openedSections.push(section),
      callBridge: async (action, params) => {
        bridgeCalls.push({ action, params });
        if (delayFirst) {
          delayFirst = false;
          await new Promise(r => setTimeout(r, 35));
          return {
            ok: true,
            summary: { llmCount: 1, status: 'fast', statusLabel: '流畅', effectiveTps: 99.9, medianLatencyMs: 2000, errorCount: 0, diagnosis: 'stale' },
            buckets: [],
            models: []
          };
        }
        return {
          ok: true,
          range: params.range,
          scope: params.scope,
          conversationId: params.conversationId,
          summary: {
            llmCount: params.range === '7d' ? 20 : 8,
            toolCount: 5,
            errorCount: params.range === '7d' ? 2 : 0,
            conversationCount: 2,
            medianLatencyMs: 11200,
            p90LatencyMs: 22000,
            medianTtftMs: 4100,
            p90TtftMs: 7500,
            effectiveTps: params.range === '7d' ? 41.5 : 52.4,
            streamTps: 115.2,
            medianToolMs: 900,
            status: params.range === '7d' ? 'slow' : 'fast',
            statusLabel: params.range === '7d' ? '偏慢' : '流畅',
            diagnosis: params.range === '7d' ? '检测到 2 次异常重试' : '有效速度 52.4 tok/s，单步中位 11.2s',
            contextAlert: params.scope === 'current'
              ? {
                  scope: 'current',
                  level: 'warn',
                  tokens: 260000,
                  formattedTokens: '260k',
                  threshold: 200000,
                  message: '当前会话上下文已达 260k，建议执行 /compact 或新开会话以降低首字等待'
                }
              : null
          },
          buckets: [
            { key: 'b1', label: '15:00', llmCount: 4, medianLatencyMs: 10000, effectiveTps: 54.0, errorCount: 0 },
            { key: 'b2', label: '16:00', llmCount: 4, medianLatencyMs: 12400, effectiveTps: 50.8, errorCount: params.range === '7d' ? 1 : 0 }
          ],
          models: [
            { modelKey: 'gemini-4-neon-high', label: 'Gemini 4 Neon (High)', llmCount: 8, medianLatencyMs: 11200, effectiveTps: 52.4 }
          ]
        };
      }
    });

    await new Promise(r => setTimeout(r, 15));

    // Verify order: modelBtn -> skillCopilot -> speedStats
    assert.equal(toolbar.children[0], modelBtn);
    assert.equal(toolbar.children[1].getAttribute('data-agy-skill-guide-btn-wrap'), 'true');
    assert.equal(toolbar.children[2].getAttribute('data-agy-speed-stats-wrap'), 'true');

    const trigger = toolbar.children[2].querySelector('.agy-sp-trigger');
    assert.ok(trigger.classList.contains('status-fast'));
    assert.match(trigger.getAttribute('aria-label'), /52\.4 tok\/s/);

    const styleCss = head.querySelector('#agy-speed-stats-style')?.textContent || '';
    assert.match(styleCss, /\.agy-sp-body\s*\{[\s\S]*?overflow-x:\s*hidden;/);
    assert.match(styleCss, /html\.overlay-scrollbars\s+#agy-speed-stats-popover\s+\.agy-sp-body\s*\{[\s\S]*?scrollbar-width:\s*none;/);

    // Open popover
    trigger.click();
    await new Promise(r => setTimeout(r, 15));
    const pop = body.querySelector('#agy-speed-stats-popover');
    assert.ok(pop);
    assert.equal(pop.getAttribute('data-browser-occluder'), 'true');
    assert.match(pop.textContent, /52\.4 tok\/s/);
    assert.match(pop.textContent, /Gemini 4 Neon/);

    // Test stale response guard + filter switch to 7d
    delayFirst = true;
    pop.querySelector('[data-sp-filter="current"]').click();
    await new Promise(r => setTimeout(r, 5));
    pop.querySelector('[data-sp-filter="7d"]').click();
    await new Promise(r => setTimeout(r, 45));
    const popAfter = body.querySelector('#agy-speed-stats-popover');
    assert.match(popAfter.textContent, /41\.5 tok\/s/);
    assert.doesNotMatch(popAfter.textContent, /99\.9 tok\/s/);

    // Switch to current conversation with high context -> shows /compact banner & trigger tooltip hint
    popAfter.querySelector('[data-sp-filter="current"]').click();
    await new Promise(r => setTimeout(r, 15));
    const popCur = body.querySelector('#agy-speed-stats-popover');
    const ctxBanner = popCur.querySelector('[data-sp-context-alert="true"]');
    assert.ok(ctxBanner);
    assert.match(ctxBanner.textContent, /260k.*\/compact/);
    assert.match(trigger.getAttribute('aria-label'), /当前上下文 260k（建议 \/compact）/);

    // Switch back to 7d for bucket hover test
    popCur.querySelector('[data-sp-filter="7d"]').click();
    await new Promise(r => setTimeout(r, 15));
    const pop7d = body.querySelector('#agy-speed-stats-popover');

    // Hover bucket readout
    const bucketCol = pop7d.querySelector('[data-sp-bucket="b2"]');
    bucketCol.dispatchEvent({ type: 'mouseenter' });
    assert.match(pop7d.querySelector('.agy-sp-readout').textContent, /16:00：4 步/);

    // Toggle metric to latency
    pop7d.querySelector('[data-sp-metric="latency"]').click();
    assert.ok(body.querySelector('[data-sp-metric="latency"]').classList.contains('is-active'));

    // Click footer link -> closes popover & opens control page speed section
    body.querySelector('[data-sp-open-page="true"]').click();
    assert.equal(speedWidget.status().popoverOpen, false);
    assert.deepEqual(openedSections, ['speed']);

    // Clean dispose
    speedWidget.dispose({ preserveHotState: false });
    assert.equal(toolbar.querySelector('[data-agy-speed-stats-wrap="true"]'), null);
    assert.equal(head.querySelector('#agy-speed-stats-style'), null);
  } finally {
    speedWidget?.dispose({ preserveHotState: false });
    skillWidget?.dispose({ preserveHotState: false });
    Object.assign(globalThis, saved);
  }
});

test('createSpeedStatsWidget renders contextAlert in tooltip and popover even when llmCount is 0', async () => {
  const saved = {
    document: globalThis.document,
    window: globalThis.window,
    location: globalThis.location,
    getComputedStyle: globalThis.getComputedStyle,
    MutationObserver: globalThis.MutationObserver
  };

  let speedWidget = null;
  try {
    const { root, head, body, MockEl } = makeMockDom();
    const card = new MockEl('div');
    card.className = 'surface-composer-card';
    const toolbar = new MockEl('div');
    toolbar._display = 'flex';
    const modelBtn = new MockEl('button');
    modelBtn.setAttribute('data-testid', 'model-selector-trigger');
    toolbar.appendChild(modelBtn);
    card.appendChild(toolbar);
    body.appendChild(card);

    globalThis.document = {
      documentElement: root,
      head,
      body,
      visibilityState: 'visible',
      createElement: t => new MockEl(t),
      createElementNS: (_ns, t) => new MockEl(t),
      getElementById: id => body.querySelector(`[id="${id}"]`) || head.querySelector(`[id="${id}"]`),
      querySelectorAll: s => body.querySelectorAll(s),
      querySelector: s => body.querySelector(s),
      addEventListener() {},
      removeEventListener() {}
    };
    globalThis.window = { innerWidth: 1280, innerHeight: 800, addEventListener() {}, removeEventListener() {} };
    globalThis.location = { pathname: '/c/conv-empty-today' };
    globalThis.getComputedStyle = el => ({ display: el._display || 'block' });
    globalThis.MutationObserver = class { observe() {} disconnect() {} };

    speedWidget = createSpeedStatsWidget({
      version: '0.1.0',
      bundleHash: 'h-empty',
      callBridge: async () => ({
        ok: true,
        summary: {
          llmCount: 0,
          diagnosis: '所选时间范围内暂无模型运行记录',
          contextAlert: {
            scope: 'current',
            level: 'warn',
            tokens: 245000,
            formattedTokens: '245k',
            message: '当前会话上下文已达 245k，建议执行 /compact 或新开会话以降低首字等待'
          }
        },
        buckets: [],
        models: []
      })
    });

    await new Promise(r => setTimeout(r, 15));
    const trigger = toolbar.querySelector('.agy-sp-trigger');
    assert.ok(trigger);
    assert.match(trigger.getAttribute('aria-label'), /当前上下文 245k（建议 \/compact）/);

    trigger.click();
    await new Promise(r => setTimeout(r, 15));
    const pop = body.querySelector('#agy-speed-stats-popover');
    assert.ok(pop);
    const ctxBanner = pop.querySelector('[data-sp-context-alert="true"]');
    assert.ok(ctxBanner);
    assert.match(ctxBanner.textContent, /245k.*\/compact/);
    assert.ok(pop.querySelector('.agy-sp-empty'));
  } finally {
    speedWidget?.dispose({ preserveHotState: false });
    Object.assign(globalThis, saved);
  }
});
