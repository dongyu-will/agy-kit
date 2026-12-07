import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { connectCdp, devToolsPortFile, isHubTarget } from './cdp-host.mjs';

const CATEGORY_ORDER = Object.freeze({
  browser: 0,
  hub: 1,
  other: 2
});

const USER_AGENTS = Object.freeze({
  default: '',
  ios: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
  ipad: 'Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
  android: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
  desktop: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
});

export const DEVICE_PRESETS = Object.freeze([
  Object.freeze({ id: 'iphone-se', group: 'mobile', label: 'iPhone SE', width: 375, height: 667, deviceScaleFactor: 2, mobile: true, touch: true, uaMode: 'ios' }),
  Object.freeze({ id: 'iphone-15-pro', group: 'mobile', label: 'iPhone 15 Pro', width: 393, height: 852, deviceScaleFactor: 3, mobile: true, touch: true, uaMode: 'ios' }),
  Object.freeze({ id: 'iphone-15-pro-max', group: 'mobile', label: 'iPhone 15 Pro Max', width: 430, height: 932, deviceScaleFactor: 3, mobile: true, touch: true, uaMode: 'ios' }),
  Object.freeze({ id: 'pixel-8', group: 'mobile', label: 'Pixel 8', width: 412, height: 915, deviceScaleFactor: 3, mobile: true, touch: true, uaMode: 'android' }),
  Object.freeze({ id: 'galaxy-s24', group: 'mobile', label: 'Galaxy S24', width: 360, height: 780, deviceScaleFactor: 3, mobile: true, touch: true, uaMode: 'android' }),
  Object.freeze({ id: 'ipad-mini', group: 'tablet', label: 'iPad Mini', width: 768, height: 1024, deviceScaleFactor: 2, mobile: true, touch: true, uaMode: 'ipad' }),
  Object.freeze({ id: 'ipad-air', group: 'tablet', label: 'iPad Air', width: 820, height: 1180, deviceScaleFactor: 2, mobile: true, touch: true, uaMode: 'ipad' }),
  Object.freeze({ id: 'ipad-pro', group: 'tablet', label: 'iPad Pro', width: 1024, height: 1366, deviceScaleFactor: 2, mobile: true, touch: true, uaMode: 'ipad' }),
  Object.freeze({ id: 'laptop-1280', group: 'desktop', label: 'Laptop 1280', width: 1280, height: 800, deviceScaleFactor: 2, mobile: false, touch: false, uaMode: 'desktop' }),
  Object.freeze({ id: 'desktop-1440', group: 'desktop', label: 'Desktop 1440', width: 1440, height: 900, deviceScaleFactor: 2, mobile: false, touch: false, uaMode: 'desktop' }),
  Object.freeze({ id: 'desktop-1920', group: 'desktop', label: 'Full HD 1920', width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false, touch: false, uaMode: 'desktop' })
]);

export function normalizeUrlKey(rawUrl) {
  const str = String(rawUrl || '').trim();
  if (!str) return { exact: '', pathKey: '', origin: '' };
  const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(str) ? str : `https://${str}`;
  try {
    const u = new URL(withScheme);
    return {
      exact: u.href,
      pathKey: `${u.origin}${u.pathname}`,
      origin: u.origin
    };
  } catch {
    return { exact: '', pathKey: '', origin: '' };
  }
}

export function resolveBrowserTarget(targets, preferredUrl, attachedTargetId = '') {
  const browserTargets = Array.isArray(targets)
    ? targets.filter(t => t && t.category === 'browser')
    : [];
  if (!browserTargets.length) return null;

  const key = normalizeUrlKey(preferredUrl);
  if (key.exact) {
    const exactMatch = browserTargets.find(t => normalizeUrlKey(t.url).exact === key.exact);
    if (exactMatch) return exactMatch;
    const pathMatch = browserTargets.find(t => normalizeUrlKey(t.url).pathKey === key.pathKey);
    if (pathMatch) return pathMatch;
    const originMatch = browserTargets.find(t => normalizeUrlKey(t.url).origin === key.origin);
    if (originMatch) return originMatch;
  }

  if (attachedTargetId) {
    const attached = browserTargets.find(t => t.id === attachedTargetId);
    if (attached) return attached;
  }
  return browserTargets[0];
}

/**
 * Classify a CDP target into 'browser', 'hub', 'other', or 'skip'.
 */
