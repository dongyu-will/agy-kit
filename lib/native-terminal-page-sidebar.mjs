import {
  copyAgyComputedVars,
  createAgyEl,
  createAgySvg,
  createPiLogoSvg
} from './ui-tokens.mjs';
import {
  TERMINAL_PAGE_ATTR,
  TERMINAL_SIDEBAR_ATTR,
  TERMINAL_NEW_CONV_BAR_ATTR,
  WS_TERM_BTN_ATTR,
  WS_TERM_GROUP_ATTR,
  TERM_PLUS_ICON_SHAPES,
  TERM_CLOSE_ICON_SHAPES,
  TERM_RESTART_ICON_SHAPES,
  isTermPiPreset,
  createTermSessionIconSvg,
  createTerminalSpinnerSvg,
  extractWorkspacesFromSidebar
} from './native-terminal-page-styles.mjs';

function parseTermTransformTranslateY(raw) {
  if (typeof raw !== 'string' || !raw || raw === 'none') return null;
  const t3d = raw.match(/translate3d\(\s*[^,]+,\s*(-?\d+(?:\.\d+)?)px/i);
  if (t3d) return Number(t3d[1]);
  const ty = raw.match(/translateY\(\s*(-?\d+(?:\.\d+)?)px\s*\)/i);
  if (ty) return Number(ty[1]);
  const t2 = raw.match(/translate\(\s*[^,]+,\s*(-?\d+(?:\.\d+)?)px\s*\)/i);
  if (t2) return Number(t2[1]);
  const mat = raw.match(/matrix\(\s*[^,]+,\s*[^,]+,\s*[^,]+,\s*[^,]+,\s*[^,]+,\s*(-?\d+(?:\.\d+)?)\s*\)/i);
  if (mat) return Number(mat[1]);
  return null;
}

function getTermVirtualItemBaseY(el, containerRect = null) {
  if (!el) return null;
  const ty = parseTermTransformTranslateY(el.style?.transform || '');
  const topRaw = el.style?.top;
  const topPx = (typeof topRaw === 'string' && topRaw.endsWith('px')) ? Number.parseFloat(topRaw) : NaN;
  if (ty !== null && Number.isFinite(ty)) {
    return ty + (Number.isFinite(topPx) ? topPx : 0);
  }
  if (Number.isFinite(topPx)) {
    return topPx;
  }
  if (containerRect && typeof el.getBoundingClientRect === 'function') {
    const er = el.getBoundingClientRect();
    if (er && Number.isFinite(er.top) && Number.isFinite(containerRect.top)) {
      const prevShift = Number(el.getAttribute?.('data-agy-vshift') || 0);
      return er.top - containerRect.top - (Number.isFinite(prevShift) ? prevShift : 0);
    }
  }
  return null;
}

function getTermVirtualItemHeight(el) {
  if (!el) return 32;
  if (typeof el.getBoundingClientRect === 'function') {
    const h = Number(el.getBoundingClientRect()?.height || 0);
    if (Number.isFinite(h) && h > 0) return h;
  }
  const oh = Number(el.offsetHeight || 0);
  if (Number.isFinite(oh) && oh > 0) return oh;
  const sh = Number.parseFloat(el.style?.height || '');
  if (Number.isFinite(sh) && sh > 0) return sh;
  return 32;
}

function uriToTermComparablePath(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('file://')) {
    try {
      return decodeURIComponent(new URL(trimmed).pathname).replace(/\/+$/, '');
    } catch {
      return '';
    }
  }
  return trimmed.replace(/\/+$/, '');
}

function resolveTermSessionProjectId(sess, workspaces) {
  if (sess?.projectId) return sess.projectId;
  const cwdPath = uriToTermComparablePath(sess?.cwd || '');
  if (!cwdPath || !Array.isArray(workspaces)) return '';
  for (const w of workspaces) {
    const wPath = uriToTermComparablePath(w?.folderUri || '');
    if (wPath && wPath === cwdPath) return w.id;
  }
  return '';
}

function formatTermInlineSessionTitle(sess) {
  const title = String(sess?.title || '');
  if (sess?.titleSource && sess.titleSource !== 'default') {
    return title;
  }
  const projName = String(sess?.projectName || '').trim();
  if (projName) {
    const suffix = ` · ${projName}`;
    if (title.endsWith(suffix) && title.length > suffix.length) {
      return title.slice(0, -suffix.length);
    }
  }
  return title;
}

function findTermNativeProjectHost(listEl, pid, wsName, nativeCards) {
  if (!listEl || !pid) return null;
  for (const selector of [
    `[data-sidebar-section-drop-id="${pid}"]`,
    `[data-sidebar-section-drop-id="header-${pid}"]`
  ]) {
    for (const candidate of listEl.querySelectorAll?.(selector) || []) {
      if (!candidate.closest?.('[data-agy-empty-workspaces="true"]')) {
        return candidate;
      }
    }
  }
  if (wsName) {
    const matchedCard = nativeCards.find(c =>
      (c.getAttribute?.('data-project-label') || c.textContent?.trim() || '') === wsName
    );
    if (matchedCard) {
      return matchedCard.closest?.('[data-sidebar-section-drop-id]')
        || matchedCard.closest?.('[data-index]')
        || matchedCard.parentElement
        || matchedCard;
    }
  }
  return null;
}

