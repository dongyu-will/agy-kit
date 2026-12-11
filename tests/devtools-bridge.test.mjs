import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  classifyTarget,
  computeAgyViewportFitScale,
  createDevToolsBridge,
  DEVICE_PRESETS,
  normalizeUrlKey,
  resolveBrowserTarget
} from '../lib/devtools-bridge.mjs';

function createMockCdpClient() {
  const closeListeners = new Set();
  const eventListeners = new Set();
  const sent = [];
  let closed = false;

  const handlers = new Map();

  return {
    sent,
    get closed() { return closed; },
    onCommand(method, fn) { handlers.set(method, fn); },
    emitEvent(method, params) {
      for (const fn of eventListeners) fn({ method, params });
    },
    onClose(fn) {
      closeListeners.add(fn);
      return () => closeListeners.delete(fn);
    },
    onEvent(fn) {
      eventListeners.add(fn);
      return () => eventListeners.delete(fn);
    },
    async send(method, params = {}) {
      sent.push({ method, params });
      if (handlers.has(method)) {
        return handlers.get(method)(params);
      }
      return {};
    },
    close() {
      if (closed) return;
      closed = true;
      for (const fn of closeListeners) fn();
    }
  };
}

test('classifyTarget, normalizeUrlKey, and resolveBrowserTarget', () => {
  assert.equal(classifyTarget(null), 'skip');
  assert.equal(classifyTarget({ id: '1', type: 'page', url: 'devtools://devtools/bundled/inspector.html' }), 'skip');
  assert.equal(classifyTarget({ id: '2', type: 'page', title: 'My Chat - Antigravity', url: 'https://127.0.0.1:55300/c/abc' }), 'hub');
  assert.equal(classifyTarget({ id: '3', type: 'page', title: 'Example Domain', url: 'https://example.com/' }), 'browser');
  assert.equal(classifyTarget({ id: '4', type: 'webview', title: 'Webview', url: 'http://localhost:3000/' }), 'browser');
  assert.equal(classifyTarget({ id: '5', type: 'iframe', url: 'https://example.com/' }), 'other');

  assert.deepEqual(normalizeUrlKey('example.com/app?x=1'), {
    exact: 'https://example.com/app?x=1',
    pathKey: 'https://example.com/app',
    origin: 'https://example.com'
  });

  const targetList = [
    { id: 'hub-1', category: 'hub', url: 'https://127.0.0.1:55300/c/conv1' },
    { id: 'web-a', category: 'browser', url: 'http://localhost:3000/home' },
    { id: 'web-b', category: 'browser', url: 'http://localhost:5173/dashboard?tab=1' }
  ];
  assert.equal(resolveBrowserTarget(targetList, 'http://localhost:5173/dashboard?tab=1')?.id, 'web-b');
  assert.equal(resolveBrowserTarget(targetList, 'http://localhost:5173/dashboard?tab=2')?.id, 'web-b');
  assert.equal(resolveBrowserTarget(targetList, 'http://localhost:5173/other')?.id, 'web-b');
  assert.equal(resolveBrowserTarget(targetList, '', 'web-b')?.id, 'web-b');
});

test('computeAgyViewportFitScale fits both width and height, handles narrow panes, and avoids float drift', () => {
  assert.equal(computeAgyViewportFitScale(1440, 900, { width: 720, height: 800 }), 0.5);
  assert.equal(computeAgyViewportFitScale(393, 852, { width: 720, height: 800 }), 0.93);
  assert.equal(computeAgyViewportFitScale(393, 852, { width: 1120, height: 900 }), 1);
  assert.equal(computeAgyViewportFitScale(1920, 1080, { width: 420, height: 700 }), 0.21);
  assert.equal(computeAgyViewportFitScale(3840, 2160, { width: 200, height: 200 }), 0.1);
  assert.equal(computeAgyViewportFitScale(1000, 1000, { width: 570, height: 900 }), 0.57);
  assert.equal(computeAgyViewportFitScale(393, 852, null), 1);
});

