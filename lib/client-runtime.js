(function () {
  const boot = globalThis.__agyKitBoot || {};
  const version = typeof boot.version === 'string' ? boot.version : '0.1.0';
  const bundleHash = typeof boot.bundleHash === 'string' ? boot.bundleHash : '';
  const initial = boot.settings && typeof boot.settings === 'object' ? boot.settings : {};

  const options = {
    enabled: initial.enabled !== false,
    sidebarHoverRail: initial.sidebarHoverRail !== false,
    keepEmptyWorkspaces: initial.keepEmptyWorkspaces !== false,
    topBarUnifiedTabs: initial.topBarUnifiedTabs !== false,
    browserToolbar: initial.browserToolbar !== false,
    skillCopilot: initial.skillCopilot !== false,
    terminalConversations: initial.terminalConversations !== false
  };

  const controller = new AbortController();
  let disposed = false;
  let routeTimer = null;
  let syncRaf = null;
  let bridgeSeq = 0;
  const bridgePending = new Map();

  const resolveBridge = (id, payload) => {
    const entry = bridgePending.get(id);
    if (!entry) return;
    bridgePending.delete(id);
    clearTimeout(entry.timer);
    entry.resolve(payload);
  };

  const callBridge = (action, params = {}, timeoutMs = 10000) => {
    if (disposed) return Promise.resolve({ ok: false, error: 'Disposed' });
    const binding = globalThis.__agyKitBridge;
    if (typeof binding !== 'function') {
      return Promise.resolve({ ok: false, error: 'Bridge unavailable' });
    }
    const id = ++bridgeSeq;
    const ms = Number.isFinite(Number(timeoutMs)) && Number(timeoutMs) > 0 ? Number(timeoutMs) : 10000;
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        if (!bridgePending.has(id)) return;
        bridgePending.delete(id);
        resolve({ ok: false, error: 'Bridge timeout' });
      }, ms);
      bridgePending.set(id, { resolve, timer });
      try {
        binding(JSON.stringify({ id, action, params }));
      } catch (err) {
        bridgePending.delete(id);
        clearTimeout(timer);
        resolve({ ok: false, error: err?.message || String(err) });
      }
    });
  };

  const getConversationId = () => {
    const pathname = String(globalThis.location?.pathname || '');
    const match = pathname.match(/^\/c\/([^/?#]+)/);
    if (match) return match[1];
    if (pathname === '/') {
      const search = String(globalThis.location?.search || '');
      return search ? `new:${search}` : 'new';
    }
    return '';
  };

  let lastConvId = getConversationId();
  let lastPath = String(globalThis.location?.pathname || '');

  const applyOptionsPatch = patch => {
    if (!patch || typeof patch !== 'object') return;
    if (typeof patch.enabled === 'boolean') options.enabled = patch.enabled;
    if (typeof patch.sidebarHoverRail === 'boolean') options.sidebarHoverRail = patch.sidebarHoverRail;
    if (typeof patch.keepEmptyWorkspaces === 'boolean') options.keepEmptyWorkspaces = patch.keepEmptyWorkspaces;
    if (typeof patch.topBarUnifiedTabs === 'boolean') options.topBarUnifiedTabs = patch.topBarUnifiedTabs;
    if (typeof patch.browserToolbar === 'boolean') options.browserToolbar = patch.browserToolbar;
    if (typeof patch.skillCopilot === 'boolean') options.skillCopilot = patch.skillCopilot;
    if (typeof patch.terminalConversations === 'boolean') options.terminalConversations = patch.terminalConversations;
  };

  const sidebarHoverRail = typeof createSidebarHoverRail === 'function'
    ? createSidebarHoverRail(document, {
        enabled: () => Boolean(!disposed && options.enabled && options.sidebarHoverRail),
        signal: controller.signal
      })
    : null;

  let terminalPage = null;

  const keepEmptyWorkspaces = typeof createKeepEmptyWorkspaces === 'function'
    ? createKeepEmptyWorkspaces(document, {
        enabled: () => Boolean(!disposed && options.enabled && options.keepEmptyWorkspaces),
        signal: controller.signal,
        terminalEnabled: () => Boolean(!disposed && options.enabled && options.terminalConversations && terminalPage?.isAvailable?.() !== false),
        hasProjectTerminals: id => Boolean(
          !disposed &&
          options.enabled &&
          options.terminalConversations &&
          terminalPage?.isAvailable?.() !== false &&
          terminalPage?.hasSessionsForProject?.(id)
        ),
        onRendered: () => {
          try { terminalPage?.sync?.(); } catch {}
        },
        onOpenTerminal: item => terminalPage?.openForWorkspace?.(item)
      })
    : null;

  const topBarUnifiedTabs = typeof createTopBarUnifiedTabs === 'function'
    ? createTopBarUnifiedTabs(document, {
        enabled: () => Boolean(!disposed && options.enabled && options.topBarUnifiedTabs),
        signal: controller.signal
      })
    : null;

  const browserToolbar = typeof createBrowserToolbar === 'function'
    ? createBrowserToolbar(document, {
        enabled: () => Boolean(!disposed && options.enabled && options.browserToolbar),
        signal: controller.signal,
        callBridge
      })
    : null;

  let skillWidget = null;

  const syncSkillCopilot = () => {
    const want = Boolean(!disposed && options.enabled && options.skillCopilot);
    if (want && !skillWidget && typeof createComposerSkillWidget === 'function') {
      skillWidget = createComposerSkillWidget({
        version,
        bundleHash,
        callBridge,
        onOpenControlPage: section => controlPage?.open?.({ section })
      });
    } else if (!want && skillWidget) {
      try { skillWidget.dispose?.({ preserveHotState: false }); } catch {}
      skillWidget = null;
    }
  };

  const getSkillCopilotState = () => {
    if (!skillWidget) return 'idle';
    const st = skillWidget.status?.();
    if (st?.popoverOpen) return 'open';
    return (st?.mountedButtons || 0) > 0 ? 'mounted' : 'idle';
  };

  const controlPage = typeof createControlPageWidget === 'function'
    ? createControlPageWidget({
        version,
        bundleHash,
        callBridge,
        onBeforeOpen: () => terminalPage?.hide?.(),
        onOpenTerminalPage: () => {
          if (!options.enabled || !options.terminalConversations || terminalPage?.isAvailable?.() === false) {
            return;
          }
          controlPage?.close?.();
          void terminalPage?.openOrCreate?.();
        },
        onOptionsUpdated: next => {
          applyOptionsPatch(next);
          syncNow();
        },
        onPredictSettingsUpdated: next => {
          try { skillWidget?.syncPredictSettings?.(next); } catch {}
        }
      })
    : null;

  terminalPage = typeof createTerminalPageWidget === 'function'
    ? createTerminalPageWidget({
        doc: document,
        version,
        bundleHash,
        enabled: () => Boolean(!disposed && options.enabled && options.terminalConversations),
        callBridge,
        onBeforeOpen: () => controlPage?.close?.(),
        onSessionsChange: () => {
          try { keepEmptyWorkspaces?.sync?.(); } catch {}
        },
        onAvailabilityChange: () => {
          try { keepEmptyWorkspaces?.sync?.(); } catch {}
        }
      })
    : null;

  const getControlPageState = () => {
    if (!controlPage) return 'idle';
    const st = controlPage.status?.();
    if (st?.open) return 'open';
    return st?.navMounted ? 'mounted' : 'idle';
  };

  const syncNow = () => {
    if (disposed) return;
    const nextPath = String(globalThis.location?.pathname || '');
    if (nextPath !== lastPath) {
      lastPath = nextPath;
      try { controlPage?.onRouteChange?.(nextPath); } catch {}
      try { terminalPage?.onRouteChange?.(nextPath); } catch {}
    }
    const nextConvId = getConversationId();
    if (nextConvId !== lastConvId) {
      lastConvId = nextConvId;
      try { topBarUnifiedTabs?.onConversationNavigate?.(nextConvId); } catch {}
    }
    try { sidebarHoverRail?.sync?.(); } catch {}
    try { keepEmptyWorkspaces?.sync?.(); } catch {}
    try { topBarUnifiedTabs?.sync?.(); } catch {}
    try { browserToolbar?.sync?.(); } catch {}
    try { syncSkillCopilot(); } catch {}
    try { terminalPage?.sync?.(); } catch {}
    try { controlPage?.sync?.(); } catch {}
  };

  const scheduleSync = () => {
    if (disposed || syncRaf !== null) return;
    if (typeof globalThis.requestAnimationFrame === 'function') {
      syncRaf = globalThis.requestAnimationFrame(() => {
        syncRaf = null;
        syncNow();
      });
    } else {
      syncNow();
    }
  };

  globalThis.addEventListener?.('popstate', scheduleSync, { signal: controller.signal });

  routeTimer = setInterval(() => {
    if (disposed) return;
    const nextPath = String(globalThis.location?.pathname || '');
    if (nextPath !== lastPath || getConversationId() !== lastConvId) {
      syncNow();
    }
  }, 1000);

  const inspectDom = () => ({
    sidebarSplit: Boolean(document.querySelector?.('[data-testid="sidebar-split"]')),
    nav: Boolean(document.querySelector?.('[role="navigation"]')),
    mainHeader: Boolean(document.querySelector?.('[data-main-content-header]')),
    auxPaneSplit: Boolean(document.querySelector?.('[data-testid="aux-pane-split"]')),
    sheet: Boolean(document.querySelector?.('.agy-sheet')),
    browserUrlBar: Boolean(document.querySelector?.('[data-testid="browser-url-bar"]')),
    composerCard: Boolean(document.querySelector?.('.surface-composer-card'))
  });

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const entry of bridgePending.values()) {
      clearTimeout(entry.timer);
      entry.resolve({ ok: false, error: 'Disposed' });
    }
    bridgePending.clear();
    if (syncRaf !== null && typeof globalThis.cancelAnimationFrame === 'function') {
      globalThis.cancelAnimationFrame(syncRaf);
      syncRaf = null;
    }
    if (routeTimer !== null) {
      clearInterval(routeTimer);
      routeTimer = null;
    }
    controller.abort();
    try { terminalPage?.dispose?.({ preserveHotState: true }); } catch {}
    try { controlPage?.dispose?.({ preserveHotState: true }); } catch {}
    try { skillWidget?.dispose?.({ preserveHotState: true }); } catch {}
    skillWidget = null;
    try { browserToolbar?.dispose?.(); } catch {}
    try { topBarUnifiedTabs?.dispose?.(); } catch {}
    try { keepEmptyWorkspaces?.dispose?.(); } catch {}
    try { sidebarHoverRail?.dispose?.(); } catch {}
    delete globalThis.__agyKit;
    delete globalThis.__agyKitBoot;
  };

  globalThis.__agyKit = {
    version,
    bundleHash,
    resolveBridge,
    onTerminalEvent(evt) {
      try { terminalPage?.onTerminalEvent?.(evt); } catch {}
    },
    getOptions() {
      return { ...options };
    },
    setOptions(patch) {
      if (!patch || typeof patch !== 'object') return { ...options };
      applyOptionsPatch(patch);
      syncNow();
      return { ...options };
    },
    sync() {
      syncNow();
    },
    status() {
      return {
        healthy: !disposed,
        version,
        bundleHash,
        options: { ...options },
        domChecks: inspectDom(),
        featureStates: {
          sidebarHoverRail: sidebarHoverRail?.mode || 'native',
          keepEmptyWorkspaces: keepEmptyWorkspaces?.mode || 'idle',
          topBarUnifiedTabs: topBarUnifiedTabs?.mode || 'idle',
          browserToolbar: browserToolbar?.mode || 'idle',
          skillCopilot: getSkillCopilotState(),
          terminalConversations: terminalPage?.mode || 'idle',
          controlPage: getControlPageState()
        }
      };
    },
    dispose
  };

  syncNow();
})();
