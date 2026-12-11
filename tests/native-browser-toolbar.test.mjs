import test from 'node:test';
import assert from 'node:assert/strict';
import { createBrowserToolbar } from '../lib/native-browser-toolbar.mjs';
import { computeAgyViewportFitScale } from '../lib/ui-tokens.mjs';

function createBtMockElement(tagName) {
  const attrs = new Map();
  const children = [];
  const classes = new Set();
  const listeners = new Map();

  const matchesSimple = sel => {
    const s = sel.trim();
    if (!s) return false;
    if (/^[a-z][a-z0-9-]*$/i.test(s)) return el.tagName === s.toUpperCase();
    if (s.startsWith('.')) return classes.has(s.slice(1));
    const attrMatch = s.match(/^([a-z0-9-]+)?\[([^\]=]+)(?:="([^"]*)")?\]$/i);
    if (attrMatch) {
      const [, tag, name, val] = attrMatch;
      if (tag && el.tagName !== tag.toUpperCase()) return false;
      if (!attrs.has(name)) return false;
      return val === undefined ? true : attrs.get(name) === val;
    }
    return false;
  };

  const el = {
    tagName: tagName.toUpperCase(),
    nodeType: 1,
    isConnected: true,
    parentElement: null,
    parentNode: null,
    children,
    textContent: '',
    value: '',
    type: '',
    checked: false,
    title: '',
    min: '',
    max: '',
    style: {},
    classList: {
      add(...names) { names.forEach(n => classes.add(n)); },
      remove(...names) { names.forEach(n => classes.delete(n)); },
      toggle(name, force) {
        if (force === undefined) {
          if (classes.has(name)) { classes.delete(name); return false; }
          classes.add(name);
          return true;
        }
        if (force) classes.add(name);
        else classes.delete(name);
        return Boolean(force);
      },
      contains(n) { return classes.has(n); }
    },
    get className() { return [...classes].join(' '); },
    set className(val) {
      classes.clear();
      String(val || '').split(/\s+/).filter(Boolean).forEach(c => classes.add(c));
    },
    appendChild(child) {
      if (child.nodeType === 3) {
        children.push(child);
        return child;
      }
      child.parentElement = el;
      child.parentNode = el;
      child.isConnected = el.isConnected;
      children.push(child);
      return child;
    },
    remove() {
      el.isConnected = false;
      if (el.parentElement) {
        const idx = el.parentElement.children.indexOf(el);
        if (idx >= 0) el.parentElement.children.splice(idx, 1);
        el.parentElement = null;
        el.parentNode = null;
      }
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    hasAttribute(k) { return attrs.has(k); },
    removeAttribute(k) { attrs.delete(k); },
    getBoundingClientRect() { return { left: 200, right: 320, top: 8, bottom: 34, width: 120, height: 26 }; },
    contains(target) {
      let cur = target;
      while (cur) {
        if (cur === el) return true;
        cur = cur.parentElement;
      }
      return false;
    },
    click() {
      el.dispatchEvent({ type: 'click', target: el });
    },
    matches(selector) {
      return selector.split(',').some(p => matchesSimple(p));
    },
    querySelector(selector) {
      return el.querySelectorAll(selector)[0] || null;
    },
    querySelectorAll(selector) {
      const out = [];
      const walk = node => {
        for (const child of node.children || []) {
          if (child.nodeType === 1 && child.matches(selector)) out.push(child);
          walk(child);
        }
      };
      walk(el);
      return out;
    },
    addEventListener(type, fn, opts) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
      if (opts?.signal) {
        opts.signal.addEventListener('abort', () => listeners.get(type)?.delete(fn), { once: true });
      }
    },
    dispatchEvent(event) {
      const set = listeners.get(event.type);
      if (set) {
        for (const fn of [...set]) fn(event);
      }
    }
  };
  return el;
}

