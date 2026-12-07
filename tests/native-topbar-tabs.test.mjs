import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createTopBarUnifiedTabs,
  extractConversationTitle,
  readNativeSidePanelTabs
} from '../lib/native-topbar-tabs.mjs';

function createTopBarMockElement(tagName) {
  const attrs = new Map();
  const children = [];
  const classes = new Set();
  const listeners = new Map();
  const styleProps = new Map();

  const matchesSimple = sel => {
    const s = sel.trim();
    if (!s) return false;
    if (/^[a-z][a-z0-9-]*$/i.test(s)) return el.tagName === s.toUpperCase();
    const nthMatch = s.match(/^:nth-child\((\d+)\)$/);
    if (nthMatch) {
      const idx = Number(nthMatch[1]) - 1;
      return Boolean(el.parentElement && el.parentElement.children[idx] === el);
    }
    if (s.startsWith('.')) return classes.has(s.slice(1));
    const tagAttr = s.match(/^([a-z0-9-]+)\[([^\]=^]+)(\^)?(?:="([^"]*)")?\]$/i);
    if (tagAttr) {
      const [, tag, name, prefix, val] = tagAttr;
      if (el.tagName !== tag.toUpperCase()) return false;
      if (!attrs.has(name)) return false;
      if (val === undefined) return true;
      const cur = attrs.get(name);
      return prefix === '^' ? cur.startsWith(val) : cur === val;
    }
    const notAttr = s.match(/^([a-z0-9-]+):not\(\[([^\]]+)\]\)$/i);
    if (notAttr) {
      const [, tag, attr] = notAttr;
      return el.tagName === tag.toUpperCase() && !attrs.has(attr);
    }
    const attrMatches = [...s.matchAll(/\[([^\]=^]+)(\^)?(?:="([^"]*)")?\]/g)];
    if (attrMatches.length > 0 && attrMatches.map(m => m[0]).join('') === s) {
      return attrMatches.every(([, name, prefix, val]) => {
        if (!attrs.has(name)) return false;
        if (val === undefined) return true;
        const cur = attrs.get(name);
        return prefix === '^' ? cur.startsWith(val) : cur === val;
      });
    }
    return false;
  };

  const el = {
    tagName: tagName.toUpperCase(),
    isConnected: true,
    parentElement: null,
    parentNode: null,
    children,
    textContent: '',
    innerHTML: '',
    title: '',
    type: '',
    clicked: 0,
    style: {
      setProperty(k, v) { styleProps.set(k, String(v)); },
      removeProperty(k) { styleProps.delete(k); },
      getPropertyValue(k) { return styleProps.get(k) || ''; }
    },
    classList: {
      add(...names) { names.forEach(n => classes.add(n)); },
      remove(...names) { names.forEach(n => classes.delete(n)); },
      contains(n) { return classes.has(n); }
    },
    get className() { return [...classes].join(' '); },
    set className(val) {
      classes.clear();
      String(val || '').split(/\s+/).filter(Boolean).forEach(c => classes.add(c));
    },
    get firstChild() { return children[0] || null; },
    get firstElementChild() { return children[0] || null; },
    appendChild(child) {
      child.parentElement = el;
      child.parentNode = el;
      child.isConnected = el.isConnected;
      children.push(child);
      return child;
    },
    insertBefore(child, ref) {
      child.parentElement = el;
      child.parentNode = el;
      child.isConnected = el.isConnected;
      const idx = ref ? children.indexOf(ref) : -1;
      if (idx >= 0) children.splice(idx, 0, child);
      else children.push(child);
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
    cloneNode(deep) {
      const copy = createTopBarMockElement(el.tagName);
      for (const [k, v] of attrs) copy.setAttribute(k, v);
      copy.className = el.className;
      copy.textContent = el.textContent;
      if (deep) {
        for (const c of children) copy.appendChild(c.cloneNode(true));
      }
      return copy;
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    hasAttribute(k) { return attrs.has(k); },
    removeAttribute(k) { attrs.delete(k); },
    click() {
      el.clicked++;
      el.dispatchEvent({ type: 'click', target: el, stopPropagation() {} });
    },
    matches(selector) {
      return selector.split(',').some(part => {
        const trimmed = part.trim();
        if (trimmed.includes('>')) {
          const chain = trimmed.split('>').map(p => p.trim());
          let cur = el;
          for (let i = chain.length - 1; i >= 0; i--) {
            if (!cur || !cur.matches(chain[i])) return false;
            cur = cur.parentElement;
          }
          return true;
        }
        const parts = trimmed.split(/\s+/);
        if (!matchesSimple(parts[parts.length - 1])) return false;
        let cur = el.parentElement;
        for (let i = parts.length - 2; i >= 0; i--) {
          cur = cur?.closest?.(parts[i]) || null;
          if (!cur) return false;
          cur = cur.parentElement;
        }
        return true;
      });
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

function createTopBarMockDoc({ pathname = '/c/conv-1', search = '', lang = 'zh-CN' } = {}) {
  const docListeners = new Map();
  const doc = {
    createElement(tag) { return createTopBarMockElement(tag); },
    createElementNS(_ns, tag) { return createTopBarMockElement(tag); },
    addEventListener(type, fn, opts) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
      if (opts?.signal) {
        opts.signal.addEventListener('abort', () => docListeners.get(type)?.delete(fn), { once: true });
      }
    },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
    dispatchEvent(event) {
      const set = docListeners.get(event.type);
      if (set) {
        for (const fn of [...set]) {
          if (event._immediateStopped) break;
          fn(event);
        }
      }
    },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); }
  };

  doc.defaultView = {
    location: { pathname, search },
    navigator: { language: lang },
    addEventListener() {},
    removeEventListener() {}
  };

  doc.documentElement = createTopBarMockElement('html');
  doc.documentElement.setAttribute('lang', lang);
  doc.head = createTopBarMockElement('head');
  doc.body = createTopBarMockElement('body');
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const sheet = createTopBarMockElement('div');
  sheet.classList.add('agy-sheet');
  sheet.setAttribute('data-side-panel-maximized', 'true');
  sheet.setAttribute('data-side-panel-docked', 'true');

  const mainHdr = createTopBarMockElement('div');
  mainHdr.setAttribute('data-main-content-header', 'true');
  const mainHdrInner = createTopBarMockElement('div');
  const mainHdrLeft = createTopBarMockElement('div');
  const mainHdrRight = createTopBarMockElement('div');
  mainHdrRight.getBoundingClientRect = () => ({ width: 164, height: 32 });
  mainHdrInner.appendChild(mainHdrLeft);
  mainHdrInner.appendChild(mainHdrRight);
  mainHdr.appendChild(mainHdrInner);

  const toggleAuxBtn = createTopBarMockElement('button');
  toggleAuxBtn.setAttribute('data-testid', 'toggle-aux-sidebar');
  const toggleMaxBtn = createTopBarMockElement('button');
  toggleMaxBtn.setAttribute('data-testid', 'toggle-maximize-pane');
  mainHdrRight.appendChild(toggleAuxBtn);
  mainHdrRight.appendChild(toggleMaxBtn);

  const sideBody = createTopBarMockElement('div');
  sideBody.setAttribute('data-side-panel-body', 'true');

  const strip = createTopBarMockElement('div');
  strip.setAttribute('data-side-panel-strip', 'true');
  strip.setAttribute('data-active-tab-id', 'tab-files');

  const addTab = (id, title, { active = false, closable = true } = {}) => {
    const tab = createTopBarMockElement('div');
    tab.classList.add('agy-aux-tab');
    if (active) tab.classList.add('bg-secondary');
    const selectBtn = createTopBarMockElement('button');
    selectBtn.setAttribute('data-tab-id', id);
    selectBtn.setAttribute('title', title);
    selectBtn.textContent = title;
    const svg = createTopBarMockElement('svg');
    svg.innerHTML = `<path d="${id}"/>`;
    selectBtn.appendChild(svg);
    tab.appendChild(selectBtn);
    if (closable) {
      const closeBtn = createTopBarMockElement('button');
      tab.appendChild(closeBtn);
    }
    strip.appendChild(tab);
    return tab;
  };

  addTab('tab-files', 'Files', { active: true });
  const newTabBtn = createTopBarMockElement('button');
  newTabBtn.setAttribute('data-testid', 'side-panel-new-tab-button');
  strip.appendChild(newTabBtn);

  sheet.appendChild(mainHdr);
  sheet.appendChild(sideBody);
  sheet.appendChild(strip);
  doc.body.appendChild(sheet);

  return { doc, sheet, mainHdr, mainHdrLeft, mainHdrRight, toggleAuxBtn, toggleMaxBtn, sideBody, strip, addTab };
}

test('extractConversationTitle handles breadcrumbs, single-segment route, and sidebar fallback', () => {
  const { doc, mainHdrLeft } = createTopBarMockDoc({ pathname: '/c/conv-1' });

  const segProj = doc.createElement('span');
  segProj.setAttribute('data-testid', 'breadcrumb-segment');
  segProj.setAttribute('aria-label', 'Project: MyApp');
  segProj.textContent = 'MyApp';
  const segConv = doc.createElement('span');
  segConv.setAttribute('data-testid', 'breadcrumb-segment');
  segConv.setAttribute('aria-label', 'Conversation: Fix Tabs');
  segConv.textContent = 'Fix Tabs';
  mainHdrLeft.appendChild(segProj);
  mainHdrLeft.appendChild(segConv);

  assert.deepEqual(extractConversationTitle(doc), { title: 'Fix Tabs', project: 'MyApp' });

  // Single-segment breadcrumb on /c/... route
  segProj.remove();
  segConv.removeAttribute('aria-label');
  segConv.textContent = 'Single Title';
  assert.deepEqual(extractConversationTitle(doc), { title: 'Single Title', project: '' });

  // Sidebar fallback when no breadcrumbs exist
  segConv.remove();
  const row = doc.createElement('div');
  row.setAttribute('data-testid', 'conversation-row-sidebar');
  row.setAttribute('data-selected', 'true');
  const link = doc.createElement('a');
  link.textContent = 'Sidebar Chat Title';
  row.appendChild(link);
  doc.body.appendChild(row);
  assert.deepEqual(extractConversationTitle(doc), { title: 'Sidebar Chat Title', project: '' });
});

test('readNativeSidePanelTabs parses native tabs and ignores injected conv slot', () => {
  const { doc, strip } = createTopBarMockDoc();
  const fakeConvSlot = doc.createElement('div');
  fakeConvSlot.classList.add('agy-aux-tab');
  fakeConvSlot.setAttribute('data-agy-topbar-conv-slot', 'true');
  strip.insertBefore(fakeConvSlot, strip.firstElementChild);

  const tabs = readNativeSidePanelTabs(strip);
  assert.equal(tabs.length, 1);
  assert.equal(tabs[0].id, 'tab-files');
  assert.equal(tabs[0].title, 'Files');
  assert.equal(tabs[0].active, true);
  assert.equal(tabs[0].closable, true);
  assert.match(tabs[0].iconSig, /^svg:/);
});

test('topbar unified tabs switch between maximized side panel and main chat, and mirror tabs when collapsed', () => {
  const { doc, sheet, mainHdrLeft, sideBody, strip, addTab } = createTopBarMockDoc({
    pathname: '/c/conv-1',
    lang: 'en-US'
  });

  const seg = doc.createElement('span');
  seg.setAttribute('data-testid', 'breadcrumb-segment');
  seg.setAttribute('aria-label', 'Conversation: Polish Plugin');
  seg.textContent = 'Polish Plugin';
  mainHdrLeft.appendChild(seg);

  const topbar = createTopBarUnifiedTabs(doc);
  assert.equal(topbar.mode, 'maximized');
  assert.equal(doc.documentElement.getAttribute('data-agy-unified-topbar'), 'maximized');

  const convBtn = strip.querySelector('[data-testid="agy-topbar-conversation-tab"]');
  assert.ok(convBtn);
  assert.equal(convBtn.getAttribute('aria-label'), 'Switch to conversation: Polish Plugin');

  // Clicking conversation tab enters main-chat view
  convBtn.click();
  assert.equal(doc.documentElement.getAttribute('data-agy-topbar-view'), 'main-chat');
  assert.equal(sideBody.classList.contains('agy-utab-body-hidden'), true);

  // Opening a new tab while in main-chat switches back to side-panel view
  addTab('tab-review', 'Review');
  topbar.sync();
  assert.equal(doc.documentElement.getAttribute('data-agy-topbar-view'), null);
  assert.equal(sideBody.classList.contains('agy-utab-body-hidden'), false);

  // Undocking and un-maximizing enters conversation mode with mirrored tabs
  sheet.setAttribute('data-side-panel-maximized', 'false');
  sheet.setAttribute('data-side-panel-docked', 'false');
  topbar.sync();
  assert.equal(topbar.mode, 'conversation');
  assert.ok(mainHdrLeft.querySelector('[data-testid="agy-topbar-side-tabs"]'));
  assert.equal(mainHdrLeft.querySelectorAll('[data-agy-mirror-tab-id]').length, 2);

  // onConversationNavigate marks pending chat and sets main-chat when maximized
  sheet.setAttribute('data-side-panel-maximized', 'true');
  sheet.setAttribute('data-side-panel-docked', 'true');
  topbar.onConversationNavigate('conv-2');
  assert.equal(doc.documentElement.getAttribute('data-agy-utab-pending-chat'), 'true');
  assert.equal(doc.documentElement.getAttribute('data-agy-topbar-view'), 'main-chat');

  topbar.dispose();
  assert.equal(doc.documentElement.getAttribute('data-agy-unified-topbar'), null);
  assert.equal(doc.documentElement.getAttribute('data-agy-topbar-view'), null);
  assert.equal(doc.documentElement.getAttribute('data-agy-utab-pending-chat'), null);
  assert.equal(doc.documentElement.style.getPropertyValue('--agy-topbar-strip-pr'), '');
  assert.equal(doc.querySelector('style[data-agy-topbar-tabs-style]'), null);
});

test('clicking toggle-aux-sidebar in maximized main-chat view restores docked side panel instead of closing it', () => {
  const { doc, sheet, mainHdrLeft, toggleAuxBtn, toggleMaxBtn, sideBody, strip } = createTopBarMockDoc({
    pathname: '/c/conv-1',
    lang: 'zh-CN'
  });

  const seg = doc.createElement('span');
  seg.setAttribute('data-testid', 'breadcrumb-segment');
  seg.setAttribute('aria-label', 'Conversation: Test Chat');
  seg.textContent = 'Test Chat';
  mainHdrLeft.appendChild(seg);

  const topbar = createTopBarUnifiedTabs(doc);
  const styleNode = doc.querySelector('style[data-agy-topbar-tabs-style]');
  assert.ok(styleNode);
  assert.match(styleNode.textContent, /\[data-testid="toggle-aux-sidebar"\][\s\S]*pointer-events:\s*auto/);

  // Enter main-chat view while natively maximized
  const convBtn = strip.querySelector('[data-testid="agy-topbar-conversation-tab"]');
  convBtn.click();
  assert.equal(doc.documentElement.getAttribute('data-agy-topbar-view'), 'main-chat');
  assert.equal(sideBody.classList.contains('agy-utab-body-hidden'), true);
  assert.equal(doc.documentElement.style.getPropertyValue('--agy-topbar-strip-pr'), '172px');

  // Clicking toggle-aux-sidebar in maximized + main-chat should intercept and un-maximize
  let prevented = 0;
  let stopped = 0;
  let immediateStopped = 0;
  const maxClicksBefore = toggleMaxBtn.clicked;
  const ev = {
    type: 'click',
    target: toggleAuxBtn,
    preventDefault() { prevented++; },
    stopPropagation() { stopped++; },
    stopImmediatePropagation() { immediateStopped++; ev._immediateStopped = true; }
  };
  doc.dispatchEvent(ev);

  assert.equal(prevented, 1);
  assert.equal(stopped, 1);
  assert.equal(immediateStopped, 1);
  assert.equal(doc.documentElement.getAttribute('data-agy-topbar-view'), null);
  assert.equal(sideBody.classList.contains('agy-utab-body-hidden'), false);
  assert.equal(toggleMaxBtn.clicked, maxClicksBefore + 1);
  assert.equal(doc.documentElement.style.getPropertyValue('--agy-topbar-strip-pr'), '');

  // When mainChatActive is false, clicking toggle-aux-sidebar should NOT be intercepted
  let prevented2 = 0;
  let stopped2 = 0;
  const maxClicksBefore2 = toggleMaxBtn.clicked;
  doc.dispatchEvent({
    type: 'click',
    target: toggleAuxBtn,
    preventDefault() { prevented2++; },
    stopPropagation() { stopped2++; },
    stopImmediatePropagation() { stopped2++; }
  });
  assert.equal(prevented2, 0);
  assert.equal(stopped2, 0);
  assert.equal(toggleMaxBtn.clicked, maxClicksBefore2);

  // Clicking toggle-maximize-pane while in main-chat exits main-chat without preventing native click
  convBtn.click();
  assert.equal(doc.documentElement.getAttribute('data-agy-topbar-view'), 'main-chat');
  let maxPrevented = 0;
  let maxStopped = 0;
  doc.dispatchEvent({
    type: 'click',
    target: toggleMaxBtn,
    preventDefault() { maxPrevented++; },
    stopPropagation() { maxStopped++; }
  });
  assert.equal(maxPrevented, 0);
  assert.equal(maxStopped, 0);
  assert.equal(doc.documentElement.getAttribute('data-agy-topbar-view'), null);
  assert.equal(sheet.getAttribute('data-side-panel-maximized'), 'true');

  topbar.dispose();
});

test('clicking a mirrored tab in conversation mode opens aux sidebar before clicking native tab', () => {
  const { doc, sheet, mainHdrLeft, toggleAuxBtn, strip } = createTopBarMockDoc({
    pathname: '/c/conv-1'
  });
  sheet.setAttribute('data-side-panel-maximized', 'false');
  sheet.setAttribute('data-side-panel-docked', 'false');

  const seg = doc.createElement('span');
  seg.setAttribute('data-testid', 'breadcrumb-segment');
  seg.setAttribute('aria-label', 'Conversation: Test Chat');
  seg.textContent = 'Test Chat';
  mainHdrLeft.appendChild(seg);

  const topbar = createTopBarUnifiedTabs(doc);
  assert.equal(topbar.mode, 'conversation');

  const callOrder = [];
  const origAuxClick = toggleAuxBtn.click.bind(toggleAuxBtn);
  toggleAuxBtn.click = () => {
    callOrder.push('toggle-aux-sidebar');
    origAuxClick();
  };
  const nativeTabBtn = strip.querySelector('button[data-tab-id="tab-files"]');
  const origTabClick = nativeTabBtn.click.bind(nativeTabBtn);
  nativeTabBtn.click = () => {
    callOrder.push('tab-files');
    origTabClick();
  };

  const mirrorBtn = mainHdrLeft.querySelector('[data-agy-mirror-tab-id="tab-files"]');
  assert.ok(mirrorBtn);
  mirrorBtn.click();

  assert.deepEqual(callOrder, ['toggle-aux-sidebar', 'tab-files']);

  topbar.dispose();
});

test('empty and new conversations stay visible when side panel is maximized', () => {
  const { doc, mainHdrLeft, sideBody, strip } = createTopBarMockDoc({
    pathname: '/c/conv-1',
    lang: 'zh-CN'
  });

  const segConv = doc.createElement('span');
  segConv.setAttribute('data-testid', 'breadcrumb-segment');
  segConv.setAttribute('aria-label', 'Conversation: Active Chat');
  segConv.textContent = 'Active Chat';
  mainHdrLeft.appendChild(segConv);

  const nav = doc.createElement('div');
  nav.setAttribute('role', 'navigation');
  const newConvLink = doc.createElement('a');
  newConvLink.setAttribute('data-testid', 'new-conversation-button');
  newConvLink.setAttribute('href', '/');
  nav.appendChild(newConvLink);
  const projectNewLink = doc.createElement('a');
  projectNewLink.setAttribute('href', '/?project=proj-2');
  nav.appendChild(projectNewLink);
  doc.body.appendChild(nav);

  const topbar = createTopBarUnifiedTabs(doc);
  assert.equal(topbar.mode, 'maximized');
  assert.equal(doc.documentElement.getAttribute('data-agy-topbar-view'), null);

  // Navigate to empty "/" route without conversation breadcrumb
  segConv.remove();
  doc.defaultView.location.pathname = '/';
  doc.defaultView.location.search = '';
  topbar.sync();

  assert.equal(topbar.mode, 'maximized');
  assert.equal(doc.documentElement.getAttribute('data-agy-unified-topbar'), 'maximized');
  assert.equal(doc.documentElement.getAttribute('data-agy-topbar-view'), 'main-chat');
  assert.equal(sideBody.classList.contains('agy-utab-body-hidden'), true);
  const convBtn = strip.querySelector('[data-testid="agy-topbar-conversation-tab"]');
  assert.ok(convBtn);
  assert.equal(convBtn.querySelector('.agy-aux-tab-title')?.textContent, '新建会话');

  // Switch back to side panel tab, then click new-conversation link in sidebar
  const filesTabBtn = strip.querySelector('button[data-tab-id="tab-files"]');
  doc.dispatchEvent({ type: 'click', target: filesTabBtn });
  assert.equal(doc.documentElement.getAttribute('data-agy-topbar-view'), null);
  assert.equal(sideBody.classList.contains('agy-utab-body-hidden'), false);

  doc.dispatchEvent({ type: 'click', target: newConvLink });
  assert.equal(doc.documentElement.getAttribute('data-agy-topbar-view'), 'main-chat');
  assert.equal(sideBody.classList.contains('agy-utab-body-hidden'), true);

  // Switch back to side panel tab, then click project new-conversation link ("/?project=proj-2")
  doc.dispatchEvent({ type: 'click', target: filesTabBtn });
  assert.equal(doc.documentElement.getAttribute('data-agy-topbar-view'), null);

  doc.dispatchEvent({ type: 'click', target: projectNewLink });
  assert.equal(doc.documentElement.getAttribute('data-agy-topbar-view'), 'main-chat');
  assert.equal(sideBody.classList.contains('agy-utab-body-hidden'), true);

  // Navigate to "/?project=proj-2" with only a Project breadcrumb
  doc.defaultView.location.pathname = '/';
  doc.defaultView.location.search = '?project=proj-2';
  const segProj = doc.createElement('span');
  segProj.setAttribute('data-testid', 'breadcrumb-segment');
  segProj.setAttribute('aria-label', 'Project: MyApp');
  segProj.textContent = 'MyApp';
  mainHdrLeft.appendChild(segProj);
  topbar.sync();

  assert.equal(topbar.mode, 'maximized');
  assert.equal(doc.documentElement.getAttribute('data-agy-topbar-view'), 'main-chat');
  assert.equal(convBtn.title, 'MyApp / 新建会话');

  // Navigate to non-conversation route ("/settings") exits unified topbar mode
  segProj.remove();
  doc.defaultView.location.pathname = '/settings';
  doc.defaultView.location.search = '';
  topbar.sync();

  assert.equal(topbar.mode, '');
  assert.equal(doc.documentElement.getAttribute('data-agy-unified-topbar'), null);
  assert.equal(doc.documentElement.getAttribute('data-agy-topbar-view'), null);
  assert.equal(sideBody.classList.contains('agy-utab-body-hidden'), false);
  assert.equal(strip.querySelector('[data-testid="agy-topbar-conversation-tab"]'), null);

  topbar.dispose();
});

test('maximized topbar stylesheet enforces no-drag and keeps active side-panel close button visible', () => {
  const { doc } = createTopBarMockDoc();
  const topbar = createTopBarUnifiedTabs(doc);
  const css = doc.querySelector('style[data-agy-topbar-tabs-style]')?.textContent || '';

  assert.match(css, /html\[data-agy-unified-topbar="maximized"\] \[data-side-panel-strip\] > :not\(\[data-testid="side-panel-drag-spacer"\]\)[\s\S]*app-region:\s*no-drag\s*!important/);
  assert.match(css, /html\[data-agy-unified-topbar="maximized"\]:not\(\[data-agy-topbar-view="main-chat"\]\)[\s\S]*\.agy-hover-actions\s*\{\s*opacity:\s*1\s*!important;/);
  assert.match(css, /html\[data-agy-unified-topbar="maximized"\] \[data-side-panel-strip\] \.agy-aux-tab > \.agy-hover-actions > button[\s\S]*pointer-events:\s*auto\s*!important/);

  topbar.dispose();
});
