import { createHash, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_SETTINGS } from './settings.mjs';

const DEFAULT_LIB_DIR = dirname(fileURLToPath(import.meta.url));
const HUB_TITLE_RE = /(?:(?:^| - |\(\d+\) )Antigravity(?:\s*(?:\([^)]+\)|\[[^\]]+\]))?|(?:\s|^)(?:\((?:SSH|WSL):\s*[^)]+\)|\[(?:SSH|WSL):\s*[^\]]+\]))$/;
const HUB_PATH_RE = /^\/(?:c\/[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}|customizations|automations|plugins|settings)(?:\/|$)/;
const LOOPBACK_HTTPS_ORIGIN_RE = /^https:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i;
const BRIDGE_BINDING_NAME = '__agyKitBridge';
const OPTION_KEYS = Object.keys(DEFAULT_SETTINGS);

/**
 * Resolve the Antigravity DevToolsActivePort path across macOS, Windows, and Linux.
 */
export function devToolsPortFile({
  portFile,
  platform = process.platform,
  env = process.env,
  home = homedir()
} = {}) {
  if (portFile) return portFile;
  if (env.ANTIGRAVITY_USER_DATA_DIR) {
    return join(env.ANTIGRAVITY_USER_DATA_DIR, 'DevToolsActivePort');
  }
  if (platform === 'win32') {
    return join(env.APPDATA || join(home, 'AppData', 'Roaming'), 'Antigravity', 'DevToolsActivePort');
  }
  if (platform === 'darwin') {
    return join(home, 'Library', 'Application Support', 'Antigravity', 'DevToolsActivePort');
  }
  return join(env.XDG_CONFIG_HOME || join(home, '.config'), 'Antigravity', 'DevToolsActivePort');
}

export function isLoopbackHttpsPage(target) {
  if (!target || target.type !== 'page' || !target.url) return false;
  return Boolean(normalizeLoopbackHttpsOrigin(target.url));
}

export function isHubTarget(target) {
  if (!isLoopbackHttpsPage(target)) return false;
  try {
    return HUB_TITLE_RE.test(target.title || '') || HUB_PATH_RE.test(new URL(target.url).pathname);
  } catch {
    return false;
  }
}

/**
 * Normalize a loopback HTTPS URL or origin string into its canonical origin, or '' if invalid.
 */
export function normalizeLoopbackHttpsOrigin(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return '';
  try {
    const url = new URL(raw.trim());
    if (url.protocol === 'https:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
      return url.origin;
    }
  } catch {}
  return '';
}

/**
 * Check whether raw is strictly a loopback HTTPS origin (scheme + host + optional valid port).
 */
export function isLoopbackHttpsOrigin(raw) {
  return (
    typeof raw === 'string' &&
    LOOPBACK_HTTPS_ORIGIN_RE.test(raw.trim()) &&
    Boolean(normalizeLoopbackHttpsOrigin(raw))
  );
}

/**
 * Enforce that a CDP bridge request originates from a verified Antigravity Hub main frame.
 */
export async function requireVerifiedHub(
  meta,
  {
    untrustedError = '仅允许在受信任的 Antigravity 主界面上下文中执行此操作',
    originError = '非本地回环来源（HTTPS）禁止执行此操作',
    unverifiedError = '未能验证 Antigravity Hub 身份'
  } = {}
) {
  if (!meta || meta.trustedHub !== true) {
    return { ok: false, error: untrustedError };
  }
  if (meta.clientOrigin && !isLoopbackHttpsOrigin(String(meta.clientOrigin))) {
    return { ok: false, error: originError };
  }
  if (typeof meta.verifyHub === 'function') {
    let verified = false;
    try {
      verified = Boolean(await meta.verifyHub());
    } catch {
      verified = false;
    }
    if (!verified) {
      return { ok: false, error: unverifiedError };
    }
    return { ok: true };
  }
  if (meta.verifiedHub !== true) {
    return { ok: false, error: unverifiedError };
  }
  return { ok: true };
}

/**
 * Read DevToolsActivePort and fetch the CDP `/json/list` target array.
 */