function createBtMockDoc(urlValue = 'https://www.google.com/') {
  const docListeners = new Map();
  const doc = {
    createElement(tag) { return createBtMockElement(tag); },
    createElementNS(_ns, tag) { return createBtMockElement(tag); },
    createTextNode(text) { return { nodeType: 3, textContent: String(text) }; },
    addEventListener(type, fn, opts) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
      if (opts?.signal) {
        opts.signal.addEventListener('abort', () => docListeners.get(type)?.delete(fn), { once: true });
      }
    },
    dispatchEvent(event) {
      const set = docListeners.get(event.type);
      if (set) {
        for (const fn of [...set]) fn(event);
      }
    },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); }
  };

  const winListeners = new Map();
  doc.defaultView = {
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener(type, fn, opts) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
      if (opts?.signal) {
        opts.signal.addEventListener('abort', () => winListeners.get(type)?.delete(fn), { once: true });
      }
    },
    dispatchEvent(event) {
      const set = winListeners.get(event.type);
      if (set) {
        for (const fn of [...set]) fn(event);
      }
    }
  };

  doc.documentElement = createBtMockElement('html');
  doc.head = createBtMockElement('head');
  doc.body = createBtMockElement('body');
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const browserHole = createBtMockElement('div');
  browserHole.setAttribute('data-browser-hole', 'true');
  browserHole.getBoundingClientRect = () => ({ left: 0, top: 40, right: 1120, bottom: 780, width: 1120, height: 740 });
  doc.body.appendChild(browserHole);

  const urlBar = createBtMockElement('div');
  urlBar.setAttribute('data-testid', 'browser-url-bar');
  const urlInput = createBtMockElement('input');
  urlInput.setAttribute('data-testid', 'browser-url-input');
  urlInput.value = urlValue;
  urlBar.appendChild(urlInput);
  doc.body.appendChild(urlBar);

  return { doc, urlBar, urlInput, browserHole };
}

