const EMPTY_WORKSPACES_STYLE_ATTR = 'data-agy-empty-workspaces-style';
const ROOT_ATTR = 'data-agy-empty-workspaces';
const MENU_ATTR = 'data-agy-empty-workspaces-menu';
const DIALOG_ATTR = 'data-agy-empty-workspaces-dialog';
const ROW_ATTR = 'data-agy-empty-workspace-id';

const LIST_SELECTOR = '[data-testid="conversation-list-sidebar"]';
const NAV_SELECTOR = '[role="navigation"][aria-label="Sidebar"], [role="navigation"]';

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Convert a protobuf Timestamp, ISO string, or epoch number into milliseconds.
 */
export function parseProtoTimestampMs(ts) {
  if (ts === null || ts === undefined) return 0;
  if (typeof ts === 'number') {
    return Number.isFinite(ts) && ts > 0 ? ts : 0;
  }
  if (typeof ts === 'bigint') {
    const n = Number(ts);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }
  if (typeof ts === 'string') {
    const trimmed = ts.trim();
    if (!trimmed) return 0;
    if (/^\d+$/.test(trimmed)) {
      const n = Number(trimmed);
      return Number.isFinite(n) && n > 0 ? n : 0;
    }
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }
  if (typeof ts === 'object') {
    const secRaw = ts.seconds;
    const nanoRaw = ts.nanos ?? 0;
    if (secRaw !== undefined && secRaw !== null) {
      const sec = typeof secRaw === 'bigint' ? Number(secRaw) : Number(secRaw);
      const nano = typeof nanoRaw === 'bigint' ? Number(nanoRaw) : Number(nanoRaw);
      if (Number.isFinite(sec)) {
        const ms = sec * 1000 + (Number.isFinite(nano) ? Math.floor(nano / 1e6) : 0);
        return ms > 0 ? ms : 0;
      }
    }
  }
  return 0;
}

/**
 * Safely parse a JSON-encoded string array from Antigravity storageService.
 */
export function parseJsonArray(raw) {
  if (Array.isArray(raw)) {
    return raw.filter(item => typeof item === 'string' && item.trim().length > 0);
  }
  if (typeof raw !== 'string') return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  try {
    const parsed = JSON.parse(trimmed);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(item => typeof item === 'string' && item.trim().length > 0);
  } catch {
    return [];
  }
}

function parseBoolFlag(raw) {
  return raw === true || raw === 'true';
}

function parseStringFlag(raw, fallback = '') {
  return typeof raw === 'string' && raw.trim() ? raw.trim() : fallback;
}

function getConversationTitle(cascadeId, summary) {
  const candidates = [
    summary?.summary,
    summary?.title,
    summary?.trajectoryMetadata?.title,
    summary?.trajectoryMetadata?.firstUserPrompt
  ];
  for (const cand of candidates) {
    if (typeof cand === 'string' && cand.trim()) {
      return cand.trim();
    }
  }
  return `对话 ${String(cascadeId).slice(0, 8)}`;
}

/**
 * Aggregate per-project active/archived top-level conversation counts and recent archived items.
 */
export function collectProjectConversationStats(trajectorySummaries, { maxArchivedPreview = 8 } = {}) {
  const stats = new Map();
  const summaries = trajectorySummaries?.summaries;
  if (!summaries || typeof summaries !== 'object') return stats;
  const topLevelIndex = trajectorySummaries?.indexes?.topLevel;
  const hasTopLevelIndex = Boolean(topLevelIndex && typeof topLevelIndex === 'object');

  for (const [cascadeId, summary] of Object.entries(summaries)) {
    if (!summary || typeof summary !== 'object') continue;
    const meta = summary.trajectoryMetadata;
    const projectId = typeof meta?.projectId === 'string' ? meta.projectId : '';
    if (!projectId || projectId === 'outside-of-project') continue;

    if (hasTopLevelIndex) {
      if (!Object.prototype.hasOwnProperty.call(topLevelIndex, cascadeId)) continue;
    } else if (meta?.parentConversationId || meta?.isBattleModeFork) {
      continue;
    }

    let entry = stats.get(projectId);
    if (!entry) {
      entry = {
        activeCount: 0,
        archivedCount: 0,
        lastActivityMs: 0,
        archivedConversations: []
      };
      stats.set(projectId, entry);
    }

    const lastModifiedMs = Math.max(
      parseProtoTimestampMs(summary.lastModifiedTime),
      parseProtoTimestampMs(summary.lastUserInputTime),
      parseProtoTimestampMs(meta?.createdAt)
    );
    if (lastModifiedMs > entry.lastActivityMs) {
      entry.lastActivityMs = lastModifiedMs;
    }

    if (summary.annotations?.archived) {
      entry.archivedCount += 1;
      entry.archivedConversations.push({
        cascadeId,
        title: getConversationTitle(cascadeId, summary),
        lastModifiedMs
      });
    } else {
      entry.activeCount += 1;
    }
  }

  for (const entry of stats.values()) {
    if (entry.archivedConversations.length > 0) {
      entry.archivedConversations.sort((a, b) => b.lastModifiedMs - a.lastModifiedMs);
      if (maxArchivedPreview > 0 && entry.archivedConversations.length > maxArchivedPreview) {
        entry.archivedConversations.length = maxArchivedPreview;
      }
    }
  }

  return stats;
}

/**
 * Compute non-archived user workspaces that Antigravity's redesigned sidebar hid because they have 0 active conversations.
 */
