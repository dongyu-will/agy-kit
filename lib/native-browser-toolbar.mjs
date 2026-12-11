// Native built-in browser URL bar controls: Device Resolution switcher & Screen Rotation.
import {
  AGY_DEVICE_PRESETS,
  attachAgyAbortSignal,
  buildAgyScrollbarCss,
  buildAgyThemeTokensCss,
  computeAgyViewportFitScale,
  createAgyEl,
  createAgyRafScheduler,
  createAgySvg,
  ensureAgyStyle,
  removeAgyStyle
} from './ui-tokens.mjs';

const BROWSER_TOOLBAR_STYLE_ATTR = 'data-agy-browser-toolbar-style';
const BROWSER_TOOLBAR_ATTR = 'data-agy-browser-toolbar';
const BROWSER_POPOVER_ATTR = 'data-agy-browser-popover';
const URL_BAR_SELECTOR = '[data-testid="browser-url-bar"]';
const URL_INPUT_SELECTOR = '[data-testid="browser-url-input"]';

const ICON_DEVICES = [
  ['path', { d: 'M18 8V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h8' }],
  ['path', { d: 'M10 15v4' }],
  ['path', { d: 'M7 19h5' }],
  ['rect', { x: '15', y: '10', width: '7', height: '11', rx: '1.75' }],
  ['path', { d: 'M18 18h1' }]
];
const ICON_ROTATE = [
  ['path', { d: 'M21 12a9 9 0 1 1-2.64-6.36' }],
  ['path', { d: 'M21 3v6h-6' }]
];

