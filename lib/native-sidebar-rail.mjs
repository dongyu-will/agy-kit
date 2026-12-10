const SIDEBAR_RAIL_WIDTH = 48;
const SIDEBAR_RAIL_DEFAULT_FLYOUT_WIDTH = 256;
const MIN_FLYOUT_WIDTH = 200;
const MAX_FLYOUT_WIDTH = 480;
const OPEN_DELAY_MS = 50;
const CLOSE_DELAY_MS = 180;
const COLLAPSE_COOLDOWN_MS = 350;
const UNLOCK_RECHECK_MS = 120;
const UNLOCK_RECHECK_MAX_MS = 500;
const STALE_FLOATING_GRACE_MS = 400;
const STALE_DRAG_GRACE_MS = 1200;
const FLOATING_WATCHDOG_INTERVAL_MS = 250;
const STYLE_ATTR = 'data-agy-sidebar-rail-style';
const HTML_ATTR = 'data-agy-sidebar-rail';

const SIDEBAR_NAV_SELECTOR = '[role="navigation"][aria-label="Sidebar"]';
const OUTSIDE_CONTENT_CONTAINER_SELECTOR = '[data-main-content-body], [data-side-panel-body], [data-main-content-header], [data-side-panel-strip], [data-agy-control-page], [data-agy-terminal-page]';
const NON_LOCKING_POPUP_CONTAINER_SELECTOR = `${OUTSIDE_CONTENT_CONTAINER_SELECTOR}, [data-agy-browser-popover], [data-agy-browser-toolbar]`;
const POPUP_INACTIVE_ANCESTOR_SELECTOR = '[aria-hidden="true"], [inert], [hidden], [data-closed], [data-ending-style], [data-state="closed"], [aria-live]';
const TOOLTIP_SELECTOR = '[role="tooltip"], [data-radix-tooltip-content], [data-slot="tooltip-content"], [data-tooltip-content]';
const INTERACTIVE_POPUP_ROLE_SELECTOR = '[role="menu"], [role="listbox"], [role="dialog"]';
const PORTALED_POPUP_SELECTOR = [
  '[role="menu"]',
  '[role="listbox"]',
  '[role="dialog"]',
  '[data-radix-popper-content-wrapper]'
].join(', ');

function clampFlyoutWidth(width) {
  if (!Number.isFinite(width) || width <= 0) return SIDEBAR_RAIL_DEFAULT_FLYOUT_WIDTH;
  return Math.max(MIN_FLYOUT_WIDTH, Math.min(MAX_FLYOUT_WIDTH, Math.round(width)));
}

function querySidebarElements(doc) {
  if (!doc?.querySelector) return { split: null, slot: null, inner: null, sheet: null, nav: null };
  const split = doc.querySelector('[data-testid="sidebar-split"]');
  const slot = split?.firstElementChild || null;
  const inner = slot?.firstElementChild || null;
  const sheet = split?.querySelector?.('.agy-sheet') || doc.querySelector('.agy-sheet') || null;
  const nav = slot?.querySelector?.(SIDEBAR_NAV_SELECTOR)
    || slot?.querySelector?.('[data-testid="sidebar-navigation-items"]')?.closest?.('[role="navigation"], .bg-sidebar')
    || slot?.querySelector?.('[role="navigation"]')
    || null;
  return { split, slot, inner, sheet, nav };
}

function isSidebarNativelyCollapsed(slot, sheet) {
  if (!slot) return false;
  if (sheet?.getAttribute?.('data-sidebar-closed') === 'true') return true;
  return slot.style?.width === '0px' && slot.style?.visibility === 'hidden';
}

function isElementVisible(doc, el) {
  if (!el || !el.isConnected) return false;
  if (el.hidden || el.hasAttribute?.('hidden')) return false;
  const win = doc?.defaultView;
  if (typeof win?.getComputedStyle === 'function') {
    const cs = win.getComputedStyle(el);
    if (
      cs.display === 'none' ||
      cs.visibility === 'hidden' ||
      cs.visibility === 'collapse' ||
      Number.parseFloat(cs.opacity) <= 0.01
    ) {
      return false;
    }
  }
  if (typeof el.getBoundingClientRect === 'function') {
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }
  return true;
}

function isPopupExitingOrNonInteractive(doc, el) {
  if (!el) return true;
  if (el.hidden || el.hasAttribute?.('hidden') || el.hasAttribute?.('aria-live')) return true;
  if (el.getAttribute?.('aria-hidden') === 'true') return true;
  if (el.getAttribute?.('aria-modal') === 'true') return true;
  if (el.getAttribute?.('data-state') === 'closed') return true;
  if (el.hasAttribute?.('data-closed') || el.hasAttribute?.('data-ending-style') || el.hasAttribute?.('inert')) {
    return true;
  }
  if (el.closest?.(POPUP_INACTIVE_ANCESTOR_SELECTOR)) return true;
  if (el.matches?.(TOOLTIP_SELECTOR)) return true;
  const win = doc?.defaultView;
  if (typeof win?.getComputedStyle === 'function') {
    const cs = win.getComputedStyle(el);
    if (cs?.pointerEvents === 'none') return true;
  }
  return false;
}

function collectPopupIds(popup) {
  const ids = [];
  const pushId = node => {
    const id = String(node?.getAttribute?.('id') || '').trim();
    if (id && !ids.includes(id)) ids.push(id);
  };
  pushId(popup);
  if (popup?.matches?.('[data-radix-popper-content-wrapper]')) {
    pushId(popup.firstElementChild);
    pushId(popup.querySelector?.(INTERACTIVE_POPUP_ROLE_SELECTOR));
  }
  return ids;
}

function isPopupControlledByNav(doc, nav, popupIds) {
  if (!nav?.querySelectorAll || popupIds.length === 0) return false;
  const triggers = nav.querySelectorAll('[aria-controls]');
  for (const trigger of triggers) {
    const controlsAttr = trigger?.getAttribute?.('aria-controls');
    if (!controlsAttr) continue;
    const ids = String(controlsAttr).trim().split(/\s+/).filter(Boolean);
    if (ids.some(id => popupIds.includes(id))) return true;
  }
  return false;
}

