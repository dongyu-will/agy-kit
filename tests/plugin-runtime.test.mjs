import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { createSettingsStore, DEFAULT_SETTINGS } from '../lib/settings.mjs';
import { buildInjectedSource, isHubTarget, isLoopbackHttpsPage } from '../lib/cdp-host.mjs';
import { startSidecarWebUi } from '../lib/web-ui.mjs';

test('plugin, package, and sidecar JSON manifests are valid and consistent', () => {
  const readJson = relPath => JSON.parse(readFileSync(new URL(relPath, import.meta.url), 'utf8'));
  const plugin = readJson('../plugin.json');
  const pkg = readJson('../package.json');
  const sidecar = readJson('../sidecars/kit/sidecar.json');

  assert.equal(plugin.name, 'agy-kit');
  assert.equal(plugin.displayName, 'Agy Kit');
  assert.equal(pkg.name, 'agy-kit');
  assert.equal(sidecar.command, 'node');
  assert.deepEqual(sidecar.args, ['main.mjs']);
  assert.equal(sidecar.display_name, 'Agy Kit');
  assert.match(sidecar.description, /无活跃对话工作区/);
  assert.match(sidecar.description, /运行速度统计/);
});

test('settings store persists, sanitizes, and notifies subscribers', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-shell-settings-'));
  try {
    const store = createSettingsStore(dir);
    assert.deepEqual(store.get(), DEFAULT_SETTINGS);

    const events = [];
    const unsubscribe = store.subscribe(next => events.push(next));

    const updated = store.set({
      sidebarHoverRail: false,
      enabled: 'not-a-boolean',
      unknownKey: 123
    });
    assert.deepEqual(updated, {
      enabled: true,
      sidebarHoverRail: false,
      keepEmptyWorkspaces: true,
      topBarUnifiedTabs: true,
      browserToolbar: true,
      skillCopilot: true,
      speedStats: true
    });
    assert.equal(events.length, 1);
    assert.deepEqual(events[0], updated);

    const reloaded = createSettingsStore(dir);
    assert.deepEqual(reloaded.get(), updated);

    unsubscribe();
    store.set({ topBarUnifiedTabs: false });
    assert.equal(events.length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('cdp-host target filters and buildInjectedSource produce valid deterministic JS', () => {
  assert.equal(
    isLoopbackHttpsPage({ type: 'page', url: 'https://127.0.0.1:55300/c/abc' }),
    true
  );
  assert.equal(
    isLoopbackHttpsPage({ type: 'iframe', url: 'https://127.0.0.1:55300/c/abc' }),
    false
  );
  assert.equal(
    isLoopbackHttpsPage({ type: 'page', url: 'https://example.com/' }),
    false
  );

  assert.equal(
    isHubTarget({
      type: 'page',
      title: 'My Chat - Project - Antigravity',
      url: 'https://127.0.0.1:55300/c/conv_123'
    }),
    true
  );
  for (const nativePath of ['/customizations', '/automations', '/plugins', '/settings']) {
    assert.equal(
      isHubTarget({
        type: 'page',
        title: 'Some View',
        url: `https://127.0.0.1:55300${nativePath}`
      }),
      true
    );
  }
  assert.equal(
    isHubTarget({
      type: 'page',
      title: 'External Plugin Page',
      url: 'https://127.0.0.1:55300/powertools'
    }),
    false
  );
  assert.equal(
    isHubTarget({
      type: 'page',
      title: 'Random Dev Server',
      url: 'https://localhost:3000/'
    }),
    false
  );

  const built1 = buildInjectedSource({ version: '0.1.0' });
  const built2 = buildInjectedSource({ version: '0.1.0' });
  assert.equal(built1.bundleHash, built2.bundleHash);
  assert.match(built1.bundleHash, /^[0-9a-f]{16}$/);
  assert.doesNotThrow(() => new Function(built1.source));
  assert.doesNotThrow(() => new vm.Script(built1.source, { filename: 'injected-bundle.js' }));
  assert.doesNotMatch(built1.source, /^[ \t]*(?:import|export)\s+/m);
});

function createMinimalFakeDom() {
  const docListeners = new Map();
  const makeEl = tag => {
    const attrs = new Map();
    const children = [];
    const el = {
      tagName: tag.toUpperCase(),
      isConnected: true,
      style: {
        setProperty() {},
        removeProperty() {}
      },
      classList: {
        add() {},
        remove() {},
        contains() { return false; }
      },
      children,
      parentNode: null,
      textContent: '',
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(child) {
        child.parentNode = el;
        children.push(child);
        return child;
      },
      remove() {
        el.isConnected = false;
        if (el.parentNode) {
          const idx = el.parentNode.children.indexOf(el);
          if (idx >= 0) el.parentNode.children.splice(idx, 1);
          el.parentNode = null;
        }
      },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      addEventListener() {},
      removeEventListener() {},
      closest() { return null; }
    };
    return el;
  };

  const doc = {
    documentElement: makeEl('html'),
    head: makeEl('head'),
    body: makeEl('body'),
    activeElement: null,
    createElement: makeEl,
    querySelector(sel) {
      if (sel.startsWith('style[')) {
        const attr = sel.slice(6, -1);
        return doc.head.children.find(c => c.hasAttribute(attr)) || null;
      }
      return null;
    },
    querySelectorAll() { return []; },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    }
  };
  return doc;
}

test('client-runtime boots in isolated global, updates options, and disposes cleanly', () => {
  const doc = createMinimalFakeDom();
  const { source, bundleHash } = buildInjectedSource({
    version: '0.1.0',
    settingsObj: { enabled: true, sidebarHoverRail: true, keepEmptyWorkspaces: true, topBarUnifiedTabs: true, browserToolbar: true, skillCopilot: true, speedStats: true }
  });

  const intervals = new Set();
  const bridgeCalls = [];
  const sandbox = {
    document: doc,
    location: { protocol: 'https:', hostname: '127.0.0.1', pathname: '/c/test-conv' },
    console,
    AbortController,
    setTimeout,
    clearTimeout,
    setInterval(fn, ms) {
      const id = setInterval(fn, ms);
      intervals.add(id);
      return id;
    },
    clearInterval(id) {
      intervals.delete(id);
      clearInterval(id);
    },
    addEventListener() {},
    removeEventListener() {},
    __agyKitBridge(raw) {
      bridgeCalls.push(JSON.parse(raw));
    },
    __otherPlugin: { sentinel: 'untouched' }
  };
  sandbox.window = sandbox;
  sandbox.top = sandbox;
  doc.defaultView = sandbox;

  vm.runInNewContext(source, sandbox);

  try {
    assert.ok(sandbox.__agyKit, 'globalThis.__agyKit should be initialized');
    assert.equal(sandbox.__agyKit.bundleHash, bundleHash);
    const st = sandbox.__agyKit.status();
    assert.equal(st.healthy, true);
    assert.deepEqual({ ...st.featureStates }, {
      sidebarHoverRail: 'native',
      keepEmptyWorkspaces: 'idle',
      topBarUnifiedTabs: 'idle',
      browserToolbar: 'idle',
      skillCopilot: 'idle',
      speedStats: 'idle',
      controlPage: 'idle'
    });
    assert.deepEqual({ ...sandbox.__agyKit.getOptions() }, {
      enabled: true,
      sidebarHoverRail: true,
      keepEmptyWorkspaces: true,
      topBarUnifiedTabs: true,
      browserToolbar: true,
      skillCopilot: true,
      speedStats: true
    });

    const updated = sandbox.__agyKit.setOptions({ sidebarHoverRail: false, keepEmptyWorkspaces: false, browserToolbar: false, skillCopilot: false, speedStats: false });
    assert.equal(updated.sidebarHoverRail, false);
    assert.equal(updated.keepEmptyWorkspaces, false);
    assert.equal(updated.browserToolbar, false);
    assert.equal(updated.skillCopilot, false);
    assert.equal(updated.speedStats, false);
    assert.equal(sandbox.__agyKit.getOptions().sidebarHoverRail, false);
    assert.equal(sandbox.__agyKit.getOptions().keepEmptyWorkspaces, false);
    assert.equal(sandbox.__agyKit.getOptions().browserToolbar, false);
    assert.equal(sandbox.__agyKit.getOptions().skillCopilot, false);
    assert.equal(sandbox.__agyKit.getOptions().speedStats, false);

    sandbox.__agyKit.dispose();
    assert.equal(sandbox.__agyKit, undefined);
    assert.equal(sandbox.__agyKitBoot, undefined);
    assert.deepEqual(sandbox.__otherPlugin, { sentinel: 'untouched' });
    assert.equal(intervals.size, 0);
  } finally {
    for (const id of intervals) clearInterval(id);
  }
});

test('web-ui enforces token auth, handles settings, reinject, relaunch, and error paths', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-shell-web-'));
  let close = null;
  let closeNoRelaunch = null;
  try {
    const store = createSettingsStore(dir);
    let pushed = null;
    let reinjected = 0;
    let relaunched = 0;

    close = await startSidecarWebUi({
      port: 0,
      token: 'secret-token',
      version: '0.1.0',
      getState: () => ({
        settings: store.get(),
        health: {
          connected: true,
          connectionState: 'connected',
          windowCount: 1,
          debugPort: 55294,
          bundleHash: '0123456789abcdef',
          lastError: ''
        },
        launch: {
          platform: 'darwin',
          remoteSsh: false,
          canRelaunch: true,
          relaunchInProgress: false,
          manualCommand: 'open -a Antigravity --args --remote-debugging-port=0'
        }
      }),
      onSettingsChange: async patch => {
        const next = store.set(patch);
        pushed = next;
        return { settings: next, health: { connected: true, connectionState: 'connected', windowCount: 1 } };
      },
      onReinject: async () => {
        reinjected++;
      },
      onRelaunch: async () => {
        relaunched++;
        return { ok: true, reason: 'scheduled', message: 'scheduled' };
      },
      onSpeedStats: async ({ range, scope, conversationId, force }) => ({
        ok: true,
        range,
        scope,
        conversationId,
        force,
        summary: {
          llmCount: 4,
          toolCount: 2,
          errorCount: 0,
          conversationCount: 1,
          medianLatencyMs: 9500,
          p90LatencyMs: 14000,
          maxLatencyMs: 14000,
          medianTtftMs: 4200,
          p90TtftMs: 5500,
          effectiveTps: 55.2,
          streamTps: 120.5,
          medianToolMs: 800,
          cacheHitRatio: 90,
          status: 'fast',
          statusLabel: '流畅',
          diagnosis: '有效速度 55.2 tok/s，单步中位 9.5s'
        },
        buckets: [],
        models: [],
        recentErrors: [],
        slowestSteps: []
      }),
      onUpdateCheck: async () => ({
        ok: true,
        hasUpdate: true,
        canUpdate: true,
        message: '发现 1 个新提交'
      }),
      onUpdateApply: async () => ({
        ok: true,
        updated: true,
        hasUpdate: false,
        canUpdate: false,
        message: '已更新到 abc1234'
      })
    });

    const htmlRes = await fetch(`${close.origin}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.match(html, /--agy-accent/);
    assert.match(html, /var\(--foreground,/);
    assert.match(html, /var\(--card-foreground,/);
    assert.match(html, /var\(--font-sans,/);
    assert.match(html, /var\(--font-mono,/);
    assert.match(html, /Agy Kit/);
    assert.match(html, /保留无活跃对话工作区/);
    assert.match(html, /内置浏览器顶栏设备分辨率切换/);
    assert.match(html, /输入框 Skill Copilot 浮层/);
    assert.doesNotMatch(html, /id="context-card"/);
    assert.doesNotMatch(html, /opt-context-meter/);
    assert.match(html, /输入框运行速度统计/);
    assert.match(html, /运行速度统计/);
    assert.match(html, /id="speed-card"/);
    assert.doesNotMatch(html, /\bctx-/);
    assert.match(html, /\.sp-head\b/);
    assert.match(html, /\.sp-detail-item\b/);
    assert.match(html, /btn-check-update/);
    assert.match(html, /btn-apply-update/);
    assert.doesNotMatch(html, /data-main-tab/);
    assert.doesNotMatch(html, /panel-devtools/);
    assert.doesNotMatch(html, /powertools/i);
    for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
      assert.doesNotThrow(() => new Function(m[1]));
    }

    const preloadRes = await fetch(`${close.origin}/preload.js`);
    assert.equal(preloadRes.status, 200);

    const notFoundRes = await fetch(`${close.origin}/unknown`);
    assert.equal(notFoundRes.status, 404);

    const unauthRes = await fetch(`${close.origin}/api/status`);
    assert.equal(unauthRes.status, 401);

    const unauthRelaunch = await fetch(`${close.origin}/api/relaunch`, { method: 'POST', body: '{}' });
    assert.equal(unauthRelaunch.status, 401);

    const statusRes = await fetch(`${close.origin}/api/status`, {
      headers: { 'x-sidecar-token': 'secret-token' }
    });
    assert.equal(statusRes.status, 200);
    const statusJson = await statusRes.json();
    assert.equal(statusJson.settings.enabled, true);
    assert.equal(statusJson.launch.canRelaunch, true);

    const removedCtxRes = await fetch(`${close.origin}/api/context`, {
      headers: { 'x-sidecar-token': 'secret-token' }
    });
    assert.equal(removedCtxRes.status, 404);

    const unauthSpeed = await fetch(`${close.origin}/api/speed`);
    assert.equal(unauthSpeed.status, 401);

    const speedRes = await fetch(
      `${close.origin}/api/speed?range=7d&scope=current&conversationId=conv-xyz&force=1`,
      { headers: { 'x-sidecar-token': 'secret-token' } }
    );
    assert.equal(speedRes.status, 200);
    const speedJson = await speedRes.json();
    assert.equal(speedJson.ok, true);
    assert.equal(speedJson.range, '7d');
    assert.equal(speedJson.scope, 'current');
    assert.equal(speedJson.conversationId, 'conv-xyz');
    assert.equal(speedJson.force, true);

    const invalidJsonRes = await fetch(`${close.origin}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-sidecar-token': 'secret-token' },
      body: '{bad-json'
    });
    assert.equal(invalidJsonRes.status, 400);

    const badPatch = await fetch(`${close.origin}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-sidecar-token': 'secret-token' },
      body: JSON.stringify({ sidebarHoverRail: 'yes' })
    });
    assert.equal(badPatch.status, 400);

    const goodPatch = await fetch(`${close.origin}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-sidecar-token': 'secret-token' },
      body: JSON.stringify({ sidebarHoverRail: false, skillCopilot: false })
    });
    assert.equal(goodPatch.status, 200);
    const patchJson = await goodPatch.json();
    assert.equal(patchJson.settings.sidebarHoverRail, false);
    assert.equal(patchJson.settings.skillCopilot, false);
    assert.deepEqual(pushed, {
      enabled: true,
      sidebarHoverRail: false,
      keepEmptyWorkspaces: true,
      topBarUnifiedTabs: true,
      browserToolbar: true,
      skillCopilot: false,
      speedStats: true
    });

    const reinjectRes = await fetch(`${close.origin}/api/reinject`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-sidecar-token': 'secret-token' },
      body: '{}'
    });
    assert.equal(reinjectRes.status, 200);
    assert.equal(reinjected, 1);

    const relaunchRes = await fetch(`${close.origin}/api/relaunch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-sidecar-token': 'secret-token' },
      body: '{}'
    });
    assert.equal(relaunchRes.status, 200);
    const relaunchJson = await relaunchRes.json();
    assert.equal(relaunched, 1);
    assert.equal(relaunchJson.relaunch.ok, true);
    assert.equal(relaunchJson.relaunch.reason, 'scheduled');

    const removedDtRes = await fetch(`${close.origin}/api/devtools/targets`, {
      headers: { 'x-sidecar-token': 'secret-token' }
    });
    assert.equal(removedDtRes.status, 404);

    const unauthUpdate = await fetch(`${close.origin}/api/update/check`, { method: 'POST', body: '{}' });
    assert.equal(unauthUpdate.status, 401);

    const updateCheckRes = await fetch(`${close.origin}/api/update/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-sidecar-token': 'secret-token' },
      body: '{}'
    });
    assert.equal(updateCheckRes.status, 200);
    const updateCheckJson = await updateCheckRes.json();
    assert.equal(updateCheckJson.update.hasUpdate, true);
    assert.equal(updateCheckJson.update.canUpdate, true);

    const updateApplyRes = await fetch(`${close.origin}/api/update/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-sidecar-token': 'secret-token' },
      body: '{}'
    });
    assert.equal(updateApplyRes.status, 200);
    const updateApplyJson = await updateApplyRes.json();
    assert.equal(updateApplyJson.update.updated, true);

    closeNoRelaunch = await startSidecarWebUi({
      port: 0,
      version: '0.1.0',
      getState: () => ({ settings: store.get(), health: {} })
    });
    const noRelaunchRes = await fetch(`${closeNoRelaunch.origin}/api/relaunch`, { method: 'POST', body: '{}' });
    assert.equal(noRelaunchRes.status, 501);
    const noUpdateCheckRes = await fetch(`${closeNoRelaunch.origin}/api/update/check`, { method: 'POST', body: '{}' });
    assert.equal(noUpdateCheckRes.status, 501);
    const noUpdateApplyRes = await fetch(`${closeNoRelaunch.origin}/api/update/apply`, { method: 'POST', body: '{}' });
    assert.equal(noUpdateApplyRes.status, 501);
    const noSpeedRes = await fetch(`${closeNoRelaunch.origin}/api/speed`);
    assert.equal(noSpeedRes.status, 501);
  } finally {
    if (close) await close();
    if (closeNoRelaunch) await closeNoRelaunch();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('web-ui update endpoints preserve fresh action response over cached state.update', async () => {
  let close = null;
  try {
    close = await startSidecarWebUi({
      port: 0,
      version: '0.1.0',
      getState: () => ({
        settings: {},
        health: {},
        update: { ok: true, reason: 'up-to-date', message: 'stale' }
      }),
      onUpdateCheck: async () => ({ ok: false, reason: 'busy', message: 'busy' }),
      onUpdateApply: async () => ({ ok: false, reason: 'busy', message: 'busy' })
    });

    const checkRes = await fetch(`${close.origin}/api/update/check`, { method: 'POST', body: '{}' });
    assert.equal(checkRes.status, 200);
    const checkJson = await checkRes.json();
    assert.equal(checkJson.update.reason, 'busy');
    assert.equal(checkJson.update.message, 'busy');

    const applyRes = await fetch(`${close.origin}/api/update/apply`, { method: 'POST', body: '{}' });
    assert.equal(applyRes.status, 200);
    const applyJson = await applyRes.json();
    assert.equal(applyJson.update.reason, 'busy');
    assert.equal(applyJson.update.message, 'busy');
  } finally {
    if (close) await close();
  }
});

test('web-ui inline script renders speed errors with categoryLabel and .sp-* classes', async () => {
  let close = null;
  const intervals = new Set();
  const timeouts = new Set();
  try {
    close = await startSidecarWebUi({
      port: 0,
      version: '0.1.0',
      getState: () => ({
        settings: { ...DEFAULT_SETTINGS },
        health: { connected: true, connectionState: 'connected', windowCount: 1 },
        launch: { canRelaunch: true }
      }),
      onSpeedStats: async () => ({
        ok: true,
        summary: {
          llmCount: 2,
          toolCount: 1,
          errorCount: 2,
          conversationCount: 1,
          medianLatencyMs: 8000,
          p90LatencyMs: 9000,
          medianTtftMs: 2500,
          effectiveTps: 50,
          streamTps: 80,
          medianToolMs: 400,
          cacheHitRatio: 80,
          status: 'degraded',
          statusLabel: '异常偏多',
          diagnosis: '检测到 2 次 API 异常'
        },
        buckets: [{ key: '16:00', label: '16:00', llmCount: 2, medianLatencyMs: 8000, effectiveTps: 50, errorCount: 2 }],
        models: [{ modelKey: 'gemini-4-neon-high', label: 'Gemini 4 Neon (High)', llmCount: 2, medianLatencyMs: 8000, effectiveTps: 50 }],
        recentErrors: [
          { at: 1796632000000, conversationId: 'conv-1', conversationTitle: 'Test Chat', category: 'network', categoryLabel: '链路断连', message: 'API error: EOF' },
          { at: 1796631900000, conversationId: 'conv-2', conversationTitle: 'Fallback Chat', message: 'unexpected error' }
        ],
        slowestSteps: []
      })
    });

    const htmlRes = await fetch(`${close.origin}/`);
    const html = await htmlRes.text();
    const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
    assert.ok(scriptMatch);

    const makeEl = tag => {
      const attrs = new Map();
      const children = [];
      let className = '';
      const classSet = new Set();
      const syncClass = v => {
        className = String(v || '');
        classSet.clear();
        for (const c of className.split(/\s+/).filter(Boolean)) classSet.add(c);
      };
      const el = {
        tagName: tag.toUpperCase(),
        style: {},
        children,
        parentNode: null,
        open: false,
        checked: false,
        disabled: false,
        _text: '',
        get className() { return className; },
        set className(v) { syncClass(v); },
        get textContent() {
          return children.length ? children.map(c => c.textContent).join('') : el._text;
        },
        set textContent(v) {
          children.length = 0;
          el._text = String(v ?? '');
        },
        classList: {
          add(...names) { for (const n of names) if (n) classSet.add(n); className = [...classSet].join(' '); },
          remove(...names) { for (const n of names) classSet.delete(n); className = [...classSet].join(' '); },
          toggle(n, force) {
            const on = force === undefined ? !classSet.has(n) : Boolean(force);
            if (on) classSet.add(n); else classSet.delete(n);
            className = [...classSet].join(' ');
            return on;
          },
          contains(n) { return classSet.has(n); }
        },
        setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'class') syncClass(v); },
        getAttribute(k) { return k === 'class' ? className : (attrs.get(k) ?? null); },
        appendChild(c) { c.parentNode = el; children.push(c); return c; },
        addEventListener() {},
        querySelectorAll(sel) {
          const out = [];
          const walk = node => {
            for (const c of node.children) {
              if (
                (sel.startsWith('.') && c.classList.contains(sel.slice(1))) ||
                (sel === 'details' && c.tagName === 'DETAILS') ||
                (sel === 'button' && c.tagName === 'BUTTON')
              ) {
                out.push(c);
              }
              walk(c);
            }
          };
          walk(el);
          return out;
        },
        querySelector(sel) { return el.querySelectorAll(sel)[0] || null; }
      };
      return el;
    };

    const ids = new Map();
    for (const id of [
      'status-badge', 'dot', 'statusText', 'diag-disclosure', 'diag-meta', 'diag',
      'recovery-card', 'recovery-desc', 'btn-relaunch', 'manual-cmd', 'btn-copy-cmd',
      'feature-list', 'opt-enabled', 'opt-rail', 'opt-empty-workspaces', 'opt-topbar',
      'opt-browser-toolbar', 'opt-skill-copilot', 'opt-speed-stats', 'state-rail',
      'state-empty-workspaces', 'state-topbar', 'state-browser-toolbar', 'state-skill-copilot',
      'state-speed-stats', 'btn-reinject', 'btn-check-update', 'btn-apply-update',
      'update-info', 'msg', 'sp-status', 'sp-body', 'sp-refresh', 'sp-range-seg'
    ]) {
      ids.set(id, makeEl('div'));
    }

    const spBody = ids.get('sp-body');
    const doc = {
      body: makeEl('body'),
      createElement: makeEl,
      getElementById: id => ids.get(id) || null,
      addEventListener() {}
    };
    const sandbox = {
      document: doc,
      URLSearchParams,
      navigator: {},
      fetch: (url, init) => fetch(new URL(url, close.origin).toString(), init),
      setTimeout(fn, ms) {
        const id = setTimeout(fn, ms);
        timeouts.add(id);
        return id;
      },
      clearTimeout(id) {
        timeouts.delete(id);
        clearTimeout(id);
      },
      setInterval(fn, ms) {
        const id = setInterval(fn, ms);
        intervals.add(id);
        return id;
      },
      clearInterval(id) {
        intervals.delete(id);
        clearInterval(id);
      },
      location: { search: '' },
      console
    };
    sandbox.window = sandbox;

    vm.runInNewContext(scriptMatch[1], sandbox);

    for (let i = 0; i < 40; i += 1) {
      if (spBody.querySelector('.sp-details')) break;
      await new Promise(r => setTimeout(r, 15));
    }

    assert.ok(spBody.querySelector('.sp-kpi'));
    assert.ok(spBody.querySelector('.sp-details'));
    assert.ok(spBody.querySelector('.sp-detail-item'));
    assert.equal(spBody.querySelector('.ctx-details'), null);
    assert.equal(spBody.querySelector('.ctx-detail-item'), null);
    const detailNames = spBody.querySelectorAll('.sp-detail-name').map(n => n.textContent);
    assert.ok(detailNames.includes('[链路断连] Test Chat: API error: EOF'));
    assert.ok(detailNames.includes('[异常] Fallback Chat: unexpected error'));
  } finally {
    for (const id of intervals) clearInterval(id);
    for (const id of timeouts) clearTimeout(id);
    if (close) await close();
  }
});

test('client-runtime skips redundant sync on idle routeTimer ticks when conversation route is unchanged', () => {
  const doc = createMinimalFakeDom();
  const { source } = buildInjectedSource({
    version: '0.1.0',
    settingsObj: { enabled: true, sidebarHoverRail: true, keepEmptyWorkspaces: true, topBarUnifiedTabs: true, browserToolbar: true, skillCopilot: true, speedStats: true }
  });
  let queryCalls = 0;
  const origQuerySelector = doc.querySelector;
  doc.querySelector = (...args) => {
    queryCalls += 1;
    return origQuerySelector.apply(doc, args);
  };

  let routeTick = null;
  const intervals = new Set();
  const sandbox = {
    document: doc,
    location: { protocol: 'https:', hostname: '127.0.0.1', pathname: '/c/conv-same' },
    console,
    AbortController,
    setTimeout,
    clearTimeout,
    setInterval(fn, ms) {
      if (ms === 1000) routeTick = fn;
      const id = setInterval(fn, ms);
      intervals.add(id);
      return id;
    },
    clearInterval(id) {
      intervals.delete(id);
      clearInterval(id);
    },
    addEventListener() {},
    removeEventListener() {},
    __agyKitBridge() {}
  };
  sandbox.window = sandbox;
  sandbox.top = sandbox;
  doc.defaultView = sandbox;

  vm.runInNewContext(source, sandbox);
  try {
    assert.equal(typeof routeTick, 'function');
    const callsAfterBoot = queryCalls;
    routeTick();
    routeTick();
    assert.equal(queryCalls, callsAfterBoot);

    sandbox.location.pathname = '/c/conv-next';
    routeTick();
    assert.ok(queryCalls > callsAfterBoot);
  } finally {
    sandbox.__agyKit?.dispose?.();
    for (const id of intervals) clearInterval(id);
  }
});
