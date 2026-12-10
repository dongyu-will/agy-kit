import test from 'node:test';
import assert from 'node:assert/strict';
import { createSidebarHoverRail, isSidebarHoverRailLocked } from '../lib/native-sidebar-rail.mjs';

function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function createMockElement(tagName, doc) {
  const attrs = new Map();
  const children = [];
  const classes = new Set();
  const listeners = new Map();
  const styleProps = new Map();

  const matchesSimple = sel => {
    const s = sel.trim();
    if (!s) return false;
    if (s === ':hover') return Boolean(el.hovered);
    if (s === ':focus-visible') return Boolean(el.focusVisible);
    if (/^[a-z][a-z0-9-]*$/i.test(s)) return el.tagName === s.toUpperCase();
    if (s.startsWith('.')) return classes.has(s.slice(1));
    const tagAttr = s.match(/^([a-z0-9-]+)\[([^\]=]+)(?:="([^"]*)")?\]$/i);
    if (tagAttr) {
      const [, tag, name, val] = tagAttr;
      if (el.tagName !== tag.toUpperCase()) return false;
      if (!attrs.has(name)) return false;
      return val === undefined ? true : attrs.get(name) === val;
    }
    const attrMatch = s.match(/^\[([^\]=]+)(?:="([^"]*)")?\]$/);
    if (attrMatch) {
      const [, name, val] = attrMatch;
      if (!attrs.has(name)) return false;
      return val === undefined ? true : attrs.get(name) === val;
    }
    if (/^(?:\[[^\]]+\])+$/.test(s)) {
      const parts = s.match(/\[[^\]]+\]/g) || [];
      return parts.every(part => matchesSimple(part));
    }
    const roleSplit = s.match(/^(\[[^\]]+\])\s+(\[[^\]]+\])$/);
    if (roleSplit) {
      return matchesSimple(roleSplit[2]) && Boolean(el.parentElement?.closest?.(roleSplit[1]));
    }
    return false;
  };

  const el = {
    tagName: tagName.toUpperCase(),
    isConnected: true,
    hovered: false,
    parentElement: null,
    parentNode: null,
    children,
    textContent: '',
    rect: { left: 0, top: 0, width: 260, height: 600, right: 260, bottom: 600 },
    computedStyle: { display: 'block', visibility: 'visible', opacity: '1', pointerEvents: 'auto' },
    style: {
      width: '',
      visibility: '',
      setProperty(k, v) { styleProps.set(k, String(v)); },
      removeProperty(k) { styleProps.delete(k); },
      getPropertyValue(k) { return styleProps.get(k) || ''; }
    },
    classList: {
      add(...names) { names.forEach(n => classes.add(n)); },
      remove(...names) { names.forEach(n => classes.delete(n)); },
      contains(n) { return classes.has(n); }
    },
    get firstElementChild() { return children[0] || null; },
    appendChild(child) {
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
    getBoundingClientRect() { return el.rect; },
    contains(target) {
      if (!target) return false;
      let cur = target;
      while (cur) {
        if (cur === el) return true;
        cur = cur.parentElement;
      }
      return false;
    },
    matches(selector) {
      return selector.split(',').some(part => matchesSimple(part));
    },
    closest(selector) {
      let cur = el;
      while (cur) {
        if (cur.matches(selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    querySelector(selector) {
      return el.querySelectorAll(selector)[0] || null;
    },
    querySelectorAll(selector) {
      const out = [];
      const walk = node => {
        for (const child of node.children) {
          if (child.matches(selector)) out.push(child);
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
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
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

function createSidebarMockDoc() {
  const docListeners = new Map();
  const doc = {
    activeElement: null,
    visibilityState: 'visible',
    createElement(tag) { return createMockElement(tag, doc); },
    addEventListener(type, fn, opts) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
      if (opts?.signal) {
        opts.signal.addEventListener('abort', () => docListeners.get(type)?.delete(fn), { once: true });
      }
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent(event) {
      const set = docListeners.get(event.type);
      if (set) {
        for (const fn of [...set]) fn(event);
      }
    },
    querySelector(sel) {
      return doc.documentElement.querySelector(sel);
    },
    querySelectorAll(sel) {
      return doc.documentElement.querySelectorAll(sel);
    },
    getElementById(id) {
      if (!id) return null;
      return doc.documentElement.querySelector(`[id="${id}"]`);
    }
  };

  const winListeners = new Map();
  doc.defaultView = {
    getComputedStyle(el) { return el.computedStyle; },
    addEventListener(type, fn, opts) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
      if (opts?.signal) {
        opts.signal.addEventListener('abort', () => winListeners.get(type)?.delete(fn), { once: true });
      }
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    }
  };

  doc.documentElement = createMockElement('html', doc);
  doc.head = createMockElement('head', doc);
  doc.body = createMockElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const sheet = createMockElement('div', doc);
  sheet.classList.add('agy-sheet');
  sheet.setAttribute('data-sidebar-closed', 'true');

  const split = createMockElement('div', doc);
  split.setAttribute('data-testid', 'sidebar-split');
  const slot = createMockElement('div', doc);
  slot.style.width = '0px';
  slot.style.visibility = 'hidden';
  slot.rect = { left: 0, top: 0, width: 48, height: 600, right: 48, bottom: 600 };

  const inner = createMockElement('div', doc);
  inner.rect = { left: 0, top: 0, width: 256, height: 600, right: 256, bottom: 600 };

  const nav = createMockElement('nav', doc);
  nav.setAttribute('role', 'navigation');
  nav.setAttribute('aria-label', 'Sidebar');
  const header = createMockElement('div', doc);
  header.rect = { left: 0, top: 0, width: 256, height: 40, right: 256, bottom: 40 };
  nav.appendChild(header);

  inner.appendChild(nav);
  slot.appendChild(inner);
  split.appendChild(slot);
  split.appendChild(sheet);
  doc.body.appendChild(split);

  return { doc, sheet, split, slot, inner, nav };
}

test('sidebar rail transitions collapsed -> floating -> collapsed, respects cooldown and occluder, and disposes cleanly', async () => {
  const { doc, slot, nav } = createSidebarMockDoc();
  const rail = createSidebarHoverRail(doc, { openDelayMs: 10, closeDelayMs: 10 });
  assert.equal(rail.mode, 'collapsed');
  assert.equal(doc.documentElement.getAttribute('data-agy-sidebar-rail'), 'collapsed');
  assert.ok(doc.querySelector('style[data-agy-sidebar-rail-style]'));

  doc.dispatchEvent({ type: 'pointermove', clientX: 20, clientY: 120, target: slot });
  await wait(30);
  assert.equal(rail.mode, 'collapsed');

  await wait(360);
  doc.dispatchEvent({ type: 'pointermove', clientX: 20, clientY: 120, target: slot });
  await wait(30);
  assert.equal(rail.mode, 'floating');
  assert.equal(doc.documentElement.getAttribute('data-agy-sidebar-rail'), 'floating');
  assert.equal(nav.getAttribute('data-browser-occluder'), 'true');

  doc.dispatchEvent({ type: 'pointermove', clientX: 400, clientY: 120, target: doc.body });
  await wait(30);
  assert.equal(rail.mode, 'collapsed');
  assert.equal(nav.getAttribute('data-browser-occluder'), null);

  doc.dispatchEvent({ type: 'dragenter', target: slot });
  assert.equal(rail.mode, 'floating');
  doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(rail.mode, 'collapsed');

  rail.dispose();
  assert.equal(doc.documentElement.getAttribute('data-agy-sidebar-rail'), null);
  assert.equal(doc.querySelector('style[data-agy-sidebar-rail-style]'), null);
  assert.equal(doc.documentElement.style.getPropertyValue('--agy-rail-width'), '');
  assert.equal(nav.getAttribute('data-browser-occluder'), null);
});

test('isSidebarHoverRailLocked prevents closing when input is focused or portaled menu is visible', async () => {
  const { doc, slot, nav } = createSidebarMockDoc();
  const rail = createSidebarHoverRail(doc, { openDelayMs: 10, closeDelayMs: 10 });

  doc.dispatchEvent({ type: 'dragenter', target: slot });
  assert.equal(rail.mode, 'floating');

  const input = doc.createElement('input');
  nav.appendChild(input);
  doc.activeElement = input;
  assert.equal(isSidebarHoverRailLocked(doc, nav), true);

  doc.dispatchEvent({ type: 'pointermove', clientX: 400, clientY: 120, target: doc.body });
  await wait(30);
  assert.equal(rail.mode, 'floating');

  doc.activeElement = null;
  const menu = doc.createElement('div');
  menu.setAttribute('role', 'menu');
  doc.body.appendChild(menu);
  assert.equal(isSidebarHoverRailLocked(doc, nav), true);

  doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(rail.mode, 'floating');

  menu.remove();
  assert.equal(isSidebarHoverRailLocked(doc, nav), false);
  doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(rail.mode, 'collapsed');

  rail.dispose();
});

test('pointerdown inside nav during floating width transition does not collapse rail', () => {
  const { doc, slot, inner, nav } = createSidebarMockDoc();
  const rail = createSidebarHoverRail(doc, { openDelayMs: 10, closeDelayMs: 10 });

  doc.dispatchEvent({ type: 'dragenter', target: slot });
  assert.equal(rail.mode, 'floating');

  inner.rect = { left: 0, top: 0, width: 100, height: 600, right: 100, bottom: 600 };
  const item = doc.createElement('button');
  nav.appendChild(item);

  doc.dispatchEvent({ type: 'pointerdown', clientX: 180, clientY: 120, target: item });
  assert.equal(rail.mode, 'floating');

  rail.dispose();
});

test('repeated sidebar rail sync in collapsed mode avoids redundant root style and attr writes', () => {
  const { doc } = createSidebarMockDoc();
  const rail = createSidebarHoverRail(doc, { openDelayMs: 10, closeDelayMs: 10 });
  assert.equal(rail.mode, 'collapsed');

  let attrWrites = 0;
  let styleWrites = 0;
  const origSetAttr = doc.documentElement.setAttribute.bind(doc.documentElement);
  const origSetProp = doc.documentElement.style.setProperty.bind(doc.documentElement.style);
  doc.documentElement.setAttribute = (k, v) => {
    attrWrites += 1;
    origSetAttr(k, v);
  };
  doc.documentElement.style.setProperty = (k, v) => {
    styleWrites += 1;
    origSetProp(k, v);
  };

  rail.sync();
  rail.sync();
  rail.sync();

  assert.equal(attrWrites, 0);
  assert.equal(styleWrites, 0);

  const railCss = doc.querySelector('style[data-agy-sidebar-rail-style]')?.textContent || '';
  assert.match(railCss, /\[role="navigation"\] > :first-child[\s\S]*app-region:\s*no-drag\s*!important/);
  assert.match(railCss, /:is\(span\.truncate,\s*kbd,\s*\.agy-sidebar-shortcut-hint\)/);

  rail.dispose();
});

test('isSidebarHoverRailLocked ignores tooltips, closing/non-interactive popups, main-content dialogs, and inline nav controls', () => {
  const { doc, nav } = createSidebarMockDoc();

  const tooltipPopper = doc.createElement('div');
  tooltipPopper.setAttribute('data-radix-popper-content-wrapper', '');
  const tooltip = doc.createElement('div');
  tooltip.setAttribute('role', 'tooltip');
  tooltipPopper.appendChild(tooltip);
  doc.body.appendChild(tooltipPopper);
  assert.equal(isSidebarHoverRailLocked(doc, nav), false);
  tooltipPopper.remove();

  const closingMenu = doc.createElement('div');
  closingMenu.setAttribute('role', 'menu');
  closingMenu.setAttribute('data-state', 'closed');
  doc.body.appendChild(closingMenu);
  assert.equal(isSidebarHoverRailLocked(doc, nav), false);
  closingMenu.remove();

  const nonInteractivePopper = doc.createElement('div');
  nonInteractivePopper.setAttribute('data-radix-popper-content-wrapper', '');
  const content = doc.createElement('div');
  content.computedStyle.pointerEvents = 'none';
  nonInteractivePopper.appendChild(content);
  doc.body.appendChild(nonInteractivePopper);
  assert.equal(isSidebarHoverRailLocked(doc, nav), false);
  nonInteractivePopper.remove();

  const mainBody = doc.createElement('div');
  mainBody.setAttribute('data-main-content-body', 'true');
  const mainDialog = doc.createElement('div');
  mainDialog.setAttribute('role', 'dialog');
  mainBody.appendChild(mainDialog);
  doc.body.appendChild(mainBody);
  assert.equal(isSidebarHoverRailLocked(doc, nav), false);
  mainBody.remove();

  const inlinePanel = doc.createElement('div');
  inlinePanel.setAttribute('id', 'inline-group-1');
  const inlineBtn = doc.createElement('button');
  inlineBtn.setAttribute('aria-haspopup', 'true');
  inlineBtn.setAttribute('aria-expanded', 'true');
  inlineBtn.setAttribute('aria-controls', 'inline-group-1');
  nav.appendChild(inlineBtn);
  nav.appendChild(inlinePanel);
  assert.equal(isSidebarHoverRailLocked(doc, nav), false);
});

test('floating rail retries close automatically once a portaled menu closes, and cancels if pointer re-enters', async () => {
  const { doc, slot, nav } = createSidebarMockDoc();
  const rail = createSidebarHoverRail(doc, { openDelayMs: 10, closeDelayMs: 15, unlockRecheckMs: 15 });

  await wait(360);
  doc.dispatchEvent({ type: 'pointermove', clientX: 20, clientY: 120, target: slot });
  await wait(25);
  assert.equal(rail.mode, 'floating');

  const menu = doc.createElement('div');
  menu.setAttribute('role', 'menu');
  doc.body.appendChild(menu);

  doc.dispatchEvent({ type: 'pointermove', clientX: 400, clientY: 120, target: doc.body });
  await wait(30);
  assert.equal(rail.mode, 'floating');

  menu.remove();
  await wait(45);
  assert.equal(rail.mode, 'collapsed');

  await wait(360);
  doc.dispatchEvent({ type: 'pointermove', clientX: 20, clientY: 120, target: slot });
  await wait(25);
  assert.equal(rail.mode, 'floating');

  const menu2 = doc.createElement('div');
  menu2.setAttribute('role', 'menu');
  doc.body.appendChild(menu2);
  doc.dispatchEvent({ type: 'pointermove', clientX: 400, clientY: 120, target: doc.body });
  await wait(25);

  doc.dispatchEvent({ type: 'pointermove', clientX: 80, clientY: 120, target: nav });
  menu2.remove();
  await wait(45);
  assert.equal(rail.mode, 'floating');

  rail.dispose();
});

test('pointerout to iframe or null (WebContentsView) and top clipped slot strip close floating rail', async () => {
  const { doc, slot, nav } = createSidebarMockDoc();
  const rail = createSidebarHoverRail(doc, { openDelayMs: 10, closeDelayMs: 15 });

  await wait(360);
  doc.dispatchEvent({ type: 'pointermove', clientX: 20, clientY: 120, target: slot });
  await wait(25);
  assert.equal(rail.mode, 'floating');

  doc.dispatchEvent({ type: 'pointerout', target: nav, relatedTarget: null, clientX: 260, clientY: 120 });
  await wait(35);
  assert.equal(rail.mode, 'collapsed');

  await wait(360);
  doc.dispatchEvent({ type: 'pointermove', clientX: 20, clientY: 120, target: slot });
  await wait(25);
  assert.equal(rail.mode, 'floating');

  doc.dispatchEvent({ type: 'pointermove', clientX: 20, clientY: 16, target: slot });
  await wait(35);
  assert.equal(rail.mode, 'collapsed');

  rail.dispose();
});

test('dragend and visibilitychange hidden close floating rail', async () => {
  const { doc, slot } = createSidebarMockDoc();
  const rail = createSidebarHoverRail(doc, { openDelayMs: 10, closeDelayMs: 15 });

  doc.dispatchEvent({ type: 'dragenter', target: slot });
  assert.equal(rail.mode, 'floating');

  doc.dispatchEvent({ type: 'dragend', target: slot });
  await wait(35);
  assert.equal(rail.mode, 'collapsed');

  doc.dispatchEvent({ type: 'dragenter', target: slot });
  assert.equal(rail.mode, 'floating');

  doc.visibilityState = 'hidden';
  doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(rail.mode, 'collapsed');

  rail.dispose();
});

test('sync stale-hover watchdog collapses stuck floating rail when native hover is gone', async () => {
  const { doc, slot, nav } = createSidebarMockDoc();
  const rail = createSidebarHoverRail(doc, {
    openDelayMs: 10,
    closeDelayMs: 15,
    staleFloatingGraceMs: 20
  });

  await wait(360);
  slot.hovered = true;
  nav.hovered = true;
  doc.dispatchEvent({ type: 'pointermove', clientX: 20, clientY: 120, target: slot });
  await wait(25);
  assert.equal(rail.mode, 'floating');

  slot.hovered = false;
  nav.hovered = false;
  await wait(30);
  rail.sync();
  await wait(35);
  assert.equal(rail.mode, 'collapsed');

  rail.dispose();
});

test('sync during closeDelayMs preserves hysteresis instead of collapsing immediately', async () => {
  const { doc, slot, nav } = createSidebarMockDoc();
  const rail = createSidebarHoverRail(doc, { openDelayMs: 10, closeDelayMs: 80 });

  await wait(360);
  doc.dispatchEvent({ type: 'pointermove', clientX: 20, clientY: 120, target: slot });
  await wait(25);
  assert.equal(rail.mode, 'floating');

  doc.dispatchEvent({ type: 'pointermove', clientX: 300, clientY: 120, target: doc.body });
  await wait(15);
  rail.sync();
  assert.equal(rail.mode, 'floating');

  doc.dispatchEvent({ type: 'pointermove', clientX: 120, clientY: 120, target: nav });
  await wait(90);
  assert.equal(rail.mode, 'floating');

  rail.dispose();
});

test('pre-existing document.body dialog and modal dialog do not lock floating rail', async () => {
  const { doc, slot } = createSidebarMockDoc();

  const preDialog = doc.createElement('div');
  preDialog.setAttribute('role', 'dialog');
  doc.body.appendChild(preDialog);

  const rail = createSidebarHoverRail(doc, { openDelayMs: 10, closeDelayMs: 15 });
  await wait(360);
  doc.dispatchEvent({ type: 'pointermove', clientX: 20, clientY: 120, target: slot });
  await wait(25);
  assert.equal(rail.mode, 'floating');

  doc.dispatchEvent({ type: 'pointermove', clientX: 500, clientY: 300, target: preDialog });
  await wait(35);
  assert.equal(rail.mode, 'collapsed');

  await wait(360);
  doc.dispatchEvent({ type: 'pointermove', clientX: 20, clientY: 120, target: slot });
  await wait(25);
  assert.equal(rail.mode, 'floating');

  const modalDialog = doc.createElement('div');
  modalDialog.setAttribute('role', 'dialog');
  modalDialog.setAttribute('aria-modal', 'true');
  doc.body.appendChild(modalDialog);
  doc.dispatchEvent({ type: 'pointermove', clientX: 500, clientY: 300, target: modalDialog });
  await wait(35);
  assert.equal(rail.mode, 'collapsed');

  rail.dispose();
});

test('pointerout from collapsed rail to adjacent iframe cancels pending open', async () => {
  const { doc, slot } = createSidebarMockDoc();
  const iframe = doc.createElement('iframe');
  doc.body.appendChild(iframe);

  const rail = createSidebarHoverRail(doc, { openDelayMs: 40, closeDelayMs: 15 });
  await wait(360);

  doc.dispatchEvent({ type: 'pointermove', clientX: 20, clientY: 120, target: slot });
  doc.dispatchEvent({ type: 'pointerout', target: slot, relatedTarget: iframe, clientX: 50, clientY: 120 });
  await wait(60);
  assert.equal(rail.mode, 'collapsed');

  rail.dispose();
});

test('dragenter while floating cancels pending dragleave close, and drop inside nav hands off to pointer watchdog', async () => {
  const { doc, slot, nav } = createSidebarMockDoc();
  const rail = createSidebarHoverRail(doc, {
    openDelayMs: 10,
    closeDelayMs: 30,
    staleFloatingGraceMs: 20
  });

  doc.dispatchEvent({ type: 'dragenter', target: slot });
  assert.equal(rail.mode, 'floating');

  doc.dispatchEvent({ type: 'dragleave', target: nav, relatedTarget: doc.body });
  await wait(10);
  doc.dispatchEvent({ type: 'dragenter', target: nav });
  await wait(40);
  assert.equal(rail.mode, 'floating');

  doc.dispatchEvent({ type: 'drop', clientX: 80, clientY: 120, target: nav });
  assert.equal(rail.mode, 'floating');

  slot.hovered = true;
  nav.hovered = true;
  doc.dispatchEvent({ type: 'pointermove', clientX: 80, clientY: 120, target: nav });

  slot.hovered = false;
  nav.hovered = false;
  await wait(30);
  rail.sync();
  await wait(45);
  assert.equal(rail.mode, 'collapsed');

  rail.dispose();
});

test('focusout into portaled sidebar menu does not schedule premature close', async () => {
  const { doc, slot, nav } = createSidebarMockDoc();
  const rail = createSidebarHoverRail(doc, { openDelayMs: 10, closeDelayMs: 15, unlockRecheckMs: 15 });

  await wait(360);
  doc.dispatchEvent({ type: 'pointermove', clientX: 20, clientY: 120, target: slot });
  await wait(25);
  assert.equal(rail.mode, 'floating');

  const btn = doc.createElement('button');
  nav.appendChild(btn);
  doc.activeElement = btn;

  const menu = doc.createElement('div');
  menu.setAttribute('role', 'menu');
  const menuItem = doc.createElement('div');
  menu.appendChild(menuItem);
  doc.body.appendChild(menu);

  doc.activeElement = menuItem;
  doc.dispatchEvent({ type: 'focusout', target: btn });
  await wait(65);
  assert.equal(rail.mode, 'floating');

  doc.activeElement = btn;
  menu.remove();
  await wait(45);
  assert.equal(rail.mode, 'floating');

  rail.dispose();
});

test('ancestor inactive attributes and space-separated aria-controls do not lock rail', () => {
  const { doc, nav } = createSidebarMockDoc();

  const portalWrapper = doc.createElement('div');
  portalWrapper.setAttribute('data-base-ui-portal', '');
  portalWrapper.setAttribute('inert', '');
  const innerMenu = doc.createElement('div');
  innerMenu.setAttribute('role', 'menu');
  portalWrapper.appendChild(innerMenu);
  doc.body.appendChild(portalWrapper);
  assert.equal(isSidebarHoverRailLocked(doc, nav), false);
  portalWrapper.remove();

  const panelA = doc.createElement('div');
  panelA.setAttribute('id', 'inline-a');
  const panelB = doc.createElement('div');
  panelB.setAttribute('id', 'inline-b');
  const toggleBtn = doc.createElement('button');
  toggleBtn.setAttribute('aria-haspopup', 'true');
  toggleBtn.setAttribute('aria-expanded', 'true');
  toggleBtn.setAttribute('aria-controls', 'inline-a inline-b');
  nav.appendChild(toggleBtn);
  nav.appendChild(panelA);
  nav.appendChild(panelB);
  assert.equal(isSidebarHoverRailLocked(doc, nav), false);
});

test('pointerdown outside shortens active close timer, and drag originating inside nav defers close until pointerup', async () => {
  const { doc, slot, nav } = createSidebarMockDoc();
  const rail = createSidebarHoverRail(doc, { openDelayMs: 10, closeDelayMs: 200, unlockRecheckMs: 20 });

  await wait(360);
  doc.dispatchEvent({ type: 'pointermove', clientX: 20, clientY: 120, target: slot });
  await wait(25);
  assert.equal(rail.mode, 'floating');

  doc.dispatchEvent({ type: 'pointerdown', clientX: 120, clientY: 120, target: nav });
  doc.dispatchEvent({ type: 'pointermove', clientX: 320, clientY: 120, buttons: 1, target: doc.body });
  await wait(230);
  assert.equal(rail.mode, 'floating');

  doc.dispatchEvent({ type: 'pointerup', clientX: 320, clientY: 120, target: doc.body });
  await wait(230);
  assert.equal(rail.mode, 'collapsed');

  await wait(360);
  doc.dispatchEvent({ type: 'pointermove', clientX: 20, clientY: 120, target: slot });
  await wait(25);
  assert.equal(rail.mode, 'floating');

  const menu = doc.createElement('div');
  menu.setAttribute('role', 'menu');
  doc.body.appendChild(menu);
  doc.dispatchEvent({ type: 'pointermove', clientX: 400, clientY: 120, target: doc.body });
  await wait(10);
  doc.dispatchEvent({ type: 'pointerdown', clientX: 400, clientY: 120, target: doc.body });
  menu.remove();
  await wait(90);
  assert.equal(rail.mode, 'collapsed');

  rail.dispose();
});

test('expanded aria-haspopup trigger controlling modal dialog or closing popup does not lock rail', () => {
  const { doc, nav } = createSidebarMockDoc();

  const modal = doc.createElement('div');
  modal.setAttribute('id', 'modal-1');
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  const modalBtn = doc.createElement('button');
  modalBtn.setAttribute('aria-haspopup', 'dialog');
  modalBtn.setAttribute('aria-expanded', 'true');
  modalBtn.setAttribute('aria-controls', 'modal-1');
  nav.appendChild(modalBtn);
  doc.body.appendChild(modal);
  assert.equal(isSidebarHoverRailLocked(doc, nav), false);
  modalBtn.remove();
  modal.remove();

  const closingMenu = doc.createElement('div');
  closingMenu.setAttribute('id', 'closing-menu-1');
  closingMenu.setAttribute('role', 'menu');
  closingMenu.setAttribute('data-state', 'closed');
  const closingBtn = doc.createElement('button');
  closingBtn.setAttribute('aria-haspopup', 'menu');
  closingBtn.setAttribute('aria-expanded', 'true');
  closingBtn.setAttribute('aria-controls', 'closing-menu-1');
  nav.appendChild(closingBtn);
  doc.body.appendChild(closingMenu);
  assert.equal(isSidebarHoverRailLocked(doc, nav), false);
  closingBtn.remove();
  closingMenu.remove();

  const openMenu = doc.createElement('div');
  openMenu.setAttribute('id', 'open-menu-1');
  openMenu.setAttribute('role', 'menu');
  const openBtn = doc.createElement('button');
  openBtn.setAttribute('aria-haspopup', 'menu');
  openBtn.setAttribute('aria-expanded', 'true');
  openBtn.setAttribute('aria-controls', 'open-menu-1');
  nav.appendChild(openBtn);
  doc.body.appendChild(openMenu);
  assert.equal(isSidebarHoverRailLocked(doc, nav), true);
});

test('focusout originating outside floating surface does not close floating rail', async () => {
  const { doc, slot, nav } = createSidebarMockDoc();
  const rail = createSidebarHoverRail(doc, { openDelayMs: 10, closeDelayMs: 15 });

  doc.dispatchEvent({ type: 'dragenter', target: slot });
  assert.equal(rail.mode, 'floating');

  const outsideBtn = doc.createElement('button');
  doc.body.appendChild(outsideBtn);
  doc.activeElement = doc.body;
  doc.dispatchEvent({ type: 'focusout', target: outsideBtn });
  await wait(80);
  assert.equal(rail.mode, 'floating');

  const navBtn = doc.createElement('button');
  nav.appendChild(navBtn);
  doc.activeElement = outsideBtn;
  doc.dispatchEvent({ type: 'focusout', target: navBtn });
  await wait(80);
  assert.equal(rail.mode, 'collapsed');

  rail.dispose();
});

test('ghost-open is prevented when pointer un-hovers before openDelayMs expires', async () => {
  const { doc, slot } = createSidebarMockDoc();
  const rail = createSidebarHoverRail(doc, { openDelayMs: 40, closeDelayMs: 15 });

  await wait(360);
  slot.hovered = true;
  doc.dispatchEvent({ type: 'pointermove', clientX: 20, clientY: 120, target: slot });
  slot.hovered = false;
  await wait(60);
  assert.equal(rail.mode, 'collapsed');

  rail.dispose();
});

test('outside content container halo and WebContentsView pointerout close floating rail', async () => {
  const { doc, slot, inner } = createSidebarMockDoc();
  inner.rect = { left: 0, top: 0, width: 256, height: 600, right: 256, bottom: 600 };
  const mainBody = doc.createElement('div');
  mainBody.setAttribute('data-main-content-body', 'true');
  doc.body.appendChild(mainBody);

  const rail = createSidebarHoverRail(doc, { openDelayMs: 10, closeDelayMs: 15 });
  await wait(360);
  doc.dispatchEvent({ type: 'pointermove', clientX: 20, clientY: 120, target: slot });
  await wait(25);
  assert.equal(rail.mode, 'floating');

  doc.dispatchEvent({ type: 'pointermove', clientX: 258, clientY: 120, target: mainBody });
  await wait(35);
  assert.equal(rail.mode, 'collapsed');

  await wait(360);
  doc.dispatchEvent({ type: 'pointermove', clientX: 20, clientY: 120, target: slot });
  await wait(25);
  assert.equal(rail.mode, 'floating');

  doc.dispatchEvent({ type: 'pointerout', target: mainBody, relatedTarget: null, clientX: 265, clientY: 120 });
  await wait(35);
  assert.equal(rail.mode, 'collapsed');

  rail.dispose();
});

test('moving from nav into clipped top slot strip closes floating rail', async () => {
  const { doc, slot, nav } = createSidebarMockDoc();
  const rail = createSidebarHoverRail(doc, { openDelayMs: 10, closeDelayMs: 15 });

  await wait(360);
  doc.dispatchEvent({ type: 'pointermove', clientX: 20, clientY: 120, target: slot });
  await wait(25);
  assert.equal(rail.mode, 'floating');

  doc.dispatchEvent({ type: 'pointerout', target: nav, relatedTarget: slot, clientX: 20, clientY: 38 });
  await wait(35);
  assert.equal(rail.mode, 'collapsed');

  rail.dispose();
});

test('floating watchdog collapses rail when menu closes and Radix restores focus-visible to nav trigger', async () => {
  const { doc, slot, nav } = createSidebarMockDoc();
  const triggerBtn = doc.createElement('button');
  nav.appendChild(triggerBtn);

  const rail = createSidebarHoverRail(doc, {
    openDelayMs: 10,
    closeDelayMs: 15,
    staleFloatingGraceMs: 25,
    watchdogIntervalMs: 25
  });

  await wait(360);
  slot.hovered = true;
  nav.hovered = true;
  doc.dispatchEvent({ type: 'pointermove', clientX: 20, clientY: 120, target: slot });
  await wait(25);
  assert.equal(rail.mode, 'floating');

  const menu = doc.createElement('div');
  menu.setAttribute('role', 'menu');
  doc.body.appendChild(menu);

  slot.hovered = false;
  nav.hovered = false;
  menu.remove();
  triggerBtn.focusVisible = true;
  doc.activeElement = triggerBtn;

  await wait(110);
  assert.equal(rail.mode, 'collapsed');

  rail.dispose();
});

test('right-click inside nav does not stick pointerDownInsideFloating and wheel outside closes rail', async () => {
  const { doc, slot, nav } = createSidebarMockDoc();
  const mainBody = doc.createElement('div');
  mainBody.setAttribute('data-main-content-body', 'true');
  doc.body.appendChild(mainBody);

  const rail = createSidebarHoverRail(doc, { openDelayMs: 10, closeDelayMs: 15 });
  await wait(360);
  doc.dispatchEvent({ type: 'pointermove', clientX: 20, clientY: 120, target: slot });
  await wait(25);
  assert.equal(rail.mode, 'floating');

  doc.dispatchEvent({ type: 'pointerdown', button: 2, clientX: 80, clientY: 120, target: nav });
  doc.dispatchEvent({ type: 'pointermove', clientX: 400, clientY: 120, buttons: 1, target: mainBody });
  await wait(35);
  assert.equal(rail.mode, 'collapsed');

  await wait(360);
  doc.dispatchEvent({ type: 'pointermove', clientX: 20, clientY: 120, target: slot });
  await wait(25);
  assert.equal(rail.mode, 'floating');

  doc.dispatchEvent({ type: 'wheel', clientX: 80, clientY: 120, target: nav });
  await wait(30);
  assert.equal(rail.mode, 'floating');

  doc.dispatchEvent({ type: 'wheel', clientX: 400, clientY: 120, target: mainBody });
  await wait(35);
  assert.equal(rail.mode, 'collapsed');

  rail.dispose();
});

test('abandoned drag and unmounted focused element are recovered by floating watchdog', async () => {
  const { doc, slot, nav } = createSidebarMockDoc();
  const rail = createSidebarHoverRail(doc, {
    openDelayMs: 10,
    closeDelayMs: 15,
    staleFloatingGraceMs: 25,
    staleDragGraceMs: 45,
    watchdogIntervalMs: 20
  });

  doc.dispatchEvent({ type: 'dragenter', target: slot });
  assert.equal(rail.mode, 'floating');

  await wait(20);
  doc.dispatchEvent({ type: 'dragover', target: nav });
  assert.equal(rail.mode, 'floating');

  await wait(110);
  assert.equal(rail.mode, 'collapsed');

  const focusBtn = doc.createElement('button');
  focusBtn.focusVisible = true;
  nav.appendChild(focusBtn);
  doc.activeElement = focusBtn;
  doc.dispatchEvent({ type: 'focusin', target: focusBtn });
  assert.equal(rail.mode, 'floating');

  focusBtn.remove();
  doc.activeElement = doc.body;
  await wait(90);
  assert.equal(rail.mode, 'collapsed');

  rail.dispose();
});

test('false-lock hardening ignores pre-existing triggers, orphaned aria-controls, outside-controlled popups, and non-sidebar dialogs', async () => {
  const { doc, slot, nav } = createSidebarMockDoc();

  const preTrigger = doc.createElement('button');
  preTrigger.setAttribute('aria-haspopup', 'menu');
  preTrigger.setAttribute('aria-expanded', 'true');
  nav.appendChild(preTrigger);

  const rail = createSidebarHoverRail(doc, { openDelayMs: 10, closeDelayMs: 15 });
  await wait(360);
  doc.dispatchEvent({ type: 'pointermove', clientX: 20, clientY: 120, target: slot });
  await wait(25);
  assert.equal(rail.mode, 'floating');

  doc.dispatchEvent({ type: 'pointermove', clientX: 400, clientY: 120, target: doc.body });
  await wait(35);
  assert.equal(rail.mode, 'collapsed');
  preTrigger.remove();

  const orphanTrigger = doc.createElement('button');
  orphanTrigger.setAttribute('aria-haspopup', 'menu');
  orphanTrigger.setAttribute('aria-expanded', 'true');
  orphanTrigger.setAttribute('aria-controls', 'missing-popup-id');
  nav.appendChild(orphanTrigger);
  assert.equal(isSidebarHoverRailLocked(doc, nav), false);
  orphanTrigger.remove();

  const header = doc.createElement('div');
  header.setAttribute('data-main-content-header', 'true');
  const headerTrigger = doc.createElement('button');
  headerTrigger.setAttribute('aria-haspopup', 'menu');
  headerTrigger.setAttribute('aria-expanded', 'true');
  headerTrigger.setAttribute('aria-controls', 'header-menu-1');
  header.appendChild(headerTrigger);
  doc.body.appendChild(header);
  const headerMenu = doc.createElement('div');
  headerMenu.setAttribute('id', 'header-menu-1');
  headerMenu.setAttribute('role', 'menu');
  doc.body.appendChild(headerMenu);
  assert.equal(isSidebarHoverRailLocked(doc, nav), false);
  headerMenu.remove();
  header.remove();

  const largeDialog = doc.createElement('div');
  largeDialog.setAttribute('role', 'dialog');
  largeDialog.rect = { left: 200, top: 100, width: 520, height: 400, right: 720, bottom: 500 };
  doc.body.appendChild(largeDialog);
  assert.equal(isSidebarHoverRailLocked(doc, nav), false);
  largeDialog.remove();

  const farDialog = doc.createElement('div');
  farDialog.setAttribute('role', 'dialog');
  farDialog.rect = { left: 420, top: 80, width: 220, height: 180, right: 640, bottom: 260 };
  doc.body.appendChild(farDialog);
  assert.equal(isSidebarHoverRailLocked(doc, nav), false);
  farDialog.remove();

  const closedAncestor = doc.createElement('div');
  closedAncestor.setAttribute('data-state', 'closed');
  const nestedMenu = doc.createElement('div');
  nestedMenu.setAttribute('role', 'menu');
  closedAncestor.appendChild(nestedMenu);
  doc.body.appendChild(closedAncestor);
  assert.equal(isSidebarHoverRailLocked(doc, nav), false);
  closedAncestor.remove();

  const fadedMenu = doc.createElement('div');
  fadedMenu.setAttribute('role', 'menu');
  fadedMenu.computedStyle.opacity = '0.001';
  doc.body.appendChild(fadedMenu);
  assert.equal(isSidebarHoverRailLocked(doc, nav), false);
  fadedMenu.remove();

  rail.dispose();
});

test('MutationObserver ignores terminal and control page mutations to prevent scroll jank', async () => {
  const prevMutationObserver = globalThis.MutationObserver;
  const observers = [];
  globalThis.MutationObserver = class {
    constructor(cb) {
      this.cb = cb;
      observers.push(this);
    }
    observe() {}
    disconnect() {}
  };

  try {
    const { doc } = createSidebarMockDoc();
    const termPage = doc.createElement('div');
    termPage.setAttribute('data-agy-terminal-page', 'true');
    const termRow = doc.createElement('div');
    termPage.appendChild(termRow);
    doc.body.appendChild(termPage);

    let syncCalls = 0;
    const rail = createSidebarHoverRail(doc, {
      openDelayMs: 10,
      closeDelayMs: 15,
      enabled: () => {
        syncCalls += 1;
        return true;
      }
    });
    syncCalls = 0;

    // Mutations inside [data-agy-terminal-page] must not schedule sync
    const bodyObserver = observers[0];
    assert.ok(bodyObserver);
    bodyObserver.cb([{ target: termRow, type: 'childList' }]);
    await wait(30);
    assert.equal(syncCalls, 0);

    // Mutations outside ignored regions still schedule sync
    const outsideNode = doc.createElement('div');
    doc.body.appendChild(outsideNode);
    bodyObserver.cb([{ target: outsideNode, type: 'childList' }]);
    await wait(30);
    assert.ok(syncCalls >= 1);

    rail.dispose();
  } finally {
    if (prevMutationObserver === undefined) delete globalThis.MutationObserver;
    else globalThis.MutationObserver = prevMutationObserver;
  }
});
