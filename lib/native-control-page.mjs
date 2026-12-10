import {
  AGY_FEATURE_DEFS,
  copyAgyComputedVars,
  copyAgyText,
  createAgyEl,
  createAgySvg,
  ensureAgyStyle,
  extractAgyConversationId,
  removeAgyStyle,
  resolveAgyPageHost
} from './ui-tokens.mjs';
import {
  buildControlPageCss,
  CONTROL_HOST_ATTR,
  CONTROL_NAV_ATTR,
  CONTROL_OPEN_HTML_ATTR,
  CONTROL_PAGE_ATTR,
  CONTROL_STYLE_ATTR,
  CONTROL_STYLE_ID
} from './native-control-page-styles.mjs';
import {
  CP_PROVIDER_LABELS,
  CP_SECTION_DEFS,
  CP_SECTION_GROUPS,
  CP_SECTION_MAP,
  createControlPageSectionRenderers,
  isCpBackgroundSkill,
  isCpInternalSkill,
  normalizeCpSection
} from './native-control-page-sections.mjs';

const CP_ICON_BRAND = [
  ['rect', { x: '3', y: '4', width: '18', height: '16', rx: '3' }],
  ['path', { d: 'M9 4v16' }],
  ['path', { d: 'M13 9h4' }],
  ['path', { d: 'M13 13h4' }]
];

/**
 * Mount an Agy Kit entry in the left sidebar navigation (alongside Automations/Plugins)
 * and render a standalone split-pane Control Panel inside the main content area.
 */