function isTermVirtualizedRowElement(el, win) {
  if (!el) return false;
  if (el.hasAttribute?.('data-index')) return true;
  let pos = el.style?.position || '';
  if (!pos && typeof win?.getComputedStyle === 'function') {
    try { pos = win.getComputedStyle(el)?.position || ''; } catch {}
  }
  return pos === 'absolute';
}

function resolveTermVirtualRowHost(host, listEl, win) {
  if (!host) return null;
  if (isTermVirtualizedRowElement(host, win)) return host;
  const parent = host.parentElement;
  if (parent && parent !== listEl && isTermVirtualizedRowElement(parent, win)) {
    return parent;
  }
  return null;
}

/**
 * Manage terminal sidebar sections, inline project groups, virtualized offsets, and workspace buttons.
 */
export function createTerminalSidebarController({
  doc,
  win,
  state,
  isDisposed,
  isEnabled,
  ensureStyle,
  invokeBridge,
  resolveVisualActivity,
  formatSessionTooltip,
  notifySessionsIfChanged,
  openSession,
  openForWorkspace,
  createAndOpen,
  restartSessionById,
  closeSessionById,
  renderPageHeaderOnly
}) {
  let sidebarEl = null;
  let newConvBarEl = null;
  let lastSidebarRenderSig = '';
  let applyingVirtualLayout = false;
  let virtualContainerObserver = null;
  let observedVirtualContainer = null;
  let observedScrollList = null;
  let virtualResyncRaf = null;

  const resolveWorkspaceForNewConversation = (wsInfo = null) => {
    const { workspaces, lastProjectId } = wsInfo || extractWorkspacesFromSidebar(doc);
    let queryProject = '';
    try {
      const search = String(globalThis.location?.search || '');
      if (search) {
        queryProject = new URLSearchParams(search).get('project') || '';
      }
    } catch {}
    const preferredId = String(queryProject || lastProjectId || '').trim();
    if (preferredId === 'outside-of-project') {
      return {
        workspaces,
        target: { id: '', name: '', folderUri: '' }
      };
    }
    if (preferredId) {
      const found = workspaces.find(w => w.id === preferredId) || null;
      return {
        workspaces,
        target: found || { id: preferredId, name: '', folderUri: '' }
      };
    }
    return {
      workspaces,
      target: workspaces[0] || { id: '', name: '', folderUri: '' }
    };
  };

  const onVirtualListScroll = () => {
    if (!isDisposed()) scheduleVirtualResync();
  };

  const detachVirtualObservers = () => {
    if (virtualResyncRaf !== null) {
      if (typeof win?.cancelAnimationFrame === 'function') {
        try { win.cancelAnimationFrame(virtualResyncRaf); } catch {}
      } else {
        clearTimeout(virtualResyncRaf);
      }
      virtualResyncRaf = null;
    }
    try { virtualContainerObserver?.disconnect?.(); } catch {}
    virtualContainerObserver = null;
    observedVirtualContainer = null;
    if (observedScrollList) {
      try { observedScrollList.removeEventListener?.('scroll', onVirtualListScroll, { passive: true }); } catch {}
      try { observedScrollList.removeEventListener?.('scroll', onVirtualListScroll); } catch {}
      observedScrollList = null;
    }
  };

  const clearVirtualShifts = () => {
    detachVirtualObservers();
    applyingVirtualLayout = true;
    try {
      for (const el of doc?.querySelectorAll?.('[data-agy-vshift]') || []) {
        if (el.style) el.style.translate = '';
        el.removeAttribute?.('data-agy-vshift');
      }
      for (const el of doc?.querySelectorAll?.('[data-agy-vcontainer-pad]') || []) {
        if (el.style) el.style.marginBottom = '';
        el.removeAttribute?.('data-agy-vcontainer-pad');
      }
    } finally {
      applyingVirtualLayout = false;
    }
  };

  function scheduleVirtualResync() {
    if (isDisposed() || virtualResyncRaf !== null) return;
    const run = () => {
      virtualResyncRaf = null;
      if (isDisposed()) return;
      lastSidebarRenderSig = '';
      renderSidebarSessions();
    };
    if (typeof win?.requestAnimationFrame === 'function') {
      virtualResyncRaf = win.requestAnimationFrame(run);
    } else {
      virtualResyncRaf = setTimeout(run, 16);
      virtualResyncRaf.unref?.();
    }
  }

  const ensureVirtualObservers = (virtContainer, listEl) => {
    if (typeof globalThis.MutationObserver === 'function' && virtContainer && observedVirtualContainer !== virtContainer) {
      try { virtualContainerObserver?.disconnect?.(); } catch {}
      virtualContainerObserver = new globalThis.MutationObserver(mutations => {
        if (isDisposed() || applyingVirtualLayout) return;
        for (const m of mutations) {
          const t = m?.target;
          if (t && (t.closest?.(`[${WS_TERM_GROUP_ATTR}]`) || t.hasAttribute?.(WS_TERM_GROUP_ATTR))) {
            continue;
          }
          scheduleVirtualResync();
          return;
        }
      });
      try {
        virtualContainerObserver.observe(virtContainer, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['style']
        });
        observedVirtualContainer = virtContainer;
      } catch {}
    }
    if (listEl && observedScrollList !== listEl) {
      if (observedScrollList) {
        try { observedScrollList.removeEventListener?.('scroll', onVirtualListScroll, { passive: true }); } catch {}
        try { observedScrollList.removeEventListener?.('scroll', onVirtualListScroll); } catch {}
      }
      try {
        listEl.addEventListener?.('scroll', onVirtualListScroll, { passive: true });
        observedScrollList = listEl;
      } catch {}
    }
  };

  const applyConvRowMetrics = (groupEl, refRow) => {
    if (!groupEl || !refRow) return;
    const metricTarget = refRow.querySelector?.('a') || refRow;
    copyAgyComputedVars(metricTarget, groupEl, [
      ['--agy-conv-pt', 'paddingTop', true],
      ['--agy-conv-pb', 'paddingBottom', true],
      ['--agy-conv-pl', 'paddingLeft'],
      ['--agy-conv-pr', 'paddingRight'],
      ['--agy-conv-h', 'height'],
      ['--agy-conv-fs', 'fontSize'],
      ['--agy-conv-lh', 'lineHeight'],
      ['--agy-conv-fw', 'fontWeight'],
      ['--agy-conv-radius', 'borderRadius']
    ], { win });
    copyAgyComputedVars(refRow, groupEl, [
      ['--agy-conv-ml', 'marginLeft', true],
      ['--agy-conv-mr', 'marginRight', true]
    ], { win });
  };

  const buildSessionRow = (sess, { compactInProject = false } = {}) => {
    const isCurrent = state.open && state.activeId === sess.id;
    const isRenaming = state.renamingId === sess.id;
    const displayTitle = compactInProject ? formatTermInlineSessionTitle(sess) : sess.title;
    const visualActivity = resolveVisualActivity(sess);

    const row = createAgyEl('div', {
      doc,
      cls: compactInProject ? 'agy-term-sb-row is-inline' : 'agy-term-sb-row',
      title: formatSessionTooltip(sess, visualActivity),
      attrs: {
        'data-agy-term-session-id': sess.id,
        'data-testid': 'agy-term-sidebar-row',
        'data-session-status': sess.status || 'running',
        'data-session-activity': visualActivity,
        'aria-current': isCurrent ? 'page' : 'false',
        'data-selected': isCurrent ? 'true' : 'false'
      },
      on: {
        click: ev => {
          ev.stopPropagation?.();
          if (!isRenaming) void openSession(sess.id);
        }
      }
    });

    const dotMod = visualActivity === 'idle' ? '' : ` is-${visualActivity}`;
    const iconBox = createAgyEl('span', { doc, cls: 'agy-term-sb-icon' },
      createTermSessionIconSvg(sess.preset, 16, doc),
      createAgyEl('span', {
        doc,
        cls: `agy-term-sb-status-dot${dotMod}`
      })
    );
    row.appendChild(iconBox);

    if (isRenaming) {
      const input = createAgyEl('input', {
        doc,
        type: 'text',
        cls: 'agy-term-sb-input',
        value: sess.title,
        attrs: { 'data-testid': 'agy-term-rename-input' }
      });
      let done = false;
      const commit = () => {
        if (done) return;
        done = true;
        const nextTitle = input.value.trim();
        state.renamingId = '';
        if (nextTitle && nextTitle !== sess.title) {
          void invokeBridge('terminal.rename', { id: sess.id, title: nextTitle }).then(res => {
            if (Array.isArray(res?.sessions)) state.sessions = res.sessions;
            notifySessionsIfChanged();
            renderSidebarSessions();
            if (state.open) renderPageHeaderOnly();
          });
        } else {
          renderSidebarSessions();
        }
      };
      input.addEventListener('click', ev => ev.stopPropagation());
      input.addEventListener('keydown', ev => {
        ev.stopPropagation();
        if (ev.key === 'Enter') commit();
        else if (ev.key === 'Escape') {
          done = true;
          state.renamingId = '';
          renderSidebarSessions();
        }
      });
      input.addEventListener('blur', commit);
      row.appendChild(input);
      setTimeout(() => { try { input.focus?.(); input.select?.(); } catch {} }, 0);
    } else {
      const titleSpan = createAgyEl('span', {
        doc,
        cls: 'agy-term-sb-title',
        text: displayTitle,
        on: {
          dblclick: ev => {
            ev.stopPropagation();
            state.renamingId = sess.id;
            renderSidebarSessions();
          }
        }
      });
      row.appendChild(titleSpan);
    }

    if (!isRenaming && visualActivity !== 'idle') {
      let stateNode = null;
      if (visualActivity === 'working') {
        stateNode = createTerminalSpinnerSvg(14, doc, 'agy-term-spinner');
        stateNode.setAttribute?.('aria-label', '运行中');
      } else if (visualActivity === 'blocked') {
        stateNode = createAgyEl('span', { doc, cls: 'agy-term-sb-pill is-blocked', text: '待确认' });
      } else if (visualActivity === 'done') {
        stateNode = createAgyEl('span', {
          doc,
          cls: 'agy-term-sb-badge-dot is-done',
          attrs: { 'aria-label': '已完成' }
        });
      } else if (visualActivity === 'error') {
        stateNode = createAgyEl('span', {
          doc,
          cls: 'agy-term-sb-badge-dot is-error',
          attrs: { 'aria-label': '出错' }
        });
      } else if (visualActivity === 'exited') {
        stateNode = createAgyEl('span', { doc, cls: 'agy-term-sb-pill is-exited', text: '已退出' });
      }
      if (stateNode) {
        row.appendChild(createAgyEl('span', {
          doc,
          cls: 'agy-term-sb-state',
          attrs: { 'data-testid': 'agy-term-sidebar-state' }
        }, stateNode));
      }
    }

    const actions = createAgyEl('div', { doc, cls: 'agy-term-sb-actions' },
      sess.status === 'exited'
        ? createAgyEl('button', {
            doc,
            type: 'button',
            cls: 'agy-term-sb-btn',
            title: '重启',
            attrs: { 'data-testid': 'agy-term-sidebar-restart' },
            on: {
              click: ev => {
                ev.stopPropagation();
                void restartSessionById(sess.id);
              }
            }
          }, createAgySvg(12, TERM_RESTART_ICON_SHAPES, { doc }))
        : null,
      createAgyEl('button', {
        doc,
        type: 'button',
        cls: 'agy-term-sb-btn',
        title: '关闭终端',
        attrs: { 'data-testid': 'agy-term-sidebar-close' },
        on: {
          click: ev => {
            ev.stopPropagation();
            void closeSessionById(sess.id);
          }
        }
      }, createAgySvg(12, TERM_CLOSE_ICON_SHAPES, { doc }))
    );
    row.appendChild(actions);
    return row;
  };

  const clearInlineProjectGroups = () => {
    lastSidebarRenderSig = '';
    clearVirtualShifts();
    for (const el of doc?.querySelectorAll?.(`[${WS_TERM_GROUP_ATTR}]`) || []) {
      try { el.remove(); } catch {}
    }
  };

  const renderSidebarSessions = (wsInfo = null) => {
    if (!isEnabled()) {
      clearInlineProjectGroups();
      if (sidebarEl) {
        try { sidebarEl.remove(); } catch {}
        sidebarEl = null;
      }
      return;
    }
    const listEl = doc?.querySelector?.('[data-testid="conversation-list-sidebar"]');
    if (!listEl || !listEl.parentElement || state.sessions.length === 0) {
      clearInlineProjectGroups();
      if (sidebarEl) {
        try { sidebarEl.remove(); } catch {}
        sidebarEl = null;
      }
      return;
    }

    ensureStyle();
    const { workspaces } = wsInfo || extractWorkspacesFromSidebar(doc);
    const wsById = new Map(workspaces.map(w => [w.id, w]));

    const byProject = new Map();
    for (const sess of state.sessions) {
      const pid = resolveTermSessionProjectId(sess, workspaces);
      if (!pid) continue;
      if (!byProject.has(pid)) byProject.set(pid, []);
      byProject.get(pid).push(sess);
    }

    const emptyRoot = listEl.querySelector?.('[data-agy-empty-workspaces="true"]') || null;
    const nativeCards = [...(listEl.querySelectorAll?.('[data-project-card="true"]') || [])]
      .filter(c => !c.closest?.('[data-agy-empty-workspaces="true"]'));

    const projStates = [];
    const plans = [];
    let allExpectedConnected = true;
    let hasUnplacedEstimate = state.sessions.some(s => !resolveTermSessionProjectId(s, workspaces));
    for (const [pid, projSessions] of byProject.entries()) {
      const existingGroup = listEl.querySelector?.(`[${WS_TERM_GROUP_ATTR}="${pid}"]`) || null;
      const emptyItem = emptyRoot?.querySelector?.(`[data-agy-empty-workspace-id="${pid}"]`) || null;
      if (emptyItem) {
        const drawer = emptyItem.querySelector?.('[data-testid="agy-ew-drawer"]') || null;
        projStates.push(`${pid}:ew:${drawer ? 1 : 0}`);
        if (drawer && (!existingGroup || existingGroup.parentElement !== drawer)) {
          allExpectedConnected = false;
        }
        plans.push({ kind: drawer ? 'empty' : 'stale', pid, projSessions, drawer, existingGroup, markPlaced: !drawer });
        continue;
      }
      const wsName = wsById.get(pid)?.name || projSessions[0]?.projectName || '';
      const host = findTermNativeProjectHost(listEl, pid, wsName, nativeCards);
      if (!host) {
        projStates.push(`${pid}:none`);
        hasUnplacedEstimate = true;
        plans.push({ kind: 'stale', pid, projSessions, existingGroup, markPlaced: false });
        continue;
      }
      const card = host.querySelector?.('[data-project-card="true"]')
        || (host.getAttribute?.('data-project-card') === 'true' ? host : null);
      const expanded = card?.getAttribute?.('aria-expanded') !== 'false' ? 1 : 0;
      const virtualRow = resolveTermVirtualRowHost(host, listEl, win);
      if (virtualRow && virtualRow.parentElement) {
        const virtContainer = virtualRow.parentElement;
        const baseY = getTermVirtualItemBaseY(virtualRow, virtContainer.getBoundingClientRect?.() || null);
        if (baseY === null) {
          projStates.push(`${pid}:vunknown`);
          hasUnplacedEstimate = true;
          plans.push({ kind: 'stale', pid, projSessions, existingGroup, markPlaced: false });
          continue;
        }
        const rowH = getTermVirtualItemHeight(virtualRow);
        projStates.push(`${pid}:nat:v:${expanded}:${Math.round(baseY)}:${Math.round(rowH)}`);
        if (expanded && (!existingGroup || !existingGroup.isConnected || existingGroup.parentElement !== virtContainer)) {
          allExpectedConnected = false;
        }
        plans.push({
          kind: expanded ? 'virtual' : 'stale',
          pid,
          projSessions,
          virtualRow,
          virtContainer,
          baseY,
          rowH,
          existingGroup,
          markPlaced: !expanded
        });
        continue;
      }
      projStates.push(`${pid}:nat:f:${expanded}`);
      if (expanded && (!existingGroup || !existingGroup.isConnected)) {
        allExpectedConnected = false;
      }
      plans.push({ kind: expanded ? 'flow' : 'stale', pid, projSessions, host, existingGroup, markPlaced: !expanded });
    }
    if (hasUnplacedEstimate && (!sidebarEl || !sidebarEl.isConnected)) {
      allExpectedConnected = false;
    }
    const nextRenderSig = [
      state.open ? `1:${state.activeId}` : '0',
      state.renamingId || '',
      state.sidebarCollapsed ? '1' : '0',
      state.sessions.map(s => `${s.id}:${s.projectId || ''}:${s.status}:${s.activity || 'idle'}:${s.activityKind || ''}:${s.activityMessage || ''}:${resolveVisualActivity(s)}:${s.titleSource || 'default'}:${s.title}:${s.summary || ''}`).join('|'),
      projStates.join(',')
    ].join('::');
    if (nextRenderSig === lastSidebarRenderSig && allExpectedConnected && !state.renamingId) {
      return;
    }
    lastSidebarRenderSig = nextRenderSig;

    const removeGroupEl = (el, pid = '') => {
      const target = el || (pid ? listEl.querySelector?.(`[${WS_TERM_GROUP_ATTR}="${pid}"]`) : null);
      if (target) {
        try { target.remove(); } catch {}
      }
    };
    const ensureInlineGroupEl = (pid, hostKind, isVirtual, existingGroup = null) => {
      const groupEl = existingGroup || listEl.querySelector?.(`[${WS_TERM_GROUP_ATTR}="${pid}"]`) || createAgyEl('div', {
        doc,
        attrs: { [WS_TERM_GROUP_ATTR]: pid, 'data-inline-host': hostKind }
      });
      groupEl.setAttribute('data-inline-host', hostKind);
      if (isVirtual) {
        groupEl.setAttribute('data-virtual-inline', 'true');
      } else {
        groupEl.removeAttribute?.('data-virtual-inline');
        if (groupEl.style) {
          groupEl.style.transform = '';
          groupEl.style.paddingLeft = '';
          groupEl.style.paddingRight = '';
        }
      }
      return groupEl;
    };
    const placedIds = new Set();
    const populateGroupRows = (groupEl, projSessions) => {
      groupEl.textContent = '';
      for (const sess of projSessions) {
        groupEl.appendChild(buildSessionRow(sess, { compactInProject: true }));
        placedIds.add(sess.id);
      }
    };

    for (const el of doc?.querySelectorAll?.(`[${WS_TERM_GROUP_ATTR}]`) || []) {
      const pid = el.getAttribute?.(WS_TERM_GROUP_ATTR) || '';
      if (!byProject.has(pid)) removeGroupEl(el);
    }

    const virtualPlacements = [];

    for (const plan of plans) {
      if (plan.kind === 'stale') {
        removeGroupEl(plan.existingGroup, plan.pid);
        if (plan.markPlaced) {
          for (const s of plan.projSessions) placedIds.add(s.id);
        }
        continue;
      }

      if (plan.kind === 'empty') {
        const groupEl = ensureInlineGroupEl(plan.pid, 'empty-workspace', false, plan.existingGroup);
        if (groupEl.parentElement !== plan.drawer) {
          plan.drawer.insertBefore(groupEl, plan.drawer.firstChild || null);
        }
        populateGroupRows(groupEl, plan.projSessions);
        continue;
      }

      if (plan.kind === 'virtual') {
        virtualPlacements.push(plan);
        continue;
      }

      const { host, pid, projSessions, existingGroup } = plan;
      let firstConvRow = host.querySelector?.('[data-testid="conversation-row-sidebar"]') || null;
      let refConvRow = firstConvRow;
      if (!refConvRow) {
        let sib = host.nextElementSibling;
        while (sib) {
          if (
            sib.hasAttribute?.('data-sidebar-section-drop-id') ||
            sib.hasAttribute?.('data-agy-empty-workspaces') ||
            sib.querySelector?.('[data-project-card="true"]')
          ) {
            break;
          }
          if (sib.getAttribute?.('data-testid') === 'conversation-row-sidebar') {
            refConvRow = sib;
            break;
          }
          const innerConv = sib.querySelector?.('[data-testid="conversation-row-sidebar"]');
          if (innerConv) {
            refConvRow = innerConv;
            break;
          }
          sib = sib.nextElementSibling;
        }
      }
      if (!refConvRow) {
        refConvRow = listEl.querySelector?.('[data-testid="conversation-row-sidebar"]') || null;
      }

      const groupEl = ensureInlineGroupEl(pid, 'native-project', false, existingGroup);
      if (firstConvRow && firstConvRow.parentElement) {
        if (groupEl.parentElement !== firstConvRow.parentElement || groupEl.nextElementSibling !== firstConvRow) {
          firstConvRow.parentElement.insertBefore(groupEl, firstConvRow);
        }
      } else if (host.parentElement) {
        const afterHost = host.nextElementSibling || null;
        if (groupEl.parentElement !== host.parentElement || groupEl.nextElementSibling !== afterHost) {
          host.parentElement.insertBefore(groupEl, afterHost);
        }
      } else {
        continue;
      }

      applyConvRowMetrics(groupEl, refConvRow);
      populateGroupRows(groupEl, projSessions);
    }

    if (virtualPlacements.length === 0) {
      clearVirtualShifts();
    } else {
      const byContainer = new Map();
      for (const entry of virtualPlacements) {
        if (!byContainer.has(entry.virtContainer)) byContainer.set(entry.virtContainer, []);
        byContainer.get(entry.virtContainer).push(entry);
      }
      const activeContainers = new Set();
      let firstActiveContainer = null;

      applyingVirtualLayout = true;
      try {
        const refConvRow = listEl.querySelector?.('[data-testid="conversation-row-sidebar"]') || null;
        for (const [virtContainer, entries] of byContainer.entries()) {
          const containerRect = virtContainer.getBoundingClientRect?.() || null;
          activeContainers.add(virtContainer);
          if (!firstActiveContainer) firstActiveContainer = virtContainer;
          entries.sort((a, b) => a.baseY - b.baseY);

          let refVirtRow = null;
          if (refConvRow) {
            let cur = refConvRow;
            while (cur && cur.parentElement !== virtContainer) {
              cur = cur.parentElement;
            }
            if (cur && cur.parentElement === virtContainer && cur !== refConvRow) {
              refVirtRow = cur;
            }
          }
          let wrapPadLeft = '';
          let wrapPadRight = '';
          if (refVirtRow && typeof win?.getComputedStyle === 'function') {
            try {
              const vcs = win.getComputedStyle(refVirtRow);
              if (Number.parseFloat(vcs?.paddingLeft || '0') > 0) wrapPadLeft = vcs.paddingLeft;
              if (Number.parseFloat(vcs?.paddingRight || '0') > 0) wrapPadRight = vcs.paddingRight;
            } catch {}
          }

          let cumulativeOffset = 0;
          const breakpoints = [];
          for (const entry of entries) {
            const groupEl = ensureInlineGroupEl(entry.pid, 'native-project', true, entry.existingGroup);
            if (groupEl.parentElement !== virtContainer) {
              virtContainer.appendChild(groupEl);
            }
            applyConvRowMetrics(groupEl, refConvRow);
            if (groupEl.style) {
              groupEl.style.paddingLeft = wrapPadLeft;
              groupEl.style.paddingRight = wrapPadRight;
            }
            populateGroupRows(groupEl, entry.projSessions);

            let groupH = Number(groupEl.getBoundingClientRect?.()?.height || 0);
            if (!Number.isFinite(groupH) || groupH <= 0) {
              groupH = Number(groupEl.offsetHeight || 0);
            }
            if (!Number.isFinite(groupH) || groupH <= 0) {
              const convH = Number.parseFloat(groupEl.style?.getPropertyValue?.('--agy-conv-h') || '') || 30;
              groupH = entry.projSessions.length * convH + Math.max(0, entry.projSessions.length - 1) * 2;
            }
            const shiftH = Math.ceil(groupH) + 2;
            if (groupEl.style) {
              groupEl.style.transform = `translateY(${Math.round(entry.baseY + entry.rowH + cumulativeOffset)}px)`;
            }
            breakpoints.push({ afterBaseY: entry.baseY + entry.rowH - 2, delta: shiftH });
            cumulativeOffset += shiftH;
          }

          for (const child of [...(virtContainer.children || [])]) {
            if (!child || child.hasAttribute?.(WS_TERM_GROUP_ATTR)) continue;
            const childBaseY = getTermVirtualItemBaseY(child, containerRect);
            let shift = 0;
            if (childBaseY !== null) {
              for (const bp of breakpoints) {
                if (childBaseY >= bp.afterBaseY) shift += bp.delta;
              }
            }
            if (shift > 0) {
              if (child.style) child.style.translate = `0px ${shift}px`;
              child.setAttribute?.('data-agy-vshift', String(shift));
            } else if (child.hasAttribute?.('data-agy-vshift')) {
              if (child.style) child.style.translate = '';
              child.removeAttribute?.('data-agy-vshift');
            }
          }

          if (virtContainer.style) {
            virtContainer.style.marginBottom = cumulativeOffset > 0 ? `${cumulativeOffset}px` : '';
          }
          virtContainer.setAttribute?.('data-agy-vcontainer-pad', String(cumulativeOffset));
        }

        for (const el of doc?.querySelectorAll?.('[data-agy-vcontainer-pad]') || []) {
          if (activeContainers.has(el)) continue;
          if (el.style) el.style.marginBottom = '';
          el.removeAttribute?.('data-agy-vcontainer-pad');
          for (const child of [...(el.children || [])]) {
            if (child.hasAttribute?.('data-agy-vshift')) {
              if (child.style) child.style.translate = '';
              child.removeAttribute?.('data-agy-vshift');
            }
          }
        }
      } finally {
        applyingVirtualLayout = false;
      }

      if (firstActiveContainer) {
        ensureVirtualObservers(firstActiveContainer, listEl);
      } else {
        clearVirtualShifts();
      }
    }

    const unplacedSessions = state.sessions.filter(s => !placedIds.has(s.id));
    if (unplacedSessions.length === 0) {
      if (sidebarEl) {
        try { sidebarEl.remove(); } catch {}
        sidebarEl = null;
      }
      return;
    }

    if (!sidebarEl || !sidebarEl.isConnected) {
      const existing = doc.querySelector?.(`[${TERMINAL_SIDEBAR_ATTR}="true"]`);
      sidebarEl = existing || createAgyEl('div', {
        doc,
        attrs: { [TERMINAL_SIDEBAR_ATTR]: 'true', 'data-testid': 'agy-terminal-sidebar' }
      });
    }
    if (sidebarEl.parentElement !== listEl.parentElement || sidebarEl.nextElementSibling !== listEl) {
      listEl.parentElement.insertBefore(sidebarEl, listEl);
    }

    const hasWorkingUnplaced = state.sidebarCollapsed && unplacedSessions.some(s => s.status === 'running' && s.activity === 'working');
    sidebarEl.textContent = '';
    const head = createAgyEl('div', { doc, cls: 'agy-term-sb-head' },
      createAgyEl('button', {
        doc,
        type: 'button',
        cls: 'agy-term-sb-toggle',
        attrs: { 'aria-expanded': state.sidebarCollapsed ? 'false' : 'true' },
        on: {
          click: () => {
            state.sidebarCollapsed = !state.sidebarCollapsed;
            renderSidebarSessions();
          }
        }
      },
        `终端会话 (${unplacedSessions.length})`,
        hasWorkingUnplaced ? createTerminalSpinnerSvg(12, doc, 'agy-term-spinner is-sm') : null
      ),
      createAgyEl('button', {
        doc,
        type: 'button',
        cls: 'agy-term-sb-add',
        title: '新建 Pi 终端',
        attrs: { 'data-testid': 'agy-term-sidebar-new' },
        on: {
          click: ev => {
            ev.stopPropagation();
            const { target } = resolveWorkspaceForNewConversation();
            void createAndOpen({
              projectId: target.id,
              projectName: target.name,
              cwd: target.folderUri
            });
          }
        }
      }, createAgySvg(13, TERM_PLUS_ICON_SHAPES, { doc, strokeWidth: 2 }))
    );
    sidebarEl.appendChild(head);

    if (state.sidebarCollapsed) return;

    for (const sess of unplacedSessions) {
      sidebarEl.appendChild(buildSessionRow(sess, { compactInProject: false }));
    }
  };

  const mountNewConvBar = (wsInfo = null) => {
    const pathname = String(globalThis.location?.pathname || '');
    const isNewConvRoute = pathname === '/' || pathname === '';
    if (!isEnabled() || state.open || !isNewConvRoute) {
      if (newConvBarEl) {
        try { newConvBarEl.remove(); } catch {}
        newConvBarEl = null;
      }
      return;
    }

    const cards = doc?.querySelectorAll?.('.surface-composer-card') || [];
    let composerCard = null;
    for (const card of cards) {
      if (card.closest?.(`[${TERMINAL_PAGE_ATTR}]`)) continue;
      if (card.closest?.('[data-agy-control-page]')) continue;
      if (card.closest?.('[data-testid="aux-pane-split"]')) continue;
      composerCard = card;
      break;
    }
    if (!composerCard || !composerCard.parentElement) {
      if (newConvBarEl) {
        try { newConvBarEl.remove(); } catch {}
        newConvBarEl = null;
      }
      return;
    }

    ensureStyle();
    if (newConvBarEl && newConvBarEl.isConnected && newConvBarEl.nextElementSibling === composerCard) {
      return;
    }
    if (newConvBarEl) {
      try { newConvBarEl.remove(); } catch {}
    }

    const { target } = resolveWorkspaceForNewConversation(wsInfo);
    const targetDesc = target.name ? `工作区: ${target.name}` : '默认目录';

    const bar = createAgyEl('div', {
      doc,
      attrs: { [TERMINAL_NEW_CONV_BAR_ATTR]: 'true', 'data-testid': 'agy-new-conv-term-bar' }
    },
      createAgyEl('div', { doc, cls: 'agy-term-mode-group' },
        createAgyEl('button', {
          doc,
          type: 'button',
          cls: 'agy-term-mode-pill is-active',
          text: '对话',
          attrs: { 'data-testid': 'agy-new-conv-chat-tab' }
        }),
        [
          { preset: 'pi', testId: 'agy-new-conv-open-pi', title: `在 ${targetDesc} 打开 Pi 终端页`, children: [createPiLogoSvg(14, doc), 'Pi 终端'] },
          { preset: 'shell', testId: 'agy-new-conv-open-shell', title: `在 ${targetDesc} 打开系统 Shell`, children: ['Shell'] }
        ].map(opt => createAgyEl('button', {
          doc,
          type: 'button',
          cls: 'agy-term-mode-pill',
          attrs: { 'data-testid': opt.testId, title: opt.title },
          on: {
            click: ev => {
              ev.stopPropagation();
              const resolved = resolveWorkspaceForNewConversation().target;
              void createAndOpen({
                projectId: resolved.id,
                projectName: resolved.name,
                cwd: resolved.folderUri,
                preset: opt.preset
              });
            }
          }
        }, ...opt.children))
      )
    );

    composerCard.parentElement.insertBefore(bar, composerCard);
    newConvBarEl = bar;
  };

  const mountWorkspaceButtons = (wsInfo = null) => {
    if (!isEnabled()) {
      for (const btn of doc?.querySelectorAll?.(`[${WS_TERM_BTN_ATTR}="true"]`) || []) {
        try { btn.remove(); } catch {}
      }
      return;
    }
    const listEl = doc?.querySelector?.('[data-testid="conversation-list-sidebar"]');
    if (!listEl) return;

    ensureStyle();
    const { workspaces } = wsInfo || extractWorkspacesFromSidebar(doc);
    const byId = new Map(workspaces.map(w => [w.id, w]));
    const byName = new Map(workspaces.map(w => [w.name, w]));

    const defaultPreset = state.config?.defaultPreset || 'pi';
    const expectedIcon = isTermPiPreset(defaultPreset) ? 'pi' : 'terminal';

    const cards = listEl.querySelectorAll?.('[data-project-card="true"]') || [];
    for (const card of cards) {
      if (card.closest?.('[data-agy-empty-workspaces="true"]')) continue;
      const header = card.closest?.('[data-sidebar-section-drop-id]') || card.parentElement || card;
      if (!header) continue;
      const existingBtn = header.querySelector?.(`[${WS_TERM_BTN_ATTR}="true"]`);
      if (existingBtn) {
        const existingSvg = existingBtn.querySelector?.('svg');
        if (existingSvg?.getAttribute?.('data-agy-icon') !== expectedIcon) {
          existingBtn.textContent = '';
          existingBtn.appendChild(createTermSessionIconSvg(defaultPreset, 16, doc));
        }
        continue;
      }

      const rawDropId = header.getAttribute?.('data-sidebar-section-drop-id') || '';
      const rawLabel = card.getAttribute?.('data-project-label') || card.textContent?.trim() || '';
      const ws = byId.get(rawDropId) || byName.get(rawLabel) || { id: rawDropId, name: rawLabel, folderUri: '' };

      const btn = createAgyEl('button', {
        doc,
        type: 'button',
        title: `在 ${ws.name || '工作区'} 中新建 Pi 终端`,
        attrs: {
          [WS_TERM_BTN_ATTR]: 'true',
          'data-testid': 'agy-ws-term-btn',
          'data-project-id': ws.id || '',
          'aria-label': `在 ${ws.name || '工作区'} 中新建 Pi 终端`
        },
        on: {
          click: ev => {
            ev.stopPropagation();
            ev.preventDefault?.();
            void openForWorkspace(ws);
          }
        }
      }, createTermSessionIconSvg(defaultPreset, 16, doc));

      const existingBtns = [...(header.querySelectorAll?.('button') || [])].filter(b => b !== card);
      if (existingBtns.length > 0 && existingBtns[0].parentElement) {
        existingBtns[0].parentElement.insertBefore(btn, existingBtns[0]);
      } else {
        header.appendChild(btn);
      }
    }
  };

  return {
    resolveWorkspaceForNewConversation,
    renderSidebarSessions,
    mountNewConvBar,
    mountWorkspaceButtons,
    clearVirtualShifts,
    clearInlineProjectGroups,
    isApplyingVirtualLayout: () => applyingVirtualLayout,
    containsNode: t => Boolean(
      t && (t === sidebarEl || sidebarEl?.contains?.(t) || t.closest?.(`[${WS_TERM_GROUP_ATTR}]`))
    ),
    dispose() {
      clearVirtualShifts();
      try { sidebarEl?.remove?.(); } catch {}
      sidebarEl = null;
      clearInlineProjectGroups();
      try { newConvBarEl?.remove?.(); } catch {}
      newConvBarEl = null;
      for (const btn of doc?.querySelectorAll?.(`[${WS_TERM_BTN_ATTR}="true"]`) || []) {
        try { btn.remove(); } catch {}
      }
    }
  };
}