function isPopupControlledOutsideNav(doc, nav, popup) {
  const popupIds = collectPopupIds(popup);
  if (popupIds.length === 0 || !doc?.querySelectorAll) return false;
  const triggers = doc.querySelectorAll('[aria-controls]');
  let matchedAny = false;
  let controlledBySidebar = false;
  for (const trigger of triggers) {
    const controlsAttr = trigger?.getAttribute?.('aria-controls');
    if (!controlsAttr) continue;
    const ids = String(controlsAttr).trim().split(/\s+/).filter(Boolean);
    if (!ids.some(id => popupIds.includes(id))) continue;
    matchedAny = true;
    if (nav?.contains?.(trigger) || popup.contains?.(trigger) || trigger.closest?.(PORTALED_POPUP_SELECTOR)) {
      controlledBySidebar = true;
      break;
    }
  }
  return Boolean(matchedAny && !controlledBySidebar);
}

function isNonSidebarModalOrFarDialog(doc, nav, popup) {
  let dialogEl = null;
  if (popup?.matches?.('[role="dialog"]')) {
    dialogEl = popup;
  } else if (popup?.matches?.('[data-radix-popper-content-wrapper]')) {
    const interactiveChild = popup.querySelector?.(INTERACTIVE_POPUP_ROLE_SELECTOR);
    if (interactiveChild?.matches?.('[role="dialog"]') && !interactiveChild.matches?.('[role="menu"], [role="listbox"]')) {
      dialogEl = interactiveChild;
    }
  }
  if (!dialogEl) return false;
  const popupIds = collectPopupIds(popup);
  if (isPopupControlledByNav(doc, nav, popupIds)) return false;
  const rect = dialogEl.getBoundingClientRect?.() || popup.getBoundingClientRect?.();
  if (!rect) return false;
  if (rect.width >= 420 && rect.height >= 300) return true;
  const navRect = nav?.getBoundingClientRect?.();
  if (navRect && navRect.width > 0 && rect.left > navRect.right + 80) return true;
  return false;
}

function isLockingPortaledPopup(doc, popup, nav = null) {
  if (!popup || !isElementVisible(doc, popup)) return false;
  if (popup.closest?.(NON_LOCKING_POPUP_CONTAINER_SELECTOR)) return false;
  if (nav) {
    if (isPopupControlledOutsideNav(doc, nav, popup)) return false;
    if (isNonSidebarModalOrFarDialog(doc, nav, popup)) return false;
  }
  if (popup.matches?.('[data-radix-popper-content-wrapper]')) {
    if (popup.getAttribute?.('aria-hidden') === 'true') return false;
    const interactiveRole = popup.querySelector?.(INTERACTIVE_POPUP_ROLE_SELECTOR);
    if (interactiveRole) {
      return isElementVisible(doc, interactiveRole) && !isPopupExitingOrNonInteractive(doc, interactiveRole);
    }
    if (popup.querySelector?.(TOOLTIP_SELECTOR)) return false;
    const content = popup.firstElementChild;
    if (content) {
      return isElementVisible(doc, content) && !isPopupExitingOrNonInteractive(doc, content);
    }
    return !isPopupExitingOrNonInteractive(doc, popup);
  }
  return !isPopupExitingOrNonInteractive(doc, popup);
}

export function isSidebarHoverRailLocked(doc, nav, ignoredPopups = null, ignoredTriggers = null) {
  if (!doc) return false;
  const active = doc.activeElement;
  if (
    active &&
    nav?.contains?.(active) &&
    active.matches?.('input, textarea, [contenteditable="true"]') &&
    isElementVisible(doc, active)
  ) {
    return true;
  }
  if (nav?.querySelectorAll) {
    const expandedTriggers = nav.querySelectorAll('[aria-haspopup][aria-expanded="true"]');
    for (const trigger of expandedTriggers) {
      if (ignoredTriggers?.has?.(trigger)) continue;
      if (trigger?.getAttribute?.('data-testid') === 'project-header') continue;
      const hasPopup = trigger?.getAttribute?.('aria-haspopup');
      if (hasPopup && String(hasPopup).toLowerCase() === 'false') continue;
      const controlsAttr = trigger?.getAttribute?.('aria-controls');
      if (controlsAttr && typeof doc.getElementById === 'function') {
        const controlIds = String(controlsAttr).trim().split(/\s+/).filter(Boolean);
        let resolvedCount = 0;
        let allNonLocking = controlIds.length > 0;
        for (const id of controlIds) {
          const controlled = doc.getElementById(id);
          if (!controlled) continue;
          resolvedCount += 1;
          const isInlineNavControl = Boolean(nav.contains?.(controlled));
          const isNonLockingPopup =
            Boolean(ignoredPopups?.has?.(controlled)) || !isLockingPortaledPopup(doc, controlled, nav);
          if (!isInlineNavControl && !isNonLockingPopup) {
            allNonLocking = false;
            break;
          }
        }
        if (controlIds.length > 0 && resolvedCount === 0) continue;
        if (resolvedCount > 0 && allNonLocking) continue;
      }
      if (trigger?.isConnected && isElementVisible(doc, trigger)) return true;
    }
  }
  if (doc.querySelectorAll) {
    const popups = doc.querySelectorAll(PORTALED_POPUP_SELECTOR);
    for (const popup of popups) {
      if (ignoredPopups?.has?.(popup)) continue;
      if (popup && (!nav || !nav.contains(popup)) && isLockingPortaledPopup(doc, popup, nav)) {
        return true;
      }
    }
  }
  return false;
}