export function computeHiddenEmptyWorkspaces({
  projects = null,
  sidebarProjects = [],
  projectListIds = null,
  deletingProjectIds = null,
  renderedProjectIds = null,
  pinnedProjectIds = [],
  groupBy = 'project',
  archivedOnly = false,
  inboxMode = false,
  projectsCollapsed = false,
  filterBy = [],
  folderSortBy = 'last_user_prompt',
  projectsOrder = [],
  statsByProject = new Map()
} = {}) {
  if (archivedOnly) return { visible: false, items: [], reason: 'archived-only' };
  if (inboxMode) return { visible: false, items: [], reason: 'inbox-mode' };
  if (projectsCollapsed) return { visible: false, items: [], reason: 'projects-collapsed' };
  if (groupBy && groupBy !== 'project' && groupBy !== 'repo') {
    return { visible: false, items: [], reason: `group-by:${groupBy}` };
  }

  const sidebarById = new Map();
  if (Array.isArray(sidebarProjects)) {
    for (const sp of sidebarProjects) {
      if (sp?.id && !sidebarById.has(sp.id)) {
        sidebarById.set(sp.id, sp);
      }
    }
  }

  const pinnedSet = new Set(Array.isArray(pinnedProjectIds) ? pinnedProjectIds : []);
  const renderedSet = renderedProjectIds instanceof Set
    ? renderedProjectIds
    : Array.isArray(renderedProjectIds)
      ? new Set(renderedProjectIds)
      : null;
  const validProjectIdSet = Array.isArray(projectListIds) ? new Set(projectListIds) : null;
  const deletingSet = deletingProjectIds instanceof Set
    ? deletingProjectIds
    : Array.isArray(deletingProjectIds)
      ? new Set(deletingProjectIds)
      : null;

  const envFilters = Array.isArray(filterBy)
    ? filterBy.filter(f => typeof f === 'string' && f.startsWith('env:'))
    : [];

  const candidates = [];
  const seenIds = new Set();

  if (Array.isArray(projects)) {
    for (const item of projects) {
      if (item?.isPlaceholder) continue;
      const p = item?.project;
      if (!p || typeof p.id !== 'string' || !p.id) continue;
      if (p.id === 'outside-of-project' || p.archived || p.deleted || p.sidecar || p.coordinator) continue;
      if (validProjectIdSet && !validProjectIdSet.has(p.id)) continue;
      if (deletingSet?.has(p.id)) continue;
      if (seenIds.has(p.id)) continue;
      seenIds.add(p.id);
      const sp = sidebarById.get(p.id);
      const isCloud = p.backendType === 2;
      if (envFilters.length > 0) {
        const envKey = isCloud ? 'env:cloud' : 'env:local';
        if (!envFilters.includes(envKey)) continue;
      }
      candidates.push({
        id: p.id,
        name: (typeof p.name === 'string' && p.name.trim()) ? p.name.trim() : (sp?.name || p.id),
        isCloud,
        folderUri: Array.isArray(sp?.folderUris) && sp.folderUris[0] ? sp.folderUris[0] : ''
      });
    }
  } else if (Array.isArray(sidebarProjects)) {
    for (const sp of sidebarProjects) {
      if (!sp || typeof sp.id !== 'string' || !sp.id) continue;
      if (sp.id === 'outside-of-project' || seenIds.has(sp.id)) continue;
      if (validProjectIdSet && !validProjectIdSet.has(sp.id)) continue;
      if (deletingSet?.has(sp.id)) continue;
      seenIds.add(sp.id);
      if (envFilters.length > 0 && !envFilters.includes('env:local')) continue;
      candidates.push({
        id: sp.id,
        name: (typeof sp.name === 'string' && sp.name.trim()) ? sp.name.trim() : sp.id,
        isCloud: false,
        folderUri: Array.isArray(sp.folderUris) && sp.folderUris[0] ? sp.folderUris[0] : ''
      });
    }
  }

  const hiddenItems = [];
  for (const cand of candidates) {
    if (pinnedSet.has(cand.id)) continue;
    const stats = statsByProject instanceof Map ? statsByProject.get(cand.id) : null;
    if (renderedSet) {
      if (renderedSet.has(cand.id)) continue;
    } else if ((stats?.activeCount || 0) > 0) {
      continue;
    }
    hiddenItems.push({
      id: cand.id,
      name: cand.name,
      isCloud: cand.isCloud,
      folderUri: cand.folderUri,
      activeCount: stats?.activeCount || 0,
      archivedCount: stats?.archivedCount || 0,
      lastActivityMs: stats?.lastActivityMs || 0,
      archivedConversations: Array.isArray(stats?.archivedConversations) ? stats.archivedConversations : []
    });
  }

  const orderIndex = new Map();
  if (folderSortBy === 'custom' && Array.isArray(projectsOrder)) {
    projectsOrder.forEach((id, idx) => {
      if (typeof id === 'string' && !orderIndex.has(id)) {
        orderIndex.set(id, idx);
      }
    });
  }

  hiddenItems.sort((a, b) => {
    if (orderIndex.size > 0) {
      const ia = orderIndex.has(a.id) ? orderIndex.get(a.id) : Number.POSITIVE_INFINITY;
      const ib = orderIndex.has(b.id) ? orderIndex.get(b.id) : Number.POSITIVE_INFINITY;
      if (ia !== ib) return ia - ib;
    }
    if (b.lastActivityMs !== a.lastActivityMs) {
      return b.lastActivityMs - a.lastActivityMs;
    }
    return a.name.localeCompare(b.name);
  });

  return { visible: true, items: hiddenItems, reason: '' };
}

function getFiberFromElement(el) {
  if (!el || typeof el !== 'object') return null;
  const key = Object.keys(el).find(k => k.startsWith('__reactFiber$'));
  return key ? el[key] : null;
}

function inspectSidebarRuntime(listEl) {
  const fiber = getFiberFromElement(listEl);
  let cur = fiber;
  let listItems = null;
  let core = null;
  let store = null;
  let router = null;

  for (let i = 0; i < 400 && cur; i += 1, cur = cur.return) {
    if (listItems && core && store && router) break;
    const props = cur.memoizedProps;
    if (props && typeof props === 'object') {
      if (!listItems && Array.isArray(props.items) && typeof props.onToggleCollapseSection === 'function') {
        listItems = props.items;
      }
      const val = props.value;
      if (val && typeof val === 'object') {
        if (!core && val.core && (val.core.projectManagementService || val.core.storageService)) {
          core = val.core;
        }
        if (!store && val.store && typeof val.store.getState === 'function') {
          store = val.store;
        }
        if (!router && typeof val.navigate === 'function') {
          router = val;
        }
      }
      if (!router && props.router && typeof props.router.navigate === 'function') {
        router = props.router;
      }
    }

    if (!router) {
      let dep = cur.dependencies?.firstContext;
      for (let j = 0; j < 20 && dep; j += 1, dep = dep.next) {
        const mv = dep.memoizedValue;
        if (mv && typeof mv === 'object' && typeof mv.navigate === 'function') {
          router = mv;
          break;
        }
      }
    }
  }

  let renderedProjectIds = null;
  let hasStandaloneSection = false;
  let hasPluginsSection = false;
  let hasInboxSection = false;
  let projectsCollapsed = false;

  if (Array.isArray(listItems)) {
    renderedProjectIds = new Set();
    for (const item of listItems) {
      if (!item || typeof item !== 'object') continue;
      if (item.type === 'header' && typeof item.id === 'string') {
        renderedProjectIds.add(item.id.replace(/^header-/, ''));
      } else if (item.type === 'section-header') {
        if (item.id === 'section-standalone' || item.sectionId === 'standalone') {
          hasStandaloneSection = true;
        }
        if (
          item.id === 'section-plugins' ||
          item.sectionId === 'plugins' ||
          item.id === 'section-sidecars' ||
          item.sectionId === 'sidecars'
        ) {
          hasPluginsSection = true;
        }
        if (item.id === 'section-inbox-main' || item.id === 'inbox-main') {
          hasInboxSection = true;
        }
        if (item.id === 'main-section-header' || item.sectionId === 'main-section-header') {
          projectsCollapsed = Boolean(item.isCollapsed);
        }
      }
    }
  }

  return {
    core,
    store,
    router,
    renderedProjectIds,
    hasStandaloneSection,
    hasPluginsSection,
    hasInboxSection,
    projectsCollapsed
  };
}

function createEmptyWorkspacesSvg(doc, viewBox, width, height, paths, extraClass = '') {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('xmlns', SVG_NS);
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('fill', 'currentColor');
  svg.setAttribute('aria-hidden', 'true');
  if (extraClass) svg.setAttribute('class', extraClass);
  for (const d of paths) {
    const path = doc.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  }
  return svg;
}