test('browser toolbar mounts on browser-url-bar, applies presets with occluder popover, rotates, resets, and disposes cleanly', async () => {
  const { doc, urlBar } = createBtMockDoc('https://www.google.com/');
  const bridgeCalls = [];
  let activeEmulation = null;

  const toolbar = createBrowserToolbar(doc, {
    enabled: () => true,
    callBridge: async (action, params) => {
      bridgeCalls.push({ action, params });
      if (action === 'emulation.status') {
        return { ok: true, attached: Boolean(activeEmulation), emulation: activeEmulation };
      }
      if (action === 'emulation.apply') {
        let w = Number(params.width || 393);
        let h = Number(params.height || 852);
        if (params.orientation === 'landscape' && w < h) [w, h] = [h, w];
        if (params.orientation === 'portrait' && w > h) [w, h] = [h, w];
        const appliedScale = params.scale === 'auto'
          ? computeAgyViewportFitScale(w, h, { width: params.containerWidth, height: params.containerHeight })
          : Number(params.scale || 1);
        activeEmulation = {
          presetId: params.presetId || '',
          label: params.presetId === 'iphone-15-pro' ? 'iPhone 15 Pro' : `${w}×${h}`,
          width: w,
          height: h,
          orientation: w > h ? 'landscape' : 'portrait',
          deviceScaleFactor: params.deviceScaleFactor || 3,
          scale: params.scale || 'auto',
          appliedScale,
          mobile: params.mobile,
          touch: params.touch,
          uaMode: params.uaMode,
          colorScheme: params.colorScheme
        };
        return { ok: true, emulation: activeEmulation };
      }
      if (action === 'emulation.clear') {
        activeEmulation = null;
        return { ok: true, emulation: null };
      }
      return { ok: true };
    }
  });

  await new Promise(r => setTimeout(r, 10));
  assert.equal(toolbar.mode, 'mounted');
  assert.ok(urlBar.querySelector('[data-agy-browser-toolbar="true"]'));
  assert.ok(doc.querySelector('style[data-agy-browser-toolbar-style]'));

  const devTrigger = urlBar.querySelector('[data-testid="agy-browser-device-trigger"]');
  assert.ok(devTrigger);
  const initialClass = devTrigger.className;
  assert.equal(devTrigger.classList.contains('agy-button'), true);
  assert.equal(devTrigger.classList.contains('agy-button-icon'), true);
  assert.equal(devTrigger.children.length, 1);
  const triggerSvg = devTrigger.children[0];
  assert.equal(triggerSvg.tagName, 'SVG');
  assert.equal(triggerSvg.getAttribute('viewBox'), '0 0 24 24');
  assert.equal(triggerSvg.getAttribute('fill'), 'none');
  assert.equal(triggerSvg.getAttribute('stroke'), 'currentColor');
  assert.equal(urlBar.querySelector('[data-testid="agy-browser-rotate-btn"]'), null);
  assert.equal(urlBar.querySelector('[data-testid="agy-browser-reset-btn"]'), null);
  assert.equal(urlBar.querySelector('[data-testid="agy-browser-orient-pill"]'), null);
  assert.equal(urlBar.querySelector('[data-testid="agy-browser-devtools-trigger"]'), null);
  devTrigger.click();

  const popover = doc.body.querySelector('[data-agy-browser-popover="true"]');
  assert.ok(popover);
  assert.equal(popover.getAttribute('data-browser-occluder'), 'true');
  assert.equal(popover.querySelector('[data-testid="agy-browser-select-dpr"]'), null);
  assert.equal(popover.querySelector('[data-testid="agy-browser-select-scale"]'), null);
  assert.equal(popover.querySelector('[data-testid="agy-browser-select-scheme"]'), null);
  assert.equal(popover.querySelector('[data-testid="agy-browser-check-mobile"]'), null);
  assert.equal(popover.querySelector('[data-testid="agy-browser-check-touch"]'), null);
  const badgeEl = popover.querySelector('[data-testid="agy-browser-popover-badge"]');
  const wInput = popover.querySelector('[data-testid="agy-browser-input-w"]');
  const hInput = popover.querySelector('[data-testid="agy-browser-input-h"]');
  const orientToggleBtn = popover.querySelector('[data-testid="agy-browser-orient-toggle"]');
  assert.equal(popover.querySelector('[data-testid="agy-browser-orient-portrait"]'), null);
  assert.equal(popover.querySelector('[data-testid="agy-browser-orient-landscape"]'), null);
  assert.ok(orientToggleBtn);

  // Default open reflects actual current native browser viewport (1120x740 landscape desktop)
  assert.equal(badgeEl.textContent, '原生 1120×740');
  assert.equal(badgeEl.classList.contains('active'), false);
  assert.equal(wInput.value, '1120');
  assert.equal(hInput.value, '740');
  assert.equal(orientToggleBtn.getAttribute('data-orientation'), 'landscape');
  assert.equal(popover.querySelector('[data-preset-group="desktop"]').classList.contains('active'), true);

  // Switch category tab to mobile and click iPhone 15 Pro preset chip
  const mobileTab = popover.querySelector('[data-preset-group="mobile"]');
  assert.ok(mobileTab);
  mobileTab.click();
  const chip = popover.querySelector('[data-preset-id="iphone-15-pro"]');
  assert.ok(chip);
  chip.click();
  await new Promise(r => setTimeout(r, 10));

  assert.equal(toolbar.mode, 'emulating');
  assert.equal(devTrigger.className, initialClass);
  assert.equal(devTrigger.children.length, 1);
  assert.equal(badgeEl.textContent, '393×852 · 竖屏 · 86%');
  assert.equal(orientToggleBtn.getAttribute('data-orientation'), 'portrait');
  const applyCall = bridgeCalls.find(c => c.action === 'emulation.apply');
  assert.equal(applyCall.params.url, 'https://www.google.com/');
  assert.equal(applyCall.params.presetId, 'iphone-15-pro');
  assert.equal(applyCall.params.containerWidth, 1120);
  assert.equal(applyCall.params.containerHeight, 740);
  assert.equal(applyCall.params.touch, false);

  // Single orientation toggle switches to landscape (852x393 -> 100% fit) and back to portrait (393x852 -> 86%)
  orientToggleBtn.click();
  await new Promise(r => setTimeout(r, 10));
  assert.equal(badgeEl.textContent, '852×393 · 横屏');
  assert.equal(orientToggleBtn.getAttribute('data-orientation'), 'landscape');
  assert.equal(devTrigger.className, initialClass);
  assert.equal(devTrigger.children.length, 1);

  orientToggleBtn.click();
  await new Promise(r => setTimeout(r, 10));
  assert.equal(badgeEl.textContent, '393×852 · 竖屏 · 86%');
  assert.equal(orientToggleBtn.getAttribute('data-orientation'), 'portrait');

  // Switching category tab to tablet renders iPad Mini preset chip
  const tabletTab = popover.querySelector('[data-preset-group="tablet"]');
  assert.ok(tabletTab);
  tabletTab.click();
  assert.ok(popover.querySelector('[data-preset-id="ipad-mini"]'));

  // Popover reset button clears emulation and restores actual native viewport (1120x740 landscape desktop)
  const popResetBtn = popover.querySelector('[data-testid="agy-browser-popover-reset"]');
  assert.ok(popResetBtn);
  popResetBtn.click();
  await new Promise(r => setTimeout(r, 10));
  assert.equal(toolbar.mode, 'mounted');
  assert.equal(badgeEl.textContent, '原生 1120×740');
  assert.equal(wInput.value, '1120');
  assert.equal(hInput.value, '740');
  assert.equal(orientToggleBtn.getAttribute('data-orientation'), 'landscape');
  assert.equal(popover.querySelector('[data-preset-group="desktop"]').classList.contains('active'), true);
  assert.equal(devTrigger.className, initialClass);
  assert.equal(devTrigger.children.length, 1);

  // External DevTools button is removed
  assert.equal(popover.querySelector('[data-testid="agy-browser-popover-devtools"]'), null);

  // Escape closes popover
  assert.ok(doc.body.querySelector('[data-agy-browser-popover="true"]'));
  doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(doc.body.querySelector('[data-agy-browser-popover="true"]'), null);

  toolbar.dispose();
  assert.equal(toolbar.mode, 'idle');
  assert.equal(urlBar.querySelector('[data-agy-browser-toolbar="true"]'), null);
  assert.equal(doc.querySelector('style[data-agy-browser-toolbar-style]'), null);
});

