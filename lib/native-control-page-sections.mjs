import {
  AGY_FEATURE_DEFS,
  copyAgyText,
  createAgyEl,
  createAgySvg,
  formatAgyDateTime,
  formatAgyDuration,
  formatAgyTps
} from './ui-tokens.mjs';

const CP_SKILL_SOURCE_LABELS = {
  all: '全部',
  workspace: '工作区',
  global: '全局',
  plugin: '插件',
  builtin: '内置'
};

export const CP_PROVIDER_LABELS = {
  auto: '自动',
  antigravity: '内置',
  gemini: 'Gemini',
  openai: 'OpenAI'
};

const CP_HISTORY_KIND_LABELS = {
  all: '全部',
  predict: '预测',
  context_eval: '评估',
  handoff: '交接',
  guides: '说明书'
};

export const CP_SECTION_GROUPS = ['control', 'copilot'];

export const CP_SECTION_DEFS = [
  {
    id: 'overview',
    group: 'control',
    label: '功能与维护',
    title: '功能与维护',
    icon: [
      ['rect', { x: '3', y: '3', width: '7', height: '7', rx: '1.5' }],
      ['rect', { x: '14', y: '3', width: '7', height: '7', rx: '1.5' }],
      ['rect', { x: '3', y: '14', width: '7', height: '7', rx: '1.5' }],
      ['rect', { x: '14', y: '14', width: '7', height: '7', rx: '1.5' }]
    ]
  },
  {
    id: 'speed',
    group: 'control',
    label: '运行速度',
    title: '运行速度',
    icon: [
      ['path', { d: 'M12 14l4-4' }],
      ['path', { d: 'M3.34 19a10 10 0 1 1 17.32 0' }]
    ]
  },
  {
    id: 'skills',
    group: 'copilot',
    label: 'Skill 指南',
    title: 'Skill 指南',
    icon: [
      ['path', { d: 'M12 3l2.2 5.2L19.5 10.5l-5.3 2.3L12 18l-2.2-5.2L4.5 10.5l5.3-2.3L12 3z' }],
      ['circle', { cx: '18.5', cy: '18.5', r: '1.5' }]
    ]
  },
  {
    id: 'usage',
    group: 'copilot',
    label: '使用统计',
    title: '使用统计',
    icon: [
      ['path', { d: 'M4 20V10' }],
      ['path', { d: 'M10 20V4' }],
      ['path', { d: 'M16 20v-7' }],
      ['path', { d: 'M22 20v-4' }]
    ]
  },
  {
    id: 'history',
    group: 'copilot',
    label: '运行记录',
    title: '运行记录',
    icon: [
      ['circle', { cx: '12', cy: '12', r: '9' }],
      ['path', { d: 'M12 7v5l3 2' }]
    ]
  },
  {
    id: 'settings',
    group: 'copilot',
    label: '模型设置',
    title: '模型设置',
    icon: [
      ['circle', { cx: '12', cy: '12', r: '3' }],
      ['path', { d: 'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.78 1 1.43 1.07H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z' }]
    ]
  }
];

export const CP_SECTION_MAP = new Map(CP_SECTION_DEFS.map(sec => [sec.id, sec]));

export function normalizeCpSection(sec) {
  const clean = String(sec || '').trim();
  if (clean === 'list') return 'skills';
  return CP_SECTION_MAP.has(clean) ? clean : 'overview';
}