function buildRailStylesheet() {
  return `
    html[${HTML_ATTR}] [data-testid="sidebar-split"] > :first-child {
      width: var(--agy-rail-width, ${SIDEBAR_RAIL_WIDTH}px) !important;
      min-width: var(--agy-rail-width, ${SIDEBAR_RAIL_WIDTH}px) !important;
      overflow: visible !important;
      visibility: visible !important;
      background: var(--shell-canvas, var(--sidebar, var(--background))) !important;
      z-index: 48 !important;
    }
    html[${HTML_ATTR}] .agy-layout-vars {
      --sidebar-width: var(--agy-rail-width, ${SIDEBAR_RAIL_WIDTH}px) !important;
    }
    html[${HTML_ATTR}] .agy-sheet[data-sidebar-closed] [data-main-content-body],
    html[${HTML_ATTR}] .agy-sheet[data-sidebar-closed] [data-main-content-body] .agy-layout-vars,
    html[${HTML_ATTR}] .agy-sheet[data-sidebar-closed][data-side-panel-maximized] [data-side-panel-body],
    html[${HTML_ATTR}] .agy-sheet[data-sidebar-closed][data-side-panel-maximized] [data-side-panel-body] .agy-layout-vars {
      --card-gap-left: 0px !important;
    }
    html[${HTML_ATTR}] .agy-sheet[data-sheet-inset][data-sidebar-closed] .agy-floating-composer-host {
      left: 0px !important;
    }
    html[${HTML_ATTR}] [data-testid="sidebar-split"] > :first-child [role="navigation"] {
      position: relative !important;
      width: var(--agy-rail-flyout-width, ${SIDEBAR_RAIL_DEFAULT_FLYOUT_WIDTH}px) !important;
      min-width: var(--agy-rail-flyout-width, ${SIDEBAR_RAIL_DEFAULT_FLYOUT_WIDTH}px) !important;
      contain: layout style;
      padding-bottom: calc(var(--card-gap, 8px) + 8px) !important;
    }
    html[${HTML_ATTR}] [data-testid="sidebar-split"] > :first-child [role="navigation"] > :first-child {
      pointer-events: none !important;
      background: transparent !important;
      -webkit-app-region: no-drag !important;
      app-region: no-drag !important;
    }
    html[${HTML_ATTR}] [data-testid="sidebar-split"] > :first-child [role="navigation"] > :nth-child(2) {
      padding-top: 6px;
    }

    html[${HTML_ATTR}="collapsed"] [data-testid="sidebar-split"] > :first-child > :first-child {
      width: var(--agy-rail-width, ${SIDEBAR_RAIL_WIDTH}px) !important;
      left: 0 !important;
      top: 0 !important;
      height: 100% !important;
      overflow: hidden !important;
      visibility: visible !important;
      pointer-events: auto !important;
      z-index: 48 !important;
    }
    html[${HTML_ATTR}="collapsed"] [data-testid="sidebar-split"] > :first-child [data-testid="sidebar-navigation-items"] :is(a, button) {
      position: relative !important;
      flex-grow: 0 !important;
      gap: 0 !important;
      width: 32px !important;
      min-width: 32px !important;
      max-width: 32px !important;
      padding-inline: 8px !important;
      overflow: hidden !important;
    }
    html[${HTML_ATTR}="collapsed"] [data-testid="sidebar-split"] > :first-child [data-testid="sidebar-navigation-items"] :is(a, button) > :is(span.truncate, kbd, .agy-sidebar-shortcut-hint) {
      opacity: 0 !important;
      width: 0 !important;
      max-width: 0 !important;
      overflow: hidden !important;
      pointer-events: none !important;
    }
    html[${HTML_ATTR}="collapsed"] [data-testid="sidebar-split"] > :first-child [role="navigation"] > .overflow-y-auto {
      opacity: 0 !important;
      pointer-events: none !important;
      overflow: hidden !important;
    }
    html[${HTML_ATTR}="collapsed"] [data-testid="sidebar-split"] > :first-child [data-testid="settings-button"] {
      flex-grow: 0 !important;
      gap: 0 !important;
      width: 32px !important;
      min-width: 32px !important;
      max-width: 32px !important;
      padding-inline: 8px !important;
      overflow: hidden !important;
    }
    html[${HTML_ATTR}="collapsed"] [data-testid="sidebar-split"] > :first-child [data-testid="settings-button"] > :is(span.truncate, kbd, .agy-sidebar-shortcut-hint) {
      opacity: 0 !important;
      width: 0 !important;
      max-width: 0 !important;
      overflow: hidden !important;
      pointer-events: none !important;
    }

    html[${HTML_ATTR}="floating"] [data-testid="sidebar-split"] > :first-child > :first-child {
      width: var(--agy-rail-flyout-width, ${SIDEBAR_RAIL_DEFAULT_FLYOUT_WIDTH}px) !important;
      left: 0 !important;
      top: 0 !important;
      height: 100% !important;
      overflow: visible !important;
      visibility: visible !important;
      pointer-events: none !important;
      z-index: 48 !important;
    }
    html[${HTML_ATTR}="floating"] [data-testid="sidebar-split"] > :first-child [role="navigation"] {
      background: transparent !important;
      pointer-events: auto !important;
      clip-path: inset(var(--agy-rail-top-offset, 40px) -36px var(--card-gap, 8px) 0) !important;
    }
    html[${HTML_ATTR}="floating"] [data-testid="sidebar-split"] > :first-child [role="navigation"] > :not(:first-child) {
      position: relative;
      z-index: 1;
      pointer-events: auto;
    }
    html[${HTML_ATTR}="floating"] [data-testid="sidebar-split"] > :first-child [role="navigation"]::before {
      content: "";
      position: absolute;
      top: var(--agy-rail-top-offset, 40px);
      left: 0;
      right: 0;
      bottom: var(--card-gap, 8px);
      border-radius: 0 var(--card-radius, 12px) var(--card-radius, 12px) 0;
      background: var(--sidebar, var(--shell-canvas, var(--background)));
      border: 1px solid var(--card-edge, var(--border));
      border-left: 0;
      box-shadow: var(--peek-shadow, 8px 0 28px -6px rgb(0 0 0 / 0.22));
      z-index: 0;
      pointer-events: auto;
    }
    html[${HTML_ATTR}="floating"] [data-testid="sidebar-split"] > :first-child [role="navigation"] > .overflow-y-auto {
      opacity: 1 !important;
      pointer-events: auto !important;
    }

    @keyframes agy-rail-flyout-in {
      from {
        clip-path: inset(var(--agy-rail-top-offset, 40px) calc(100% - var(--agy-rail-width, ${SIDEBAR_RAIL_WIDTH}px)) var(--card-gap, 8px) 0);
      }
      to {
        clip-path: inset(var(--agy-rail-top-offset, 40px) -36px var(--card-gap, 8px) 0);
      }
    }
    @media (prefers-reduced-motion: no-preference) {
      html[${HTML_ATTR}="floating"] [data-testid="sidebar-split"] > :first-child [role="navigation"] {
        will-change: clip-path;
        animation: agy-rail-flyout-in 150ms cubic-bezier(0.22, 1, 0.36, 1);
      }
      html[${HTML_ATTR}] [data-testid="sidebar-split"] > :first-child [role="navigation"] > .overflow-y-auto {
        transition: opacity 140ms ease;
      }
    }
    body[data-has-browser-hole="true"] [data-testid="sidebar-split"] > :first-child [role="navigation"],
    body[data-has-browser-hole="true"] [data-testid="sidebar-split"] > :first-child [role="navigation"] > .overflow-y-auto {
      animation: none !important;
      transition: none !important;
      will-change: auto !important;
    }
    html[${HTML_ATTR}] body[data-has-browser-hole="true"]:not([data-has-three-layer-browser-hole="true"]) .agy-floating-composer-host:not(:has([data-testid="aux-pane-floating-composer"][data-mode="expanded"])),
    html[${HTML_ATTR}="floating"] body:not([data-has-three-layer-browser-hole="true"]) .agy-sheet:has([data-side-panel-body] [data-browser-hole]:not([data-browser-hole="false"])) .agy-floating-composer-host:not(:has([data-testid="aux-pane-floating-composer"][data-mode="expanded"])) {
      visibility: hidden !important;
      opacity: 0 !important;
      pointer-events: none !important;
      transition: none !important;
    }
  `;
}