test('browser toolbar sync does not rebuild preset chips or clobber inputs, and ignores stale status responses', async () => {
  const { doc, urlBar } = createBtMockDoc('http://localhost:3001/');
  let resolveSlowStatus = null;
  let activeEmulation = null;
  let statusCallCount = 0;

  const toolbar = createBrowserToolbar(doc, {
    enabled: () => true,
    callBridge: async (action, params) => {
      if (action === 'emulation.status') {
        statusCallCount += 1;
        if (statusCallCount === 2) {
          return new Promise(resolve => {
            resolveSlowStatus = resolve;
          });
        }
        return { ok: true, attached: Boolean(activeEmulation), emulation: activeEmulation };
      }
      if (action === 'emulation.apply') {
        activeEmulation = {
          presetId: params.presetId || '',
          label: 'iPhone 15 Pro',
          width: params.width || 393,
          height: params.height || 852,
          orientation: 'portrait',
          deviceScaleFactor: 3,
          colorScheme: 'auto'
        };
        return { ok: true, emulation: activeEmulation };
      }
      return { ok: true };
    }
  });

  await new Promise(r => setTimeout(r, 10));
  const trigger = urlBar.querySelector('[data-testid="agy-browser-device-trigger"]');
  trigger.click();

  const popover = doc.body.querySelector('[data-agy-browser-popover="true"]');
  const mobileTab = popover.querySelector('[data-preset-group="mobile"]');
  mobileTab.click();
  const chipBefore = popover.querySelector('[data-preset-id="iphone-15-pro"]');
  assert.ok(chipBefore);

  // Focus width input and edit value; repeated sync() must not rebuild chips or clobber input
  const wInput = popover.querySelector('[data-testid="agy-browser-input-w"]');
  wInput.value = '480';
  doc.activeElement = wInput;

  toolbar.sync();
  toolbar.sync();
  toolbar.sync();

  const chipAfter = popover.querySelector('[data-preset-id="iphone-15-pro"]');
  assert.equal(chipBefore, chipAfter);
  assert.equal(wInput.value, '480');
  doc.activeElement = null;

  // Click preset while slow openPopover emulation.status is still in-flight
  chipAfter.click();
  await new Promise(r => setTimeout(r, 10));
  assert.equal(toolbar.mode, 'emulating');

  // Resolve stale status response with null emulation; newer selection must be preserved
  resolveSlowStatus?.({ ok: true, attached: false, emulation: null });
  await new Promise(r => setTimeout(r, 10));
  assert.equal(toolbar.mode, 'emulating');
  assert.equal(chipAfter.classList.contains('active'), true);

  toolbar.dispose();
});