function buildBrowserToolbarStylesheet() {
  return `
${buildAgyThemeTokensCss(`[${BROWSER_TOOLBAR_ATTR}="true"], [${BROWSER_POPOVER_ATTR}="true"]`)}
    [${BROWSER_TOOLBAR_ATTR}="true"] {
      display: inline-flex;
      align-items: center;
      margin-left: 4px;
      flex-shrink: 0;
      -webkit-app-region: no-drag;
      app-region: no-drag;
    }
    [${BROWSER_TOOLBAR_ATTR}="true"] .agy-bt-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 28px;
      height: 28px;
      padding: 0;
      border: 0;
      border-radius: 9999px;
      background: transparent;
      color: var(--muted-foreground, var(--secondary-foreground, inherit));
      cursor: pointer;
      user-select: none;
      transition: background 120ms ease, color 120ms ease;
    }
    [${BROWSER_TOOLBAR_ATTR}="true"] .agy-bt-btn:hover {
      background: var(--secondary, var(--agy-hover));
      color: var(--foreground, inherit);
    }
    [${BROWSER_TOOLBAR_ATTR}="true"] .agy-bt-btn:focus-visible,
    [${BROWSER_POPOVER_ATTR}="true"] button:focus-visible,
    [${BROWSER_POPOVER_ATTR}="true"] input:focus-visible {
      outline: 2px solid var(--agy-accent);
      outline-offset: 2px;
    }

    [${BROWSER_POPOVER_ATTR}="true"] {
      position: fixed;
      z-index: 2147483000;
      width: 308px;
      max-width: calc(100vw - 16px);
      max-height: calc(100vh - 24px);
      padding: 0;
      border-radius: var(--agy-radius-outer);
      border: 1px solid var(--agy-popover-border, var(--agy-border));
      background: var(--agy-popover);
      color: var(--agy-popover-text);
      box-shadow: var(--agy-shadow-popover);
      font-family: var(--agy-font-sans);
      font-size: 12px;
      line-height: 1.45;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      -webkit-font-smoothing: antialiased;
      box-sizing: border-box;
    }
    [${BROWSER_POPOVER_ATTR}="true"] *,
    [${BROWSER_POPOVER_ATTR}="true"] *::before,
    [${BROWSER_POPOVER_ATTR}="true"] *::after {
      box-sizing: border-box;
    }
    [${BROWSER_POPOVER_ATTR}="true"] .agy-bp-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 10px 12px;
      border-bottom: 1px solid var(--agy-hairline);
      flex-shrink: 0;
    }
    [${BROWSER_POPOVER_ATTR}="true"] .agy-bp-body {
      padding: 12px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
${buildAgyScrollbarCss(`[${BROWSER_POPOVER_ATTR}="true"] .agy-bp-body`)}
    [${BROWSER_POPOVER_ATTR}="true"] .agy-bp-title-wrap {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }
    [${BROWSER_POPOVER_ATTR}="true"] .agy-bp-title {
      font-size: 13px;
      font-weight: 600;
      white-space: nowrap;
    }
    [${BROWSER_POPOVER_ATTR}="true"] .agy-bp-badge {
      font-size: 10.5px;
      font-variant-numeric: tabular-nums;
      padding: 1px 6px;
      border-radius: var(--agy-radius-pill);
      background: var(--agy-subtle);
      color: var(--agy-muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    [${BROWSER_POPOVER_ATTR}="true"] .agy-bp-badge.active {
      background: var(--agy-accent-soft);
      color: var(--agy-accent);
      font-weight: 500;
    }
    [${BROWSER_POPOVER_ATTR}="true"] .agy-bp-card {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 9px;
      border-radius: var(--agy-radius-card);
      border: 1px solid var(--agy-hairline);
      background: var(--agy-surface);
      color: var(--agy-card-text);
    }
    [${BROWSER_POPOVER_ATTR}="true"] .agy-bp-seg {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 3px;
      padding: 3px;
      border-radius: var(--agy-radius-card);
      background: var(--agy-subtle);
      border: 1px solid var(--agy-hairline);
    }
    [${BROWSER_POPOVER_ATTR}="true"] .agy-bp-seg-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      height: 24px;
      padding: 0 8px;
      border: 0;
      border-radius: var(--agy-radius-ctrl);
      background: transparent;
      color: var(--agy-muted);
      font-family: inherit;
      font-size: 11px;
      font-weight: 500;
      cursor: pointer;
      transition: background 120ms ease, color 120ms ease;
    }
    [${BROWSER_POPOVER_ATTR}="true"] .agy-bp-seg-btn:hover {
      color: var(--agy-text);
    }
    [${BROWSER_POPOVER_ATTR}="true"] .agy-bp-seg-btn.active {
      background: var(--agy-surface);
      color: var(--agy-text);
      box-shadow: 0 1px 2px rgb(0 0 0 / 0.1), 0 0 0 1px var(--agy-hairline);
    }
    [${BROWSER_POPOVER_ATTR}="true"] .agy-bp-dim-row {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    [${BROWSER_POPOVER_ATTR}="true"] .agy-bp-input {
      flex: 1 1 0;
      min-width: 0;
      height: 27px;
      padding: 0 8px;
      border-radius: var(--agy-radius-ctrl);
      border: 1px solid var(--agy-border);
      background: var(--agy-bg);
      color: inherit;
      font-family: var(--agy-font-mono);
      font-variant-numeric: tabular-nums;
      font-size: 11.5px;
      text-align: center;
    }
    [${BROWSER_POPOVER_ATTR}="true"] .agy-bp-input:focus {
      outline: none;
      border-color: var(--agy-accent);
    }
    [${BROWSER_POPOVER_ATTR}="true"] .agy-bp-x {
      font-size: 11px;
      color: var(--agy-muted);
    }
    [${BROWSER_POPOVER_ATTR}="true"] .agy-bp-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 5px;
    }
    [${BROWSER_POPOVER_ATTR}="true"] .agy-bp-chip {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 2px;
      padding: 6px 9px;
      border-radius: var(--agy-radius-card);
      border: 1px solid var(--agy-hairline);
      background: var(--agy-surface);
      color: var(--agy-card-text);
      font-family: inherit;
      font-size: 11.5px;
      font-weight: 500;
      text-align: left;
      cursor: pointer;
      transition: background 120ms ease, border-color 120ms ease;
    }
    [${BROWSER_POPOVER_ATTR}="true"] .agy-bp-chip:hover {
      background: var(--agy-hover);
      border-color: var(--agy-border);
    }
    [${BROWSER_POPOVER_ATTR}="true"] .agy-bp-chip.active {
      border-color: var(--agy-accent);
      background: var(--agy-accent-soft);
    }
    [${BROWSER_POPOVER_ATTR}="true"] .agy-bp-meta {
      font-size: 10.5px;
      color: var(--agy-muted);
      font-family: var(--agy-font-mono);
      font-variant-numeric: tabular-nums;
      font-weight: 400;
    }
    [${BROWSER_POPOVER_ATTR}="true"] .agy-bp-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      height: 27px;
      padding: 0 9px;
      border-radius: var(--agy-radius-ctrl);
      border: 1px solid var(--agy-border);
      background: var(--agy-subtle);
      color: inherit;
      font-family: inherit;
      font-size: 11px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
      transition: background 120ms ease, filter 120ms ease;
    }
    [${BROWSER_POPOVER_ATTR}="true"] .agy-bp-btn:hover {
      background: var(--agy-hover);
    }
    [${BROWSER_POPOVER_ATTR}="true"] .agy-bp-btn.primary {
      background: var(--agy-accent);
      color: var(--agy-accent-fg);
      border-color: transparent;
    }
    [${BROWSER_POPOVER_ATTR}="true"] .agy-bp-btn.primary:hover {
      background: var(--agy-accent);
      filter: brightness(1.08);
    }
    [${BROWSER_POPOVER_ATTR}="true"] .agy-bp-btn.icon-only {
      width: 27px;
      padding: 0;
      flex-shrink: 0;
    }
    [${BROWSER_POPOVER_ATTR}="true"] .agy-bp-btn.ghost {
      background: transparent;
      border-color: transparent;
      color: var(--agy-muted);
      height: 26px;
      padding: 0 7px;
    }
    [${BROWSER_POPOVER_ATTR}="true"] .agy-bp-btn.ghost:hover {
      background: var(--agy-hover);
      color: var(--agy-text);
    }
    [${BROWSER_POPOVER_ATTR}="true"] .agy-bp-msg {
      font-size: 11px;
      color: var(--agy-muted);
      word-break: break-all;
      min-height: 0;
    }
    [${BROWSER_POPOVER_ATTR}="true"] .agy-bp-msg:empty {
      display: none;
    }
    @media (prefers-reduced-motion: reduce) {
      [${BROWSER_TOOLBAR_ATTR}="true"] *, [${BROWSER_POPOVER_ATTR}="true"] * {
        transition-duration: 0.01ms !important;
      }
    }
  `;
}

