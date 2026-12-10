import { readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSettingsStore } from '../../lib/settings.mjs';
import { startCdpHost } from '../../lib/cdp-host.mjs';
import { createDebugLauncher } from '../../lib/debug-launcher.mjs';
import { createDevToolsBridge } from '../../lib/devtools-bridge.mjs';
import { createHotReloader, isHotReloadEnabled, validateBackendEntry } from '../../lib/hot-reload.mjs';
import { createSkillCopilotBridge } from '../../lib/skill-copilot-bridge.mjs';
import { createSpeedStatsBridge } from '../../lib/speed-stats-bridge.mjs';
import { createTerminalBridge } from '../../lib/terminal-bridge.mjs';
import { createTerminalManager } from '../../lib/terminal-manager.mjs';
import { createUpdater } from '../../lib/updater.mjs';
import { startSidecarWebUi } from '../../lib/web-ui.mjs';

const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
const version = pkg.version || '0.1.0';

const settingsStore = createSettingsStore();
const debugLauncher = createDebugLauncher();
const devtoolsBridge = createDevToolsBridge();
const speedStatsBridge = createSpeedStatsBridge();
const skillCopilotBridge = createSkillCopilotBridge({
  speedStatsStore: speedStatsBridge.speedStatsStore
});
const updater = createUpdater();
let cdpHost = null;
let hotReloader = null;
const terminalManager = createTerminalManager({
  preloadShellEnv: true,
  onEvent: (evt, targets) => {
    void cdpHost?.broadcastExpression?.(
      `globalThis.__agyKit?.onTerminalEvent?.(${JSON.stringify(evt)});`,
      { targets, requireVerifiedHub: true }
    );
  },
  onRunningCountChange: count => {
    if (count === 0) {
      hotReloader?.flushDeferredBackend?.();
    }
  }
});
const terminalBridge = createTerminalBridge({
  terminalManager,
  evaluateOnClient: (clientId, expression, opts) => cdpHost.evaluateOnClient(clientId, expression, opts)
});

const handleBridgeRequest = async (action, params = {}, meta = {}) => {
  if (action === 'kit.state') {
    return { ok: true, ...getState() };
  }
  if (action === 'kit.settings.set') {
    const next = settingsStore.set(params);
    await cdpHost.pushSettings(next);
    return { ok: true, ...getState() };
  }
  if (action === 'kit.reinject') {
    await cdpHost.reinjectAll();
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
  if (speedStatsBridge.handlesAction(action)) {
    return speedStatsBridge.handleBridgeAction(action, params);
  }
  if (skillCopilotBridge.handlesAction(action)) {
    return skillCopilotBridge.handleBridgeAction(action, params, meta);
  }
  if (terminalBridge.handlesAction(action)) {
    return terminalBridge.handleBridgeAction(action, params, meta);
  }
  if (typeof action === 'string' && action.startsWith('emulation.')) {
    return devtoolsBridge.handleBridgeAction(action, params);
  }
  return { ok: false, error: `Unknown action: ${action}` };
};

cdpHost = startCdpHost({
  version,
  settingsStore,
  onBridgeRequest: handleBridgeRequest,
  onClientDisconnect: clientId => terminalManager.detachClient(clientId)
});

const getState = () => ({
  settings: settingsStore.get(),
  health: cdpHost.getHealth(),
  launch: debugLauncher.getLaunchInfo(),
  update: updater.getStatus(),
  pendingBackendReload: Boolean(hotReloader?.hasPendingBackendReload?.())
});

const closeWebUi = await startSidecarWebUi({
  version,
  getState,
  onSettingsChange: async patch => {
    const next = settingsStore.set(patch);
    await cdpHost.pushSettings(next);
    return {
      settings: next,
      health: cdpHost.getHealth(),
      launch: debugLauncher.getLaunchInfo(),
      update: updater.getStatus()
    };
  },
  onReinject: async () => {
    await cdpHost.reinjectAll();
  },
  onRelaunch: async () => debugLauncher.relaunchWithDebugPort(),
  onSpeedStats: params =>
    speedStatsBridge.getStats({
      ...params,
      fallbackLatest: true
    }),
  onUpdateCheck: () => updater.check(),
  onUpdateApply: () => updater.apply()
}).catch(err => {
  console.error('[agy-kit] failed to start web UI:', err);
  return async () => {};
});

let shuttingDown = false;
async function shutdown(exitCode = 0, { keepInjected = false } = {}) {
  if (shuttingDown) return;
  shuttingDown = true;
  hotReloader?.close?.();
  let shutdownTimer = null;
  await Promise.race([
    Promise.allSettled([
      cdpHost.stop({ keepInjected }),
      devtoolsBridge.dispose(),
      terminalManager.dispose(),
      closeWebUi()
    ]),
    new Promise(resolve => {
      shutdownTimer = setTimeout(resolve, 2500);
      shutdownTimer.unref?.();
    })
  ]);
  clearTimeout(shutdownTimer);
  process.exit(exitCode);
}

if (isHotReloadEnabled(process.env)) {
  const entryFile = fileURLToPath(import.meta.url);
  const sidecarDir = dirname(entryFile);
  const libDir = fileURLToPath(new URL('../../lib', import.meta.url));
  hotReloader = createHotReloader({
    libDir,
    sidecarDir,
    canReloadBackend: () => terminalManager.getRunningCount() === 0,
    onBackendDeferred: files => {
      console.log(
        `[agy-kit] deferring backend hot-reload (${files.join(', ')}) while ${terminalManager.getRunningCount()} terminal session(s) are running`
      );
    },
    onClientChange: async files => {
      console.log(`[agy-kit] hot-reloading client bundle: ${files.join(', ')}`);
      try {
        await cdpHost.reinjectAll();
      } catch (err) {
        console.error('[agy-kit] hot-reload client reinject failed:', err);
      }
    },
    onBackendChange: async files => {
      const check = validateBackendEntry(entryFile);
      if (!check.ok) {
        console.warn(`[agy-kit] skipping backend hot-reload (${files.join(', ')}): ${check.error}`);
        return;
      }
      console.log(`[agy-kit] backend changed, restarting sidecar: ${files.join(', ')}`);
      await shutdown(0, { keepInjected: true });
    },
    onError: err => {
      console.error('[agy-kit] hot-reload error:', err);
    }
  });
}

process.on('SIGTERM', () => { void shutdown(0, { keepInjected: false }); });
process.on('SIGINT', () => { void shutdown(0, { keepInjected: false }); });
process.on('uncaughtException', err => {
  console.error('[agy-kit] uncaughtException:', err);
});
process.on('unhandledRejection', err => {
  console.error('[agy-kit] unhandledRejection:', err);
});
