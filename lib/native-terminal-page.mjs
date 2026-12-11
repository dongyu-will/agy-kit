import {
  createAgyEl,
  createAgySvg,
  copyAgyText,
  ensureAgyStyle,
  removeAgyStyle,
  resolveAgyPageHost
} from './ui-tokens.mjs';
import {
  TERMINAL_PAGE_ATTR,
  TERMINAL_HOST_ATTR,
  TERMINAL_OPEN_HTML_ATTR,
  TERMINAL_STYLE_ATTR,
  XTERM_STYLE_ATTR,
  TERMINAL_SIDEBAR_ATTR,
  WS_TERM_BTN_ATTR,
  WS_TERM_GROUP_ATTR,
  TERM_PLUS_ICON_SHAPES,
  TERM_CLOSE_ICON_SHAPES,
  TERM_RESTART_ICON_SHAPES,
  TERM_MINIMIZE_ICON_SHAPES,
  TERM_CLEAR_ICON_SHAPES,
  createTerminalSpinnerSvg,
  extractWorkspacesFromSidebar,
  normalizeCssColorForXterm,
  buildXtermTheme,
  termUtf8ToBase64,
  termBase64ToBytes,
  buildTerminalCss
} from './native-terminal-page-styles.mjs';
import { createTerminalSidebarController } from './native-terminal-page-sidebar.mjs';

export {
  TERMINAL_PAGE_ATTR,
  TERMINAL_OPEN_HTML_ATTR,
  TERMINAL_STYLE_ATTR,
  TERMINAL_SIDEBAR_ATTR,
  WS_TERM_GROUP_ATTR,
  extractWorkspacesFromSidebar,
  normalizeCssColorForXterm,
  buildXtermTheme
} from './native-terminal-page-styles.mjs';

export const TERMINAL_LIST_BACKOFF_MS = Object.freeze([500, 1000, 2000, 4000, 8000, 15000]);

/**
 * Create the native Pi/Terminal conversation widget integrated into Antigravity.
 */