test('browser toolbar auto-refits scale on pane resize and skips redundant apply when scale is unchanged', async () => {
  const { doc, urlBar, browserHole } = createBtMockDoc('http://localhost:4000/');
  const applyCalls = [];
  let activeEmulation = null;
  const observerCallbacks = new Set();
  const PrevResizeObserver = globalThis.ResizeObserver;
  globalThis.ResizeObserver = class MockResizeObserver {
    constructor(cb) {
      this.cb = cb;
      observerCallbacks.add(cb);
    }
    observe() {}
    disconnect() {
      observerCallbacks.delete(this.cb);
    }
  };

  const toolbar = createBrowserToolbar(doc, {
    enabled: () => true,
    callBridge: async (action, params) => {
      if (action === 'emulation.status') {
        return { ok: true, attached: Boolean(activeEmulation), emulation: activeEmulation };
      }
      if (action === 'emulation.apply') {
        applyCalls.push(params);
        const w = Number(params.width || 1024);
        const h = Number(params.height || 1366);
        const appliedScale = computeAgyViewportFitScale(w, h, {
          width: params.containerWidth,
          height: params.containerHeight
        });
        activeEmulation = {
          presetId: params.presetId || '',
          label: 'iPad Pro',
          width: w,
          height: h,
          orientation: 'portrait',
          deviceScaleFactor: params.deviceScaleFactor || 2,
          scale: params.scale || 'auto',
          appliedScale,
          mobile: params.mobile,
          touch: params.touch,
          uaMode: params.uaMode,
          colorScheme: params.colorScheme
        };
        return { ok: true, emulation: activeEmulation };
      }
      return { ok: true };
    }
  });

  try {
    await new Promise(r => setTimeout(r, 10));
    const trigger = urlBar.querySelector('[data-testid="agy-browser-device-trigger"]');
    trigger.click();
    const popover = doc.body.querySelector('[data-agy-browser-popover="true"]');
    popover.querySelector('[data-preset-group="tablet"]').click();
    popover.querySelector('[data-preset-id="ipad-pro"]').click();
    await new Promise(r => setTimeout(r, 10));

    const badgeEl = popover.querySelector('[data-testid="agy-browser-popover-badge"]');
    assert.equal(applyCalls.length, 1);
    assert.equal(badgeEl.textContent, '1024×1366 · 竖屏 · 54%');

    // Minor resize that keeps fit scale at 0.54 must not issue a redundant bridge call
    browserHole.getBoundingClientRect = () => ({ left: 0, top: 40, right: 1120, bottom: 781, width: 1120, height: 741 });
    for (const cb of observerCallbacks) cb();
    await new Promise(r => setTimeout(r, 160));
    assert.equal(applyCalls.length, 1);

    // Larger resize to 1120x546 drops fit scale to 0.39 and updates badge
    browserHole.getBoundingClientRect = () => ({ left: 0, top: 40, right: 1120, bottom: 586, width: 1120, height: 546 });
    for (const cb of observerCallbacks) cb();
    await new Promise(r => setTimeout(r, 160));
    assert.equal(applyCalls.length, 2);
    assert.equal(applyCalls[1].containerWidth, 1120);
    assert.equal(applyCalls[1].containerHeight, 546);
    assert.equal(applyCalls[1].touch, false);
    assert.equal(badgeEl.textContent, '1024×1366 · 竖屏 · 39%');
  } finally {
    toolbar.dispose();
    globalThis.ResizeObserver = PrevResizeObserver;
  }
});