const FOLDER_PATH = 'M170-180q-29.15,0-49.58-20.42T100-250V-707.69q0-29.15 21.58-50.73T172.31-780H362q14.46,0 27.81,5.62T413-758.92L471.92-700H826.54q12.77,0 21.38,8.62T856.54-670t-8.62,21.38T826.54-640H447.38l-80-80H172.31q-5.39,0-8.85,3.46T160-707.69V-240q0-5.39 2.12-4.04t5.58,3.27l77.85-259.92q7.23-23.31 26.62-37.46t43.08-14.15H829.69q36.77,0 58.35,29.23t11.35,63.77L830.46-229.69q-6.85,22.54-25.65,36.11T763.08-180H170Zm60.54-60h531q4.23,0 7.5-2.31t4.42-6.54l68.15-227.69q1.92-6.15-1.92-10.96t-10-4.81H315.23q-4.23,0-7.5,2.31t-4.42,6.54L230.54-240Z';
const FOLDER_CLOSED_PATH = 'M172.31-180q-29.15,0-50.73-21.58T100-252.31V-707.69q0-29.15 21.58-50.73T172.31-780H362q14.46,0 27.81,5.62T413-758.92L471.92-700H787.69q29.15,0 50.73,21.58T860-627.69v375.38q0,29.15-21.58,50.73T787.69-180H172.31Zm0-60H787.69q5.39,0 8.85-3.46t3.46-8.85V-627.69q0-5.39-3.46-8.85t-8.85-3.46H447.38l-80-80H172.31q-5.39,0-8.85,3.46t-3.46,8.85v455.38q0,5.39 3.46,8.85t8.85,3.46Z';
const CLOUD_PATH = 'M250-160q-66.15,0-113.08-46.92T90-320q0-59.62 39.23-104.04T228.46-477q19.85-62.62 72.81-101.31T420-617q81.15,0 137.54,53.85T618-430q59,4.23 98.5,46.15T756-285q0,52.31-36.35,88.65T631-160H250Zm0-60h381q26.92,0 45.96-19.04T696-285q0-26.92-19.04-45.96T631-350h-53v-50q0-66.15-45.58-111.58T420-557q-58.08,0-101.73,37.88T262.38-420H250q-41.54,0-70.77,29.23T150-320q0,41.54 29.23,70.77T250-220Z';
const PLUS_PATH = 'M450-450H250q-12.75,0-21.37-8.63T220-480.01t8.62-21.37T250-510H450V-710q0-12.75 8.63-21.37T480.01-740t21.37,8.62T510-710v200H710q12.75,0 21.37,8.63T740-479.99t-8.62,21.37T710-450H510v200q0,12.75-8.63,21.37T479.99-220t-21.37-8.62T450-250V-450Z';
const KEBAB_PATH = 'M480-189.23q-24.75,0-42.37-17.62T420-249.23t17.62-42.37T480-309.23t42.37,17.62T540-249.23t-17.62,42.37T480-189.23ZM480-420q-24.75,0-42.37-17.62T420-480t17.62-42.37T480-540t42.37,17.62T540-480t-17.62,42.37T480-420Zm0-230.77q-24.75,0-42.37-17.62T420-710.77t17.62-42.37T480-770.77t42.37,17.62T540-710.77t-17.62,42.37T480-650.77Z';
const CHEVRON_DOWN_PATH = 'M466.54-375.23q-6.23-2.31-11.85-7.92L274.92-562.92q-8.31-8.31-8.5-20.88t8.5-21.27T296-613.77t21.08,8.69L480-442.15L642.92-605.08q8.31-8.31 20.88-8.5t21.27,8.5T693.77-584t-8.69,21.08L505.31-383.15q-5.62,5.62-11.85,7.92T480-372.92t-13.46-2.31Z';
const PIN_PATH = 'M640-780v272l68.77,68.77q4.23,4.23 6.23,9.31t2,10.92v32.31q0,12.75-8.63,21.37T686.99-356.69H510v243.85L480-82.85l-30-29.99V-356.69H273.01q-12.76,0-21.38-8.63T243-386.69v-32.31q0-5.84 2-10.92t6.23-9.31L320-508v-272h-40q-12.75,0-21.37-8.63T250-810.01t8.62-21.37T280-840h400q12.75,0 21.37,8.63T710-809.99t-8.62,21.37T680-780h-40ZM334.46-416.69h291.08L580-462.15V-780H380v317.85l-45.54,45.46Z';
const COPY_PATH = 'M360-240q-29.15,0-49.58-20.42T290-310v-480q0-29.15 20.42-49.58T360-860h360q29.15,0 49.58,20.42T790-790v480q0,29.15-20.42,49.58T720-240H360Zm0-60h360v-480H360v480ZM200-80q-29.15,0-49.58-20.42T130-150v-540q0-12.75 8.63-21.37T160.01-720t21.37,8.62T190-690v540h420q12.75,0 21.37,8.63T640-109.99t-8.62,21.37T610-80H200Z';
const DELETE_PATH = 'M292.31-140q-29.92,0-51.12-21.19T220-212.31V-720h-40q-12.75,0-21.37-8.63T150-750.01t8.62-21.37T180-780h160v-30q0-12.75 8.63-21.37T370.01-840h220q12.75,0 21.37,8.63T620-809.99V-780h160q12.75,0 21.37,8.63T810-749.99t-8.62,21.37T780-720h-40v507.69q0,29.92-21.19,51.12T667.69-140H292.31ZM680-720H280v507.69q0,5.39 3.46,8.85t8.85,3.46h375.38q5.39,0 8.85-3.46t3.46-8.85V-720ZM376.17-280q12.75,0 21.37-8.62T406.15-310v-300q0-12.75-8.63-21.37T376.14-640t-21.37,8.62T346.15-610v300q0,12.75 8.63,21.37T376.17-280Zm207.69,0q12.75,0 21.37-8.62T613.85-310v-300q0-12.75-8.63-21.37T583.83-640t-21.37,8.62T553.85-610v300q0,12.75 8.63,21.37T583.86-280Z';
const TERMINAL_PATH = 'M160-160q-33,0-56.5-23.5T80-240v-480q0-33 23.5-56.5T160-800h640q33,0 56.5,23.5T880-720v480q0,33-23.5,56.5T800-160H160Zm0-80h640v-400H160v400Zm140-60 120-120-120-120-42.46,42.46L335.08-420 257.54-342.46 300-300Zm180,0h200v-60H480v60Z';

/**
 * Compute viewport-aware coordinates for a portaled workspace action menu.
 */
