import test from 'node:test';
import assert from 'node:assert/strict';
import {
  collectDraftOverviewPlugins,
  collectDraftReviewDiffStats,
  createDraftOverview,
  ensureDraftOverviewPanelScope,
  resolveDraftOverviewContext
} from '../lib/native-draft-overview.mjs';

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
    get firstElementChild() {
      return children[0] || null;
    },
    get lastElementChild() {
      return children[children.length - 1] || null;
    },
    get nextSibling() {
      if (!el.parentNode) return null;
      const idx = el.parentNode.children.indexOf(el);
      return idx >= 0 && idx + 1 < el.parentNode.children.length ? el.parentNode.children[idx + 1] : null;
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
    insertBefore(child, refNode) {
      if (!refNode) return el.appendChild(child);
      if (child.parentNode && child.parentNode !== el) {
        const idx = child.parentNode.children.indexOf(child);
        if (idx >= 0) child.parentNode.children.splice(idx, 1);
      }
      const refIdx = children.indexOf(refNode);
      if (refIdx < 0) return el.appendChild(child);
      child.parentNode = el;
      child.isConnected = el.isConnected;
      children.splice(refIdx, 0, child);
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
      return { left: 960, right: 1260, top: 140, bottom: 170, width: 300, height: 30 };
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

function createMockDoc({ pathname = '/', search = '?project=p1' } = {}) {
  const docListeners = new Map();
  const doc = {
    head: null,
    body: null,
    defaultView: {
      innerWidth: 1280,
      innerHeight: 800,
      location: { pathname, search }
    },
    createElement(tag) {
      return makeElement(tag, doc);
    },
    createElementNS(_ns, tag) {
      return makeElement(tag, doc);
    },
    createTextNode(text) {
      const span = makeElement('span', doc);
      span.textContent = text;
      return span;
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
    }
  };
  doc.documentElement = makeElement('html', doc);
  doc.head = makeElement('head', doc);
  doc.body = makeElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  return doc;
}

test('resolveDraftOverviewContext resolves project priority, names, folderUri, draftCascadeId, and non-home routes', () => {
  assert.equal(resolveDraftOverviewContext({ location: { pathname: '/c/conv-1', search: '?project=p1' } }), null);
  assert.equal(resolveDraftOverviewContext({ location: { pathname: '/plugins', search: '' } }), null);

  const storageMap = new Map([['new-convo-last-selected-project', 'p-storage']]);
  const storageService = { get: k => storageMap.get(k) };
  const storeState = {
    newConvoResourceSelector: { lastSelectedProjectId: 'p-store' },
    sidebarProjects: {
      projects: [
        { id: 'p-query', name: 'Query Repo', folderUris: ['file:///Users/demo/query-repo'] },
        { id: 'p-store', name: 'Store Repo' }
      ]
    },
    sidePanelV2: {
      draftCascadeIds: {
        'p-query': 'draft-q',
        'p-store': 'draft-s',
        __home__: 'draft-h'
      }
    }
  };

  // Query param wins over store and storage, including folderUri from sidebarProjects
  assert.deepEqual(
    resolveDraftOverviewContext({
      location: { pathname: '/', search: '?project=p-query' },
      storeState,
      storageService
    }),
    {
      projectId: 'p-query',
      projectName: 'Query Repo',
      folderUri: 'file:///Users/demo/query-repo',
      draftKey: 'p-query',
      draftCascadeId: 'draft-q'
    }
  );

  // Store fallback when query param absent, preferring projectsStateProvider name & folderUri fallback
  assert.deepEqual(
    resolveDraftOverviewContext({
      location: { pathname: '/', search: '' },
      storeState,
      storageService,
      projects: [{
        project: {
          id: 'p-store',
          name: 'Authoritative Store Name',
          projectResources: { resources: [{ folderUri: 'file:///Users/demo/store-repo' }] }
        }
      }]
    }),
    {
      projectId: 'p-store',
      projectName: 'Authoritative Store Name',
      folderUri: 'file:///Users/demo/store-repo',
      draftKey: 'p-store',
      draftCascadeId: 'draft-s'
    }
  );

  // Storage fallback when store has no lastSelectedProjectId
  assert.deepEqual(
    resolveDraftOverviewContext({
      location: { pathname: '/', search: '' },
      storeState: { ...storeState, newConvoResourceSelector: {} },
      storageService
    }),
    {
      projectId: 'p-storage',
      projectName: '',
      folderUri: '',
      draftKey: 'p-storage',
      draftCascadeId: ''
    }
  );

  // outside-of-project and empty projectId hide projectName and folderUri
  assert.deepEqual(
    resolveDraftOverviewContext({
      location: { pathname: '/', search: '?project=outside-of-project' },
      storeState: {
        ...storeState,
        sidebarProjects: { projects: [{ id: 'outside-of-project', name: 'Should Hide', folderUris: ['file:///x'] }] }
      }
    }),
    {
      projectId: 'outside-of-project',
      projectName: '',
      folderUri: '',
      draftKey: 'outside-of-project',
      draftCascadeId: ''
    }
  );
  assert.deepEqual(
    resolveDraftOverviewContext({
      location: { pathname: '/', search: '' },
      storeState: { sidePanelV2: storeState.sidePanelV2 }
    }),
    {
      projectId: '',
      projectName: '',
      folderUri: '',
      draftKey: '__home__',
      draftCascadeId: 'draft-h'
    }
  );
});

test('collectDraftReviewDiffStats sums workingDirectory, staged, and subRepos stats across bare and scoped keys', () => {
  assert.equal(collectDraftReviewDiffStats(null, 'file:///repo'), null);
  assert.equal(collectDraftReviewDiffStats({ vcsWorkspaceState: { byWorkspaceUri: {} } }, ''), null);

  // Bare key match with workingDirectory + staged + subRepos
  const bareState = {
    vcsWorkspaceState: {
      byWorkspaceUri: {
        'file:///Users/demo/repo/': {
          workingDirectoryStats: { additions: 10, deletions: 2 },
          stagedStats: { additions: 4, deletions: 1 },
          subRepos: [{ workingDirectoryStats: { additions: 3, deletions: 0 } }]
        }
      }
    }
  };
  assert.deepEqual(
    collectDraftReviewDiffStats(bareState, 'file:///Users/demo/repo'),
    { additions: 17, deletions: 3 }
  );

  // Scoped cascadeId\0uri fallback match
  const scopedState = {
    vcsWorkspaceState: {
      byWorkspaceUri: {
        'conv-1\0file:///Users/demo/repo': {
          workingDirectoryStats: { additions: 5, deletions: 4 }
        }
      }
    }
  };
  assert.deepEqual(
    collectDraftReviewDiffStats(scopedState, 'file:///Users/demo/repo'),
    { additions: 5, deletions: 4 }
  );

  // Zero stats returns null
  const zeroState = {
    vcsWorkspaceState: {
      byWorkspaceUri: {
        'file:///Users/demo/repo': {
          workingDirectoryStats: { additions: 0, deletions: 0 },
          stagedStats: { additions: 0, deletions: 0 }
        }
      }
    }
  };
  assert.equal(collectDraftReviewDiffStats(zeroState, 'file:///Users/demo/repo'), null);
});

test('collectDraftOverviewPlugins collects AUX_PANE sidecar views and MCP apps while filtering disabled/non-aux items', () => {
  const extensibility = {
    showUISidecars: { getState: () => true },
    resolveSidecarUrl: (base, path) => `${base}${path}`,
    provider: {
      getState: () => [
        {
          sidecarId: 'agy-kit/kit',
          status: 1,
          baseUrl: 'http://localhost:50503',
          config: {
            displayName: 'Agy Kit',
            uiConfig: {
              displayName: 'Agy Kit UI',
              views: [{ entrypoint: 1, path: '/panel', title: 'Agy Kit Panel' }]
            }
          },
          userConfig: { enabled: true }
        },
        {
          sidecarId: 'disabled-sidecar',
          status: 1,
          baseUrl: 'http://localhost:50504',
          config: { uiConfig: { views: [{ entrypoint: 1, path: '/', title: 'Disabled' }] } },
          userConfig: { enabled: false }
        },
        {
          sidecarId: 'sidebar-only',
          status: 1,
          baseUrl: 'http://localhost:50505',
          config: { uiConfig: { views: [{ entrypoint: 3, path: '/', title: 'Sidebar View' }] } }
        }
      ]
    }
  };

  const storeState = {
    mcpServerStatesApi: {
      queries: {
        all: {
          data: {
            states: [
              {
                status: 2,
                spec: { serverName: 'design-mcp', disabled: false, disabledTools: ['blocked_tool'], enabledTools: [] },
                tools: [{ name: 'open_canvas' }, { name: 'open_canvas_alt' }, { name: 'blocked_tool' }, { name: 'global_only' }],
                toolUiMeta: {
                  open_canvas: {
                    resourceUri: 'ui://canvas/main',
                    entrypoints: [{ type: 1, tabKey: 1, title: '' }]
                  },
                  open_canvas_alt: {
                    resourceUri: 'ui://canvas/main',
                    entrypoints: [{ type: 1, tabKey: 'resourceUri', title: 'Design Canvas' }]
                  },
                  blocked_tool: {
                    resourceUri: 'ui://blocked',
                    entrypoints: [{ type: 1, title: 'Blocked' }]
                  },
                  global_only: {
                    resourceUri: 'ui://global',
                    entrypoints: [{ type: 2, title: 'Global' }]
                  }
                }
              },
              {
                status: 1,
                spec: { serverName: 'not-ready', disabled: false },
                tools: [{ name: 't1' }],
                toolUiMeta: { t1: { resourceUri: 'ui://t1', entrypoints: [{ type: 1, title: 'T1' }] } }
              }
            ]
          }
        }
      }
    }
  };

  const res = collectDraftOverviewPlugins({ extensibility, storeState });
  assert.equal(res.showRow, true);
  assert.deepEqual(res.extensionViews, [{
    kind: 'sidecar',
    sidecarId: 'agy-kit/kit',
    title: 'Agy Kit Panel',
    path: '/panel',
    url: 'http://localhost:50503/panel',
    status: 1,
    lazy: false,
    userConfig: { enabled: true }
  }]);
  assert.deepEqual(res.mcpAppTools, [{
    kind: 'mcpApp',
    serverName: 'design-mcp',
    toolName: 'open_canvas_alt',
    resourceUri: 'ui://canvas/main',
    title: 'Design Canvas',
    tabKey: 'resourceUri'
  }]);

  // Empty extensibility with showUISidecars=false and no MCP apps hides row
  const hidden = collectDraftOverviewPlugins({
    extensibility: { showUISidecars: { getState: () => false }, provider: { getState: () => [] } },
    storeState: {}
  });
  assert.equal(hidden.showRow, false);
});

test('ensureDraftOverviewPanelScope reuses existing draftCascadeId or dispatches ensureDraftCascadeId when absent', () => {
  const dispatched = [];
  const storeExisting = {
    getState: () => ({ sidePanelV2: { draftCascadeIds: { p1: 'draft-existing' } } }),
    dispatch: a => dispatched.push(a)
  };
  assert.deepEqual(
    ensureDraftOverviewPanelScope(storeExisting, { projectId: 'p1', draftKey: 'p1', draftCascadeId: 'draft-existing' }),
    { kind: 'draft', cascadeId: 'draft-existing', projectId: 'p1' }
  );
  assert.equal(dispatched.length, 0);

  const storeMissing = {
    getState: () => ({ sidePanelV2: { draftCascadeIds: {} } }),
    dispatch: a => dispatched.push(a)
  };
  assert.deepEqual(
    ensureDraftOverviewPanelScope(storeMissing, { projectId: 'p2', draftKey: 'p2', draftCascadeId: '' }, () => 'new-uuid-1'),
    { kind: 'draft', cascadeId: 'new-uuid-1', projectId: 'p2' }
  );
  assert.deepEqual(dispatched, [{
    type: 'sidePanelV2/ensureDraftCascadeId',
    payload: { cascadeId: 'new-uuid-1', projectId: 'p2' }
  }]);

  dispatched.length = 0;
  assert.deepEqual(
    ensureDraftOverviewPanelScope(storeMissing, { projectId: '', draftKey: '__home__', draftCascadeId: '' }, () => 'new-uuid-home'),
    { kind: 'draft', cascadeId: 'new-uuid-home' }
  );
  assert.deepEqual(dispatched, [{
    type: 'sidePanelV2/ensureDraftCascadeId',
    payload: { cascadeId: 'new-uuid-home', projectId: undefined }
  }]);
});

test('createDraftOverview mounts in top-right toolbar slot, shows diff stats, plugins submenu, shortcut Ctrl+Alt+O, and cleans up', () => {
  const doc = createMockDoc({ pathname: '/', search: '?project=p-empty' });
  const dispatched = [];
  const executedCommands = [];
  const fallbackTerminals = [];
  const startedSidecars = [];
  let hasTermHandler = true;
  let sidecarsState = [
    {
      sidecarId: 'lazy-ext',
      status: 0,
      baseUrl: '',
      config: { displayName: 'Lazy Ext', uiConfig: { views: [{ entrypoint: 1, path: '/ui', title: 'Lazy Panel' }] } },
      userConfig: { enabled: true }
    }
  ];
  let mcpStates = [
    {
      status: 2,
      spec: { serverName: 'demo-mcp', disabled: false, disabledTools: [], enabledTools: [] },
      tools: [{ name: 'open_board' }],
      toolUiMeta: {
        open_board: {
          resourceUri: 'ui://board',
          entrypoints: [{ type: 1, title: 'Board App' }]
        }
      }
    }
  ];

  const store = {
    subscribe: () => () => {},
    getState: () => ({
      sidePanelV2: { draftCascadeIds: {} },
      sidebarProjects: { projects: [{ id: 'p-empty', name: 'empty-proj', folderUris: ['file:///Users/demo/empty-proj'] }] },
      vcsWorkspaceState: {
        byWorkspaceUri: {
          'file:///Users/demo/empty-proj': {
            workingDirectoryStats: { additions: 14, deletions: 3 }
          }
        }
      },
      mcpServerStatesApi: {
        queries: {
          all: {
            data: { states: mcpStates }
          }
        }
      }
    }),
    dispatch: action => dispatched.push(action)
  };
  const core = {
    storageService: { get: () => '' },
    projectManagementService: {
      projectsStateProvider: {
        getState: () => [{ project: { id: 'p-empty', name: 'empty-proj' } }]
      }
    },
    commandsService: {
      hasHandler: cmd => cmd === 'openNewTerminalTab' && hasTermHandler,
      executeCommand: cmd => executedCommands.push(cmd)
    }
  };
  const extensibility = {
    showUISidecars: { getState: () => true },
    resolveSidecarUrl: (base, path) => `${base}${path}`,
    provider: { getState: () => sidecarsState, onDidChange: () => () => {} },
    ensureSidecarStarted: (id, cid) => {
      startedSidecars.push([id, cid]);
      return Promise.resolve();
    }
  };

  const mainHdr = doc.createElement('div');
  mainHdr.setAttribute('data-main-content-header', 'true');
  const toolbar = doc.createElement('div');
  toolbar.setAttribute('data-testid', 'pane-titlebar-toolbar');
  const btnRow = doc.createElement('div');
  const moreBtn = doc.createElement('button');
  moreBtn.setAttribute('data-testid', 'titlebar-more-actions');
  const termPanelBtn = doc.createElement('button');
  termPanelBtn.setAttribute('data-testid', 'toggle-bottom-terminal-panel');
  btnRow.appendChild(moreBtn);
  btnRow.appendChild(termPanelBtn);
  toolbar.appendChild(btnRow);
  mainHdr.appendChild(toolbar);

  const mainBody = doc.createElement('div');
  mainBody.setAttribute('data-main-content-body', 'true');

  doc.body.appendChild(mainHdr);
  doc.body.appendChild(mainBody);

  toolbar.__reactFiber$test = {
    memoizedProps: {
      value: {
        core,
        store,
        get: key => (key === 'extensibility' ? extensibility : null)
      }
    },
    return: null
  };

  const controller = new AbortController();
  const widget = createDraftOverview(doc, {
    enabled: () => true,
    signal: controller.signal,
    onOpenTerminalFallback: item => fallbackTerminals.push(item)
  });

  widget.sync();
  assert.equal(widget.mode, 'mounted');
  const toggleBtn = btnRow.querySelector('[data-agy-draft-overview-toggle="true"]');
  assert.ok(toggleBtn);
  assert.equal(toggleBtn.getAttribute('data-testid'), 'agy-draft-overview-toggle');
  assert.equal(toggleBtn.getAttribute('aria-pressed'), 'false');
  assert.equal(toggleBtn.getAttribute('data-overview-panel-toggle'), '');
  assert.equal(btnRow.children[0], moreBtn);
  assert.equal(btnRow.children[1], toggleBtn);
  assert.equal(btnRow.children[2], termPanelBtn);
  assert.ok(doc.querySelector('style[data-agy-draft-overview-style="true"]'));

  // Open Draft Overview panel -> renders live Review diff stats & Plugins row
  toggleBtn.click();
  assert.equal(widget.mode, 'open');
  assert.equal(widget.status().open, true);
  assert.equal(toggleBtn.getAttribute('aria-pressed'), 'true');
  const panel = mainBody.querySelector('[data-agy-draft-overview-panel="true"]');
  assert.ok(panel);
  assert.equal(panel.getAttribute('data-browser-occluder'), 'true');
  assert.equal(panel.getAttribute('role'), 'dialog');
  assert.match(panel.textContent, /Overview/);
  assert.match(panel.textContent, /empty-proj/);
  const diffStatsEl = panel.querySelector('[data-testid="overview-panel-row-review-diff-stats"]');
  assert.ok(diffStatsEl);
  assert.equal(diffStatsEl.textContent, '+14-3');
  assert.equal(diffStatsEl.getAttribute('aria-label'), '14 lines added, 3 lines removed');

  // Open Plugins submenu -> displays sidecar & MCP App items, Escape closes submenu first, then panel
  const pluginsRow = panel.querySelector('[data-testid="overview-panel-row-plugins"]');
  assert.ok(pluginsRow);
  pluginsRow.click();
  const submenu = doc.body.querySelector('[data-agy-draft-overview-submenu="true"]');
  assert.ok(submenu);
  assert.equal(pluginsRow.getAttribute('aria-expanded'), 'true');
  const sidecarItem = submenu.querySelector('[data-testid="plugins-submenu-item"]');
  assert.ok(sidecarItem);
  assert.equal(sidecarItem.getAttribute('data-sidecar-id'), 'lazy-ext');
  assert.match(sidecarItem.textContent, /Lazy Panel/);
  const mcpItem = submenu.querySelector('[data-testid="plugins-submenu-mcp-app-item"]');
  assert.ok(mcpItem);
  assert.match(mcpItem.textContent, /Board App/);

  // Escape closes submenu only while keeping panel open
  doc.dispatchEvent('keydown', { key: 'Escape', preventDefault() {} });
  assert.equal(doc.body.querySelector('[data-agy-draft-overview-submenu="true"]'), null);
  assert.equal(widget.mode, 'open');
  assert.ok(mainBody.querySelector('[data-agy-draft-overview-panel="true"]'));

  // Clicking sidecar item dispatches sidecarView + setSidePanelOpen + ensureSidecarStarted
  pluginsRow.click();
  doc.body.querySelector('[data-testid="plugins-submenu-item"]').click();
  assert.equal(widget.mode, 'mounted');
  assert.equal(doc.body.querySelector('[data-agy-draft-overview-submenu="true"]'), null);
  assert.equal(dispatched.length, 3);
  assert.equal(dispatched[1].type, 'sidePanelV2/setContent');
  assert.deepEqual(dispatched[1].payload.content, {
    type: 'sidecarView',
    sidecarView: { sidecarId: 'lazy-ext', path: '/ui', url: '', title: 'Lazy Panel' }
  });
  assert.equal(dispatched[2].type, 'sidePanel/setSidePanelOpen');
  assert.deepEqual(startedSidecars, [['lazy-ext', dispatched[0].payload.cascadeId]]);

  // Reopen via Ctrl+Alt+O and click MCP App item
  dispatched.length = 0;
  doc.dispatchEvent('keydown', { key: 'o', ctrlKey: true, altKey: true, metaKey: false, shiftKey: false, preventDefault() {} });
  assert.equal(widget.mode, 'open');
  mainBody.querySelector('[data-testid="overview-panel-row-plugins"]').click();
  doc.body.querySelector('[data-testid="plugins-submenu-mcp-app-item"]').click();
  assert.equal(widget.mode, 'mounted');
  assert.equal(dispatched[1].type, 'sidePanelV2/setContent');
  assert.deepEqual(dispatched[1].payload.content, {
    type: 'mcpAppView',
    mcpAppView: {
      serverName: 'demo-mcp',
      toolName: 'open_board',
      resourceUri: 'ui://board',
      title: 'Board App'
    }
  });

  // Empty plugins state shows "No plugins available"
  sidecarsState = [];
  mcpStates = [];
  toggleBtn.click();
  mainBody.querySelector('[data-testid="overview-panel-row-plugins"]').click();
  assert.equal(doc.body.querySelector('[data-testid="plugins-submenu-empty"]').textContent, 'No plugins available');
  doc.dispatchEvent('keydown', { key: 'Escape', preventDefault() {} });
  doc.dispatchEvent('keydown', { key: 'Escape', preventDefault() {} });
  assert.equal(widget.mode, 'mounted');

  // Clicking Review dispatches ensureDraftCascadeId, reviewChanges content, and setSidePanelOpen(true)
  dispatched.length = 0;
  toggleBtn.click();
  mainBody.querySelector('[data-testid="overview-panel-row-review"]').click();
  assert.equal(widget.mode, 'mounted');
  assert.equal(mainBody.querySelector('[data-agy-draft-overview-panel="true"]'), null);
  assert.equal(dispatched.length, 3);
  assert.equal(dispatched[0].type, 'sidePanelV2/ensureDraftCascadeId');
  assert.equal(dispatched[0].payload.projectId, 'p-empty');
  const createdDraftId = dispatched[0].payload.cascadeId;
  assert.ok(createdDraftId);
  assert.deepEqual(dispatched[1], {
    type: 'sidePanelV2/setContent',
    payload: {
      panelScope: { kind: 'draft', cascadeId: createdDraftId, projectId: 'p-empty' },
      content: { type: 'reviewChanges', reviewChanges: { cascadeId: '' } }
    }
  });
  assert.deepEqual(dispatched[2], {
    type: 'sidePanel/setSidePanelOpen',
    payload: {
      panelScope: { kind: 'draft', cascadeId: createdDraftId, projectId: 'p-empty' },
      isOpen: true
    }
  });

  // Reopen & click Files
  dispatched.length = 0;
  toggleBtn.click();
  mainBody.querySelector('[data-testid="overview-panel-row-files"]').click();
  assert.equal(dispatched.length, 3);
  assert.equal(dispatched[1].type, 'sidePanelV2/setContent');
  assert.deepEqual(dispatched[1].payload.content, { type: 'fileView', fileView: {} });
  assert.equal(dispatched[1].payload.keepOpen, true);
  assert.equal(dispatched[2].type, 'sidePanel/setSidePanelOpen');

  // Reopen & click Terminal (uses commandsService when handler exists, else fallback)
  toggleBtn.click();
  mainBody.querySelector('[data-testid="overview-panel-row-terminal"]').click();
  assert.deepEqual(executedCommands, ['openNewTerminalTab']);
  assert.deepEqual(fallbackTerminals, []);

  hasTermHandler = false;
  toggleBtn.click();
  mainBody.querySelector('[data-testid="overview-panel-row-terminal"]').click();
  assert.deepEqual(fallbackTerminals, [{ id: 'p-empty', name: 'empty-proj', folderUri: 'file:///Users/demo/empty-proj' }]);

  // Sentinel outside-of-project normalizes to empty fallback target
  const prevSearch = doc.defaultView.location.search;
  doc.defaultView.location.search = '?project=outside-of-project';
  widget.sync();
  toggleBtn.click();
  mainBody.querySelector('[data-testid="overview-panel-row-terminal"]').click();
  assert.deepEqual(fallbackTerminals.at(-1), { id: '', name: '', folderUri: '' });
  doc.defaultView.location.search = prevSearch;
  widget.sync();

  // Style includes overscroll-behavior: contain and shared scrollbar CSS
  const injectedCss = doc.querySelector('style[data-agy-draft-overview-style="true"]').textContent;
  assert.match(injectedCss, /overscroll-behavior:\s*contain/);
  assert.match(injectedCss, /::-webkit-scrollbar/);

  // Outside pointerdown closes panel
  toggleBtn.click();
  assert.ok(mainBody.querySelector('[data-agy-draft-overview-panel="true"]'));
  doc.dispatchEvent('pointerdown', { target: doc.body });
  assert.equal(mainBody.querySelector('[data-agy-draft-overview-panel="true"]'), null);
  assert.equal(widget.mode, 'mounted');

  // Back off when native toggle-overview-panel appears, ignore Ctrl+Alt+O
  const nativeOvBtn = doc.createElement('button');
  nativeOvBtn.setAttribute('data-testid', 'toggle-overview-panel');
  btnRow.insertBefore(nativeOvBtn, termPanelBtn);
  widget.sync();
  assert.equal(widget.mode, 'idle');
  assert.equal(btnRow.querySelector('[data-agy-draft-overview-toggle="true"]'), null);
  doc.dispatchEvent('keydown', { key: 'O', ctrlKey: true, altKey: true, metaKey: false, shiftKey: false, preventDefault() {} });
  assert.equal(widget.mode, 'idle');

  // Remove native toggle and restore, then navigate to conversation route -> tears down & ignores Ctrl+Alt+O
  nativeOvBtn.remove();
  widget.sync();
  assert.equal(widget.mode, 'mounted');
  doc.defaultView.location.pathname = '/c/conv-123';
  widget.onRouteChange('/c/conv-123');
  assert.equal(widget.mode, 'idle');
  assert.equal(btnRow.querySelector('[data-agy-draft-overview-toggle="true"]'), null);
  assert.equal(doc.querySelector('style[data-agy-draft-overview-style="true"]'), null);
  doc.dispatchEvent('keydown', { key: 'o', ctrlKey: true, altKey: true, metaKey: false, shiftKey: false, preventDefault() {} });
  assert.equal(widget.mode, 'idle');

  // Restore on home and verify dispose cleans up (including listeners even when parent signal is still live)
  doc.defaultView.location.pathname = '/';
  widget.onRouteChange('/');
  assert.equal(widget.mode, 'mounted');
  toggleBtn.click();
  assert.equal(widget.mode, 'open');
  widget.dispose();
  assert.equal(controller.signal.aborted, false);
  doc.dispatchEvent('keydown', { key: 'o', ctrlKey: true, altKey: true, metaKey: false, shiftKey: false, preventDefault() {} });
  assert.equal(widget.mode, 'idle');
  assert.equal(btnRow.querySelector('[data-agy-draft-overview-toggle="true"]'), null);
  assert.equal(mainBody.querySelector('[data-agy-draft-overview-panel="true"]'), null);
  assert.equal(doc.body.querySelector('[data-agy-draft-overview-submenu="true"]'), null);
  assert.equal(doc.querySelector('style[data-agy-draft-overview-style="true"]'), null);
});