export function createSidebarHoverRail(doc, opts = {}) {
  if (!doc?.documentElement || !doc?.head) return null;
  const win = doc.defaultView || (typeof globalThis.window !== 'undefined' ? globalThis.window : null);
  const controller = new AbortController();
  const signal = controller.signal;
  if (opts.signal) {
    if (opts.signal.aborted) {
      controller.abort();
      return { sync() {}, dispose() {} };
    }
    opts.signal.addEventListener('abort', () => dispose(), { once: true });
  }

  const openDelayMs = Number.isFinite(opts.openDelayMs) && opts.openDelayMs >= 0 ? opts.openDelayMs : OPEN_DELAY_MS;
  const closeDelayMs = Number.isFinite(opts.closeDelayMs) && opts.closeDelayMs >= 0 ? opts.closeDelayMs : CLOSE_DELAY_MS;
  const unlockRecheckMs = Number.isFinite(opts.unlockRecheckMs) && opts.unlockRecheckMs >= 10 ? opts.unlockRecheckMs : UNLOCK_RECHECK_MS;
  const staleFloatingGraceMs = Number.isFinite(opts.staleFloatingGraceMs) && opts.staleFloatingGraceMs >= 0
    ? opts.staleFloatingGraceMs
    : STALE_FLOATING_GRACE_MS;
  const staleDragGraceMs = Number.isFinite(opts.staleDragGraceMs) && opts.staleDragGraceMs >= 0
    ? opts.staleDragGraceMs
    : STALE_DRAG_GRACE_MS;
  const watchdogIntervalMs = Number.isFinite(opts.watchdogIntervalMs) && opts.watchdogIntervalMs >= 20
    ? opts.watchdogIntervalMs
    : FLOATING_WATCHDOG_INTERVAL_MS;

  let disposed = false;
  let mode = '';
  let wasCollapsed = false;
  let lastCollapsedAt = 0;
  let lastExpandedWidth = SIDEBAR_RAIL_DEFAULT_FLYOUT_WIDTH;
  let lastTopOffset = 40;
  let openTimer = null;
  let closeTimer = null;
  let closeDueAt = 0;
  let unlockBackoffStep = 0;
  let closeRequested = false;
  let floatingOpenedBy = '';
  let lastFloatingOpenedAt = 0;
  let lastInsidePointerAt = 0;
  let lastDragActivityAt = 0;
  let observedNativeHover = false;
  let pointerDownInsideFloating = false;
  let preExistingPopups = new WeakSet();
  let preExistingExpandedTriggers = new WeakSet();
  const ephemeralTimers = new Set();
  let floatingWatchdogTimer = null;
  let syncRaf = null;
  let styleEl = null;
  let occluderTarget = null;
  let prevOccluderAttr = null;
  let observer = null;
  let slotStyleObserver = null;
  let observedSlot = null;
  let observedSheet = null;
  let cachedEls = { split: null, slot: null, inner: null, sheet: null, nav: null };
  let appliedRootVars = { railWidth: '', flyoutWidth: '', topOffset: '' };
  let appliedHtmlAttr = '';

  const getSidebarElements = () => {
    if (
      cachedEls.slot?.isConnected &&
      cachedEls.inner?.isConnected &&
      cachedEls.nav?.isConnected &&
      cachedEls.sheet?.isConnected
    ) {
      return cachedEls;
    }
    cachedEls = querySidebarElements(doc);
    return cachedEls;
  };

  const observeNativeHover = (slotEl, navEl) => {
    try {
      if (slotEl?.matches?.(':hover') || navEl?.matches?.(':hover')) {
        observedNativeHover = true;
      }
    } catch {}
  };

  const isEnabled = () => (typeof opts.enabled === 'function' ? Boolean(opts.enabled()) : opts.enabled !== false);

  const scheduleEphemeral = (fn, delayMs) => {
    const id = setTimeout(() => {
      ephemeralTimers.delete(id);
      fn();
    }, delayMs);
    ephemeralTimers.add(id);
    return id;
  };

  const cancelPendingOpen = () => {
    if (openTimer !== null) {
      clearTimeout(openTimer);
      openTimer = null;
    }
  };

  const cancelPendingClose = () => {
    closeRequested = false;
    unlockBackoffStep = 0;
    closeDueAt = 0;
    if (closeTimer !== null) {
      clearTimeout(closeTimer);
      closeTimer = null;
    }
  };

  const clearTimers = () => {
    cancelPendingOpen();
    cancelPendingClose();
    for (const id of ephemeralTimers) {
      clearTimeout(id);
    }
    ephemeralTimers.clear();
  };

  const stopFloatingWatchdog = () => {
    if (floatingWatchdogTimer !== null) {
      clearInterval(floatingWatchdogTimer);
      floatingWatchdogTimer = null;
    }
  };

  const startFloatingWatchdog = () => {
    if (disposed || mode !== 'floating' || floatingWatchdogTimer !== null) return;
    floatingWatchdogTimer = setInterval(() => {
      if (disposed || mode !== 'floating') {
        stopFloatingWatchdog();
        return;
      }
      const { slot, sheet, nav } = getSidebarElements();
      if (!isSidebarNativelyCollapsed(slot, sheet)) {
        applyMode('', null);
        return;
      }
      maybeCloseStaleFloating(nav);
    }, watchdogIntervalMs);
    floatingWatchdogTimer.unref?.();
  };

  const capturePreExistingPopups = navEl => {
    const nextPopups = new WeakSet();
    if (doc.querySelectorAll) {
      const popups = doc.querySelectorAll(PORTALED_POPUP_SELECTOR);
      for (const popup of popups) {
        if (isLockingPortaledPopup(doc, popup, navEl)) nextPopups.add(popup);
      }
    }
    preExistingPopups = nextPopups;
    const nextTriggers = new WeakSet();
    if (navEl?.querySelectorAll) {
      const triggers = navEl.querySelectorAll('[aria-haspopup][aria-expanded="true"]');
      for (const trigger of triggers) {
        if (trigger?.isConnected) nextTriggers.add(trigger);
      }
    }
    preExistingExpandedTriggers = nextTriggers;
  };

  const isRailLocked = navEl => isSidebarHoverRailLocked(doc, navEl, preExistingPopups, preExistingExpandedTriggers);

  const ensureStyle = () => {
    if (styleEl && styleEl.isConnected) return styleEl;
    const existing = doc.querySelector?.(`style[${STYLE_ATTR}]`);
    if (existing) {
      styleEl = existing;
      return styleEl;
    }
    styleEl = doc.createElement('style');
    styleEl.setAttribute(STYLE_ATTR, '');
    styleEl.textContent = buildRailStylesheet();
    doc.head.appendChild(styleEl);
    return styleEl;
  };

  const removeStyle = () => {
    if (styleEl) {
      styleEl.remove?.();
      styleEl = null;
    }
    const leftovers = doc.querySelectorAll?.(`style[${STYLE_ATTR}]`) || [];
    for (const node of leftovers) node.remove?.();
  };

  const restoreOccluder = () => {
    if (!occluderTarget) return;
    if (prevOccluderAttr === null) occluderTarget.removeAttribute?.('data-browser-occluder');
    else occluderTarget.setAttribute?.('data-browser-occluder', prevOccluderAttr);
    occluderTarget = null;
    prevOccluderAttr = null;
  };

  const applyOccluder = target => {
    if (!target) {
      restoreOccluder();
      return;
    }
    if (occluderTarget === target) return;
    restoreOccluder();
    occluderTarget = target;
    prevOccluderAttr = target.hasAttribute?.('data-browser-occluder')
      ? target.getAttribute('data-browser-occluder')
      : null;
    target.setAttribute?.('data-browser-occluder', 'true');
  };

  const setRootVars = () => {
    const rootStyle = doc.documentElement.style;
    if (!rootStyle?.setProperty) return;
    const railWidth = `${SIDEBAR_RAIL_WIDTH}px`;
    const flyoutWidth = `${lastExpandedWidth}px`;
    const topOffset = `${lastTopOffset}px`;
    if (appliedRootVars.railWidth !== railWidth) {
      rootStyle.setProperty('--agy-rail-width', railWidth);
      appliedRootVars.railWidth = railWidth;
    }
    if (appliedRootVars.flyoutWidth !== flyoutWidth) {
      rootStyle.setProperty('--agy-rail-flyout-width', flyoutWidth);
      appliedRootVars.flyoutWidth = flyoutWidth;
    }
    if (appliedRootVars.topOffset !== topOffset) {
      rootStyle.setProperty('--agy-rail-top-offset', topOffset);
      appliedRootVars.topOffset = topOffset;
    }
  };

  const clearRootAttrs = () => {
    if (appliedHtmlAttr || doc.documentElement.hasAttribute?.(HTML_ATTR)) {
      doc.documentElement.removeAttribute?.(HTML_ATTR);
    }
    appliedHtmlAttr = '';
    const rootStyle = doc.documentElement.style;
    if (appliedRootVars.railWidth) rootStyle?.removeProperty?.('--agy-rail-width');
    if (appliedRootVars.flyoutWidth) rootStyle?.removeProperty?.('--agy-rail-flyout-width');
    if (appliedRootVars.topOffset) rootStyle?.removeProperty?.('--agy-rail-top-offset');
    appliedRootVars = { railWidth: '', flyoutWidth: '', topOffset: '' };
  };

  const applyMode = (nextMode, navEl) => {
    if (disposed) return;
    const prevMode = mode;
    if (!nextMode) {
      mode = '';
      stopFloatingWatchdog();
      cancelPendingClose();
      floatingOpenedBy = '';
      pointerDownInsideFloating = false;
      preExistingPopups = new WeakSet();
      preExistingExpandedTriggers = new WeakSet();
      restoreOccluder();
      clearRootAttrs();
      return;
    }
    ensureStyle();
    setRootVars();
    mode = nextMode;
    if (nextMode === 'collapsed') {
      stopFloatingWatchdog();
      cancelPendingClose();
      floatingOpenedBy = '';
      pointerDownInsideFloating = false;
      preExistingPopups = new WeakSet();
      preExistingExpandedTriggers = new WeakSet();
    } else if (nextMode === 'floating' && prevMode !== 'floating') {
      cancelPendingClose();
      pointerDownInsideFloating = false;
      capturePreExistingPopups(navEl);
      lastFloatingOpenedAt = Date.now();
      lastInsidePointerAt = lastFloatingOpenedAt;
      startFloatingWatchdog();
    }
    if (appliedHtmlAttr !== nextMode) {
      doc.documentElement.setAttribute?.(HTML_ATTR, nextMode);
      appliedHtmlAttr = nextMode;
    }
    if (nextMode === 'floating') applyOccluder(navEl);
    else restoreOccluder();
  };

  const isTargetInPortaledPopup = target => {
    if (!target?.closest) return false;
    if (target.closest(TOOLTIP_SELECTOR)) return false;
    const popup = target.closest(PORTALED_POPUP_SELECTOR);
    if (!popup || preExistingPopups.has(popup)) return false;
    const { nav } = getSidebarElements();
    return isLockingPortaledPopup(doc, popup, nav);
  };

  const isNodeInFloatingSurface = node => {
    if (!node) return false;
    const { slot, nav } = getSidebarElements();
    return Boolean(nav?.contains?.(node) || slot?.contains?.(node) || isTargetInPortaledPopup(node));
  };

  const isPointerInFloatingSurface = event => {
    if (!event) return false;
    const { slot, inner, nav } = getSidebarElements();
    const target = event.target;
    if (isTargetInPortaledPopup(target)) {
      return true;
    }
    const hasCoords = Number.isFinite(event.clientX) && Number.isFinite(event.clientY);
    if (hasCoords && event.clientY < lastTopOffset - 2) {
      return false;
    }
    const insideSidebarDom = Boolean(target && (nav?.contains?.(target) || slot?.contains?.(target)));
    if (target && !insideSidebarDom && target.closest?.(OUTSIDE_CONTENT_CONTAINER_SELECTOR)) {
      return false;
    }
    if (insideSidebarDom) {
      if (!nav?.contains?.(target) && hasCoords && event.clientY < lastTopOffset) {
        return false;
      }
      return true;
    }
    if (!hasCoords) return false;
    if (inner?.getBoundingClientRect) {
      const rect = inner.getBoundingClientRect();
      if (
        rect.width > 0 &&
        event.clientX >= rect.left - 2 &&
        event.clientX <= rect.right + 2 &&
        event.clientY >= lastTopOffset - 2 &&
        event.clientY <= rect.bottom + 2
      ) {
        return true;
      }
    }
    return false;
  };

  const scheduleOpen = (delayMs = openDelayMs) => {
    if (disposed || mode !== 'collapsed') return;
    cancelPendingClose();
    if (openTimer !== null) return;
    openTimer = setTimeout(() => {
      openTimer = null;
      if (disposed || !isEnabled() || mode !== 'collapsed') return;
      const { slot, sheet, nav } = getSidebarElements();
      if (!isSidebarNativelyCollapsed(slot, sheet)) return;
      if (observedNativeHover) {
        try {
          if (!slot?.matches?.(':hover') && !nav?.matches?.(':hover')) return;
        } catch {}
      }
      floatingOpenedBy = 'pointer';
      applyMode('floating', nav);
    }, delayMs);
  };

  const scheduleClose = (delayMs = closeDelayMs, { isRecheck = false } = {}) => {
    if (disposed || mode !== 'floating') return;
    cancelPendingOpen();
    closeRequested = true;
    if (!isRecheck) unlockBackoffStep = 0;
    const targetDueAt = Date.now() + delayMs;
    if (closeTimer !== null) {
      if (targetDueAt + 5 < closeDueAt) {
        clearTimeout(closeTimer);
        closeTimer = null;
      } else {
        return;
      }
    }
    closeDueAt = targetDueAt;
    closeTimer = setTimeout(() => {
      closeTimer = null;
      closeDueAt = 0;
      if (disposed || mode !== 'floating' || !closeRequested) return;
      const { slot, sheet, nav } = getSidebarElements();
      if (!isSidebarNativelyCollapsed(slot, sheet)) {
        applyMode('', null);
        return;
      }
      if (isRailLocked(nav)) {
        const nextDelay = Math.min(
          UNLOCK_RECHECK_MAX_MS,
          Math.max(unlockRecheckMs, Math.round(unlockRecheckMs * Math.pow(2, unlockBackoffStep)))
        );
        unlockBackoffStep = Math.min(unlockBackoffStep + 1, 3);
        scheduleClose(nextDelay, { isRecheck: true });
        return;
      }
      applyMode('collapsed', nav);
    }, delayMs);
  };

  const closeImmediately = () => {
    cancelPendingClose();
    clearTimers();
    if (disposed || mode !== 'floating') return;
    const { slot, sheet, nav } = getSidebarElements();
    if (!isSidebarNativelyCollapsed(slot, sheet)) {
      applyMode('', null);
      return;
    }
    applyMode('collapsed', nav);
  };

  const hasVisibleFocusInNav = navEl => {
    const active = doc.activeElement;
    if (!active || !navEl?.contains?.(active)) return false;
    try {
      return Boolean(active.matches?.(':focus-visible'));
    } catch {
      return false;
    }
  };

  const isAnyPortaledPopupHovered = () => {
    if (!doc.querySelectorAll) return false;
    try {
      const { nav } = getSidebarElements();
      const popups = doc.querySelectorAll(PORTALED_POPUP_SELECTOR);
      for (const popup of popups) {
        if (preExistingPopups.has(popup)) continue;
        if (isLockingPortaledPopup(doc, popup, nav) && popup.matches?.(':hover')) {
          return true;
        }
      }
    } catch {}
    return false;
  };

  const maybeCloseStaleFloating = navEl => {
    if (disposed || mode !== 'floating') return;
    if (closeRequested) {
      if (closeTimer !== null) return;
      if (!isRailLocked(navEl)) {
        applyMode('collapsed', navEl);
      } else {
        scheduleClose(unlockRecheckMs, { isRecheck: true });
      }
      return;
    }
    if (pointerDownInsideFloating) return;
    const now = Date.now();
    if (floatingOpenedBy === 'pointer') {
      if (!observedNativeHover) return;
      if (now - lastFloatingOpenedAt < staleFloatingGraceMs || now - lastInsidePointerAt < staleFloatingGraceMs) {
        return;
      }
      try {
        if (navEl?.matches?.(':hover')) return;
      } catch {
        return;
      }
      if (isAnyPortaledPopupHovered() || isRailLocked(navEl)) {
        return;
      }
      scheduleClose(closeDelayMs);
      return;
    }
    if (floatingOpenedBy === 'focus') {
      if (now - lastFloatingOpenedAt < staleFloatingGraceMs) return;
      const active = doc.activeElement;
      if (
        hasVisibleFocusInNav(navEl) ||
        (active && (navEl?.contains?.(active) || isTargetInPortaledPopup(active)))
      ) {
        return;
      }
      if (observedNativeHover) {
        try {
          if (navEl?.matches?.(':hover')) return;
        } catch {
          return;
        }
      }
      if (isAnyPortaledPopupHovered() || isRailLocked(navEl)) {
        return;
      }
      scheduleClose(closeDelayMs);
      return;
    }
    if (floatingOpenedBy === 'drag') {
      if (now - lastDragActivityAt < staleDragGraceMs) return;
      if (observedNativeHover) {
        try {
          if (navEl?.matches?.(':hover')) return;
        } catch {
          return;
        }
      }
      if (isAnyPortaledPopupHovered() || isRailLocked(navEl)) {
        return;
      }
      scheduleClose(closeDelayMs);
    }
  };

  const syncTargetObservers = (slot, sheet) => {
    if (typeof globalThis.MutationObserver !== 'function') return;
    if (slot === observedSlot && sheet === observedSheet) return;
    if (!slotStyleObserver) {
      slotStyleObserver = new globalThis.MutationObserver(() => {
        if (!disposed) scheduleSync();
      });
    } else {
      slotStyleObserver.disconnect();
    }
    observedSlot = slot || null;
    observedSheet = sheet || null;
    const obsOpts = { attributes: true, attributeFilter: ['style', 'data-sidebar-closed'] };
    if (observedSlot) {
      try { slotStyleObserver.observe(observedSlot, obsOpts); } catch {}
    }
    if (observedSheet) {
      try { slotStyleObserver.observe(observedSheet, obsOpts); } catch {}
    }
  };

  const sync = () => {
    if (disposed) return;
    if (!isEnabled()) {
      clearTimers();
      wasCollapsed = false;
      applyMode('', null);
      removeStyle();
      return;
    }

    const { slot, sheet, nav } = getSidebarElements();
    syncTargetObservers(slot, sheet);
    if (!slot || !nav) {
      clearTimers();
      wasCollapsed = false;
      applyMode('', null);
      return;
    }

    if (mode !== 'floating') {
      const headerHeight = Number(nav.firstElementChild?.getBoundingClientRect?.()?.height || 0);
      if (Number.isFinite(headerHeight) && headerHeight >= 24 && headerHeight <= 72) {
        lastTopOffset = Math.round(headerHeight);
      }
    }

    const collapsed = isSidebarNativelyCollapsed(slot, sheet);
    if (!collapsed) {
      const slotWidth = Number(slot.getBoundingClientRect?.()?.width || 0);
      if (slotWidth >= 180 && slotWidth <= 520) {
        lastExpandedWidth = clampFlyoutWidth(slotWidth);
      }
      wasCollapsed = false;
      clearTimers();
      applyMode('', null);
      return;
    }

    if (!wasCollapsed) {
      wasCollapsed = true;
      lastCollapsedAt = Date.now();
      clearTimers();
      applyMode('collapsed', nav);
      return;
    }

    if (mode !== 'floating') {
      applyMode('collapsed', nav);
    } else {
      setRootVars();
      applyOccluder(nav);
      maybeCloseStaleFloating(nav);
    }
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

  const onPointerMove = event => {
    if (disposed || !isEnabled()) return;
    if (event?.pointerType === 'touch') return;
    if (mode === 'collapsed') {
      if (Date.now() - lastCollapsedAt < COLLAPSE_COOLDOWN_MS) return;
      if (
        !Number.isFinite(event.clientX) ||
        !Number.isFinite(event.clientY) ||
        event.clientX < 0 ||
        event.clientX > SIDEBAR_RAIL_WIDTH + 4 ||
        event.clientY < lastTopOffset - 4
      ) {
        cancelPendingOpen();
        return;
      }
      const { slot, nav } = getSidebarElements();
      if (!slot || !slot.contains?.(event.target)) {
        cancelPendingOpen();
        return;
      }
      observeNativeHover(slot, nav);
      scheduleOpen(openDelayMs);
      return;
    }
    if (mode === 'floating') {
      if (isPointerInFloatingSurface(event)) {
        const { slot, nav } = getSidebarElements();
        observeNativeHover(slot, nav);
        cancelPendingClose();
        lastInsidePointerAt = Date.now();
        if (floatingOpenedBy === 'drag') floatingOpenedBy = 'pointer';
      } else {
        if (pointerDownInsideFloating) {
          if (Number(event?.buttons) > 0) return;
          pointerDownInsideFloating = false;
        }
        scheduleClose(closeDelayMs);
      }
    }
  };

  const onDocPointerOut = event => {
    if (disposed || !isEnabled() || event?.pointerType === 'touch') return;
    const related = event?.relatedTarget || null;
    if (mode === 'collapsed') {
      const { slot } = getSidebarElements();
      if (
        !related ||
        (slot?.contains?.(event?.target) && !slot.contains?.(related)) ||
        (Number.isFinite(event?.clientY) && event.clientY < lastTopOffset - 4)
      ) {
        cancelPendingOpen();
      }
      return;
    }
    if (mode !== 'floating') return;
    if (pointerDownInsideFloating) {
      if (Number(event?.buttons) > 0) return;
      pointerDownInsideFloating = false;
    }
    if (!related) {
      scheduleClose(closeDelayMs);
      return;
    }
    if (!isNodeInFloatingSurface(event?.target)) return;
    if (isNodeInFloatingSurface(related)) {
      const { nav } = getSidebarElements();
      if (!nav?.contains?.(related) && !isTargetInPortaledPopup(related)) {
        scheduleClose(closeDelayMs);
      }
      return;
    }
    scheduleClose(closeDelayMs);
  };

  const onDragEnter = event => {
    if (disposed || !isEnabled()) return;
    if (mode === 'floating') {
      if (isNodeInFloatingSurface(event?.target)) {
        lastDragActivityAt = Date.now();
        cancelPendingClose();
      }
      return;
    }
    if (mode !== 'collapsed') return;
    const { slot, sheet, nav } = getSidebarElements();
    if (!slot || !slot.contains?.(event.target)) return;
    if (!isSidebarNativelyCollapsed(slot, sheet)) return;
    clearTimers();
    floatingOpenedBy = 'drag';
    lastDragActivityAt = Date.now();
    applyMode('floating', nav);
  };

  const onDragOver = event => {
    if (disposed || mode !== 'floating') return;
    if (isNodeInFloatingSurface(event?.target)) {
      lastDragActivityAt = Date.now();
      cancelPendingClose();
    }
  };

  const onDragLeave = event => {
    if (disposed || mode !== 'floating') return;
    if (!isNodeInFloatingSurface(event?.target)) return;
    const related = event?.relatedTarget || null;
    if (related && isNodeInFloatingSurface(related)) return;
    scheduleClose(closeDelayMs);
  };

  const onDragEndOrDrop = event => {
    if (disposed || mode !== 'floating') return;
    if (event?.type === 'drop' && isPointerInFloatingSurface(event)) return;
    scheduleClose(closeDelayMs);
  };

  const onFocusIn = event => {
    if (disposed || !isEnabled() || mode !== 'collapsed') return;
    const { nav, slot, sheet } = getSidebarElements();
    if (!nav || !nav.contains?.(event.target)) return;
    if (!isSidebarNativelyCollapsed(slot, sheet)) return;
    let focusVisible = false;
    try { focusVisible = Boolean(event.target?.matches?.(':focus-visible')); } catch {}
    if (focusVisible) {
      clearTimers();
      floatingOpenedBy = 'focus';
      applyMode('floating', nav);
    }
  };

  const onFocusOut = event => {
    if (disposed || mode !== 'floating') return;
    if (event?.target && event.target.isConnected !== false && !isNodeInFloatingSurface(event.target)) return;
    scheduleEphemeral(() => {
      if (disposed || mode !== 'floating') return;
      const { nav } = getSidebarElements();
      const active = doc.activeElement;
      if (active && (nav?.contains?.(active) || isTargetInPortaledPopup(active))) return;
      if (floatingOpenedBy === 'pointer' && !closeRequested) {
        if (isAnyPortaledPopupHovered()) return;
        if (observedNativeHover) {
          try {
            if (nav?.matches?.(':hover')) return;
          } catch {}
        }
      }
      scheduleClose(closeDelayMs);
    }, 40);
  };

  const KEYBOARD_NAV_KEYS = new Set(['Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End']);

  const onKeyDown = event => {
    if (disposed || mode !== 'floating') return;
    if (event?.key === 'Escape') {
      const { nav } = getSidebarElements();
      if (isRailLocked(nav)) {
        if (closeRequested) scheduleClose(60);
        return;
      }
      closeImmediately();
      return;
    }
    if (KEYBOARD_NAV_KEYS.has(event?.key)) {
      const { nav } = getSidebarElements();
      if (nav?.contains?.(doc.activeElement)) {
        floatingOpenedBy = 'focus';
      }
    }
  };

  const onWheel = event => {
    if (disposed || mode !== 'floating') return;
    if (pointerDownInsideFloating) return;
    if (!isPointerInFloatingSurface(event)) {
      scheduleClose(closeDelayMs);
    }
  };

  const onPointerDown = event => {
    if (disposed || mode !== 'floating') return;
    if (isPointerInFloatingSurface(event)) {
      if (event?.button === 0 || event?.button === undefined) {
        pointerDownInsideFloating = true;
      }
      return;
    }
    pointerDownInsideFloating = false;
    const { nav } = getSidebarElements();
    if (isRailLocked(nav)) {
      scheduleClose(60);
      return;
    }
    closeImmediately();
  };

  const onPointerUp = event => {
    if (disposed || !pointerDownInsideFloating) return;
    pointerDownInsideFloating = false;
    if (mode === 'floating' && !isPointerInFloatingSurface(event)) {
      scheduleClose(closeDelayMs);
    }
  };

  const onPointerCancel = () => {
    if (disposed) return;
    pointerDownInsideFloating = false;
    cancelPendingOpen();
    if (mode === 'floating') scheduleClose(closeDelayMs);
  };

  const onWindowBlur = () => {
    if (disposed) return;
    pointerDownInsideFloating = false;
    cancelPendingOpen();
    if (mode !== 'floating') return;
    scheduleClose(closeDelayMs);
  };

  const onDocMouseLeave = event => {
    if (disposed) return;
    if (event?.relatedTarget) return;
    cancelPendingOpen();
    if (mode !== 'floating') return;
    scheduleClose(closeDelayMs);
  };

  const onVisibilityChange = () => {
    if (disposed || doc.visibilityState !== 'hidden') return;
    cancelPendingOpen();
    if (mode === 'floating') closeImmediately();
  };

  doc.addEventListener('pointermove', onPointerMove, { capture: true, passive: true, signal });
  doc.addEventListener('pointerout', onDocPointerOut, { capture: true, passive: true, signal });
  doc.addEventListener('dragenter', onDragEnter, { capture: true, passive: true, signal });
  doc.addEventListener('dragover', onDragOver, { capture: true, passive: true, signal });
  doc.addEventListener('dragleave', onDragLeave, { capture: true, passive: true, signal });
  doc.addEventListener('dragend', onDragEndOrDrop, { capture: true, passive: true, signal });
  doc.addEventListener('drop', onDragEndOrDrop, { capture: true, passive: true, signal });
  doc.addEventListener('focusin', onFocusIn, { capture: true, passive: true, signal });
  doc.addEventListener('focusout', onFocusOut, { capture: true, passive: true, signal });
  doc.addEventListener('keydown', onKeyDown, { capture: true, signal });
  doc.addEventListener('pointerdown', onPointerDown, { capture: true, passive: true, signal });
  doc.addEventListener('pointerup', onPointerUp, { capture: true, passive: true, signal });
  doc.addEventListener('pointercancel', onPointerCancel, { capture: true, passive: true, signal });
  doc.addEventListener('wheel', onWheel, { capture: true, passive: true, signal });
  doc.addEventListener('visibilitychange', onVisibilityChange, { signal });
  doc.documentElement.addEventListener('mouseleave', onDocMouseLeave, { passive: true, signal });
  doc.documentElement.addEventListener('pointerleave', onDocMouseLeave, { passive: true, signal });
  win?.addEventListener?.('blur', onWindowBlur, { signal });
  win?.addEventListener?.('pointerup', onPointerUp, { capture: true, passive: true, signal });

  const IGNORED_MUTATION_SELECTOR = [
    '[data-main-content-body]',
    '[data-side-panel-body]',
    '[data-agy-browser-popover]',
    '[data-agy-browser-toolbar]',
    '[data-agy-topbar-conv-slot]',
    '[data-agy-topbar-tabs-slot]',
    '[data-agy-terminal-page]',
    '[data-agy-control-page]',
    '[role="navigation"]'
  ].join(', ');

  if (typeof globalThis.MutationObserver === 'function' && doc.body) {
    const getTargetEl = target => (typeof target?.closest === 'function' ? target : target?.parentElement || null);
    observer = new globalThis.MutationObserver(mutations => {
      let relevant = false;
      let lastTarget = null;
      for (const m of mutations) {
        if (m.target === lastTarget) continue;
        lastTarget = m.target;
        const el = getTargetEl(m.target);
        const isSheet = Boolean(el?.classList?.contains?.('agy-sheet'));
        if (!isSheet && el?.closest?.(IGNORED_MUTATION_SELECTOR)) {
          continue;
        }
        relevant = true;
        break;
      }
      if (relevant) scheduleSync();
    });
    observer.observe(doc.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-sidebar-closed']
    });
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    stopFloatingWatchdog();
    clearTimers();
    if (syncRaf !== null) {
      if (typeof win?.cancelAnimationFrame === 'function') win.cancelAnimationFrame(syncRaf);
      else clearTimeout(syncRaf);
      syncRaf = null;
    }
    observer?.disconnect?.();
    observer = null;
    slotStyleObserver?.disconnect?.();
    slotStyleObserver = null;
    observedSlot = null;
    observedSheet = null;
    cachedEls = { split: null, slot: null, inner: null, sheet: null, nav: null };
    controller.abort();
    restoreOccluder();
    clearRootAttrs();
    removeStyle();
  }

  sync();
  return {
    sync,
    dispose,
    get mode() { return mode; }
  };
}
