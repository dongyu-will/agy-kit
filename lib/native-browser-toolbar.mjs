// Native built-in browser URL bar controls: Device Resolution switcher & Screen Rotation.
import { buildAgyScrollbarCss, buildAgyThemeTokensCss } from './ui-tokens.mjs';

export const BROWSER_TOOLBAR_PRESETS = Object.freeze([
  Object.freeze({ id: 'iphone-se', group: 'mobile', label: 'iPhone SE', width: 375, height: 667, deviceScaleFactor: 2, mobile: true, touch: true, uaMode: 'ios' }),
  Object.freeze({ id: 'iphone-15-pro', group: 'mobile', label: 'iPhone 15 Pro', width: 393, height: 852, deviceScaleFactor: 3, mobile: true, touch: true, uaMode: 'ios' }),
  Object.freeze({ id: 'iphone-15-pro-max', group: 'mobile', label: 'iPhone 15 Pro Max', width: 430, height: 932, deviceScaleFactor: 3, mobile: true, touch: true, uaMode: 'ios' }),
  Object.freeze({ id: 'pixel-8', group: 'mobile', label: 'Pixel 8', width: 412, height: 915, deviceScaleFactor: 3, mobile: true, touch: true, uaMode: 'android' }),
  Object.freeze({ id: 'galaxy-s24', group: 'mobile', label: 'Galaxy S24', width: 360, height: 780, deviceScaleFactor: 3, mobile: true, touch: true, uaMode: 'android' }),
  Object.freeze({ id: 'ipad-mini', group: 'tablet', label: 'iPad Mini', width: 768, height: 1024, deviceScaleFactor: 2, mobile: true, touch: true, uaMode: 'ipad' }),
  Object.freeze({ id: 'ipad-air', group: 'tablet', label: 'iPad Air', width: 820, height: 1180, deviceScaleFactor: 2, mobile: true, touch: true, uaMode: 'ipad' }),
  Object.freeze({ id: 'ipad-pro', group: 'tablet', label: 'iPad Pro', width: 1024, height: 1366, deviceScaleFactor: 2, mobile: true, touch: true, uaMode: 'ipad' }),
  Object.freeze({ id: 'laptop-1280', group: 'desktop', label: 'Laptop 1280', width: 1280, height: 800, deviceScaleFactor: 2, mobile: false, touch: false, uaMode: 'desktop' }),
  Object.freeze({ id: 'desktop-1440', group: 'desktop', label: 'Desktop 1440', width: 1440, height: 900, deviceScaleFactor: 2, mobile: false, touch: false, uaMode: 'desktop' }),
  Object.freeze({ id: 'desktop-1920', group: 'desktop', label: 'Full HD 1920', width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false, touch: false, uaMode: 'desktop' })
]);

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

