import {
  attachAgyAbortSignal,
  buildAgyScrollbarCss,
  createAgyEl,
  createAgyRafScheduler,
  createAgySvg,
  ensureAgyStyle,
  getAgyReactFiber,
  removeAgyStyle
} from './ui-tokens.mjs';

const DRAFT_OVERVIEW_STYLE_ATTR = 'data-agy-draft-overview-style';
const DRAFT_OVERVIEW_BTN_ATTR = 'data-agy-draft-overview-toggle';
const DRAFT_OVERVIEW_PANEL_ATTR = 'data-agy-draft-overview-panel';
const DRAFT_OVERVIEW_SUBMENU_ATTR = 'data-agy-draft-overview-submenu';
const DRAFT_OVERVIEW_TOOLBAR_SEL = '[data-testid="pane-titlebar-toolbar"]';
const DRAFT_OVERVIEW_HEADER_SEL = '[data-main-content-header]';
const DRAFT_OVERVIEW_BODY_SEL = '[data-main-content-body]';

const DRAFT_OVERVIEW_ICON_ARTICLE = 'M290-290H550v-60H290v60Zm0-160H670v-60H290v60Zm0-160H670v-60H290v60ZM212.31-140Q182-140 161-161t-21-51.31V-747.69Q140-778 161-799t51.31-21H747.69Q778-820 799-799t21,51.31v535.38Q820-182 799-161t-51.31,21H212.31Zm0-60H747.69q4.62,0 8.46-3.85t3.85-8.46V-747.69q0-4.62-3.85-8.46T747.69-760H212.31q-4.62,0-8.46,3.85T200-747.69v535.38q0,4.62 3.85,8.46t8.46,3.85ZM200-760q0,0 0,3.46t0,8.85v535.38q0,5.39 0,8.85t0,3.46t0-3.46t0-8.85V-747.69q0-5.39 0-8.85t0-3.46Z';
const DRAFT_OVERVIEW_ICON_REVIEW = 'M510-530h60v-80h80v-60H570v-80H510v80H430v60h80v80ZM430-370H650v-60H430v60ZM332.31-220Q302-220 281-241t-21-51.31V-827.69Q260-858 281-879t51.31-21H610L820-690v397.69Q820-262 799-241t-51.31,21H332.31Zm0-60H747.69q4.62,0 8.46-3.85t3.85-8.46V-660L580-840H332.31q-4.62,0-8.46,3.85T320-827.69v535.38q0,4.62 3.85,8.46t8.46,3.85Zm-160,220Q142-60 121-81t-21-51.31V-660h60v527.69q0,4.62 3.85,8.46t8.46,3.85H580v60H172.31ZM320-280q0,0 0-3.85t0-8.46V-827.69q0-4.62 0-8.46t0-3.85v180v367.69q0,4.62 0,8.46t0,3.85Z';
const DRAFT_OVERVIEW_ICON_FILES = 'M252.31-100Q222-100 201-121t-21-51.31V-787.69Q180-818 201-839t51.31-21H570L780-650v477.69Q780-142 759-121t-51.31,21H252.31ZM540-620V-800H252.31q-4.62,0-8.46,3.85T240-787.69v615.38q0,4.62 3.85,8.46t8.46,3.85H707.69q4.62,0 8.46-3.85t3.85-8.46V-620H540ZM240-800v180V-800v180v447.69q0,4.62 0,8.46t0,3.85t0-3.85t0-8.46V-787.69q0-4.62 0-8.46t0-3.85Z';
const DRAFT_OVERVIEW_ICON_TERMINAL = 'M172.31-180Q142-180 121-201t-21-51.31V-707.69Q100-738 121-759t51.31-21H787.69Q818-780 839-759t21,51.31v455.38Q860-222 839-201t-51.31,21H172.31Zm0-60H787.69q4.62,0 8.46-3.85t3.85-8.46V-640H160v387.69q0,4.62 3.85,8.46t8.46,3.85ZM300-294.23L258.23-336l103-104l-104-104L300-585.77L445.77-440L300-294.23ZM490-290v-60H710v60H490Z';
const DRAFT_OVERVIEW_ICON_PLUGINS = 'M208.85-197.69H713.46q3.85,0 6.35-2.69t2.5-6.54V-383.23l36.92-15.85q18.31-6.85 29.54-23.54T800-461.15q0-21.62-11.23-38.42t-29.54-24.04l-36.92-15.23V-715.38q0-4.23-2.5-6.73t-6.35-2.5H534.92l-7.31-51.08q-3.77-25.85-22.38-43.92t-44.08-18.08q-26.08,0-44.69,18.08t-22.38,43.92l-7.31,51.08H208.46q-3.46,0-5.96,2.5t-2.5,6.73V-624q51.77,17.15 84.15,62.04t32.38,100.81q0,57.31-32.19,102.19T200-297.69v90.77q0,3.85 2.5,6.54t6.35,2.69Zm0,60q-29,0-48.92-20.12T140-206.92V-347q48-1.54 82.27-33.58t34.27-80.58q0-45.62-34.46-78.12T140-575.69V-715.38q0-28.77 20.04-49t48.42-20.23H334.69q6.62-47.92 42.15-80.5t84.31-32.58q48.15,0 83.69,32.58t42.77,80.5H713.46q28.38,0 48.61,20.23t20.23,49v136.69q34.85,14.15 56.27,46.23T860-461.15q0,39.08-21.42,70.96t-56.27,46.58v136.69q0,29-20.23,49.11t-48.61,20.12H208.85ZM500-461.15Z';
const DRAFT_OVERVIEW_ICON_CHEVRON_RIGHT = 'M517.85-480l-184-184L376-706.15L602.15-480L376-253.85L333.85-296l184-184Z';

const DRAFT_OVERVIEW_BTN_BASE_CLS = 'agy-button agy-button-icon-lg inline-flex items-center font-medium transition-colors select-none outline-none cursor-pointer justify-center disabled:opacity-50 h-7 w-7 shrink-0 flex items-center justify-center rounded-lg group focus-visible:text-foreground focus-visible:bg-secondary';
const DRAFT_OVERVIEW_BTN_IDLE_CLS = `${DRAFT_OVERVIEW_BTN_BASE_CLS} bg-transparent text-secondary-foreground hover:text-foreground hover:bg-secondary`;
const DRAFT_OVERVIEW_BTN_ACTIVE_CLS = `${DRAFT_OVERVIEW_BTN_BASE_CLS} bg-secondary text-foreground`;

