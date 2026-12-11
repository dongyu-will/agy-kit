import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { connectCdp, devToolsPortFile, fetchDevToolsTargets, isHubTarget } from './cdp-host.mjs';
import { AGY_DEVICE_PRESETS, computeAgyViewportFitScale } from './ui-tokens.mjs';

const USER_AGENTS = Object.freeze({
  default: '',
  ios: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
  ipad: 'Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
  android: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
  desktop: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
});

export const DEVICE_PRESETS = AGY_DEVICE_PRESETS;
export { computeAgyViewportFitScale };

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
  let opQueue = Promise.resolve();

  const enqueueOp = fn => {
    const run = opQueue.then(fn, fn);
    opQueue = run.then(() => {}, () => {});
    return run;
  };

  const listTargets = async () => {
    const res = await fetchDevToolsTargets({
      portFile: activePortFile,
      exists,
      fetchImpl
    });
    if (!res.ok) {
      return {
        ok: false,
        debugPort: res.port,
        targets: [],
        error: res.fetchError || res.error
      };
    }

    const targets = [];
    for (const t of res.targets) {
      if (classifyTarget(t) !== 'browser') continue;
      targets.push({
        id: t.id,
        type: String(t.type || 'page'),
        title: String(t.title || t.url || t.id),
        url: String(t.url || ''),
        category: 'browser',
        webSocketDebuggerUrl: String(t.webSocketDebuggerUrl || ''),
        attached: Boolean(session && session.targetId === t.id)
      });
    }
    return { ok: true, debugPort: res.port, targets };
  };

  const requireSession = () => {
    if (!session?.cdp) {
      throw new Error('未连接到任何浏览器目标，请先选择一个网页并连接');
    }
    return session;
  };

  const clearEmulationCommands = async cdp => {
    await Promise.all([
      cdp.send('Emulation.clearDeviceMetricsOverride', {}, 800).catch(() => {}),
      cdp.send('Emulation.resetPageScaleFactor', {}, 800).catch(() => {}),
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
      return { ok: true, target: session.target };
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
    return { ok: true, target: nextSession.target };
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

    const cw = Number(opts?.containerWidth || 0);
    const ch = Number(opts?.containerHeight || 0);
    if (Number.isFinite(cw) && Number.isFinite(ch) && cw >= 100 && ch >= 100) {
      nativeViewport = { width: Math.floor(cw), height: Math.floor(ch) };
    }

    const rawDpr = Number(opts?.deviceScaleFactor ?? preset?.deviceScaleFactor ?? 2);
    const deviceScaleFactor = Math.max(0.5, Math.min(4, Number.isFinite(rawDpr) ? rawDpr : 2));
    const mobile = typeof opts?.mobile === 'boolean'
      ? opts.mobile
      : (preset ? preset.mobile : Math.min(width, height) <= 1024);
    const touch = opts?.touch === true;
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
        scaleMode = Math.max(0.1, Math.min(2, parsedScale));
      }
    }

    const appliedScale = scaleMode === 'auto'
      ? computeAgyViewportFitScale(width, height, nativeViewport)
      : scaleMode;

    await active.cdp.send('Emulation.resetPageScaleFactor', {}, 800).catch(() => {});
    await active.cdp.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor,
      mobile,
      screenWidth: width,
      screenHeight: height,
      positionX: 0,
      positionY: 0,
      scale: appliedScale,
      dontSetVisibleSize: true,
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
    return { ok: true, emulation, targetId: active.targetId };
  };

  const clearEmulation = async () => {
    const active = requireSession();
    await clearEmulationCommands(active.cdp);
    emulation = null;
    return { ok: true, emulation: null };
  };

  const isSessionOpen = s => Boolean(s?.cdp && (!s.cdp.socket || s.cdp.socket.readyState === 1));

  const ensureAttachedForUrl = async (preferredUrl, { targetId = '', strictTarget = false } = {}) => {
    const list = await listTargets();
    if (!list.ok) {
      throw new Error(list.error || '未找到活动调试端口');
    }
    let target = null;
    if (targetId) {
      target = list.targets.find(t => t.id === targetId) || null;
      if (!target && strictTarget) {
        const err = new Error('目标页面已关闭');
        err.targetGone = true;
        throw err;
      }
    }
    if (!target) {
      target = resolveBrowserTarget(list.targets, preferredUrl, session?.targetId);
    }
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

  const withTargetRetry = async (preferredUrl, fn, targetOpts = {}) => {
    await ensureAttachedForUrl(preferredUrl, targetOpts);
    try {
      return await fn();
    } catch (err) {
      if (err?.targetGone) throw err;
      const msg = String(err?.message || '');
      if (!/socket|timeout|closed|not open/i.test(msg)) {
        throw err;
      }
      await detach();
      await ensureAttachedForUrl(preferredUrl, targetOpts);
      return await fn();
    }
  };

  const handleBridgeAction = async (action, params = {}) => {
    try {
      if (action === 'emulation.status') {
        const list = await listTargets();
        const target = list.ok ? resolveBrowserTarget(list.targets, params?.url, session?.targetId) : null;
        if (isSessionOpen(session) && target && session.targetId === target.id) {
          return {
            ok: true,
            attached: true,
            targetId: session.targetId,
            target: session.target,
            emulation,
            nativeViewport: nativeViewport || null
          };
        }
        if (isSessionOpen(session) && !params?.url) {
          return {
            ok: true,
            attached: true,
            targetId: session.targetId,
            target: session.target,
            emulation,
            nativeViewport: nativeViewport || null
          };
        }
        return { ok: true, attached: false, targetId: '', target, emulation: null, nativeViewport: null };
      }
      if (action === 'emulation.apply') {
        return await enqueueOp(() =>
          withTargetRetry(
            params?.url,
            () => applyEmulation(params),
            {
              targetId: String(params?.targetId || ''),
              strictTarget: Boolean(params?.strictTarget)
            }
          )
        );
      }
      if (action === 'emulation.clear') {
        return await enqueueOp(async () => {
          if (!isSessionOpen(session) && !params?.url) {
            return { ok: true, emulation: null };
          }
          return await withTargetRetry(params?.url, () => clearEmulation());
        });
      }
      return { ok: false, error: `Unknown bridge action: ${action}` };
    } catch (err) {
      if (err?.targetGone) {
        return { ok: false, skipped: true, error: err.message };
      }
      return { ok: false, error: err?.message || String(err) };
    }
  };

  return {
    handleBridgeAction,
    dispose: detach
  };
}