export function createControlPageWidget({
  version = '0.1.0',
  bundleHash = '',
  callBridge,
  onOptionsUpdated,
  onPredictSettingsUpdated,
  onBeforeOpen,
  onOpenTerminalPage,
  onTerminalConfigUpdated = null
} = {}) {
  let disposed = false;
  let navEl = null;
  let pageEl = null;
  let hostEl = null;
  let msgTimer = null;
  let relaunchConfirmTimer = null;
  let relaunchArmed = false;
  let relaunchArmedBtn = null;
  let lastRoutePath = String(globalThis.location?.pathname || '');
  let stateReqSeq = 0;
  let guidesReqSeq = 0;
  let lastKitSignature = '';
  let pollTick = 0;

  let shellRefs = null;

  const state = {
    open: false,
    activeSection: 'overview',
    kitData: null,
    speedData: null,
    speedError: '',
    speedLoading: false,
    speedRange: 'today',
    speedScope: 'all',
    skillsItems: [],
    skillsPendingEnabled: 0,
    skillsLoading: false,
    skillsError: '',
    guidesGenerating: false,
    guidesGenError: '',
    skillsQuery: '',
    skillsSourceFilter: 'all',
    skillsSortByUsage: false,
    showBackgroundSkills: false,
    usageData: null,
    usageLoading: false,
    usageError: '',
    usageRange: 'all',
    usageScope: 'all',
    historyData: null,
    historyLoading: false,
    historyError: '',
    historyScope: 'all',
    historyKind: 'all',
    skillSettings: null,
    skillSettingsLoading: false,
    skillSettingsError: '',
    skillSettingsSaving: false,
    terminalConfig: { defaultPreset: 'pi', customCommand: '', fontSize: 13 },
    terminalConfigSaving: false,
    terminalCustomDraft: null,
    terminalAvailable: true,
    terminalUnavailableReason: '',
    clearApiKeyFlag: false,
    toast: '',
    busyAction: ''
  };

  let styleEl = ensureAgyStyle(
    document,
    CONTROL_STYLE_ATTR,
    buildControlPageCss,
    document.getElementById?.(CONTROL_STYLE_ID) || null
  );
  if (styleEl && !styleEl.id) styleEl.id = CONTROL_STYLE_ID;

  const callHost = async (action, params = {}, timeoutMs) => {
    if (typeof callBridge !== 'function') {
      return { ok: false, error: 'Bridge unavailable' };
    }
    return typeof timeoutMs === 'number'
      ? callBridge(action, params, timeoutMs)
      : callBridge(action, params);
  };

  const setNavActive = active => {
    if (navEl) {
      navEl.setAttribute('aria-current', active ? 'page' : 'false');
    }
  };

  const showToast = (text, sticky = false) => {
    if (msgTimer) {
      clearTimeout(msgTimer);
      msgTimer = null;
    }
    state.toast = text || '';
    const msgEl = shellRefs?.toastEl || pageEl?.querySelector?.('[data-testid="agy-kit-page-msg"]');
    if (msgEl) {
      msgEl.textContent = state.toast;
      msgEl.classList.toggle('agy-cp-hidden', !state.toast);
    }
    if (state.toast && !sticky) {
      msgTimer = setTimeout(() => {
        msgTimer = null;
        state.toast = '';
        const el = shellRefs?.toastEl || pageEl?.querySelector?.('[data-testid="agy-kit-page-msg"]');
        if (el) {
          el.textContent = '';
          el.classList.add('agy-cp-hidden');
        }
      }, 2500);
    }
  };

  const resetRelaunchConfirm = () => {
    relaunchArmed = false;
    relaunchArmedBtn = null;
    if (relaunchConfirmTimer) {
      clearTimeout(relaunchConfirmTimer);
      relaunchConfirmTimer = null;
    }
    for (const btn of pageEl?.querySelectorAll?.('[data-cp-relaunch="true"]') || []) {
      btn.textContent = btn.getAttribute('data-default-label') || '重启调试模式';
      btn.classList.remove('danger');
      if (btn.getAttribute('data-variant') === 'primary') {
        btn.classList.add('primary');
      }
    }
  };

  const buildSwitchRow = ({ id, title, desc = '', isMaster = false, icon, checked, disabled, stateText, onChange }) =>
    createAgyEl('label', { cls: isMaster ? 'agy-cp-row is-master' : 'agy-cp-row', attrs: { for: id } },
      createAgyEl('div', { cls: 'agy-cp-row-main' },
        createAgyEl('span', { cls: 'agy-cp-icon-chip' }, createAgySvg(14, icon, { strokeWidth: 1.8 })),
        createAgyEl('div', { cls: 'agy-cp-row-copy' },
          createAgyEl('div', { cls: 'agy-cp-row-title-line' },
            createAgyEl('span', { cls: 'agy-cp-row-title', text: title }),
            stateText ? createAgyEl('span', { cls: 'agy-cp-mode-tag', text: stateText }) : null
          ),
          desc ? createAgyEl('div', { cls: 'agy-cp-row-desc', text: desc }) : null
        )
      ),
      createAgyEl('span', { cls: 'agy-cp-switch' },
        createAgyEl('input', {
          type: 'checkbox',
          id,
          checked: Boolean(checked),
          disabled: Boolean(disabled),
          attrs: { role: 'switch' },
          on: { change: e => onChange(Boolean(e.target?.checked)) }
        }),
        createAgyEl('span', { cls: 'agy-cp-slider' })
      )
    );

  const getConnectionInfo = () => {
    const data = state.kitData || {};
    const s = data.settings || {};
    const h = data.health || {};
    const masterEnabled = s.enabled !== false;
    const connState = h.connectionState || (h.connected === false ? 'port-missing' : 'connected');
    let badgeKind = 'err';
    let badgeText = '未连接';
    if (connState === 'connected') {
      if (!masterEnabled) {
        badgeKind = 'warn';
        badgeText = `已暂停 (${h.windowCount || 1} 窗口)`;
      } else {
        badgeKind = 'ok';
        badgeText = `运行正常 (${h.windowCount || 1} 窗口)`;
      }
    } else if (connState === 'waiting-window') {
      badgeKind = 'warn';
      badgeText = '等待主窗口';
    } else if (connState === 'port-missing' || connState === 'port-stale') {
      badgeKind = 'err';
      badgeText = '未开启调试端口';
    } else {
      badgeKind = 'err';
      badgeText = '连接异常';
    }
    return { data, s, h, launch: data.launch || {}, update: data.update, masterEnabled, connState, badgeKind, badgeText };
  };

  const getVisibleSkills = () => state.skillsItems.filter(it => !isCpInternalSkill(it));
  const getActionSkills = () => getVisibleSkills().filter(it => !isCpBackgroundSkill(it));

  const copyCommandWithToast = async cmd => {
    const clean = String(cmd || '').trim();
    if (!clean) return;
    const ok = await copyAgyText(clean);
    showToast(ok ? `已复制：${clean}` : '复制失败，请手动选中命令');
  };

  const handleRelaunchClick = async btn => {
    if (!relaunchArmed || relaunchArmedBtn !== btn) {
      relaunchArmed = true;
      relaunchArmedBtn = btn;
      btn.textContent = '再次点击确认重启（当前窗口将关闭）';
      btn.classList.remove('primary');
      btn.classList.add('danger');
      if (relaunchConfirmTimer) clearTimeout(relaunchConfirmTimer);
      relaunchConfirmTimer = setTimeout(resetRelaunchConfirm, 5000);
      return;
    }
    resetRelaunchConfirm();
    state.busyAction = 'relaunch';
    if (state.activeSection === 'overview') renderActiveSection({ preserveScroll: true });
    showToast('正在以调试模式重启 Antigravity…', true);
    try {
      const res = await callHost('kit.relaunch');
      if (res) state.kitData = res;
      if (res?.ok) {
        showToast(res.result?.message || '已触发重启，等待新窗口连接…');
      } else {
        showToast(res?.result?.error || res?.error || '自动重启失败，请使用下方命令手动启动', true);
      }
    } catch (err) {
      showToast(`重启失败: ${err?.message || err}`, true);
    } finally {
      state.busyAction = '';
      if (state.open) {
        renderSidebar();
        renderRecoveryBanner();
        if (state.activeSection === 'overview') renderActiveSection({ preserveScroll: true });
      }
    }
  };

  const runBusyAction = async (busyKey, pendingMsg, fn, formatResult) => {
    state.busyAction = busyKey;
    if (state.activeSection === 'overview') renderActiveSection({ preserveScroll: true });
    showToast(pendingMsg, true);
    try {
      const res = await fn();
      if (res) state.kitData = res;
      showToast(formatResult(res));
    } catch (err) {
      showToast(`失败: ${err?.message || err}`);
    } finally {
      state.busyAction = '';
      if (state.open) {
        renderSidebar();
        renderRecoveryBanner();
        if (state.activeSection === 'overview') renderActiveSection({ preserveScroll: true });
      }
    }
  };

  const getSectionBadge = secId => {
    const { s, masterEnabled } = getConnectionInfo();
    if (secId === 'overview') {
      if (!masterEnabled) return { text: '暂停', tone: 'warn' };
      const enabledCount = AGY_FEATURE_DEFS.filter(d => s[d.key] !== false).length;
      return { text: `${enabledCount}/${AGY_FEATURE_DEFS.length}`, tone: '' };
    }
    if (secId === 'speed') {
      const st = state.speedData?.summary;
      if (!st) return null;
      const tone = st.status === 'fast' ? 'is-ok' : (st.status === 'slow' ? 'is-warn' : (st.status === 'degraded' ? 'is-err' : ''));
      return { text: st.statusLabel || '正常', tone };
    }
    if (secId === 'skills') {
      if (state.skillsPendingEnabled > 0) {
        return { text: `待译 ${state.skillsPendingEnabled}`, tone: 'is-accent' };
      }
      const count = getActionSkills().length;
      return count > 0 || state.skillsItems.length > 0 ? { text: String(count), tone: '' } : null;
    }
    if (secId === 'usage') {
      const uses = state.usageData?.summary?.totalUses;
      return typeof uses === 'number' && uses > 0 ? { text: String(uses), tone: '' } : null;
    }
    if (secId === 'history') {
      const total = state.historyData?.summary?.totalRuns;
      return typeof total === 'number' && total > 0 ? { text: String(total), tone: '' } : null;
    }
    if (secId === 'settings') {
      const p = state.skillSettings?.provider;
      return p ? { text: CP_PROVIDER_LABELS[p] || p, tone: '' } : null;
    }
    return null;
  };

  const handleNavKeyDown = (e, currentId) => {
    const key = e?.key;
    const idx = CP_SECTION_DEFS.findIndex(s => s.id === currentId);
    if (idx < 0) return;
    let nextIdx = -1;
    if (key === 'ArrowDown' || key === 'ArrowRight') nextIdx = (idx + 1) % CP_SECTION_DEFS.length;
    else if (key === 'ArrowUp' || key === 'ArrowLeft') nextIdx = (idx - 1 + CP_SECTION_DEFS.length) % CP_SECTION_DEFS.length;
    else if (key === 'Home') nextIdx = 0;
    else if (key === 'End') nextIdx = CP_SECTION_DEFS.length - 1;
    if (nextIdx < 0) return;
    e.preventDefault?.();
    const targetId = CP_SECTION_DEFS[nextIdx].id;
    setActiveSection(targetId);
    shellRefs?.sidebarNavEl?.querySelector?.(`[data-cp-section="${targetId}"]`)?.focus?.();
  };

  const setActiveSection = (nextSection, { resetScroll = true } = {}) => {
    const target = normalizeCpSection(nextSection);
    const changed = target !== state.activeSection;
    state.activeSection = target;
    if (changed) {
      state.clearApiKeyFlag = false;
      resetRelaunchConfirm();
    }
    renderSidebar();
    renderActiveSection({ preserveScroll: !resetScroll });
    if (resetScroll && shellRefs?.mainBodyEl) {
      shellRefs.mainBodyEl.scrollTop = 0;
    }
    if (target === 'speed' && !state.speedData && !state.speedLoading) void loadSpeedData(false);
    else if (target === 'skills' && !state.skillsItems.length && !state.skillsLoading) void loadSkillsData(false);
    else if (target === 'usage' && !state.usageData && !state.usageLoading) void loadUsageData(false);
    else if (target === 'history' && !state.historyData && !state.historyLoading) void loadHistoryData(false);
    else if (target === 'settings' && !state.skillSettings && !state.skillSettingsLoading) void loadSkillSettingsData();
  };

  function ensureShell() {
    if (shellRefs && pageEl && shellRefs.root === pageEl) return;
    pageEl.textContent = '';

    const dragBar = createAgyEl('div', { cls: 'agy-cp-dragbar' });
    const badgeEl = createAgyEl('div', { cls: 'agy-cp-badge' },
      createAgyEl('span', { cls: 'agy-cp-dot' }),
      createAgyEl('span', { text: '连接中' })
    );
    const sidebarNavEl = createAgyEl('div', {
      cls: 'agy-cp-sidebar-nav',
      attrs: { role: 'tablist', 'aria-orientation': 'vertical', 'data-testid': 'agy-kit-page-nav' }
    });

    const sidebarEl = createAgyEl('aside', { cls: 'agy-cp-sidebar' },
      createAgyEl('div', { cls: 'agy-cp-sidebar-top' },
        createAgyEl('div', { cls: 'agy-cp-sidebar-head' },
          createAgyEl('div', { cls: 'agy-cp-brand' },
            createAgyEl('div', { cls: 'agy-cp-brand-icon' }, createAgySvg(16, CP_ICON_BRAND, { strokeWidth: 1.75 })),
            createAgyEl('div', { cls: 'agy-cp-brand-title' }, 'Agy Kit ', createAgyEl('span', { cls: 'agy-cp-ver', text: `v${version}` }))
          ),
          badgeEl
        ),
        sidebarNavEl
      )
    );

    const mainHeadTitleEl = createAgyEl('h1', { cls: 'agy-cp-main-title' });
    const mainHeadStatusEl = createAgyEl('span', { cls: 'agy-cp-hidden' });
    const headControlsEl = createAgyEl('div', { cls: 'agy-cp-head-controls' });
    const closeBtn = createAgyEl('button', {
      type: 'button',
      cls: 'agy-cp-btn',
      text: '返回',
      attrs: { 'data-testid': 'agy-kit-page-close' },
      on: { click: close }
    });

    const mainHeadEl = createAgyEl('header', { cls: 'agy-cp-main-head' },
      createAgyEl('div', { cls: 'agy-cp-main-title-row' }, mainHeadTitleEl, mainHeadStatusEl),
      createAgyEl('div', { cls: 'agy-cp-main-head-right' }, headControlsEl, closeBtn)
    );

    const toastEl = createAgyEl('div', {
      cls: `agy-cp-toast${state.toast ? '' : ' agy-cp-hidden'}`,
      text: state.toast || '',
      attrs: { 'data-testid': 'agy-kit-page-msg', role: 'status', 'aria-live': 'polite' }
    });

    const recoverySlotEl = createAgyEl('div', { cls: 'agy-cp-recovery-slot agy-cp-hidden' });
    const sectionSlotEl = createAgyEl('div', {
      cls: 'agy-cp-section-slot',
      attrs: { role: 'tabpanel', 'data-cp-panel': state.activeSection }
    });

    const mainBodyEl = createAgyEl('div', { cls: 'agy-cp-main-body' },
      createAgyEl('div', { cls: 'agy-cp-pane' }, recoverySlotEl, sectionSlotEl)
    );

    const mainEl = createAgyEl('main', { cls: 'agy-cp-main' }, mainHeadEl, toastEl, mainBodyEl);
    const shellEl = createAgyEl('div', { cls: 'agy-cp-shell' }, sidebarEl, mainEl);

    pageEl.appendChild(dragBar);
    pageEl.appendChild(shellEl);

    shellRefs = {
      root: pageEl,
      badgeEl,
      sidebarNavEl,
      mainHeadTitleEl,
      mainHeadStatusEl,
      headControlsEl,
      toastEl,
      mainBodyEl,
      recoverySlotEl,
      sectionSlotEl
    };
  }

  function renderSidebar() {
    if (!state.open || !pageEl) return;
    ensureShell();
    const { badgeKind, badgeText } = getConnectionInfo();

    shellRefs.badgeEl.className = `agy-cp-badge ${badgeKind}`;
    shellRefs.badgeEl.textContent = '';
    shellRefs.badgeEl.appendChild(createAgyEl('span', { cls: 'agy-cp-dot' }));
    shellRefs.badgeEl.appendChild(createAgyEl('span', { text: badgeText }));

    const navElInner = shellRefs.sidebarNavEl;
    const activeEl = document.activeElement;
    const focusedSection = (activeEl && activeEl.closest?.('[data-testid="agy-kit-page-nav"]') === navElInner)
      ? (activeEl.getAttribute?.('data-cp-section') || '')
      : '';
    navElInner.textContent = '';
    for (const grpId of CP_SECTION_GROUPS) {
      const items = CP_SECTION_DEFS.filter(sec => sec.group === grpId);
      navElInner.appendChild(createAgyEl('div', { cls: 'agy-cp-nav-group' },
        items.map(sec => {
          const active = state.activeSection === sec.id;
          const badge = getSectionBadge(sec.id);
          return createAgyEl('button', {
            type: 'button',
            cls: `agy-cp-nav-item${active ? ' is-active' : ''}`,
            attrs: {
              role: 'tab',
              'aria-selected': active ? 'true' : 'false',
              tabindex: active ? '0' : '-1',
              'data-cp-section': sec.id
            },
            on: {
              click: () => setActiveSection(sec.id),
              keydown: e => handleNavKeyDown(e, sec.id)
            }
          },
            createAgySvg(15, sec.icon, { strokeWidth: 1.8 }),
            createAgyEl('span', { text: sec.label }),
            badge ? createAgyEl('span', { cls: `agy-cp-nav-pill${badge.tone ? ` ${badge.tone}` : ''}`, text: badge.text }) : null
          );
        })
      ));
    }
    if (focusedSection) {
      navElInner.querySelector?.(`[data-cp-section="${focusedSection}"]`)?.focus?.();
    }
  }

  function renderActiveSection({ preserveScroll = true } = {}) {
    if (!state.open || !pageEl) return;
    ensureShell();

    const bodyEl = shellRefs.mainBodyEl;
    const slot = shellRefs.sectionSlotEl;
    const headControls = shellRefs.headControlsEl;

    const savedScrollTop = preserveScroll ? Number(bodyEl.scrollTop || 0) : 0;
    const prevDiagOpen = state.activeSection === 'overview'
      ? Boolean(slot.querySelector?.('.agy-cp-details.is-diag')?.open)
      : false;
    const prevSpeedDetOpen = state.activeSection === 'speed'
      ? Boolean(slot.querySelector?.('.agy-cp-speed-details')?.open)
      : false;

    const activeEl = document.activeElement;
    const prevSearchFocused = state.activeSection === 'skills'
      && Boolean(activeEl && activeEl.getAttribute?.('data-cp-skill-search') === 'true');
    const prevSelStart = prevSearchFocused && typeof activeEl.selectionStart === 'number' ? activeEl.selectionStart : null;
    const prevSelEnd = prevSearchFocused && typeof activeEl.selectionEnd === 'number' ? activeEl.selectionEnd : null;

    const secDef = CP_SECTION_MAP.get(state.activeSection) || CP_SECTION_DEFS[0];
    shellRefs.mainHeadTitleEl.textContent = secDef.title;
    shellRefs.mainHeadStatusEl.className = 'agy-cp-hidden';
    shellRefs.mainHeadStatusEl.textContent = '';
    shellRefs.mainHeadStatusEl.removeAttribute('data-cp-skills-count');
    headControls.textContent = '';
    slot.setAttribute('data-cp-panel', secDef.id);

    if (secDef.id === 'speed') {
      renderSpeedSection(slot, headControls, prevSpeedDetOpen);
    } else if (secDef.id === 'skills') {
      renderSkillsPane(slot, headControls);
    } else if (secDef.id === 'usage') {
      renderUsagePane(slot, headControls);
    } else if (secDef.id === 'history') {
      renderHistoryPane(slot, headControls);
    } else if (secDef.id === 'settings') {
      renderSettingsPane(slot, headControls);
    } else {
      slot.textContent = '';
      renderOverviewSection(slot, headControls, prevDiagOpen);
    }

    if (prevSearchFocused) {
      const nextSearch = slot.querySelector?.('[data-cp-skill-search="true"]');
      if (nextSearch) {
        nextSearch.focus?.();
        if (prevSelStart !== null && prevSelEnd !== null && typeof nextSearch.setSelectionRange === 'function') {
          try { nextSearch.setSelectionRange(prevSelStart, prevSelEnd); } catch {}
        }
      }
    }
    if (preserveScroll && savedScrollTop > 0) {
      bodyEl.scrollTop = savedScrollTop;
    }
  }

  const loadKitState = async () => {
    const seq = ++stateReqSeq;
    try {
      const res = await callHost('kit.state');
      if (disposed || seq !== stateReqSeq) return;
      if (res && typeof res === 'object') {
        const sig = JSON.stringify(res);
        state.kitData = res;
        if (sig !== lastKitSignature) {
          lastKitSignature = sig;
          if (state.open) {
            renderSidebar();
            renderRecoveryBanner();
            if (state.activeSection === 'overview') {
              renderActiveSection({ preserveScroll: true });
            }
          }
        }
      }
    } catch {}
  };

  const createSectionLoader = ({
    section,
    loadingKey,
    errorKey,
    hasData,
    fallbackError,
    action,
    buildParams,
    isOk = res => Boolean(res?.ok),
    onSuccess,
    captureContext = null
  }) => {
    let reqSeq = 0;
    return async (force = false) => {
      const seq = ++reqSeq;
      const ctx = captureContext ? captureContext() : null;
      state[loadingKey] = true;
      state[errorKey] = '';
      if (state.open && state.activeSection === section && !hasData()) {
        renderActiveSection({ preserveScroll: true });
      }
      const isStale = () => disposed || seq !== reqSeq || Boolean(ctx && ctx.isStale());
      try {
        const cid = extractAgyConversationId(globalThis.location?.pathname || '');
        const res = await callHost(action, buildParams(cid, Boolean(force), ctx));
        if (isStale()) return;
        if (isOk(res)) onSuccess(res);
        else state[errorKey] = res?.error || fallbackError;
      } catch (err) {
        if (isStale()) return;
        state[errorKey] = err?.message || fallbackError;
      } finally {
        if (!disposed && seq === reqSeq) {
          state[loadingKey] = false;
          if (state.open) {
            renderSidebar();
            if (state.activeSection === section) renderActiveSection({ preserveScroll: true });
          }
        }
      }
    };
  };

  const loadSkillsData = createSectionLoader({
    section: 'skills',
    loadingKey: 'skillsLoading',
    errorKey: 'skillsError',
    hasData: () => Boolean(state.skillsItems.length),
    fallbackError: 'Skill 列表加载失败',
    action: 'skills.list',
    buildParams: (cid, force) => ({ conversationId: cid, refresh: force }),
    onSuccess: res => {
      state.skillsItems = Array.isArray(res.items) ? res.items : [];
      state.skillsPendingEnabled = Number(res.stats?.pendingEnabled || 0);
    }
  });

  const runGuidesTranslation = async () => {
    if (state.guidesGenerating) return;
    const cid = extractAgyConversationId(globalThis.location?.pathname || '');
    const seq = ++guidesReqSeq;
    state.guidesGenerating = true;
    state.guidesGenError = '';
    if (state.open && state.activeSection === 'skills') renderActiveSection({ preserveScroll: true });
    try {
      for (let round = 0; round < 20; round += 1) {
        const res = await callHost('guides.generate', {
          conversationId: cid,
          limit: 6
        }, 55000);
        if (disposed || seq !== guidesReqSeq || extractAgyConversationId(globalThis.location?.pathname || '') !== cid) {
          return;
        }
        if (!res?.ok) {
          state.guidesGenError = res?.error || '翻译失败';
          break;
        }
        state.skillsItems = Array.isArray(res.items) ? res.items : state.skillsItems;
        state.skillsPendingEnabled = Number(res.stats?.pendingEnabled || 0);
        if (state.open) {
          renderSidebar();
          if (state.activeSection === 'skills') renderActiveSection({ preserveScroll: true });
        }
        if (!res.remainingPending || res.generatedCount === 0) break;
      }
    } catch (err) {
      if (disposed || seq !== guidesReqSeq || extractAgyConversationId(globalThis.location?.pathname || '') !== cid) {
        return;
      }
      state.guidesGenError = err?.message || '翻译失败';
    } finally {
      if (!disposed && seq === guidesReqSeq) {
        state.guidesGenerating = false;
        if (state.open) {
          renderSidebar();
          if (state.activeSection === 'skills') renderActiveSection({ preserveScroll: true });
        }
      }
    }
  };

  const loadHistoryData = createSectionLoader({
    section: 'history',
    loadingKey: 'historyLoading',
    errorKey: 'historyError',
    hasData: () => Boolean(state.historyData),
    fallbackError: '运行记录加载失败',
    action: 'predict.history.list',
    captureContext: () => {
      const reqScope = state.historyScope;
      const reqKind = state.historyKind;
      return {
        reqScope,
        reqKind,
        isStale: () => reqScope !== state.historyScope || reqKind !== state.historyKind
      };
    },
    buildParams: (cid, _force, ctx) => ({
      conversationId: cid,
      scope: ctx.reqScope,
      kind: ctx.reqKind,
      range: 'all',
      limit: 60
    }),
    onSuccess: res => {
      state.historyData = res;
    }
  });

  const loadUsageData = createSectionLoader({
    section: 'usage',
    loadingKey: 'usageLoading',
    errorKey: 'usageError',
    hasData: () => Boolean(state.usageData),
    fallbackError: '使用统计加载失败',
    action: 'usage.stats',
    captureContext: () => {
      const reqScope = state.usageScope;
      const reqRange = state.usageRange;
      return {
        reqScope,
        reqRange,
        isStale: () => reqScope !== state.usageScope || reqRange !== state.usageRange
      };
    },
    buildParams: (cid, force, ctx) => ({
      conversationId: cid,
      range: ctx.reqRange,
      scope: ctx.reqScope,
      force
    }),
    onSuccess: res => {
      state.usageData = res;
    }
  });

  const loadSkillSettingsData = createSectionLoader({
    section: 'settings',
    loadingKey: 'skillSettingsLoading',
    errorKey: 'skillSettingsError',
    hasData: () => Boolean(state.skillSettings),
    fallbackError: '模型设置加载失败',
    action: 'predict.status',
    buildParams: cid => ({ conversationId: cid }),
    isOk: res => Boolean(res?.ok && res.settings),
    onSuccess: res => {
      state.skillSettings = res.settings;
    }
  });

  const loadTerminalConfigData = async () => {
    try {
      const res = await callHost('terminal.config.get');
      if (disposed) return;
      if (res?.ok && res.config) {
        state.terminalConfig = res.config;
        state.terminalAvailable = res.available !== false;
        state.terminalUnavailableReason = typeof res.unavailableReason === 'string' ? res.unavailableReason : '';
        if (state.terminalCustomDraft === null) {
          state.terminalCustomDraft = res.config.customCommand || '';
        }
        if (state.open && state.activeSection === 'overview') {
          renderActiveSection({ preserveScroll: true });
        }
      }
    } catch {}
  };

  const saveTerminalConfig = async patch => {
    state.terminalConfigSaving = true;
    try {
      const res = await callHost('terminal.config.set', patch);
      if (disposed) return;
      if (res?.ok && res.config) {
        state.terminalConfig = res.config;
        state.terminalAvailable = res.available !== false;
        state.terminalUnavailableReason = typeof res.unavailableReason === 'string' ? res.unavailableReason : '';
        state.terminalCustomDraft = res.config.customCommand || '';
        try { onTerminalConfigUpdated?.(res.config); } catch {}
        showToast('终端配置已保存');
      } else {
        showToast(res?.error || '终端配置保存失败');
      }
    } catch (err) {
      showToast(`终端配置保存失败: ${err?.message || err}`);
    } finally {
      state.terminalConfigSaving = false;
      if (state.open && state.activeSection === 'overview') {
        renderActiveSection({ preserveScroll: true });
      }
    }
  };

  const loadSpeedData = createSectionLoader({
    section: 'speed',
    loadingKey: 'speedLoading',
    errorKey: 'speedError',
    hasData: () => Boolean(state.speedData),
    fallbackError: '获取失败',
    action: 'speed.stats',
    captureContext: () => ({ reqScope: state.speedScope, reqRange: state.speedRange, isStale: () => false }),
    buildParams: (cid, force, ctx) => ({
      range: ctx.reqRange,
      scope: ctx.reqScope,
      conversationId: cid,
      fallbackLatest: ctx.reqScope === 'current',
      force
    }),
    onSuccess: res => {
      state.speedData = res;
    }
  });

  const updateSettings = async patch => {
    showToast('保存中…', true);
    try {
      const res = await callHost('kit.settings.set', patch);
      if (disposed) return;
      if (res?.ok) {
        state.kitData = res;
        if (res.settings && typeof onOptionsUpdated === 'function') {
          onOptionsUpdated(res.settings);
        }
        showToast('已即时生效');
      } else {
        showToast(res?.error || '保存失败');
      }
    } catch (err) {
      showToast(`保存失败: ${err?.message || err}`);
    } finally {
      if (state.open) {
        renderSidebar();
        renderRecoveryBanner();
        if (state.activeSection === 'overview') renderActiveSection({ preserveScroll: true });
      }
    }
  };

  const {
    renderRecoveryBanner,
    renderOverviewSection,
    renderSpeedSection,
    renderSkillsPane,
    renderUsagePane,
    renderHistoryPane,
    renderSettingsPane
  } = createControlPageSectionRenderers({
    state,
    bundleHash,
    isDisposed: () => disposed,
    getShellRefs: () => shellRefs,
    getConnectionInfo,
    getVisibleSkills,
    getActionSkills,
    buildSwitchRow,
    showToast,
    copyCommandWithToast,
    handleRelaunchClick,
    runBusyAction,
    callHost,
    updateSettings,
    saveTerminalConfig,
    renderActiveSection,
    renderSidebar,
    loadSpeedData,
    loadSkillsData,
    runGuidesTranslation,
    loadUsageData,
    loadHistoryData,
    loadSkillSettingsData,
    onOpenTerminalPage,
    onPredictSettingsUpdated
  });

  const close = () => {
    if (!state.open && !pageEl) return;
    state.open = false;
    state.clearApiKeyFlag = false;
    resetRelaunchConfirm();
    document.documentElement?.removeAttribute?.(CONTROL_OPEN_HTML_ATTR);
    if (pageEl) {
      pageEl.remove();
      pageEl = null;
    }
    shellRefs = null;
    if (hostEl) {
      hostEl.removeAttribute?.(CONTROL_HOST_ATTR);
      hostEl = null;
    }
    setNavActive(false);
  };

  const open = (opts = {}) => {
    if (disposed) return;
    try { onBeforeOpen?.(); } catch {}
    lastRoutePath = String(globalThis.location?.pathname || '');
    const { host, fixed } = resolveAgyPageHost(document);
    if (!host) return;
    if (hostEl && hostEl !== host) {
      hostEl.removeAttribute?.(CONTROL_HOST_ATTR);
      pageEl?.remove?.();
      pageEl = null;
      shellRefs = null;
    }
    hostEl = host;
    if (!fixed) {
      hostEl.setAttribute(CONTROL_HOST_ATTR, 'true');
    }
    if (!pageEl || !pageEl.isConnected) {
      pageEl = document.createElement('div');
      pageEl.setAttribute(CONTROL_PAGE_ATTR, 'true');
      pageEl.setAttribute('data-testid', 'agy-kit-control-page');
      pageEl.setAttribute('data-browser-occluder', 'true');
      pageEl.setAttribute('role', 'region');
      pageEl.setAttribute('aria-label', 'Agy Kit 控制面板');
      if (fixed) pageEl.setAttribute('data-fixed', 'true');
      hostEl.appendChild(pageEl);
      shellRefs = null;
    }
    if (opts && typeof opts.section === 'string' && opts.section.trim()) {
      state.activeSection = normalizeCpSection(opts.section);
    }
    state.open = true;
    document.documentElement?.setAttribute?.(CONTROL_OPEN_HTML_ATTR, 'true');
    setNavActive(true);
    ensureShell();
    renderSidebar();
    renderRecoveryBanner();
    renderActiveSection({ preserveScroll: false });
    if (shellRefs?.mainBodyEl) shellRefs.mainBodyEl.scrollTop = 0;
    void loadKitState();
    void loadSpeedData(false);
    void loadSkillsData(false);
    void loadUsageData(false);
    void loadHistoryData(false);
    void loadSkillSettingsData();
    void loadTerminalConfigData();
  };

  const mountNav = () => {
    if (disposed) return;
    const navRoot = document.querySelector?.('[data-testid="sidebar-navigation-items"]')
      || document.querySelector?.('[role="navigation"]');
    if (!navRoot) return;

    const existing = navRoot.querySelector?.(`[${CONTROL_NAV_ATTR}="true"]`);
    if (existing) {
      navEl = existing;
      setNavActive(state.open);
      return;
    }

    const btn = createAgyEl('button', {
      type: 'button',
      title: 'Agy Kit 控制面板',
      attrs: { [CONTROL_NAV_ATTR]: 'true', 'data-testid': 'agy-kit-nav-item', 'aria-current': state.open ? 'page' : 'false' },
      on: { click: e => { e.stopPropagation(); open(); } }
    },
      createAgySvg(16, CP_ICON_BRAND, { strokeWidth: 1.75 }),
      createAgyEl('span', { cls: 'truncate', text: 'Agy Kit' })
    );

    const anchorLink = navRoot.querySelector?.('a[href="/plugins"]')
      || navRoot.querySelector?.('a[href="/customizations"]')
      || navRoot.querySelector?.('a[href="/automations"]')
      || navRoot.querySelector?.('[data-testid="plugins-button"]')
      || navRoot.querySelector?.('[data-testid="automations-button"]');
    if (anchorLink) {
      copyAgyComputedVars(anchorLink, btn, [
        ['--agy-nav-h', 'height'],
        ['--agy-nav-pt', 'paddingTop'],
        ['--agy-nav-pb', 'paddingBottom'],
        ['--agy-nav-pl', 'paddingLeft'],
        ['--agy-nav-pr', 'paddingRight'],
        ['--agy-nav-radius', 'borderRadius'],
        ['--agy-nav-fs', 'fontSize'],
        ['--agy-nav-fw', 'fontWeight'],
        ['--agy-nav-lh', 'lineHeight']
      ]);
    }

    let parent = navRoot;
    let afterNode = null;
    if (anchorLink?.parentElement) {
      const siblingControls = anchorLink.parentElement.querySelectorAll?.('a, button')?.length || 0;
      if (siblingControls > 1) {
        parent = anchorLink.parentElement;
        afterNode = anchorLink;
      } else {
        let row = anchorLink;
        while (
          row.parentElement &&
          row.parentElement !== navRoot &&
          (row.parentElement.querySelectorAll?.('a, button')?.length || 0) <= 1
        ) {
          row = row.parentElement;
        }
        if (row.parentElement) {
          parent = row.parentElement;
          afterNode = row;
        }
      }
    }
    if (afterNode) {
      parent.insertBefore(btn, afterNode.nextSibling);
    } else {
      parent.appendChild(btn);
    }
    navEl = btn;
  };

  let mountTimer = null;
  const scheduleMount = (delayMs = 60) => {
    if (disposed || mountTimer) return;
    mountTimer = setTimeout(() => {
      mountTimer = null;
      mountNav();
    }, delayMs);
  };

  const observer = typeof MutationObserver === 'function' && document.body
    ? new MutationObserver(() => {
        if (disposed) return;
        if (!navEl || !navEl.isConnected) {
          scheduleMount(60);
        }
        if (state.open && (!pageEl || !pageEl.isConnected)) {
          open();
        }
      })
    : null;
  if (document.body) {
    observer?.observe?.(document.body, { childList: true, subtree: true });
  }

  const onDocClick = e => {
    if (!state.open) return;
    const target = e.target;
    if (target?.closest?.(`[${CONTROL_NAV_ATTR}="true"]`) || target?.closest?.(`[${CONTROL_PAGE_ATTR}="true"]`)) return;
    if (target?.closest?.('[role="navigation"]')) {
      close();
    }
  };

  const onKeyDown = e => {
    if (e.key !== 'Escape' || !state.open) return;
    const t = e.target;
    const tag = String(t?.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t?.isContentEditable) return;
    close();
  };

  const onRouteChange = nextPath => {
    const clean = String(nextPath || '');
    if (clean === lastRoutePath) return;
    if (extractAgyConversationId(clean) !== extractAgyConversationId(lastRoutePath)) {
      guidesReqSeq += 1;
      state.guidesGenerating = false;
    }
    lastRoutePath = clean;
    if (state.open) close();
  };

  document.addEventListener?.('click', onDocClick, true);
  document.addEventListener?.('keydown', onKeyDown, true);

  const pollTimer = setInterval(() => {
    if (disposed) return;
    mountNav();
    if (state.open && document.visibilityState === 'visible') {
      pollTick += 1;
      void loadKitState();
      if (pollTick % 3 === 0) {
        void loadSpeedData(false);
        if (state.activeSection === 'usage') void loadUsageData(false);
        if (state.activeSection === 'history') void loadHistoryData(false);
      }
    }
  }, 5000);

  mountNav();
  try {
    const hot = globalThis.__agyControlPageHotState;
    if (hot && typeof hot === 'object' && Date.now() - Number(hot.savedAt || 0) < 5000) {
      delete globalThis.__agyControlPageHotState;
      const restoredSec = hot.activeSection || hot.skillsTab;
      if (restoredSec) state.activeSection = normalizeCpSection(restoredSec);
      if (hot.open) open();
    }
  } catch {}

  return {
    version,
    bundleHash,
    open,
    close,
    sync() {
      mountNav();
    },
    onRouteChange,
    status() {
      return {
        healthy: !disposed,
        navMounted: Boolean(navEl && navEl.isConnected),
        open: state.open,
        activeSection: state.activeSection
      };
    },
    dispose({ preserveHotState = true } = {}) {
      if (disposed) return;
      disposed = true;
      observer?.disconnect?.();
      if (mountTimer) {
        clearTimeout(mountTimer);
        mountTimer = null;
      }
      if (msgTimer) {
        clearTimeout(msgTimer);
        msgTimer = null;
      }
      if (relaunchConfirmTimer) {
        clearTimeout(relaunchConfirmTimer);
        relaunchConfirmTimer = null;
      }
      clearInterval(pollTimer);
      document.removeEventListener?.('click', onDocClick, true);
      document.removeEventListener?.('keydown', onKeyDown, true);
      try {
        if (preserveHotState) {
          globalThis.__agyControlPageHotState = {
            open: state.open,
            activeSection: state.activeSection,
            savedAt: Date.now()
          };
        } else {
          delete globalThis.__agyControlPageHotState;
        }
      } catch {}
      close();
      navEl?.remove?.();
      navEl = null;
      for (const el of document.querySelectorAll?.(`[${CONTROL_NAV_ATTR}="true"]`) || []) {
        el.remove();
      }
      styleEl = removeAgyStyle(document, CONTROL_STYLE_ATTR, styleEl);
    }
  };
}
