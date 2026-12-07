import { readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSettingsStore } from '../../lib/settings.mjs';
import { startCdpHost } from '../../lib/cdp-host.mjs';
import { createContextMeterBridge } from '../../lib/context-meter-bridge.mjs';
import { createDebugLauncher } from '../../lib/debug-launcher.mjs';
import { createDevToolsBridge } from '../../lib/devtools-bridge.mjs';
import { createHotReloader, validateBackendEntry } from '../../lib/hot-reload.mjs';
import { createSkillCopilotBridge } from '../../lib/skill-copilot-bridge.mjs';
import { createUpdater } from '../../lib/updater.mjs';
import { startSidecarWebUi } from '../../lib/web-ui.mjs';

const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
const version = pkg.version || '0.1.0';

const settingsStore = createSettingsStore();
const debugLauncher = createDebugLauncher();
const devtoolsBridge = createDevToolsBridge();
const skillCopilotBridge = createSkillCopilotBridge();
const contextMeterBridge = createContextMeterBridge();
const updater = createUpdater();

const handleBridgeRequest = async (action, params = {}) => {
  if (contextMeterBridge.handlesAction(action)) {
    return contextMeterBridge.handleBridgeAction(action, params);
  }
  if (skillCopilotBridge.handlesAction(action)) {
    return skillCopilotBridge.handleBridgeAction(action, params);
  }
  if (typeof action === 'string' && action.startsWith('emulation.')) {
    return devtoolsBridge.handleBridgeAction(action, params);
  }
  return { ok: false, error: `Unknown action: ${action}` };
};

const cdpHost = startCdpHost({
  version,
  settingsStore,
  onBridgeRequest: handleBridgeRequest
});

const getState = () => ({
  settings: settingsStore.get(),
  health: cdpHost.getHealth(),
  launch: debugLauncher.getLaunchInfo(),
  update: updater.getStatus()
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
  onContextInspect: ({ conversationId, workspaceUris, force }) =>
    contextMeterBridge.inspectContext({
      conversationId,
      workspaceUris,
      force,
      fallbackLatest: true
    }),
  onUpdateCheck: () => updater.check(),
  onUpdateApply: () => updater.apply()
}).catch(err => {
  console.error('[agy-kit] failed to start web UI:', err);
  return async () => {};
});

let hotReloader = null;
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

if (process.env.AGY_KIT_HOT_RELOAD === '1') {
  const entryFile = fileURLToPath(import.meta.url);
  const sidecarDir = dirname(entryFile);
  const libDir = fileURLToPath(new URL('../../lib', import.meta.url));
  hotReloader = createHotReloader({
    libDir,
    sidecarDir,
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