test('browser toolbar refits after restoring emulation status and serializes refit with clearEmulation', async () => {
  const { doc, urlBar, browserHole } = createBtMockDoc('http://localhost:4005/');
  const callLog = [];
  let pendingRefitResolve = null;
  let activeEmulation = {
    presetId: 'ipad-pro',
    label: 'iPad Pro',
    width: 1024,
    height: 1366,
    orientation: 'portrait',
    deviceScaleFactor: 2,
    scale: 'auto',
    appliedScale: 0.54,
    mobile: true,
    touch: false,
    uaMode: 'ios',
    colorScheme: 'auto'
  };
  const observerCallbacks = new Set();
  const PrevResizeObserver = globalThis.ResizeObserver;
  globalThis.ResizeObserver = class MockResizeObserver {
    constructor(cb) {
      this.cb = cb;
      observerCallbacks.add(cb);
    }
    observe() {}
    disconnect() {
      observerCallbacks.delete(this.cb);
    }
  };

  // Remount over already-emulated page with smaller pane (546px height -> needs 0.39 instead of 0.54)
  browserHole.getBoundingClientRect = () => ({ left: 0, top: 40, right: 1120, bottom: 586, width: 1120, height: 546 });

  const toolbar = createBrowserToolbar(doc, {
    enabled: () => true,
    callBridge: async (action, params) => {
      callLog.push({ action, params });
      if (action === 'emulation.status') {
        return { ok: true, attached: Boolean(activeEmulation), targetId: 'tab-4005', emulation: activeEmulation };
      }
      if (action === 'emulation.apply') {
        const exec = () => {
          const appliedScale = computeAgyViewportFitScale(params.width, params.height, {
            width: params.containerWidth,
            height: params.containerHeight
          });
          activeEmulation = { ...activeEmulation, appliedScale };
          return { ok: true, targetId: 'tab-4005', emulation: activeEmulation };
        };
        if (callLog.filter(c => c.action === 'emulation.apply').length === 2) {
          return new Promise(resolve => {
            pendingRefitResolve = () => resolve(exec());
          });
        }
        return exec();
      }
      if (action === 'emulation.clear') {
        activeEmulation = null;
        return { ok: true, emulation: null };
      }
      return { ok: true };
    }
  });

  try {
    // Status restoration triggers auto-refit with strict targetId binding
    await new Promise(r => setTimeout(r, 170));
    const firstRefit = callLog.find(c => c.action === 'emulation.apply');
    assert.ok(firstRefit);
    assert.equal(firstRefit.params.targetId, 'tab-4005');
    assert.equal(firstRefit.params.strictTarget, true);
    assert.equal(activeEmulation.appliedScale, 0.39);

    // Start a second refit that stays in flight, then click Restore Default -> clearEmulation runs after and clears emulation cleanly
    browserHole.getBoundingClientRect = () => ({ left: 0, top: 40, right: 1120, bottom: 440, width: 1120, height: 400 });
    for (const cb of observerCallbacks) cb();
    await new Promise(r => setTimeout(r, 150));

    urlBar.querySelector('[data-testid="agy-browser-device-trigger"]').click();
    const resetBtn = doc.body.querySelector('[data-testid="agy-browser-popover-reset"]');
    resetBtn.click();
    await new Promise(r => setTimeout(r, 20));
    // Clear must wait behind in-flight refit rather than interleaving
    assert.equal(callLog.filter(c => c.action === 'emulation.clear').length, 0);

    pendingRefitResolve?.();
    await new Promise(r => setTimeout(r, 30));
    assert.equal(callLog.filter(c => c.action === 'emulation.clear').length, 1);
    assert.equal(activeEmulation, null);
    assert.equal(toolbar.mode, 'mounted');
  } finally {
    toolbar.dispose();
    globalThis.ResizeObserver = PrevResizeObserver;
  }
});

