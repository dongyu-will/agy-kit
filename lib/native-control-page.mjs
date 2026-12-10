import {
  buildAgyScrollbarCss,
  buildAgyThemeTokensCss,
  copyAgyText,
  createAgyEl,
  createAgySvg,
  extractAgyConversationId,
  formatAgyDuration,
  formatAgyTps
} from './ui-tokens.mjs';

const CONTROL_STYLE_ID = 'agy-control-page-style';
const CONTROL_NAV_ATTR = 'data-agy-control-nav';
const CONTROL_PAGE_ATTR = 'data-agy-control-page';
const CONTROL_HOST_ATTR = 'data-agy-control-host';
const CONTROL_OPEN_HTML_ATTR = 'data-agy-control-page-open';

const CP_SKILL_SOURCE_LABELS = {
  all: '全部',
  workspace: '工作区',
  global: '全局',
  plugin: '插件',
  builtin: '内置'
};

const CP_PROVIDER_LABELS = {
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

const SECTION_GROUPS = ['control', 'copilot'];

const SECTION_DEFS = [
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

const SECTION_MAP = new Map(SECTION_DEFS.map(sec => [sec.id, sec]));

function normalizeSection(sec) {
  const clean = String(sec || '').trim();
  if (clean === 'list') return 'skills';
  return SECTION_MAP.has(clean) ? clean : 'overview';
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

function isCpInternalSkill(item) {
  return Boolean(item && item.internalOnly);
}

function isCpBackgroundSkill(item) {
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

const FEATURE_DEFS = [
  {
    key: 'sidebarHoverRail',
    stateKey: 'sidebarHoverRail',
    title: '侧边栏折叠图标轨',
    desc: '折叠侧栏保留 48px 图标轨，悬停展开完整侧栏',
    stateLabels: { collapsed: '图标轨', floating: '悬浮展开' },
    icon: [
      ['rect', { x: '3', y: '4', width: '18', height: '16', rx: '2.5' }],
      ['path', { d: 'M9 4v16' }]
    ]
  },
  {
    key: 'keepEmptyWorkspaces',
    stateKey: 'keepEmptyWorkspaces',
    title: '保留空工作区',
    desc: '所有对话归档后仍保留工作区入口，支持新建与置顶',
    stateLabels: { active: '已展示' },
    icon: [
      ['path', { d: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z' }]
    ]
  },
  {
    key: 'topBarUnifiedTabs',
    stateKey: 'topBarUnifiedTabs',
    title: '全屏顶栏统一标签',
    desc: '右侧栏全屏时，顶栏统一展示对话、文件、审查与终端',
    stateLabels: { maximized: '全屏标签', conversation: '主对话' },
    icon: [
      ['rect', { x: '3', y: '4', width: '18', height: '16', rx: '2.5' }],
      ['path', { d: 'M3 9h18' }],
      ['path', { d: 'M9 4v5' }],
      ['path', { d: 'M15 4v5' }]
    ]
  },
  {
    key: 'browserToolbar',
    stateKey: 'browserToolbar',
    title: '浏览器设备分辨率',
    desc: '在内置浏览器地址栏右侧切换手机/平板/桌面尺寸与横竖屏',
    stateLabels: { mounted: '已挂载', emulating: '模拟中' },
    icon: [
      ['rect', { x: '5', y: '2.5', width: '14', height: '19', rx: '2.5' }],
      ['path', { d: 'M10 18.5h4' }]
    ]
  },
  {
    key: 'skillCopilot',
    stateKey: 'skillCopilot',
    title: 'Skill Copilot 浮层',
    desc: '在输入框旁提供上下文评估、下一步预测与会话交接',
    stateLabels: { mounted: '已挂载', open: '面板展开' },
    icon: [
      ['path', { d: 'M12 3l2.2 5.2L19.5 10.5l-5.3 2.3L12 18l-2.2-5.2L4.5 10.5l5.3-2.3L12 3z' }],
      ['circle', { cx: '18.5', cy: '18.5', r: '1.5' }]
    ]
  },
  {
    key: 'terminalConversations',
    stateKey: 'terminalConversations',
    title: 'Pi 终端对话页',
    desc: '在工作区新建对话旁直接打开 Pi / 终端页面，切走后后台保活',
    stateLabels: { open: '终端打开', active: '后台运行', mounted: '已就绪' },
    icon: [
      ['rect', { x: '3', y: '4', width: '18', height: '16', rx: '2.5' }],
      ['path', { d: 'M7 9l3 3-3 3' }],
      ['path', { d: 'M12.5 15h4.5' }]
    ]
  }
];

const ICON_BRAND = [
  ['rect', { x: '3', y: '4', width: '18', height: '16', rx: '3' }],
  ['path', { d: 'M9 4v16' }],
  ['path', { d: 'M13 9h4' }],
  ['path', { d: 'M13 13h4' }]
];

const ICON_MASTER = [
  ['path', { d: 'M12 2v10' }],
  ['path', { d: 'M18.4 6.6a9 9 0 1 1-12.77.04' }]
];

const ICON_WARN = [
  ['path', { d: 'M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z' }],
  ['path', { d: 'M12 9v4' }],
  ['path', { d: 'M12 17h.01' }]
];

function buildControlPageCss() {
  return `
${buildAgyThemeTokensCss(`[${CONTROL_NAV_ATTR}="true"], [${CONTROL_PAGE_ATTR}="true"]`)}
    [${CONTROL_HOST_ATTR}="true"] {
      position: relative !important;
      z-index: 1 !important;
      isolation: isolate !important;
      overflow: hidden !important;
    }
    [${CONTROL_HOST_ATTR}="true"] > :not([${CONTROL_PAGE_ATTR}="true"]) {
      visibility: hidden !important;
      pointer-events: none !important;
    }
    html[${CONTROL_OPEN_HTML_ATTR}="true"] .agy-floating-composer-host,
    html[${CONTROL_OPEN_HTML_ATTR}="true"] [data-testid="aux-pane-floating-composer-host"],
    html[${CONTROL_OPEN_HTML_ATTR}="true"] [data-testid="aux-pane-floating-composer"] {
      display: none !important;
      pointer-events: none !important;
    }
    [${CONTROL_NAV_ATTR}="true"] {
      box-sizing: border-box;
      display: flex;
      align-items: center;
      flex-shrink: 0;
      gap: 8px;
      width: 100%;
      min-height: var(--agy-nav-h, 32px);
      height: var(--agy-nav-h, 32px);
      padding: var(--agy-nav-pt, 6px) var(--agy-nav-pr, 10px) var(--agy-nav-pb, 6px) var(--agy-nav-pl, 10px);
      margin: 0;
      border: none;
      border-radius: var(--agy-nav-radius, var(--agy-radius-ctrl));
      background: transparent;
      color: var(--agy-sidebar-text);
      font-family: inherit;
      font-size: var(--agy-nav-fs, 14px);
      font-weight: var(--agy-nav-fw, inherit);
      line-height: var(--agy-nav-lh, 20px);
      text-align: left;
      overflow: hidden;
      white-space: nowrap;
      cursor: pointer;
      user-select: none;
      transition: background-color 120ms ease, color 120ms ease;
    }
    [${CONTROL_NAV_ATTR}="true"] > span.truncate {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    [${CONTROL_NAV_ATTR}="true"] svg {
      width: 16px;
      height: 16px;
      flex-shrink: 0;
    }
    @media (hover: hover) {
      [${CONTROL_NAV_ATTR}="true"]:hover {
        background: var(--agy-sidebar-active-bg);
        color: var(--agy-sidebar-active-text);
      }
    }
    [${CONTROL_NAV_ATTR}="true"][aria-current="page"] {
      background: var(--agy-sidebar-active-bg);
      color: var(--agy-sidebar-active-text);
      font-weight: 450;
    }
    [${CONTROL_NAV_ATTR}="true"]:focus-visible,
    [${CONTROL_PAGE_ATTR}="true"] button:focus-visible,
    [${CONTROL_PAGE_ATTR}="true"] summary:focus-visible,
    [${CONTROL_PAGE_ATTR}="true"] input:focus-visible,
    [${CONTROL_PAGE_ATTR}="true"] select:focus-visible {
      outline: 2px solid var(--agy-accent);
      outline-offset: 2px;
    }

    [${CONTROL_PAGE_ATTR}="true"] {
      position: absolute;
      inset: 0;
      z-index: 9999;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      container: agy-cp / inline-size;
      background: var(--agy-bg);
      color: var(--agy-text);
      font-family: var(--agy-font-sans);
      font-size: 13px;
      line-height: 1.45;
      -webkit-font-smoothing: antialiased;
    }
    [${CONTROL_PAGE_ATTR}="true"][data-fixed="true"] {
      position: fixed;
      z-index: 42;
    }
${buildAgyScrollbarCss(`[${CONTROL_PAGE_ATTR}="true"] .agy-cp-sidebar, [${CONTROL_PAGE_ATTR}="true"] .agy-cp-main-body`)}
    [${CONTROL_PAGE_ATTR}="true"] *,
    [${CONTROL_PAGE_ATTR}="true"] *::before,
    [${CONTROL_PAGE_ATTR}="true"] *::after {
      box-sizing: border-box;
    }
    .agy-cp-dragbar {
      height: 36px;
      flex-shrink: 0;
      -webkit-app-region: drag;
      app-region: drag;
    }
    .agy-cp-shell {
      flex: 1;
      min-height: 0;
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: auto minmax(0, 1fr);
      -webkit-app-region: no-drag;
      app-region: no-drag;
    }

    /* Left navigation column (stacked header + horizontal tabs on narrow containers) */
    .agy-cp-sidebar {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 8px 14px 10px;
      border-block-end: 1px solid var(--agy-hairline);
      background: color-mix(in srgb, var(--agy-surface) 55%, var(--agy-bg));
      min-width: 0;
    }
    .agy-cp-sidebar-top {
      display: flex;
      flex-direction: column;
      gap: 10px;
      min-width: 0;
    }
    .agy-cp-sidebar-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .agy-cp-brand {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
    }
    .agy-cp-brand-icon {
      width: 30px;
      height: 30px;
      border-radius: var(--agy-radius-card);
      flex-shrink: 0;
      display: grid;
      place-items: center;
      color: var(--agy-accent);
      background: var(--agy-accent-soft);
      border: 1px solid var(--agy-accent-border);
    }
    .agy-cp-brand-title {
      margin: 0;
      font-size: 14.5px;
      font-weight: 600;
      letter-spacing: -0.01em;
      display: flex;
      align-items: baseline;
      gap: 6px;
      line-height: 1.25;
      white-space: nowrap;
    }
    .agy-cp-ver {
      font-size: 11px;
      font-weight: 500;
      color: var(--agy-muted);
      font-variant-numeric: tabular-nums;
    }
    .agy-cp-badge {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 11px;
      font-weight: 500;
      padding: 3px 9px;
      border-radius: var(--agy-radius-pill);
      border: 1px solid var(--agy-border);
      background: var(--agy-subtle);
      color: var(--agy-muted);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      width: fit-content;
    }
    .agy-cp-badge.ok { color: var(--agy-ok); background: var(--agy-ok-soft); border-color: var(--agy-ok-border); }
    .agy-cp-badge.warn { color: var(--agy-warn); background: var(--agy-warn-soft); border-color: var(--agy-warn-border); }
    .agy-cp-badge.err { color: var(--agy-err); background: var(--agy-err-soft); border-color: var(--agy-err-border); }
    .agy-cp-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: currentColor;
      flex-shrink: 0;
    }
    .agy-cp-sidebar-nav {
      display: flex;
      flex-direction: row;
      align-items: center;
      gap: 4px;
      overflow-x: auto;
      padding-block: 1px;
      min-width: 0;
    }
    .agy-cp-nav-group {
      display: contents;
    }
    .agy-cp-nav-item {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 6px 10px;
      border-radius: var(--agy-radius-ctrl);
      border: 1px solid transparent;
      background: transparent;
      color: var(--agy-muted);
      font: inherit;
      font-size: 12.5px;
      font-weight: 500;
      text-align: start;
      white-space: nowrap;
      flex-shrink: 0;
      cursor: pointer;
      user-select: none;
      transition: background-color 0.12s ease, color 0.12s ease, border-color 0.12s ease;
    }
    .agy-cp-nav-item svg {
      flex-shrink: 0;
    }
    @media (hover: hover) {
      .agy-cp-nav-item:not(.is-active):hover {
        background: var(--agy-hover);
        color: var(--agy-text);
      }
    }
    .agy-cp-nav-item.is-active {
      background: var(--agy-accent-soft);
      color: var(--agy-accent);
      border-color: var(--agy-accent-border);
      font-weight: 600;
    }
    .agy-cp-nav-pill {
      margin-inline-start: auto;
      font-size: 10.5px;
      font-weight: 600;
      padding: 1px 6px;
      border-radius: var(--agy-radius-pill);
      background: var(--agy-subtle);
      color: var(--agy-muted);
      border: 1px solid var(--agy-hairline);
      font-variant-numeric: tabular-nums;
      line-height: 1.35;
    }
    .agy-cp-nav-pill.is-ok { color: var(--agy-ok); background: var(--agy-ok-soft); border-color: var(--agy-ok-border); }
    .agy-cp-nav-pill.is-warn { color: var(--agy-warn); background: var(--agy-warn-soft); border-color: var(--agy-warn-border); }
    .agy-cp-nav-pill.is-err { color: var(--agy-err); background: var(--agy-err-soft); border-color: var(--agy-err-border); }
    .agy-cp-nav-pill.is-accent { color: var(--agy-accent); background: var(--agy-accent-soft); border-color: var(--agy-accent-border); }

    /* Right workspace pane */
    .agy-cp-main {
      min-width: 0;
      min-height: 0;
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    .agy-cp-main-head {
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
      padding: 10px 16px;
      border-block-end: 1px solid var(--agy-hairline);
      background: var(--agy-bg);
    }
    .agy-cp-main-title-row {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      min-width: 0;
    }
    .agy-cp-main-title {
      margin: 0;
      font-size: 15.5px;
      font-weight: 600;
      letter-spacing: -0.01em;
      line-height: 1.25;
      color: var(--agy-text);
    }
    .agy-cp-main-head-right {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      margin-inline-start: auto;
    }
    .agy-cp-head-controls {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .agy-cp-toast {
      margin: 8px 16px 0;
      padding: 7px 11px;
      border-radius: var(--agy-radius-card);
      font-size: 12px;
      color: inherit;
      background: var(--agy-subtle);
      border: 1px solid var(--agy-hairline);
      flex-shrink: 0;
    }
    .agy-cp-main-body {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      scrollbar-gutter: stable;
      overscroll-behavior: contain;
      scroll-padding-block-start: 16px;
      padding: 14px 16px 32px;
      container: agy-cp-main / inline-size;
    }
    .agy-cp-pane {
      max-width: 1080px;
      width: 100%;
      margin-inline: auto;
      display: flex;
      flex-direction: column;
      gap: 14px;
      min-width: 0;
    }
    .agy-cp-recovery-slot,
    .agy-cp-section-slot {
      display: flex;
      flex-direction: column;
      gap: 14px;
      min-width: 0;
    }

    /* Inner responsive split layouts */
    .agy-cp-overview-grid,
    .agy-cp-usage-split,
    .agy-cp-settings-grid {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 14px;
      align-items: start;
    }
    .agy-cp-col {
      display: flex;
      flex-direction: column;
      gap: 12px;
      min-width: 0;
    }

    /* Outer split media fallback + container query */
    @media (min-width: 760px) {
      .agy-cp-shell {
        grid-template-columns: 224px minmax(0, 1fr);
        grid-template-rows: minmax(0, 1fr);
      }
      .agy-cp-sidebar {
        justify-content: space-between;
        overflow-y: auto;
        overscroll-behavior: contain;
        scrollbar-gutter: stable;
        padding: 14px 10px 14px;
        border-block-end: none;
        border-inline-end: 1px solid var(--agy-hairline);
      }
      .agy-cp-sidebar-head {
        flex-direction: column;
        align-items: flex-start;
        padding-inline: 4px;
      }
      .agy-cp-sidebar-nav {
        flex-direction: column;
        align-items: stretch;
        overflow-x: visible;
        gap: 2px;
      }
      .agy-cp-nav-group {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .agy-cp-nav-group + .agy-cp-nav-group {
        margin-block-start: 8px;
        padding-block-start: 8px;
        border-block-start: 1px solid var(--agy-hairline);
      }
      .agy-cp-nav-item {
        width: 100%;
      }
      .agy-cp-main-head {
        padding: 12px 24px;
      }
      .agy-cp-toast {
        margin: 10px 24px 0;
      }
      .agy-cp-main-body {
        padding: 16px 24px 36px;
      }
      .agy-cp-overview-grid {
        grid-template-columns: minmax(0, 1.35fr) minmax(0, 0.9fr);
      }
      .agy-cp-usage-split.has-recent {
        grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
      }
      .agy-cp-settings-grid {
        grid-template-columns: minmax(0, 1.3fr) minmax(0, 0.85fr);
      }
    }
    @supports (container-type: inline-size) {
      @media (min-width: 760px) {
        .agy-cp-shell {
          grid-template-columns: minmax(0, 1fr);
          grid-template-rows: auto minmax(0, 1fr);
        }
        .agy-cp-sidebar {
          justify-content: flex-start;
          overflow-y: visible;
          padding: 8px 14px 10px;
          border-inline-end: none;
          border-block-end: 1px solid var(--agy-hairline);
        }
        .agy-cp-sidebar-head {
          flex-direction: row;
          align-items: center;
          padding-inline: 0;
        }
        .agy-cp-sidebar-nav {
          flex-direction: row;
          align-items: center;
          overflow-x: auto;
          gap: 4px;
        }
        .agy-cp-nav-group {
          display: contents;
        }
        .agy-cp-nav-group + .agy-cp-nav-group {
          margin-block-start: 0;
          padding-block-start: 0;
          border-block-start: none;
        }
        .agy-cp-nav-item {
          width: auto;
        }
        .agy-cp-main-head {
          padding: 10px 16px;
        }
        .agy-cp-toast {
          margin: 8px 16px 0;
        }
        .agy-cp-main-body {
          padding: 14px 16px 32px;
        }
        .agy-cp-overview-grid,
        .agy-cp-usage-split.has-recent,
        .agy-cp-settings-grid {
          grid-template-columns: minmax(0, 1fr);
        }
      }
      @container agy-cp (min-width: 760px) {
        .agy-cp-shell {
          grid-template-columns: 224px minmax(0, 1fr);
          grid-template-rows: minmax(0, 1fr);
        }
        .agy-cp-sidebar {
          justify-content: space-between;
          overflow-y: auto;
          overscroll-behavior: contain;
          scrollbar-gutter: stable;
          padding: 14px 10px 14px;
          border-block-end: none;
          border-inline-end: 1px solid var(--agy-hairline);
        }
        .agy-cp-sidebar-head {
          flex-direction: column;
          align-items: flex-start;
          padding-inline: 4px;
        }
        .agy-cp-sidebar-nav {
          flex-direction: column;
          align-items: stretch;
          overflow-x: visible;
          gap: 2px;
        }
        .agy-cp-nav-group {
          display: flex;
          flex-direction: column;
          gap: 2px;
        }
        .agy-cp-nav-group + .agy-cp-nav-group {
          margin-block-start: 8px;
          padding-block-start: 8px;
          border-block-start: 1px solid var(--agy-hairline);
        }
        .agy-cp-nav-item {
          width: 100%;
        }
        .agy-cp-main-head {
          padding: 12px 24px;
        }
        .agy-cp-toast {
          margin: 10px 24px 0;
        }
        .agy-cp-main-body {
          padding: 16px 24px 36px;
        }
      }
      @container agy-cp-main (min-width: 700px) {
        .agy-cp-overview-grid {
          grid-template-columns: minmax(0, 1.35fr) minmax(0, 0.9fr);
        }
      }
      @container agy-cp-main (min-width: 680px) {
        .agy-cp-usage-split.has-recent {
          grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
        }
        .agy-cp-settings-grid {
          grid-template-columns: minmax(0, 1.3fr) minmax(0, 0.85fr);
        }
      }
    }

    .agy-cp-card {
      border: 1px solid var(--agy-border);
      border-radius: var(--agy-radius-outer);
      padding: 14px;
      background: var(--agy-surface);
      color: var(--agy-card-text);
      box-shadow: var(--agy-shadow-card);
      display: flex;
      flex-direction: column;
      gap: 10px;
      min-width: 0;
    }
    .agy-cp-card.is-settings {
      padding: 10px;
      gap: 4px;
    }
    .agy-cp-card.is-warn {
      border-color: var(--agy-warn-border);
      background: var(--agy-warn-soft);
    }
    .agy-cp-card-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .agy-cp-card-title {
      font-size: 13px;
      font-weight: 600;
      color: inherit;
    }
    .agy-cp-feature-list {
      display: flex;
      flex-direction: column;
      gap: 4px;
      transition: opacity 0.16s ease;
    }
    .agy-cp-feature-list.is-disabled { opacity: 0.52; }
    .agy-cp-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 9px;
      border-radius: var(--agy-radius-card);
      cursor: pointer;
      user-select: none;
      transition: background-color 0.12s ease;
    }
    .agy-cp-row.is-master {
      background: var(--agy-subtle);
      border: 1px solid var(--agy-hairline);
    }
    .agy-cp-feature-list.is-disabled .agy-cp-row { cursor: not-allowed; }
    @media (hover: hover) {
      .agy-cp-row.is-master:hover,
      .agy-cp-feature-list:not(.is-disabled) .agy-cp-row:hover {
        background: var(--agy-hover);
      }
    }
    .agy-cp-row-main {
      display: flex;
      align-items: flex-start;
      gap: 9px;
      min-width: 0;
      flex: 1;
    }
    .agy-cp-icon-chip {
      width: 24px;
      height: 24px;
      border-radius: var(--agy-radius-ctrl);
      flex-shrink: 0;
      display: grid;
      place-items: center;
      margin-top: 1px;
      color: var(--agy-muted);
      background: var(--agy-subtle);
      border: 1px solid var(--agy-hairline);
    }
    .agy-cp-row.is-master .agy-cp-icon-chip {
      color: var(--agy-accent);
      background: var(--agy-accent-soft);
      border-color: var(--agy-accent-border);
    }
    .agy-cp-row-copy { min-width: 0; flex: 1; }
    .agy-cp-row-title-line {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;
    }
    .agy-cp-row-title {
      font-weight: 500;
      font-size: 12.5px;
      line-height: 1.35;
      color: inherit;
    }
    .agy-cp-row-desc {
      font-size: 11.5px;
      line-height: 1.4;
      color: var(--agy-muted);
      margin-top: 2px;
    }
    .agy-cp-mode-tag {
      font-size: 10.5px;
      font-weight: 500;
      padding: 1px 6px;
      border-radius: var(--agy-radius-pill);
      color: var(--agy-ok);
      background: var(--agy-ok-soft);
      border: 1px solid var(--agy-ok-border);
      line-height: 1.35;
      white-space: nowrap;
    }
    .agy-cp-switch {
      position: relative;
      display: inline-block;
      width: 34px;
      height: 20px;
      flex-shrink: 0;
    }
    .agy-cp-switch input {
      position: absolute;
      opacity: 0;
      width: 100%;
      height: 100%;
      margin: 0;
      cursor: pointer;
    }
    .agy-cp-slider {
      position: absolute;
      inset: 0;
      border-radius: var(--agy-radius-pill);
      pointer-events: none;
      background: var(--muted, color-mix(in srgb, var(--foreground, var(--agy-fg-fallback)) 20%, transparent));
      transition: background-color 0.16s ease;
    }
    .agy-cp-slider::before {
      content: "";
      position: absolute;
      left: 2.5px;
      top: 2.5px;
      width: 15px;
      height: 15px;
      border-radius: 50%;
      background: #ffffff;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.24);
      transition: transform 0.16s cubic-bezier(0.2, 0.8, 0.2, 1);
    }
    .agy-cp-switch input:checked + .agy-cp-slider { background: var(--agy-accent); }
    .agy-cp-switch input:checked + .agy-cp-slider::before { transform: translateX(14px); }
    .agy-cp-switch input:disabled { cursor: not-allowed; }
    .agy-cp-switch input:disabled + .agy-cp-slider { opacity: 0.45; }

    .agy-cp-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      border: 1px solid var(--agy-border);
      background: var(--agy-subtle);
      color: inherit;
      border-radius: var(--agy-radius-ctrl);
      padding: 6px 11px;
      font: inherit;
      font-size: 12px;
      font-weight: 500;
      line-height: 1.3;
      cursor: pointer;
      white-space: nowrap;
      transition: background-color 0.12s ease, border-color 0.12s ease, filter 0.12s ease;
    }
    .agy-cp-btn:disabled { opacity: 0.5; cursor: wait; }
    .agy-cp-btn.primary {
      background: var(--agy-accent);
      color: var(--agy-accent-fg);
      border-color: transparent;
    }
    .agy-cp-btn.danger {
      background: var(--agy-err);
      color: var(--agy-err-fg);
      border-color: transparent;
    }
    .agy-cp-btn.ghost {
      background: transparent;
      border-color: transparent;
      color: var(--agy-muted);
    }
    @media (hover: hover) {
      .agy-cp-btn:not(:disabled):hover { background: var(--agy-hover); color: inherit; }
      .agy-cp-btn.primary:not(:disabled):hover { background: var(--agy-accent); color: var(--agy-accent-fg); filter: brightness(1.08); }
      .agy-cp-btn.danger:not(:disabled):hover { background: var(--agy-err); color: var(--agy-err-fg); filter: brightness(1.08); }
    }
    .agy-cp-icon-btn {
      width: 28px;
      height: 28px;
      padding: 0;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border: 1px solid var(--agy-hairline);
      border-radius: var(--agy-radius-ctrl);
      background: var(--agy-subtle);
      color: var(--agy-muted);
      font-size: 14px;
      line-height: 1;
      cursor: pointer;
      transition: background-color 0.12s ease, color 0.12s ease;
    }
    @media (hover: hover) {
      .agy-cp-icon-btn:hover { background: var(--agy-hover); color: var(--agy-text); }
    }
    .agy-cp-actions {
      display: flex;
      align-items: center;
      gap: 7px;
      flex-wrap: wrap;
    }
    .agy-cp-update-box {
      padding: 9px 10px;
      border-radius: var(--agy-radius-card);
      border: 1px solid var(--agy-hairline);
      background: var(--agy-subtle);
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .agy-cp-update-box.has-update {
      border-color: var(--agy-accent-border);
      background: var(--agy-accent-soft);
    }
    .agy-cp-commit-list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .agy-cp-commit-item {
      display: flex;
      align-items: baseline;
      gap: 6px;
      font-size: 11.5px;
      min-width: 0;
    }
    .agy-cp-commit-sha {
      font-family: var(--agy-font-mono);
      font-size: 10.5px;
      padding: 1px 5px;
      border-radius: var(--agy-radius-chip);
      color: var(--agy-muted);
      background: var(--agy-surface);
      border: 1px solid var(--agy-hairline);
      flex-shrink: 0;
    }
    .agy-cp-commit-subj {
      color: var(--agy-muted);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .agy-cp-cmd-box {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 6px 8px;
      border-radius: var(--agy-radius-card);
      border: 1px solid var(--agy-border);
      background: var(--agy-surface);
    }
    .agy-cp-cmd-text {
      font-family: var(--agy-font-mono);
      font-size: 11px;
      word-break: break-all;
      user-select: all;
      color: inherit;
    }
    .agy-cp-kpi {
      padding: 9px 11px;
      border-radius: var(--agy-radius-card);
      border: 1px solid var(--agy-hairline);
      background: var(--agy-surface);
      box-shadow: var(--agy-shadow-card);
    }
    .agy-cp-kpi-lbl { font-size: 10.5px; color: var(--agy-muted); }
    .agy-cp-kpi-val {
      margin-top: 2px;
      font-size: 14px;
      font-weight: 600;
      color: inherit;
      font-variant-numeric: tabular-nums;
    }
    .agy-cp-kpi-sub {
      margin-top: 2px;
      font-size: 10.5px;
      color: var(--agy-muted);
      font-variant-numeric: tabular-nums;
    }
    .agy-cp-details {
      border: 1px solid var(--agy-hairline);
      border-radius: var(--agy-radius-card);
      background: var(--agy-subtle);
      color: var(--agy-card-text);
      overflow: hidden;
    }
    .agy-cp-details.is-diag {
      border-radius: var(--agy-radius-outer);
      border-color: var(--agy-border);
      background: var(--agy-surface);
      color: var(--agy-card-text);
      box-shadow: var(--agy-shadow-card);
    }
    .agy-cp-details.has-error { border-color: var(--agy-err-border); }
    .agy-cp-details summary {
      list-style: none;
      padding: 8px 11px;
      font-size: 12px;
      font-weight: 600;
      color: inherit;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      transition: background-color 0.12s ease;
    }
    .agy-cp-details summary::after {
      content: "›";
      font-size: 14px;
      line-height: 1;
      color: var(--agy-muted);
      transition: transform 0.14s ease;
    }
    .agy-cp-details[open] summary::after { transform: rotate(90deg); }
    @media (hover: hover) {
      .agy-cp-details summary:hover { background: var(--agy-hover); }
    }
    .agy-cp-details summary::-webkit-details-marker { display: none; }
    .agy-cp-details-body {
      border-top: 1px solid var(--agy-hairline);
      padding: 9px 11px;
      display: flex;
      flex-direction: column;
      gap: 6px;
      font-size: 11px;
      color: var(--agy-muted);
      font-variant-numeric: tabular-nums;
    }
    .agy-cp-diag-body {
      font-family: var(--agy-font-mono);
      word-break: break-all;
    }
    .agy-cp-pills { display: flex; flex-wrap: wrap; gap: 5px; }
    .agy-cp-pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 8px;
      border-radius: var(--agy-radius-chip);
      font-size: 11px;
      border: 1px solid var(--agy-border);
      background: var(--agy-subtle);
      color: var(--agy-muted);
    }
    .agy-cp-pill.ok {
      border-color: var(--agy-ok-border);
      background: var(--agy-ok-soft);
      color: var(--agy-ok);
    }
    .agy-cp-diag-error {
      padding: 6px 8px;
      border-radius: var(--agy-radius-ctrl);
      border: 1px solid var(--agy-err-border);
      background: var(--agy-err-soft);
      color: var(--agy-err);
    }
    .agy-cp-empty {
      font-size: 12px;
      color: var(--agy-muted);
      padding: 14px 6px;
      text-align: center;
    }
    .agy-cp-hidden { display: none !important; }
    .agy-cp-seg {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 2px;
      border-radius: 8px;
      border: 1px solid var(--agy-hairline);
      background: var(--agy-subtle);
    }
    .agy-cp-seg-btn {
      border: none;
      background: transparent;
      color: var(--agy-muted);
      font-size: 11px;
      font-weight: 500;
      padding: 3px 8px;
      border-radius: 6px;
      cursor: pointer;
      white-space: nowrap;
    }
    .agy-cp-seg-btn.is-active {
      background: var(--agy-surface);
      color: var(--agy-text);
      font-weight: 600;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
    }
    .agy-cp-speed-status {
      font-size: 10.5px;
      font-weight: 600;
      padding: 2px 7px;
      border-radius: var(--agy-radius-pill);
      border: 1px solid var(--agy-border);
      background: var(--agy-subtle);
      color: var(--agy-muted);
      white-space: nowrap;
    }
    .agy-cp-speed-status.status-fast {
      color: var(--agy-ok);
      background: var(--agy-ok-soft);
      border-color: var(--agy-ok-border);
    }
    .agy-cp-speed-status.status-slow {
      color: var(--agy-warn);
      background: var(--agy-warn-soft);
      border-color: var(--agy-warn-border);
    }
    .agy-cp-speed-status.status-degraded {
      color: var(--agy-err);
      background: var(--agy-err-soft);
      border-color: var(--agy-err-border);
    }
    .agy-cp-speed-diag {
      padding: 8px 11px;
      border-radius: var(--agy-radius-card);
      border: 1px solid var(--agy-hairline);
      background: var(--agy-surface);
      color: var(--agy-muted);
      font-size: 12px;
      line-height: 1.45;
    }
    .agy-cp-speed-diag.is-warn {
      border-color: var(--agy-warn-border);
      background: var(--agy-warn-soft);
      color: var(--agy-text);
    }
    .agy-cp-speed-diag.is-err {
      border-color: var(--agy-err-border);
      background: var(--agy-err-soft);
      color: var(--agy-text);
    }
    .agy-cp-speed-kpis {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
    }
    .agy-cp-speed-table {
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .agy-cp-speed-model-row {
      display: grid;
      grid-template-columns: minmax(90px, 1fr) auto auto;
      align-items: center;
      gap: 8px;
      padding: 6px 10px;
      border-radius: var(--agy-radius-card);
      border: 1px solid var(--agy-hairline);
      background: var(--agy-subtle);
      font-size: 11px;
      font-variant-numeric: tabular-nums;
    }
    .agy-cp-speed-model-row .is-hide-sm {
      display: none;
    }
    @media (min-width: 560px) {
      .agy-cp-speed-kpis {
        grid-template-columns: repeat(4, minmax(0, 1fr));
      }
      .agy-cp-speed-model-row {
        grid-template-columns: minmax(120px, 1.5fr) auto auto auto;
      }
      .agy-cp-speed-model-row .is-hide-sm {
        display: initial;
      }
    }
    @supports (container-type: inline-size) {
      @media (min-width: 560px) {
        .agy-cp-speed-kpis {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
        .agy-cp-speed-model-row {
          grid-template-columns: minmax(90px, 1fr) auto auto;
        }
        .agy-cp-speed-model-row .is-hide-sm {
          display: none;
        }
      }
      @container agy-cp-main (min-width: 560px) {
        .agy-cp-speed-kpis {
          grid-template-columns: repeat(4, minmax(0, 1fr));
        }
        .agy-cp-speed-model-row {
          grid-template-columns: minmax(120px, 1.5fr) auto auto auto;
        }
        .agy-cp-speed-model-row .is-hide-sm {
          display: initial;
        }
      }
    }

    .agy-cp-skill-toolbar {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }
    .agy-cp-search-wrap {
      position: relative;
      display: flex;
      align-items: center;
      flex: 1 1 220px;
      min-width: 0;
    }
    .agy-cp-search-ico {
      position: absolute;
      inset-inline-start: 10px;
      color: var(--agy-muted);
      pointer-events: none;
      display: inline-flex;
      align-items: center;
    }
    .agy-cp-search {
      width: 100%;
      height: 32px;
      padding: 0 30px;
      border-radius: var(--agy-radius-ctrl);
      border: 1px solid var(--agy-border);
      background: var(--agy-surface);
      color: inherit;
      font-family: inherit;
      font-size: 12px;
      outline: none;
    }
    .agy-cp-search::placeholder { color: var(--agy-muted); }
    .agy-cp-search:focus { border-color: var(--agy-accent); }
    .agy-cp-search-clear {
      position: absolute;
      inset-inline-end: 6px;
      width: 20px;
      height: 20px;
      border: none;
      border-radius: 5px;
      background: transparent;
      color: var(--agy-muted);
      display: none;
      align-items: center;
      justify-content: center;
      cursor: pointer;
    }
    .agy-cp-search-clear.visible { display: inline-flex; }
    @media (hover: hover) {
      .agy-cp-search-clear:hover { background: var(--agy-subtle); color: var(--agy-text); }
    }
    .agy-cp-filter-row {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .agy-cp-filter {
      border: 1px solid transparent;
      background: var(--agy-subtle);
      color: var(--agy-muted);
      border-radius: var(--agy-radius-pill);
      padding: 4px 10px;
      font-family: inherit;
      font-size: 11px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
    }
    .agy-cp-filter.is-sort { margin-inline-start: auto; }
    @media (hover: hover) {
      .agy-cp-filter:not(.is-active):hover { background: var(--agy-hover); color: var(--agy-text); }
    }
    .agy-cp-filter.is-active {
      background: var(--agy-accent);
      color: var(--agy-accent-fg);
      font-weight: 600;
    }
    .agy-cp-banner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      padding: 8px 10px;
      border-radius: var(--agy-radius-card);
      background: var(--agy-warn-soft);
      border: 1px solid var(--agy-warn-border);
      color: var(--agy-warn);
      font-size: 12px;
    }
    .agy-cp-banner.is-err {
      background: var(--agy-err-soft);
      border-color: var(--agy-err-border);
      color: var(--agy-err);
    }
    .agy-cp-skill-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(260px, 100%), 1fr));
      gap: 10px;
    }
    .agy-cp-skill-card {
      padding: 11px 12px;
      border-radius: var(--agy-radius-card);
      border: 1px solid var(--agy-hairline);
      background: var(--agy-surface);
      color: var(--agy-card-text);
      display: flex;
      flex-direction: column;
      gap: 6px;
      min-width: 0;
      box-shadow: var(--agy-shadow-card);
    }
    .agy-cp-skill-card.is-bg {
      background: var(--agy-subtle);
      opacity: 0.92;
      box-shadow: none;
    }
    .agy-cp-skill-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 8px;
    }
    .agy-cp-skill-title {
      font-size: 12.5px;
      font-weight: 600;
      color: inherit;
      line-height: 1.35;
    }
    .agy-cp-skill-sub {
      font-family: var(--agy-font-mono);
      font-size: 10.5px;
      color: var(--agy-muted);
      margin-top: 1px;
      word-break: break-word;
    }
    .agy-cp-skill-tags {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      flex-shrink: 0;
      flex-wrap: wrap;
    }
    .agy-cp-skill-tag {
      font-size: 10px;
      font-weight: 600;
      padding: 1px 6px;
      border-radius: var(--agy-radius-pill);
      border: 1px solid var(--agy-hairline);
      background: var(--agy-subtle);
      color: var(--agy-muted);
      white-space: nowrap;
    }
    .agy-cp-skill-tag.is-high {
      color: var(--agy-ok);
      background: var(--agy-ok-soft);
      border-color: var(--agy-ok-border);
    }
    .agy-cp-skill-reason {
      font-size: 12px;
      color: var(--agy-muted);
      line-height: 1.45;
    }
    .agy-cp-skill-cmd {
      margin-top: auto;
      width: 100%;
      text-align: start;
      padding: 6px 8px;
      border-radius: var(--agy-radius-ctrl);
      border: 1px solid var(--agy-hairline);
      background: var(--agy-subtle);
      color: inherit;
      font-family: inherit;
      font-size: 11.5px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      cursor: pointer;
    }
    @media (hover: hover) {
      .agy-cp-skill-cmd:hover { border-color: var(--agy-border); background: var(--agy-hover); }
    }
    .agy-cp-skill-cmd-hint {
      font-size: 10.5px;
      color: var(--agy-muted);
      flex-shrink: 0;
    }
    .agy-cp-skill-note {
      margin-top: auto;
      font-size: 11px;
      color: var(--agy-muted);
    }
    .agy-cp-bg-toggle {
      width: 100%;
      padding: 7px 10px;
      border-radius: var(--agy-radius-ctrl);
      border: 1px dashed var(--agy-hairline);
      background: transparent;
      color: var(--agy-muted);
      font-family: inherit;
      font-size: 11.5px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      cursor: pointer;
      text-align: start;
    }
    @media (hover: hover) {
      .agy-cp-bg-toggle:hover { background: var(--agy-hover); color: var(--agy-text); border-color: var(--agy-border); }
    }
    .agy-cp-bg-divider {
      font-size: 11px;
      font-weight: 600;
      color: var(--agy-muted);
      padding: 2px 2px 0;
    }

    .agy-cp-usage-kpis {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 10px;
    }
    .agy-cp-usage-kpis .agy-cp-kpi-val {
      font-size: 17px;
      font-weight: 700;
    }
    .agy-cp-sec-title {
      font-size: 11.5px;
      font-weight: 600;
      color: var(--agy-muted);
    }
    .agy-cp-rank-list,
    .agy-cp-recent-list {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .agy-cp-rank-row {
      width: 100%;
      text-align: start;
      border: 1px solid var(--agy-hairline);
      border-radius: var(--agy-radius-card);
      padding: 8px 10px;
      background: var(--agy-subtle);
      color: var(--agy-card-text);
      font-family: inherit;
      display: flex;
      flex-direction: column;
      gap: 5px;
      cursor: pointer;
    }
    @media (hover: hover) {
      .agy-cp-rank-row:hover { border-color: var(--agy-border); background: var(--agy-hover); }
    }
    .agy-cp-bar-track {
      width: 100%;
      height: 5px;
      border-radius: 999px;
      background: var(--agy-track);
      overflow: hidden;
    }
    .agy-cp-bar-fill {
      height: 100%;
      border-radius: 999px;
      background: var(--agy-accent);
    }
    .agy-cp-recent-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 7px 10px;
      border-radius: var(--agy-radius-card);
      border: 1px solid var(--agy-hairline);
      background: var(--agy-subtle);
      color: var(--agy-card-text);
    }

    .agy-cp-inline-row {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .agy-cp-form-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
    }
    @media (max-width: 540px) {
      .agy-cp-form-grid { grid-template-columns: 1fr; }
    }
    @supports (container-type: inline-size) {
      @media (max-width: 540px) {
        .agy-cp-form-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      }
      @container agy-cp-main (max-width: 480px) {
        .agy-cp-form-grid { grid-template-columns: 1fr; }
      }
    }
    .agy-cp-field {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: 0;
    }
    .agy-cp-field label {
      font-size: 11px;
      font-weight: 600;
      color: var(--agy-muted);
    }
    .agy-cp-field input,
    .agy-cp-field select {
      width: 100%;
      height: 30px;
      padding: 0 8px;
      border-radius: var(--agy-radius-ctrl);
      border: 1px solid var(--agy-border);
      background: var(--agy-surface);
      color: var(--agy-text);
      font-family: inherit;
      font-size: 12px;
      outline: none;
    }
    .agy-cp-field input:focus,
    .agy-cp-field select:focus { border-color: var(--agy-accent); }
    .agy-cp-check-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .agy-cp-check-card {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 9px 10px;
      border-radius: var(--agy-radius-card);
      border: 1px solid var(--agy-hairline);
      background: var(--agy-subtle);
      cursor: pointer;
      user-select: none;
    }
    .agy-cp-check-card input[type="checkbox"] {
      width: 15px;
      height: 15px;
      flex-shrink: 0;
      accent-color: var(--agy-accent);
      cursor: pointer;
    }
    .agy-cp-check-title {
      font-size: 12.5px;
      font-weight: 500;
      color: var(--agy-text);
      line-height: 1.35;
    }
    .agy-cp-form-foot {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 8px;
      padding-top: 8px;
      border-top: 1px solid var(--agy-hairline);
    }
    .agy-cp-history-kpis {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 10px;
    }
    @media (max-width: 540px) {
      .agy-cp-history-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    @supports (container-type: inline-size) {
      @media (max-width: 540px) {
        .agy-cp-history-kpis { grid-template-columns: repeat(4, minmax(0, 1fr)); }
      }
      @container agy-cp-main (max-width: 540px) {
        .agy-cp-history-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      }
    }
    .agy-cp-history-kpis .agy-cp-kpi-val {
      font-size: 16px;
      font-weight: 700;
    }
    .agy-cp-history-kpis .agy-cp-kpi-sub {
      margin-top: 2px;
      font-size: 10.5px;
      color: var(--agy-muted);
      font-variant-numeric: tabular-nums;
    }
    .agy-cp-history-list {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .agy-cp-history-item summary {
      align-items: flex-start;
    }
    .agy-cp-history-sum {
      display: flex;
      flex-direction: column;
      gap: 4px;
      flex: 1;
      min-width: 0;
    }
    .agy-cp-history-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      min-width: 0;
    }
    .agy-cp-history-left {
      display: flex;
      align-items: center;
      gap: 5px;
      min-width: 0;
      flex-wrap: wrap;
    }
    .agy-cp-history-title {
      font-size: 12px;
      font-weight: 600;
      color: var(--agy-text);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      min-width: 0;
    }
    .agy-cp-history-meta {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      font-size: 11px;
      color: var(--agy-muted);
      font-variant-numeric: tabular-nums;
    }
    .agy-cp-history-time {
      font-size: 11px;
      color: var(--agy-muted);
      flex-shrink: 0;
      font-variant-numeric: tabular-nums;
    }
    .agy-cp-history-subgrid {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .agy-cp-history-pred {
      padding: 6px 8px;
      border-radius: var(--agy-radius-ctrl);
      border: 1px solid var(--agy-hairline);
      background: var(--agy-surface);
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .agy-cp-history-pred.is-adopted {
      border-color: var(--agy-ok-border);
      background: var(--agy-ok-soft);
    }
    .agy-cp-skill-tag.is-err {
      color: var(--agy-err);
      background: var(--agy-err-soft);
      border-color: var(--agy-err-border);
    }
    .agy-cp-skill-tag.is-accent {
      color: var(--agy-accent);
      background: var(--agy-accent-soft);
      border-color: var(--agy-accent-border);
    }
    @media (prefers-reduced-motion: reduce) {
      [${CONTROL_NAV_ATTR}="true"], [${CONTROL_PAGE_ATTR}="true"] * {
        transition-duration: 0.01ms !important;
      }
    }
  `;
}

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
  onOpenTerminalPage
} = {}) {
  let disposed = false;
  let navEl = null;
  let pageEl = null;
  let hostEl = null;
  let msgTimer = null;
  let relaunchConfirmTimer = null;
  let relaunchArmed = false;
  let relaunchArmedBtn = null;
  let lastOpenedError = '';
  let lastRoutePath = String(globalThis.location?.pathname || '');
  let stateReqSeq = 0;
  let speedReqSeq = 0;
  let skillsReqSeq = 0;
  let guidesReqSeq = 0;
  let usageReqSeq = 0;
  let historyReqSeq = 0;
  let skillSettingsReqSeq = 0;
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
    historyRange: 'all',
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

  let styleEl = document.getElementById?.(CONTROL_STYLE_ID) || null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = CONTROL_STYLE_ID;
    styleEl.textContent = buildControlPageCss();
    document.head?.appendChild?.(styleEl);
  }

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

  const formatCpTime = tsMs => {
    if (!tsMs) return '';
    const d = new Date(tsMs);
    const p = n => String(n).padStart(2, '0');
    return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  };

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
      const enabledCount = FEATURE_DEFS.filter(d => s[d.key] !== false).length;
      return { text: `${enabledCount}/${FEATURE_DEFS.length}`, tone: '' };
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
    const idx = SECTION_DEFS.findIndex(s => s.id === currentId);
    if (idx < 0) return;
    let nextIdx = -1;
    if (key === 'ArrowDown' || key === 'ArrowRight') nextIdx = (idx + 1) % SECTION_DEFS.length;
    else if (key === 'ArrowUp' || key === 'ArrowLeft') nextIdx = (idx - 1 + SECTION_DEFS.length) % SECTION_DEFS.length;
    else if (key === 'Home') nextIdx = 0;
    else if (key === 'End') nextIdx = SECTION_DEFS.length - 1;
    if (nextIdx < 0) return;
    e.preventDefault?.();
    const targetId = SECTION_DEFS[nextIdx].id;
    setActiveSection(targetId);
    shellRefs?.sidebarNavEl?.querySelector?.(`[data-cp-section="${targetId}"]`)?.focus?.();
  };

  const setActiveSection = (nextSection, { resetScroll = true } = {}) => {
    const target = normalizeSection(nextSection);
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
            createAgyEl('div', { cls: 'agy-cp-brand-icon' }, createAgySvg(16, ICON_BRAND, { strokeWidth: 1.75 })),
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
    for (const grpId of SECTION_GROUPS) {
      const items = SECTION_DEFS.filter(sec => sec.group === grpId);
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

  function renderRecoveryBanner() {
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
        createAgySvg(15, ICON_WARN, { strokeWidth: 1.9 }),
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
        icon: ICON_MASTER,
        checked: masterEnabled,
        disabled: false,
        onChange: val => { void updateSettings({ enabled: val }); }
      }),
      createAgyEl('div', { cls: `agy-cp-feature-list${masterEnabled ? '' : ' is-disabled'}` },
        FEATURE_DEFS.map(def => {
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
        pills.push(
          [`图标轨: ${f.sidebarHoverRail || 'native'}`, f.sidebarHoverRail === 'collapsed' || f.sidebarHoverRail === 'floating'],
          [`空工作区: ${f.keepEmptyWorkspaces || 'idle'}`, f.keepEmptyWorkspaces === 'active'],
          [`顶栏标签: ${f.topBarUnifiedTabs || 'idle'}`, f.topBarUnifiedTabs === 'maximized' || f.topBarUnifiedTabs === 'conversation'],
          [`浏览器顶栏: ${f.browserToolbar || 'idle'}`, f.browserToolbar === 'mounted' || f.browserToolbar === 'emulating'],
          [`Skill 浮层: ${f.skillCopilot || 'idle'}`, f.skillCopilot === 'mounted' || f.skillCopilot === 'open'],
          [`Pi 终端: ${f.terminalConversations || 'idle'}`, f.terminalConversations === 'mounted' || f.terminalConversations === 'active' || f.terminalConversations === 'open']
        );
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
    if (state.speedData?.summary) {
      shellRefs.mainHeadStatusEl.className = `agy-cp-speed-status status-${state.speedData.summary.status || 'idle'}`;
      shellRefs.mainHeadStatusEl.textContent = state.speedData.summary.statusLabel || '正常';
    }

    headControls.appendChild(createAgyEl('div', { cls: 'agy-cp-seg' },
      [
        { id: 'today', range: 'today', scope: 'all', label: '今天' },
        { id: '7d', range: '7d', scope: 'all', label: '7天' },
        { id: '30d', range: '30d', scope: 'all', label: '30天' },
        { id: 'current', range: 'all', scope: 'current', label: '当前对话' }
      ].map(opt => {
        const active = opt.scope === 'current'
          ? state.speedScope === 'current'
          : (state.speedScope === 'all' && state.speedRange === opt.range);
        return createAgyEl('button', {
          type: 'button',
          cls: `agy-cp-seg-btn${active ? ' is-active' : ''}`,
          text: opt.label,
          attrs: { 'data-cp-speed-filter': opt.id },
          on: {
            click: () => {
              state.speedRange = opt.range;
              state.speedScope = opt.scope;
              renderActiveSection({ preserveScroll: true });
              void loadSpeedData(false);
            }
          }
        });
      })
    ));

    headControls.appendChild(createAgyEl('button', {
      type: 'button',
      cls: 'agy-cp-icon-btn',
      title: '刷新运行速度统计',
      text: '↻',
      attrs: { 'data-cp-speed-refresh': 'true', 'aria-label': '刷新运行速度统计' },
      on: { click: () => { void loadSpeedData(true); } }
    }));

    const container = reuseSectionContainer(slot, 'agy-kit-page-speed-card');

    const data = state.speedData;
    const s = data?.summary;
    if (state.speedLoading && !data) {
      container.appendChild(createAgyEl('div', { cls: 'agy-cp-card' },
        createAgyEl('div', { cls: 'agy-cp-empty', text: '加载中…' })
      ));
      return;
    }
    if (state.speedError && !data) {
      container.appendChild(createAgyEl('div', { cls: 'agy-cp-card' },
        createAgyEl('div', { cls: 'agy-cp-empty', text: `加载失败：${state.speedError}` })
      ));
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

    const kpiItems = [
      ['有效速度', formatAgyTps(s.effectiveTps), s.streamTps > 0 ? `流式 ${formatAgyTps(s.streamTps)}` : `${s.llmCount} 步`],
      ['单步中位', formatAgyDuration(s.medianLatencyMs), `P90 ${formatAgyDuration(s.p90LatencyMs)} · 最慢 ${formatAgyDuration(s.maxLatencyMs)}`],
      ['首字 TTFT', s.medianTtftMs > 0 ? formatAgyDuration(s.medianTtftMs) : '—', s.p90TtftMs > 0 ? `P90 ${formatAgyDuration(s.p90TtftMs)} · 缓存 ${s.cacheHitRatio ?? 0}%` : `缓存 ${s.cacheHitRatio ?? 0}%`],
      ['工具 / 异常', s.toolCount > 0 ? formatAgyDuration(s.medianToolMs) : '0', `异常 ${s.errorCount || 0} · ${s.conversationCount || 0} 会话`]
    ];
    container.appendChild(createAgyEl('div', { cls: 'agy-cp-speed-kpis' },
      kpiItems.map(([lbl, val, sub]) => createAgyEl('div', { cls: 'agy-cp-kpi' },
        createAgyEl('div', { cls: 'agy-cp-kpi-lbl', text: lbl }),
        createAgyEl('div', { cls: 'agy-cp-kpi-val', text: val }),
        createAgyEl('div', { cls: 'agy-cp-kpi-sub', text: sub })
      ))
    ));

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
            createAgyEl('span', { text: formatCpTime(e.at), style: { flexShrink: '0' } })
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
    shellRefs.mainHeadStatusEl.className = 'agy-cp-pill';
    shellRefs.mainHeadStatusEl.setAttribute('data-cp-skills-count', 'true');
    shellRefs.mainHeadStatusEl.textContent = `${getActionSkills().length} 个可用`;

    headControls.appendChild(createAgyEl('button', {
      type: 'button',
      cls: 'agy-cp-icon-btn',
      title: '刷新 Skill 指南',
      text: '↻',
      attrs: { 'data-cp-skills-refresh': 'true', 'aria-label': '刷新 Skill 指南' },
      on: { click: () => { void loadSkillsData(true); } }
    }));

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

    if (state.skillsLoading && !state.skillsItems.length) {
      body.appendChild(createAgyEl('div', { cls: 'agy-cp-card' },
        createAgyEl('div', { cls: 'agy-cp-empty', text: '加载中…' })
      ));
      return;
    }

    if (state.skillsError && !state.skillsItems.length) {
      body.appendChild(createAgyEl('div', { cls: 'agy-cp-banner is-err' },
        createAgyEl('span', { text: state.skillsError }),
        createAgyEl('button', {
          type: 'button',
          cls: 'agy-cp-btn',
          text: '重试',
          on: { click: () => { void loadSkillsData(true); } }
        })
      ));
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
    headControls.appendChild(createAgyEl('div', { cls: 'agy-cp-seg' },
      [['all', '全部对话'], ['current', '当前对话']].map(([val, label]) => createAgyEl('button', {
        type: 'button',
        cls: `agy-cp-seg-btn${state.usageScope === val ? ' is-active' : ''}`,
        attrs: { 'data-cp-usage-scope': val },
        text: label,
        on: {
          click: () => {
            state.usageScope = val;
            renderActiveSection({ preserveScroll: true });
            void loadUsageData(false);
          }
        }
      }))
    ));
    headControls.appendChild(createAgyEl('div', { cls: 'agy-cp-seg' },
      [['all', '全部'], ['7d', '7天'], ['30d', '30天']].map(([val, label]) => createAgyEl('button', {
        type: 'button',
        cls: `agy-cp-seg-btn${state.usageRange === val ? ' is-active' : ''}`,
        attrs: { 'data-cp-usage-range': val },
        text: label,
        on: {
          click: () => {
            state.usageRange = val;
            renderActiveSection({ preserveScroll: true });
            void loadUsageData(false);
          }
        }
      }))
    ));
    headControls.appendChild(createAgyEl('button', {
      type: 'button',
      cls: 'agy-cp-icon-btn',
      title: '刷新使用统计',
      text: '↻',
      attrs: { 'data-cp-usage-refresh': 'true', 'aria-label': '刷新使用统计' },
      on: { click: () => { void loadUsageData(true); } }
    }));

    const body = reuseSectionContainer(slot, 'agy-kit-page-usage-card');

    if (state.usageLoading && !state.usageData) {
      body.appendChild(createAgyEl('div', { cls: 'agy-cp-card' },
        createAgyEl('div', { cls: 'agy-cp-empty', text: '加载中…' })
      ));
      return;
    }

    if (state.usageError) {
      body.appendChild(createAgyEl('div', { cls: 'agy-cp-banner is-err' },
        createAgyEl('span', { text: state.usageError }),
        createAgyEl('button', {
          type: 'button',
          cls: 'agy-cp-btn',
          text: '重试',
          on: { click: () => { void loadUsageData(true); } }
        })
      ));
      return;
    }

    const data = state.usageData || { summary: {}, ranking: [], recent: [] };
    const sum = data.summary || {};

    body.appendChild(createAgyEl('div', { cls: 'agy-cp-usage-kpis' },
      [
        [sum.totalUses || 0, '总调用'],
        [sum.uniqueSkills || 0, '已用 Skill'],
        [sum.totalConversations || 0, '覆盖对话']
      ].map(([val, lbl]) => createAgyEl('div', { cls: 'agy-cp-kpi' },
        createAgyEl('div', { cls: 'agy-cp-kpi-lbl', text: lbl }),
        createAgyEl('div', { cls: 'agy-cp-kpi-val', text: String(val) })
      ))
    ));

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
    headControls.appendChild(createAgyEl('div', { cls: 'agy-cp-seg' },
      [['all', '全部对话'], ['current', '当前对话']].map(([val, label]) => createAgyEl('button', {
        type: 'button',
        cls: `agy-cp-seg-btn${state.historyScope === val ? ' is-active' : ''}`,
        attrs: { 'data-cp-history-scope': val },
        text: label,
        on: {
          click: () => {
            state.historyScope = val;
            renderActiveSection({ preserveScroll: true });
            void loadHistoryData(false);
          }
        }
      }))
    ));
    headControls.appendChild(createAgyEl('div', { cls: 'agy-cp-seg' },
      [
        ['all', '全部'],
        ['predict', '预测'],
        ['context_eval', '评估'],
        ['handoff', '交接']
      ].map(([val, label]) => createAgyEl('button', {
        type: 'button',
        cls: `agy-cp-seg-btn${state.historyKind === val ? ' is-active' : ''}`,
        attrs: { 'data-cp-history-kind': val },
        text: label,
        on: {
          click: () => {
            state.historyKind = val;
            renderActiveSection({ preserveScroll: true });
            void loadHistoryData(false);
          }
        }
      }))
    ));
    headControls.appendChild(createAgyEl('button', {
      type: 'button',
      cls: 'agy-cp-icon-btn',
      title: '刷新运行记录',
      text: '↻',
      attrs: { 'data-cp-history-refresh': 'true', 'aria-label': '刷新运行记录' },
      on: { click: () => { void loadHistoryData(true); } }
    }));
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

    if (state.historyLoading && !state.historyData) {
      body.appendChild(createAgyEl('div', { cls: 'agy-cp-card' },
        createAgyEl('div', { cls: 'agy-cp-empty', text: '加载中…' })
      ));
      return;
    }

    if (state.historyError && !state.historyData) {
      body.appendChild(createAgyEl('div', { cls: 'agy-cp-banner is-err' },
        createAgyEl('span', { text: state.historyError }),
        createAgyEl('button', {
          type: 'button',
          cls: 'agy-cp-btn',
          text: '重试',
          on: { click: () => { void loadHistoryData(true); } }
        })
      ));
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

    body.appendChild(createAgyEl('div', { cls: 'agy-cp-history-kpis' },
      [
        [String(sum.totalRuns || 0), '运行次数', runSub],
        [`${tokenPrefix}${formatCpTokens(sum.totalTokens || 0)}`, '累计 Token', `入 ${formatCpTokens(sum.totalInputTokens || 0)} / 出 ${formatCpTokens(sum.totalOutputTokens || 0)}`],
        [sum.avgDurationMs > 0 ? formatAgyDuration(sum.avgDurationMs) : '—', '平均耗时', sum.totalDurationMs > 0 ? `累计 ${formatAgyDuration(sum.totalDurationMs)}` : '暂无耗时'],
        [adoptVal, '预测采纳', adoptSub]
      ].map(([val, lbl, sub]) => createAgyEl('div', { cls: 'agy-cp-kpi' },
        createAgyEl('div', { cls: 'agy-cp-kpi-lbl', text: lbl }),
        createAgyEl('div', { cls: 'agy-cp-kpi-val', text: val }),
        createAgyEl('div', { cls: 'agy-cp-kpi-sub', text: sub })
      ))
    ));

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
    headControls.appendChild(createAgyEl('button', {
      type: 'button',
      cls: 'agy-cp-icon-btn',
      title: '刷新模型设置',
      text: '↻',
      attrs: { 'data-cp-settings-refresh': 'true', 'aria-label': '刷新模型设置' },
      on: { click: () => { void loadSkillSettingsData(); } }
    }));

    const body = reuseSectionContainer(slot, 'agy-kit-page-settings-card');

    if (state.skillSettingsLoading && !state.skillSettings) {
      body.appendChild(createAgyEl('div', { cls: 'agy-cp-card' },
        createAgyEl('div', { cls: 'agy-cp-empty', text: '加载中…' })
      ));
      return;
    }

    if (state.skillSettingsError && !state.skillSettings) {
      body.appendChild(createAgyEl('div', { cls: 'agy-cp-banner is-err' },
        createAgyEl('span', { text: state.skillSettingsError }),
        createAgyEl('button', {
          type: 'button',
          cls: 'agy-cp-btn',
          text: '重试',
          on: { click: () => { void loadSkillSettingsData(); } }
        })
      ));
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
                if (disposed) return;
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
                if (!disposed && state.open) {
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

    const secDef = SECTION_MAP.get(state.activeSection) || SECTION_DEFS[0];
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

  const loadSkillsData = async (force = false) => {
    const seq = ++skillsReqSeq;
    state.skillsLoading = true;
    state.skillsError = '';
    if (state.open && state.activeSection === 'skills' && !state.skillsItems.length) {
      renderActiveSection({ preserveScroll: true });
    }
    try {
      const cid = extractAgyConversationId(globalThis.location?.pathname || '');
      const res = await callHost('skills.list', {
        conversationId: cid,
        refresh: Boolean(force)
      });
      if (disposed || seq !== skillsReqSeq) return;
      if (res?.ok) {
        state.skillsItems = Array.isArray(res.items) ? res.items : [];
        state.skillsPendingEnabled = Number(res.stats?.pendingEnabled || 0);
      } else {
        state.skillsError = res?.error || 'Skill 列表加载失败';
      }
    } catch (err) {
      if (disposed || seq !== skillsReqSeq) return;
      state.skillsError = err?.message || 'Skill 列表加载失败';
    } finally {
      if (!disposed && seq === skillsReqSeq) {
        state.skillsLoading = false;
        if (state.open) {
          renderSidebar();
          if (state.activeSection === 'skills') renderActiveSection({ preserveScroll: true });
        }
      }
    }
  };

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

  const loadHistoryData = async () => {
    const seq = ++historyReqSeq;
    const reqScope = state.historyScope;
    const reqKind = state.historyKind;
    const reqRange = state.historyRange;
    state.historyLoading = true;
    state.historyError = '';
    if (state.open && state.activeSection === 'history' && !state.historyData) {
      renderActiveSection({ preserveScroll: true });
    }
    try {
      const cid = extractAgyConversationId(globalThis.location?.pathname || '');
      const res = await callHost('predict.history.list', {
        conversationId: cid,
        scope: reqScope,
        kind: reqKind,
        range: reqRange,
        limit: 60
      });
      if (disposed || seq !== historyReqSeq || reqScope !== state.historyScope || reqKind !== state.historyKind || reqRange !== state.historyRange) {
        return;
      }
      if (res?.ok) {
        state.historyData = res;
      } else {
        state.historyError = res?.error || '运行记录加载失败';
      }
    } catch (err) {
      if (disposed || seq !== historyReqSeq || reqScope !== state.historyScope || reqKind !== state.historyKind || reqRange !== state.historyRange) {
        return;
      }
      state.historyError = err?.message || '运行记录加载失败';
    } finally {
      if (!disposed && seq === historyReqSeq) {
        state.historyLoading = false;
        if (state.open) {
          renderSidebar();
          if (state.activeSection === 'history') renderActiveSection({ preserveScroll: true });
        }
      }
    }
  };

  const loadUsageData = async (force = false) => {
    const seq = ++usageReqSeq;
    const reqScope = state.usageScope;
    const reqRange = state.usageRange;
    state.usageLoading = true;
    state.usageError = '';
    if (state.open && state.activeSection === 'usage' && !state.usageData) {
      renderActiveSection({ preserveScroll: true });
    }
    try {
      const cid = extractAgyConversationId(globalThis.location?.pathname || '');
      const res = await callHost('usage.stats', {
        conversationId: cid,
        range: reqRange,
        scope: reqScope,
        force: Boolean(force)
      });
      if (disposed || seq !== usageReqSeq || reqScope !== state.usageScope || reqRange !== state.usageRange) return;
      if (res?.ok) {
        state.usageData = res;
      } else {
        state.usageError = res?.error || '使用统计加载失败';
      }
    } catch (err) {
      if (disposed || seq !== usageReqSeq || reqScope !== state.usageScope || reqRange !== state.usageRange) return;
      state.usageError = err?.message || '使用统计加载失败';
    } finally {
      if (!disposed && seq === usageReqSeq) {
        state.usageLoading = false;
        if (state.open) {
          renderSidebar();
          if (state.activeSection === 'usage') renderActiveSection({ preserveScroll: true });
        }
      }
    }
  };

  const loadSkillSettingsData = async () => {
    const seq = ++skillSettingsReqSeq;
    state.skillSettingsLoading = true;
    state.skillSettingsError = '';
    if (state.open && state.activeSection === 'settings' && !state.skillSettings) {
      renderActiveSection({ preserveScroll: true });
    }
    try {
      const cid = extractAgyConversationId(globalThis.location?.pathname || '');
      const res = await callHost('predict.status', { conversationId: cid });
      if (disposed || seq !== skillSettingsReqSeq) return;
      if (res?.ok && res.settings) {
        state.skillSettings = res.settings;
      } else {
        state.skillSettingsError = res?.error || '模型设置加载失败';
      }
    } catch (err) {
      if (disposed || seq !== skillSettingsReqSeq) return;
      state.skillSettingsError = err?.message || '模型设置加载失败';
    } finally {
      if (!disposed && seq === skillSettingsReqSeq) {
        state.skillSettingsLoading = false;
        if (state.open) {
          renderSidebar();
          if (state.activeSection === 'settings') renderActiveSection({ preserveScroll: true });
        }
      }
    }
  };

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

  const loadSpeedData = async (force = false) => {
    const seq = ++speedReqSeq;
    const reqScope = state.speedScope;
    const reqRange = state.speedRange;
    state.speedLoading = true;
    state.speedError = '';
    if (state.open && state.activeSection === 'speed' && !state.speedData) {
      renderActiveSection({ preserveScroll: true });
    }
    try {
      const cid = extractAgyConversationId(globalThis.location?.pathname || '');
      const res = await callHost('speed.stats', {
        range: reqRange,
        scope: reqScope,
        conversationId: cid,
        fallbackLatest: reqScope === 'current',
        force: Boolean(force)
      });
      if (disposed || seq !== speedReqSeq) return;
      if (res?.ok) {
        state.speedData = res;
      } else {
        state.speedError = res?.error || '获取失败';
      }
    } catch (err) {
      if (disposed || seq !== speedReqSeq) return;
      state.speedError = err?.message || '获取失败';
    } finally {
      if (!disposed && seq === speedReqSeq) {
        state.speedLoading = false;
        if (state.open) {
          renderSidebar();
          if (state.activeSection === 'speed') renderActiveSection({ preserveScroll: true });
        }
      }
    }
  };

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

  const resolvePageHost = () => {
    const sheet = document.querySelector?.('.agy-sheet');
    if (sheet) return { host: sheet, fixed: false };
    const mainBody = document.querySelector?.('[data-main-content-body]');
    if (mainBody) return { host: mainBody, fixed: false };
    const splitMain = document.querySelector?.('[data-testid="sidebar-split"] > :nth-child(2)');
    if (splitMain) return { host: splitMain, fixed: false };
    return { host: document.body, fixed: true };
  };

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
    const { host, fixed } = resolvePageHost();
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
      state.activeSection = normalizeSection(opts.section);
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
      createAgySvg(16, ICON_BRAND, { strokeWidth: 1.75 }),
      createAgyEl('span', { cls: 'truncate', text: 'Agy Kit' })
    );

    const anchorLink = navRoot.querySelector?.('a[href="/plugins"]')
      || navRoot.querySelector?.('a[href="/customizations"]')
      || navRoot.querySelector?.('a[href="/automations"]')
      || navRoot.querySelector?.('[data-testid="plugins-button"]')
      || navRoot.querySelector?.('[data-testid="automations-button"]');
    if (anchorLink && typeof globalThis.getComputedStyle === 'function') {
      try {
        const cs = globalThis.getComputedStyle(anchorLink);
        const setVar = (k, v) => {
          if (v && Number.parseFloat(v) > 0) btn.style.setProperty(k, v);
        };
        setVar('--agy-nav-h', cs?.height);
        setVar('--agy-nav-pt', cs?.paddingTop);
        setVar('--agy-nav-pb', cs?.paddingBottom);
        setVar('--agy-nav-pl', cs?.paddingLeft);
        setVar('--agy-nav-pr', cs?.paddingRight);
        setVar('--agy-nav-radius', cs?.borderRadius);
        setVar('--agy-nav-fs', cs?.fontSize);
        setVar('--agy-nav-fw', cs?.fontWeight);
        setVar('--agy-nav-lh', cs?.lineHeight);
      } catch {}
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
      if (restoredSec) state.activeSection = normalizeSection(restoredSec);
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
      styleEl?.remove?.();
    }
  };
}
