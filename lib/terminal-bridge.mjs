import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_VENDOR_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'vendor', 'xterm');

const LOOPBACK_HTTPS_ORIGIN_RE = /^https:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i;

/**
 * Create the CDP bridge handler for `terminal.*` actions and lazy xterm runtime injection.
 */
export function createTerminalBridge({
  terminalManager,
  evaluateOnClient = null,
  vendorDir = DEFAULT_VENDOR_DIR
} = {}) {
  let cachedVendor = null;

  const loadVendorAssets = () => {
    if (cachedVendor) return cachedVendor;
    const xtermJsPath = join(vendorDir, 'xterm.js');
    const fitJsPath = join(vendorDir, 'addon-fit.js');
    const xtermCssPath = join(vendorDir, 'xterm.css');
    if (!existsSync(xtermJsPath) || !existsSync(fitJsPath) || !existsSync(xtermCssPath)) {
      return null;
    }
    const xtermJs = readFileSync(xtermJsPath, 'utf8');
    const fitJs = readFileSync(fitJsPath, 'utf8');
    const xtermCss = readFileSync(xtermCssPath, 'utf8');
    const loaderExpr = [
      '(function(){',
      '  if (globalThis.Terminal && (globalThis.FitAddon?.FitAddon || globalThis.FitAddon)) return true;',
      '  var module = undefined, exports = undefined, define = undefined;',
      xtermJs,
      fitJs,
      '  return Boolean(globalThis.Terminal && (globalThis.FitAddon?.FitAddon || globalThis.FitAddon));',
      '}).call(globalThis);'
    ].join('\n');
    cachedVendor = {
      xtermJs,
      fitJs,
      xtermCss,
      loaderExpr
    };
    return cachedVendor;
  };

  const authorizeHub = async meta => {
    if (!meta || meta.trustedHub !== true) {
      return { ok: false, error: '仅允许在受信任的 Antigravity 主界面上下文中执行终端操作' };
    }
    if (meta.clientOrigin && !LOOPBACK_HTTPS_ORIGIN_RE.test(String(meta.clientOrigin))) {
      return { ok: false, error: '非本地回环 HTTPS 来源禁止访问终端' };
    }
    if (typeof meta.verifyHub === 'function') {
      let verified = false;
      try {
        verified = Boolean(await meta.verifyHub());
      } catch {
        verified = false;
      }
      if (!verified) {
        return { ok: false, error: '未能验证 Antigravity Hub 身份' };
      }
      return { ok: true };
    }
    if (meta.verifiedHub !== true) {
      return { ok: false, error: '未能验证 Antigravity Hub 身份' };
    }
    return { ok: true };
  };

  const handlesAction = action => typeof action === 'string' && action.startsWith('terminal.');

  const handleBridgeAction = async (action, params = {}, meta = {}) => {
    const auth = await authorizeHub(meta);
    if (!auth.ok) return auth;
    if (!terminalManager) {
      return { ok: false, error: 'Terminal manager unavailable' };
    }

    const clientId = typeof meta?.clientId === 'string' ? meta.clientId : null;
    const executionContextId = meta?.executionContextId ?? null;

    if (action === 'terminal.ensureRuntime') {
      terminalManager.warmShellEnv?.();
      const assets = loadVendorAssets();
      if (!assets) {
        return { ok: false, error: 'Missing vendored xterm assets' };
      }
      if (typeof evaluateOnClient === 'function' && clientId) {
        try {
          if (params?.expectMissing === true) {
            const loaded = await evaluateOnClient(clientId, assets.loaderExpr, {
              contextId: executionContextId,
              returnByValue: true,
              timeoutMs: 10000
            });
            if (!loaded) {
              return { ok: false, error: 'Failed to initialize xterm runtime in window' };
            }
          } else {
            const check = await evaluateOnClient(
              clientId,
              'Boolean(globalThis.Terminal && (globalThis.FitAddon?.FitAddon || globalThis.FitAddon))',
              { contextId: executionContextId, returnByValue: true, timeoutMs: 5000 }
            );
            if (!check) {
              const loaded = await evaluateOnClient(clientId, assets.loaderExpr, {
                contextId: executionContextId,
                returnByValue: true,
                timeoutMs: 10000
              });
              if (!loaded) {
                return { ok: false, error: 'Failed to initialize xterm runtime in window' };
              }
            }
          }
        } catch (err) {
          return { ok: false, error: err?.message || 'Failed to inject xterm runtime' };
        }
      }
      return { ok: true, css: assets.xtermCss };
    }

    if (action === 'terminal.list') {
      return terminalManager.list();
    }
    if (action === 'terminal.create') {
      return terminalManager.create({ ...params, clientId, executionContextId });
    }
    if (action === 'terminal.attach') {
      return terminalManager.attach({ ...params, clientId, executionContextId });
    }
    if (action === 'terminal.detach') {
      return terminalManager.detach({ ...params, clientId, executionContextId });
    }
    if (action === 'terminal.input') {
      return terminalManager.input(params);
    }
    if (action === 'terminal.resize') {
      return terminalManager.resize(params);
    }
    if (action === 'terminal.rename') {
      return terminalManager.rename(params);
    }
    if (action === 'terminal.restart') {
      return terminalManager.restart({ ...params, clientId, executionContextId });
    }
    if (action === 'terminal.close') {
      return terminalManager.close(params);
    }
    if (action === 'terminal.config.get') {
      return terminalManager.getConfig();
    }
    if (action === 'terminal.config.set') {
      return terminalManager.setConfig(params);
    }
    return { ok: false, error: `Unknown terminal action: ${action}` };
  };

  return {
    handlesAction,
    handleBridgeAction
  };
}