function draftOverviewCreateId() {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `draft-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function draftOverviewTrimStr(val) {
  return typeof val === 'string' ? val.trim() : '';
}

function draftOverviewNormUri(uri) {
  return draftOverviewTrimStr(uri).replace(/\/+$/, '');
}

/**
 * Resolve draft overview context (active project, workspace URI, and draft cascade id) for the Home route.
 */
export function resolveDraftOverviewContext({
  location = null,
  storeState = null,
  storageService = null,
  projects = null
} = {}) {
  const pathname = String(location?.pathname || '');
  if (pathname !== '/') return null;

  let queryProject = '';
  try {
    const rawSearch = String(location?.search || '');
    if (rawSearch) {
      queryProject = draftOverviewTrimStr(new URLSearchParams(rawSearch).get('project'));
    }
  } catch {}

  const projectId = queryProject
    || draftOverviewTrimStr(storeState?.newConvoResourceSelector?.lastSelectedProjectId)
    || draftOverviewTrimStr(storageService?.get?.('new-convo-last-selected-project'));

  let projectName = '';
  let folderUri = '';
  if (projectId && projectId !== 'outside-of-project') {
    const spMatched = Array.isArray(storeState?.sidebarProjects?.projects)
      ? storeState.sidebarProjects.projects.find(sp => sp?.id === projectId)
      : null;
    if (spMatched) {
      folderUri = draftOverviewTrimStr(spMatched.folderUris?.[0]);
      projectName = draftOverviewTrimStr(spMatched.name);
    }

    if (Array.isArray(projects)) {
      const matched = projects.find(item => item?.project?.id === projectId);
      if (matched?.project) {
        const pName = draftOverviewTrimStr(matched.project.name);
        if (pName) projectName = pName;
        if (!folderUri) {
          const resources = matched.project.projectResources?.resources;
          if (Array.isArray(resources)) {
            for (const res of resources) {
              const candidate = draftOverviewTrimStr(res?.folderUri || res?.uri);
              if (candidate) {
                folderUri = candidate;
                break;
              }
            }
          }
        }
      }
    }
  }

  const draftKey = projectId || '__home__';
  const draftCascadeId = draftOverviewTrimStr(
    storeState?.sidePanelV2?.draftCascadeIds?.[draftKey]
    ?? storeState?.sidePanel?.draftCascadeIds?.[draftKey]
  );

  return {
    projectId,
    projectName,
    folderUri,
    draftKey,
    draftCascadeId
  };
}

/**
 * Sum working-directory and staged diff stats for `folderUri` from `vcsWorkspaceState`.
 */
export function collectDraftReviewDiffStats(storeState, folderUri) {
  const normUri = draftOverviewNormUri(folderUri);
  const byUri = storeState?.vcsWorkspaceState?.byWorkspaceUri;
  if (!normUri || !byUri || typeof byUri !== 'object') return null;

  let entry = null;
  for (const [key, val] of Object.entries(byUri)) {
    if (draftOverviewNormUri(key) === normUri) {
      entry = val;
      break;
    }
  }
  if (!entry) {
    const suffix = `\0${normUri}`;
    for (const [key, val] of Object.entries(byUri)) {
      const normKey = draftOverviewNormUri(key);
      if (normKey.endsWith(suffix) || draftOverviewNormUri(val?.workspaceUri) === normUri) {
        entry = val;
        break;
      }
    }
  }
  if (!entry || typeof entry !== 'object') return null;

  const repos = [entry, ...(Array.isArray(entry.subRepos) ? entry.subRepos : [])];
  let additions = 0;
  let deletions = 0;
  for (const repo of repos) {
    if (!repo || typeof repo !== 'object') continue;
    for (const statObj of [repo.workingDirectoryStats, repo.stagedStats]) {
      if (!statObj || typeof statObj !== 'object') continue;
      const add = Number(statObj.additions);
      const del = Number(statObj.deletions);
      if (Number.isFinite(add) && add > 0) additions += add;
      if (Number.isFinite(del) && del > 0) deletions += del;
    }
  }

  return additions > 0 || deletions > 0 ? { additions, deletions } : null;
}

/**
 * Collect AUX_PANE UI sidecar panels and MCP App tools matching Antigravity's Plugins submenu.
 */
export function collectDraftOverviewPlugins({ extensibility = null, storeState = null } = {}) {
  let showUISidecars = false;
  if (extensibility) {
    const rawShow = extensibility.showUISidecars?.getState?.();
    showUISidecars = rawShow === undefined ? Boolean(extensibility.provider) : Boolean(rawShow);
  }

  const extensionViews = [];
  if (showUISidecars) {
    const sidecars = extensibility?.provider?.getState?.();
    if (Array.isArray(sidecars)) {
      for (const sidecar of sidecars) {
        if (!sidecar || sidecar.config?.disabled === true || sidecar.userConfig?.enabled === false) {
          continue;
        }
        const uiConfig = sidecar.config?.uiConfig;
        const views = uiConfig?.views;
        if (!Array.isArray(views)) continue;
        for (const view of views) {
          if (!view || view.entrypoint !== 1) continue;
          const viewPath = typeof view.path === 'string' && view.path ? view.path : '/';
          let url = '';
          if (sidecar.baseUrl) {
            url = typeof extensibility.resolveSidecarUrl === 'function'
              ? extensibility.resolveSidecarUrl(sidecar.baseUrl, viewPath)
              : `${String(sidecar.baseUrl).replace(/\/+$/, '')}${viewPath}`;
          }
          const title = draftOverviewTrimStr(view.title)
            || draftOverviewTrimStr(uiConfig?.displayName)
            || draftOverviewTrimStr(sidecar.config?.displayName)
            || draftOverviewTrimStr(sidecar.sidecarId);
          extensionViews.push({
            kind: 'sidecar',
            sidecarId: sidecar.sidecarId,
            title,
            path: viewPath,
            url: url || '',
            status: sidecar.status,
            lazy: !sidecar.baseUrl,
            userConfig: sidecar.userConfig
          });
        }
      }
    }
  }

  const mcpAppTools = [];
  const states = storeState?.mcpServerStatesApi?.queries?.all?.data?.states;
  if (Array.isArray(states)) {
    const rawItems = [];
    for (const srv of states) {
      const spec = srv?.spec;
      if (!spec || spec.disabled || srv.status !== 2) continue;
      const disabledTools = new Set(Array.isArray(spec.disabledTools) ? spec.disabledTools : []);
      const enabledTools = Array.isArray(spec.enabledTools) && spec.enabledTools.length > 0
        ? new Set(spec.enabledTools)
        : null;
      const tools = Array.isArray(srv.tools) ? srv.tools : [];
      const uiMeta = srv.toolUiMeta && typeof srv.toolUiMeta === 'object' ? srv.toolUiMeta : {};
      for (const tool of tools) {
        const toolName = tool?.name;
        if (!toolName || disabledTools.has(toolName) || (enabledTools && !enabledTools.has(toolName))) {
          continue;
        }
        const meta = uiMeta[toolName];
        const entrypoints = Array.isArray(meta?.entrypoints) ? meta.entrypoints : [];
        const ep = entrypoints.find(e => e?.type === 1);
        const resourceUri = draftOverviewTrimStr(meta?.resourceUri);
        if (!resourceUri || !ep) continue;
        const tabKey = (ep.tabKey === 1 || ep.tabKey === 'resourceUri') ? 'resourceUri' : undefined;
        const explicitTitle = draftOverviewTrimStr(ep.title);
        const title = explicitTitle
          || (tabKey === 'resourceUri'
            ? (resourceUri.replace(/^ui:\/\//, '').replace(/\/+$/, '') || resourceUri)
            : toolName);
        rawItems.push({
          hasExplicitTitle: Boolean(explicitTitle),
          item: {
            kind: 'mcpApp',
            serverName: spec.serverName,
            toolName,
            resourceUri,
            title,
            ...(tabKey ? { tabKey } : {})
          }
        });
      }
    }

    const dedupMap = new Map();
    for (const entry of rawItems) {
      const { item, hasExplicitTitle } = entry;
      if (item.tabKey !== 'resourceUri') {
        mcpAppTools.push(item);
        continue;
      }
      const key = `${item.serverName}\0${item.resourceUri}`;
      const existingIdx = dedupMap.get(key);
      if (existingIdx === undefined) {
        dedupMap.set(key, mcpAppTools.length);
        mcpAppTools.push(item);
      } else if (hasExplicitTitle) {
        mcpAppTools[existingIdx] = item;
      }
    }
  }

  return {
    showRow: Boolean((extensibility && showUISidecars) || extensionViews.length > 0 || mcpAppTools.length > 0),
    extensionViews,
    mcpAppTools
  };
}

/**
 * Ensure a `draft` panelScope exists in `sidePanelV2.draftCascadeIds` and return it.
 */
export function ensureDraftOverviewPanelScope(store, ctx, createId = draftOverviewCreateId) {
  const draftKey = ctx?.draftKey || '__home__';
  const projectId = draftOverviewTrimStr(ctx?.projectId);
  const storeState = store?.getState?.();
  let cascadeId = draftOverviewTrimStr(ctx?.draftCascadeId)
    || draftOverviewTrimStr(storeState?.sidePanelV2?.draftCascadeIds?.[draftKey])
    || draftOverviewTrimStr(storeState?.sidePanel?.draftCascadeIds?.[draftKey]);

  if (!cascadeId) {
    cascadeId = String(createId() || '').trim() || draftOverviewCreateId();
    store?.dispatch?.({
      type: 'sidePanelV2/ensureDraftCascadeId',
      payload: {
        cascadeId,
        projectId: projectId || undefined
      }
    });
  }

  return projectId
    ? { kind: 'draft', cascadeId, projectId }
    : { kind: 'draft', cascadeId };
}

function inspectDraftOverviewRuntime(anchorEl) {
  let fiber = getAgyReactFiber(anchorEl);
  let core = null;
  let store = null;
  let extensibility = null;

  const inspectVal = val => {
    if (!val || typeof val !== 'object') return;
    if (!core && val.core && (val.core.storageService || val.core.projectManagementService || val.core.commandsService)) {
      core = val.core;
    }
    if (!store && val.store && typeof val.store.getState === 'function') {
      store = val.store;
    }
    if (!extensibility && typeof val.get === 'function') {
      try {
        const ext = val.get('extensibility');
        if (ext) extensibility = ext;
      } catch {}
    }
  };

  for (let i = 0; i < 400 && fiber; i += 1, fiber = fiber.return) {
    if (core && store && extensibility) break;
    inspectVal(fiber.memoizedProps?.value);
    let dep = fiber.dependencies?.firstContext;
    for (let j = 0; j < 20 && dep; j += 1, dep = dep.next) {
      inspectVal(dep.memoizedValue);
    }
  }

  return { core, store, extensibility };
}

function buildDraftOverviewStylesheet() {
  return `
    [${DRAFT_OVERVIEW_PANEL_ATTR}="true"] {
      position: absolute;
      top: 8px;
      right: 8px;
      width: 320px;
      max-width: calc(100% - 16px);
      max-height: calc(100% - 16px);
      z-index: 40;
      isolation: isolate;
      display: flex;
      flex-direction: column;
      border-radius: 12px;
      border: 1px solid var(--border, rgba(127, 127, 127, 0.25));
      background: var(--card, var(--background, #1e1e1e));
      color: var(--foreground, inherit);
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.22);
      padding: 4px;
      overflow-y: auto;
      overscroll-behavior: contain;
    }
    [${DRAFT_OVERVIEW_PANEL_ATTR}="true"] .agy-do-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 4px 8px;
    }
    [${DRAFT_OVERVIEW_PANEL_ATTR}="true"] .agy-do-title {
      font-size: 12px;
      font-weight: 500;
      line-height: 16px;
      opacity: 0.55;
      color: var(--foreground, inherit);
      user-select: none;
    }
    [${DRAFT_OVERVIEW_PANEL_ATTR}="true"] .agy-do-project {
      font-size: 12px;
      line-height: 16px;
      color: var(--muted-foreground, #8e8e93);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      max-width: 170px;
    }
    [${DRAFT_OVERVIEW_PANEL_ATTR}="true"] .agy-do-rows {
      display: flex;
      flex-direction: column;
      gap: 1px;
    }
    [${DRAFT_OVERVIEW_PANEL_ATTR}="true"] .agy-do-row {
      display: flex;
      align-items: center;
      gap: 6px;
      width: 100%;
      padding: 6px 8px;
      min-height: 30px;
      border: none;
      border-radius: 8px;
      background: transparent;
      color: var(--secondary-foreground, var(--foreground, inherit));
      font: inherit;
      font-size: 13px;
      line-height: 18px;
      text-align: left;
      cursor: pointer;
      outline: none;
      user-select: none;
      transition: background-color 120ms ease, color 120ms ease;
    }
    [${DRAFT_OVERVIEW_PANEL_ATTR}="true"] .agy-do-row:hover,
    [${DRAFT_OVERVIEW_PANEL_ATTR}="true"] .agy-do-row:focus-visible,
    [${DRAFT_OVERVIEW_PANEL_ATTR}="true"] .agy-do-row[aria-expanded="true"] {
      background: var(--secondary, rgba(127, 127, 127, 0.14));
      color: var(--foreground, inherit);
    }
    [${DRAFT_OVERVIEW_PANEL_ATTR}="true"] .agy-do-row-icon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 16px;
      height: 16px;
      flex: 0 0 auto;
      color: var(--muted-foreground, #8e8e93);
    }
    [${DRAFT_OVERVIEW_PANEL_ATTR}="true"] .agy-do-row:hover .agy-do-row-icon,
    [${DRAFT_OVERVIEW_PANEL_ATTR}="true"] .agy-do-row:focus-visible .agy-do-row-icon,
    [${DRAFT_OVERVIEW_PANEL_ATTR}="true"] .agy-do-row[aria-expanded="true"] .agy-do-row-icon {
      color: var(--foreground, inherit);
    }
    [${DRAFT_OVERVIEW_PANEL_ATTR}="true"] .agy-do-row-label {
      flex: 1 1 auto;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    [${DRAFT_OVERVIEW_PANEL_ATTR}="true"] .agy-do-diff-stats {
      margin-left: auto;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: 12px;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    [${DRAFT_OVERVIEW_PANEL_ATTR}="true"] .agy-do-diff-add {
      color: #22c55e;
    }
    [${DRAFT_OVERVIEW_PANEL_ATTR}="true"] .agy-do-diff-del {
      color: #ef4444;
    }
    [${DRAFT_OVERVIEW_PANEL_ATTR}="true"] .agy-do-row-trailing {
      margin-left: auto;
      display: inline-flex;
      align-items: center;
      color: var(--muted-foreground, #8e8e93);
      flex: 0 0 auto;
    }
    [${DRAFT_OVERVIEW_SUBMENU_ATTR}="true"] {
      position: fixed;
      z-index: 6000;
      isolation: isolate;
      min-width: 180px;
      max-width: 260px;
      max-height: 192px;
      overflow-y: auto;
      overscroll-behavior: contain;
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 4px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(127, 127, 127, 0.25));
      background: var(--card, var(--background, #1e1e1e));
      color: var(--foreground, inherit);
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.24);
    }
    [${DRAFT_OVERVIEW_SUBMENU_ATTR}="true"] .agy-do-submenu-item {
      display: flex;
      align-items: center;
      gap: 8px;
      width: 100%;
      padding: 6px 8px;
      border: none;
      border-radius: 8px;
      background: transparent;
      color: var(--secondary-foreground, var(--foreground, inherit));
      font: inherit;
      font-size: 13px;
      line-height: 18px;
      text-align: left;
      cursor: pointer;
      outline: none;
      user-select: none;
    }
    [${DRAFT_OVERVIEW_SUBMENU_ATTR}="true"] .agy-do-submenu-item:hover,
    [${DRAFT_OVERVIEW_SUBMENU_ATTR}="true"] .agy-do-submenu-item:focus-visible {
      background: var(--secondary, rgba(127, 127, 127, 0.14));
      color: var(--foreground, inherit);
    }
    [${DRAFT_OVERVIEW_SUBMENU_ATTR}="true"] .agy-do-submenu-empty {
      padding: 4px 8px;
      font-size: 12px;
      line-height: 18px;
      font-style: italic;
      color: var(--muted-foreground, #8e8e93);
      white-space: nowrap;
    }
${buildAgyScrollbarCss(`[${DRAFT_OVERVIEW_PANEL_ATTR}="true"], [${DRAFT_OVERVIEW_SUBMENU_ATTR}="true"]`)}
  `;
}

/**
 * Restore the top-right Overview toggle button & launcher card on empty/draft project pages (`/?project=...`).
 */
export function createDraftOverview(doc = globalThis.document, {
  enabled = () => true,
  signal = null,
  onOpenTerminalFallback = null
} = {}) {
  const win = doc?.defaultView || (typeof globalThis.window !== 'undefined' ? globalThis.window : null);
  const controller = new AbortController();
  let disposed = false;
  let styleEl = null;
  let toggleBtn = null;
  let panelEl = null;
  let submenuEl = null;
  let panelOpen = false;
  let submenuOpen = false;
  let submenuHoverOpenTimer = null;
  let submenuHoverCloseTimer = null;
  let lastPanelSig = '';
  let lastSubmenuSig = '';
  let observer = null;
  let lastRuntime = { core: null, store: null, extensibility: null };
  let lastCtx = null;
  let lastPlugins = { showRow: false, extensionViews: [], mcpAppTools: [] };
  const liveUnsubs = new Set();
  const subscribedStoreTargets = new Set();

  const state = {
    mode: 'idle'
  };

  if (attachAgyAbortSignal(signal, () => dispose())) {
    controller.abort();
    return {
      get mode() { return state.mode; },
      sync() {},
      onRouteChange() {},
      status() { return { mode: state.mode, open: false, projectId: '' }; },
      dispose() {}
    };
  }

  const clearSubmenuTimers = () => {
    if (submenuHoverOpenTimer !== null) {
      clearTimeout(submenuHoverOpenTimer);
      submenuHoverOpenTimer = null;
    }
    if (submenuHoverCloseTimer !== null) {
      clearTimeout(submenuHoverCloseTimer);
      submenuHoverCloseTimer = null;
    }
  };

  const clearLiveSubscriptions = () => {
    for (const unsub of liveUnsubs) {
      try { unsub(); } catch {}
    }
    liveUnsubs.clear();
    subscribedStoreTargets.clear();
  };

  const removeStyle = () => {
    styleEl = removeAgyStyle(doc, DRAFT_OVERVIEW_STYLE_ATTR, styleEl);
  };

  const ensureStyle = () => {
    styleEl = ensureAgyStyle(doc, DRAFT_OVERVIEW_STYLE_ATTR, buildDraftOverviewStylesheet, styleEl);
  };

  const removeToggleBtn = () => {
    if (toggleBtn) {
      try { toggleBtn.remove?.(); } catch {}
      toggleBtn = null;
    }
    for (const node of doc?.querySelectorAll?.(`[${DRAFT_OVERVIEW_BTN_ATTR}="true"]`) || []) {
      try { node.remove?.(); } catch {}
    }
  };

  const closeSubmenu = () => {
    clearSubmenuTimers();
    submenuOpen = false;
    lastSubmenuSig = '';
    if (submenuEl) {
      try { submenuEl.remove?.(); } catch {}
      submenuEl = null;
    }
    for (const node of doc?.querySelectorAll?.(`[${DRAFT_OVERVIEW_SUBMENU_ATTR}="true"]`) || []) {
      try { node.remove?.(); } catch {}
    }
    const pluginsBtn = panelEl?.querySelector?.('[data-testid="overview-panel-row-plugins"]');
    pluginsBtn?.setAttribute?.('aria-expanded', 'false');
  };

  const closePanel = ({ skipSync = false } = {}) => {
    closeSubmenu();
    clearLiveSubscriptions();
    panelOpen = false;
    lastPanelSig = '';
    if (panelEl) {
      try { panelEl.remove?.(); } catch {}
      panelEl = null;
    }
    for (const node of doc?.querySelectorAll?.(`[${DRAFT_OVERVIEW_PANEL_ATTR}="true"]`) || []) {
      try { node.remove?.(); } catch {}
    }
    if (!skipSync && !disposed) {
      state.mode = toggleBtn?.isConnected ? 'mounted' : 'idle';
      syncButtonVisualState();
    }
  };

  const clearAll = () => {
    closePanel({ skipSync: true });
    removeToggleBtn();
    removeStyle();
    state.mode = 'idle';
  };

  const syncButtonVisualState = () => {
    if (!toggleBtn) return;
    const nextCls = panelOpen ? DRAFT_OVERVIEW_BTN_ACTIVE_CLS : DRAFT_OVERVIEW_BTN_IDLE_CLS;
    if (toggleBtn.className !== nextCls) toggleBtn.className = nextCls;
    toggleBtn.setAttribute?.('aria-pressed', panelOpen ? 'true' : 'false');
  };

  const resolveToolbarContainer = () => {
    const toolbar = doc?.querySelector?.(DRAFT_OVERVIEW_TOOLBAR_SEL);
    if (!toolbar) return { toolbar: null, container: null };
    const moreBtn = toolbar.querySelector?.('[data-testid="titlebar-more-actions"]');
    if (moreBtn?.parentElement) {
      return { toolbar, container: moreBtn.parentElement };
    }
    const bottomTermBtn = toolbar.querySelector?.('[data-testid="toggle-bottom-terminal-panel"]');
    if (bottomTermBtn?.parentElement) {
      return { toolbar, container: bottomTermBtn.parentElement };
    }
    const lastChild = toolbar.lastElementChild;
    const container = lastChild && lastChild.tagName !== 'BUTTON' ? lastChild : toolbar;
    return { toolbar, container };
  };

  const hasNativeOverviewToggle = () => {
    const candidates = doc?.querySelectorAll?.('[data-testid="toggle-overview-panel"]') || [];
    for (const node of candidates) {
      if (!node.hasAttribute?.(DRAFT_OVERVIEW_BTN_ATTR)) {
        return true;
      }
    }
    return false;
  };

  const dispatchAuxPaneTab = (content, { keepOpen = false } = {}) => {
    const { core, store } = lastRuntime;
    const ctx = lastCtx || resolveDraftOverviewContext({
      location: win?.location,
      storeState: store?.getState?.(),
      storageService: core?.storageService,
      projects: core?.projectManagementService?.projectsStateProvider?.getState?.()
    });
    if (typeof store?.dispatch !== 'function') return null;

    const panelScope = ensureDraftOverviewPanelScope(store, ctx);
    const hasV2 = Boolean(store.getState?.()?.sidePanelV2);
    const setContentType = hasV2 ? 'sidePanelV2/setContent' : 'sidePanel/setContent';
    const payload = { panelScope, content };
    if (keepOpen) payload.keepOpen = true;

    store.dispatch({ type: setContentType, payload });
    store.dispatch({
      type: 'sidePanel/setSidePanelOpen',
      payload: { panelScope, isOpen: true }
    });
    return panelScope;
  };

  const openDraftAuxTab = actionType => {
    const { core, store } = lastRuntime;
    const ctx = lastCtx || resolveDraftOverviewContext({
      location: win?.location,
      storeState: store?.getState?.(),
      storageService: core?.storageService,
      projects: core?.projectManagementService?.projectsStateProvider?.getState?.()
    });

    if (actionType === 'terminal') {
      closePanel();
      const cmds = core?.commandsService;
      if (typeof cmds?.executeCommand === 'function' && (typeof cmds.hasHandler !== 'function' || cmds.hasHandler('openNewTerminalTab'))) {
        cmds.executeCommand('openNewTerminalTab');
        return;
      }
      if (typeof onOpenTerminalFallback === 'function') {
        const rawProjectId = ctx?.projectId || '';
        const isSentinel = !rawProjectId || rawProjectId === 'outside-of-project';
        onOpenTerminalFallback({
          id: isSentinel ? '' : rawProjectId,
          name: isSentinel ? '' : (ctx?.projectName || ''),
          folderUri: isSentinel ? '' : (ctx?.folderUri || '')
        });
      }
      return;
    }

    if (actionType === 'review') {
      dispatchAuxPaneTab({ type: 'reviewChanges', reviewChanges: { cascadeId: '' } });
    } else if (actionType === 'files') {
      dispatchAuxPaneTab({ type: 'fileView', fileView: {} }, { keepOpen: true });
    }

    closePanel();
  };

  const openPluginSidecar = item => {
    const { extensibility } = lastRuntime;
    const panelScope = dispatchAuxPaneTab({
      type: 'sidecarView',
      sidecarView: {
        sidecarId: item.sidecarId,
        path: item.path,
        url: item.url || '',
        title: item.title
      }
    });
    const shouldStart = item.userConfig?.enabled !== false
      && (item.status === 0 || item.status === 2 || item.status === 3 || (item.lazy && !item.url));
    if (shouldStart && panelScope?.cascadeId && typeof extensibility?.ensureSidecarStarted === 'function') {
      Promise.resolve(extensibility.ensureSidecarStarted(item.sidecarId, panelScope.cascadeId)).catch(() => {});
    }
    closePanel();
  };

  const openPluginMcpApp = item => {
    const mcpAppView = {
      serverName: item.serverName,
      toolName: item.toolName,
      resourceUri: item.resourceUri,
      title: item.title
    };
    if (item.tabKey) mcpAppView.tabKey = item.tabKey;
    dispatchAuxPaneTab({ type: 'mcpAppView', mcpAppView });
    closePanel();
  };

  const positionSubmenu = (triggerBtn, menuNode) => {
    const rect = triggerBtn?.getBoundingClientRect?.();
    const vw = Number(win?.innerWidth) > 0 ? Number(win.innerWidth) : 1280;
    const vh = Number(win?.innerHeight) > 0 ? Number(win.innerHeight) : 800;
    const measured = menuNode?.getBoundingClientRect?.();
    const subW = Number(measured?.width) > 0 ? Number(measured.width) : 200;
    const subH = Number(measured?.height) > 0 ? Number(measured.height) : 120;

    let left = 8;
    let top = 48;
    if (rect) {
      left = rect.left - subW - 6;
      if (left < 8 && rect.right + 6 + subW <= vw - 8) {
        left = rect.right + 6;
      }
      left = Math.max(8, Math.min(Math.max(8, vw - subW - 8), left));
      top = Math.max(8, Math.min(Math.max(8, vh - subH - 8), rect.top));
    }
    menuNode.style.left = `${Math.round(left)}px`;
    menuNode.style.top = `${Math.round(top)}px`;
  };

  const renderSubmenu = (triggerBtn, plugins) => {
    if (!submenuOpen || !panelOpen || !doc?.body || !doc?.createElement) return;
    const sig = JSON.stringify({
      ext: plugins.extensionViews.map(v => [v.sidecarId, v.path, v.title, v.url, v.status]),
      mcp: plugins.mcpAppTools.map(t => [t.serverName, t.toolName, t.resourceUri, t.title, t.tabKey || ''])
    });
    if (submenuEl && submenuEl.isConnected && sig === lastSubmenuSig) {
      positionSubmenu(triggerBtn, submenuEl);
      return;
    }
    lastSubmenuSig = sig;

    if (!submenuEl || !submenuEl.isConnected) {
      for (const node of doc.querySelectorAll?.(`[${DRAFT_OVERVIEW_SUBMENU_ATTR}="true"]`) || []) {
        try { node.remove?.(); } catch {}
      }
      submenuEl = createAgyEl('div', {
        doc,
        cls: 'agy-overlay rounded-[10px] border border-border bg-card text-foreground shadow-md',
        attrs: {
          [DRAFT_OVERVIEW_SUBMENU_ATTR]: 'true',
          'data-testid': 'agy-draft-overview-plugins-submenu',
          'data-browser-occluder': 'true',
          role: 'menu',
          'aria-label': 'Plugins'
        },
        on: {
          mouseenter: () => {
            if (submenuHoverCloseTimer !== null) {
              clearTimeout(submenuHoverCloseTimer);
              submenuHoverCloseTimer = null;
            }
          },
          mouseleave: () => {
            if (submenuHoverCloseTimer !== null) clearTimeout(submenuHoverCloseTimer);
            submenuHoverCloseTimer = setTimeout(() => {
              submenuHoverCloseTimer = null;
              if (!disposed) closeSubmenu();
            }, 150);
          }
        }
      });
      doc.body.appendChild(submenuEl);
    }

    submenuEl.textContent = '';
    const svgOpts = { viewBox: '0 -960 960 960', fill: 'currentColor', doc };

    if (plugins.extensionViews.length === 0 && plugins.mcpAppTools.length === 0) {
      submenuEl.appendChild(createAgyEl('div', {
        doc,
        cls: 'agy-do-submenu-empty',
        attrs: { 'data-testid': 'plugins-submenu-empty' },
        text: 'No plugins available'
      }));
    } else {
      for (const item of plugins.extensionViews) {
        submenuEl.appendChild(createAgyEl('button', {
          doc,
          type: 'button',
          cls: 'agy-do-submenu-item',
          attrs: {
            role: 'menuitem',
            'data-testid': 'plugins-submenu-item',
            'data-sidecar-id': item.sidecarId
          },
          on: {
            click: ev => {
              ev?.stopPropagation?.();
              openPluginSidecar(item);
            }
          }
        },
          createAgyEl('span', { doc, cls: 'agy-do-row-icon', attrs: { 'aria-hidden': 'true' } },
            createAgySvg(16, [DRAFT_OVERVIEW_ICON_PLUGINS], svgOpts)
          ),
          createAgyEl('span', { doc, cls: 'truncate', text: item.title })
        ));
      }
      for (const tool of plugins.mcpAppTools) {
        submenuEl.appendChild(createAgyEl('button', {
          doc,
          type: 'button',
          cls: 'agy-do-submenu-item',
          attrs: {
            role: 'menuitem',
            'data-testid': 'plugins-submenu-mcp-app-item'
          },
          on: {
            click: ev => {
              ev?.stopPropagation?.();
              openPluginMcpApp(tool);
            }
          }
        },
          createAgyEl('span', { doc, cls: 'agy-do-row-icon', attrs: { 'aria-hidden': 'true' } },
            createAgySvg(16, [DRAFT_OVERVIEW_ICON_PLUGINS], svgOpts)
          ),
          createAgyEl('span', { doc, cls: 'truncate', text: tool.title })
        ));
      }
    }

    triggerBtn?.setAttribute?.('aria-expanded', 'true');
    positionSubmenu(triggerBtn, submenuEl);
  };

  const attachLiveSubscriptions = () => {
    const { store, extensibility } = lastRuntime;
    if (store && typeof store.subscribe === 'function' && !subscribedStoreTargets.has(store)) {
      subscribedStoreTargets.add(store);
      const unsub = store.subscribe(() => scheduleSync());
      if (typeof unsub === 'function') liveUnsubs.add(unsub);
    }
    const provider = extensibility?.provider;
    if (provider && typeof provider.onDidChange === 'function' && !subscribedStoreTargets.has(provider)) {
      subscribedStoreTargets.add(provider);
      const unsub = provider.onDidChange(() => scheduleSync());
      if (typeof unsub === 'function') liveUnsubs.add(unsub);
    }
    const showSidecars = extensibility?.showUISidecars;
    if (showSidecars && typeof showSidecars.onDidChange === 'function' && !subscribedStoreTargets.has(showSidecars)) {
      subscribedStoreTargets.add(showSidecars);
      const unsub = showSidecars.onDidChange(() => scheduleSync());
      if (typeof unsub === 'function') liveUnsubs.add(unsub);
    }
  };

  const renderPanel = (ctx, diffStats, plugins) => {
    if (!panelOpen || !doc?.createElement) return;
    const host = doc.querySelector?.(DRAFT_OVERVIEW_BODY_SEL) || doc.body;
    if (!host) return;

    const projectName = ctx?.projectName || '';
    const sig = JSON.stringify({
      projectId: ctx?.projectId || '',
      projectName,
      diffStats: diffStats ? [diffStats.additions, diffStats.deletions] : null,
      showPlugins: plugins.showRow,
      ext: plugins.extensionViews.map(v => [v.sidecarId, v.path, v.title, v.url, v.status]),
      mcp: plugins.mcpAppTools.map(t => [t.serverName, t.toolName, t.resourceUri, t.title, t.tabKey || ''])
    });
    if (panelEl && panelEl.isConnected && panelEl.parentElement === host && sig === lastPanelSig) {
      if (submenuOpen && plugins.showRow) {
        const pluginsBtn = panelEl.querySelector?.('[data-testid="overview-panel-row-plugins"]');
        if (pluginsBtn) renderSubmenu(pluginsBtn, plugins);
      } else if (!plugins.showRow) {
        closeSubmenu();
      }
      return;
    }
    lastPanelSig = sig;

    if (!panelEl || !panelEl.isConnected || panelEl.parentElement !== host) {
      if (panelEl) {
        try { panelEl.remove?.(); } catch {}
      }
      for (const node of doc.querySelectorAll?.(`[${DRAFT_OVERVIEW_PANEL_ATTR}="true"]`) || []) {
        try { node.remove?.(); } catch {}
      }
      panelEl = createAgyEl('div', {
        doc,
        cls: 'agy-overlay rounded-xl border border-border bg-card text-foreground shadow-md',
        attrs: {
          [DRAFT_OVERVIEW_PANEL_ATTR]: 'true',
          'data-testid': 'agy-draft-overview-panel',
          'data-browser-occluder': 'true',
          role: 'dialog',
          'aria-label': 'Overview'
        }
      });
      host.appendChild(panelEl);
    }

    panelEl.textContent = '';
    const svgOpts = { viewBox: '0 -960 960 960', fill: 'currentColor', doc };

    panelEl.appendChild(createAgyEl('div', { doc, cls: 'agy-do-header' },
      createAgyEl('span', { doc, cls: 'agy-do-title', text: 'Overview' }),
      projectName ? createAgyEl('span', { doc, cls: 'agy-do-project', title: projectName, text: projectName }) : null
    ));

    const makeRow = (testId, iconPath, label, actionType, { detail = null, trailing = null, attrs = null, on = null } = {}) => createAgyEl('button', {
      doc,
      type: 'button',
      cls: 'agy-do-row',
      attrs: { 'data-testid': testId, ...(attrs || {}) },
      on: {
        click: ev => {
          ev?.stopPropagation?.();
          if (actionType) openDraftAuxTab(actionType);
        },
        ...(on || {})
      }
    },
      createAgyEl('span', { doc, cls: 'agy-do-row-icon', attrs: { 'aria-hidden': 'true' } },
        createAgySvg(16, [iconPath], svgOpts)
      ),
      createAgyEl('span', { doc, cls: 'agy-do-row-label', text: label }),
      detail,
      trailing
    );

    const diffStatsEl = diffStats
      ? createAgyEl('span', {
          doc,
          cls: 'agy-do-diff-stats',
          attrs: {
            'data-testid': 'overview-panel-row-review-diff-stats',
            role: 'img',
            'aria-label': `${diffStats.additions} lines added, ${diffStats.deletions} lines removed`
          }
        },
          createAgyEl('span', { doc, cls: 'agy-do-diff-add', attrs: { 'aria-hidden': 'true' }, text: `+${diffStats.additions}` }),
          createAgyEl('span', { doc, cls: 'agy-do-diff-del', attrs: { 'aria-hidden': 'true' }, text: `-${diffStats.deletions}` })
        )
      : null;

    let pluginsBtn = null;
    if (plugins.showRow) {
      pluginsBtn = makeRow(
        'overview-panel-row-plugins',
        DRAFT_OVERVIEW_ICON_PLUGINS,
        'Plugins',
        null,
        {
          attrs: {
            'aria-haspopup': 'menu',
            'aria-expanded': submenuOpen ? 'true' : 'false'
          },
          trailing: createAgyEl('span', { doc, cls: 'agy-do-row-trailing', attrs: { 'aria-hidden': 'true' } },
            createAgySvg(14, [DRAFT_OVERVIEW_ICON_CHEVRON_RIGHT], svgOpts)
          ),
          on: {
            mouseenter: () => {
              if (submenuHoverCloseTimer !== null) {
                clearTimeout(submenuHoverCloseTimer);
                submenuHoverCloseTimer = null;
              }
              if (submenuOpen) return;
              if (submenuHoverOpenTimer !== null) clearTimeout(submenuHoverOpenTimer);
              submenuHoverOpenTimer = setTimeout(() => {
                submenuHoverOpenTimer = null;
                if (disposed || !panelOpen) return;
                submenuOpen = true;
                renderSubmenu(pluginsBtn, lastPlugins);
              }, 60);
            },
            mouseleave: () => {
              if (submenuHoverOpenTimer !== null) {
                clearTimeout(submenuHoverOpenTimer);
                submenuHoverOpenTimer = null;
              }
              if (!submenuOpen) return;
              if (submenuHoverCloseTimer !== null) clearTimeout(submenuHoverCloseTimer);
              submenuHoverCloseTimer = setTimeout(() => {
                submenuHoverCloseTimer = null;
                if (!disposed) closeSubmenu();
              }, 150);
            },
            click: ev => {
              ev?.stopPropagation?.();
              clearSubmenuTimers();
              submenuOpen = !submenuOpen;
              if (submenuOpen) {
                renderSubmenu(pluginsBtn, lastPlugins);
              } else {
                closeSubmenu();
              }
            }
          }
        }
      );
    }

    panelEl.appendChild(createAgyEl('div', { doc, cls: 'agy-do-rows' },
      makeRow('overview-panel-row-review', DRAFT_OVERVIEW_ICON_REVIEW, 'Review', 'review', { detail: diffStatsEl }),
      makeRow('overview-panel-row-files', DRAFT_OVERVIEW_ICON_FILES, 'Files', 'files'),
      makeRow('overview-panel-row-terminal', DRAFT_OVERVIEW_ICON_TERMINAL, 'Terminal', 'terminal'),
      pluginsBtn
    ));

    if (submenuOpen && pluginsBtn) {
      renderSubmenu(pluginsBtn, plugins);
    } else if (!plugins.showRow) {
      closeSubmenu();
    }
  };

  const ensureToggleBtn = container => {
    if (!container || !doc?.createElement) return;
    if (!toggleBtn || !toggleBtn.isConnected || toggleBtn.parentElement !== container) {
      removeToggleBtn();
      toggleBtn = createAgyEl('button', {
        doc,
        type: 'button',
        title: 'Toggle Overview Panel',
        cls: panelOpen ? DRAFT_OVERVIEW_BTN_ACTIVE_CLS : DRAFT_OVERVIEW_BTN_IDLE_CLS,
        style: { appRegion: 'no-drag' },
        attrs: {
          [DRAFT_OVERVIEW_BTN_ATTR]: 'true',
          'data-testid': 'agy-draft-overview-toggle',
          'data-overview-panel-toggle': '',
          'aria-label': 'Toggle Overview Panel',
          'aria-pressed': panelOpen ? 'true' : 'false'
        },
        on: {
          click: ev => {
            ev?.stopPropagation?.();
            panelOpen = !panelOpen;
            sync();
          }
        }
      },
        createAgyEl('span', {
          doc,
          cls: 'relative flex items-center justify-center',
          style: { width: '18px', height: '18px' }
        },
          createAgyEl('span', {
            doc,
            cls: 'absolute inset-0 flex items-center justify-center'
          }, createAgySvg(18, [DRAFT_OVERVIEW_ICON_ARTICLE], {
            viewBox: '0 -960 960 960',
            fill: 'currentColor',
            className: 'pointer-events-none outline-none',
            doc
          }))
        )
      );

      const moreBtn = container.querySelector?.('[data-testid="titlebar-more-actions"]');
      const bottomTermBtn = container.querySelector?.('[data-testid="toggle-bottom-terminal-panel"]');
      if (moreBtn && moreBtn.parentElement === container && typeof container.insertBefore === 'function') {
        container.insertBefore(toggleBtn, moreBtn.nextSibling || null);
      } else if (bottomTermBtn && bottomTermBtn.parentElement === container && typeof container.insertBefore === 'function') {
        container.insertBefore(toggleBtn, bottomTermBtn);
      } else {
        container.appendChild(toggleBtn);
      }
    }
    syncButtonVisualState();
  };

  const sync = () => {
    if (disposed || !doc) return;
    let isOn = false;
    try {
      isOn = Boolean(enabled());
    } catch {
      isOn = false;
    }
    if (!isOn) {
      clearAll();
      return;
    }

    const pathname = String(win?.location?.pathname || '');
    if (pathname !== '/' || hasNativeOverviewToggle()) {
      clearAll();
      return;
    }

    const { toolbar, container } = resolveToolbarContainer();
    if (!toolbar || !container) {
      clearAll();
      return;
    }

    const runtime = inspectDraftOverviewRuntime(toolbar);
    if (!runtime.core || !runtime.store || !runtime.extensibility) {
      const hdr = doc.querySelector?.(DRAFT_OVERVIEW_HEADER_SEL);
      if (hdr) {
        const hdrRuntime = inspectDraftOverviewRuntime(hdr);
        if (!runtime.core) runtime.core = hdrRuntime.core;
        if (!runtime.store) runtime.store = hdrRuntime.store;
        if (!runtime.extensibility) runtime.extensibility = hdrRuntime.extensibility;
      }
    }
    lastRuntime = runtime;

    const storeState = runtime.store?.getState?.();
    const ctx = resolveDraftOverviewContext({
      location: win?.location,
      storeState,
      storageService: runtime.core?.storageService,
      projects: runtime.core?.projectManagementService?.projectsStateProvider?.getState?.()
    });
    lastCtx = ctx;

    const diffStats = collectDraftReviewDiffStats(storeState, ctx?.folderUri);
    const plugins = collectDraftOverviewPlugins({
      extensibility: runtime.extensibility,
      storeState
    });
    lastPlugins = plugins;

    ensureStyle();
    ensureToggleBtn(container);
    if (panelOpen) {
      attachLiveSubscriptions();
      renderPanel(ctx, diffStats, plugins);
      state.mode = 'open';
    } else {
      closePanel({ skipSync: true });
      state.mode = 'mounted';
    }
  };

  const onRouteChange = pathname => {
    if (disposed) return;
    if (String(pathname || '') !== '/') {
      clearAll();
    } else {
      sync();
    }
  };

  const onDocPointerDown = event => {
    if (disposed || !panelOpen) return;
    const target = event?.target;
    if (!target) return;
    if (panelEl && (target === panelEl || panelEl.contains?.(target))) return;
    if (submenuEl && (target === submenuEl || submenuEl.contains?.(target))) return;
    if (toggleBtn && (target === toggleBtn || toggleBtn.contains?.(target))) return;
    if (target.closest?.(`[${DRAFT_OVERVIEW_PANEL_ATTR}="true"], [${DRAFT_OVERVIEW_SUBMENU_ATTR}="true"], [${DRAFT_OVERVIEW_BTN_ATTR}="true"]`)) return;
    closePanel();
  };

  const onDocKeyDown = event => {
    if (disposed) return;
    if (
      event?.ctrlKey &&
      event?.altKey &&
      !event?.metaKey &&
      !event?.shiftKey &&
      String(event?.key || '').toLowerCase() === 'o'
    ) {
      let isOn = false;
      try { isOn = Boolean(enabled()); } catch { isOn = false; }
      const pathname = String(win?.location?.pathname || '');
      if (isOn && pathname === '/' && !hasNativeOverviewToggle()) {
        const { toolbar } = resolveToolbarContainer();
        if (toolbar) {
          event?.preventDefault?.();
          panelOpen = !panelOpen;
          sync();
          return;
        }
      }
    }

    if (!panelOpen) return;
    if (event?.key === 'Escape') {
      event?.preventDefault?.();
      if (submenuOpen) {
        closeSubmenu();
      } else {
        closePanel();
      }
    }
  };

  const listenerOpts = { capture: true, signal: controller.signal };
  doc?.addEventListener?.('pointerdown', onDocPointerDown, listenerOpts);
  doc?.addEventListener?.('keydown', onDocKeyDown, listenerOpts);

  const scheduler = createAgyRafScheduler(() => { if (!disposed) sync(); }, { win });
  const scheduleSync = () => {
    if (!disposed) scheduler.schedule();
  };

  if (typeof globalThis.MutationObserver === 'function' && doc?.body) {
    observer = new globalThis.MutationObserver(mutations => {
      if (disposed) return;
      for (const m of mutations) {
        const t = m?.target;
        if (t && (
          t === toggleBtn ||
          toggleBtn?.contains?.(t) ||
          t === panelEl ||
          panelEl?.contains?.(t) ||
          t === submenuEl ||
          submenuEl?.contains?.(t) ||
          t.closest?.(`[${DRAFT_OVERVIEW_PANEL_ATTR}="true"], [${DRAFT_OVERVIEW_SUBMENU_ATTR}="true"], [${DRAFT_OVERVIEW_BTN_ATTR}="true"]`)
        )) {
          continue;
        }
        if (
          t?.closest?.(`${DRAFT_OVERVIEW_TOOLBAR_SEL}, ${DRAFT_OVERVIEW_HEADER_SEL}`) ||
          t?.querySelector?.(`${DRAFT_OVERVIEW_TOOLBAR_SEL}, [data-testid="toggle-overview-panel"]`)
        ) {
          scheduleSync();
          return;
        }
      }
    });
    observer.observe(doc.body, { childList: true, subtree: true });
  }

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    scheduler.cancel();
    if (observer) {
      try { observer.disconnect(); } catch {}
      observer = null;
    }
    doc?.removeEventListener?.('pointerdown', onDocPointerDown, { capture: true });
    doc?.removeEventListener?.('keydown', onDocKeyDown, { capture: true });
    controller.abort();
    clearAll();
  };

  return {
    get mode() {
      return state.mode;
    },
    sync,
    onRouteChange,
    status() {
      return {
        mode: state.mode,
        open: panelOpen,
        projectId: lastCtx?.projectId || ''
      };
    },
    dispose
  };
}