test('createDevToolsBridge handles target discovery, device emulation, and cleanup', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-shell-dt-'));
  const portFile = join(dir, 'DevToolsActivePort');
  writeFileSync(portFile, '55294\n/devtools/browser/abc\n', 'utf8');

  const targetsPayload = [
    {
      id: 'hub-1',
      type: 'page',
      title: 'Chat - Antigravity',
      url: 'https://127.0.0.1:55300/c/conv1',
      webSocketDebuggerUrl: 'ws://127.0.0.1:55294/devtools/page/hub-1'
    },
    {
      id: 'dt-skip',
      type: 'page',
      title: 'DevTools',
      url: 'devtools://devtools/bundled/inspector.html'
    },
    {
      id: 'web-1',
      type: 'page',
      title: 'My App',
      url: 'http://localhost:5173/dashboard',
      webSocketDebuggerUrl: 'ws://127.0.0.1:55294/devtools/page/web-1',
      devtoolsFrontendUrl: '/devtools/inspector.html?ws=127.0.0.1:55294/devtools/page/web-1'
    }
  ];

  const mockCdp = createMockCdpClient();
  mockCdp.onCommand('Runtime.evaluate', ({ expression }) => {
    if (expression.includes('innerWidth')) {
      return { result: { value: { width: 720, height: 800 } } };
    }
    return { result: { type: 'undefined' } };
  });

  const bridge = createDevToolsBridge({
    portFile,
    platform: 'darwin',
    env: {},
    exists: p => p === portFile,
    fetchImpl: async url => {
      if (url.endsWith('/json/list')) {
        return { ok: true, async json() { return targetsPayload; } };
      }
      return { ok: false, status: 404 };
    },
    connectCdpImpl: async () => mockCdp
  });

  try {
    const initialStatus = await bridge.handleBridgeAction('emulation.status', {
      url: 'http://localhost:5173/dashboard'
    });
    assert.equal(initialStatus.ok, true);
    assert.equal(initialStatus.attached, false);
    assert.equal(initialStatus.target.id, 'web-1');

    // Device / Resolution Emulation
    const presets = DEVICE_PRESETS;
    assert.ok(presets.some(p => p.group === 'mobile'));
    assert.ok(presets.some(p => p.group === 'tablet'));
    assert.ok(presets.some(p => p.group === 'desktop'));

    const emMobile = await bridge.handleBridgeAction('emulation.apply', {
      url: 'http://localhost:5173/dashboard',
      presetId: 'iphone-15-pro',
      colorScheme: 'dark'
    });
    assert.equal(emMobile.ok, true);
    assert.equal(emMobile.emulation.width, 393);
    assert.equal(emMobile.emulation.height, 852);
    assert.equal(emMobile.emulation.deviceScaleFactor, 3);
    assert.equal(emMobile.emulation.appliedScale, 0.93);
    assert.equal(emMobile.emulation.mobile, true);
    assert.equal(emMobile.emulation.touch, false);

    assert.ok(mockCdp.sent.some(c => c.method === 'Page.enable'));
    assert.equal(mockCdp.sent.some(c => c.method === 'Network.enable'), false);
    assert.equal(mockCdp.sent.some(c => c.method === 'DOM.enable'), false);
    assert.equal(mockCdp.sent.some(c => c.method === 'Overlay.enable'), false);

    mockCdp.emitEvent('Page.frameNavigated', {
      frame: { url: 'http://localhost:5173/settings', name: 'Settings' }
    });
    const navStatus = await bridge.handleBridgeAction('emulation.status');
    assert.equal(navStatus.target.url, 'http://localhost:5173/settings');
    assert.equal(navStatus.target.title, 'Settings');
    assert.equal(navStatus.emulation?.presetId, 'iphone-15-pro');
    assert.deepEqual(navStatus.nativeViewport, { width: 720, height: 800 });

    const metricsCalls = mockCdp.sent.filter(c => c.method === 'Emulation.setDeviceMetricsOverride');
    assert.equal(metricsCalls.length, 1);
    assert.equal(metricsCalls[0].params.dontSetVisibleSize, true);
    assert.equal(metricsCalls[0].params.positionX, 0);
    assert.equal(metricsCalls[0].params.positionY, 0);
    assert.equal(metricsCalls[0].params.scale, 0.93);
    assert.equal(metricsCalls[0].params.screenOrientation.type, 'portraitPrimary');
    assert.equal(metricsCalls[0].params.screenOrientation.angle, 0);
    assert.ok(mockCdp.sent.some(c => c.method === 'Emulation.resetPageScaleFactor'));
    assert.ok(mockCdp.sent.some(c => c.method === 'Emulation.setTouchEmulationEnabled' && c.params.enabled === false));
    assert.ok(mockCdp.sent.some(c => c.method === 'Emulation.setEmitTouchEventsForMouse' && c.params.enabled === false));
    assert.ok(mockCdp.sent.some(c => c.method === 'Emulation.setUserAgentOverride' && c.params.userAgent.includes('iPhone')));
    assert.ok(mockCdp.sent.some(c => c.method === 'Emulation.setEmulatedMedia' && c.params.features?.[0]?.value === 'dark'));

    // Explicit touch: true enables touch emulation, and subsequent default apply disables it
    const emTouch = await bridge.handleBridgeAction('emulation.apply', {
      url: 'http://localhost:5173/dashboard',
      presetId: 'iphone-15-pro',
      touch: true
    });
    assert.equal(emTouch.emulation.touch, true);
    assert.equal(mockCdp.sent.filter(c => c.method === 'Emulation.setTouchEmulationEnabled').at(-1).params.enabled, true);
    assert.equal(mockCdp.sent.filter(c => c.method === 'Emulation.setEmitTouchEventsForMouse').at(-1).params.enabled, true);

    // Live containerWidth/containerHeight overrides stale nativeViewport and fits height/narrow widths
    const emTablet = await bridge.handleBridgeAction('emulation.apply', {
      url: 'http://localhost:5173/dashboard',
      presetId: 'ipad-pro',
      containerWidth: 1120,
      containerHeight: 740
    });
    assert.equal(emTablet.emulation.appliedScale, 0.54);
    assert.equal(emTablet.emulation.touch, false);
    assert.equal(mockCdp.sent.filter(c => c.method === 'Emulation.setTouchEmulationEnabled').at(-1).params.enabled, false);
    assert.equal(mockCdp.sent.filter(c => c.method === 'Emulation.setEmitTouchEventsForMouse').at(-1).params.enabled, false);

    const emNarrowDesktop = await bridge.handleBridgeAction('emulation.apply', {
      url: 'http://localhost:5173/dashboard',
      presetId: 'desktop-1920',
      containerWidth: 420,
      containerHeight: 700
    });
    assert.equal(emNarrowDesktop.emulation.appliedScale, 0.21);

    // Auto-scale down for 1440px wide desktop inside 720px native viewport -> 0.5
    const emDesktop = await bridge.handleBridgeAction('emulation.apply', {
      url: 'http://localhost:5173/dashboard',
      presetId: 'desktop-1440',
      containerWidth: 720,
      containerHeight: 800
    });
    assert.equal(emDesktop.emulation.appliedScale, 0.5);
    const desktopMetrics = mockCdp.sent.filter(c => c.method === 'Emulation.setDeviceMetricsOverride').at(-1);
    assert.equal(desktopMetrics.params.screenOrientation.type, 'landscapePrimary');
    assert.equal(desktopMetrics.params.screenOrientation.angle, 90);

    const clearedEm = await bridge.handleBridgeAction('emulation.clear', {
      url: 'http://localhost:5173/dashboard'
    });
    assert.equal(clearedEm.ok, true);
    assert.equal((await bridge.handleBridgeAction('emulation.status')).emulation, null);
    assert.ok(mockCdp.sent.some(c => c.method === 'Emulation.clearDeviceMetricsOverride'));

    // handleBridgeAction URL-based routing for built-in browser toolbar
    const bridgeApply = await bridge.handleBridgeAction('emulation.apply', {
      url: 'http://localhost:5173/dashboard',
      presetId: 'pixel-8',
      orientation: 'landscape'
    });
    assert.equal(bridgeApply.ok, true);
    assert.equal(bridgeApply.targetId, 'web-1');
    assert.equal(bridgeApply.emulation.width, 915);
    assert.equal(bridgeApply.emulation.height, 412);
    assert.equal(bridgeApply.emulation.orientation, 'landscape');
    assert.equal(bridgeApply.emulation.presetId, 'pixel-8');
    const landMetric = mockCdp.sent.filter(c => c.method === 'Emulation.setDeviceMetricsOverride').at(-1);
    assert.equal(landMetric.params.screenOrientation.angle, 90);

    // strictTarget skips gracefully if targetId is missing instead of mutating another tab
    const strictMissing = await bridge.handleBridgeAction('emulation.apply', {
      url: 'http://localhost:5173/dashboard',
      targetId: 'tab-closed',
      strictTarget: true,
      presetId: 'pixel-8'
    });
    assert.equal(strictMissing.ok, false);
    assert.equal(strictMissing.skipped, true);

    const bridgeRotate = await bridge.handleBridgeAction('emulation.apply', {
      url: 'http://localhost:5173/dashboard',
      presetId: 'pixel-8',
      orientation: 'portrait'
    });
    assert.equal(bridgeRotate.ok, true);
    assert.equal(bridgeRotate.emulation.width, 412);
    assert.equal(bridgeRotate.emulation.height, 915);
    assert.equal(bridgeRotate.emulation.orientation, 'portrait');
    assert.equal(bridgeRotate.emulation.presetId, 'pixel-8');
    assert.ok(mockCdp.sent.some(c => c.method === 'Runtime.evaluate' && c.params.expression?.includes('orientationchange')));

    const bridgeStatus = await bridge.handleBridgeAction('emulation.status', {
      url: 'http://localhost:5173/dashboard'
    });
    assert.equal(bridgeStatus.ok, true);
    assert.equal(bridgeStatus.attached, true);
    assert.equal(bridgeStatus.emulation.presetId, 'pixel-8');
    assert.equal(bridgeStatus.emulation.orientation, 'portrait');

    const unknownRes = await bridge.handleBridgeAction('unknown.action');
    assert.equal(unknownRes.ok, false);
    assert.match(unknownRes.error, /Unknown bridge action/);

    // Keep emulation active before dispose to verify dispose clears emulation and closes CDP cleanly
    await bridge.dispose();
    assert.equal(mockCdp.closed, true);
    assert.equal((await bridge.handleBridgeAction('emulation.status')).attached, false);
    assert.equal(mockCdp.sent.filter(c => c.method === 'Emulation.clearDeviceMetricsOverride').length >= 2, true);
  } finally {
    await bridge.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('handleBridgeAction reconnects and retries once when CDP socket closes mid-command', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-shell-dt-retry-'));
  const portFile = join(dir, 'DevToolsActivePort');
  writeFileSync(portFile, '55294\n/devtools/browser/abc\n', 'utf8');

  let connectCount = 0;
  const staleCdp = createMockCdpClient();
  staleCdp.onCommand('Emulation.setDeviceMetricsOverride', () => {
    throw new Error('CDP socket closed');
  });

  const freshCdp = createMockCdpClient();
  freshCdp.onCommand('Runtime.evaluate', ({ expression }) => {
    if (expression.includes('innerWidth')) {
      return { result: { value: { width: 800, height: 600 } } };
    }
    return { result: { type: 'undefined' } };
  });

  const bridge = createDevToolsBridge({
    portFile,
    fetchImpl: async () => ({
      ok: true,
      async json() {
        return [{
          id: 'web-1',
          type: 'page',
          title: 'App',
          url: 'http://localhost:3001/',
          webSocketDebuggerUrl: 'ws://127.0.0.1:55294/devtools/page/web-1'
        }];
      }
    }),
    connectCdpImpl: async () => {
      connectCount += 1;
      return connectCount === 1 ? staleCdp : freshCdp;
    }
  });

  try {
    const res = await bridge.handleBridgeAction('emulation.apply', {
      url: 'http://localhost:3001/',
      presetId: 'iphone-15-pro'
    });
    assert.equal(res.ok, true);
    assert.equal(connectCount, 2);
    assert.equal(staleCdp.closed, true);
    assert.equal(res.emulation.width, 393);
  } finally {
    await bridge.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
});