export function createBrowserToolbar(doc, opts = {}) {
  if (!doc?.documentElement || !doc?.head) return null;
  const win = doc.defaultView || (typeof globalThis.window !== 'undefined' ? globalThis.window : null);
  const controller = new AbortController();
  const signal = controller.signal;
  if (attachAgyAbortSignal(opts.signal, () => dispose())) {
    controller.abort();
    return { sync() {}, dispose() {}, get mode() { return 'idle'; } };
  }

  const callBridge = typeof opts.callBridge === 'function'
    ? opts.callBridge
    : (async () => ({ ok: false, error: 'Bridge unavailable' }));
  const isEnabled = () => (typeof opts.enabled === 'function' ? Boolean(opts.enabled()) : opts.enabled !== false);

  let disposed = false;
  let styleEl = null;
  let toolbarHost = null;
  let popoverEl = null;
  let triggerBtn = null;
  let observer = null;
  let holeResizeObserver = null;
  let observedHoleEl = null;
  let resizeRefitTimer = null;
  let popoverController = null;
  let renderedGridGroup = '';
  let stateSeq = 0;
  let currentEmulation = null;
  let currentEmulationUrl = '';
  let currentEmulationTargetId = '';
  let explicitOpInFlight = 0;
  let emulationOpQueue = Promise.resolve();
  let dirtyDraft = false;

  const enqueueEmulationOp = fn => {
    const run = emulationOpQueue.then(fn, fn);
    emulationOpQueue = run.then(() => {}, () => {});
    return run;
  };
  let lastNativeViewport = null;
  let activePresetId = '';
  let activeGroup = 'desktop';
  let currentOrientation = 'landscape';
  let lastUrlChecked = '';

  const isSameEmulation = (a, b) => {
    if (a === b) return true;
    if (!a || !b) return false;
    return (
      a.presetId === b.presetId &&
      a.width === b.width &&
      a.height === b.height &&
      a.orientation === b.orientation &&
      a.deviceScaleFactor === b.deviceScaleFactor &&
      a.appliedScale === b.appliedScale &&
      a.colorScheme === b.colorScheme
    );
  };

  const ensureStyle = () => {
    styleEl = ensureAgyStyle(doc, BROWSER_TOOLBAR_STYLE_ATTR, buildBrowserToolbarStylesheet, styleEl);
    return styleEl;
  };

  const removeStyle = () => {
    styleEl = removeAgyStyle(doc, BROWSER_TOOLBAR_STYLE_ATTR, styleEl);
  };

  const getCurrentUrl = () => {
    const bar = doc.querySelector?.(URL_BAR_SELECTOR);
    const input = bar?.querySelector?.(URL_INPUT_SELECTOR);
    return String(input?.value || input?.getAttribute?.('value') || '').trim();
  };

  const makeViewport = (w, h) => {
    const width = Math.round(Number(w || 0));
    const height = Math.round(Number(h || 0));
    return {
      width,
      height,
      orientation: width >= height ? 'landscape' : 'portrait'
    };
  };

  const getBrowserHoleInfo = () => {
    const holes = doc.querySelectorAll?.('[data-browser-hole]') || [];
    let best = null;
    let bestArea = 0;
    for (const node of holes) {
      if (node.getAttribute?.('data-browser-hole') === 'false') continue;
      const rect = node.getBoundingClientRect?.();
      if (!rect) continue;
      const w = Math.floor(Number(rect.width || 0));
      const h = Math.floor(Number(rect.height || 0));
      if (w >= 100 && h >= 100 && w * h > bestArea) {
        bestArea = w * h;
        best = { el: node, width: w, height: h };
      }
    }
    return best;
  };

  const getNativeViewport = () => {
    const hole = getBrowserHoleInfo();
    if (hole) return makeViewport(hole.width, hole.height);
    if (lastNativeViewport?.width > 0 && lastNativeViewport?.height > 0) {
      return makeViewport(lastNativeViewport.width, lastNativeViewport.height);
    }
    const winW = Math.floor(Number(win?.innerWidth || 0));
    const winH = Math.floor(Number(win?.innerHeight || 0));
    return makeViewport(winW >= 100 ? winW : 1280, winH >= 100 ? winH : 800);
  };

  const inferGroupForWidth = width => {
    const w = Number(width || 0);
    if (w >= 1024) return 'desktop';
    if (w >= 600) return 'tablet';
    return 'mobile';
  };

  const measureNativeIconMetrics = bar => {
    const defaults = { btnW: 28, btnH: 28, iconSize: 17, borderRadius: '6px', measured: false };
    if (!bar?.querySelectorAll || typeof win?.getComputedStyle !== 'function') {
      return defaults;
    }
    const buttons = bar.querySelectorAll('button');
    for (const btn of buttons) {
      if (btn.getAttribute?.('data-testid') === 'agy-browser-device-trigger') continue;
      const svg = btn.querySelector?.('svg');
      if (!svg) continue;
      try {
        const bStyle = win.getComputedStyle(btn);
        const sStyle = win.getComputedStyle(svg);
        const rawBW = parseFloat(bStyle?.width);
        const rawBH = parseFloat(bStyle?.height);
        const rawSW = parseFloat(sStyle?.width);
        const rawSH = parseFloat(sStyle?.height);
        const btnW = Number.isFinite(rawBW) && rawBW > 0 ? Math.max(24, Math.min(32, Math.round(rawBW))) : defaults.btnW;
        const btnH = Number.isFinite(rawBH) && rawBH > 0 ? Math.max(24, Math.min(32, Math.round(rawBH))) : defaults.btnH;
        const rawIcon = Number.isFinite(rawSW) && rawSW > 0 ? rawSW : rawSH;
        const iconSize = Number.isFinite(rawIcon) && rawIcon > 0 ? Math.max(15, Math.min(20, Math.round(rawIcon))) : defaults.iconSize;
        const borderRadius = bStyle?.borderRadius && bStyle.borderRadius !== '0px' ? bStyle.borderRadius : defaults.borderRadius;
        return { btnW, btnH, iconSize, borderRadius, measured: true };
      } catch {}
    }
    return defaults;
  };

  const syncPopoverFromEmulation = ({ preserveDraft = false } = {}) => {
    if (!popoverEl) return;
    const wInput = popoverEl.querySelector?.('[data-testid="agy-browser-input-w"]');
    const hInput = popoverEl.querySelector?.('[data-testid="agy-browser-input-h"]');
    const badgeEl = popoverEl.querySelector?.('[data-testid="agy-browser-popover-badge"]');
    const activeEl = doc.activeElement;
    const editingInputs = Boolean(activeEl && (activeEl === wInput || activeEl === hInput));
    const keepDraftInputs = editingInputs || (preserveDraft && dirtyDraft);

    if (currentEmulation) {
      currentOrientation = currentEmulation.orientation || (currentEmulation.width > currentEmulation.height ? 'landscape' : 'portrait');
      if (!keepDraftInputs) {
        if (wInput) wInput.value = String(currentEmulation.width);
        if (hInput) hInput.value = String(currentEmulation.height);
      }
      if (badgeEl) {
        const orientText = currentOrientation === 'landscape' ? '横屏' : '竖屏';
        const hasScale = Number.isFinite(currentEmulation.appliedScale) &&
          currentEmulation.appliedScale > 0 &&
          currentEmulation.appliedScale !== 1;
        const scaleText = hasScale ? ` · ${Math.round(currentEmulation.appliedScale * 100)}%` : '';
        badgeEl.textContent = `${currentEmulation.width}×${currentEmulation.height} · ${orientText}${scaleText}`;
        badgeEl.classList?.add?.('active');
      }
    } else {
      const nv = getNativeViewport();
      currentOrientation = nv.orientation;
      if (!keepDraftInputs) {
        if (wInput) wInput.value = String(nv.width);
        if (hInput) hInput.value = String(nv.height);
      }
      if (badgeEl) {
        badgeEl.textContent = `原生 ${nv.width}×${nv.height}`;
        badgeEl.classList?.remove?.('active');
      }
    }
    updateOrientationButton();
    updatePresetGrid();
  };

  const updateToolbarState = ({ preserveDraft = false } = {}) => {
    if (triggerBtn) {
      const hasScale = Boolean(
        currentEmulation &&
        Number.isFinite(currentEmulation.appliedScale) &&
        currentEmulation.appliedScale > 0 &&
        currentEmulation.appliedScale !== 1
      );
      const scaleText = hasScale ? ` · ${Math.round(currentEmulation.appliedScale * 100)}%` : '';
      const desc = currentEmulation
        ? `当前模拟: ${currentEmulation.label || ''} (${currentEmulation.width}×${currentEmulation.height} · ${currentEmulation.orientation === 'landscape' ? '横屏' : '竖屏'} @${currentEmulation.deviceScaleFactor}x${scaleText})`
        : '设备分辨率模拟 / 屏幕方向';
      triggerBtn.title = desc;
      triggerBtn.setAttribute?.('aria-label', desc);
    }
    syncPopoverFromEmulation({ preserveDraft });
  };

  const clearResizeRefitTimer = () => {
    if (resizeRefitTimer !== null) {
      clearTimeout(resizeRefitTimer);
      resizeRefitTimer = null;
    }
  };

  const disconnectHoleObserver = () => {
    holeResizeObserver?.disconnect?.();
    holeResizeObserver = null;
    observedHoleEl = null;
  };

  const closePopover = () => {
    if (popoverController) {
      popoverController.abort();
      popoverController = null;
    }
    renderedGridGroup = '';
    if (popoverEl) {
      popoverEl.remove?.();
      popoverEl = null;
    }
    const stale = doc.querySelectorAll?.(`[${BROWSER_POPOVER_ATTR}]`) || [];
    for (const node of stale) node.remove?.();
  };

  const removeToolbar = () => {
    clearResizeRefitTimer();
    disconnectHoleObserver();
    closePopover();
    if (toolbarHost) {
      toolbarHost.remove?.();
      toolbarHost = null;
    }
    triggerBtn = null;
    const stale = doc.querySelectorAll?.(`[${BROWSER_TOOLBAR_ATTR}]`) || [];
    for (const node of stale) node.remove?.();
  };

  const updateOrientationButton = () => {
    if (!popoverEl) return;
    const btn = popoverEl.querySelector?.('[data-testid="agy-browser-orient-toggle"]');
    if (!btn) return;
    const isLandscape = currentOrientation === 'landscape';
    const desc = isLandscape ? '当前横屏，点击切换为竖屏' : '当前竖屏，点击切换为横屏';
    btn.setAttribute?.('data-orientation', currentOrientation);
    btn.title = desc;
    btn.setAttribute?.('aria-label', desc);
  };

  const updatePresetGrid = () => {
    if (!popoverEl) return;
    const groupTabs = popoverEl.querySelectorAll?.('[data-preset-group]') || [];
    for (const tab of groupTabs) {
      tab.classList?.toggle?.('active', tab.getAttribute?.('data-preset-group') === activeGroup);
    }
    const grid = popoverEl.querySelector?.('[data-testid="agy-browser-preset-grid"]');
    if (!grid) return;
    const curId = dirtyDraft ? activePresetId : (currentEmulation?.presetId || activePresetId);
    if (renderedGridGroup === activeGroup && grid.children?.length > 0) {
      for (const chip of grid.children) {
        chip.classList?.toggle?.('active', chip.getAttribute?.('data-preset-id') === curId);
      }
      return;
    }
    while (grid.children?.length) {
      grid.children[0].remove?.();
    }
    renderedGridGroup = activeGroup;
    const chipSignal = popoverController?.signal || signal;
    for (const p of AGY_DEVICE_PRESETS.filter(item => item.group === activeGroup)) {
      const chip = createAgyEl('button', {
        doc,
        type: 'button',
        cls: `agy-bp-chip${curId === p.id ? ' active' : ''}`,
        attrs: { 'data-preset-id': p.id },
        signal: chipSignal,
        on: {
          click: () => {
            dirtyDraft = false;
            activePresetId = p.id;
            currentOrientation = p.width > p.height ? 'landscape' : 'portrait';
            const wInput = popoverEl?.querySelector?.('[data-testid="agy-browser-input-w"]');
            const hInput = popoverEl?.querySelector?.('[data-testid="agy-browser-input-h"]');
            if (wInput) wInput.value = String(p.width);
            if (hInput) hInput.value = String(p.height);
            void applyFromPopover({ presetId: p.id, orientation: currentOrientation });
          }
        }
      },
        createAgyEl('span', { doc, text: p.label }),
        createAgyEl('span', { doc, cls: 'agy-bp-meta', text: `${p.width}×${p.height}` })
      );
      grid.appendChild(chip);
    }
  };

  const setPopoverMsg = text => {
    if (!popoverEl) return;
    const el = popoverEl.querySelector?.('[data-testid="agy-browser-popover-msg"]');
    if (el) el.textContent = text || '';
  };

  const applyFromPopover = async ({ presetId = '', orientation } = {}) => {
    clearResizeRefitTimer();
    const wInput = popoverEl?.querySelector?.('[data-testid="agy-browser-input-w"]');
    const hInput = popoverEl?.querySelector?.('[data-testid="agy-browser-input-h"]');

    const url = getCurrentUrl();
    const width = Number(wInput?.value || currentEmulation?.width || 393);
    const height = Number(hInput?.value || currentEmulation?.height || 852);
    const preset = presetId ? AGY_DEVICE_PRESETS.find(p => p.id === presetId) : null;
    const isSmall = Math.min(width, height) <= 1024;
    const deviceScaleFactor = preset
      ? preset.deviceScaleFactor
      : (currentEmulation?.deviceScaleFactor || (isSmall ? 2 : 1));
    const uaMode = preset ? preset.uaMode : (isSmall ? 'ios' : 'desktop');
    const mobile = preset ? preset.mobile : isSmall;
    const touch = false;
    const hole = getBrowserHoleInfo();

    dirtyDraft = false;
    const reqSeq = ++stateSeq;
    explicitOpInFlight += 1;
    setPopoverMsg('正在应用分辨率…');
    let res;
    try {
      res = await enqueueEmulationOp(() => {
        if (disposed || reqSeq !== stateSeq) return { ok: false, superseded: true };
        return callBridge('emulation.apply', {
          url,
          presetId,
          orientation: orientation || currentOrientation,
          width,
          height,
          deviceScaleFactor,
          scale: 'auto',
          uaMode,
          colorScheme: 'auto',
          mobile,
          touch,
          ...(hole ? { containerWidth: hole.width, containerHeight: hole.height } : {})
        });
      }).catch(err => ({ ok: false, error: err?.message || String(err) }));
    } finally {
      explicitOpInFlight = Math.max(0, explicitOpInFlight - 1);
    }

    if (disposed || reqSeq !== stateSeq) return;
    if (res?.ok && res.emulation) {
      currentEmulation = res.emulation;
      currentEmulationUrl = url;
      currentEmulationTargetId = String(res.targetId || res.target?.id || '');
      activePresetId = res.emulation.presetId || '';
      updateToolbarState();
      const hasScale = Number.isFinite(res.emulation.appliedScale) &&
        res.emulation.appliedScale > 0 &&
        res.emulation.appliedScale !== 1;
      const scaleNote = hasScale ? `（自适应 ${Math.round(res.emulation.appliedScale * 100)}%）` : '';
      setPopoverMsg(`已应用 ${res.emulation.width}×${res.emulation.height}${scaleNote}`);
      scheduleRefitIfNeeded();
    } else {
      setPopoverMsg(res?.error || '应用失败');
    }
  };

  const clearEmulation = async () => {
    clearResizeRefitTimer();
    dirtyDraft = false;
    const reqSeq = ++stateSeq;
    const url = getCurrentUrl();
    explicitOpInFlight += 1;
    let res;
    try {
      res = await enqueueEmulationOp(() => {
        if (disposed || reqSeq !== stateSeq) return { ok: false, superseded: true };
        return callBridge('emulation.clear', { url });
      }).catch(err => ({ ok: false, error: err?.message || String(err) }));
    } finally {
      explicitOpInFlight = Math.max(0, explicitOpInFlight - 1);
    }
    if (disposed || reqSeq !== stateSeq) return;
    if (res?.ok) {
      currentEmulation = null;
      currentEmulationUrl = '';
      currentEmulationTargetId = '';
      activePresetId = '';
      activeGroup = inferGroupForWidth(getNativeViewport().width);
      updateToolbarState();
      setPopoverMsg('已恢复默认视口');
    } else {
      setPopoverMsg(res?.error || '恢复默认失败');
    }
  };

  const positionPopover = () => {
    if (!popoverEl || !triggerBtn || !popoverEl.style) return;
    const rect = triggerBtn.getBoundingClientRect?.() || { left: 16, bottom: 48, right: 100 };
    const vw = Number(win?.innerWidth || 1024);
    const popWidth = 308;
    const left = Math.max(8, Math.min(vw - popWidth - 8, Math.round((rect.right || rect.left) - popWidth)));
    const top = Math.max(8, Math.round((rect.bottom || 40) + 6));
    popoverEl.style.left = `${left}px`;
    popoverEl.style.top = `${top}px`;
  };

  const refreshEmulationStatus = (url, { updateGroup = false } = {}) => {
    const reqSeq = ++stateSeq;
    void callBridge('emulation.status', { url }).then(res => {
      const alive = updateGroup ? Boolean(popoverEl) : Boolean(toolbarHost?.isConnected);
      if (disposed || !alive || reqSeq !== stateSeq) return;
      const prevNv = lastNativeViewport;
      if (res?.nativeViewport) lastNativeViewport = res.nativeViewport;
      const nvChanged = Boolean(
        res?.nativeViewport &&
        (prevNv?.width !== res.nativeViewport.width || prevNv?.height !== res.nativeViewport.height)
      );
      if (res?.ok) {
        const nextEmulation = res.emulation || null;
        currentEmulationUrl = nextEmulation ? url : '';
        currentEmulationTargetId = nextEmulation ? String(res.targetId || res.target?.id || '') : '';
        const changed = !isSameEmulation(currentEmulation, nextEmulation);
        if (changed) {
          currentEmulation = nextEmulation;
          activePresetId = nextEmulation?.presetId || '';
          if (updateGroup) {
            const matched = activePresetId ? AGY_DEVICE_PRESETS.find(p => p.id === activePresetId) : null;
            activeGroup = matched
              ? matched.group
              : inferGroupForWidth(nextEmulation ? nextEmulation.width : getNativeViewport().width);
          }
          updateToolbarState();
          if (nextEmulation) scheduleRefitIfNeeded();
          return;
        }
      }
      if (nvChanged && (!updateGroup || !currentEmulation)) {
        updateToolbarState();
      }
    }).catch(() => {});
  };

  const openPopover = (initialMsg = '') => {
    if (disposed || !isEnabled()) return;
    closePopover();
    ensureStyle();
    popoverController = new AbortController();
    const popSignal = popoverController.signal;

    const nv = getNativeViewport();
    if (currentEmulation?.presetId) {
      const matched = AGY_DEVICE_PRESETS.find(p => p.id === currentEmulation.presetId);
      activeGroup = matched ? matched.group : inferGroupForWidth(currentEmulation.width);
    } else if (currentEmulation) {
      activeGroup = inferGroupForWidth(currentEmulation.width);
    } else {
      activeGroup = inferGroupForWidth(nv.width);
    }

    dirtyDraft = false;
    const initialViewport = currentEmulation || nv;
    const onDimInput = () => { dirtyDraft = true; activePresetId = ''; updatePresetGrid(); };
    const wInput = createAgyEl('input', {
      doc,
      type: 'number',
      cls: 'agy-bp-input',
      value: String(initialViewport.width),
      attrs: { 'data-testid': 'agy-browser-input-w', min: '200', max: '3840' },
      signal: popSignal,
      on: { input: onDimInput }
    });
    const hInput = createAgyEl('input', {
      doc,
      type: 'number',
      cls: 'agy-bp-input',
      value: String(initialViewport.height),
      attrs: { 'data-testid': 'agy-browser-input-h', min: '200', max: '2160' },
      signal: popSignal,
      on: { input: onDimInput }
    });

    const toggleOrientation = () => {
      const nextOrient = currentOrientation === 'landscape' ? 'portrait' : 'landscape';
      currentOrientation = nextOrient;
      const curW = Number(wInput.value || initialViewport.width);
      const curH = Number(hInput.value || initialViewport.height);
      if ((nextOrient === 'landscape' && curW < curH) || (nextOrient === 'portrait' && curW > curH)) {
        wInput.value = String(curH);
        hInput.value = String(curW);
      }
      updateOrientationButton();
      updatePresetGrid();
      void applyFromPopover({ presetId: activePresetId, orientation: nextOrient });
    };

    const pop = createAgyEl('div', {
      doc,
      attrs: {
        [BROWSER_POPOVER_ATTR]: 'true',
        'data-browser-occluder': 'true',
        'data-testid': 'agy-browser-device-popover'
      }
    },
      createAgyEl('div', { doc, cls: 'agy-bp-head' },
        createAgyEl('div', { doc, cls: 'agy-bp-title-wrap' },
          createAgySvg(16, ICON_DEVICES, { strokeWidth: 1.6, className: 'pointer-events-none shrink-0', doc }),
          createAgyEl('span', { doc, cls: 'agy-bp-title', text: '设备分辨率' }),
          createAgyEl('span', { doc, cls: 'agy-bp-badge', attrs: { 'data-testid': 'agy-browser-popover-badge' }, text: '原生视口' })
        ),
        createAgyEl('button', {
          doc,
          type: 'button',
          cls: 'agy-bp-btn ghost',
          attrs: { 'data-testid': 'agy-browser-popover-reset' },
          text: '恢复默认',
          signal: popSignal,
          on: { click: () => { void clearEmulation(); } }
        })
      ),
      createAgyEl('div', { doc, cls: 'agy-bp-body' },
        createAgyEl('div', { doc, cls: 'agy-bp-card' },
          createAgyEl('div', { doc, cls: 'agy-bp-dim-row' },
            wInput,
            createAgyEl('span', { doc, cls: 'agy-bp-x', text: '×' }),
            hInput,
            createAgyEl('button', {
              doc,
              type: 'button',
              cls: 'agy-bp-btn icon-only',
              attrs: { 'data-testid': 'agy-browser-orient-toggle' },
              signal: popSignal,
              on: { click: toggleOrientation }
            }, createAgySvg(14, ICON_ROTATE, { strokeWidth: 1.7, className: 'pointer-events-none shrink-0', doc })),
            createAgyEl('button', {
              doc,
              type: 'button',
              cls: 'agy-bp-btn primary',
              text: '应用',
              signal: popSignal,
              on: { click: () => { void applyFromPopover({ presetId: activePresetId, orientation: currentOrientation }); } }
            })
          )
        ),
        createAgyEl('div', { doc, cls: 'agy-bp-seg' },
          ...[['mobile', '手机'], ['tablet', '平板'], ['desktop', '桌面']].map(([key, label]) =>
            createAgyEl('button', {
              doc,
              type: 'button',
              cls: 'agy-bp-seg-btn',
              attrs: { 'data-preset-group': key },
              text: label,
              signal: popSignal,
              on: { click: () => { activeGroup = key; updatePresetGrid(); } }
            })
          )
        ),
        createAgyEl('div', { doc, cls: 'agy-bp-grid', attrs: { 'data-testid': 'agy-browser-preset-grid' } }),
        createAgyEl('div', { doc, cls: 'agy-bp-msg', attrs: { 'data-testid': 'agy-browser-popover-msg' }, text: initialMsg || '' })
      )
    );

    doc.body.appendChild(pop);
    popoverEl = pop;
    positionPopover();
    syncPopoverFromEmulation();
    refreshEmulationStatus(getCurrentUrl(), { updateGroup: true });
  };

  const mountToolbar = bar => {
    if (toolbarHost && toolbarHost.isConnected && toolbarHost.parentElement === bar) {
      return;
    }
    removeToolbar();
    ensureStyle();

    const metrics = measureNativeIconMetrics(bar);
    const devBtn = createAgyEl('button', {
      doc,
      type: 'button',
      cls: 'agy-button agy-button-icon agy-bt-btn inline-flex items-center justify-center rounded-md bg-transparent text-secondary-foreground hover:text-foreground hover:bg-secondary transition-colors cursor-pointer select-none outline-none',
      style: metrics.measured
        ? { width: `${metrics.btnW}px`, height: `${metrics.btnH}px`, borderRadius: metrics.borderRadius }
        : null,
      attrs: { 'data-testid': 'agy-browser-device-trigger', 'aria-label': '设备分辨率模拟 / 屏幕方向' },
      signal,
      on: {
        click: () => {
          if (popoverEl) closePopover();
          else openPopover();
        }
      }
    }, createAgySvg(metrics.iconSize, ICON_DEVICES, { strokeWidth: 1.5, className: 'pointer-events-none shrink-0', doc }));

    const host = createAgyEl('div', { doc, attrs: { [BROWSER_TOOLBAR_ATTR]: 'true' } }, devBtn);
    bar.appendChild(host);

    toolbarHost = host;
    triggerBtn = devBtn;
    updateToolbarState();
  };

  const scheduleRefitIfNeeded = () => {
    if (disposed || !isEnabled() || !toolbarHost?.isConnected) return;
    if (popoverEl && !currentEmulation) {
      syncPopoverFromEmulation({ preserveDraft: true });
    }
    if (explicitOpInFlight > 0) return;
    if (!currentEmulation || currentEmulation.scale !== 'auto') return;
    const targetUrl = currentEmulationUrl;
    if (!targetUrl || getCurrentUrl() !== targetUrl) return;
    const hole = getBrowserHoleInfo();
    if (!hole) return;
    const nextScale = computeAgyViewportFitScale(currentEmulation.width, currentEmulation.height, hole);
    if (nextScale === currentEmulation.appliedScale) return;

    clearResizeRefitTimer();
    resizeRefitTimer = setTimeout(() => {
      resizeRefitTimer = null;
      if (disposed || !isEnabled() || !toolbarHost?.isConnected) return;
      if (explicitOpInFlight > 0) return;
      if (!currentEmulation || currentEmulation.scale !== 'auto') return;
      if (!currentEmulationUrl || currentEmulationUrl !== targetUrl || getCurrentUrl() !== targetUrl) return;
      const latestHole = getBrowserHoleInfo();
      if (!latestHole) return;
      const latestScale = computeAgyViewportFitScale(currentEmulation.width, currentEmulation.height, latestHole);
      if (latestScale === currentEmulation.appliedScale) return;

      const reqSeq = ++stateSeq;
      const targetId = currentEmulationTargetId;
      void enqueueEmulationOp(() => {
        if (disposed || reqSeq !== stateSeq || !isEnabled() || !toolbarHost?.isConnected) return null;
        if (explicitOpInFlight > 0 || !currentEmulation || currentEmulation.scale !== 'auto') return null;
        if (!currentEmulationUrl || currentEmulationUrl !== targetUrl || getCurrentUrl() !== targetUrl) return null;
        if (targetId && currentEmulationTargetId !== targetId) return null;
        return callBridge('emulation.apply', {
          url: targetUrl,
          ...(targetId ? { targetId, strictTarget: true } : {}),
          presetId: currentEmulation.presetId || '',
          orientation: currentEmulation.orientation,
          width: currentEmulation.width,
          height: currentEmulation.height,
          deviceScaleFactor: currentEmulation.deviceScaleFactor,
          scale: 'auto',
          uaMode: currentEmulation.uaMode,
          colorScheme: currentEmulation.colorScheme || 'auto',
          mobile: currentEmulation.mobile,
          touch: Boolean(currentEmulation.touch),
          containerWidth: latestHole.width,
          containerHeight: latestHole.height
        });
      }).then(res => {
        if (!res || disposed || reqSeq !== stateSeq || !isEnabled() || !toolbarHost?.isConnected) return;
        if (getCurrentUrl() !== targetUrl) return;
        if (targetId && currentEmulationTargetId !== targetId) return;
        if (res?.ok && res.emulation) {
          currentEmulation = res.emulation;
          currentEmulationUrl = targetUrl;
          currentEmulationTargetId = String(res.targetId || res.target?.id || targetId || '');
          if (!dirtyDraft) {
            activePresetId = res.emulation.presetId || '';
          }
          updateToolbarState({ preserveDraft: true });
          scheduleRefitIfNeeded();
        }
      }).catch(() => {});
    }, 120);
    resizeRefitTimer?.unref?.();
  };

  const syncHoleObserver = () => {
    if (typeof globalThis.ResizeObserver !== 'function') return;
    const holeEl = getBrowserHoleInfo()?.el || null;
    if (holeEl === observedHoleEl) return;
    disconnectHoleObserver();
    observedHoleEl = holeEl;
    if (holeEl) {
      holeResizeObserver = new globalThis.ResizeObserver(() => scheduleRefitIfNeeded());
      holeResizeObserver.observe(holeEl);
    }
  };

  const sync = () => {
    if (disposed) return;
    if (!isEnabled()) {
      currentEmulation = null;
      currentEmulationUrl = '';
      currentEmulationTargetId = '';
      dirtyDraft = false;
      removeToolbar();
      removeStyle();
      return;
    }
    const bar = doc.querySelector?.(URL_BAR_SELECTOR);
    if (!bar) {
      currentEmulationUrl = '';
      currentEmulationTargetId = '';
      removeToolbar();
      return;
    }
    const curUrl = getCurrentUrl();
    const urlChanged = curUrl !== lastUrlChecked;
    const needsStatusSync = !toolbarHost || !toolbarHost.isConnected || toolbarHost.parentElement !== bar || urlChanged;
    if (urlChanged) {
      clearResizeRefitTimer();
      currentEmulationUrl = '';
      currentEmulationTargetId = '';
      dirtyDraft = false;
    }
    mountToolbar(bar);
    syncHoleObserver();
    if (needsStatusSync) {
      lastUrlChecked = curUrl;
      refreshEmulationStatus(curUrl);
    }
    if (popoverEl) positionPopover();
  };

  const scheduler = createAgyRafScheduler(() => { if (!disposed) sync(); }, { win });
  const scheduleSync = () => {
    if (!disposed) scheduler.schedule();
  };

  doc.addEventListener?.('pointerdown', event => {
    if (disposed || !popoverEl) return;
    const t = event?.target;
    if (t && (popoverEl.contains?.(t) || toolbarHost?.contains?.(t))) return;
    closePopover();
  }, { capture: true, passive: true, signal });

  doc.addEventListener?.('keydown', event => {
    if (disposed || !popoverEl || event?.key !== 'Escape') return;
    closePopover();
  }, { capture: true, signal });

  win?.addEventListener?.('resize', () => {
    if (popoverEl) positionPopover();
    scheduleRefitIfNeeded();
  }, { signal });

  if (typeof globalThis.MutationObserver === 'function' && doc.body) {
    const getTargetEl = target => (typeof target?.closest === 'function' ? target : target?.parentElement || null);
    observer = new globalThis.MutationObserver(mutations => {
      if (toolbarHost) {
        if (!toolbarHost.isConnected) {
          scheduleSync();
        }
        return;
      }
      let lastTarget = null;
      let lastIgnored = false;
      for (const m of mutations) {
        const targetEl = getTargetEl(m.target);
        if (targetEl === lastTarget) {
          if (lastIgnored) continue;
        } else {
          lastTarget = targetEl;
          lastIgnored = Boolean(
            targetEl?.closest?.(
              `[${BROWSER_POPOVER_ATTR}], [${BROWSER_TOOLBAR_ATTR}], [data-main-content-body], [role="navigation"], [data-agy-terminal-page], [data-agy-control-page]`
            )
          );
          if (lastIgnored) continue;
        }
        for (const node of m.addedNodes || []) {
          if (node?.nodeType === 1 && (node.matches?.(URL_BAR_SELECTOR) || node.querySelector?.(URL_BAR_SELECTOR))) {
            scheduleSync();
            return;
          }
        }
      }
    });
    observer.observe(doc.body, { childList: true, subtree: true });
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    scheduler.cancel();
    clearResizeRefitTimer();
    disconnectHoleObserver();
    observer?.disconnect?.();
    observer = null;
    controller.abort();
    removeToolbar();
    removeStyle();
    currentEmulation = null;
  }

  sync();
  return {
    sync,
    dispose,
    get mode() {
      if (!toolbarHost || !toolbarHost.isConnected) return 'idle';
      return currentEmulation ? 'emulating' : 'mounted';
    }
  };
}
