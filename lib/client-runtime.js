(function () {
  const boot = globalThis.__agyKitBoot || {};
  const version = typeof boot.version === 'string' ? boot.version : '0.1.0';
  const bundleHash = typeof boot.bundleHash === 'string' ? boot.bundleHash : '';
  const initial = boot.settings && typeof boot.settings === 'object' ? boot.settings : {};

  const OPTION_KEYS = [
    'enabled',
    'sidebarHoverRail',
    'keepEmptyWorkspaces',
    'topBarUnifiedTabs',
    'browserToolbar',
    'skillCopilot',
    'terminalConversations'
  ];
  const options = {};
  for (const key of OPTION_KEYS) {
    options[key] = initial[key] !== false;
  }

  const controller = new AbortController();
  let disposed = false;
  let routeTimer = null;
  let syncRaf = null;
  let bridgeSeq = 0;
  let bridgeWasUnavailable = false;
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
      bridgeWasUnavailable = true;
      return Promise.resolve({ ok: false, error: 'Bridge unavailable' });
    }
    if (bridgeWasUnavailable) {
      bridgeWasUnavailable = false;
      try { terminalPage?.onBridgeReconnect?.(); } catch {}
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

  const getConversationId = () => getAgyConversationRouteKey(globalThis.location);

  let lastConvId = getConversationId();
  let lastPath = String(globalThis.location?.pathname || '');
  let lastSearch = String(globalThis.location?.search || '');

  const applyOptionsPatch = patch => {
    if (!patch || typeof patch !== 'object') return;
    for (const key of OPTION_KEYS) {
      if (typeof patch[key] === 'boolean') options[key] = patch[key];
    }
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
        terminalPreset: () => terminalPage?.getDefaultPreset?.() || 'pi',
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

  const draftOverview = typeof createDraftOverview === 'function'
    ? createDraftOverview(document, {
        enabled: () => Boolean(!disposed && options.enabled),
        signal: controller.signal,
        onOpenTerminalFallback: item => terminalPage?.openForWorkspace?.(item)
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
        },
        onTerminalConfigUpdated: next => {
          try { terminalPage?.syncConfig?.(next); } catch {}
          try { keepEmptyWorkspaces?.sync?.(); } catch {}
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
    const nextSearch = String(globalThis.location?.search || '');
    if (nextPath !== lastPath) {
      lastPath = nextPath;
      lastSearch = nextSearch;
      try { draftOverview?.onRouteChange?.(nextPath); } catch {}
      try { controlPage?.onRouteChange?.(nextPath); } catch {}
      try { terminalPage?.onRouteChange?.(nextPath); } catch {}
    } else if (nextSearch !== lastSearch) {
      lastSearch = nextSearch;
    }
    const nextConvId = getConversationId();
    if (nextConvId !== lastConvId) {
      lastConvId = nextConvId;
      try { topBarUnifiedTabs?.onConversationNavigate?.(nextConvId); } catch {}
    }
    try { sidebarHoverRail?.sync?.(); } catch {}
    try { keepEmptyWorkspaces?.sync?.(); } catch {}
    try { topBarUnifiedTabs?.sync?.(); } catch {}
    try { draftOverview?.sync?.(); } catch {}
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
    const nextSearch = String(globalThis.location?.search || '');
    if (nextPath !== lastPath || nextSearch !== lastSearch || getConversationId() !== lastConvId) {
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
    try { draftOverview?.dispose?.(); } catch {}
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
      try { terminalPage?.onBridgeReconnect?.(); } catch {}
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