function formatCpTokens(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n >= 1000000) return `${(n / 1000000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(Math.round(n));
}

function formatCpRelTime(iso) {
  const ts = Date.parse(iso || '');
  if (!ts) return '';
  const diffMin = Math.floor((Date.now() - ts) / 60000);
  if (diffMin < 1) return '刚刚';
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} 小时前`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay} 天前`;
  const d = new Date(ts);
  return `${d.getMonth() + 1}-${d.getDate()}`;
}

export function isCpInternalSkill(item) {
  return Boolean(item && item.internalOnly);
}

export function isCpBackgroundSkill(item) {
  return Boolean(item && (item.copilotRole === 'background' || item.triggerMode === 'auto'));
}

function makeCpSearchIcon() {
  return createAgySvg(13, [
    ['circle', { cx: '7', cy: '7', r: '4.5' }],
    ['path', { d: 'M10.5 10.5L13.5 13.5' }]
  ], { viewBox: '0 0 16 16', strokeWidth: 1.5 });
}

function makeCpCloseIcon() {
  return createAgySvg(13, [
    'M18 6 6 18',
    'M6 6l12 12'
  ], { strokeWidth: 1.9 });
}

function makeCpField(labelText, inputEl) {
  return createAgyEl('div', { cls: 'agy-cp-field' },
    createAgyEl('label', { text: labelText }),
    inputEl
  );
}

function makeCpSelect(options, value, attrs = null, onChange = null) {
  const sel = createAgyEl('select', { attrs, on: onChange ? { change: onChange } : null },
    options.map(([val, txt]) => createAgyEl('option', { value: val, text: txt }))
  );
  sel.value = value;
  return sel;
}

function makeCpRefreshBtn(title, attr, onClick) {
  return createAgyEl('button', {
    type: 'button',
    cls: 'agy-cp-icon-btn',
    title,
    text: '↻',
    attrs: { [attr]: 'true', 'aria-label': title },
    on: { click: onClick }
  });
}

function makeCpSegmented(items, { attr, isActive, onSelect }) {
  return createAgyEl('div', { cls: 'agy-cp-seg' },
    items.map(item => {
      const val = Array.isArray(item) ? item[0] : item.id;
      const label = Array.isArray(item) ? item[1] : item.label;
      return createAgyEl('button', {
        type: 'button',
        cls: `agy-cp-seg-btn${isActive(item) ? ' is-active' : ''}`,
        attrs: { [attr]: val },
        text: label,
        on: { click: () => onSelect(item) }
      });
    })
  );
}

function renderCpKpis(cls, items) {
  return createAgyEl('div', { cls },
    items.map(([lbl, val, sub]) => createAgyEl('div', { cls: 'agy-cp-kpi' },
      createAgyEl('div', { cls: 'agy-cp-kpi-lbl', text: lbl }),
      createAgyEl('div', { cls: 'agy-cp-kpi-val', text: String(val) }),
      sub !== undefined && sub !== null ? createAgyEl('div', { cls: 'agy-cp-kpi-sub', text: sub }) : null
    ))
  );
}

function renderCpSectionState(container, { loading, error, hasData, onRetry = null, showErrorWithData = false }) {
  if (loading && !hasData) {
    container.appendChild(createAgyEl('div', { cls: 'agy-cp-card' },
      createAgyEl('div', { cls: 'agy-cp-empty', text: '加载中…' })
    ));
    return true;
  }
  if (error && (showErrorWithData || !hasData)) {
    container.appendChild(onRetry
      ? createAgyEl('div', { cls: 'agy-cp-banner is-err' },
          createAgyEl('span', { text: error }),
          createAgyEl('button', { type: 'button', cls: 'agy-cp-btn', text: '重试', on: { click: onRetry } })
        )
      : createAgyEl('div', { cls: 'agy-cp-card' },
          createAgyEl('div', { cls: 'agy-cp-empty', text: `加载失败：${error}` })
        )
    );
    return true;
  }
  return false;
}

const CP_ICON_MASTER = [
  ['path', { d: 'M12 2v10' }],
  ['path', { d: 'M18.4 6.6a9 9 0 1 1-12.77.04' }]
];

const CP_ICON_WARN = [
  ['path', { d: 'M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z' }],
  ['path', { d: 'M12 9v4' }],
  ['path', { d: 'M12 17h.01' }]
];

/**
 * Create the section renderers for the Control Panel split-pane content area.
 */
export function createControlPageSectionRenderers({
  state,
  bundleHash,
  isDisposed,
  getShellRefs,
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
}) {
  let lastOpenedError = '';

  function reuseSectionContainer(slot, testId, cls = 'agy-cp-col') {
    let el = null;
    for (const child of slot.children || []) {
      if (child.getAttribute?.('data-testid') === testId) {
        el = child;
        break;
      }
    }
    if (!el) {
      slot.textContent = '';
      el = createAgyEl('div', { cls, attrs: { 'data-testid': testId } });
      slot.appendChild(el);
    } else {
      el.textContent = '';
      el.className = cls;
    }
    return el;
  }

  function renderRecoveryBanner() {
    const shellRefs = getShellRefs();
    if (!state.open || !shellRefs) return;
    const { connState, launch } = getConnectionInfo();
    const slot = shellRefs.recoverySlotEl;
    slot.textContent = '';
    if (connState !== 'port-missing' && connState !== 'port-stale') {
      slot.classList.add('agy-cp-hidden');
      return;
    }
    slot.classList.remove('agy-cp-hidden');
    const cmdStr = launch.manualCommand || 'open -a Antigravity --args --remote-debugging-port=0';
    slot.appendChild(createAgyEl('section', { cls: 'agy-cp-card is-warn', attrs: { 'data-testid': 'agy-kit-page-recovery' } },
      createAgyEl('div', { style: { display: 'flex', alignItems: 'center', gap: '7px', fontWeight: '600', color: 'var(--agy-warn)' } },
        createAgySvg(15, CP_ICON_WARN, { strokeWidth: 1.9 }),
        createAgyEl('span', { text: '未开启调试端口' })
      ),
      launch.canRelaunch
        ? createAgyEl('div', { cls: 'agy-cp-actions' },
            createAgyEl('button', {
              type: 'button',
              cls: 'agy-cp-btn primary',
              text: '重启调试模式',
              disabled: Boolean(launch.relaunchInProgress || state.busyAction === 'relaunch'),
              attrs: { 'data-cp-relaunch': 'true', 'data-variant': 'primary', 'data-default-label': '重启调试模式' },
              on: { click: e => { void handleRelaunchClick(e.currentTarget || e.target); } }
            })
          )
        : null,
      createAgyEl('div', { cls: 'agy-cp-cmd-box' },
        createAgyEl('code', { cls: 'agy-cp-cmd-text', text: cmdStr }),
        createAgyEl('button', {
          type: 'button',
          cls: 'agy-cp-btn',
          text: '复制',
          on: { click: async () => { showToast((await copyAgyText(cmdStr)) ? '已复制启动命令' : '请手动复制命令'); } }
        })
      )
    ));
  }

  function renderOverviewSection(slot, _headControls, prevDiagOpen) {
    const { s, h, launch, update: u, masterEnabled, connState } = getConnectionInfo();
    const fs = masterEnabled && h.featureStates ? h.featureStates : null;

    const settingsCard = createAgyEl('section', { cls: 'agy-cp-card is-settings' },
      buildSwitchRow({
        id: 'agy-cp-opt-enabled',
        title: '启用 Agy Kit',
        desc: '关闭后立即恢复原生界面',
        isMaster: true,
        icon: CP_ICON_MASTER,
        checked: masterEnabled,
        disabled: false,
        onChange: val => { void updateSettings({ enabled: val }); }
      }),
      createAgyEl('div', { cls: `agy-cp-feature-list${masterEnabled ? '' : ' is-disabled'}` },
        AGY_FEATURE_DEFS.map(def => {
          const modeVal = fs?.[def.stateKey];
          return buildSwitchRow({
            id: `agy-cp-opt-${def.key}`,
            title: def.title,
            desc: def.desc,
            icon: def.icon,
            checked: s[def.key] !== false,
            disabled: !masterEnabled,
            stateText: modeVal ? def.stateLabels[modeVal] || '' : '',
            onChange: val => { void updateSettings({ [def.key]: val }); }
          });
        })
      )
    );

    const actions = createAgyEl('div', { cls: 'agy-cp-actions' },
      createAgyEl('button', {
        type: 'button',
        cls: 'agy-cp-btn',
        text: '重新注入',
        disabled: state.busyAction === 'reinject',
        attrs: { 'data-testid': 'agy-kit-page-reinject' },
        on: { click: () => { void runBusyAction('reinject', '正在重新注入…', () => callHost('kit.reinject'), r => (r?.ok ? '已重新注入所有主窗口' : (r?.error || '重新注入失败'))); } }
      }),
      createAgyEl('button', {
        type: 'button',
        cls: 'agy-cp-btn',
        text: '检查更新',
        disabled: state.busyAction === 'check' || state.busyAction === 'apply',
        attrs: { 'data-testid': 'agy-kit-page-check-update' },
        on: { click: () => { void runBusyAction('check', '正在检查更新…', () => callHost('kit.update.check'), r => r?.update?.message || '检查完成'); } }
      }),
      u && u.hasUpdate && u.canUpdate
        ? createAgyEl('button', {
            type: 'button',
            cls: 'agy-cp-btn primary',
            text: '立即更新',
            disabled: state.busyAction === 'apply',
            attrs: { 'data-testid': 'agy-kit-page-apply-update' },
            on: { click: () => { void runBusyAction('apply', '正在拉取更新…', () => callHost('kit.update.apply'), r => r?.update?.message || (r?.ok ? '更新完成' : '更新失败')); } }
          })
        : null,
      launch.canRelaunch && connState === 'connected'
        ? createAgyEl('button', {
            type: 'button',
            cls: 'agy-cp-btn',
            text: '重启调试端口',
            disabled: Boolean(launch.relaunchInProgress || state.busyAction === 'relaunch'),
            attrs: { 'data-cp-relaunch': 'true', 'data-default-label': '重启调试端口' },
            on: { click: e => { void handleRelaunchClick(e.currentTarget || e.target); } }
          })
        : null
    );

    const updateBox = u && (u.message || (u.commits && u.commits.length))
      ? createAgyEl('div', { cls: `agy-cp-update-box${u.hasUpdate ? ' has-update' : ''}` },
          u.message ? createAgyEl('div', { text: u.message, style: { fontSize: '12px', fontWeight: '500' } }) : null,
          Array.isArray(u.commits) && u.commits.length
            ? createAgyEl('ul', { cls: 'agy-cp-commit-list' },
                u.commits.slice(0, 3).map(c => createAgyEl('li', { cls: 'agy-cp-commit-item' },
                  createAgyEl('code', { cls: 'agy-cp-commit-sha', text: c.sha || '' }),
                  createAgyEl('span', { cls: 'agy-cp-commit-subj', text: c.subject || '' })
                ))
              )
            : null
        )
      : null;

    const actCard = createAgyEl('section', { cls: 'agy-cp-card' },
      createAgyEl('div', { cls: 'agy-cp-card-head' }, createAgyEl('span', { cls: 'agy-cp-card-title', text: '维护' })),
      actions,
      updateBox
    );

    const errText = h.lastError || '';
    const metaParts = [];
    if (h.debugPort) metaParts.push(`CDP :${h.debugPort}`);
    if (h.bundleHash || bundleHash) metaParts.push(String(h.bundleHash || bundleHash).slice(0, 8));

    const diagItems = [];
    if (Array.isArray(h.windows) && h.windows.length) {
      diagItems.push(createAgyEl('div', { text: `窗口: ${h.windows.map(w => w.title || w.id).join(', ')}` }));
    }
    if (h.featureStates || h.domChecks) {
      const f = h.featureStates;
      const pills = [];
      if (f) {
        for (const def of AGY_FEATURE_DEFS) {
          const val = f[def.stateKey] || def.fallback;
          pills.push([`${def.diag}: ${val}`, def.okModes.includes(val)]);
        }
      }
      if (h.domChecks) {
        for (const [k, v] of Object.entries(h.domChecks)) {
          pills.push([k, Boolean(v)]);
        }
      }
      diagItems.push(createAgyEl('div', { cls: 'agy-cp-pills' },
        pills.map(([txt, ok]) => createAgyEl('span', { cls: ok ? 'agy-cp-pill ok' : 'agy-cp-pill', text: txt }))
      ));
    }
    let diagOpen = Boolean(prevDiagOpen);
    if (errText) {
      diagItems.push(createAgyEl('div', { cls: 'agy-cp-diag-error', text: `状态提示: ${errText}` }));
      if (lastOpenedError !== errText) {
        lastOpenedError = errText;
        diagOpen = true;
      }
    } else {
      lastOpenedError = '';
    }
    if (!diagItems.length) {
      diagItems.push(createAgyEl('div', { text: '暂无诊断详情' }));
    }

    const diag = createAgyEl('details', { cls: `agy-cp-details is-diag${errText ? ' has-error' : ''}` },
      createAgyEl('summary', null,
        createAgyEl('span', { text: '运行诊断' }),
        createAgyEl('span', {
          text: metaParts.length ? metaParts.join(' · ') : '未连接',
          style: { fontFamily: 'var(--agy-font-mono)', fontSize: '11px', color: 'var(--agy-muted)' }
        })
      ),
      createAgyEl('div', { cls: 'agy-cp-details-body agy-cp-diag-body' }, diagItems)
    );
    if (diagOpen) diag.open = true;

    const tc = state.terminalConfig || { defaultPreset: 'pi', customCommand: '', fontSize: 13 };
    const draftCmd = state.terminalCustomDraft !== null ? state.terminalCustomDraft : (tc.customCommand || '');
    const customCmdInput = createAgyEl('input', {
      type: 'text',
      value: draftCmd,
      placeholder: '自定义启动命令（如 pi --resume）',
      attrs: { 'data-testid': 'agy-cp-term-custom' },
      on: {
        input: () => {
          state.terminalCustomDraft = customCmdInput.value;
        }
      }
    });
    const presetSel = makeCpSelect([
      ['pi', 'Pi 编程助手 (pi)'],
      ['shell', '系统 Shell'],
      ['custom', '自定义命令']
    ], tc.defaultPreset || 'pi', { 'data-testid': 'agy-cp-term-preset' }, () => {
      void saveTerminalConfig({
        defaultPreset: presetSel.value,
        fontSize: Number(fontSel.value),
        customCommand: customCmdInput.value
      });
    });
    const fontSel = makeCpSelect([
      ['12', '12 px'],
      ['13', '13 px'],
      ['14', '14 px'],
      ['15', '15 px']
    ], String(tc.fontSize || 13), { 'data-testid': 'agy-cp-term-font' }, () => {
      void saveTerminalConfig({
        defaultPreset: presetSel.value,
        fontSize: Number(fontSel.value),
        customCommand: customCmdInput.value
      });
    });
    const canOpenTerminal = typeof onOpenTerminalPage === 'function' && masterEnabled && s.terminalConversations !== false && state.terminalAvailable;
    const termCard = createAgyEl('section', { cls: 'agy-cp-card' },
      createAgyEl('div', { cls: 'agy-cp-card-head' },
        createAgyEl('span', { cls: 'agy-cp-card-title', text: 'Pi 终端配置' }),
        canOpenTerminal
          ? createAgyEl('button', {
              type: 'button',
              cls: 'agy-cp-btn',
              text: '打开终端页',
              attrs: { 'data-testid': 'agy-cp-open-terminal' },
              on: { click: () => { onOpenTerminalPage(); } }
            })
          : null
      ),
      !state.terminalAvailable && state.terminalUnavailableReason
        ? createAgyEl('div', { text: state.terminalUnavailableReason, style: { fontSize: '12px', color: 'var(--agy-warn)' } })
        : null,
      createAgyEl('div', { cls: 'agy-cp-form-grid' },
        makeCpField('默认启动模式', presetSel),
        makeCpField('字体大小', fontSel)
      ),
      makeCpField('自定义命令', customCmdInput),
      createAgyEl('div', { cls: 'agy-cp-actions' },
        createAgyEl('button', {
          type: 'button',
          cls: 'agy-cp-btn',
          text: state.terminalConfigSaving ? '保存中…' : '保存终端设置',
          disabled: state.terminalConfigSaving,
          attrs: { 'data-testid': 'agy-cp-term-save' },
          on: {
            click: () => {
              void saveTerminalConfig({
                defaultPreset: presetSel.value,
                fontSize: Number(fontSel.value),
                customCommand: customCmdInput.value
              });
            }
          }
        })
      )
    );

    slot.appendChild(createAgyEl('div', { cls: 'agy-cp-overview-grid' },
      createAgyEl('div', { cls: 'agy-cp-col' }, settingsCard),
      createAgyEl('div', { cls: 'agy-cp-col' }, actCard, termCard, diag)
    ));
  }

  function renderSpeedSection(slot, headControls, prevSpeedDetOpen) {
    const shellRefs = getShellRefs();
    if (state.speedData?.summary) {
      shellRefs.mainHeadStatusEl.className = `agy-cp-speed-status status-${state.speedData.summary.status || 'idle'}`;
      shellRefs.mainHeadStatusEl.textContent = state.speedData.summary.statusLabel || '正常';
    }

    headControls.appendChild(makeCpSegmented(
      [
        { id: 'today', range: 'today', scope: 'all', label: '今天' },
        { id: '7d', range: '7d', scope: 'all', label: '7天' },
        { id: '30d', range: '30d', scope: 'all', label: '30天' },
        { id: 'current', range: 'all', scope: 'current', label: '当前对话' }
      ],
      {
        attr: 'data-cp-speed-filter',
        isActive: opt => (opt.scope === 'current'
          ? state.speedScope === 'current'
          : (state.speedScope === 'all' && state.speedRange === opt.range)),
        onSelect: opt => {
          state.speedRange = opt.range;
          state.speedScope = opt.scope;
          renderActiveSection({ preserveScroll: true });
          void loadSpeedData(false);
        }
      }
    ));

    headControls.appendChild(makeCpRefreshBtn('刷新运行速度统计', 'data-cp-speed-refresh', () => { void loadSpeedData(true); }));

    const container = reuseSectionContainer(slot, 'agy-kit-page-speed-card');

    const data = state.speedData;
    const s = data?.summary;
    if (renderCpSectionState(container, { loading: state.speedLoading, error: state.speedError, hasData: Boolean(data) })) {
      return;
    }

    const makeCtxBanner = alert => createAgyEl('div', {
      cls: 'agy-cp-speed-diag is-warn',
      text: alert.message,
      attrs: { 'data-cp-context-alert': 'true', 'data-context-level': alert.level || 'warn' }
    });

    if (!s || s.llmCount === 0) {
      if (s?.contextAlert?.message) container.appendChild(makeCtxBanner(s.contextAlert));
      container.appendChild(createAgyEl('div', { cls: 'agy-cp-card' },
        createAgyEl('div', { cls: 'agy-cp-empty', text: s?.diagnosis || '暂无记录' })
      ));
      return;
    }

    const diagTone = s.status === 'degraded' || (s.errorCount || 0) >= 3
      ? ' is-err'
      : (s.status === 'slow' || (s.errorCount || 0) > 0 ? ' is-warn' : '');
    if (s.diagnosis) {
      container.appendChild(createAgyEl('div', { cls: `agy-cp-speed-diag${diagTone}`, text: s.diagnosis }));
    }
    if (s.contextAlert?.message) container.appendChild(makeCtxBanner(s.contextAlert));

    container.appendChild(renderCpKpis('agy-cp-speed-kpis', [
      ['有效速度', formatAgyTps(s.effectiveTps), s.streamTps > 0 ? `流式 ${formatAgyTps(s.streamTps)}` : `${s.llmCount} 步`],
      ['单步中位', formatAgyDuration(s.medianLatencyMs), `P90 ${formatAgyDuration(s.p90LatencyMs)} · 最慢 ${formatAgyDuration(s.maxLatencyMs)}`],
      ['首字 TTFT', s.medianTtftMs > 0 ? formatAgyDuration(s.medianTtftMs) : '—', s.p90TtftMs > 0 ? `P90 ${formatAgyDuration(s.p90TtftMs)} · 缓存 ${s.cacheHitRatio ?? 0}%` : `缓存 ${s.cacheHitRatio ?? 0}%`],
      ['工具 / 异常', s.toolCount > 0 ? formatAgyDuration(s.medianToolMs) : '0', `异常 ${s.errorCount || 0} · ${s.conversationCount || 0} 会话`]
    ]));

    const models = Array.isArray(data.models) ? data.models : [];
    if (models.length > 0) {
      container.appendChild(createAgyEl('section', { cls: 'agy-cp-card' },
        createAgyEl('div', { cls: 'agy-cp-card-head' }, createAgyEl('span', { cls: 'agy-cp-card-title', text: '模型速度对比' })),
        createAgyEl('div', { cls: 'agy-cp-speed-table' },
          models.map(m => createAgyEl('div', { cls: 'agy-cp-speed-model-row' },
            createAgyEl('span', {
              text: m.label || m.modelKey,
              title: m.label || m.modelKey,
              style: { fontWeight: '600', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }
            }),
            createAgyEl('span', { text: `${m.llmCount} 步`, style: { color: 'var(--agy-muted)' } }),
            createAgyEl('span', {
              cls: 'is-hide-sm',
              text: `中位 ${formatAgyDuration(m.medianLatencyMs)} / P90 ${formatAgyDuration(m.p90LatencyMs)}`,
              style: { color: 'var(--agy-muted)' }
            }),
            createAgyEl('span', { text: formatAgyTps(m.effectiveTps), style: { fontWeight: '600' } })
          ))
        )
      ));
    }

    const recentErrors = Array.isArray(data.recentErrors) ? data.recentErrors : [];
    const slowestSteps = Array.isArray(data.slowestSteps) ? data.slowestSteps : [];
    if (recentErrors.length > 0 || slowestSteps.length > 0) {
      const ellipsis = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
      const rowStyle = { display: 'flex', justifyContent: 'space-between', gap: '8px' };
      const detEl = createAgyEl('details', { cls: 'agy-cp-details agy-cp-speed-details' },
        createAgyEl('summary', { text: `慢步骤与异常明细 (${recentErrors.length} 异常 · Top ${slowestSteps.length} 慢步骤)` }),
        createAgyEl('div', { cls: 'agy-cp-details-body' },
          recentErrors.map(e => createAgyEl('div', { style: { ...rowStyle, color: 'var(--agy-err)' } },
            createAgyEl('span', {
              text: `[${e.categoryLabel || '异常'}] ${e.conversationTitle || e.conversationId?.slice(0, 8) || ''}: ${e.message}`,
              title: e.message,
              style: ellipsis
            }),
            createAgyEl('span', { text: formatAgyDateTime(e.at), style: { flexShrink: '0' } })
          )),
          slowestSteps.map(st => createAgyEl('div', { style: rowStyle },
            createAgyEl('span', {
              text: `${st.conversationTitle || st.conversationId?.slice(0, 8) || ''} · ${st.modelLabel} · ${st.out} tok`,
              style: { ...ellipsis, color: 'var(--agy-card-text)' }
            }),
            createAgyEl('span', {
              text: `${formatAgyDuration(st.totalMs)}${st.ttftMs > 0 ? ` (TTFT ${formatAgyDuration(st.ttftMs)})` : ''}`,
              style: { flexShrink: '0' }
            })
          ))
        )
      );
      if (prevSpeedDetOpen) detEl.open = true;
      container.appendChild(detEl);
    }
  }

  const renderSkillsList = container => {
    container.textContent = '';
    const trimmed = state.skillsQuery.trim();
    const q = trimmed.toLowerCase();
    const filtered = getVisibleSkills().filter(it => {
      if (state.skillsSourceFilter !== 'all' && it.source !== state.skillsSourceFilter) return false;
      if (!q) return true;
      const hay = [
        it.name,
        it.displayTitle,
        it.pluginName,
        it.workspaceName,
        it.displaySummary,
        it.description,
        (it.displayPrompts || []).join(' ')
      ].join(' ').toLowerCase();
      return hay.includes(q);
    });

    if (!filtered.length) {
      const hasFilter = Boolean(trimmed || state.skillsSourceFilter !== 'all');
      container.appendChild(createAgyEl('div', { cls: 'agy-cp-empty' },
        createAgyEl('span', { text: trimmed ? `无匹配「${trimmed}」` : '暂无 Skill' }),
        hasFilter
          ? createAgyEl('button', {
              type: 'button',
              cls: 'agy-cp-btn',
              style: { marginLeft: '8px' },
              text: '清空筛选',
              on: {
                click: () => {
                  state.skillsQuery = '';
                  state.skillsSourceFilter = 'all';
                  if (state.activeSection === 'skills') renderActiveSection({ preserveScroll: true });
                }
              }
            })
          : null
      ));
      return;
    }

    let listItems = filtered;
    if (state.skillsSortByUsage) {
      listItems = filtered.slice().sort((a, b) => {
        const diff = (b.usageCount || 0) - (a.usageCount || 0);
        return diff !== 0 ? diff : (Date.parse(b.lastUsedAt || '') || 0) - (Date.parse(a.lastUsedAt || '') || 0);
      });
    }

    const actionFiltered = [];
    const bgFiltered = [];
    for (const item of listItems) {
      (isCpBackgroundSkill(item) ? bgFiltered : actionFiltered).push(item);
    }

    const buildCard = (item, isBg) => {
      const scopeSub = item.source === 'workspace' ? item.workspaceName : item.pluginName;
      const cmd = item.slashCommand || item.name;
      const firstPrompt = (item.displayPrompts && item.displayPrompts[0]) || cmd;
      const tagList = [
        CP_SKILL_SOURCE_LABELS[item.source] || item.source,
        item.usageCount > 0 ? `${item.usageCount}次` : null
      ].filter(Boolean);

      return createAgyEl('div', { cls: `agy-cp-skill-card${isBg ? ' is-bg' : ''}` },
        createAgyEl('div', { cls: 'agy-cp-skill-head' },
          createAgyEl('div', { style: { minWidth: '0' } },
            createAgyEl('div', { cls: 'agy-cp-skill-title', text: item.displayTitle || item.name }),
            createAgyEl('div', { cls: 'agy-cp-skill-sub', text: scopeSub ? `${cmd} · ${scopeSub}` : cmd })
          ),
          createAgyEl('div', { cls: 'agy-cp-skill-tags' }, tagList.map(t => createAgyEl('span', { cls: 'agy-cp-skill-tag', text: t })))
        ),
        createAgyEl('div', { cls: 'agy-cp-skill-reason', text: item.displaySummary || item.description || '' }),
        (item.triggerMode === 'auto' || !item.slashCommand)
          ? createAgyEl('div', { cls: 'agy-cp-skill-note', text: '自动启用' })
          : createAgyEl('button', {
              type: 'button',
              cls: 'agy-cp-skill-cmd',
              on: { click: () => { void copyCommandWithToast(firstPrompt); } }
            },
              createAgyEl('span', { text: firstPrompt }),
              createAgyEl('span', { cls: 'agy-cp-skill-cmd-hint', text: '复制' })
            )
      );
    };

    if (actionFiltered.length) {
      container.appendChild(createAgyEl('div', { cls: 'agy-cp-skill-grid' }, actionFiltered.map(it => buildCard(it, false))));
    }
    if (!bgFiltered.length) return;

    if (q || !actionFiltered.length) {
      container.appendChild(createAgyEl('div', {
        cls: 'agy-cp-bg-divider',
        text: `后台自动 (${bgFiltered.length})`
      }));
      container.appendChild(createAgyEl('div', { cls: 'agy-cp-skill-grid' }, bgFiltered.map(it => buildCard(it, true))));
      return;
    }

    container.appendChild(createAgyEl('button', {
      type: 'button',
      cls: 'agy-cp-bg-toggle',
      attrs: { 'data-cp-skill-bg-toggle': 'true' },
      on: {
        click: () => {
          state.showBackgroundSkills = !state.showBackgroundSkills;
          renderSkillsList(container);
        }
      }
    },
      createAgyEl('span', {
        text: state.showBackgroundSkills
          ? `收起后台自动 (${bgFiltered.length})`
          : `后台自动 (${bgFiltered.length})`
      }),
      createAgyEl('span', { text: state.showBackgroundSkills ? '▾' : '▸' })
    ));

    if (state.showBackgroundSkills) {
      container.appendChild(createAgyEl('div', {
        cls: 'agy-cp-skill-grid',
        attrs: { 'data-cp-skill-bg-list': 'true' }
      }, bgFiltered.map(it => buildCard(it, true))));
    }
  };

  function renderSkillsPane(slot, headControls) {
    const shellRefs = getShellRefs();
    shellRefs.mainHeadStatusEl.className = 'agy-cp-pill';
    shellRefs.mainHeadStatusEl.setAttribute('data-cp-skills-count', 'true');
    shellRefs.mainHeadStatusEl.textContent = `${getActionSkills().length} 个可用`;

    headControls.appendChild(makeCpRefreshBtn('刷新 Skill 指南', 'data-cp-skills-refresh', () => { void loadSkillsData(true); }));

    const body = reuseSectionContainer(slot, 'agy-kit-page-skills-card');

    if (state.skillsPendingEnabled > 0 || state.guidesGenerating || state.guidesGenError) {
      body.appendChild(createAgyEl('div', { cls: `agy-cp-banner${state.guidesGenError ? ' is-err' : ''}` },
        createAgyEl('span', {
          text: state.guidesGenError
            ? state.guidesGenError
            : (state.guidesGenerating
              ? `翻译中 (${state.skillsPendingEnabled})…`
              : `${state.skillsPendingEnabled} 个待翻译`)
        }),
        createAgyEl('button', {
          type: 'button',
          cls: 'agy-cp-btn primary',
          disabled: state.guidesGenerating,
          attrs: { 'data-cp-guides-generate': 'true' },
          text: state.guidesGenerating ? '翻译中…' : (state.guidesGenError ? '重试' : '翻译'),
          on: { click: () => { void runGuidesTranslation(); } }
        })
      ));
    }

    if (renderCpSectionState(body, {
      loading: state.skillsLoading,
      error: state.skillsError,
      hasData: Boolean(state.skillsItems.length),
      onRetry: () => { void loadSkillsData(true); }
    })) {
      return;
    }

    let listWrap;
    let btnSearchClear;
    const search = createAgyEl('input', {
      type: 'text',
      cls: 'agy-cp-search',
      placeholder: '搜索…',
      value: state.skillsQuery,
      attrs: { 'data-cp-skill-search': 'true', 'aria-label': '搜索 Skill' },
      on: {
        input: () => {
          state.skillsQuery = search.value;
          btnSearchClear.classList.toggle('visible', Boolean(state.skillsQuery));
          renderSkillsList(listWrap);
        }
      }
    });
    btnSearchClear = createAgyEl('button', {
      type: 'button',
      cls: `agy-cp-search-clear${state.skillsQuery ? ' visible' : ''}`,
      title: '清空搜索词',
      attrs: { 'data-cp-skill-search-clear': 'true', 'aria-label': '清空搜索词' },
      on: {
        click: () => {
          state.skillsQuery = '';
          search.value = '';
          btnSearchClear.classList.remove('visible');
          renderSkillsList(listWrap);
          search.focus?.();
        }
      }
    }, makeCpCloseIcon());

    const sources = ['all', 'workspace', 'global', 'plugin', 'builtin'].filter(
      s => s === 'all' || getVisibleSkills().some(it => it.source === s)
    );
    const filterRow = createAgyEl('div', { cls: 'agy-cp-filter-row' },
      sources.map(src => createAgyEl('button', {
        type: 'button',
        cls: `agy-cp-filter${state.skillsSourceFilter === src ? ' is-active' : ''}`,
        attrs: { 'data-cp-skill-source': src },
        text: CP_SKILL_SOURCE_LABELS[src] || src,
        on: {
          click: () => {
            state.skillsSourceFilter = src;
            renderActiveSection({ preserveScroll: true });
          }
        }
      })),
      createAgyEl('button', {
        type: 'button',
        cls: `agy-cp-filter is-sort${state.skillsSortByUsage ? ' is-active' : ''}`,
        attrs: { 'data-cp-skill-sort': 'usage' },
        text: '按常用',
        on: {
          click: () => {
            state.skillsSortByUsage = !state.skillsSortByUsage;
            renderActiveSection({ preserveScroll: true });
          }
        }
      })
    );

    const toolbar = createAgyEl('div', { cls: 'agy-cp-skill-toolbar' },
      createAgyEl('div', { cls: 'agy-cp-search-wrap' },
        createAgyEl('span', { cls: 'agy-cp-search-ico', attrs: { 'aria-hidden': 'true' } }, makeCpSearchIcon()),
        search,
        btnSearchClear
      ),
      filterRow
    );
    body.appendChild(toolbar);

    listWrap = createAgyEl('div', {
      cls: 'agy-cp-col',
      attrs: { 'data-cp-skills-list': 'true' }
    });
    renderSkillsList(listWrap);
    body.appendChild(listWrap);
  }

  function renderUsagePane(slot, headControls) {
    headControls.appendChild(makeCpSegmented([['all', '全部对话'], ['current', '当前对话']], {
      attr: 'data-cp-usage-scope',
      isActive: ([val]) => state.usageScope === val,
      onSelect: ([val]) => {
        state.usageScope = val;
        renderActiveSection({ preserveScroll: true });
        void loadUsageData(false);
      }
    }));
    headControls.appendChild(makeCpSegmented([['all', '全部'], ['7d', '7天'], ['30d', '30天']], {
      attr: 'data-cp-usage-range',
      isActive: ([val]) => state.usageRange === val,
      onSelect: ([val]) => {
        state.usageRange = val;
        renderActiveSection({ preserveScroll: true });
        void loadUsageData(false);
      }
    }));
    headControls.appendChild(makeCpRefreshBtn('刷新使用统计', 'data-cp-usage-refresh', () => { void loadUsageData(true); }));

    const body = reuseSectionContainer(slot, 'agy-kit-page-usage-card');

    if (renderCpSectionState(body, {
      loading: state.usageLoading,
      error: state.usageError,
      hasData: Boolean(state.usageData),
      showErrorWithData: true,
      onRetry: () => { void loadUsageData(true); }
    })) {
      return;
    }

    const data = state.usageData || { summary: {}, ranking: [], recent: [] };
    const sum = data.summary || {};

    body.appendChild(renderCpKpis('agy-cp-usage-kpis', [
      ['总调用', sum.totalUses || 0],
      ['已用 Skill', sum.uniqueSkills || 0],
      ['覆盖对话', sum.totalConversations || 0]
    ]));

    const ranking = Array.isArray(data.ranking) ? data.ranking.slice(0, 10) : [];
    const maxCount = ranking[0]?.count || 1;
    const rankCard = createAgyEl('section', { cls: 'agy-cp-card' },
      createAgyEl('div', { cls: 'agy-cp-card-head' }, createAgyEl('span', { cls: 'agy-cp-card-title', text: '常用排行' })),
      !ranking.length
        ? createAgyEl('div', { cls: 'agy-cp-empty', text: '暂无记录' })
        : createAgyEl('div', { cls: 'agy-cp-rank-list' },
            ranking.map((item, i) => createAgyEl('button', {
              type: 'button',
              cls: 'agy-cp-rank-row',
              on: { click: () => { void copyCommandWithToast(item.slashCommand || item.name); } }
            },
              createAgyEl('div', { cls: 'agy-cp-card-head' },
                createAgyEl('span', { cls: 'agy-cp-skill-title', text: `${i + 1}. ${item.displayTitle || item.name}` }),
                createAgyEl('span', { cls: 'agy-cp-skill-sub', text: `${item.count} 次  ${formatCpRelTime(item.lastUsedAt)}` })
              ),
              createAgyEl('div', { cls: 'agy-cp-bar-track' },
                createAgyEl('div', { cls: 'agy-cp-bar-fill', style: { width: `${Math.max(5, Math.round((item.count / maxCount) * 100))}%` } })
              )
            ))
          )
    );

    const recent = Array.isArray(data.recent) ? data.recent.slice(0, 10) : [];
    let recentCard = null;
    if (recent.length) {
      const kindLabels = { read: '说明书', slash: '斜杠', both: '斜杠+说明书' };
      recentCard = createAgyEl('section', { cls: 'agy-cp-card' },
        createAgyEl('div', { cls: 'agy-cp-card-head' }, createAgyEl('span', { cls: 'agy-cp-card-title', text: '最近调用' })),
        createAgyEl('div', { cls: 'agy-cp-recent-list' },
          recent.map(ev => createAgyEl('div', { cls: 'agy-cp-recent-row' },
            createAgyEl('span', { cls: 'agy-cp-skill-reason', text: ev.displayTitle || ev.name, style: { fontWeight: '600', color: 'var(--agy-text)' } }),
            createAgyEl('div', { cls: 'agy-cp-skill-tags' },
              createAgyEl('span', { cls: 'agy-cp-skill-tag', text: kindLabels[ev.kind] || ev.kind }),
              ev.isCurrentConversation ? createAgyEl('span', { cls: 'agy-cp-skill-tag is-high', text: '当前' }) : null,
              createAgyEl('span', { cls: 'agy-cp-skill-sub', text: formatCpRelTime(ev.at) })
            )
          ))
        )
      );
    }

    body.appendChild(createAgyEl('div', { cls: `agy-cp-usage-split${recentCard ? ' has-recent' : ''}` },
      rankCard,
      recentCard
    ));
  }

  function renderHistoryPane(slot, headControls) {
    headControls.appendChild(makeCpSegmented([['all', '全部对话'], ['current', '当前对话']], {
      attr: 'data-cp-history-scope',
      isActive: ([val]) => state.historyScope === val,
      onSelect: ([val]) => {
        state.historyScope = val;
        renderActiveSection({ preserveScroll: true });
        void loadHistoryData(false);
      }
    }));
    headControls.appendChild(makeCpSegmented([
      ['all', '全部'],
      ['predict', '预测'],
      ['context_eval', '评估'],
      ['handoff', '交接']
    ], {
      attr: 'data-cp-history-kind',
      isActive: ([val]) => state.historyKind === val,
      onSelect: ([val]) => {
        state.historyKind = val;
        renderActiveSection({ preserveScroll: true });
        void loadHistoryData(false);
      }
    }));
    headControls.appendChild(makeCpRefreshBtn('刷新运行记录', 'data-cp-history-refresh', () => { void loadHistoryData(true); }));
    const storedCount = Number(state.historyData?.totalStored || 0);
    headControls.appendChild(createAgyEl('button', {
      type: 'button',
      cls: 'agy-cp-btn',
      text: '清空',
      disabled: state.historyLoading || storedCount === 0,
      attrs: { 'data-cp-history-clear': 'true' },
      on: {
        click: async () => {
          try {
            const res = await callHost('predict.history.clear');
            if (res?.ok) {
              showToast('已清空运行记录');
              await loadHistoryData(true);
            } else {
              showToast(res?.error || '清空失败');
            }
          } catch (err) {
            showToast(`清空失败: ${err?.message || err}`);
          }
        }
      }
    }));

    const body = reuseSectionContainer(slot, 'agy-kit-page-history-card');

    if (renderCpSectionState(body, {
      loading: state.historyLoading,
      error: state.historyError,
      hasData: Boolean(state.historyData),
      onRetry: () => { void loadHistoryData(true); }
    })) {
      return;
    }

    const data = state.historyData || { summary: {}, runs: [], totalStored: 0 };
    const sum = data.summary || {};
    const tokenPrefix = sum.exactTokenRuns === 0 && (sum.estimatedTokenRuns || 0) > 0 ? '~' : '';
    const runSub = (sum.errorRuns || 0) > 0
      ? `自动 ${sum.autoRuns || 0} · 手动 ${sum.manualRuns || 0} · 失败 ${sum.errorRuns}`
      : `自动 ${sum.autoRuns || 0} · 手动 ${sum.manualRuns || 0}`;
    const adoptVal = sum.adoptionRate !== null && sum.adoptionRate !== undefined ? `${sum.adoptionRate}%` : '—';
    const adoptSub = (sum.predictWithHits || 0) > 0
      ? `采纳 ${sum.predictAdopted || 0} / ${sum.predictWithHits} 次推荐`
      : '暂无推荐';

    body.appendChild(renderCpKpis('agy-cp-history-kpis', [
      ['运行次数', sum.totalRuns || 0, runSub],
      ['累计 Token', `${tokenPrefix}${formatCpTokens(sum.totalTokens || 0)}`, `入 ${formatCpTokens(sum.totalInputTokens || 0)} / 出 ${formatCpTokens(sum.totalOutputTokens || 0)}`],
      ['平均耗时', sum.avgDurationMs > 0 ? formatAgyDuration(sum.avgDurationMs) : '—', sum.totalDurationMs > 0 ? `累计 ${formatAgyDuration(sum.totalDurationMs)}` : '暂无耗时'],
      ['预测采纳', adoptVal, adoptSub]
    ]));

    const runs = Array.isArray(data.runs) ? data.runs : [];
    const listCard = createAgyEl('section', { cls: 'agy-cp-card' },
      createAgyEl('div', { cls: 'agy-cp-card-head' },
        createAgyEl('span', { cls: 'agy-cp-card-title', text: `调用明细 (${runs.length})` }),
        (sum.exactTokenRuns > 0 || sum.estimatedTokenRuns > 0)
          ? createAgyEl('span', {
              cls: 'agy-cp-skill-sub',
              text: `精确 ${sum.exactTokenRuns || 0} · 估算 ${sum.estimatedTokenRuns || 0}`
            })
          : null
      ),
      !runs.length
        ? createAgyEl('div', { cls: 'agy-cp-empty', text: '暂无运行记录，触发一次预测、上下文评估或交接后即可在此查看效果与消耗' })
        : createAgyEl('div', { cls: 'agy-cp-history-list' },
            runs.map(run => {
              const kindLbl = CP_HISTORY_KIND_LABELS[run.kind] || run.kind;
              const triggerLbl = run.trigger === 'auto' ? '自动' : '手动';
              const chLbl = CP_PROVIDER_LABELS[run.channel] || run.channel || '';
              const modelLbl = run.resolvedModelLabel || run.model || '';
              const modelPart = [chLbl, modelLbl].filter(Boolean).join(' · ') || '—';
              const tokPrefix = run.usageSource === 'exact' ? '' : '~';
              const tokStr = `${tokPrefix}${formatCpTokens(run.totalTokens || 0)} tok`;
              const durStr = run.durationMs > 0 ? formatAgyDuration(run.durationMs) : '—';
              const isErr = run.status === 'error';
              const isAdopted = Boolean(run.adopted);
              const detail = run.detail && typeof run.detail === 'object' ? run.detail : {};

              let outcomeTag = null;
              if (isErr) {
                outcomeTag = createAgyEl('span', { cls: 'agy-cp-skill-tag is-err', text: '失败' });
              } else if (isAdopted) {
                outcomeTag = createAgyEl('span', { cls: 'agy-cp-skill-tag is-high', text: `已采纳 · ${run.adopted.skillName || run.adopted.skillId || 'Skill'}` });
              } else if (run.kind === 'context_eval' && detail.action) {
                const actTxt = detail.action === 'handoff' ? '交接' : (detail.action === 'compact' ? '压缩' : '继续');
                outcomeTag = createAgyEl('span', { cls: 'agy-cp-skill-tag', text: actTxt });
              }

              const detailNodes = [
                createAgyEl('div', {
                  text: `Token：入 ${formatCpTokens(run.inputTokens || 0)} / 出 ${formatCpTokens(run.outputTokens || 0)}${run.cachedTokens > 0 ? ` / 缓存 ${formatCpTokens(run.cachedTokens)}` : ''}${run.thinkingTokens > 0 ? ` / 思考 ${formatCpTokens(run.thinkingTokens)}` : ''}（${run.usageSource === 'exact' ? '精确统计' : '字符估算'} · 提示 ${run.promptChars || 0} 字 / 回复 ${run.responseChars || 0} 字）`
                })
              ];

              if (isErr && run.error) {
                detailNodes.push(createAgyEl('div', { style: { color: 'var(--agy-err)' }, text: `错误：${run.error}` }));
              } else if (run.kind === 'predict') {
                if (detail.stage) {
                  detailNodes.push(createAgyEl('div', { text: `阶段判断：${detail.stage}` }));
                }
                const preds = Array.isArray(detail.predictions) ? detail.predictions : [];
                if (preds.length > 0) {
                  detailNodes.push(createAgyEl('div', { cls: 'agy-cp-history-subgrid' },
                    preds.map(p => {
                      const matchedAdopt = isAdopted && (
                        (run.adopted.skillId && p.id === run.adopted.skillId) ||
                        (run.adopted.skillName && (p.name === run.adopted.skillName || p.displayTitle === run.adopted.skillName))
                      );
                      return createAgyEl('div', { cls: `agy-cp-history-pred${matchedAdopt ? ' is-adopted' : ''}` },
                        createAgyEl('div', { cls: 'agy-cp-history-row' },
                          createAgyEl('span', { style: { fontWeight: '600', color: 'var(--agy-text)' }, text: p.displayTitle || p.name }),
                          createAgyEl('span', { cls: 'agy-cp-skill-sub', text: `${p.confidence === 'high' ? '强推' : '推荐'}${matchedAdopt ? ' · 已采纳' : ''}` })
                        ),
                        p.reason ? createAgyEl('div', { text: p.reason }) : null
                      );
                    })
                  ));
                }
              } else if (run.kind === 'context_eval') {
                if (detail.reason) {
                  detailNodes.push(createAgyEl('div', { text: `评估理由：${detail.reason}` }));
                }
                if (Array.isArray(detail.triggers) && detail.triggers.length > 0) {
                  detailNodes.push(createAgyEl('div', { text: `触发信号：${detail.triggers.join(' · ')}` }));
                }
                if (detail.compactFocus) {
                  detailNodes.push(createAgyEl('div', { text: `压缩焦点：${detail.compactFocus}` }));
                }
              } else if (run.kind === 'handoff') {
                if (detail.newConversationId) {
                  detailNodes.push(createAgyEl('div', { text: `新建会话：${detail.newConversationId}${detail.targetModel ? `（${detail.targetModel}）` : ''}` }));
                }
                if (detail.promptPreview) {
                  detailNodes.push(createAgyEl('div', { text: `摘要预览：${detail.promptPreview}` }));
                }
              } else if (run.kind === 'guides') {
                detailNodes.push(createAgyEl('div', { text: `翻译卡片：成功 ${detail.generatedCount || 0} / 尝试 ${detail.attemptedCount || 0}` }));
              }

              return createAgyEl('details', {
                cls: 'agy-cp-details agy-cp-history-item',
                attrs: { 'data-cp-history-item': 'true', 'data-history-kind': run.kind }
              },
                createAgyEl('summary', null,
                  createAgyEl('div', { cls: 'agy-cp-history-sum' },
                    createAgyEl('div', { cls: 'agy-cp-history-row' },
                      createAgyEl('div', { cls: 'agy-cp-history-left' },
                        createAgyEl('span', { cls: 'agy-cp-skill-tag is-accent', text: kindLbl }),
                        createAgyEl('span', { cls: 'agy-cp-skill-tag', text: triggerLbl }),
                        outcomeTag,
                        createAgyEl('span', { cls: 'agy-cp-history-title', text: run.summary || kindLbl })
                      ),
                      createAgyEl('span', { cls: 'agy-cp-history-time', text: formatCpRelTime(run.at) })
                    ),
                    createAgyEl('div', { cls: 'agy-cp-history-meta' },
                      run.conversationTitle ? createAgyEl('span', { text: run.conversationTitle }) : null,
                      createAgyEl('span', { text: modelPart }),
                      createAgyEl('span', { text: durStr }),
                      createAgyEl('span', { text: tokStr })
                    )
                  )
                ),
                createAgyEl('div', { cls: 'agy-cp-details-body' }, detailNodes)
              );
            })
          )
    );
    body.appendChild(listCard);
  }

  function renderSettingsPane(slot, headControls) {
    headControls.appendChild(makeCpRefreshBtn('刷新模型设置', 'data-cp-settings-refresh', () => { void loadSkillSettingsData(); }));

    const body = reuseSectionContainer(slot, 'agy-kit-page-settings-card');

    if (renderCpSectionState(body, {
      loading: state.skillSettingsLoading,
      error: state.skillSettingsError,
      hasData: Boolean(state.skillSettings),
      onRetry: () => { void loadSkillSettingsData(); }
    })) {
      return;
    }

    const s = state.skillSettings || {};
    let syncChannelVisibility = () => {};
    const selProvider = makeCpSelect([
      ['auto', '自动'],
      ['antigravity', '内置模型'],
      ['gemini', 'Gemini API'],
      ['openai', 'OpenAI 兼容']
    ], s.provider || 'auto', { 'data-cp-setting-provider': 'true' }, () => syncChannelVisibility());

    const selAgy = makeCpSelect([
      ['flash_lite', 'flash_lite'],
      ['flash', 'flash']
    ], s.antigravityModel || 'flash_lite', { 'data-cp-setting-agy-model': 'true' });

    const selHandoffAgy = makeCpSelect([
      ['flash', 'flash'],
      ['pro', 'pro']
    ], s.handoffAntigravityModel || 'flash', { 'data-cp-setting-handoff-agy-model': 'true' });

    const builtinGroup = createAgyEl('div', {
      cls: 'agy-cp-form-grid',
      attrs: { 'data-cp-setting-group': 'antigravity' }
    },
      makeCpField('预测 / 评估', selAgy),
      makeCpField('交接摘要', selHandoffAgy)
    );

    const defaultKeyPh = s.hasApiKey ? `已保存 ${s.apiKeyMask}` : 'API Key';
    const keyInput = createAgyEl('input', { type: 'password', placeholder: defaultKeyPh, style: { flex: '1' } });
    let btnClear = null;
    if (s.hasApiKey) {
      btnClear = createAgyEl('button', {
        type: 'button',
        cls: 'agy-cp-btn danger',
        text: '清除',
        on: {
          click: () => {
            state.clearApiKeyFlag = !state.clearApiKeyFlag;
            if (state.clearApiKeyFlag) {
              keyInput.value = '';
              keyInput.placeholder = '保存后清除';
              btnClear.textContent = '撤销';
            } else {
              keyInput.placeholder = defaultKeyPh;
              btnClear.textContent = '清除';
            }
          }
        }
      });
    }

    const baseInput = createAgyEl('input', { type: 'text', value: s.apiBaseUrl || '', placeholder: 'https://...' });
    const modelInput = createAgyEl('input', {
      type: 'text',
      value: s.apiModel || '',
      placeholder: 'gemini-2.5-flash-lite / gpt-4o-mini',
      attrs: { 'data-cp-setting-api-model': 'true' }
    });
    const handoffModelInput = createAgyEl('input', {
      type: 'text',
      value: s.handoffApiModel || '',
      placeholder: 'gemini-2.5-flash / gpt-4o',
      attrs: { 'data-cp-setting-handoff-api-model': 'true' }
    });

    const hasApiOverrides = Boolean(s.hasApiKey || s.apiBaseUrl || s.apiModel || s.handoffApiModel);
    const apiDetails = createAgyEl('details', {
      cls: 'agy-cp-details',
      attrs: { 'data-cp-api-disclosure': 'true', 'data-cp-setting-group': 'api' }
    },
      createAgyEl('summary', null, createAgyEl('span', { text: hasApiOverrides ? '直连 API · 已配置' : '直连 API' })),
      createAgyEl('div', { cls: 'agy-cp-details-body' },
        makeCpField('API Key', btnClear ? createAgyEl('div', { cls: 'agy-cp-inline-row' }, keyInput, btnClear) : keyInput),
        makeCpField('Base URL', baseInput),
        createAgyEl('div', { cls: 'agy-cp-form-grid' },
          makeCpField('轻量模型', modelInput),
          makeCpField('交接模型', handoffModelInput)
        )
      )
    );

    syncChannelVisibility = () => {
      const p = selProvider.value || 'auto';
      if (p === 'antigravity') {
        builtinGroup.style.display = '';
        apiDetails.style.display = 'none';
      } else if (p === 'gemini' || p === 'openai') {
        builtinGroup.style.display = 'none';
        apiDetails.style.display = '';
        apiDetails.open = true;
        modelInput.placeholder = p === 'gemini' ? 'gemini-2.5-flash-lite' : 'gpt-4o-mini';
        handoffModelInput.placeholder = p === 'gemini' ? 'gemini-2.5-flash' : 'gpt-4o';
      } else {
        builtinGroup.style.display = '';
        apiDetails.style.display = '';
        apiDetails.open = hasApiOverrides;
        modelInput.placeholder = 'gemini-2.5-flash-lite / gpt-4o-mini';
        handoffModelInput.placeholder = 'gemini-2.5-flash / gpt-4o';
      }
    };
    syncChannelVisibility();

    const channelCard = createAgyEl('section', { cls: 'agy-cp-card' },
      makeCpField('模型通道', selProvider),
      builtinGroup,
      apiDetails
    );

    const autoPredChk = createAgyEl('input', {
      type: 'checkbox',
      checked: Boolean(s.autoPredict),
      attrs: { 'data-cp-setting-auto-predict': 'true' }
    });
    const autoCtxChk = createAgyEl('input', {
      type: 'checkbox',
      checked: Boolean(s.autoContextAdvice),
      attrs: { 'data-cp-setting-auto-context': 'true' }
    });

    const policyCard = createAgyEl('section', { cls: 'agy-cp-card' },
      createAgyEl('div', { cls: 'agy-cp-card-head' }, createAgyEl('span', { cls: 'agy-cp-card-title', text: '自动化' })),
      createAgyEl('div', { cls: 'agy-cp-check-list' },
        createAgyEl('label', { cls: 'agy-cp-check-card' },
          autoPredChk,
          createAgyEl('div', { cls: 'agy-cp-check-title', text: '自动预测下一步' })
        ),
        createAgyEl('label', { cls: 'agy-cp-check-card' },
          autoCtxChk,
          createAgyEl('div', { cls: 'agy-cp-check-title', text: '自动评估上下文' })
        )
      ),
      createAgyEl('div', { cls: 'agy-cp-form-foot' },
        createAgyEl('button', {
          type: 'button',
          cls: 'agy-cp-btn primary',
          disabled: state.skillSettingsSaving,
          text: state.skillSettingsSaving ? '保存中…' : '保存',
          attrs: { 'data-cp-setting-save': 'true' },
          on: {
            click: async () => {
              if (state.skillSettingsSaving) return;
              state.skillSettingsSaving = true;
              renderActiveSection({ preserveScroll: true });
              try {
                const res = await callHost('predict.settings.update', {
                  patch: {
                    provider: selProvider.value,
                    antigravityModel: selAgy.value,
                    handoffAntigravityModel: selHandoffAgy.value,
                    apiKey: keyInput.value.trim(),
                    clearApiKey: state.clearApiKeyFlag,
                    apiBaseUrl: baseInput.value.trim(),
                    apiModel: modelInput.value.trim(),
                    handoffApiModel: handoffModelInput.value.trim(),
                    autoPredict: autoPredChk.checked,
                    autoContextAdvice: autoCtxChk.checked
                  }
                });
                if (isDisposed()) return;
                if (res?.ok) {
                  state.skillSettings = res.settings || state.skillSettings;
                  state.clearApiKeyFlag = false;
                  if (res.settings && typeof onPredictSettingsUpdated === 'function') {
                    onPredictSettingsUpdated(res.settings);
                  }
                  showToast('模型设置已保存');
                } else {
                  showToast(res?.error || '保存失败');
                }
              } catch (err) {
                showToast(`保存失败: ${err?.message || err}`);
              } finally {
                state.skillSettingsSaving = false;
                if (!isDisposed() && state.open) {
                  renderSidebar();
                  if (state.activeSection === 'settings') renderActiveSection({ preserveScroll: true });
                }
              }
            }
          }
        })
      )
    );

    body.appendChild(createAgyEl('div', { cls: 'agy-cp-settings-grid' }, channelCard, policyCard));
  }

  return {
    renderRecoveryBanner,
    renderOverviewSection,
    renderSpeedSection,
    renderSkillsPane,
    renderUsagePane,
    renderHistoryPane,
    renderSettingsPane
  };
}