export function createTerminalPageWidget({
  doc = globalThis.document,
  version = '0.1.0',
  bundleHash = '',
  enabled = () => true,
  callBridge = null,
  onBeforeOpen = null,
  onAvailabilityChange = null,
  onSessionsChange = null,
  TerminalClass = null,
  FitAddonClass = null,
  listBackoffMs = TERMINAL_LIST_BACKOFF_MS,
  scheduleTimer = (fn, ms) => setTimeout(fn, ms),
  cancelTimer = id => clearTimeout(id)
} = {}) {
  const win = doc?.defaultView || globalThis.window || null;
  let disposed = false;
  let syncing = false;
  let lastSessionsSig = '';
  let styleEl = null;
  let xtermStyleEl = null;
  let pageEl = null;
  let hostEl = null;
  let toastEl = null;
  let toastTimer = null;
  let observer = null;
  let themeObserver = null;
  let resizeObserver = null;
  let resizeTimer = null;
  let syncTimer = null;
  let lastRoutePath = String(globalThis.location?.pathname || '');
  let runtimeLoaded = false;
  let runtimeLoadPromise = null;
  let idlePreloadHandle = null;
  let idlePreloadIsIdleCb = false;

  let termInstance = null;
  let fitAddonInstance = null;
  let termDataDisposable = null;
  let viewportEl = null;
  let loadingEl = null;
  let loadingTimer = null;
  let boundTermSessionId = '';
  let pendingAttach = null;
  let attachRequestSeq = 0;
  const retryDelays = Array.isArray(listBackoffMs)
    ? listBackoffMs.map(n => Math.max(0, Number(n) || 0))
    : TERMINAL_LIST_BACKOFF_MS;
  let initialListLoaded = false;
  let listInFlight = false;
  let listRetryTimer = null;
  let listFailureCount = 0;
  let listRetriesExhausted = false;
  let lastListAttemptAt = 0;
  const sessionViews = new Map();
  const earlyDataBuffers = new Map();
  const prevActivityById = new Map();
  const unreadActivityById = new Map();
  let sidebarCtrl = null;

  const renderSidebarSessions = wsInfo => sidebarCtrl?.renderSidebarSessions(wsInfo);
  const mountNewConvBar = wsInfo => sidebarCtrl?.mountNewConvBar(wsInfo);
  const mountWorkspaceButtons = wsInfo => sidebarCtrl?.mountWorkspaceButtons(wsInfo);

  const reconcileSessionActivities = sessions => {
    const liveIds = new Set();
    for (const s of sessions || []) {
      if (!s?.id) continue;
      liveIds.add(s.id);
      const isRunning = s.status === 'running';
      const cur = isRunning ? (s.activity || 'idle') : 'exited';
      const prev = prevActivityById.get(s.id);
      const isViewed = Boolean(state.open && state.activeId === s.id);
      if (!isRunning || cur === 'working' || cur === 'blocked' || cur === 'idle' || isViewed) {
        unreadActivityById.delete(s.id);
      } else if ((cur === 'done' || cur === 'error') && prev !== cur) {
        unreadActivityById.set(s.id, cur);
      }
      prevActivityById.set(s.id, cur);
    }
    for (const id of [...prevActivityById.keys()]) {
      if (!liveIds.has(id)) {
        prevActivityById.delete(id);
        unreadActivityById.delete(id);
      }
    }
  };

  const resolveVisualActivity = sess => {
    if (!sess || sess.status !== 'running') return 'exited';
    const act = sess.activity || 'idle';
    if (act === 'working') return 'working';
    if (act === 'blocked') return 'blocked';
    const unread = unreadActivityById.get(sess.id);
    if (unread === 'error') return 'error';
    if (unread === 'done') return 'done';
    return 'idle';
  };

  const formatSessionTooltip = (sess, visualActivity) => {
    const statusLabels = {
      working: '运行中',
      blocked: '等待确认',
      done: '已完成',
      error: '出错',
      idle: '在线',
      exited: '已退出'
    };
    const label = statusLabels[visualActivity] || '在线';
    const title = String(sess?.title || 'Pi').trim() || 'Pi';
    const rawMsg = typeof sess?.activityMessage === 'string' ? sess.activityMessage.trim() : '';
    const msg = rawMsg && rawMsg !== title ? ` (${rawMsg})` : '';
    const head = `${title} · ${label}${msg} — ${sess?.cwd || ''}`;
    const summary = typeof sess?.summary === 'string' ? sess.summary.trim() : '';
    return summary && summary !== title ? `${head}\n${summary}` : head;
  };

  const state = {
    open: false,
    activeId: '',
    available: true,
    unavailableReason: '',
    sessions: [],
    config: { defaultPreset: 'pi', customCommand: '', fontSize: 13 },
    sidebarCollapsed: false,
    renamingId: '',
    launcherOpen: false,
    errorText: '',
    loadingText: '',
    creating: false
  };

  const invokeBridge = async (action, params = {}) => {
    if (disposed || typeof callBridge !== 'function') {
      return { ok: false, error: 'Bridge unavailable' };
    }
    try {
      return await callBridge(action, params);
    } catch (err) {
      return { ok: false, error: err?.message || String(err) };
    }
  };

  const isEnabled = () => {
    if (disposed || !state.available) return false;
    try {
      return Boolean(enabled());
    } catch {
      return false;
    }
  };

  const showTransientError = msg => {
    if (disposed || !msg || !doc?.body) return;
    ensureStyle();
    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    if (!toastEl || !toastEl.isConnected) {
      toastEl = createAgyEl('div', {
        doc,
        attrs: {
          'data-agy-terminal-toast': 'true',
          'data-testid': 'agy-terminal-toast',
          role: 'alert'
        }
      });
      doc.body.appendChild(toastEl);
    }
    toastEl.textContent = String(msg);
    toastTimer = setTimeout(() => {
      toastTimer = null;
      try { toastEl?.remove?.(); } catch {}
      toastEl = null;
    }, 4000);
    toastTimer.unref?.();
  };

  const detectDarkMode = () => {
    const htmlCls = doc?.documentElement?.className || '';
    const bodyCls = doc?.body?.className || '';
    if (/\bdark\b/i.test(htmlCls) || /\bdark\b/i.test(bodyCls)) return true;
    if (/\blight\b/i.test(htmlCls) || /\blight\b/i.test(bodyCls)) return false;
    try {
      return Boolean(win?.matchMedia?.('(prefers-color-scheme: dark)')?.matches);
    } catch {
      return true;
    }
  };

  const currentXtermTheme = () => {
    const isDark = detectDarkMode();
    let bg = '';
    let fg = '';
    try {
      if (pageEl && typeof win?.getComputedStyle === 'function') {
        const cs = win.getComputedStyle(pageEl);
        bg = normalizeCssColorForXterm(cs?.backgroundColor, doc);
        fg = normalizeCssColorForXterm(cs?.color, doc);
      }
    } catch {}
    return buildXtermTheme(isDark, bg, fg);
  };

  const ensureStyle = () => {
    styleEl = ensureAgyStyle(doc, TERMINAL_STYLE_ATTR, buildTerminalCss, styleEl);
  };

  const ensureXtermCss = cssText => {
    if (!cssText) return;
    xtermStyleEl = ensureAgyStyle(doc, XTERM_STYLE_ATTR, cssText, xtermStyleEl);
  };

  const applySessionSnapshot = res => {
    if (!res) return;
    if (Array.isArray(res.sessions)) {
      state.sessions = res.sessions;
      reconcileSessionActivities(state.sessions);
      pruneSessionViews();
    }
    if (res.config) state.config = res.config;
  };

  const drainPendingAttach = (view, sessionId) => {
    if (!pendingAttach || pendingAttach.id !== sessionId) return;
    const buffered = pendingAttach.buffer;
    pendingAttach = null;
    for (const item of buffered) {
      if (item.generation !== undefined && Number(item.generation) !== view.generation) continue;
      const seqNum = Number(item.seq || 0);
      if (seqNum > view.lastSeq && item.dataBase64) {
        const bytes = termBase64ToBytes(item.dataBase64);
        if (bytes.length > 0) writeBytesToView(view, bytes);
      }
      if (seqNum > view.lastSeq) view.lastSeq = seqNum;
    }
  };

  const teardownPageOverlay = () => {
    doc?.documentElement?.removeAttribute?.(TERMINAL_OPEN_HTML_ATTR);
    try { pageEl?.remove?.(); } catch {}
    pageEl = null;
    viewportEl = null;
    loadingEl = null;
    if (hostEl) {
      hostEl.removeAttribute?.(TERMINAL_HOST_ATTR);
      hostEl = null;
    }
  };

  const detachActiveViewBinding = () => {
    if (resizeTimer) {
      clearTimeout(resizeTimer);
      resizeTimer = null;
    }
    try { resizeObserver?.disconnect?.(); } catch {}
    resizeObserver = null;
    try { termDataDisposable?.dispose?.(); } catch {}
    termDataDisposable = null;
    boundTermSessionId = '';
    termInstance = null;
    fitAddonInstance = null;
  };

  const cancelViewWriteRaf = view => {
    if (!view || view.writeRaf === null || view.writeRaf === undefined) return;
    if (typeof win?.cancelAnimationFrame === 'function') {
      try { win.cancelAnimationFrame(view.writeRaf); } catch {}
    }
    view.writeRaf = null;
  };

  const flushViewWriteQueue = view => {
    cancelViewWriteRaf(view);
    if (!view || !Array.isArray(view.writeQueue) || view.writeQueue.length === 0) {
      if (view) {
        view.writeQueue = [];
        view.writeQueueBytes = 0;
      }
      return;
    }
    const queue = view.writeQueue;
    const totalBytes = view.writeQueueBytes || 0;
    view.writeQueue = [];
    view.writeQueueBytes = 0;
    if (!view.term) return;
    let payload = queue[0];
    if (queue.length > 1) {
      const size = totalBytes > 0 ? totalBytes : queue.reduce((sum, b) => sum + b.length, 0);
      payload = new Uint8Array(size);
      let offset = 0;
      for (const chunk of queue) {
        payload.set(chunk, offset);
        offset += chunk.length;
      }
    }
    view.term.write(payload);
    view.hasOutput = true;
    if (state.open && state.activeId === view.id) {
      clearLoadingIndicator();
    }
  };

  const disposeSessionView = id => {
    const view = sessionViews.get(id);
    if (!view) return;
    sessionViews.delete(id);
    cancelViewWriteRaf(view);
    view.writeQueue = [];
    view.writeQueueBytes = 0;
    if (boundTermSessionId === id || termInstance === view.term) {
      detachActiveViewBinding();
    }
    try { view.dataDisposable?.dispose?.(); } catch {}
    view.dataDisposable = null;
    try { view.term?.dispose?.(); } catch {}
    try { view.paneEl?.remove?.(); } catch {}
  };

  const disposeAllSessionViews = () => {
    for (const id of [...sessionViews.keys()]) {
      disposeSessionView(id);
    }
    detachActiveViewBinding();
    viewportEl = null;
  };

  const pruneSessionViews = () => {
    const liveById = new Map(state.sessions.map(s => [s.id, s]));
    for (const [id, view] of [...sessionViews.entries()]) {
      const sess = liveById.get(id);
      if (!sess) {
        disposeSessionView(id);
        continue;
      }
      if (sess.generation !== undefined && Number(sess.generation) !== Number(view.generation || 1)) {
        disposeSessionView(id);
      }
    }
  };

  const hideOtherPanes = (viewport, keepId = '') => {
    for (const view of sessionViews.values()) {
      if (view.id === keepId) continue;
      if (view.paneEl && view.paneEl.style) {
        view.paneEl.style.display = 'none';
      }
    }
    if (viewport && !keepId) {
      for (const child of [...(viewport.children || [])]) {
        if (child.style) child.style.display = 'none';
      }
    }
  };

  const clearLoadingIndicator = () => {
    state.loadingText = '';
    if (loadingTimer) {
      clearTimeout(loadingTimer);
      loadingTimer = null;
    }
    if (loadingEl) {
      try { loadingEl.remove(); } catch {}
      loadingEl = null;
    }
  };

  const setLoadingIndicator = text => {
    if (loadingTimer) {
      clearTimeout(loadingTimer);
      loadingTimer = null;
    }
    const clean = typeof text === 'string' ? text.trim() : '';
    state.loadingText = clean;
    if (!clean || !state.open || !pageEl) {
      if (loadingEl) {
        try { loadingEl.remove(); } catch {}
        loadingEl = null;
      }
      return;
    }
    const body = pageEl.querySelector?.('.agy-term-body');
    if (!body) return;
    if (!loadingEl || !loadingEl.isConnected || loadingEl.parentElement !== body) {
      try { loadingEl?.remove?.(); } catch {}
      loadingEl = createAgyEl('div', {
        doc,
        cls: 'agy-term-loading',
        attrs: { 'data-testid': 'agy-term-loading' }
      },
        createAgyEl('span', { doc, cls: 'agy-term-loading-dot' }),
        createAgyEl('span', { doc, text: clean })
      );
      body.appendChild(loadingEl);
    } else if (loadingEl.children?.[1]) {
      loadingEl.children[1].textContent = clean;
    }
    loadingTimer = setTimeout(() => {
      loadingTimer = null;
      clearLoadingIndicator();
    }, 1500);
    loadingTimer.unref?.();
  };

  const estimateGridSize = viewport => {
    const w = Number(viewport?.clientWidth || 0);
    const h = Number(viewport?.clientHeight || 0);
    if (w > 100 && h > 60) {
      const fontSize = state.config?.fontSize || 13;
      const cellW = fontSize * 0.605;
      const cellH = fontSize * 1.22;
      return {
        cols: Math.max(20, Math.min(500, Math.floor(w / cellW))),
        rows: Math.max(5, Math.min(200, Math.floor(h / cellH)))
      };
    }
    return {
      cols: termInstance?.cols || 120,
      rows: termInstance?.rows || 36
    };
  };

  const ensureXtermRuntime = async () => {
    if (TerminalClass) return true;
    const hasGlobal = Boolean(
      globalThis.Terminal && (globalThis.FitAddon?.FitAddon || globalThis.FitAddon)
    );
    if (runtimeLoaded && hasGlobal) return true;
    if (runtimeLoadPromise) return runtimeLoadPromise;
    runtimeLoadPromise = (async () => {
      const res = await invokeBridge('terminal.ensureRuntime', { expectMissing: true });
      if (!res?.ok) {
        state.errorText = res?.error || '无法加载 xterm 终端运行时';
        return false;
      }
      if (res.css) ensureXtermCss(res.css);
      runtimeLoaded = true;
      return Boolean(globalThis.Terminal);
    })().finally(() => {
      runtimeLoadPromise = null;
    });
    return runtimeLoadPromise;
  };

  const cancelIdlePreload = () => {
    if (idlePreloadHandle === null) return;
    if (idlePreloadIsIdleCb && typeof globalThis.cancelIdleCallback === 'function') {
      try { globalThis.cancelIdleCallback(idlePreloadHandle); } catch {}
    } else {
      clearTimeout(idlePreloadHandle);
    }
    idlePreloadHandle = null;
    idlePreloadIsIdleCb = false;
  };

  const scheduleIdlePreload = () => {
    if (disposed || TerminalClass || runtimeLoaded || runtimeLoadPromise || idlePreloadHandle !== null) return;
    if (!state.available || !isEnabled()) return;
    const run = () => {
      idlePreloadHandle = null;
      idlePreloadIsIdleCb = false;
      if (disposed || !state.available || !isEnabled() || TerminalClass || runtimeLoaded) return;
      void ensureXtermRuntime();
    };
    if (typeof globalThis.requestIdleCallback === 'function') {
      idlePreloadIsIdleCb = true;
      idlePreloadHandle = globalThis.requestIdleCallback(run, { timeout: 1500 });
    } else {
      idlePreloadIsIdleCb = false;
      idlePreloadHandle = setTimeout(run, 250);
      idlePreloadHandle.unref?.();
    }
  };

  const syncTerminalSize = () => {
    if (!state.open || !state.activeId || !termInstance || !fitAddonInstance) return;
    try {
      fitAddonInstance.fit?.();
      if (Number.isFinite(termInstance.cols) && Number.isFinite(termInstance.rows)) {
        void invokeBridge('terminal.resize', {
          id: state.activeId,
          cols: termInstance.cols,
          rows: termInstance.rows
        });
      }
    } catch {}
  };

  const writeBytesToView = (view, bytes, { coalesce = false } = {}) => {
    if (!view?.term || !bytes || bytes.length === 0) return;
    if (coalesce && Array.isArray(view.writeQueue) && typeof win?.requestAnimationFrame === 'function') {
      view.writeQueue.push(bytes);
      view.writeQueueBytes = (view.writeQueueBytes || 0) + bytes.length;
      if (view.writeQueueBytes >= 65536) {
        flushViewWriteQueue(view);
      } else if (view.writeRaf === null) {
        view.writeRaf = win.requestAnimationFrame(() => {
          view.writeRaf = null;
          flushViewWriteQueue(view);
        });
      }
      return;
    }
    if (Array.isArray(view.writeQueue) && view.writeQueue.length > 0) {
      flushViewWriteQueue(view);
    }
    view.term.write(bytes);
    view.hasOutput = true;
    if (state.open && state.activeId === view.id) {
      clearLoadingIndicator();
    }
  };

  const bindViewListeners = (view, viewport) => {
    if (!view || !view.term) return;
    try { termDataDisposable?.dispose?.(); } catch {}
    try { view.dataDisposable?.dispose?.(); } catch {}
    const d = view.term.onData?.(data => {
      if (!boundTermSessionId || boundTermSessionId !== state.activeId || boundTermSessionId !== view.id || !data) return;
      clearLoadingIndicator();
      const dataBase64 = termUtf8ToBase64(data);
      if (dataBase64) {
        void invokeBridge('terminal.input', { id: boundTermSessionId, dataBase64 });
      }
    }) || null;
    view.dataDisposable = d;
    termDataDisposable = d;

    try { resizeObserver?.disconnect?.(); } catch {}
    resizeObserver = null;
    if (typeof globalThis.ResizeObserver === 'function' && viewport) {
      resizeObserver = new globalThis.ResizeObserver(() => {
        if (resizeTimer) clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
          resizeTimer = null;
          syncTerminalSize();
        }, 50);
      });
      resizeObserver.observe(viewport);
    }
  };

  const mountXtermInto = async (
    viewport,
    replayBase64,
    boundSessionId,
    replaySeq = 0,
    { clearLoadingOnMount = false, replayGeneration = 1, attachSeq = null } = {}
  ) => {
    detachActiveViewBinding();
    if (
      !viewport ||
      !state.open ||
      state.activeId !== boundSessionId ||
      (attachSeq !== null && attachSeq !== attachRequestSeq)
    ) {
      return;
    }

    const ok = await ensureXtermRuntime();
    if (
      !ok ||
      !state.open ||
      viewport !== viewportEl ||
      state.activeId !== boundSessionId ||
      (attachSeq !== null && attachSeq !== attachRequestSeq)
    ) {
      if (pendingAttach?.id === boundSessionId) pendingAttach = null;
      clearLoadingIndicator();
      renderPage();
      return;
    }

    if (sessionViews.has(boundSessionId)) {
      disposeSessionView(boundSessionId);
    }

    const TermCtor = TerminalClass || globalThis.Terminal;
    const FitCtor = FitAddonClass || globalThis.FitAddon?.FitAddon || globalThis.FitAddon;

    if (typeof TermCtor !== 'function') {
      if (pendingAttach?.id === boundSessionId) pendingAttach = null;
      clearLoadingIndicator();
      const pre = createAgyEl('pre', {
        doc,
        text: 'xterm.js 未就绪，请检查插件资源。',
        style: { margin: '12px', fontFamily: 'var(--agy-font-mono)' }
      });
      hideOtherPanes(viewport, '');
      viewport.appendChild(pre);
      return;
    }

    hideOtherPanes(viewport, boundSessionId);
    const paneEl = createAgyEl('div', {
      doc,
      cls: 'agy-term-pane',
      attrs: { 'data-agy-term-pane': boundSessionId }
    });
    viewport.appendChild(paneEl);

    const term = new TermCtor({
      cursorBlink: true,
      fontSize: state.config?.fontSize || 13,
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
      theme: currentXtermTheme(),
      scrollback: 5000,
      allowProposedApi: true
    });

    let fitAddon = null;
    if (typeof FitCtor === 'function') {
      fitAddon = new FitCtor();
      term.loadAddon?.(fitAddon);
    }

    term.attachCustomKeyEventHandler?.(ev => {
      if (!ev || ev.type !== 'keydown') return true;
      const key = String(ev.key || '').toLowerCase();
      if (ev.metaKey && !ev.ctrlKey && !ev.altKey) {
        if (key === 'c' && term.hasSelection?.()) {
          void copyAgyText(term.getSelection(), doc);
          return false;
        }
        if (key === 'k') {
          term.clear?.();
          return false;
        }
      }
      return true;
    });

    term.open(paneEl);
    const view = {
      id: boundSessionId,
      paneEl,
      term,
      fitAddon,
      dataDisposable: null,
      lastSeq: Number(replaySeq || 0),
      generation: Number(replayGeneration || 1),
      hasOutput: false,
      writeQueue: [],
      writeQueueBytes: 0,
      writeRaf: null
    };
    sessionViews.set(boundSessionId, view);
    termInstance = term;
    fitAddonInstance = fitAddon;
    boundTermSessionId = boundSessionId;

    if (replayBase64) {
      const bytes = termBase64ToBytes(replayBase64);
      if (bytes.length > 0) {
        writeBytesToView(view, bytes);
      }
    }

    drainPendingAttach(view, boundSessionId);

    bindViewListeners(view, viewport);
    syncTerminalSize();
    if (clearLoadingOnMount) {
      clearLoadingIndicator();
    }
    try { term.focus?.(); } catch {}
  };

  const attachAndRenderSession = async sessionId => {
    if (!sessionId) return;
    const reqId = ++attachRequestSeq;
    detachActiveViewBinding();
    pendingAttach = { id: sessionId, buffer: [] };

    state.activeId = sessionId;
    state.errorText = '';
    unreadActivityById.delete(sessionId);
    const cached = sessionViews.get(sessionId) || null;
    if (!cached) {
      state.loadingText = '正在连接终端…';
    } else {
      state.loadingText = '';
    }
    renderSidebarSessions();
    renderPage();

    const viewport = viewportEl || pageEl?.querySelector?.('[data-testid="agy-term-viewport"]');

    if (cached && viewport) {
      hideOtherPanes(viewport, sessionId);
      if (cached.paneEl.parentElement !== viewport) {
        viewport.appendChild(cached.paneEl);
      }
      if (cached.paneEl.style) cached.paneEl.style.display = 'block';
      try {
        if (cached.term.options) {
          cached.term.options.theme = currentXtermTheme();
          cached.term.options.fontSize = state.config?.fontSize || 13;
        }
      } catch {}
      termInstance = cached.term;
      fitAddonInstance = cached.fitAddon;
      boundTermSessionId = sessionId;
      clearLoadingIndicator();
      try {
        cached.fitAddon?.fit?.();
        cached.term.refresh?.(0, Math.max(0, (cached.term.rows || 1) - 1));
        cached.term.focus?.();
      } catch {}

      const cols = cached.term.cols || 120;
      const rows = cached.term.rows || 36;
      const res = await invokeBridge('terminal.attach', {
        id: sessionId,
        cols,
        rows,
        sinceSeq: cached.lastSeq,
        sinceGeneration: cached.generation || 1
      });
      if (disposed || !state.open || state.activeId !== sessionId || reqId !== attachRequestSeq) {
        if (pendingAttach?.id === sessionId) pendingAttach = null;
        return;
      }
      if (!res?.ok) {
        if (pendingAttach?.id === sessionId) pendingAttach = null;
        state.errorText = res?.error || '无法连接终端会话';
        renderPage();
        return;
      }
      const nextGeneration = Number(res.generation || res.session?.generation || cached.generation || 1);
      const generationChanged = nextGeneration !== Number(cached.generation || 1);
      if (res.incremental !== true || generationChanged) {
        if (res.replayBase64 || generationChanged) {
          try { cached.term.reset?.(); } catch {}
        }
        cached.lastSeq = 0;
      }
      cached.generation = nextGeneration;
      applySessionSnapshot(res);
      renderSidebarSessions();
      renderPageHeaderOnly();

      if (!sessionViews.has(sessionId)) {
        const activeViewport = viewportEl || pageEl?.querySelector?.('[data-testid="agy-term-viewport"]');
        if (activeViewport) {
          await mountXtermInto(activeViewport, res.replayBase64 || '', sessionId, Number(res.seq || 0), {
            clearLoadingOnMount: true,
            replayGeneration: nextGeneration,
            attachSeq: reqId
          });
        } else if (pendingAttach?.id === sessionId) {
          pendingAttach = null;
        }
        return;
      }

      if (res.replayBase64) {
        const bytes = termBase64ToBytes(res.replayBase64);
        if (bytes.length > 0) writeBytesToView(cached, bytes);
      }
      const resSeq = Number(res.seq || 0);
      if (resSeq > cached.lastSeq) cached.lastSeq = resSeq;

      drainPendingAttach(cached, sessionId);
      bindViewListeners(cached, viewport);
      syncTerminalSize();
      try { cached.term.focus?.(); } catch {}
      return;
    }

    hideOtherPanes(viewport, '');
    const { cols, rows } = estimateGridSize(viewport);
    const [, res] = await Promise.all([
      ensureXtermRuntime(),
      invokeBridge('terminal.attach', { id: sessionId, cols, rows })
    ]);
    if (disposed || !state.open || state.activeId !== sessionId || reqId !== attachRequestSeq) {
      if (pendingAttach?.id === sessionId) pendingAttach = null;
      return;
    }
    if (!res?.ok) {
      if (pendingAttach?.id === sessionId) pendingAttach = null;
      clearLoadingIndicator();
      state.errorText = res?.error || '无法连接终端会话';
      renderPage();
      return;
    }
    applySessionSnapshot(res);
    renderSidebarSessions();
    renderPageHeaderOnly();

    const activeViewport = viewportEl || pageEl?.querySelector?.('[data-testid="agy-term-viewport"]');
    if (activeViewport) {
      await mountXtermInto(activeViewport, res.replayBase64 || '', sessionId, Number(res.seq || 0), {
        clearLoadingOnMount: true,
        replayGeneration: Number(res.generation || res.session?.generation || 1),
        attachSeq: reqId
      });
    } else if (pendingAttach?.id === sessionId) {
      pendingAttach = null;
      clearLoadingIndicator();
    }
  };

  const ensurePageOpen = () => {
    if (!isEnabled()) return false;
    const wasOpen = state.open;
    if (!wasOpen) {
      try { onBeforeOpen?.(); } catch {}
    }
    ensureStyle();
    const { host, fixed } = resolveAgyPageHost(doc);
    if (!host) return false;
    if (hostEl && hostEl !== host) {
      hostEl.removeAttribute?.(TERMINAL_HOST_ATTR);
      pageEl?.remove?.();
      pageEl = null;
      viewportEl = null;
      loadingEl = null;
    }
    hostEl = host;
    if (!fixed) {
      hostEl.setAttribute(TERMINAL_HOST_ATTR, 'true');
    }
    if (!pageEl || !pageEl.isConnected) {
      pageEl = createAgyEl('div', {
        doc,
        attrs: {
          [TERMINAL_PAGE_ATTR]: 'true',
          'data-testid': 'agy-terminal-page',
          'data-browser-occluder': 'true',
          role: 'region',
          'aria-label': 'Pi 终端页面',
          ...(fixed ? { 'data-fixed': 'true' } : {})
        }
      });
      hostEl.appendChild(pageEl);
      viewportEl = null;
      loadingEl = null;
    }
    state.open = true;
    doc?.documentElement?.setAttribute?.(TERMINAL_OPEN_HTML_ATTR, 'true');
    if (!wasOpen) {
      mountNewConvBar();
    }
    return true;
  };

  const hide = () => {
    if (!state.open && !pageEl) return;
    attachRequestSeq += 1;
    const prevId = state.activeId;
    for (const view of sessionViews.values()) {
      flushViewWriteQueue(view);
    }
    state.open = false;
    state.launcherOpen = false;
    pendingAttach = null;
    clearLoadingIndicator();
    detachActiveViewBinding();
    teardownPageOverlay();
    if (prevId) {
      void invokeBridge('terminal.detach', { id: prevId });
    }
    renderSidebarSessions();
    mountNewConvBar();
  };

  const openSession = async sessionId => {
    resetListRetry({ refetch: !initialListLoaded });
    if (!ensurePageOpen()) return;
    await attachAndRenderSession(sessionId);
  };

  const createAndOpen = async ({ projectId = '', projectName = '', cwd = '', preset, customCommand } = {}) => {
    resetListRetry({ refetch: false });
    if (!isEnabled() || state.creating) return null;
    state.creating = true;
    state.errorText = '';
    const wasOpen = state.open;
    const prevActiveId = state.activeId;
    earlyDataBuffers.clear();

    try {
      if (!ensurePageOpen()) return null;
      detachActiveViewBinding();
      const effectivePreset = preset || state.config?.defaultPreset || 'pi';
      state.activeId = '';
      state.loadingText = effectivePreset === 'shell' ? '正在启动 Shell…' : '正在启动 Pi 终端…';
      renderSidebarSessions();
      renderPage();

      const viewport = viewportEl || pageEl?.querySelector?.('[data-testid="agy-term-viewport"]');
      hideOtherPanes(viewport, '');
      const { cols, rows } = estimateGridSize(viewport);
      const runtimePromise = ensureXtermRuntime();
      const res = await invokeBridge('terminal.create', {
        projectId,
        projectName,
        cwd,
        preset,
        customCommand,
        cols,
        rows
      });

      if (disposed) return null;
      if (!res?.ok || !res.session) {
        earlyDataBuffers.clear();
        clearLoadingIndicator();
        const errMsg = res?.error || '创建终端失败';
        if (!wasOpen) {
          state.errorText = '';
          hide();
          showTransientError(errMsg);
        } else {
          state.errorText = errMsg;
          state.activeId = prevActiveId;
          renderSidebarSessions();
          renderPage();
          const prevView = prevActiveId ? sessionViews.get(prevActiveId) : null;
          if (prevView && prevView.paneEl?.style) {
            prevView.paneEl.style.display = 'block';
            termInstance = prevView.term;
            fitAddonInstance = prevView.fitAddon;
            boundTermSessionId = prevActiveId;
            bindViewListeners(prevView, viewportEl);
          }
        }
        return null;
      }

      applySessionSnapshot(res);
      notifySessionsIfChanged();

      if (!state.open) {
        earlyDataBuffers.clear();
        renderSidebarSessions();
        return res.session;
      }

      if (res.attached === true) {
        const sid = res.session.id;
        const reqId = ++attachRequestSeq;
        const early = earlyDataBuffers.get(sid) || [];
        earlyDataBuffers.delete(sid);
        pendingAttach = { id: sid, buffer: early };
        state.activeId = sid;
        state.errorText = '';
        renderSidebarSessions();
        renderPage();
        await runtimePromise;
        if (disposed || !state.open || state.activeId !== sid || reqId !== attachRequestSeq) {
          if (pendingAttach?.id === sid) pendingAttach = null;
          return res.session;
        }
        const activeViewport = viewportEl || pageEl?.querySelector?.('[data-testid="agy-term-viewport"]');
        if (activeViewport) {
          await mountXtermInto(activeViewport, res.replayBase64 || '', sid, Number(res.seq || 0), {
            clearLoadingOnMount: res.session.status === 'exited',
            replayGeneration: Number(res.generation || res.session?.generation || 1),
            attachSeq: reqId
          });
        } else if (pendingAttach?.id === sid) {
          pendingAttach = null;
        }
      } else {
        earlyDataBuffers.clear();
        await openSession(res.session.id);
      }
      return res.session;
    } finally {
      state.creating = false;
    }
  };

  const openForWorkspace = async item => {
    const projectId = item?.id || '';
    const projectName = item?.name || '';
    const cwd = item?.folderUri || '';
    return createAndOpen({ projectId, projectName, cwd });
  };

  const openOrCreate = async () => {
    if (!isEnabled()) return;
    if (state.sessions.length > 0) {
      const targetId = state.activeId && state.sessions.some(s => s.id === state.activeId)
        ? state.activeId
        : state.sessions[state.sessions.length - 1].id;
      await openSession(targetId);
      return;
    }
    const { target } = sidebarCtrl.resolveWorkspaceForNewConversation();
    const created = await createAndOpen({
      projectId: target.id,
      projectName: target.name,
      cwd: target.folderUri
    });
    if (created && !initialListLoaded && !disposed) {
      void fetchTerminalList({ force: true, reset: true });
    }
  };

  const renderLauncherPopover = () => {
    if (!state.launcherOpen || !pageEl) return null;
    const { workspaces, lastProjectId } = extractWorkspacesFromSidebar(doc);
    const activeSess = state.sessions.find(s => s.id === state.activeId) || null;
    const defaultProjId = activeSess?.projectId || lastProjectId || workspaces[0]?.id || '';

    const wsSelect = createAgyEl('select', { doc, attrs: { 'data-testid': 'agy-term-launcher-ws' } },
      workspaces.map(w => createAgyEl('option', { doc, value: w.id, text: w.name })),
      createAgyEl('option', { doc, value: '__home__', text: '主目录 (~)' })
    );
    wsSelect.value = defaultProjId || '__home__';

    const presetSelect = createAgyEl('select', { doc, attrs: { 'data-testid': 'agy-term-launcher-preset' } }, [
      createAgyEl('option', { doc, value: 'pi', text: 'Pi 编程助手 (pi)' }),
      createAgyEl('option', { doc, value: 'shell', text: '系统 Shell' }),
      createAgyEl('option', { doc, value: 'custom', text: '自定义命令' })
    ]);
    presetSelect.value = state.config?.defaultPreset || 'pi';

    const customInput = createAgyEl('input', {
      doc,
      type: 'text',
      value: state.config?.customCommand || '',
      placeholder: '例如: pi --resume 或 zsh',
      attrs: { 'data-testid': 'agy-term-launcher-custom' }
    });
    const customLabel = createAgyEl('label', {
      doc,
      text: '自定义命令',
      style: { display: presetSelect.value === 'custom' ? 'flex' : 'none' }
    }, customInput);

    presetSelect.addEventListener('change', () => {
      customLabel.style.display = presetSelect.value === 'custom' ? 'flex' : 'none';
    });

    const launchBtn = createAgyEl('button', {
      doc,
      type: 'button',
      cls: 'agy-term-primary-btn',
      text: '启动',
      attrs: { 'data-testid': 'agy-term-launcher-submit' },
      on: {
        click: () => {
          const selectedId = wsSelect.value === '__home__' ? '' : wsSelect.value;
          const ws = workspaces.find(w => w.id === selectedId) || null;
          state.launcherOpen = false;
          void createAndOpen({
            projectId: ws?.id || '',
            projectName: ws?.name || '',
            cwd: ws?.folderUri || '',
            preset: presetSelect.value,
            customCommand: customInput.value
          });
        }
      }
    });

    const cancelBtn = createAgyEl('button', {
      doc,
      type: 'button',
      cls: 'agy-term-ghost-btn',
      text: '取消',
      on: {
        click: () => {
          state.launcherOpen = false;
          renderPageHeaderOnly();
        }
      }
    });

    return createAgyEl('div', { doc, cls: 'agy-term-launcher', attrs: { 'data-testid': 'agy-term-launcher' } },
      createAgyEl('label', { doc, text: '工作区' }, wsSelect),
      createAgyEl('label', { doc, text: '启动模式' }, presetSelect),
      customLabel,
      createAgyEl('div', { doc, cls: 'agy-term-launcher-actions' }, cancelBtn, launchBtn)
    );
  };

  const buildTopbarEl = () => {
    const active = state.sessions.find(s => s.id === state.activeId) || null;
    const isRunning = active?.status === 'running';

    const tabsWrap = createAgyEl('div', { doc, cls: 'agy-term-tabs-wrap', attrs: { role: 'tablist' } },
      state.sessions.map(sess => {
        const selected = sess.id === state.activeId;
        const closeBtn = createAgyEl('button', {
          doc,
          type: 'button',
          cls: 'agy-term-tab-close',
          title: '关闭终端',
          attrs: { 'aria-label': `关闭 ${sess.title}` },
          on: {
            click: ev => {
              ev.stopPropagation();
              void closeSessionById(sess.id);
            }
          }
        }, createAgySvg(11, TERM_CLOSE_ICON_SHAPES, { doc, strokeWidth: 2 }));

        return createAgyEl('button', {
          doc,
          type: 'button',
          cls: 'agy-term-tab',
          title: formatSessionTooltip(sess, resolveVisualActivity(sess)),
          attrs: {
            role: 'tab',
            'data-testid': 'agy-term-tab',
            'data-session-id': sess.id,
            'aria-selected': selected ? 'true' : 'false'
          },
          on: {
            click: () => {
              if (sess.id !== state.activeId) {
                void openSession(sess.id);
              }
            }
          }
        },
          sess.status === 'running' && sess.activity === 'working'
            ? createTerminalSpinnerSvg(12, doc, 'agy-term-spinner is-sm')
            : createAgyEl('span', {
                doc,
                cls: `agy-term-dot${
                  sess.status !== 'running'
                    ? ' is-exited'
                    : (sess.activity === 'blocked' ? ' is-blocked' : (sess.activity === 'error' ? ' is-error' : ''))
                }`
              }),
          createAgyEl('span', { doc, cls: 'agy-term-tab-label', text: sess.title }),
          closeBtn
        );
      }),
      createAgyEl('button', {
        doc,
        type: 'button',
        cls: 'agy-term-ghost-btn',
        title: '新建终端标签',
        attrs: { 'data-testid': 'agy-term-new-btn' },
        on: {
          click: () => {
            state.launcherOpen = !state.launcherOpen;
            renderPageHeaderOnly();
          }
        }
      }, createAgySvg(14, TERM_PLUS_ICON_SHAPES, { doc, strokeWidth: 1.85 }))
    );

    const controls = createAgyEl('div', { doc, cls: 'agy-term-controls' },
      active?.cwd
        ? createAgyEl('span', { doc, cls: 'agy-term-cwd-label', text: active.cwd, title: active.cwd })
        : null,
      active && !isRunning
        ? createAgyEl('span', {
            doc,
            cls: 'agy-term-exited-badge',
            text: `已退出 (${active.exitCode ?? 0})`
          })
        : null,
      active
        ? createAgyEl('button', {
            doc,
            type: 'button',
            cls: 'agy-term-ghost-btn',
            title: '重启终端进程',
            attrs: { 'data-testid': 'agy-term-restart' },
            on: {
              click: () => {
                void restartSessionById(active.id);
              }
            }
          }, createAgySvg(13, TERM_RESTART_ICON_SHAPES, { doc }), isRunning ? null : '重启')
        : null,
      active
        ? createAgyEl('button', {
            doc,
            type: 'button',
            cls: 'agy-term-ghost-btn',
            title: '清空屏幕 (Cmd+K)',
            attrs: { 'data-testid': 'agy-term-clear' },
            on: {
              click: () => {
                termInstance?.clear?.();
                termInstance?.focus?.();
              }
            }
          }, createAgySvg(13, TERM_CLEAR_ICON_SHAPES, { doc }))
        : null,
      createAgyEl('button', {
        doc,
        type: 'button',
        cls: 'agy-term-ghost-btn',
        title: '返回对话（终端在后台保持运行）',
        attrs: { 'data-testid': 'agy-term-hide' },
        on: { click: () => hide() }
      }, createAgySvg(13, TERM_MINIMIZE_ICON_SHAPES, { doc }), '对话'),
      active
        ? createAgyEl('button', {
            doc,
            type: 'button',
            cls: 'agy-term-ghost-btn is-danger',
            title: '终止并移除此终端',
            attrs: { 'data-testid': 'agy-term-kill' },
            on: {
              click: () => {
                void closeSessionById(active.id);
              }
            }
          }, createAgySvg(13, TERM_CLOSE_ICON_SHAPES, { doc }))
        : null
    );

    return createAgyEl('div', { doc, cls: 'agy-term-topbar' }, tabsWrap, controls);
  };

  const renderPageHeaderOnly = () => {
    if (!pageEl || !state.open) return;
    const oldTopbar = pageEl.querySelector?.('.agy-term-topbar');
    const nextTopbar = buildTopbarEl();
    if (oldTopbar && oldTopbar.parentNode === pageEl) {
      pageEl.replaceChild(nextTopbar, oldTopbar);
    }
    const oldLauncher = pageEl.querySelector?.('[data-testid="agy-term-launcher"]');
    if (oldLauncher) oldLauncher.remove();
    const nextLauncher = renderLauncherPopover();
    if (nextLauncher) pageEl.appendChild(nextLauncher);
  };

  const renderPage = () => {
    if (!pageEl || !state.open) return;
    const existingBody = pageEl.querySelector?.('.agy-term-body');
    const existingViewport = pageEl.querySelector?.('[data-testid="agy-term-viewport"]');
    if (existingBody && existingViewport && existingViewport === viewportEl) {
      renderPageHeaderOnly();
      const oldBanner = pageEl.querySelector?.('.agy-term-banner');
      if (state.errorText) {
        if (oldBanner) oldBanner.textContent = state.errorText;
        else {
          const banner = createAgyEl('div', { doc, cls: 'agy-term-banner', text: state.errorText });
          pageEl.insertBefore(banner, existingBody);
        }
      } else if (oldBanner) {
        oldBanner.remove();
      }
      if (state.loadingText) {
        setLoadingIndicator(state.loadingText);
      } else {
        clearLoadingIndicator();
      }
      return;
    }

    pageEl.textContent = '';
    pageEl.appendChild(buildTopbarEl());
    const launcher = renderLauncherPopover();
    if (launcher) pageEl.appendChild(launcher);
    if (state.errorText) {
      pageEl.appendChild(createAgyEl('div', { doc, cls: 'agy-term-banner', text: state.errorText }));
    }
    const viewport = createAgyEl('div', {
      doc,
      cls: 'agy-term-viewport',
      attrs: { 'data-testid': 'agy-term-viewport' }
    });
    viewportEl = viewport;
    const body = createAgyEl('div', { doc, cls: 'agy-term-body' }, viewport);
    pageEl.appendChild(body);
    if (state.loadingText) {
      setLoadingIndicator(state.loadingText);
    } else {
      clearLoadingIndicator();
    }
  };

  const restartSessionById = async id => {
    resetListRetry({ refetch: false });
    disposeSessionView(id);
    const cols = termInstance?.cols || 120;
    const rows = termInstance?.rows || 36;
    const res = await invokeBridge('terminal.restart', { id, cols, rows });
    if (res?.ok) {
      applySessionSnapshot(res);
      notifySessionsIfChanged();
      renderSidebarSessions();
      if (state.open && state.activeId === id) {
        await attachAndRenderSession(id);
      }
    }
  };

  const closeSessionById = async id => {
    resetListRetry({ refetch: false });
    const res = await invokeBridge('terminal.close', { id });
    if (disposed) return;
    if (!res?.ok) {
      const errMsg = res?.error || '关闭终端失败';
      if (state.open) {
        state.errorText = errMsg;
        renderPage();
      } else {
        showTransientError(errMsg);
      }
      return;
    }
    disposeSessionView(id);
    if (Array.isArray(res.sessions)) {
      state.sessions = res.sessions;
    } else {
      state.sessions = state.sessions.filter(s => s.id !== id);
    }
    reconcileSessionActivities(state.sessions);
    pruneSessionViews();
    notifySessionsIfChanged();
    if (state.activeId === id) {
      if (state.sessions.length > 0 && state.open) {
        await openSession(state.sessions[state.sessions.length - 1].id);
      } else {
        state.activeId = '';
        hide();
      }
    } else {
      renderSidebarSessions();
      if (state.open) renderPageHeaderOnly();
    }
  };

  const notifySessionsIfChanged = () => {
    const sig = state.sessions
      .map(s => `${s.id}:${s.projectId || ''}:${s.status}:${s.activity || 'idle'}:${s.activityKind || ''}:${s.activityMessage || ''}:${s.titleSource || 'default'}:${s.title}:${s.summary || ''}`)
      .join('|');
    if (sig === lastSessionsSig) return;
    lastSessionsSig = sig;
    try { onSessionsChange?.(); } catch {}
  };

  const hasSessionsForProject = projectId =>
    Boolean(isEnabled() && projectId && state.sessions.some(s => s.projectId === projectId));

  sidebarCtrl = createTerminalSidebarController({
    doc,
    win,
    state,
    isDisposed: () => disposed,
    isEnabled,
    ensureStyle,
    invokeBridge,
    resolveVisualActivity,
    formatSessionTooltip,
    notifySessionsIfChanged,
    openSession,
    openForWorkspace,
    createAndOpen,
    restartSessionById,
    closeSessionById,
    renderPageHeaderOnly
  });

  const clearListRetryTimer = () => {
    if (listRetryTimer) {
      cancelTimer(listRetryTimer);
      listRetryTimer = null;
    }
  };

  const resetListRetry = ({ refetch = false } = {}) => {
    clearListRetryTimer();
    listFailureCount = 0;
    listRetriesExhausted = false;
    lastListAttemptAt = 0;
    if (refetch && !disposed && isEnabled() && !initialListLoaded && !listInFlight) {
      void fetchTerminalList({ force: true, reset: true });
    }
  };

  const fetchTerminalList = async ({ force = false, reset = false, fromRetry = false } = {}) => {
    if (disposed || !isEnabled() || listInFlight) return;
    if (initialListLoaded && !force) return;
    if (reset) {
      clearListRetryTimer();
      listFailureCount = 0;
      listRetriesExhausted = false;
    } else if (!fromRetry) {
      if (listRetriesExhausted || listRetryTimer) return;
    }
    const elapsed = Date.now() - lastListAttemptAt;
    if (!force && !reset && !fromRetry && lastListAttemptAt > 0 && elapsed < 400) {
      if (!listRetryTimer) {
        listRetryTimer = scheduleTimer(() => {
          listRetryTimer = null;
          void fetchTerminalList({ fromRetry: true });
        }, Math.max(50, 400 - elapsed));
        listRetryTimer?.unref?.();
      }
      return;
    }
    clearListRetryTimer();
    listInFlight = true;
    lastListAttemptAt = Date.now();
    let res = null;
    try {
      res = await invokeBridge('terminal.list', {});
    } finally {
      listInFlight = false;
    }
    if (disposed) return;
    if (!res?.ok) {
      if (!initialListLoaded && isEnabled()) {
        const delayIdx = listFailureCount;
        listFailureCount += 1;
        if (delayIdx < retryDelays.length) {
          const delayMs = retryDelays[delayIdx];
          if (!listRetryTimer) {
            listRetryTimer = scheduleTimer(() => {
              listRetryTimer = null;
              void fetchTerminalList({ fromRetry: true });
            }, delayMs);
            listRetryTimer?.unref?.();
          }
        } else {
          listRetriesExhausted = true;
        }
      }
      return;
    }
    listFailureCount = 0;
    listRetriesExhausted = false;
    initialListLoaded = true;
    const prevAvailable = state.available;
    const prevDefaultPreset = state.config?.defaultPreset || 'pi';
    state.available = res.available !== false;
    state.unavailableReason = typeof res.unavailableReason === 'string' ? res.unavailableReason : '';
    applySessionSnapshot(res);
    const nextDefaultPreset = state.config?.defaultPreset || 'pi';
    if (prevAvailable !== state.available) {
      sync();
      try { onAvailabilityChange?.(state.available); } catch {}
    } else {
      notifySessionsIfChanged();
      renderSidebarSessions();
      if (nextDefaultPreset !== prevDefaultPreset) {
        mountWorkspaceButtons();
        try { onAvailabilityChange?.(state.available); } catch {}
      }
    }
    scheduleIdlePreload();
    try {
      const hot = globalThis.__agyTerminalHotState;
      if (hot && typeof hot === 'object' && Date.now() - Number(hot.savedAt || 0) < 5000) {
        delete globalThis.__agyTerminalHotState;
        if (hot.open && hot.activeId && state.available && state.sessions.some(s => s.id === hot.activeId)) {
          void openSession(hot.activeId);
        }
      }
    } catch {}
  };

  const sync = () => {
    if (disposed || syncing) return;
    syncing = true;
    try {
      if (!isEnabled()) {
        clearListRetryTimer();
        hide();
        renderSidebarSessions();
        mountNewConvBar();
        mountWorkspaceButtons();
        return;
      }
      ensureStyle();
      const wsInfo = extractWorkspacesFromSidebar(doc);
      mountNewConvBar(wsInfo);
      mountWorkspaceButtons(wsInfo);
      renderSidebarSessions(wsInfo);
      if (!initialListLoaded && !listInFlight && !listRetryTimer && !listRetriesExhausted) {
        void fetchTerminalList();
      }
    } finally {
      syncing = false;
    }
  };

  const scheduleSync = () => {
    if (disposed || syncTimer) return;
    syncTimer = setTimeout(() => {
      syncTimer = null;
      sync();
    }, 60);
    syncTimer.unref?.();
  };

  const onRouteChange = nextPath => {
    const clean = String(nextPath || '');
    if (clean === lastRoutePath) return;
    lastRoutePath = clean;
    if (state.open) {
      hide();
    } else {
      mountNewConvBar();
    }
  };

  const onTerminalEvent = evt => {
    if (disposed || !evt || typeof evt !== 'object') return;
    if (evt.type === 'data') {
      if (pendingAttach && pendingAttach.id === evt.id) {
        if (evt.dataBase64) {
          pendingAttach.buffer.push({
            seq: Number(evt.seq || 0),
            generation: evt.generation !== undefined ? Number(evt.generation) : undefined,
            dataBase64: evt.dataBase64
          });
        }
        return;
      }
      if (
        state.open &&
        termInstance &&
        boundTermSessionId === evt.id &&
        evt.id === state.activeId &&
        evt.dataBase64
      ) {
        const view = sessionViews.get(evt.id);
        if (evt.generation !== undefined && view && Number(evt.generation) !== view.generation) {
          return;
        }
        const bytes = termBase64ToBytes(evt.dataBase64);
        if (bytes.length > 0) {
          writeBytesToView(view || { id: evt.id, term: termInstance }, bytes, { coalesce: Boolean(view) });
        }
        if (view && Number.isFinite(Number(evt.seq))) {
          view.lastSeq = Math.max(view.lastSeq, Number(evt.seq));
        }
        return;
      }
      if (state.creating && evt.id && evt.dataBase64) {
        let arr = earlyDataBuffers.get(evt.id);
        if (!arr) {
          arr = [];
          earlyDataBuffers.set(evt.id, arr);
        }
        if (arr.length < 200) {
          arr.push({
            seq: Number(evt.seq || 0),
            generation: evt.generation !== undefined ? Number(evt.generation) : undefined,
            dataBase64: evt.dataBase64
          });
        }
      }
      return;
    }
    if (evt.type === 'sessions' || evt.type === 'exit') {
      if (!initialListLoaded) {
        resetListRetry({ refetch: true });
      }
      applySessionSnapshot(evt);
      if (evt.type === 'exit' && state.open && evt.id === state.activeId) {
        clearLoadingIndicator();
      }
      notifySessionsIfChanged();
      renderSidebarSessions();
      if (state.open) {
        renderPageHeaderOnly();
      }
    }
  };

  const onDocClick = ev => {
    if (!state.open || disposed) return;
    const target = ev?.target;
    if (!target) return;
    if (target.closest?.(`[${TERMINAL_PAGE_ATTR}="true"]`)) return;
    if (target.closest?.(`[${TERMINAL_SIDEBAR_ATTR}="true"]`)) return;
    if (target.closest?.(`[${WS_TERM_GROUP_ATTR}]`)) return;
    if (target.closest?.(`[${WS_TERM_BTN_ATTR}="true"]`)) return;
    if (target.closest?.('[data-agy-ew-new-term-btn="true"]')) return;
    if (target.closest?.('[role="navigation"]')) {
      hide();
    }
  };

  const onBridgeReconnect = () => {
    if (disposed || !isEnabled()) return;
    resetListRetry({ refetch: !initialListLoaded });
  };

  const onVisibilityOrFocus = () => {
    if (disposed || !isEnabled()) return;
    if (doc?.visibilityState === 'hidden' || doc?.hidden === true) return;
    if (!initialListLoaded && (listFailureCount > 0 || listRetriesExhausted || listRetryTimer)) {
      resetListRetry({ refetch: true });
    }
  };

  doc?.addEventListener?.('click', onDocClick, true);
  doc?.addEventListener?.('visibilitychange', onVisibilityOrFocus);
  win?.addEventListener?.('focus', onVisibilityOrFocus);

  if (typeof globalThis.MutationObserver === 'function' && doc?.body) {
    observer = new globalThis.MutationObserver(mutations => {
      if (disposed || sidebarCtrl.isApplyingVirtualLayout()) return;
      for (const m of mutations) {
        const t = m?.target;
        if (t && (
          t === pageEl ||
          pageEl?.contains?.(t) ||
          sidebarCtrl.containsNode(t)
        )) {
          continue;
        }
        scheduleSync();
        return;
      }
    });
    observer.observe(doc.body, { childList: true, subtree: true });

    themeObserver = new globalThis.MutationObserver(() => {
      if (termInstance && state.open) {
        try {
          if (termInstance.options) {
            termInstance.options.theme = currentXtermTheme();
          }
        } catch {}
      }
    });
    if (doc.documentElement) {
      themeObserver.observe(doc.documentElement, { attributes: true, attributeFilter: ['class'] });
    }
    if (doc.body) {
      themeObserver.observe(doc.body, { attributes: true, attributeFilter: ['class'] });
    }
  }

  sync();

  return {
    version,
    bundleHash,
    sync,
    openSession,
    openForWorkspace,
    openOrCreate,
    createAndOpen,
    hide,
    onRouteChange,
    onTerminalEvent,
    onBridgeReconnect,
    isAvailable: () => state.available,
    getDefaultPreset: () => state.config?.defaultPreset || 'pi',
    syncConfig(nextConfig) {
      if (!nextConfig || typeof nextConfig !== 'object') return;
      const prevPreset = state.config?.defaultPreset || 'pi';
      state.config = { ...state.config, ...nextConfig };
      if ((state.config?.defaultPreset || 'pi') !== prevPreset) {
        mountWorkspaceButtons();
      }
    },
    hasSessionsForProject,
    get mode() {
      if (!isEnabled()) return 'idle';
      if (state.open) return 'open';
      if (state.sessions.some(s => s.status === 'running')) return 'active';
      return 'mounted';
    },
    status() {
      return {
        healthy: !disposed,
        open: state.open,
        activeId: state.activeId,
        sessionCount: state.sessions.length
      };
    },
    dispose({ preserveHotState = true } = {}) {
      if (disposed) return;
      disposed = true;
      attachRequestSeq += 1;
      clearListRetryTimer();
      cancelIdlePreload();
      clearLoadingIndicator();
      earlyDataBuffers.clear();
      prevActivityById.clear();
      unreadActivityById.clear();
      sidebarCtrl.clearVirtualShifts();
      if (toastTimer) {
        clearTimeout(toastTimer);
        toastTimer = null;
      }
      try { toastEl?.remove?.(); } catch {}
      toastEl = null;
      pendingAttach = null;
      if (syncTimer) {
        clearTimeout(syncTimer);
        syncTimer = null;
      }
      observer?.disconnect?.();
      themeObserver?.disconnect?.();
      doc?.removeEventListener?.('click', onDocClick, true);
      doc?.removeEventListener?.('visibilitychange', onVisibilityOrFocus);
      win?.removeEventListener?.('focus', onVisibilityOrFocus);
      try {
        if (preserveHotState && state.open) {
          globalThis.__agyTerminalHotState = {
            open: true,
            activeId: state.activeId,
            savedAt: Date.now()
          };
        } else {
          delete globalThis.__agyTerminalHotState;
        }
      } catch {}
      disposeAllSessionViews();
      teardownPageOverlay();
      sidebarCtrl.dispose();
      styleEl = removeAgyStyle(doc, TERMINAL_STYLE_ATTR, styleEl);
      xtermStyleEl = removeAgyStyle(doc, XTERM_STYLE_ATTR, xtermStyleEl);
    }
  };
}