export function classifyTarget(target) {
  if (!target || !target.id) return 'skip';
  const url = String(target.url || '');
  if (url.startsWith('devtools://')) return 'skip';
  if (isHubTarget(target)) return 'hub';
  if ((target.type === 'page' || target.type === 'webview') && url && url !== 'about:blank') {
    return 'browser';
  }
  return 'other';
}

/**
 * Create a lightweight CDP bridge for device viewport emulation on Antigravity's built-in browser pages.
 */
export function createDevToolsBridge({
  portFile,
  platform = process.platform,
  env = process.env,
  home = homedir(),
  exists = existsSync,
  fetchImpl = fetch,
  connectCdpImpl = connectCdp
} = {}) {
  const activePortFile = devToolsPortFile({ portFile, platform, env, home });
  let session = null;
  let emulation = null;
  let nativeViewport = null;

  const readDebugPort = () => {
    if (!exists(activePortFile)) {
      return { ok: false, port: null, error: '未找到 DevToolsActivePort（Antigravity 未开启 --remote-debugging-port）' };
    }
    try {
      const port = Number(readFileSync(activePortFile, 'utf8').split('\n')[0]?.trim());
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        return { ok: false, port: null, error: 'DevToolsActivePort 内容无效' };
      }
      return { ok: true, port };
    } catch (err) {
      return { ok: false, port: null, error: err?.message || '读取 DevToolsActivePort 失败' };
    }
  };

  const listTargets = async () => {
    const portInfo = readDebugPort();
    if (!portInfo.ok) {
      return { ok: false, debugPort: null, targets: [], error: portInfo.error };
    }
    try {
      const res = await fetchImpl(`http://127.0.0.1:${portInfo.port}/json/list`, {
        signal: AbortSignal.timeout(4000)
      });
      if (!res.ok) throw new Error(`CDP HTTP ${res.status}`);
      const raw = await res.json();
      if (!Array.isArray(raw)) throw new Error('Invalid CDP target list');

      const targets = [];
      for (const t of raw) {
        const category = classifyTarget(t);
        if (category === 'skip') continue;
        targets.push({
          id: t.id,
          type: String(t.type || 'page'),
          title: String(t.title || t.url || t.id),
          url: String(t.url || ''),
          category,
          webSocketDebuggerUrl: String(t.webSocketDebuggerUrl || ''),
          attached: Boolean(session && session.targetId === t.id)
        });
      }
      targets.sort((a, b) => (CATEGORY_ORDER[a.category] ?? 9) - (CATEGORY_ORDER[b.category] ?? 9));
      return { ok: true, debugPort: portInfo.port, targets };
    } catch (err) {
      return {
        ok: false,
        debugPort: portInfo.port,
        targets: [],
        error: err?.message || '无法连接 Antigravity 调试端口'
      };
    }
  };

  const requireSession = () => {
    if (!session?.cdp) {
      throw new Error('未连接到任何浏览器目标，请先选择一个网页并连接');
    }
    return session;
  };

  const getStatus = () => ({
    attached: Boolean(session),
    target: session?.target || null,
    emulation,
    nativeViewport
  });

  const clearEmulationCommands = async cdp => {
    await Promise.all([
      cdp.send('Emulation.clearDeviceMetricsOverride', {}, 800).catch(() => {}),
      cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false }, 800).catch(() => {}),
      cdp.send('Emulation.setEmitTouchEventsForMouse', { enabled: false }, 800).catch(() => {}),
      cdp.send('Emulation.setUserAgentOverride', { userAgent: '' }, 800).catch(() => {}),
      cdp.send('Emulation.setEmulatedMedia', { features: [] }, 800).catch(() => {})
    ]);
  };

  const detach = async () => {
    const cur = session;
    const wasEmulating = Boolean(emulation);
    session = null;
    emulation = null;
    nativeViewport = null;
    if (!cur) {
      return { ok: true };
    }
    try {
      if (wasEmulating) {
        await clearEmulationCommands(cur.cdp);
      }
    } catch {}
    try { cur.unsubEvent?.(); } catch {}
    try { cur.unsubClose?.(); } catch {}
    try { cur.cdp.close(); } catch {}
    return { ok: true };
  };

  const attach = async targetId => {
    const list = await listTargets();
    if (!list.ok) {
      return { ok: false, error: list.error || '无法列出调试目标' };
    }
    let target = null;
    if (targetId) {
      target = list.targets.find(t => t.id === targetId) || null;
    } else {
      target = list.targets.find(t => t.category === 'browser') || list.targets[0] || null;
    }
    if (!target) {
      return { ok: false, error: '未找到可调试的网页目标' };
    }
    if (!target.webSocketDebuggerUrl) {
      return { ok: false, error: '目标缺少 webSocketDebuggerUrl，无法附加调试' };
    }
    if (session && session.targetId === target.id) {
      return { ok: true, target: session.target, status: getStatus() };
    }

    await detach();
    emulation = null;
    nativeViewport = null;

    const cdp = await connectCdpImpl(target.webSocketDebuggerUrl);
    const activeTarget = { ...target, attached: true };
    const nextSession = {
      targetId: target.id,
      target: activeTarget,
      cdp,
      unsubClose: null,
      unsubEvent: null
    };

    nextSession.unsubClose = cdp.onClose(() => {
      if (session === nextSession) {
        session = null;
      }
    });

    nextSession.unsubEvent = cdp.onEvent(msg => {
      if (session !== nextSession) return;
      const { method, params = {} } = msg;
      if (method === 'Page.frameNavigated') {
        if (!params.frame?.parentId && params.frame?.url) {
          nextSession.target.url = String(params.frame.url);
          if (params.frame.name) nextSession.target.title = String(params.frame.name);
        }
      }
    });

    session = nextSession;
    await cdp.send('Page.enable').catch(() => {});
    const vpRes = await cdp.send('Runtime.evaluate', {
      expression: '({ width: window.innerWidth || 0, height: window.innerHeight || 0 })',
      returnByValue: true
    }).catch(() => null);
    if (vpRes?.result?.value && Number(vpRes.result.value.width) > 0) {
      nativeViewport = {
        width: Number(vpRes.result.value.width),
        height: Number(vpRes.result.value.height) || 0
      };
    }
    return { ok: true, target: nextSession.target, status: getStatus() };
  };

  const applyEmulation = async (opts = {}) => {
    const active = requireSession();
    const preset = opts?.presetId ? DEVICE_PRESETS.find(p => p.id === opts.presetId) : null;
    const rawW = Number(opts?.width ?? preset?.width ?? 393);
    const rawH = Number(opts?.height ?? preset?.height ?? 852);
    let width = Math.max(200, Math.min(3840, Math.round(Number.isFinite(rawW) ? rawW : 393)));
    let height = Math.max(200, Math.min(2160, Math.round(Number.isFinite(rawH) ? rawH : 852)));
    if (opts?.orientation === 'landscape' && width < height) {
      [width, height] = [height, width];
    } else if (opts?.orientation === 'portrait' && width > height) {
      [width, height] = [height, width];
    }
    width = Math.max(200, Math.min(3840, width));
    height = Math.max(200, Math.min(2160, height));
    const orientation = width > height ? 'landscape' : 'portrait';
    const prevOrientation = emulation?.orientation || '';

    const rawDpr = Number(opts?.deviceScaleFactor ?? preset?.deviceScaleFactor ?? 2);
    const deviceScaleFactor = Math.max(0.5, Math.min(4, Number.isFinite(rawDpr) ? rawDpr : 2));
    const mobile = typeof opts?.mobile === 'boolean'
      ? opts.mobile
      : (preset ? preset.mobile : Math.min(width, height) <= 1024);
    const touch = typeof opts?.touch === 'boolean'
      ? opts.touch
      : (preset ? preset.touch : mobile);
    const uaMode = ['default', 'ios', 'ipad', 'android', 'desktop'].includes(opts?.uaMode)
      ? opts.uaMode
      : (preset?.uaMode || 'default');
    const colorScheme = ['auto', 'light', 'dark'].includes(opts?.colorScheme)
      ? opts.colorScheme
      : 'auto';

    let scaleMode = 'auto';
    if (opts?.scale !== undefined && opts?.scale !== 'auto' && opts?.scale !== 0 && opts?.scale !== '') {
      const parsedScale = Number(opts.scale);
      if (Number.isFinite(parsedScale) && parsedScale > 0) {
        scaleMode = Math.max(0.25, Math.min(2, parsedScale));
      }
    }

    const appliedScale = scaleMode === 'auto'
      ? (nativeViewport?.width > 0
          ? Math.max(0.25, Math.min(1, Math.floor((nativeViewport.width / width) * 100) / 100))
          : 1)
      : scaleMode;

    await active.cdp.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor,
      mobile,
      screenWidth: width,
      screenHeight: height,
      scale: appliedScale,
      screenOrientation: orientation === 'landscape'
        ? { type: 'landscapePrimary', angle: 90 }
        : { type: 'portraitPrimary', angle: 0 }
    });
    await active.cdp.send('Emulation.setTouchEmulationEnabled', {
      enabled: touch,
      maxTouchPoints: touch ? 5 : 0
    }).catch(() => {});
    await active.cdp.send('Emulation.setEmitTouchEventsForMouse', {
      enabled: touch,
      configuration: mobile ? 'mobile' : 'desktop'
    }).catch(() => {});
    await active.cdp.send('Emulation.setUserAgentOverride', {
      userAgent: USER_AGENTS[uaMode] ?? ''
    }).catch(() => {});
    await active.cdp.send('Emulation.setEmulatedMedia', {
      features: colorScheme === 'light' || colorScheme === 'dark'
        ? [{ name: 'prefers-color-scheme', value: colorScheme }]
        : []
    }).catch(() => {});

    if (prevOrientation && prevOrientation !== orientation) {
      await active.cdp.send('Runtime.evaluate', {
        expression: 'try { window.dispatchEvent(new Event("orientationchange")); window.dispatchEvent(new Event("resize")); } catch {}'
      }).catch(() => {});
    }

    emulation = {
      presetId: preset?.id || '',
      label: preset?.label || `${width}×${height}`,
      width,
      height,
      orientation,
      deviceScaleFactor,
      scale: scaleMode,
      appliedScale,
      mobile,
      touch,
      uaMode,
      colorScheme
    };
    return { ok: true, emulation };
  };

  const clearEmulation = async () => {
    const active = requireSession();
    await clearEmulationCommands(active.cdp);
    emulation = null;
    return { ok: true, emulation: null };
  };

  const isSessionOpen = s => Boolean(s?.cdp && (!s.cdp.socket || s.cdp.socket.readyState === 1));

  const ensureAttachedForUrl = async preferredUrl => {
    const list = await listTargets();
    if (!list.ok) {
      throw new Error(list.error || '未找到活动调试端口');
    }
    const target = resolveBrowserTarget(list.targets, preferredUrl, session?.targetId);
    if (!target) {
      throw new Error('未找到当前内置浏览器网页目标');
    }
    if (!isSessionOpen(session) || session.targetId !== target.id) {
      const attached = await attach(target.id);
      if (!attached.ok) {
        throw new Error(attached.error || '无法连接内置浏览器页面');
      }
    }
    return session;
  };

  const withTargetRetry = async (preferredUrl, fn) => {
    await ensureAttachedForUrl(preferredUrl);
    try {
      return await fn();
    } catch (err) {
      const msg = String(err?.message || '');
      if (!/socket|timeout|closed|not open/i.test(msg)) {
        throw err;
      }
      await detach();
      await ensureAttachedForUrl(preferredUrl);
      return await fn();
    }
  };

  const handleBridgeAction = async (action, params = {}) => {
    try {
      if (action === 'emulation.status') {
        const list = await listTargets();
        const target = list.ok ? resolveBrowserTarget(list.targets, params?.url, session?.targetId) : null;
        if (isSessionOpen(session) && target && session.targetId === target.id) {
          return { ok: true, attached: true, target: session.target, emulation, nativeViewport: nativeViewport || null };
        }
        if (isSessionOpen(session) && !params?.url) {
          return { ok: true, attached: true, target: session.target, emulation, nativeViewport: nativeViewport || null };
        }
        return { ok: true, attached: false, target, emulation: null, nativeViewport: null };
      }
      if (action === 'emulation.apply') {
        return await withTargetRetry(params?.url, () => applyEmulation(params));
      }
      if (action === 'emulation.clear') {
        if (!isSessionOpen(session) && !params?.url) {
          return { ok: true, emulation: null };
        }
        return await withTargetRetry(params?.url, () => clearEmulation());
      }
      return { ok: false, error: `Unknown bridge action: ${action}` };
    } catch (err) {
      return { ok: false, error: err?.message || String(err) };
    }
  };

  return {
    listTargets,
    attach,
    detach,
    getStatus,
    applyEmulation,
    clearEmulation,
    handleBridgeAction,
    dispose: detach
  };
}