test('browser toolbar guards auto-refit against target switch, in-flight apply/clear, disable, and draft edits', async () => {
  const { doc, urlBar, urlInput, browserHole } = createBtMockDoc('http://localhost:4001/');
  const applyCalls = [];
  let enabled = true;
  let activeEmulation = null;
  let pendingApplyResolve = null;
  const observerCallbacks = new Set();
  const PrevResizeObserver = globalThis.ResizeObserver;
  globalThis.ResizeObserver = class MockResizeObserver {
    constructor(cb) {
      this.cb = cb;
      observerCallbacks.add(cb);
    }
    observe() {}
    disconnect() {
      observerCallbacks.delete(this.cb);
    }
  };

  const toolbar = createBrowserToolbar(doc, {
    enabled: () => enabled,
    callBridge: async (action, params) => {
      if (action === 'emulation.status') {
        return { ok: true, attached: Boolean(activeEmulation), emulation: activeEmulation };
      }
      if (action === 'emulation.apply') {
        applyCalls.push(params);
        const makeResult = () => {
          const w = Number(params.width || 393);
          const h = Number(params.height || 852);
          const appliedScale = computeAgyViewportFitScale(w, h, {
            width: params.containerWidth,
            height: params.containerHeight
          });
          activeEmulation = {
            presetId: params.presetId || '',
            label: 'iPhone 15 Pro',
            width: w,
            height: h,
            orientation: 'portrait',
            deviceScaleFactor: params.deviceScaleFactor || 3,
            scale: params.scale || 'auto',
            appliedScale,
            mobile: params.mobile,
            touch: params.touch,
            uaMode: params.uaMode,
            colorScheme: params.colorScheme
          };
          return { ok: true, emulation: activeEmulation };
        };
        if (applyCalls.length === 1) {
          return new Promise(resolve => {
            pendingApplyResolve = () => resolve(makeResult());
          });
        }
        return makeResult();
      }
      if (action === 'emulation.clear') {
        activeEmulation = null;
        return { ok: true, emulation: null };
      }
      return { ok: true };
    }
  });

  try {
    await new Promise(r => setTimeout(r, 10));
    const trigger = urlBar.querySelector('[data-testid="agy-browser-device-trigger"]');
    trigger.click();
    const popover = doc.body.querySelector('[data-agy-browser-popover="true"]');
    popover.querySelector('[data-preset-group="mobile"]').click();
    popover.querySelector('[data-preset-id="iphone-15-pro"]').click();
    await new Promise(r => setTimeout(r, 10));
    assert.equal(applyCalls.length, 1);

    // Pane shrinks while first Apply is still in flight -> must recheck after Apply settles
    browserHole.getBoundingClientRect = () => ({ left: 0, top: 40, right: 1120, bottom: 540, width: 1120, height: 500 });
    for (const cb of observerCallbacks) cb();
    await new Promise(r => setTimeout(r, 150));
    assert.equal(applyCalls.length, 1);

    pendingApplyResolve?.();
    await new Promise(r => setTimeout(r, 180));
    assert.equal(applyCalls.length, 2);
    assert.equal(applyCalls[1].containerHeight, 500);

    // Draft dimension edit must be preserved during scale-only refit
    const wInput = popover.querySelector('[data-testid="agy-browser-input-w"]');
    wInput.value = '500';
    wInput.dispatchEvent({ type: 'input' });
    browserHole.getBoundingClientRect = () => ({ left: 0, top: 40, right: 1120, bottom: 440, width: 1120, height: 400 });
    for (const cb of observerCallbacks) cb();
    await new Promise(r => setTimeout(r, 160));
    assert.equal(applyCalls.length, 3);
    assert.equal(wInput.value, '500');
    assert.equal(popover.querySelector('[data-preset-id="iphone-15-pro"]').classList.contains('active'), false);

    // Switching URL during debounce must cancel refit and not apply to new target
    browserHole.getBoundingClientRect = () => ({ left: 0, top: 40, right: 1120, bottom: 340, width: 1120, height: 300 });
    for (const cb of observerCallbacks) cb();
    urlInput.value = 'http://localhost:4002/';
    toolbar.sync();
    await new Promise(r => setTimeout(r, 160));
    assert.equal(applyCalls.length, 3);

    // Disabling toolbar stops window resize refits
    enabled = false;
    toolbar.sync();
    doc.defaultView.dispatchEvent({ type: 'resize' });
    await new Promise(r => setTimeout(r, 160));
    assert.equal(applyCalls.length, 3);
  } finally {
    toolbar.dispose();
    globalThis.ResizeObserver = PrevResizeObserver;
  }
});