export function computeMenuPosition(
  anchorRect,
  menuSize,
  viewport,
  { offset = 4, margin = 8 } = {}
) {
  const rect = anchorRect && typeof anchorRect === 'object'
    ? anchorRect
    : { left: 160, right: 184, top: 96, bottom: 120 };
  const vw = Number(viewport?.width) > 0 ? Number(viewport.width) : 1280;
  const vh = Number(viewport?.height) > 0 ? Number(viewport.height) : 800;
  const menuW = Number(menuSize?.width) > 0 ? Number(menuSize.width) : 168;
  const menuH = Number(menuSize?.height) > 0 ? Number(menuSize.height) : 152;

  const aLeft = Number.isFinite(Number(rect.left)) ? Number(rect.left) : 160;
  const aRight = Number.isFinite(Number(rect.right)) ? Number(rect.right) : aLeft + 24;
  const aTop = Number.isFinite(Number(rect.top)) ? Number(rect.top) : 96;
  const aBottom = Number.isFinite(Number(rect.bottom)) ? Number(rect.bottom) : aTop + 24;

  let left = aLeft;
  if (left + menuW > vw - margin) {
    left = aRight - menuW;
  }
  const maxLeft = Math.max(margin, vw - menuW - margin);
  left = Math.max(margin, Math.min(maxLeft, left));

  let top = aBottom + offset;
  if (top + menuH > vh - margin && aTop - menuH - offset >= margin) {
    top = aTop - menuH - offset;
  }
  const maxTop = Math.max(margin, vh - menuH - margin);
  top = Math.max(margin, Math.min(maxTop, top));

  return {
    left: Math.round(left),
    top: Math.round(top)
  };
}

/**
 * Create the native sidebar patch that keeps empty (all-archived) workspaces visible in Antigravity.
 */