export async function fetchDevToolsTargets({
  portFile,
  exists = existsSync,
  readFile = readFileSync,
  fetchImpl = fetch,
  timeoutMs = 4000
} = {}) {
  if (!portFile || !exists(portFile)) {
    return {
      ok: false,
      state: 'port-missing',
      port: null,
      targets: [],
      error: '未找到 DevToolsActivePort（Antigravity 未开启 --remote-debugging-port）'
    };
  }
  let port = null;
  try {
    port = Number(readFile(portFile, 'utf8').split('\n')[0]?.trim());
  } catch (err) {
    return {
      ok: false,
      state: 'error',
      port: null,
      targets: [],
      error: err?.message || '读取 DevToolsActivePort 失败'
    };
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return {
      ok: false,
      state: 'error',
      port: null,
      targets: [],
      error: 'DevToolsActivePort 内容无效'
    };
  }
  let targets;
  try {
    const res = await fetchImpl(`http://127.0.0.1:${port}/json/list`, {
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (!res.ok) throw new Error(`CDP HTTP ${res.status}`);
    targets = await res.json();
  } catch (err) {
    return {
      ok: false,
      state: 'port-stale',
      port,
      targets: [],
      error: '调试端口不可达（可能为上次运行的残留端口，请以调试模式重启 Antigravity）',
      fetchError: err?.message || ''
    };
  }
  if (!Array.isArray(targets)) {
    return {
      ok: false,
      state: 'error',
      port,
      targets: [],
      error: 'Invalid CDP target list'
    };
  }
  return { ok: true, state: 'ready', port, targets, error: '' };
}

function safeEqualToken(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

const INJECTED_MODULE_FILES = [
  'ui-tokens.mjs',
  'native-sidebar-rail.mjs',
  'native-empty-workspaces.mjs',
  'native-draft-overview.mjs',
  'native-topbar-tabs.mjs',
  'native-browser-toolbar.mjs',
  'native-composer-widget.mjs',
  'native-terminal-page-styles.mjs',
  'native-terminal-page-sidebar.mjs',
  'native-terminal-page.mjs',
  'native-control-page-styles.mjs',
  'native-control-page-sections.mjs',
  'native-control-page.mjs'
];

function stripEsmExports(src) {
  return src
    .replace(/^import\s+[\s\S]*?\s+from\s+['"]\.\/(?:ui-tokens|native-[a-z0-9-]+)\.mjs['"];?\r?\n?/gm, '')
    .replace(/^export\s+\{[\s\S]*?\}\s+from\s+['"]\.\/(?:ui-tokens|native-[a-z0-9-]+)\.mjs['"];?\r?\n?/gm, '')
    .replace(/^export (const|let|function|class) /gm, '$1 ');
}

/**
 * Build the self-contained browser script and compute a deterministic bundleHash.
 */
export function buildInjectedSource({
  version = '0.1.0',
  settingsObj = { ...DEFAULT_SETTINGS },
  libDir = DEFAULT_LIB_DIR
} = {}) {
  const moduleSources = INJECTED_MODULE_FILES.map(file =>
    stripEsmExports(readFileSync(join(libDir, file), 'utf8'))
  );
  const runtimeSrc = readFileSync(join(libDir, 'client-runtime.js'), 'utf8');
  const allParts = [...moduleSources, runtimeSrc];

  const bundleHash = createHash('sha256')
    .update([version, ...allParts].join('\n'))
    .digest('hex')
    .slice(0, 16);

  const bootPayload = JSON.stringify({
    version,
    bundleHash,
    settings: settingsObj
  });

  const source = `if (
  window === window.top &&
  /^https?:$/.test(location.protocol) &&
  ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname) &&
  globalThis.__agyKit?.bundleHash !== ${JSON.stringify(bundleHash)} &&
  !globalThis.__agyKitBootPending
) {
  globalThis.__agyKitBootPending = true;
  (function boot() {
    if (!document.head || !document.body) {
      setTimeout(boot, 100);
      return;
    }
    try {
      try { globalThis.__agyKit?.dispose?.(); } catch {}
      try { globalThis.__agyShell?.dispose?.(); } catch {}
      try { globalThis.__agySkillGuide?.dispose?.(); } catch {}
      globalThis.__agyKitBoot = ${bootPayload};
      (() => {
${allParts.join('\n')}
      })();
    } catch (error) {
      console.error('[agy-kit]', error);
    } finally {
      delete globalThis.__agyKitBootPending;
    }
  })();
}`;

  return { source, bundleHash };
}

/**
 * Minimal WebSocket CDP JSON-RPC client using Node's built-in WebSocket.
 */
export function connectCdp(url, { connectTimeoutMs = 4000 } = {}) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const pending = new Map();
    let seq = 0;
    const closeListeners = new Set();
    const eventListeners = new Set();

    const failPending = reason => {
      for (const entry of pending.values()) {
        clearTimeout(entry.timer);
        entry.reject(new Error(reason));
      }
      pending.clear();
    };

    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { socket.close(); } catch {}
      reject(new Error('CDP connection timeout'));
    }, connectTimeoutMs);

    socket.addEventListener('error', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error('CDP connection error'));
    });

    socket.addEventListener('close', () => {
      failPending('CDP socket closed');
      for (const fn of closeListeners) {
        try { fn(); } catch {}
      }
      eventListeners.clear();
    });

    socket.addEventListener('message', event => {
      let msg;
      try { msg = JSON.parse(event.data); } catch { return; }
      if (typeof msg.id === 'number') {
        const entry = pending.get(msg.id);
        if (!entry) return;
        clearTimeout(entry.timer);
        pending.delete(msg.id);
        if (msg.error) entry.reject(new Error(msg.error.message || 'CDP error'));
        else entry.resolve(msg.result);
      } else if (typeof msg.method === 'string') {
        for (const fn of eventListeners) {
          try { fn(msg); } catch {}
        }
      }
    });

    socket.addEventListener('open', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        socket,
        onClose(fn) {
          closeListeners.add(fn);
          return () => closeListeners.delete(fn);
        },
        onEvent(fn) {
          eventListeners.add(fn);
          return () => eventListeners.delete(fn);
        },
        send(method, params = {}, timeoutMs = 5000) {
          if (socket.readyState !== WebSocket.OPEN) {
            return Promise.reject(new Error('CDP socket not open'));
          }
          return new Promise((res, rej) => {
            const id = ++seq;
            const callTimer = setTimeout(() => {
              pending.delete(id);
              rej(new Error(`${method} timeout`));
            }, timeoutMs);
            pending.set(id, { resolve: res, reject: rej, timer: callTimer });
            socket.send(JSON.stringify({ id, method, params }));
          });
        },
        close() {
          try { socket.close(); } catch {}
        }
      });
    });
  });
}

