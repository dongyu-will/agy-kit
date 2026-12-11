import { requireVerifiedHub } from './cdp-host.mjs';

export const PRIVILEGED_KIT_ACTIONS = new Set([
  'kit.settings.set',
  'kit.reinject',
  'kit.relaunch',
  'kit.update.check',
  'kit.update.apply'
]);

/**
 * Determine whether a sidecar-level bridge action mutates state, controls processes, or drives CDP.
 */
export function isPrivilegedKitAction(action) {
  if (typeof action !== 'string') return false;
  return PRIVILEGED_KIT_ACTIONS.has(action) || action.startsWith('emulation.');
}

/**
 * Create the central CDP bridge request handler used by the sidecar entrypoint.
 */
export function createKitBridgeHandler({
  getState,
  settingsStore,
  getCdpHost,
  debugLauncher,
  updater,
  speedStatsBridge,
  skillCopilotBridge,
  terminalBridge,
  devtoolsBridge
} = {}) {
  return async (action, params = {}, meta = {}) => {
    if (action === 'kit.state') {
      return { ok: true, ...getState() };
    }

    if (isPrivilegedKitAction(action)) {
      const auth = await requireVerifiedHub(meta);
      if (!auth.ok) return auth;
    }

    if (action === 'kit.settings.set') {
      const next = settingsStore.set(params);
      await getCdpHost()?.pushSettings?.(next);
      return { ok: true, ...getState() };
    }
    if (action === 'kit.reinject') {
      await getCdpHost()?.reinjectAll?.();
      return { ok: true, ...getState() };
    }
    if (action === 'kit.relaunch') {
      const result = await debugLauncher.relaunchWithDebugPort();
      return { ok: Boolean(result?.ok), result, ...getState() };
    }
    if (action === 'kit.update.check') {
      const update = await updater.check();
      return { ok: true, ...getState(), update };
    }
    if (action === 'kit.update.apply') {
      const update = await updater.apply();
      return { ok: Boolean(update?.ok !== false), ...getState(), update };
    }
    if (speedStatsBridge?.handlesAction?.(action)) {
      return speedStatsBridge.handleBridgeAction(action, params);
    }
    if (skillCopilotBridge?.handlesAction?.(action)) {
      return skillCopilotBridge.handleBridgeAction(action, params, meta);
    }
    if (terminalBridge?.handlesAction?.(action)) {
      return terminalBridge.handleBridgeAction(action, params, meta);
    }
    if (typeof action === 'string' && action.startsWith('emulation.')) {
      return devtoolsBridge.handleBridgeAction(action, params);
    }
    return { ok: false, error: `Unknown action: ${action}` };
  };
}