export function createKeepEmptyWorkspaces(doc = globalThis.document, {
  enabled = () => true,
  signal = null,
  onOpenTerminal = null,
  terminalEnabled = () => true,
  hasProjectTerminals = () => false,
  onRendered = null
} = {}) {
  const win = doc?.defaultView || globalThis.window || null;
  let disposed = false;
  let styleEl = null;
  let rootEl = null;
  let menuEl = null;
  let dialogEl = null;
  let observer = null;
  let syncRaf = null;
  let pollTimer = null;
  let lastRenderSig = '';
  let lastRuntime = null;
  let sectionCollapsed = false;
  const expandedIds = new Set();
  const manuallyCollapsedIds = new Set();
  const deletingIds = new Set();
  let openMenuId = '';
  let menuAnchorRect = null;

  const unsubscribes = new Set();
  const subscribedTargets = new WeakSet();

  const state = {
    mode: 'idle',
    count: 0
  };

  const ensureStyle = () => {
    if (styleEl && styleEl.isConnected) return;
    const existing = doc?.querySelector?.(`style[${EMPTY_WORKSPACES_STYLE_ATTR}="true"]`);
    if (existing) {
      styleEl = existing;
      return;
    }
    const target = doc?.head || doc?.documentElement;
    if (!target || typeof doc?.createElement !== 'function') return;
    const style = doc.createElement('style');
    style.setAttribute(EMPTY_WORKSPACES_STYLE_ATTR, 'true');
    style.textContent = `
      [${ROOT_ATTR}="true"] {
        display: flex;
        flex-direction: column;
        padding-top: 0;
        padding-bottom: 6px;
      }
      [${ROOT_ATTR}="true"] .agy-ew-section-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        min-height: 24px;
        padding: 4px 4px 4px 8px;
        margin-top: 8px;
        user-select: none;
      }
      [${ROOT_ATTR}="true"] .agy-ew-section-btn {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        border: none;
        border-radius: 4px;
        background: transparent;
        padding: 0;
        color: var(--foreground, inherit);
        font-family: inherit;
        font-size: 12px;
        font-weight: 450;
        line-height: 16px;
        letter-spacing: -0.18px;
        cursor: pointer;
        text-align: left;
      }
      [${ROOT_ATTR}="true"] .agy-ew-section-btn:hover {
        opacity: 0.78;
      }
      [${ROOT_ATTR}="true"] .agy-ew-section-chevron {
        transition: transform 0.15s ease, opacity 0.15s ease;
        opacity: 0.7;
      }
      [${ROOT_ATTR}="true"] .agy-ew-section-btn[aria-expanded="false"] .agy-ew-section-chevron {
        transform: rotate(-90deg);
      }
      [${ROOT_ATTR}="true"] .agy-ew-item {
        padding-top: 4px;
        padding-bottom: 1px;
      }
      [${ROOT_ATTR}="true"] .agy-ew-header {
        position: relative;
        width: 100%;
      }
      [${ROOT_ATTR}="true"] .agy-ew-row-btn {
        display: flex;
        align-items: center;
        justify-content: space-between;
        width: 100%;
        border: none;
        outline: none;
        background: transparent;
        color: var(--muted-foreground, #8e8e93);
        padding: 6px 8px;
        border-radius: 7px;
        cursor: pointer;
        text-align: left;
        font: inherit;
        font-size: 14px;
        line-height: 20px;
        user-select: none;
        transition: background-color 0.12s ease, color 0.12s ease;
      }
      [${ROOT_ATTR}="true"] .agy-ew-header:hover .agy-ew-row-btn,
      [${ROOT_ATTR}="true"] .agy-ew-header:focus-within .agy-ew-row-btn,
      [${ROOT_ATTR}="true"] .agy-ew-header[data-menu-open="true"] .agy-ew-row-btn {
        background: var(--sidebar-muted, rgba(127, 127, 127, 0.12));
        color: var(--secondary-foreground, var(--foreground, inherit));
        padding-right: 60px;
      }
      [${ROOT_ATTR}="true"] .agy-ew-header[data-has-term-btn="true"]:hover .agy-ew-row-btn,
      [${ROOT_ATTR}="true"] .agy-ew-header[data-has-term-btn="true"]:focus-within .agy-ew-row-btn,
      [${ROOT_ATTR}="true"] .agy-ew-header[data-has-term-btn="true"][data-menu-open="true"] .agy-ew-row-btn {
        padding-right: 84px;
      }
      [${ROOT_ATTR}="true"] .agy-ew-row-main {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
        flex: 1 1 auto;
      }
      [${ROOT_ATTR}="true"] .agy-ew-icon {
        width: 16px;
        height: 16px;
        flex: 0 0 auto;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }
      [${ROOT_ATTR}="true"] .agy-ew-label {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      [${ROOT_ATTR}="true"] .agy-ew-actions {
        position: absolute;
        right: 4px;
        top: 0;
        height: 100%;
        display: flex;
        align-items: center;
        gap: 4px;
        opacity: 0;
        pointer-events: none;
        transition: opacity 0.12s ease;
      }
      [${ROOT_ATTR}="true"] .agy-ew-header:hover .agy-ew-actions,
      [${ROOT_ATTR}="true"] .agy-ew-header:focus-within .agy-ew-actions,
      [${ROOT_ATTR}="true"] .agy-ew-header[data-menu-open="true"] .agy-ew-actions {
        opacity: 1;
        pointer-events: auto;
      }
      [${ROOT_ATTR}="true"] .agy-ew-action-btn {
        width: 24px;
        height: 24px;
        border: none;
        border-radius: 9999px;
        background: transparent;
        color: var(--muted-foreground, #8e8e93);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        padding: 0;
        transition: background-color 120ms ease, color 120ms ease;
      }
      [${ROOT_ATTR}="true"] .agy-ew-action-btn:hover,
      [${ROOT_ATTR}="true"] .agy-ew-action-btn:focus-visible {
        background: var(--sidebar-secondary, rgba(127, 127, 127, 0.18));
        color: var(--foreground, inherit);
        outline: none;
      }
      [${ROOT_ATTR}="true"] .agy-ew-drawer {
        padding: 4px 4px 4px 20px;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      [${ROOT_ATTR}="true"] .agy-ew-empty-note {
        font-size: 12px;
        line-height: 18px;
        color: var(--muted-foreground, #8e8e93);
        opacity: 0.8;
        padding: 4px 8px;
      }
      [${MENU_ATTR}="true"] {
        position: fixed;
        z-index: 6000;
      }
      [${DIALOG_ATTR}="true"] {
        position: fixed;
        inset: 0;
        z-index: 10000;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 16px;
        background: rgba(0, 0, 0, 0.45);
      }
      [${DIALOG_ATTR}="true"] .agy-ew-dialog-card {
        width: 100%;
        max-width: 400px;
        padding: 18px 20px;
      }
      [${DIALOG_ATTR}="true"] .agy-ew-dialog-title {
        margin: 0 0 8px 0;
        font-size: 15px;
        font-weight: 600;
        line-height: 22px;
      }
      [${DIALOG_ATTR}="true"] .agy-ew-dialog-desc {
        margin: 0 0 16px 0;
        font-size: 13px;
        line-height: 20px;
        color: var(--muted-foreground, #a1a1aa);
        word-break: break-word;
      }
      [${DIALOG_ATTR}="true"] .agy-ew-dialog-actions {
        display: flex;
        justify-content: flex-end;
        gap: 8px;
      }
      [${DIALOG_ATTR}="true"] .agy-ew-dialog-btn {
        border: 1px solid var(--border, rgba(127, 127, 127, 0.25));
        border-radius: 7px;
        padding: 6px 14px;
        font: inherit;
        font-size: 13px;
        font-weight: 500;
        cursor: pointer;
        background: var(--secondary, rgba(127, 127, 127, 0.14));
        color: var(--foreground, inherit);
      }
      [${DIALOG_ATTR}="true"] .agy-ew-dialog-btn:hover {
        opacity: 0.9;
      }
      [${DIALOG_ATTR}="true"] .agy-ew-dialog-btn-danger {
        border-color: #dc2626;
        background: #ef4444;
        color: #ffffff;
      }
    `;
    target.appendChild(style);
    styleEl = style;
  };

  const removeStyle = () => {
    if (styleEl) {
      try { styleEl.remove(); } catch {}
      styleEl = null;
    }
    const leftovers = doc?.querySelectorAll?.(`style[${EMPTY_WORKSPACES_STYLE_ATTR}="true"]`);
    if (leftovers) {
      for (const el of leftovers) {
        try { el.remove(); } catch {}
      }
    }
  };

  const closeMenu = () => {
    openMenuId = '';
    menuAnchorRect = null;
    if (menuEl) {
      try { menuEl.remove(); } catch {}
      menuEl = null;
    }
    const leftovers = doc?.querySelectorAll?.(`[${MENU_ATTR}="true"]`);
    if (leftovers) {
      for (const el of leftovers) {
        try { el.remove(); } catch {}
      }
    }
  };

  const closeDialog = () => {
    if (dialogEl) {
      try { dialogEl.remove(); } catch {}
      dialogEl = null;
    }
    const leftovers = doc?.querySelectorAll?.(`[${DIALOG_ATTR}="true"]`);
    if (leftovers) {
      for (const el of leftovers) {
        try { el.remove(); } catch {}
      }
    }
  };

  const clearInjectedDom = () => {
    closeMenu();
    closeDialog();
    if (rootEl) {
      try { rootEl.remove(); } catch {}
      rootEl = null;
    }
    const leftovers = doc?.querySelectorAll?.(`[${ROOT_ATTR}="true"]`);
    if (leftovers) {
      for (const el of leftovers) {
        try { el.remove(); } catch {}
      }
    }
    removeStyle();
    lastRenderSig = '';
    state.mode = 'idle';
    state.count = 0;
  };

  const clearSubscriptions = () => {
    for (const unsub of unsubscribes) {
      try { unsub(); } catch {}
    }
    unsubscribes.clear();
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

  const attachSubscriptions = runtime => {
    if (!runtime) return;
    const addUnsub = fn => {
      if (typeof fn === 'function') unsubscribes.add(fn);
    };
    const psp = runtime.core?.projectManagementService?.projectsStateProvider;
    if (psp && typeof psp.onDidChange === 'function' && !subscribedTargets.has(psp)) {
      subscribedTargets.add(psp);
      addUnsub(psp.onDidChange(() => scheduleSync()));
    }
    const plsp = runtime.core?.projectManagementService?.projectListStateProvider;
    if (plsp && typeof plsp.onDidChange === 'function' && !subscribedTargets.has(plsp)) {
      subscribedTargets.add(plsp);
      addUnsub(plsp.onDidChange(() => scheduleSync()));
    }
    const ss = runtime.core?.storageService;
    if (ss && typeof ss.onDidChange === 'function' && !subscribedTargets.has(ss)) {
      subscribedTargets.add(ss);
      addUnsub(ss.onDidChange(() => scheduleSync()));
    }
    const st = runtime.store;
    if (st && typeof st.subscribe === 'function' && !subscribedTargets.has(st)) {
      subscribedTargets.add(st);
      addUnsub(st.subscribe(() => scheduleSync()));
    }
  };

  const navigateNewConversation = (runtime, projectId) => {
    if (!projectId) return;
    try {
      runtime?.core?.storageService?.store?.('new-convo-last-selected-project', projectId);
    } catch {}
    try {
      if (typeof runtime?.router?.navigate === 'function') {
        runtime.router.navigate({ to: '/', search: { project: projectId } });
        return;
      }
    } catch {}
    try {
      win?.location?.assign?.(`/?project=${encodeURIComponent(projectId)}`);
    } catch {}
  };

  const pinWorkspace = (runtime, projectId) => {
    const ss = runtime?.core?.storageService;
    if (!ss || typeof ss.store !== 'function' || !projectId) return;
    const current = parseJsonArray(ss.get?.('pinnedProjectIds'));
    if (!current.includes(projectId)) {
      ss.store('pinnedProjectIds', JSON.stringify([...current, projectId]));
    }
  };

  const copyWorkspaceName = name => {
    if (!name) return;
    try {
      win?.navigator?.clipboard?.writeText?.(name);
    } catch {}
  };

  const confirmDeleteWorkspace = (item, runtime) => {
    const deleteProject = runtime?.core?.projectManagementService?.deleteProject;
    if (typeof deleteProject !== 'function' || !item?.id || !doc?.body || typeof doc.createElement !== 'function') {
      return;
    }
    closeDialog();

    const overlay = doc.createElement('div');
    overlay.setAttribute(DIALOG_ATTR, 'true');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', `删除工作区 ${item.name}`);

    const card = doc.createElement('div');
    card.className = 'agy-ew-dialog-card agy-overlay surface-glass bg-card text-foreground rounded-xl border border-border shadow-lg';

    const title = doc.createElement('h3');
    title.className = 'agy-ew-dialog-title';
    title.textContent = '删除工作区';

    const desc = doc.createElement('p');
    desc.className = 'agy-ew-dialog-desc';
    desc.textContent = `确定要删除工作区「${item.name}」吗？此操作会调用 Antigravity 官方 Delete Project，删除后将不再显示。`;

    const actions = doc.createElement('div');
    actions.className = 'agy-ew-dialog-actions';

    const cancelBtn = doc.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'agy-ew-dialog-btn';
    cancelBtn.setAttribute('data-testid', 'agy-ew-delete-cancel');
    cancelBtn.textContent = '取消';
    cancelBtn.addEventListener('click', ev => {
      ev.stopPropagation();
      closeDialog();
    });

    const confirmBtn = doc.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = 'agy-ew-dialog-btn agy-ew-dialog-btn-danger';
    confirmBtn.setAttribute('data-testid', 'agy-ew-delete-confirm');
    confirmBtn.textContent = '确认删除';
    confirmBtn.addEventListener('click', ev => {
      ev.stopPropagation();
      closeDialog();
      deletingIds.add(item.id);
      expandedIds.delete(item.id);
      sync();
      Promise.resolve()
        .then(() => deleteProject(item.id))
        .then(() => {
          if (!disposed) sync();
        })
        .catch(err => {
          deletingIds.delete(item.id);
          console.error('[agy-kit] deleteProject failed:', err);
          if (!disposed) sync();
        });
    });

    actions.appendChild(cancelBtn);
    actions.appendChild(confirmBtn);
    card.appendChild(title);
    card.appendChild(desc);
    card.appendChild(actions);
    overlay.appendChild(card);

    overlay.addEventListener('click', ev => {
      if (ev?.target === overlay) closeDialog();
    });

    doc.body.appendChild(overlay);
    dialogEl = overlay;
  };

  const renderMenu = (item, runtime) => {
    const savedAnchorRect = menuAnchorRect;
    let liveRect = null;
    try {
      const triggerBtn = rootEl
        ?.querySelector?.(`[${ROW_ATTR}="${item?.id}"]`)
        ?.querySelector?.('[data-testid="agy-ew-kebab-btn"]');
      const candidate = triggerBtn?.getBoundingClientRect?.();
      if (candidate && (candidate.width > 0 || candidate.height > 0)) {
        liveRect = candidate;
      }
    } catch {}

    closeMenu();
    if (!item || !doc?.body || typeof doc.createElement !== 'function') return;

    const anchorRect = liveRect || savedAnchorRect || { left: 160, bottom: 120, right: 184, top: 96 };
    openMenuId = item.id;
    menuAnchorRect = anchorRect;

    const menu = doc.createElement('div');
    menu.setAttribute(MENU_ATTR, 'true');
    menu.setAttribute('id', `agy-ew-menu-${item.id}`);
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', `${item.name} 选项`);
    menu.className = 'agy-overlay surface-glass bg-card text-foreground rounded-[10px] border border-border shadow-md outline-none no-focus-ring min-w-[160px] w-48 p-1 gap-px flex flex-col';

    const addMenuItem = (label, testId, iconPath, onClick, { danger = false } = {}) => {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = [
        'agy-overlay-item group w-full pr-2 pl-1.5 py-1 gap-1.5 text-left text-compact cursor-pointer outline-none no-focus-ring transition-colors select-none flex items-center rounded-md border-0 bg-transparent',
        danger
          ? 'text-destructive hover:bg-secondary hover:text-destructive focus:bg-secondary focus:text-destructive'
          : 'text-secondary-foreground hover:bg-secondary hover:text-foreground focus:bg-secondary focus:text-foreground'
      ].join(' ');
      btn.setAttribute('role', 'menuitem');
      btn.setAttribute('data-testid', testId);

      const iconHolder = doc.createElement('span');
      iconHolder.setAttribute('data-icon', '');
      iconHolder.className = 'flex shrink-0 items-center justify-center';
      iconHolder.appendChild(
        createEmptyWorkspacesSvg(
          doc,
          '0 -960 960 960',
          16,
          16,
          [iconPath],
          danger ? 'shrink-0 text-destructive' : 'shrink-0 text-secondary-foreground'
        )
      );

      const labelSpan = doc.createElement('span');
      labelSpan.className = 'truncate';
      labelSpan.textContent = label;

      btn.appendChild(iconHolder);
      btn.appendChild(labelSpan);
      btn.addEventListener('click', ev => {
        ev.stopPropagation();
        closeMenu();
        onClick();
        sync();
      });
      menu.appendChild(btn);
    };

    addMenuItem('置顶工作区', 'agy-ew-menu-pin', PIN_PATH, () => {
      pinWorkspace(runtime, item.id);
    });
    addMenuItem('复制工作区名称', 'agy-ew-menu-copy', COPY_PATH, () => {
      copyWorkspaceName(item.name);
    });
    if (typeof runtime?.core?.projectManagementService?.deleteProject === 'function') {
      const sep = doc.createElement('div');
      sep.className = 'h-px bg-border my-1 -mx-1';
      sep.setAttribute('role', 'separator');
      menu.appendChild(sep);
      addMenuItem('删除工作区', 'agy-ew-menu-delete', DELETE_PATH, () => {
        confirmDeleteWorkspace(item, runtime);
      }, { danger: true });
    }

    doc.body.appendChild(menu);
    menuEl = menu;

    const measured = menu.getBoundingClientRect?.();
    const pos = computeMenuPosition(
      anchorRect,
      {
        width: measured?.width > 0 ? measured.width : 192,
        height: measured?.height > 0 ? measured.height : 116
      },
      {
        width: win?.innerWidth || 1280,
        height: win?.innerHeight || 800
      }
    );
    menu.style.left = `${pos.left}px`;
    menu.style.top = `${pos.top}px`;
  };

  const renderWorkspaces = (listEl, result, hasStandaloneSection, runtime) => {
    const items = result.items || [];
    if (!result.visible || items.length === 0) {
      clearInjectedDom();
      return;
    }

    ensureStyle();

    if (openMenuId && !items.some(it => it.id === openMenuId)) {
      closeMenu();
    }

    let showTerminalBtn = false;
    if (typeof onOpenTerminal === 'function') {
      try {
        showTerminalBtn = Boolean(terminalEnabled());
      } catch {
        showTerminalBtn = false;
      }
    }

    const itemTermMap = new Map();
    for (const it of items) {
      let hasTerms = false;
      try {
        hasTerms = Boolean(hasProjectTerminals(it.id));
      } catch {
        hasTerms = false;
      }
      if (!hasTerms) manuallyCollapsedIds.delete(it.id);
      itemTermMap.set(it.id, hasTerms);
    }

    const sig = JSON.stringify({
      hasStandaloneSection,
      sectionCollapsed,
      openMenuId,
      showTerminalBtn,
      expanded: [...expandedIds].sort(),
      manuallyCollapsed: [...manuallyCollapsedIds].sort(),
      items: items.map(it => [
        it.id,
        it.name,
        it.isCloud ? 1 : 0,
        itemTermMap.get(it.id) ? 1 : 0
      ])
    });

    if (rootEl && rootEl.isConnected && sig === lastRenderSig) {
      state.mode = 'active';
      state.count = items.length;
      return;
    }
    lastRenderSig = sig;

    if (!rootEl || !rootEl.isConnected) {
      const existing = doc.querySelector?.(`[${ROOT_ATTR}="true"]`);
      rootEl = existing || doc.createElement('div');
      rootEl.setAttribute(ROOT_ATTR, 'true');
      rootEl.setAttribute('data-testid', 'agy-empty-workspaces');
    }
    rootEl.textContent = '';

    if (hasStandaloneSection) {
      const secHeader = doc.createElement('div');
      secHeader.className = 'agy-ew-section-header';
      const secBtn = doc.createElement('button');
      secBtn.type = 'button';
      secBtn.className = 'agy-ew-section-btn';
      secBtn.setAttribute('aria-expanded', sectionCollapsed ? 'false' : 'true');
      secBtn.setAttribute('data-testid', 'agy-ew-section-toggle');
      const secLabel = doc.createElement('span');
      secLabel.textContent = `空工作区 (${items.length})`;
      secBtn.appendChild(secLabel);
      secBtn.appendChild(createEmptyWorkspacesSvg(doc, '0 -960 960 960', 12, 12, [CHEVRON_DOWN_PATH], 'agy-ew-section-chevron'));
      secBtn.addEventListener('click', () => {
        sectionCollapsed = !sectionCollapsed;
        sync();
      });
      secHeader.appendChild(secBtn);
      rootEl.appendChild(secHeader);
    }

    if (!hasStandaloneSection || !sectionCollapsed) {
      for (const item of items) {
        const hasTerms = Boolean(itemTermMap.get(item.id));
        const isExpanded = expandedIds.has(item.id) || (hasTerms && !manuallyCollapsedIds.has(item.id));
        const isMenuOpen = openMenuId === item.id;

        const wrap = doc.createElement('div');
        wrap.className = 'agy-ew-item';
        wrap.setAttribute(ROW_ATTR, item.id);
        wrap.setAttribute('data-sidebar-section-drop-id', item.id);

        const header = doc.createElement('div');
        header.className = 'agy-ew-header';
        header.setAttribute('data-testid', 'agy-empty-workspace-header');
        if (isMenuOpen) header.setAttribute('data-menu-open', 'true');
        if (showTerminalBtn) header.setAttribute('data-has-term-btn', 'true');

        const rowBtn = doc.createElement('button');
        rowBtn.type = 'button';
        rowBtn.className = 'agy-ew-row-btn';
        rowBtn.setAttribute('data-project-card', 'true');
        rowBtn.setAttribute('data-project-label', item.name);
        rowBtn.setAttribute('aria-expanded', isExpanded ? 'true' : 'false');
        rowBtn.setAttribute('title', item.name);
        rowBtn.addEventListener('click', () => {
          if (isExpanded) {
            expandedIds.delete(item.id);
            if (hasTerms) manuallyCollapsedIds.add(item.id);
          } else {
            expandedIds.add(item.id);
            manuallyCollapsedIds.delete(item.id);
          }
          sync();
        });

        const main = doc.createElement('span');
        main.className = 'agy-ew-row-main';

        const iconWrap = doc.createElement('span');
        iconWrap.className = 'agy-ew-icon';
        const iconPath = item.isCloud ? CLOUD_PATH : (isExpanded ? FOLDER_PATH : FOLDER_CLOSED_PATH);
        iconWrap.appendChild(createEmptyWorkspacesSvg(doc, '0 -960 960 960', 16, 16, [iconPath]));

        const labelSpan = doc.createElement('span');
        labelSpan.className = 'agy-ew-label';
        labelSpan.textContent = item.name;

        main.appendChild(iconWrap);
        main.appendChild(labelSpan);
        rowBtn.appendChild(main);

        const actions = doc.createElement('div');
        actions.className = 'agy-ew-actions';

        const menuBtn = doc.createElement('button');
        menuBtn.type = 'button';
        menuBtn.className = isMenuOpen
          ? 'agy-ew-action-btn bg-sidebar-secondary text-foreground'
          : 'agy-ew-action-btn';
        menuBtn.setAttribute('aria-label', `${item.name} 工作区选项`);
        menuBtn.setAttribute('aria-haspopup', 'menu');
        menuBtn.setAttribute('aria-expanded', isMenuOpen ? 'true' : 'false');
        menuBtn.setAttribute('data-testid', 'agy-ew-kebab-btn');
        if (isMenuOpen) {
          menuBtn.setAttribute('aria-controls', `agy-ew-menu-${item.id}`);
        }
        menuBtn.appendChild(createEmptyWorkspacesSvg(doc, '0 -960 960 960', 16, 16, [KEBAB_PATH]));
        menuBtn.addEventListener('click', ev => {
          ev.stopPropagation();
          if (openMenuId === item.id) {
            closeMenu();
            sync();
            return;
          }
          menuAnchorRect = menuBtn.getBoundingClientRect?.() || null;
          openMenuId = item.id;
          sync();
        });

        const addBtn = doc.createElement('button');
        addBtn.type = 'button';
        addBtn.className = 'agy-ew-action-btn';
        addBtn.setAttribute('aria-label', `在 ${item.name} 中新建对话`);
        addBtn.setAttribute('title', '新建对话');
        addBtn.setAttribute('data-testid', 'agy-ew-new-chat-btn');
        addBtn.appendChild(createEmptyWorkspacesSvg(doc, '0 -960 960 960', 16, 16, [PLUS_PATH]));
        addBtn.addEventListener('click', ev => {
          ev.stopPropagation();
          navigateNewConversation(runtime, item.id);
        });

        actions.appendChild(menuBtn);
        if (showTerminalBtn) {
          const termBtn = doc.createElement('button');
          termBtn.type = 'button';
          termBtn.className = 'agy-ew-action-btn';
          termBtn.setAttribute('aria-label', `在 ${item.name} 中新建 Pi 终端`);
          termBtn.setAttribute('title', `在 ${item.name} 中新建 Pi 终端`);
          termBtn.setAttribute('data-testid', 'agy-ew-new-term-btn');
          termBtn.setAttribute('data-agy-ew-new-term-btn', 'true');
          termBtn.appendChild(createEmptyWorkspacesSvg(doc, '0 -960 960 960', 15, 15, [TERMINAL_PATH]));
          termBtn.addEventListener('click', ev => {
            ev.stopPropagation();
            onOpenTerminal(item);
          });
          actions.appendChild(termBtn);
        }
        actions.appendChild(addBtn);

        header.appendChild(rowBtn);
        header.appendChild(actions);
        wrap.appendChild(header);

        if (isExpanded) {
          const drawer = doc.createElement('div');
          drawer.className = 'agy-ew-drawer';
          drawer.setAttribute('data-testid', 'agy-ew-drawer');

          if (!hasTerms) {
            const note = doc.createElement('div');
            note.className = 'agy-ew-empty-note';
            note.textContent = '暂无活跃对话';
            drawer.appendChild(note);
          }

          wrap.appendChild(drawer);
        }

        rootEl.appendChild(wrap);
      }
    }

    if (rootEl.parentElement !== listEl) {
      listEl.appendChild(rootEl);
    }

    if (openMenuId) {
      const activeItem = items.find(it => it.id === openMenuId);
      if (activeItem) {
        renderMenu(activeItem, runtime);
      }
    } else {
      closeMenu();
    }

    state.mode = 'active';
    state.count = items.length;
    try { onRendered?.(); } catch {}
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
      clearInjectedDom();
      return;
    }

    const listEl = doc.querySelector?.(LIST_SELECTOR);
    if (!listEl) {
      clearInjectedDom();
      return;
    }

    const runtime = inspectSidebarRuntime(listEl);
    lastRuntime = runtime;
    attachSubscriptions(runtime);

    const ss = runtime.core?.storageService;
    const pms = runtime.core?.projectManagementService;
    const psp = pms?.projectsStateProvider;
    const plsp = pms?.projectListStateProvider;
    const storeState = runtime.store?.getState?.() || {};

    const rawProjects = psp ? psp.getState?.() : null;
    const projects = Array.isArray(rawProjects) ? rawProjects : null;
    const rawProjectIds = plsp ? plsp.getState?.()?.projectIds : null;
    const projectListIds = Array.isArray(rawProjectIds) ? rawProjectIds : null;
    if (deletingIds.size > 0 && (projects || projectListIds)) {
      const presentInProjects = projects ? new Set(projects.map(x => x?.project?.id).filter(Boolean)) : null;
      const presentInList = projectListIds ? new Set(projectListIds) : null;
      for (const delId of [...deletingIds]) {
        const goneFromProjects = !presentInProjects || !presentInProjects.has(delId);
        const goneFromList = !presentInList || !presentInList.has(delId);
        if (goneFromProjects && goneFromList) {
          deletingIds.delete(delId);
        }
      }
    }
    const sidebarProjects = storeState?.sidebarProjects?.projects || [];
    const pinnedProjectIds = parseJsonArray(ss?.get?.('pinnedProjectIds'));
    const projectsOrder = parseJsonArray(ss?.get?.('projectsOrder'));
    const filterBy = parseJsonArray(ss?.get?.('projectsFilterBy'));
    const folderSortBy = parseStringFlag(ss?.get?.('projectsFolderSortBy'), 'last_user_prompt');
    const groupBy = parseStringFlag(ss?.get?.('projectsGroupBy'), 'project');
    const archivedOnly = parseBoolFlag(ss?.get?.('projectsArchivedOnlyView'));
    const inboxMode = runtime.hasInboxSection || (parseBoolFlag(ss?.get?.('sidebar_inbox_mode')) && groupBy === 'status');
    const collapsedSectionHeaders = parseJsonArray(ss?.get?.('sidebar_collapsed_section_headers'));
    const projectsCollapsed = runtime.projectsCollapsed
      || collapsedSectionHeaders.includes('main-section-header')
      || collapsedSectionHeaders.includes('projects');
    const statsByProject = collectProjectConversationStats(storeState?.trajectorySummaries);

    const result = computeHiddenEmptyWorkspaces({
      projects,
      sidebarProjects,
      projectListIds,
      deletingProjectIds: deletingIds,
      renderedProjectIds: runtime.renderedProjectIds,
      pinnedProjectIds,
      groupBy,
      archivedOnly,
      inboxMode,
      projectsCollapsed,
      filterBy,
      folderSortBy,
      projectsOrder,
      statsByProject
    });

    renderWorkspaces(listEl, result, runtime.hasStandaloneSection || runtime.hasPluginsSection, runtime);
  };

  const onDocPointerDown = event => {
    if (disposed || !openMenuId) return;
    const target = event?.target;
    if (menuEl && menuEl.contains?.(target)) return;
    if (target?.closest?.('[data-testid="agy-ew-kebab-btn"]')) return;
    closeMenu();
    sync();
  };

  const onDocKeyDown = event => {
    if (disposed) return;
    if (event?.key === 'Escape') {
      if (dialogEl) {
        closeDialog();
        return;
      }
      if (openMenuId) {
        closeMenu();
        sync();
      }
    }
  };

  const onDocScroll = event => {
    if (disposed || !openMenuId) return;
    const target = event?.target;
    if (target && (target === menuEl || menuEl?.contains?.(target))) return;
    closeMenu();
    sync();
  };

  const onWinResize = () => {
    if (disposed || !openMenuId) return;
    closeMenu();
    sync();
  };

  const listenerOpts = signal ? { capture: true, signal } : { capture: true };
  doc?.addEventListener?.('pointerdown', onDocPointerDown, listenerOpts);
  doc?.addEventListener?.('keydown', onDocKeyDown, listenerOpts);
  doc?.addEventListener?.('scroll', onDocScroll, listenerOpts);
  win?.addEventListener?.('resize', onWinResize, signal ? { signal } : undefined);

  if (typeof globalThis.MutationObserver === 'function' && doc?.body) {
    observer = new globalThis.MutationObserver(mutations => {
      if (disposed) return;
      for (const m of mutations) {
        const t = m?.target;
        if (t && (t === rootEl || rootEl?.contains?.(t) || t === menuEl || menuEl?.contains?.(t) || t === dialogEl || dialogEl?.contains?.(t) || t?.closest?.('[data-agy-ws-term-group], [data-agy-terminal-page], [data-agy-control-page]'))) {
          continue;
        }
        if (t?.closest?.(NAV_SELECTOR) || t?.querySelector?.(LIST_SELECTOR)) {
          scheduleSync();
          return;
        }
      }
    });
    observer.observe(doc.body, { childList: true, subtree: true });
  }

  pollTimer = setInterval(() => {
    if (disposed) return;
    if (!lastRuntime?.core || !rootEl?.isConnected) {
      sync();
    }
  }, 1500);
  pollTimer.unref?.();

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (syncRaf !== null) {
      if (typeof win?.cancelAnimationFrame === 'function') {
        win.cancelAnimationFrame(syncRaf);
      } else {
        clearTimeout(syncRaf);
      }
      syncRaf = null;
    }
    if (pollTimer !== null) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (observer) {
      try { observer.disconnect(); } catch {}
      observer = null;
    }
    if (!signal) {
      doc?.removeEventListener?.('pointerdown', onDocPointerDown, { capture: true });
      doc?.removeEventListener?.('keydown', onDocKeyDown, { capture: true });
      doc?.removeEventListener?.('scroll', onDocScroll, { capture: true });
      win?.removeEventListener?.('resize', onWinResize);
    }
    clearSubscriptions();
    clearInjectedDom();
  };

  if (signal) {
    signal.addEventListener?.('abort', dispose, { once: true });
  }

  return {
    get mode() {
      return state.mode;
    },
    sync,
    status() {
      return {
        mode: state.mode,
        count: state.count
      };
    },
    dispose
  };
}