/**
 * Start the background CDP host that keeps Antigravity hub pages enhanced.
 */
export function startCdpHost({
  version = '0.1.0',
  settingsStore,
  libDir = DEFAULT_LIB_DIR,
  portFile,
  pollIntervalMs = 5000,
  env = process.env,
  trustedHubOrigin = '',
  onBridgeRequest = null,
  onClientDisconnect = null
} = {}) {
  const activePortFile = devToolsPortFile({ portFile });
  const configuredHubOrigin = normalizeLoopbackHttpsOrigin(trustedHubOrigin || env?.ANTIGRAVITY_HUB_ORIGIN || '');
  const sidecarUiToken = typeof env?.ANTIGRAVITY_SIDECAR_UI_TOKEN === 'string'
    ? env.ANTIGRAVITY_SIDECAR_UI_TOKEN.trim()
    : '';
  const clients = new Map();
  const verifiedParentTargetIds = new Set();
  let discoveredHubOrigin = '';
  let stopped = false;
  let pollPromise = null;
  let currentDebugPort = null;
  let connectionState = 'port-missing';
  let lastError = '';
  let lastDomChecks = null;
  let lastFeatureStates = null;

  let cachedBundle = buildInjectedSource({
    version,
    settingsObj: settingsStore?.get?.(),
    libDir
  });
  let bundleHash = cachedBundle.bundleHash;

  const clearAllClients = () => {
    for (const [id, client] of clients.entries()) {
      client.cdp.close();
      try { onClientDisconnect?.(id); } catch {}
    }
    clients.clear();
    verifiedParentTargetIds.clear();
    discoveredHubOrigin = '';
  };

  const currentSource = () => {
    try {
      const built = buildInjectedSource({
        version,
        settingsObj: settingsStore?.get?.(),
        libDir
      });
      new Function(built.source);
      cachedBundle = built;
      bundleHash = built.bundleHash;
      return built.source;
    } catch (err) {
      lastError = err?.message || String(err);
      return cachedBundle.source;
    }
  };

  const injectClient = async (client, { force = false } = {}) => {
    const source = currentSource();
    if (client.scriptId) {
      await client.cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: client.scriptId }).catch(() => {});
      client.scriptId = '';
    }
    try {
      const added = await client.cdp.send('Page.addScriptToEvaluateOnNewDocument', { source });
      client.scriptId = added?.identifier || '';
    } catch {}
    if (force) {
      await client.cdp.send('Runtime.evaluate', {
        expression: 'try { globalThis.__agyKit?.dispose?.(); } catch {}'
      }).catch(() => {});
    }
    const evalRes = await client.cdp.send('Runtime.evaluate', {
      expression: source
    }, 10000);
    if (evalRes?.exceptionDetails) {
      throw new Error(evalRes.exceptionDetails.text || 'Injected runtime exception');
    }
    const statusRes = await client.cdp.send('Runtime.evaluate', {
      expression: 'globalThis.__agyKit?.status?.() || null',
      returnByValue: true
    }).catch(() => null);
    if (statusRes?.result?.value) {
      if (statusRes.result.value.domChecks) {
        lastDomChecks = statusRes.result.value.domChecks;
      }
      if (statusRes.result.value.featureStates) {
        lastFeatureStates = statusRes.result.value.featureStates;
      }
    }
  };

  const verifyClientHub = async (client, execId) => {
    if (!client || execId === undefined || execId === null) return false;
    if (client.mainExecutionContextId !== execId) return false;
    const pinned = configuredHubOrigin || discoveredHubOrigin;
    const hasTrustedHostIdentity = Boolean(
      (pinned && client.origin === pinned) ||
      verifiedParentTargetIds.has(client.id)
    );
    if (!hasTrustedHostIdentity) {
      client.verifiedHubContextId = null;
      return false;
    }
    if (client.verifiedHubContextId === execId) return true;
    const verifyExpr = `(() => {
      try {
        if (location.protocol !== 'https:') return false;
        if (!['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)) return false;
        return Boolean(
          document.querySelector('[data-testid="sidebar-split"]') &&
          document.querySelector('.agy-sheet') &&
          document.querySelector('[data-testid="conversation-list-sidebar"], [data-testid="sidebar-navigation-items"]')
        );
      } catch {
        return false;
      }
    })()`;
    try {
      const res = await client.cdp.send('Runtime.evaluate', {
        contextId: execId,
        expression: verifyExpr,
        returnByValue: true
      }, 4000);
      if (res?.result?.value === true && client.mainExecutionContextId === execId) {
        client.verifiedHubContextId = execId;
        return true;
      }
    } catch {}
    return false;
  };

  const attachTarget = async target => {
    const cdp = await connectCdp(target.webSocketDebuggerUrl);
    const client = {
      id: target.id,
      endpoint: target.webSocketDebuggerUrl,
      origin: new URL(target.url).origin,
      title: target.title || '',
      scriptId: '',
      mainExecutionContextId: null,
      verifiedHubContextId: null,
      cdp
    };
    cdp.onClose(() => {
      if (clients.get(target.id) === client) {
        clients.delete(target.id);
        try { onClientDisconnect?.(target.id); } catch {}
      }
    });
    clients.set(target.id, client);
    await cdp.send('Page.enable').catch(() => {});
    const frameTree = await cdp.send('Page.getFrameTree').catch(() => null);
    const mainFrameId = String(frameTree?.frameTree?.frame?.id || '');
    const executionContexts = new Map();
    let sawExecutionContext = false;
    cdp.onEvent(msg => {
      if (msg.method === 'Runtime.executionContextCreated') {
        const ctx = msg.params?.context;
        if (ctx && ctx.id !== undefined) {
          sawExecutionContext = true;
          let normalizedOrigin = '';
          try { normalizedOrigin = new URL(String(ctx.origin || '')).origin; } catch {}
          const ctxInfo = {
            id: ctx.id,
            origin: normalizedOrigin,
            isDefault: ctx.auxData?.isDefault !== false,
            frameId: String(ctx.auxData?.frameId || ''),
            type: String(ctx.auxData?.type || '')
          };
          executionContexts.set(ctx.id, ctxInfo);
          if (ctxInfo.isDefault && ctxInfo.origin === client.origin && (!mainFrameId || ctxInfo.frameId === mainFrameId)) {
            client.mainExecutionContextId = ctxInfo.id;
            client.verifiedHubContextId = null;
          }
        }
      } else if (msg.method === 'Runtime.executionContextDestroyed') {
        const destroyedId = msg.params?.executionContextId;
        if (destroyedId !== undefined) {
          executionContexts.delete(destroyedId);
          if (client.mainExecutionContextId === destroyedId) {
            client.mainExecutionContextId = null;
            client.verifiedHubContextId = null;
            try { onClientDisconnect?.(client.id); } catch {}
          }
        }
      } else if (msg.method === 'Runtime.executionContextsCleared') {
        executionContexts.clear();
        client.mainExecutionContextId = null;
        client.verifiedHubContextId = null;
        try { onClientDisconnect?.(client.id); } catch {}
      } else if (msg.method === 'Page.frameNavigated') {
        const frame = msg.params?.frame;
        if (frame && (!mainFrameId || frame.id === mainFrameId)) {
          let nextOrigin = '';
          try { nextOrigin = new URL(String(frame.url || '')).origin; } catch {}
          if (nextOrigin && nextOrigin !== client.origin) {
            client.origin = nextOrigin;
            client.mainExecutionContextId = null;
            client.verifiedHubContextId = null;
            try { onClientDisconnect?.(client.id); } catch {}
          }
        }
      }
    });
    await cdp.send('Runtime.enable').catch(() => {});
    await cdp.send('Runtime.addBinding', { name: BRIDGE_BINDING_NAME }).catch(() => {});
    cdp.onEvent(msg => {
      if (msg.method !== 'Runtime.bindingCalled' || msg.params?.name !== BRIDGE_BINDING_NAME) return;
      const execId = msg.params?.executionContextId;
      const ctx = execId !== undefined ? executionContexts.get(execId) : null;
      if (sawExecutionContext || execId !== undefined) {
        if (!ctx || ctx.origin !== client.origin || !ctx.isDefault) return;
        if (mainFrameId && ctx.frameId && ctx.frameId !== mainFrameId) return;
      }
      const trustedHub = Boolean(
        mainFrameId &&
        ctx &&
        ctx.origin === client.origin &&
        ctx.isDefault &&
        ctx.frameId === mainFrameId
      );
      let payload;
      try { payload = JSON.parse(msg.params.payload); } catch { return; }
      const id = payload?.id;
      const action = String(payload?.action || '');
      const params = payload?.params && typeof payload.params === 'object' ? payload.params : {};
      Promise.resolve()
        .then(() => (
          typeof onBridgeRequest === 'function'
            ? onBridgeRequest(action, params, {
                clientId: client.id,
                clientOrigin: client.origin,
                trustedHub,
                executionContextId: execId,
                verifiedHub: Boolean(trustedHub && execId !== undefined && client.verifiedHubContextId === execId),
                verifyHub: () => (trustedHub ? verifyClientHub(client, execId) : Promise.resolve(false))
              })
            : { ok: false, error: 'Bridge unavailable' }
        ))
        .catch(err => ({ ok: false, error: err?.message || String(err) }))
        .then(result => {
          if (stopped) return;
          const evalParams = {
            expression: `globalThis.__agyKit?.resolveBridge?.(${JSON.stringify(id)}, ${JSON.stringify(result)});`
          };
          if (execId !== undefined) evalParams.contextId = execId;
          return client.cdp.send('Runtime.evaluate', evalParams).catch(() => {});
        });
    });
    await injectClient(client, { force: true });
  };

  const poll = () => {
    if (stopped) return Promise.resolve();
    if (pollPromise) return pollPromise;
    pollPromise = (async () => {
      try {
        const discovery = await fetchDevToolsTargets({ portFile: activePortFile });
        if (!discovery.ok) {
          clearAllClients();
          currentDebugPort = discovery.port;
          connectionState = discovery.state;
          lastError = discovery.error;
          return;
        }
        currentDebugPort = discovery.port;
        const targets = discovery.targets;

        const targetsById = new Map(targets.filter(t => t?.id).map(t => [t.id, t]));
        verifiedParentTargetIds.clear();
        for (const t of targets) {
          if (t?.type !== 'iframe' || typeof t?.url !== 'string' || !/^plugin:\/\//i.test(t.url) || !t.parentId) {
            continue;
          }
          const parent = targetsById.get(t.parentId);
          if (!isLoopbackHttpsPage(parent)) continue;
          const parentOrigin = normalizeLoopbackHttpsOrigin(parent.url);
          if (!parentOrigin) continue;
          let tokenParam = '';
          try {
            tokenParam = new URL(t.url).searchParams.get('token') || '';
          } catch {}
          if (sidecarUiToken && tokenParam && safeEqualToken(tokenParam, sidecarUiToken)) {
            verifiedParentTargetIds.add(parent.id);
            discoveredHubOrigin = parentOrigin;
          } else if (isHubTarget(parent)) {
            verifiedParentTargetIds.add(parent.id);
            if (!discoveredHubOrigin) discoveredHubOrigin = parentOrigin;
          }
        }

        const pinnedHubOrigin = configuredHubOrigin || discoveredHubOrigin;
        const hubs = targets.filter(t => {
          if (!isLoopbackHttpsPage(t)) return false;
          const origin = normalizeLoopbackHttpsOrigin(t.url);
          if (!origin) return false;
          if (pinnedHubOrigin) {
            if (origin !== pinnedHubOrigin) return false;
            return isHubTarget(t) || clients.get(t.id)?.origin === origin || verifiedParentTargetIds.has(t.id);
          }
          return isHubTarget(t) || clients.get(t.id)?.origin === origin;
        });
        const hubIds = new Set(hubs.map(t => t.id));
        for (const [id, client] of clients.entries()) {
          if (!hubIds.has(id)) {
            client.cdp.close();
            clients.delete(id);
            try { onClientDisconnect?.(id); } catch {}
          }
        }

        let pollError = '';
        for (const target of hubs) {
          const existing = clients.get(target.id);
          try {
            if (existing && (existing.endpoint !== target.webSocketDebuggerUrl || existing.origin !== new URL(target.url).origin)) {
              existing.cdp.close();
              clients.delete(target.id);
            }
            if (!clients.has(target.id)) {
              await attachTarget(target);
            } else {
              const client = clients.get(target.id);
              client.title = target.title || client.title;
              const check = await client.cdp.send('Runtime.evaluate', {
                expression: `location.origin === ${JSON.stringify(client.origin)} ? (globalThis.__agyKit?.status?.() || { healthy: false }) : null`,
                returnByValue: true
              });
              const status = check?.result?.value;
              if (status && (!status.healthy || status.bundleHash !== bundleHash)) {
                await injectClient(client, { force: true });
              } else if (status) {
                if (status.domChecks) lastDomChecks = status.domChecks;
                if (status.featureStates) lastFeatureStates = status.featureStates;
                const desired = settingsStore?.get?.();
                if (desired && status.options) {
                  const drifted = OPTION_KEYS.some(
                    k => status.options[k] !== desired[k]
                  );
                  if (drifted) {
                    await client.cdp.send('Runtime.evaluate', {
                      expression: `if (globalThis.__agyKit?.setOptions) globalThis.__agyKit.setOptions(${JSON.stringify(desired)});`
                    }).catch(() => {});
                  }
                }
              }
            }
          } catch (err) {
            pollError = err?.message || String(err);
            const stale = clients.get(target.id);
            if (stale) {
              stale.cdp.close();
              clients.delete(target.id);
            }
          }
        }
        lastError = pollError;
        connectionState = clients.size > 0 ? 'connected' : (pollError ? 'error' : 'waiting-window');
      } catch (err) {
        connectionState = 'error';
        lastError = err?.message || String(err);
      } finally {
        pollPromise = null;
      }
    })();
    return pollPromise;
  };

  const pushSettings = async nextSettings => {
    const serialized = JSON.stringify(nextSettings);
    const expr = [
      `if (globalThis.__agyKit?.setOptions) {`,
      `  globalThis.__agyKit.setOptions(${serialized});`,
      `} else if (globalThis.__agyKitBoot && typeof globalThis.__agyKitBoot === 'object') {`,
      `  globalThis.__agyKitBoot.settings = ${serialized};`,
      `}`
    ].join('\n');
    const source = currentSource();
    await Promise.allSettled([...clients.values()].map(async client => {
      await client.cdp.send('Runtime.evaluate', { expression: expr }).catch(() => {});
      if (client.scriptId) {
        await client.cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: client.scriptId }).catch(() => {});
      }
      const added = await client.cdp.send('Page.addScriptToEvaluateOnNewDocument', { source }).catch(() => null);
      if (added?.identifier) client.scriptId = added.identifier;
    }));
  };

  const reinjectAll = async () => {
    await poll();
    await Promise.allSettled([...clients.values()].map(client => injectClient(client, { force: true })));
    return getHealth();
  };

  const getHealth = () => ({
    connected: clients.size > 0,
    connectionState,
    windowCount: clients.size,
    debugPort: currentDebugPort,
    lastError,
    bundleHash,
    domChecks: lastDomChecks,
    featureStates: lastFeatureStates,
    windows: [...clients.values()].map(c => ({ id: c.id, title: c.title, origin: c.origin }))
  });

  const pollTimer = setInterval(() => { void poll(); }, pollIntervalMs);
  pollTimer.unref?.();
  void poll();

  const stop = async ({ keepInjected = false } = {}) => {
    if (stopped) return;
    stopped = true;
    clearInterval(pollTimer);
    await Promise.allSettled([...clients.values()].map(async client => {
      const cleanup = (async () => {
        if (client.scriptId) {
          await client.cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: client.scriptId }, 1000).catch(() => {});
        }
        if (!keepInjected) {
          await client.cdp.send('Runtime.evaluate', {
            expression: 'try { globalThis.__agyKit?.dispose?.(); } catch {}'
          }, 1000).catch(() => {});
        }
      })();
      let timeoutId;
      await Promise.race([
        cleanup,
        new Promise(res => {
          timeoutId = setTimeout(res, 1500);
          timeoutId.unref?.();
        })
      ]).finally(() => clearTimeout(timeoutId));
      client.cdp.close();
    }));
    clients.clear();
  };

  const evaluateOnClient = async (clientId, expression, { contextId = null, returnByValue = false, timeoutMs = 10000 } = {}) => {
    const client = clients.get(clientId);
    if (!client) throw new Error(`CDP client not connected: ${clientId}`);
    if (contextId !== null && contextId !== undefined && client.mainExecutionContextId !== contextId) {
      throw new Error('CDP execution context invalidated');
    }
    const evalParams = {
      expression,
      returnByValue
    };
    if (contextId !== null && contextId !== undefined) {
      evalParams.contextId = contextId;
    } else if (client.mainExecutionContextId !== null && client.mainExecutionContextId !== undefined) {
      evalParams.contextId = client.mainExecutionContextId;
    }
    const res = await client.cdp.send('Runtime.evaluate', evalParams, timeoutMs);
    if (res?.exceptionDetails) {
      throw new Error(res.exceptionDetails.text || 'Runtime.evaluate exception');
    }
    return returnByValue ? res?.result?.value : res?.result;
  };

  const broadcastExpression = async (expression, { targets = null, clientIds = null, requireVerifiedHub = false } = {}) => {
    if (stopped || !expression) return;
    const deliveries = [];
    if (Array.isArray(targets)) {
      for (const t of targets) {
        if (!t || !t.clientId) continue;
        const client = clients.get(t.clientId);
        if (!client) continue;
        const ctxId = t.executionContextId;
        if (ctxId === null || ctxId === undefined || client.mainExecutionContextId !== ctxId) continue;
        if (requireVerifiedHub && client.verifiedHubContextId !== ctxId) continue;
        deliveries.push({ client, contextId: ctxId });
      }
    } else if (Array.isArray(clientIds) && clientIds.length > 0) {
      for (const id of clientIds) {
        const client = clients.get(id);
        if (!client || client.mainExecutionContextId === null || client.mainExecutionContextId === undefined) continue;
        if (requireVerifiedHub && client.verifiedHubContextId !== client.mainExecutionContextId) continue;
        deliveries.push({ client, contextId: client.mainExecutionContextId });
      }
    } else {
      for (const client of clients.values()) {
        if (client.mainExecutionContextId === null || client.mainExecutionContextId === undefined) continue;
        if (requireVerifiedHub && client.verifiedHubContextId !== client.mainExecutionContextId) continue;
        deliveries.push({ client, contextId: client.mainExecutionContextId });
      }
    }
    if (deliveries.length === 0) return;
    await Promise.allSettled(deliveries.map(({ client, contextId }) =>
      client.cdp.send('Runtime.evaluate', { expression, contextId }).catch(() => {})
    ));
  };

  return {
    poll,
    pushSettings,
    reinjectAll,
    evaluateOnClient,
    broadcastExpression,
    getHealth,
    stop
  };
}