function createSvgIcon(doc, size, shapes, strokeWidth = 1.5) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = typeof doc.createElementNS === 'function' ? doc.createElementNS(ns, 'svg') : doc.createElement('svg');
  svg.setAttribute?.('xmlns', ns);
  svg.setAttribute?.('width', String(size));
  svg.setAttribute?.('height', String(size));
  svg.setAttribute?.('viewBox', '0 0 24 24');
  svg.setAttribute?.('fill', 'none');
  svg.setAttribute?.('stroke', 'currentColor');
  svg.setAttribute?.('stroke-width', String(strokeWidth));
  svg.setAttribute?.('stroke-linecap', 'round');
  svg.setAttribute?.('stroke-linejoin', 'round');
  svg.setAttribute?.('aria-hidden', 'true');
  svg.setAttribute?.('class', 'pointer-events-none shrink-0');
  for (const [tag, attrs] of shapes) {
    const node = typeof doc.createElementNS === 'function' ? doc.createElementNS(ns, tag) : doc.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      node.setAttribute?.(k, v);
    }
    svg.appendChild?.(node);
  }
  return svg;
}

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
  if (opts.signal) {
    if (opts.signal.aborted) {
      controller.abort();
      return { sync() {}, dispose() {}, get mode() { return 'idle'; } };
    }
    opts.signal.addEventListener('abort', () => dispose(), { once: true });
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
  let syncRaf = null;
  let popoverController = null;
  let renderedGridGroup = '';
  let stateSeq = 0;
  let currentEmulation = null;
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
      a.colorScheme === b.colorScheme
    );
  };

  const ensureStyle = () => {
    if (styleEl && styleEl.isConnected) return styleEl;
    const existing = doc.querySelector?.(`style[${BROWSER_TOOLBAR_STYLE_ATTR}]`);
    if (existing) {
      styleEl = existing;
      return styleEl;
    }
    styleEl = doc.createElement('style');
    styleEl.setAttribute(BROWSER_TOOLBAR_STYLE_ATTR, '');
    styleEl.textContent = buildBrowserToolbarStylesheet();
    doc.head.appendChild(styleEl);
    return styleEl;
  };

  const removeStyle = () => {
    if (styleEl) {
      styleEl.remove?.();
      styleEl = null;
    }
    const leftovers = doc.querySelectorAll?.(`style[${BROWSER_TOOLBAR_STYLE_ATTR}]`) || [];
    for (const node of leftovers) node.remove?.();
  };

  const getCurrentUrl = () => {
    const bar = doc.querySelector?.(URL_BAR_SELECTOR);
    const input = bar?.querySelector?.(URL_INPUT_SELECTOR);
    return String(input?.value || input?.getAttribute?.('value') || '').trim();
  };

  const getNativeViewport = () => {
    const holes = doc.querySelectorAll?.('[data-browser-hole]') || [];
    let bestRect = null;
    let bestArea = 0;
    for (const node of holes) {
      if (node.getAttribute?.('data-browser-hole') === 'false') continue;
      const rect = node.getBoundingClientRect?.();
      if (!rect) continue;
      const w = Math.round(Number(rect.width || 0));
      const h = Math.round(Number(rect.height || 0));
      if (w >= 100 && h >= 100 && w * h > bestArea) {
        bestArea = w * h;
        bestRect = { width: w, height: h };
      }
    }
    if (bestRect) {
      return {
        ...bestRect,
        orientation: bestRect.width >= bestRect.height ? 'landscape' : 'portrait'
      };
    }
    if (lastNativeViewport?.width > 0 && lastNativeViewport?.height > 0) {
      const w = Math.round(lastNativeViewport.width);
      const h = Math.round(lastNativeViewport.height);
      return {
        width: w,
        height: h,
        orientation: w >= h ? 'landscape' : 'portrait'
      };
    }
    const winW = Math.round(Number(win?.innerWidth || 0));
    const winH = Math.round(Number(win?.innerHeight || 0));
    const width = winW >= 100 ? winW : 1280;
    const height = winH >= 100 ? winH : 800;
    return {
      width,
      height,
      orientation: width >= height ? 'landscape' : 'portrait'
    };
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

  const syncPopoverFromEmulation = () => {
    if (!popoverEl) return;
    const wInput = popoverEl.querySelector?.('[data-testid="agy-browser-input-w"]');
    const hInput = popoverEl.querySelector?.('[data-testid="agy-browser-input-h"]');
    const badgeEl = popoverEl.querySelector?.('[data-testid="agy-browser-popover-badge"]');
    const activeEl = doc.activeElement;
    const editingInputs = Boolean(activeEl && (activeEl === wInput || activeEl === hInput));

    if (currentEmulation) {
      currentOrientation = currentEmulation.orientation || (currentEmulation.width > currentEmulation.height ? 'landscape' : 'portrait');
      if (!editingInputs) {
        if (wInput) wInput.value = String(currentEmulation.width);
        if (hInput) hInput.value = String(currentEmulation.height);
      }
      if (badgeEl) {
        const orientText = currentOrientation === 'landscape' ? '横屏' : '竖屏';
        badgeEl.textContent = `${currentEmulation.width}×${currentEmulation.height} · ${orientText}`;
        badgeEl.classList?.add?.('active');
      }
    } else {
      const nv = getNativeViewport();
      currentOrientation = nv.orientation;
      if (!editingInputs) {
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

  const updateToolbarState = () => {
    if (triggerBtn) {
      const desc = currentEmulation
        ? `当前模拟: ${currentEmulation.label || ''} (${currentEmulation.width}×${currentEmulation.height} · ${currentEmulation.orientation === 'landscape' ? '横屏' : '竖屏'} @${currentEmulation.deviceScaleFactor}x)`
        : '设备分辨率模拟 / 屏幕方向';
      triggerBtn.title = desc;
      triggerBtn.setAttribute?.('aria-label', desc);
    }
    syncPopoverFromEmulation();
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
    const curId = currentEmulation?.presetId || activePresetId;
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
    for (const p of BROWSER_TOOLBAR_PRESETS.filter(item => item.group === activeGroup)) {
      const chip = doc.createElement('button');
      chip.type = 'button';
      chip.className = 'agy-bp-chip' + (curId === p.id ? ' active' : '');
      chip.setAttribute('data-preset-id', p.id);
      const nameEl = doc.createElement('span');
      nameEl.textContent = p.label;
      const metaEl = doc.createElement('span');
      metaEl.className = 'agy-bp-meta';
      metaEl.textContent = `${p.width}×${p.height}`;
      chip.appendChild(nameEl);
      chip.appendChild(metaEl);
      chip.addEventListener('click', () => {
        activePresetId = p.id;
        currentOrientation = p.width > p.height ? 'landscape' : 'portrait';
        const wInput = popoverEl?.querySelector?.('[data-testid="agy-browser-input-w"]');
        const hInput = popoverEl?.querySelector?.('[data-testid="agy-browser-input-h"]');
        if (wInput) wInput.value = String(p.width);
        if (hInput) hInput.value = String(p.height);
        void applyFromPopover({ presetId: p.id, orientation: currentOrientation });
      }, { signal: chipSignal });
      grid.appendChild(chip);
    }
  };

  const setPopoverMsg = text => {
    if (!popoverEl) return;
    const el = popoverEl.querySelector?.('[data-testid="agy-browser-popover-msg"]');
    if (el) el.textContent = text || '';
  };

  const applyFromPopover = async ({ presetId = '', orientation } = {}) => {
    const wInput = popoverEl?.querySelector?.('[data-testid="agy-browser-input-w"]');
    const hInput = popoverEl?.querySelector?.('[data-testid="agy-browser-input-h"]');

    const url = getCurrentUrl();
    const width = Number(wInput?.value || currentEmulation?.width || 393);
    const height = Number(hInput?.value || currentEmulation?.height || 852);
    const preset = presetId ? BROWSER_TOOLBAR_PRESETS.find(p => p.id === presetId) : null;
    const isSmall = Math.min(width, height) <= 1024;
    const deviceScaleFactor = preset
      ? preset.deviceScaleFactor
      : (currentEmulation?.deviceScaleFactor || (isSmall ? 2 : 1));
    const uaMode = preset ? preset.uaMode : (isSmall ? 'ios' : 'desktop');
    const mobile = preset ? preset.mobile : isSmall;
    const touch = preset ? preset.touch : mobile;

    const reqSeq = ++stateSeq;
    setPopoverMsg('正在应用分辨率…');
    const res = await callBridge('emulation.apply', {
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
      touch
    }).catch(err => ({ ok: false, error: err?.message || String(err) }));

    if (disposed || reqSeq !== stateSeq) return;
    if (res?.ok && res.emulation) {
      currentEmulation = res.emulation;
      activePresetId = res.emulation.presetId || '';
      updateToolbarState();
      setPopoverMsg(`已应用 ${res.emulation.width}×${res.emulation.height}`);
    } else {
      setPopoverMsg(res?.error || '应用失败');
    }
  };

  const clearEmulation = async () => {
    const reqSeq = ++stateSeq;
    const url = getCurrentUrl();
    const res = await callBridge('emulation.clear', { url }).catch(err => ({ ok: false, error: err?.message || String(err) }));
    if (disposed || reqSeq !== stateSeq) return;
    if (res?.ok) {
      currentEmulation = null;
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

  const openPopover = (initialMsg = '') => {
    if (disposed || !isEnabled()) return;
    closePopover();
    ensureStyle();
    popoverController = new AbortController();
    const popSignal = popoverController.signal;

    const nv = getNativeViewport();
    if (currentEmulation?.presetId) {
      const matched = BROWSER_TOOLBAR_PRESETS.find(p => p.id === currentEmulation.presetId);
      activeGroup = matched ? matched.group : inferGroupForWidth(currentEmulation.width);
    } else if (currentEmulation) {
      activeGroup = inferGroupForWidth(currentEmulation.width);
    } else {
      activeGroup = inferGroupForWidth(nv.width);
    }

    const pop = doc.createElement('div');
    pop.setAttribute(BROWSER_POPOVER_ATTR, 'true');
    pop.setAttribute('data-browser-occluder', 'true');
    pop.setAttribute('data-testid', 'agy-browser-device-popover');

    // Header
    const head = doc.createElement('div');
    head.className = 'agy-bp-head';
    const titleWrap = doc.createElement('div');
    titleWrap.className = 'agy-bp-title-wrap';
    titleWrap.appendChild(createSvgIcon(doc, 16, ICON_DEVICES, 1.6));
    const title = doc.createElement('span');
    title.className = 'agy-bp-title';
    title.textContent = '设备分辨率';
    const badge = doc.createElement('span');
    badge.className = 'agy-bp-badge';
    badge.setAttribute('data-testid', 'agy-browser-popover-badge');
    badge.textContent = '原生视口';
    titleWrap.appendChild(title);
    titleWrap.appendChild(badge);

    const resetBtn = doc.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'agy-bp-btn ghost';
    resetBtn.setAttribute('data-testid', 'agy-browser-popover-reset');
    resetBtn.textContent = '恢复默认';
    resetBtn.addEventListener('click', () => { void clearEmulation(); }, { signal: popSignal });
    head.appendChild(titleWrap);
    head.appendChild(resetBtn);
    pop.appendChild(head);

    const body = doc.createElement('div');
    body.className = 'agy-bp-body';

    // Custom viewport & orientation toggle card
    const heroCard = doc.createElement('div');
    heroCard.className = 'agy-bp-card';

    const initialViewport = currentEmulation || nv;

    const wInput = doc.createElement('input');
    wInput.type = 'number';
    wInput.className = 'agy-bp-input';
    wInput.setAttribute('data-testid', 'agy-browser-input-w');
    wInput.min = '200';
    wInput.max = '3840';
    wInput.value = String(initialViewport.width);

    const hInput = doc.createElement('input');
    hInput.type = 'number';
    hInput.className = 'agy-bp-input';
    hInput.setAttribute('data-testid', 'agy-browser-input-h');
    hInput.min = '200';
    hInput.max = '2160';
    hInput.value = String(initialViewport.height);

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

    const orientBtn = doc.createElement('button');
    orientBtn.type = 'button';
    orientBtn.className = 'agy-bp-btn icon-only';
    orientBtn.setAttribute('data-testid', 'agy-browser-orient-toggle');
    orientBtn.appendChild(createSvgIcon(doc, 14, ICON_ROTATE, 1.7));
    orientBtn.addEventListener('click', toggleOrientation, { signal: popSignal });

    const dimRow = doc.createElement('div');
    dimRow.className = 'agy-bp-dim-row';
    const xLabel = doc.createElement('span');
    xLabel.className = 'agy-bp-x';
    xLabel.textContent = '×';
    const applyBtn = doc.createElement('button');
    applyBtn.type = 'button';
    applyBtn.className = 'agy-bp-btn primary';
    applyBtn.textContent = '应用';
    applyBtn.addEventListener('click', () => {
      void applyFromPopover({ presetId: activePresetId, orientation: currentOrientation });
    }, { signal: popSignal });
    dimRow.appendChild(wInput);
    dimRow.appendChild(xLabel);
    dimRow.appendChild(hInput);
    dimRow.appendChild(orientBtn);
    dimRow.appendChild(applyBtn);
    heroCard.appendChild(dimRow);
    body.appendChild(heroCard);

    wInput.addEventListener('input', () => { activePresetId = ''; updatePresetGrid(); }, { signal: popSignal });
    hInput.addEventListener('input', () => { activePresetId = ''; updatePresetGrid(); }, { signal: popSignal });

    // Category tabs + 2-column preset grid
    const catSeg = doc.createElement('div');
    catSeg.className = 'agy-bp-seg';
    for (const [key, label] of [['mobile', '手机'], ['tablet', '平板'], ['desktop', '桌面']]) {
      const tab = doc.createElement('button');
      tab.type = 'button';
      tab.className = 'agy-bp-seg-btn';
      tab.setAttribute('data-preset-group', key);
      tab.textContent = label;
      tab.addEventListener('click', () => {
        activeGroup = key;
        updatePresetGrid();
      }, { signal: popSignal });
      catSeg.appendChild(tab);
    }
    body.appendChild(catSeg);

    const grid = doc.createElement('div');
    grid.className = 'agy-bp-grid';
    grid.setAttribute('data-testid', 'agy-browser-preset-grid');
    body.appendChild(grid);

    const msgEl = doc.createElement('div');
    msgEl.className = 'agy-bp-msg';
    msgEl.setAttribute('data-testid', 'agy-browser-popover-msg');
    msgEl.textContent = initialMsg || '';
    body.appendChild(msgEl);
    pop.appendChild(body);

    doc.body.appendChild(pop);
    popoverEl = pop;
    positionPopover();
    syncPopoverFromEmulation();

    const openStatusSeq = ++stateSeq;
    void callBridge('emulation.status', { url: getCurrentUrl() }).then(res => {
      if (disposed || !popoverEl || openStatusSeq !== stateSeq) return;
      const prevNv = lastNativeViewport;
      if (res?.nativeViewport) lastNativeViewport = res.nativeViewport;
      if (res?.ok && res.emulation) {
        if (!isSameEmulation(currentEmulation, res.emulation)) {
          currentEmulation = res.emulation;
          activePresetId = res.emulation.presetId || '';
          const matched = activePresetId ? BROWSER_TOOLBAR_PRESETS.find(p => p.id === activePresetId) : null;
          activeGroup = matched ? matched.group : inferGroupForWidth(currentEmulation.width);
          updateToolbarState();
        }
      } else if (res?.ok && !res.emulation && currentEmulation) {
        currentEmulation = null;
        activePresetId = '';
        activeGroup = inferGroupForWidth(getNativeViewport().width);
        updateToolbarState();
      } else if (
        res?.nativeViewport &&
        !currentEmulation &&
        (prevNv?.width !== res.nativeViewport.width || prevNv?.height !== res.nativeViewport.height)
      ) {
        syncPopoverFromEmulation();
      }
    }).catch(() => {});
  };

  const mountToolbar = bar => {
    if (toolbarHost && toolbarHost.isConnected && toolbarHost.parentElement === bar) {
      return;
    }
    removeToolbar();
    ensureStyle();

    const metrics = measureNativeIconMetrics(bar);

    const host = doc.createElement('div');
    host.setAttribute(BROWSER_TOOLBAR_ATTR, 'true');

    const devBtn = doc.createElement('button');
    devBtn.type = 'button';
    devBtn.className = 'agy-button agy-button-icon agy-bt-btn inline-flex items-center justify-center rounded-md bg-transparent text-secondary-foreground hover:text-foreground hover:bg-secondary transition-colors cursor-pointer select-none outline-none';
    if (metrics.measured && devBtn.style) {
      devBtn.style.width = `${metrics.btnW}px`;
      devBtn.style.height = `${metrics.btnH}px`;
      devBtn.style.borderRadius = metrics.borderRadius;
    }
    devBtn.setAttribute('data-testid', 'agy-browser-device-trigger');
    devBtn.setAttribute('aria-label', '设备分辨率模拟 / 屏幕方向');
    devBtn.appendChild(createSvgIcon(doc, metrics.iconSize, ICON_DEVICES, 1.5));
    devBtn.addEventListener('click', () => {
      if (popoverEl) closePopover();
      else openPopover();
    }, { signal });

    host.appendChild(devBtn);
    bar.appendChild(host);

    toolbarHost = host;
    triggerBtn = devBtn;
    updateToolbarState();
  };

  const sync = () => {
    if (disposed) return;
    if (!isEnabled()) {
      removeToolbar();
      removeStyle();
      return;
    }
    const bar = doc.querySelector?.(URL_BAR_SELECTOR);
    if (!bar) {
      removeToolbar();
      return;
    }
    const curUrl = getCurrentUrl();
    const needsStatusSync = !toolbarHost || !toolbarHost.isConnected || toolbarHost.parentElement !== bar || curUrl !== lastUrlChecked;
    mountToolbar(bar);
    if (needsStatusSync) {
      lastUrlChecked = curUrl;
      const syncStatusSeq = ++stateSeq;
      void callBridge('emulation.status', { url: curUrl }).then(res => {
        if (disposed || !toolbarHost?.isConnected || syncStatusSeq !== stateSeq) return;
        const prevNv = lastNativeViewport;
        if (res?.nativeViewport) lastNativeViewport = res.nativeViewport;
        const nextEmulation = res?.ok && res.emulation ? res.emulation : null;
        const emChanged = !isSameEmulation(currentEmulation, nextEmulation);
        const nvChanged = Boolean(
          res?.nativeViewport &&
          (prevNv?.width !== res.nativeViewport.width || prevNv?.height !== res.nativeViewport.height)
        );
        if (emChanged || nvChanged) {
          currentEmulation = nextEmulation;
          activePresetId = nextEmulation?.presetId || '';
          updateToolbarState();
        }
      }).catch(() => {});
    }
    if (popoverEl) positionPopover();
  };

  const scheduleSync = () => {
    if (disposed || syncRaf !== null) return;
    if (typeof win?.requestAnimationFrame === 'function') {
      syncRaf = win.requestAnimationFrame(() => {
        syncRaf = null;
        sync();
      });
    } else {
      syncRaf = setTimeout(() => {
        syncRaf = null;
        sync();
      }, 0);
    }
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
              `[${BROWSER_POPOVER_ATTR}], [${BROWSER_TOOLBAR_ATTR}], [data-main-content-body], [role="navigation"]`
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
    if (syncRaf !== null) {
      if (typeof win?.cancelAnimationFrame === 'function') win.cancelAnimationFrame(syncRaf);
      else clearTimeout(syncRaf);
      syncRaf = null;
    }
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
