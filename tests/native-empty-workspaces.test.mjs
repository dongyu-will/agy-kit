import test from 'node:test';
import assert from 'node:assert/strict';
import {
  collectProjectConversationStats,
  computeHiddenEmptyWorkspaces,
  computeMenuPosition,
  createKeepEmptyWorkspaces,
  parseJsonArray,
  parseProtoTimestampMs
} from '../lib/native-empty-workspaces.mjs';

function makeElement(tag, doc) {
  const attrs = new Map();
  const listeners = new Map();
  const children = [];
  const el = {
    tagName: String(tag).toUpperCase(),
    isConnected: true,
    children,
    parentNode: null,
    get parentElement() {
      return el.parentNode;
    },
    style: {},
    _text: '',
    get textContent() {
      if (children.length === 0) return el._text;
      return el._text + children.map(c => c.textContent).join('');
    },
    set textContent(v) {
      el._text = String(v ?? '');
      if (v === '') {
        for (const c of children) c.parentNode = null;
        children.length = 0;
      }
    },
    className: '',
    setAttribute(k, v) {
      attrs.set(k, String(v));
    },
    getAttribute(k) {
      return attrs.has(k) ? attrs.get(k) : null;
    },
    hasAttribute(k) {
      return attrs.has(k);
    },
    removeAttribute(k) {
      attrs.delete(k);
    },
    appendChild(child) {
      if (child.parentNode && child.parentNode !== el) {
        const idx = child.parentNode.children.indexOf(child);
        if (idx >= 0) child.parentNode.children.splice(idx, 1);
      }
      child.parentNode = el;
      child.isConnected = el.isConnected;
      children.push(child);
      return child;
    },
    remove() {
      el.isConnected = false;
      if (el.parentNode) {
        const idx = el.parentNode.children.indexOf(el);
        if (idx >= 0) el.parentNode.children.splice(idx, 1);
        el.parentNode = null;
      }
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    click() {
      const ev = { target: el, stopPropagation() {}, preventDefault() {} };
      for (const fn of listeners.get('click') || []) fn(ev);
    },
    getBoundingClientRect() {
      return { left: 100, top: 80, right: 124, bottom: 104, width: 24, height: 24 };
    },
    contains(node) {
      let cur = node;
      while (cur) {
        if (cur === el) return true;
        cur = cur.parentNode;
      }
      return false;
    },
    closest(sel) {
      let cur = el;
      while (cur) {
        if (matchesSimpleSelector(cur, sel)) return cur;
        cur = cur.parentNode;
      }
      return null;
    },
    querySelector(sel) {
      return el.querySelectorAll(sel)[0] || null;
    },
    querySelectorAll(sel) {
      const out = [];
      const walk = node => {
        for (const child of node.children) {
          if (matchesSimpleSelector(child, sel)) out.push(child);
          walk(child);
        }
      };
      walk(el);
      return out;
    }
  };
  return el;
}

function matchesSimpleSelector(el, sel) {
  if (!el || !sel) return false;
  const parts = sel.split(',').map(s => s.trim()).filter(Boolean);
  if (parts.length > 1) return parts.some(p => matchesSimpleSelector(el, p));
  const attrMatch = sel.match(/^([a-z]+)?\[([^=\]]+)(?:="([^"]*)")?\]$/i);
  if (attrMatch) {
    const [, tag, attr, val] = attrMatch;
    if (tag && el.tagName !== tag.toUpperCase()) return false;
    if (!el.hasAttribute(attr)) return false;
    if (val !== undefined && el.getAttribute(attr) !== val) return false;
    return true;
  }
  return false;
}

function createMockDoc() {
  const docListeners = new Map();
  const clipboardWrites = [];
  const doc = {
    head: null,
    body: null,
    defaultView: {
      innerWidth: 1280,
      innerHeight: 800,
      navigator: {
        clipboard: {
          writeText(t) {
            clipboardWrites.push(t);
          }
        }
      },
      location: { assign() {} }
    },
    createElement(tag) {
      return makeElement(tag, doc);
    },
    createElementNS(_ns, tag) {
      return makeElement(tag, doc);
    },
    querySelector(sel) {
      return doc.documentElement.querySelector(sel);
    },
    querySelectorAll(sel) {
      return doc.documentElement.querySelectorAll(sel);
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent(type, ev) {
      for (const fn of docListeners.get(type) || []) fn(ev);
    },
    clipboardWrites
  };
  doc.documentElement = makeElement('html', doc);
  doc.head = makeElement('head', doc);
  doc.body = makeElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  return doc;
}

test('parseProtoTimestampMs and parseJsonArray handle edge cases safely', () => {
  assert.equal(parseProtoTimestampMs(null), 0);
  assert.equal(parseProtoTimestampMs(1700000000000), 1700000000000);
  assert.equal(parseProtoTimestampMs({ seconds: 1700000000n, nanos: 500000000 }), 1700000000500);
  assert.equal(parseProtoTimestampMs({ seconds: '1700000001', nanos: 0 }), 1700000001000);
  assert.equal(parseProtoTimestampMs('2026-01-01T00:00:00.000Z'), Date.parse('2026-01-01T00:00:00.000Z'));

  assert.deepEqual(parseJsonArray('["a", "b", ""]'), ['a', 'b']);
  assert.deepEqual(parseJsonArray('not-json'), []);
  assert.deepEqual(parseJsonArray(null), []);
});

test('collectProjectConversationStats aggregates active and archived top-level conversations', () => {
  const stats = collectProjectConversationStats({
    indexes: {
      topLevel: { c1: true, c2: true, c3: true }
    },
    summaries: {
      c1: {
        summary: 'Active chat',
        lastModifiedTime: { seconds: 1000, nanos: 0 },
        annotations: {},
        trajectoryMetadata: { projectId: 'p-active' }
      },
      c2: {
        summary: 'Archived chat newer',
        lastModifiedTime: { seconds: 3000, nanos: 0 },
        annotations: { archived: true },
        trajectoryMetadata: { projectId: 'p-empty' }
      },
      c3: {
        summary: 'Archived chat older',
        lastModifiedTime: { seconds: 2000, nanos: 0 },
        annotations: { archived: true },
        trajectoryMetadata: { projectId: 'p-empty' }
      },
      sub1: {
        summary: 'Subagent chat',
        lastModifiedTime: { seconds: 9000, nanos: 0 },
        annotations: {},
        trajectoryMetadata: { projectId: 'p-empty', parentConversationId: 'c2' }
      }
    }
  });

  assert.equal(stats.get('p-active')?.activeCount, 1);
  assert.equal(stats.get('p-empty')?.activeCount, 0);
  assert.equal(stats.get('p-empty')?.archivedCount, 2);
  assert.deepEqual(
    stats.get('p-empty')?.archivedConversations.map(c => c.cascadeId),
    ['c2', 'c3']
  );
});

test('computeHiddenEmptyWorkspaces filters, respects mode/pin/env, and sorts correctly', () => {
  const projects = [
    { project: { id: 'p-visible', name: 'visible', archived: false, sidecar: false, coordinator: false, backendType: 0 } },
    { project: { id: 'p-pinned', name: 'pinned', archived: false, sidecar: false, coordinator: false, backendType: 0 } },
    { project: { id: 'p-archived', name: 'archived-proj', archived: true, sidecar: false, coordinator: false, backendType: 0 } },
    { project: { id: 'p-sidecar', name: 'sidecar-proj', archived: false, sidecar: true, coordinator: false, backendType: 0 } },
    { project: { id: 'p-empty-1', name: 'alpha', archived: false, sidecar: false, coordinator: false, backendType: 0 } },
    { project: { id: 'p-empty-2', name: 'beta-cloud', archived: false, sidecar: false, coordinator: false, backendType: 2 } },
    { project: { id: 'outside-of-project', name: 'Outside', archived: false, sidecar: false, coordinator: false, backendType: 0 } }
  ];

  const statsByProject = new Map([
    ['p-empty-1', { activeCount: 0, archivedCount: 3, lastActivityMs: 2000, archivedConversations: [] }],
    ['p-empty-2', { activeCount: 0, archivedCount: 1, lastActivityMs: 5000, archivedConversations: [] }]
  ]);

  const res = computeHiddenEmptyWorkspaces({
    projects,
    renderedProjectIds: new Set(['p-visible']),
    pinnedProjectIds: ['p-pinned'],
    groupBy: 'project',
    folderSortBy: 'last_user_prompt',
    statsByProject
  });
  assert.equal(res.visible, true);
  assert.deepEqual(res.items.map(i => i.id), ['p-empty-2', 'p-empty-1']);
  assert.equal(res.items[0].isCloud, true);
  assert.equal(res.items[1].archivedCount, 3);

  const customRes = computeHiddenEmptyWorkspaces({
    projects,
    renderedProjectIds: new Set(['p-visible']),
    pinnedProjectIds: ['p-pinned'],
    groupBy: 'project',
    folderSortBy: 'custom',
    projectsOrder: ['p-empty-1', 'p-empty-2'],
    statsByProject
  });
  assert.deepEqual(customRes.items.map(i => i.id), ['p-empty-1', 'p-empty-2']);

  const envLocalRes = computeHiddenEmptyWorkspaces({
    projects,
    renderedProjectIds: new Set(['p-visible']),
    pinnedProjectIds: ['p-pinned'],
    filterBy: ['scheduled', 'env:local'],
    statsByProject
  });
  assert.deepEqual(envLocalRes.items.map(i => i.id), ['p-empty-1']);

  assert.equal(computeHiddenEmptyWorkspaces({ projects, archivedOnly: true }).visible, false);
  assert.equal(computeHiddenEmptyWorkspaces({ projects, inboxMode: true }).visible, false);
  assert.equal(computeHiddenEmptyWorkspaces({ projects, projectsCollapsed: true }).visible, false);
  assert.equal(computeHiddenEmptyWorkspaces({ projects, groupBy: 'status' }).visible, false);

  // Respects projectListIds (deleted projects removed from projectListStateProvider)
  const listFiltered = computeHiddenEmptyWorkspaces({
    projects,
    projectListIds: ['p-visible', 'p-empty-1'],
    renderedProjectIds: new Set(['p-visible']),
    pinnedProjectIds: ['p-pinned'],
    statsByProject
  });
  assert.deepEqual(listFiltered.items.map(i => i.id), ['p-empty-1']);

  // Excludes placeholder, deleted, and in-flight deleting projects
  const withFlags = computeHiddenEmptyWorkspaces({
    projects: [
      { isPlaceholder: true, project: { id: 'p-ph', name: 'ph', archived: false, sidecar: false, coordinator: false } },
      { project: { id: 'p-del', name: 'del', archived: false, deleted: true, sidecar: false, coordinator: false } },
      { project: { id: 'p-inflight', name: 'inflight', archived: false, sidecar: false, coordinator: false } },
      { project: { id: 'p-ok', name: 'ok', archived: false, sidecar: false, coordinator: false } }
    ],
    deletingProjectIds: new Set(['p-inflight'])
  });
  assert.deepEqual(withFlags.items.map(i => i.id), ['p-ok']);

  // Empty initialized projects=[] does not fall back to stale sidebarProjects
  const emptyAuthoritative = computeHiddenEmptyWorkspaces({
    projects: [],
    sidebarProjects: [{ id: 'stale-1', name: 'stale', folderUris: [] }]
  });
  assert.deepEqual(emptyAuthoritative.items, []);
});

test('computeMenuPosition positions menu below anchor and flips on viewport collisions', () => {
  // Normal mid-screen anchor places menu directly below
  assert.deepEqual(
    computeMenuPosition({ left: 194, right: 218, top: 589, bottom: 613 }, { width: 168, height: 150 }, { width: 1600, height: 870 }),
    { left: 194, top: 617 }
  );
  // Near-bottom anchor flips menu above trigger
  assert.deepEqual(
    computeMenuPosition({ left: 194, right: 218, top: 740, bottom: 764 }, { width: 168, height: 150 }, { width: 1600, height: 800 }),
    { left: 194, top: 586 }
  );
  // Near-right-edge anchor aligns right edge to trigger / clamps to margin
  assert.deepEqual(
    computeMenuPosition({ left: 740, right: 764, top: 100, bottom: 124 }, { width: 168, height: 150 }, { width: 800, height: 600 }),
    { left: 596, top: 128 }
  );
});

test('createKeepEmptyWorkspaces mounts, interacts with router/storage/deleteProject, reacts to updates, and disposes cleanly', async () => {
  const doc = createMockDoc();
  const nav = doc.createElement('div');
  nav.setAttribute('role', 'navigation');
  const listEl = doc.createElement('div');
  listEl.setAttribute('data-testid', 'conversation-list-sidebar');
  nav.appendChild(listEl);
  doc.body.appendChild(nav);

  const storageMap = new Map([
    ['projectsGroupBy', 'project'],
    ['projectsFolderSortBy', 'last_user_prompt'],
    ['projectsArchivedOnlyView', 'false'],
    ['pinnedProjectIds', '[]']
  ]);
  const storageListeners = new Set();
  const pspListeners = new Set();
  const plspListeners = new Set();
  const storeListeners = new Set();
  const navCalls = [];
  const deletedCalls = [];

  let projectsState = [
    { project: { id: 'p-active', name: 'active-ws', archived: false, sidecar: false, coordinator: false, backendType: 0 } },
    { project: { id: 'p-empty', name: 'ausmet', archived: false, sidecar: false, coordinator: false, backendType: 0 } },
    { project: { id: 'p-empty-extra', name: 'extra-ws', archived: false, sidecar: false, coordinator: false, backendType: 0 } }
  ];
  let projectListIds = ['p-active', 'p-empty', 'p-empty-extra'];
  let listItems = [
    { type: 'section-header', id: 'main-section-header', title: 'Projects', isCollapsed: false },
    { type: 'header', id: 'header-p-active', label: 'active-ws' }
  ];
  const summaries = {
    'conv-arch-1': {
      summary: 'Old archived thread',
      lastModifiedTime: { seconds: 5000, nanos: 0 },
      annotations: { archived: true },
      trajectoryMetadata: { projectId: 'p-empty' }
    }
  };

  const core = {
    storageService: {
      get: k => storageMap.get(k),
      store: (k, v) => {
        storageMap.set(k, v);
        for (const fn of storageListeners) fn({ [k]: v });
      },
      onDidChange: fn => {
        storageListeners.add(fn);
        return () => storageListeners.delete(fn);
      }
    },
    projectManagementService: {
      projectsStateProvider: {
        getState: () => projectsState,
        onDidChange: fn => {
          pspListeners.add(fn);
          return () => pspListeners.delete(fn);
        }
      },
      projectListStateProvider: {
        getState: () => ({ projectIds: projectListIds }),
        onDidChange: fn => {
          plspListeners.add(fn);
          return () => plspListeners.delete(fn);
        }
      },
      async deleteProject(id) {
        deletedCalls.push(id);
        projectsState = projectsState.filter(x => x.project.id !== id);
        projectListIds = projectListIds.filter(x => x !== id);
        for (const fn of pspListeners) fn();
        for (const fn of plspListeners) fn();
      }
    }
  };

  const store = {
    getState: () => ({
      sidebarProjects: { projects: [] },
      trajectorySummaries: {
        indexes: { topLevel: { 'conv-arch-1': true } },
        summaries
      }
    }),
    subscribe: fn => {
      storeListeners.add(fn);
      return () => storeListeners.delete(fn);
    }
  };

  const router = {
    navigate(arg) {
      navCalls.push(arg);
    }
  };

  listEl.__reactFiber$test = {
    memoizedProps: { items: listItems, onToggleCollapseSection() {} },
    return: {
      memoizedProps: { value: { core, store }, router }
    }
  };

  let isEnabled = true;
  const controller = new AbortController();
  const widget = createKeepEmptyWorkspaces(doc, {
    enabled: () => isEnabled,
    signal: controller.signal
  });

  widget.sync();
  assert.equal(widget.mode, 'active');
  assert.equal(widget.status().count, 2);

  const row = listEl.querySelector('[data-agy-empty-workspace-id="p-empty"]');
  assert.ok(row);
  assert.match(row.textContent, /ausmet/);
  assert.doesNotMatch(row.textContent, /1/);
  assert.equal(row.querySelector('[data-project-card="true"]').getAttribute('title'), 'ausmet');

  // Click + button to start a new conversation in ausmet
  const addBtn = row.querySelector('[data-testid="agy-ew-new-chat-btn"]');
  addBtn.click();
  assert.deepEqual(navCalls.at(-1), { to: '/', search: { project: 'p-empty' } });
  assert.equal(storageMap.get('new-convo-last-selected-project'), 'p-empty');

  // Expand workspace drawer -> only clean native empty note, no archived or redundant new-chat button
  const rowBtn = row.querySelector('[data-project-card="true"]');
  rowBtn.click();
  assert.equal(listEl.querySelector('[data-testid="agy-ew-archived-conv"]'), null);
  assert.equal(listEl.querySelector('[data-testid="agy-ew-drawer-view-archived"]'), null);
  assert.equal(listEl.querySelector('[data-testid="agy-ew-drawer-new-chat"]'), null);
  const drawer = listEl.querySelector('[data-agy-empty-workspace-id="p-empty"]').querySelector('[data-testid="agy-ew-drawer"]');
  assert.ok(drawer);
  assert.match(drawer.textContent, /暂无活跃对话/);
  assert.doesNotMatch(drawer.textContent, /Old archived thread/);

  // Open kebab menu -> verify native overlay classes, icons, no redundant new-chat/archived items, + pin workspace
  const kebab = listEl.querySelector('[data-testid="agy-ew-kebab-btn"]');
  kebab.click();
  const activeKebab = listEl.querySelector('[data-testid="agy-ew-kebab-btn"]');
  const menu = doc.body.querySelector('[data-agy-empty-workspaces-menu="true"]');
  assert.ok(menu);
  assert.equal(menu.getAttribute('role'), 'menu');
  assert.match(menu.className, /\bagy-overlay\b/);
  assert.match(menu.className, /\bsurface-glass\b/);
  assert.match(menu.className, /\bbg-card\b/);
  assert.equal(activeKebab.getAttribute('aria-expanded'), 'true');
  assert.equal(activeKebab.getAttribute('aria-controls'), menu.getAttribute('id'));
  assert.equal(menu.querySelector('[data-testid="agy-ew-menu-archived"]'), null);
  assert.equal(menu.querySelector('[data-testid="agy-ew-menu-new-chat"]'), null);
  assert.ok(menu.querySelector('[data-testid="agy-ew-menu-pin"]').querySelector('[data-icon]'));
  assert.ok(menu.querySelector('[data-testid="agy-ew-menu-copy"]').querySelector('[data-icon]'));
  assert.ok(menu.querySelector('[data-testid="agy-ew-menu-delete"]').querySelector('[data-icon]'));
  assert.equal(menu.style.left, '100px');
  assert.equal(menu.style.top, '108px');

  const pinItem = menu.querySelector('[data-testid="agy-ew-menu-pin"]');
  pinItem.click();
  assert.deepEqual(JSON.parse(storageMap.get('pinnedProjectIds')), ['p-empty']);
  // Pinning immediately removes it from empty workspaces because Antigravity natively renders pinned projects
  widget.sync();
  assert.equal(widget.status().count, 1);
  assert.equal(listEl.querySelector('[data-agy-empty-workspace-id="p-empty"]'), null);

  // Unpin restores it
  storageMap.set('pinnedProjectIds', '[]');
  widget.sync();
  assert.equal(widget.status().count, 2);

  // Official deleteProject via menu: open menu -> click Delete -> cancel does nothing -> confirm deletes
  const kebabForDel = listEl.querySelector('[data-agy-empty-workspace-id="p-empty"]').querySelector('[data-testid="agy-ew-kebab-btn"]');
  kebabForDel.click();
  const delMenu = doc.body.querySelector('[data-agy-empty-workspaces-menu="true"]');
  const delMenuItem = delMenu.querySelector('[data-testid="agy-ew-menu-delete"]');
  assert.ok(delMenuItem);
  delMenuItem.click();

  let dialog = doc.body.querySelector('[data-agy-empty-workspaces-dialog="true"]');
  assert.ok(dialog);
  assert.equal(dialog.getAttribute('role'), 'dialog');
  dialog.querySelector('[data-testid="agy-ew-delete-cancel"]').click();
  assert.equal(doc.body.querySelector('[data-agy-empty-workspaces-dialog="true"]'), null);
  assert.deepEqual(deletedCalls, []);

  // Open again and confirm delete
  listEl.querySelector('[data-agy-empty-workspace-id="p-empty"]').querySelector('[data-testid="agy-ew-kebab-btn"]').click();
  doc.body.querySelector('[data-agy-empty-workspaces-menu="true"]').querySelector('[data-testid="agy-ew-menu-delete"]').click();
  dialog = doc.body.querySelector('[data-agy-empty-workspaces-dialog="true"]');
  dialog.querySelector('[data-testid="agy-ew-delete-confirm"]').click();
  await new Promise(r => setTimeout(r, 10));
  assert.deepEqual(deletedCalls, ['p-empty']);
  assert.equal(listEl.querySelector('[data-agy-empty-workspace-id="p-empty"]'), null);
  assert.equal(widget.status().count, 1);

  // External official deletion (projectListStateProvider removes p-empty-extra) immediately hides it
  projectListIds = projectListIds.filter(id => id !== 'p-empty-extra');
  for (const fn of plspListeners) fn();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(widget.mode, 'idle');
  assert.equal(listEl.querySelector('[data-agy-empty-workspaces="true"]'), null);

  // Restore a project for disable/dispose checks
  projectsState.push({ project: { id: 'p-empty-2', name: 'restored-ws', archived: false, sidecar: false, coordinator: false, backendType: 0 } });
  projectListIds.push('p-empty-2');
  widget.sync();
  assert.equal(widget.mode, 'active');

  isEnabled = false;
  widget.sync();
  assert.equal(widget.mode, 'idle');
  assert.equal(doc.querySelector('style[data-agy-empty-workspaces-style="true"]'), null);

  isEnabled = true;
  widget.sync();
  assert.equal(widget.mode, 'active');

  widget.dispose();
  assert.equal(widget.mode, 'idle');
  assert.equal(listEl.querySelector('[data-agy-empty-workspaces="true"]'), null);
  assert.equal(doc.querySelector('style[data-agy-empty-workspaces-style="true"]'), null);
});

test('createKeepEmptyWorkspaces adapts to v2.39 plugins section and collapsed section headers', () => {
  const doc = createMockDoc();
  const nav = doc.createElement('div');
  nav.setAttribute('role', 'navigation');
  const listEl = doc.createElement('div');
  listEl.setAttribute('data-testid', 'conversation-list-sidebar');
  nav.appendChild(listEl);
  doc.body.appendChild(nav);

  const storageMap = new Map([
    ['projectsGroupBy', 'project'],
    ['projectsFolderSortBy', 'last_user_prompt'],
    ['projectsArchivedOnlyView', 'false'],
    ['pinnedProjectIds', '[]'],
    ['sidebar_collapsed_section_headers', '[]']
  ]);

  const listItems = [
    { type: 'section-header', id: 'main-section-header', title: 'Projects', isCollapsed: false },
    { type: 'header', id: 'header-p-active', label: 'active-ws' },
    { type: 'section-header', id: 'section-plugins', sectionId: 'plugins', title: 'Plugins', isCollapsed: true }
  ];

  const core = {
    storageService: { get: k => storageMap.get(k) },
    projectManagementService: {
      projectsStateProvider: {
        getState: () => [
          { project: { id: 'p-active', name: 'active-ws', archived: false, sidecar: false, coordinator: false, backendType: 0 } },
          { project: { id: 'p-empty', name: 'empty-ws', archived: false, sidecar: false, coordinator: false, backendType: 0 } }
        ]
      },
      projectListStateProvider: {
        getState: () => ({ projectIds: ['p-active', 'p-empty'] })
      }
    }
  };

  const store = {
    getState: () => ({
      sidebarProjects: { projects: [] },
      trajectorySummaries: { indexes: { topLevel: {} }, summaries: {} }
    })
  };

  listEl.__reactFiber$v239 = {
    memoizedProps: { items: listItems, onToggleCollapseSection() {} },
    return: { memoizedProps: { value: { core, store } } }
  };

  const widget = createKeepEmptyWorkspaces(doc, { enabled: () => true });
  widget.sync();

  assert.equal(widget.mode, 'active');
  assert.equal(widget.status().count, 1);
  const toggle = listEl.querySelector('[data-testid="agy-ew-section-toggle"]');
  assert.ok(toggle);
  assert.match(toggle.textContent, /空工作区 \(1\)/);

  storageMap.set('sidebar_collapsed_section_headers', '["main-section-header"]');
  widget.sync();
  assert.equal(widget.mode, 'idle');
  assert.equal(listEl.querySelector('[data-agy-empty-workspaces="true"]'), null);

  widget.dispose();
});

test('createKeepEmptyWorkspaces renders terminal quick button when onOpenTerminal is provided', () => {
  const doc = createMockDoc();
  const nav = doc.createElement('div');
  nav.setAttribute('role', 'navigation');
  const listEl = doc.createElement('div');
  listEl.setAttribute('data-testid', 'conversation-list-sidebar');
  nav.appendChild(listEl);
  doc.body.appendChild(nav);

  const storageMap = new Map([
    ['projectsGroupBy', 'project'],
    ['projectsFolderSortBy', 'last_user_prompt'],
    ['projectsArchivedOnlyView', 'false'],
    ['pinnedProjectIds', '[]']
  ]);

  const core = {
    storageService: { get: k => storageMap.get(k) },
    projectManagementService: {
      projectsStateProvider: {
        getState: () => [
          { project: { id: 'p-empty-term', name: 'term-ws', archived: false, sidecar: false, coordinator: false, backendType: 0 } }
        ]
      }
    }
  };
  const store = {
    getState: () => ({
      sidebarProjects: { projects: [{ id: 'p-empty-term', name: 'term-ws', folderUris: ['file:///tmp/term-ws'] }] },
      trajectorySummaries: { indexes: { topLevel: {} }, summaries: {} }
    })
  };
  listEl.__reactFiber$term = {
    memoizedProps: { items: [], onToggleCollapseSection() {} },
    return: { memoizedProps: { value: { core, store } } }
  };

  let termOn = true;
  let termPreset = 'pi';
  let hasTerms = false;
  let renderCalls = 0;
  const opened = [];
  const widget = createKeepEmptyWorkspaces(doc, {
    enabled: () => true,
    terminalEnabled: () => termOn,
    terminalPreset: () => termPreset,
    hasProjectTerminals: id => hasTerms && id === 'p-empty-term',
    onRendered: () => { renderCalls += 1; },
    onOpenTerminal: item => opened.push(item)
  });
  widget.sync();

  const termBtn = listEl.querySelector('[data-testid="agy-ew-new-term-btn"]');
  assert.ok(termBtn);
  assert.ok(termBtn.querySelector('svg[data-agy-icon="pi"]'));
  assert.equal(termBtn.querySelector('svg[data-agy-icon="pi"]').getAttribute('viewBox'), '0 0 16 16');
  termBtn.click();
  assert.equal(opened.length, 1);
  assert.equal(opened[0].id, 'p-empty-term');
  assert.equal(opened[0].folderUri, 'file:///tmp/term-ws');

  // Switching preset to shell updates the quick-launch icon to terminal
  termPreset = 'shell';
  widget.sync();
  assert.ok(listEl.querySelector('[data-testid="agy-ew-new-term-btn"]')?.querySelector('svg[data-agy-icon="terminal"]'));
  termPreset = 'pi';
  widget.sync();
  assert.ok(listEl.querySelector('[data-testid="agy-ew-new-term-btn"]')?.querySelector('svg[data-agy-icon="pi"]'));

  // Auto-expands drawer without empty note when project has active terminals
  hasTerms = true;
  renderCalls = 0;
  widget.sync();
  assert.ok(renderCalls >= 1);
  const drawer = listEl.querySelector('[data-testid="agy-ew-drawer"]');
  assert.ok(drawer);
  assert.equal(drawer.textContent, '');

  // Manual click collapses and re-expands cleanly
  listEl.querySelector('[data-project-card="true"]').click();
  assert.equal(listEl.querySelector('[data-testid="agy-ew-drawer"]'), null);
  listEl.querySelector('[data-project-card="true"]').click();
  assert.ok(listEl.querySelector('[data-testid="agy-ew-drawer"]'));

  termOn = false;
  widget.sync();
  assert.equal(listEl.querySelector('[data-testid="agy-ew-new-term-btn"]'), null);

  widget.dispose();
});
