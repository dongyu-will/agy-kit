import { buildAgyScrollbarCss, buildAgyThemeTokensCss } from './ui-tokens.mjs';

const CONTROL_STYLE_ID = 'agy-control-page-style';
const CONTROL_NAV_ATTR = 'data-agy-control-nav';
const CONTROL_PAGE_ATTR = 'data-agy-control-page';
const CONTROL_HOST_ATTR = 'data-agy-control-host';
const CONTROL_OPEN_HTML_ATTR = 'data-agy-control-page-open';

const FEATURE_DEFS = [
  {
    key: 'sidebarHoverRail',
    stateKey: 'sidebarHoverRail',
    title: '侧边栏折叠 48px 图标轨与悬浮展开',
    desc: '折叠左侧栏保留 48px 窄图标轨，悬停浮层展开完整侧栏',
    stateLabels: { collapsed: '图标轨', floating: '悬浮展开' },
    icon: [
      ['rect', { x: '3', y: '4', width: '18', height: '16', rx: '2.5' }],
      ['path', { d: 'M9 4v16' }]
    ]
  },
  {
    key: 'keepEmptyWorkspaces',
    stateKey: 'keepEmptyWorkspaces',
    title: '保留无活跃对话工作区',
    desc: '工作区下所有对话归档后仍在侧边栏保持可见，支持新建对话、置顶与删除',
    stateLabels: { active: '已展示' },
    icon: [
      ['path', { d: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z' }]
    ]
  },
  {
    key: 'topBarUnifiedTabs',
    stateKey: 'topBarUnifiedTabs',
    title: '全屏侧边栏顶栏统一标签页',
    desc: '右侧栏最大化时，顶栏显示主对话与文件、审查、终端统一标签',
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
    title: '内置浏览器顶栏设备分辨率切换',
    desc: '在内置浏览器地址栏右侧提供手机/平板/桌面尺寸与横竖屏切换',
    stateLabels: { mounted: '已挂载', emulating: '模拟中' },
    icon: [
      ['rect', { x: '5', y: '2.5', width: '14', height: '19', rx: '2.5' }],
      ['path', { d: 'M10 18.5h4' }]
    ]
  },
  {
    key: 'skillCopilot',
    stateKey: 'skillCopilot',
    title: '输入框 Skill Copilot 浮层',
    desc: '在对话输入框旁挂载 Skill 面板，支持 AI 预测下一步、中文卡片与使用统计',
    stateLabels: { mounted: '已挂载', open: '面板展开' },
    icon: [
      ['path', { d: 'M12 3l2.2 5.2L19.5 10.5l-5.3 2.3L12 18l-2.2-5.2L4.5 10.5l5.3-2.3L12 3z' }],
      ['circle', { cx: '18.5', cy: '18.5', r: '1.5' }]
    ]
  },
  {
    key: 'speedStats',
    stateKey: 'speedStats',
    title: '输入框运行速度统计',
    desc: '在输入框旁快捷查看模型吐字速度、TTFT 首字延迟、分时段趋势与异常重试',
    stateLabels: { mounted: '已挂载', open: '面板展开' },
    icon: [
      ['path', { d: 'M12 14l4-4' }],
      ['path', { d: 'M3.34 19a10 10 0 1 1 17.32 0' }]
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

function extractConvId(pathname = '') {
  const m = String(pathname || '').match(/^\/c\/([A-Za-z0-9._-]{4,128})(?:\/|$)/);
  return m ? m[1] : '';
}

function createSvg(doc, size, shapes, strokeWidth = 1.75) {
  const createEl = tag => (
    typeof doc.createElementNS === 'function'
      ? doc.createElementNS('http://www.w3.org/2000/svg', tag)
      : doc.createElement(tag)
  );
  const svg = createEl('svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', String(strokeWidth));
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const [tag, attrs] of shapes) {
    const node = createEl(tag);
    for (const [k, v] of Object.entries(attrs)) {
      node.setAttribute(k, String(v));
    }
    svg.appendChild(node);
  }
  return svg;
}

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
    [${CONTROL_PAGE_ATTR}="true"] summary:focus-visible {
      outline: 2px solid var(--agy-accent);
      outline-offset: 2px;
    }

    [${CONTROL_PAGE_ATTR}="true"] {
      position: absolute;
      inset: 0;
      z-index: 9999;
      overflow-y: auto;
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
${buildAgyScrollbarCss(`[${CONTROL_PAGE_ATTR}="true"]`)}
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
    .agy-cp-wrap {
      max-width: 820px;
      margin: 0 auto;
      padding: 8px 24px 36px;
      display: flex;
      flex-direction: column;
      gap: 14px;
      -webkit-app-region: no-drag;
      app-region: no-drag;
    }
    .agy-cp-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
      padding-bottom: 4px;
    }
    .agy-cp-brand {
      display: flex;
      align-items: center;
      gap: 11px;
      min-width: 0;
    }
    .agy-cp-brand-icon {
      width: 32px;
      height: 32px;
      border-radius: var(--agy-radius-card);
      flex-shrink: 0;
      display: grid;
      place-items: center;
      color: var(--agy-accent);
      background: var(--agy-accent-soft);
      border: 1px solid var(--agy-accent-border);
    }
    .agy-cp-title {
      margin: 0;
      font-size: 16px;
      font-weight: 600;
      letter-spacing: -0.01em;
      display: flex;
      align-items: baseline;
      gap: 7px;
      line-height: 1.25;
    }
    .agy-cp-ver {
      font-size: 11.5px;
      font-weight: 500;
      color: var(--agy-muted);
      font-variant-numeric: tabular-nums;
    }
    .agy-cp-subtitle {
      margin: 2px 0 0;
      font-size: 12px;
      color: var(--agy-muted);
    }
    .agy-cp-header-actions {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-shrink: 0;
    }
    .agy-cp-badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 11.5px;
      font-weight: 500;
      padding: 4px 10px;
      border-radius: var(--agy-radius-pill);
      border: 1px solid var(--agy-border);
      background: var(--agy-subtle);
      color: var(--agy-muted);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .agy-cp-badge.ok { color: var(--agy-ok); background: var(--agy-ok-soft); border-color: var(--agy-ok-border); }
    .agy-cp-badge.warn { color: var(--agy-warn); background: var(--agy-warn-soft); border-color: var(--agy-warn-border); }
    .agy-cp-badge.err { color: var(--agy-err); background: var(--agy-err-soft); border-color: var(--agy-err-border); }
    .agy-cp-dot {
      width: 6.5px;
      height: 6.5px;
      border-radius: 50%;
      background: currentColor;
    }

    .agy-cp-grid {
      display: grid;
      grid-template-columns: minmax(0, 1.1fr) minmax(0, 0.9fr);
      gap: 12px;
      align-items: start;
    }
    @media (max-width: 720px) {
      .agy-cp-grid {
        grid-template-columns: minmax(0, 1fr);
      }
      .agy-cp-wrap {
        padding: 6px 14px 28px;
      }
    }
    .agy-cp-col {
      display: flex;
      flex-direction: column;
      gap: 12px;
      min-width: 0;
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
    }
    .agy-cp-card.is-settings {
      padding: 8px;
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
    }
    .agy-cp-card-title {
      font-size: 13px;
      font-weight: 600;
      color: inherit;
    }
    .agy-cp-section-lbl {
      font-size: 10.5px;
      font-weight: 600;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: var(--agy-muted);
      padding: 8px 8px 3px;
    }
    .agy-cp-feature-list {
      display: flex;
      flex-direction: column;
      gap: 2px;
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
      width: 26px;
      height: 26px;
      padding: 0;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border: 1px solid transparent;
      border-radius: var(--agy-radius-ctrl);
      background: transparent;
      color: var(--agy-muted);
      font-size: 15px;
      line-height: 1;
      cursor: pointer;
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
    .agy-cp-toast {
      padding: 6px 9px;
      border-radius: var(--agy-radius-card);
      font-size: 11.5px;
      color: inherit;
      background: var(--agy-subtle);
      border: 1px solid var(--agy-hairline);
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

    .agy-cp-hover-readout {
      font-size: 10.5px;
      color: var(--agy-muted);
      min-height: 14px;
      font-variant-numeric: tabular-nums;
    }
    .agy-cp-kpi {
      padding: 6px 8px;
      border-radius: var(--agy-radius-card);
      border: 1px solid var(--agy-hairline);
      background: var(--agy-subtle);
    }
    .agy-cp-kpi-lbl { font-size: 10px; color: var(--agy-muted); }
    .agy-cp-kpi-val {
      margin-top: 2px;
      font-size: 12px;
      font-weight: 600;
      color: inherit;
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
      padding: 7px 10px;
      font-size: 11.5px;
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
      padding: 8px 10px;
      display: flex;
      flex-direction: column;
      gap: 5px;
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
      padding: 2px 7px;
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
      font-size: 11.5px;
      color: var(--agy-muted);
      padding: 8px 4px;
      text-align: center;
    }
    .agy-cp-hidden { display: none !important; }
    .agy-cp-speed-head-right {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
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
      padding: 7px 10px;
      border-radius: var(--agy-radius-card);
      border: 1px solid var(--agy-hairline);
      background: var(--agy-subtle);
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
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 8px;
    }
    @media (max-width: 720px) {
      .agy-cp-speed-kpis {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }
    .agy-cp-kpi-sub {
      margin-top: 2px;
      font-size: 10.5px;
      color: var(--agy-muted);
      font-variant-numeric: tabular-nums;
    }
    .agy-cp-speed-chart {
      padding: 9px 10px;
      border-radius: var(--agy-radius-card);
      border: 1px solid var(--agy-hairline);
      background: var(--agy-subtle);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .agy-cp-speed-chart-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .agy-cp-speed-bars {
      display: flex;
      align-items: flex-end;
      gap: 4px;
      height: 76px;
      padding: 6px 2px 2px;
      border-bottom: 1px solid var(--agy-hairline);
    }
    .agy-cp-speed-bar-col {
      flex: 1 1 0;
      min-width: 6px;
      height: 100%;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: flex-end;
      position: relative;
      cursor: pointer;
    }
    .agy-cp-speed-bar {
      width: 100%;
      max-width: 22px;
      min-height: 3px;
      border-radius: 3px 3px 1px 1px;
      background: var(--agy-accent);
      opacity: 0.85;
      transition: opacity 0.12s ease;
    }
    .agy-cp-speed-bar-col.is-slow .agy-cp-speed-bar { background: var(--agy-warn); }
    .agy-cp-speed-bar-col.is-err .agy-cp-speed-bar { background: var(--agy-err); }
    .agy-cp-speed-bar-col.is-active .agy-cp-speed-bar { opacity: 1; box-shadow: 0 0 0 1px var(--agy-text); }
    .agy-cp-speed-err-dot {
      position: absolute;
      top: 0;
      width: 5px;
      height: 5px;
      border-radius: 50%;
      background: var(--agy-err);
    }
    .agy-cp-speed-table {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .agy-cp-speed-model-row {
      display: grid;
      grid-template-columns: minmax(110px, 1.4fr) auto auto auto minmax(54px, 0.7fr);
      align-items: center;
      gap: 8px;
      padding: 5px 8px;
      border-radius: var(--agy-radius-card);
      border: 1px solid var(--agy-hairline);
      background: var(--agy-subtle);
      font-size: 11px;
      font-variant-numeric: tabular-nums;
    }
    @media (max-width: 640px) {
      .agy-cp-speed-model-row {
        grid-template-columns: minmax(90px, 1fr) auto auto;
      }
      .agy-cp-speed-model-row .is-hide-sm {
        display: none;
      }
    }
    .agy-cp-speed-model-bar-track {
      height: 6px;
      border-radius: 999px;
      background: var(--agy-track);
      overflow: hidden;
    }
    .agy-cp-speed-model-bar-fill {
      height: 100%;
      border-radius: 999px;
      background: var(--agy-accent);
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
 * and render a standalone full-page Control Panel inside the main content area.
 */
export function createControlPageWidget({
  version = '0.1.0',
  bundleHash = '',
  callBridge,
  onOptionsUpdated
} = {}) {
  let disposed = false;
  let navEl = null;
  let pageEl = null;
  let hostEl = null;
  let msgTimer = null;
  let relaunchConfirmTimer = null;
  let relaunchArmed = false;
  let lastOpenedError = '';
  let lastRoutePath = String(globalThis.location?.pathname || '');
  let stateReqSeq = 0;
  let speedReqSeq = 0;
  let pollTick = 0;

  const state = {
    open: false,
    kitData: null,
    speedData: null,
    speedError: '',
    speedLoading: false,
    speedRange: 'today',
    speedScope: 'all',
    speedMetric: 'tps',
    speedHoveredKey: '',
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

  const callHost = async (action, params = {}) => {
    if (typeof callBridge !== 'function') {
      return { ok: false, error: 'Bridge unavailable' };
    }
    return callBridge(action, params);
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
    const msgEl = pageEl?.querySelector?.('[data-testid="agy-kit-page-msg"]');
    if (msgEl) {
      msgEl.textContent = state.toast;
      msgEl.classList.toggle('agy-cp-hidden', !state.toast);
    }
    if (state.toast && !sticky) {
      msgTimer = setTimeout(() => {
        msgTimer = null;
        state.toast = '';
        const el = pageEl?.querySelector?.('[data-testid="agy-kit-page-msg"]');
        if (el) {
          el.textContent = '';
          el.classList.add('agy-cp-hidden');
        }
      }, 2500);
    }
  };

  const resetRelaunchConfirm = () => {
    relaunchArmed = false;
    if (relaunchConfirmTimer) {
      clearTimeout(relaunchConfirmTimer);
      relaunchConfirmTimer = null;
    }
    for (const btn of pageEl?.querySelectorAll?.('[data-cp-relaunch="true"]') || []) {
      btn.textContent = btn.getAttribute('data-default-label') || '以调试模式重启 Antigravity';
      btn.classList.remove('danger');
      if (btn.getAttribute('data-variant') === 'primary') {
        btn.classList.add('primary');
      }
    }
  };

  const buildSwitchRow = ({ id, title, desc, isMaster = false, icon, checked, disabled, stateText, onChange }) => {
    const label = document.createElement('label');
    label.className = isMaster ? 'agy-cp-row is-master' : 'agy-cp-row';
    label.setAttribute('for', id);

    const main = document.createElement('div');
    main.className = 'agy-cp-row-main';
    const chip = document.createElement('span');
    chip.className = 'agy-cp-icon-chip';
    chip.appendChild(createSvg(document, 14, icon, 1.8));
    const copy = document.createElement('div');
    copy.className = 'agy-cp-row-copy';

    const titleLine = document.createElement('div');
    titleLine.className = 'agy-cp-row-title-line';
    const titleSpan = document.createElement('span');
    titleSpan.className = 'agy-cp-row-title';
    titleSpan.textContent = title;
    titleLine.appendChild(titleSpan);
    if (stateText) {
      const tag = document.createElement('span');
      tag.className = 'agy-cp-mode-tag';
      tag.textContent = stateText;
      titleLine.appendChild(tag);
    }

    const descEl = document.createElement('div');
    descEl.className = 'agy-cp-row-desc';
    descEl.textContent = desc;

    copy.appendChild(titleLine);
    copy.appendChild(descEl);
    main.appendChild(chip);
    main.appendChild(copy);

    const sw = document.createElement('span');
    sw.className = 'agy-cp-switch';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.id = id;
    input.setAttribute('role', 'switch');
    input.checked = Boolean(checked);
    input.disabled = Boolean(disabled);
    input.addEventListener('change', () => onChange(Boolean(input.checked)));
    const slider = document.createElement('span');
    slider.className = 'agy-cp-slider';
    sw.appendChild(input);
    sw.appendChild(slider);

    label.appendChild(main);
    label.appendChild(sw);
    return label;
  };

  const formatCpDuration = ms => {
    const n = Number(ms);
    if (!Number.isFinite(n) || n < 0) return '—';
    if (n === 0) return '0s';
    if (n < 1000) return `${Math.round(n)}ms`;
    const sec = n / 1000;
    if (sec < 60) return `${sec.toFixed(1).replace(/\.0$/, '')}s`;
    const mins = Math.floor(sec / 60);
    const remSec = Math.round(sec % 60);
    return remSec > 0 ? `${mins}m ${remSec}s` : `${mins}m`;
  };

  const formatCpTps = tps => {
    const n = Number(tps);
    if (!Number.isFinite(n) || n <= 0) return '—';
    return `${n.toFixed(1)} tok/s`;
  };

  const formatCpTime = tsMs => {
    if (!tsMs) return '';
    const d = new Date(tsMs);
    const p = n => String(n).padStart(2, '0');
    return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  };

  const setSpeedHover = (key, buckets = []) => {
    state.speedHoveredKey = key || '';
    if (!pageEl) return;
    for (const el of pageEl.querySelectorAll?.('[data-cp-speed-bucket]') || []) {
      el.classList.toggle('is-active', Boolean(key && el.getAttribute('data-cp-speed-bucket') === key));
    }
    const readout = pageEl.querySelector?.('.agy-cp-speed-readout');
    if (readout) {
      if (!key) {
        readout.textContent = '悬停柱条可查看该时段有效速度、耗时与异常次数';
      } else {
        const b = buckets.find(item => item.key === key);
        if (!b) {
          readout.textContent = '';
        } else {
          const errPart = b.errorCount > 0 ? ` · 异常 ${b.errorCount} 次` : '';
          const tpsPart = b.effectiveTps > 0 ? ` · 有效 ${formatCpTps(b.effectiveTps)}` : '';
          const ttftPart = b.medianTtftMs > 0 ? ` · 首字 ${formatCpDuration(b.medianTtftMs)}` : '';
          readout.textContent = `${b.label}：${b.llmCount} 步 · 中位 ${formatCpDuration(b.medianLatencyMs)}${ttftPart}${tpsPart}${errPart}`;
        }
      }
    }
  };

  const renderSpeedBody = container => {
    const data = state.speedData;
    const s = data?.summary;
    if (state.speedLoading && !data) {
      const emp = document.createElement('div');
      emp.className = 'agy-cp-empty';
      emp.textContent = '正在扫描运行速度与延迟记录…';
      container.appendChild(emp);
      return;
    }
    if (state.speedError && !data) {
      const emp = document.createElement('div');
      emp.className = 'agy-cp-empty';
      emp.textContent = `加载失败：${state.speedError}`;
      container.appendChild(emp);
      return;
    }
    if (!s || s.llmCount === 0) {
      if (s?.contextAlert?.message) {
        const ctxBanner = document.createElement('div');
        ctxBanner.className = 'agy-cp-speed-diag is-warn';
        ctxBanner.setAttribute('data-cp-context-alert', 'true');
        ctxBanner.setAttribute('data-context-level', s.contextAlert.level || 'warn');
        ctxBanner.textContent = s.contextAlert.message;
        container.appendChild(ctxBanner);
      }
      const emp = document.createElement('div');
      emp.className = 'agy-cp-empty';
      emp.textContent = s?.diagnosis || '所选时间范围内暂无模型运行记录';
      container.appendChild(emp);
      return;
    }

    const diag = document.createElement('div');
    const diagTone = s.status === 'degraded' || (s.errorCount || 0) >= 3
      ? ' is-err'
      : (s.status === 'slow' || (s.errorCount || 0) > 0 ? ' is-warn' : '');
    diag.className = `agy-cp-speed-diag${diagTone}`;
    diag.textContent = s.diagnosis || '';
    container.appendChild(diag);

    if (s.contextAlert?.message) {
      const ctxBanner = document.createElement('div');
      ctxBanner.className = 'agy-cp-speed-diag is-warn';
      ctxBanner.setAttribute('data-cp-context-alert', 'true');
      ctxBanner.setAttribute('data-context-level', s.contextAlert.level || 'warn');
      ctxBanner.textContent = s.contextAlert.message;
      container.appendChild(ctxBanner);
    }

    const kpis = document.createElement('div');
    kpis.className = 'agy-cp-speed-kpis';
    const kpiItems = [
      [
        '有效输出速度',
        formatCpTps(s.effectiveTps),
        s.streamTps > 0 ? `流式 ${formatCpTps(s.streamTps)}` : `共 ${s.llmCount} 次调用`
      ],
      [
        '单步响应中位',
        formatCpDuration(s.medianLatencyMs),
        `P90 ${formatCpDuration(s.p90LatencyMs)} · 最慢 ${formatCpDuration(s.maxLatencyMs)}`
      ],
      [
        '首字响应 TTFT',
        s.medianTtftMs > 0 ? formatCpDuration(s.medianTtftMs) : '—',
        s.p90TtftMs > 0 ? `P90 ${formatCpDuration(s.p90TtftMs)} · 缓存 ${s.cacheHitRatio ?? 0}%` : `缓存命中 ${s.cacheHitRatio ?? 0}%`
      ],
      [
        '本地工具 / 异常',
        s.toolCount > 0 ? formatCpDuration(s.medianToolMs) : '0 次',
        `异常重试 ${s.errorCount || 0} 次 · ${s.conversationCount || 0} 会话`
      ]
    ];
    for (const [lbl, val, sub] of kpiItems) {
      const box = document.createElement('div');
      box.className = 'agy-cp-kpi';
      const l = document.createElement('div');
      l.className = 'agy-cp-kpi-lbl';
      l.textContent = lbl;
      const v = document.createElement('div');
      v.className = 'agy-cp-kpi-val';
      v.textContent = val;
      const sb = document.createElement('div');
      sb.className = 'agy-cp-kpi-sub';
      sb.textContent = sub;
      box.appendChild(l);
      box.appendChild(v);
      box.appendChild(sb);
      kpis.appendChild(box);
    }
    container.appendChild(kpis);

    const buckets = Array.isArray(data.buckets) ? data.buckets.slice(-30) : [];
    if (buckets.length > 0) {
      const chart = document.createElement('div');
      chart.className = 'agy-cp-speed-chart';
      const cHead = document.createElement('div');
      cHead.className = 'agy-cp-speed-chart-head';
      const cTitle = document.createElement('span');
      cTitle.style.fontSize = '11.5px';
      cTitle.style.fontWeight = '600';
      cTitle.textContent = state.speedScope === 'current'
        ? `步骤耗时分布 (最近 ${buckets.length} 步)`
        : '分时段趋势';
      const metricSeg = document.createElement('div');
      metricSeg.className = 'agy-cp-seg';
      for (const mOpt of [
        { key: 'tps', label: '有效速度 tok/s' },
        { key: 'latency', label: '响应耗时 s' }
      ]) {
        const mBtn = document.createElement('button');
        mBtn.type = 'button';
        mBtn.className = `agy-cp-seg-btn${state.speedMetric === mOpt.key ? ' is-active' : ''}`;
        mBtn.setAttribute('data-cp-speed-metric', mOpt.key);
        mBtn.textContent = mOpt.label;
        mBtn.addEventListener('click', () => {
          if (state.speedMetric === mOpt.key) return;
          state.speedMetric = mOpt.key;
          renderPage();
        });
        metricSeg.appendChild(mBtn);
      }
      cHead.appendChild(cTitle);
      cHead.appendChild(metricSeg);
      chart.appendChild(cHead);

      const bars = document.createElement('div');
      bars.className = 'agy-cp-speed-bars';
      const vals = buckets.map(b => (state.speedMetric === 'tps' ? Number(b.effectiveTps || 0) : Number(b.medianLatencyMs || 0)));
      const maxVal = Math.max(1, ...vals);

      for (let i = 0; i < buckets.length; i++) {
        const b = buckets[i];
        const val = vals[i];
        const pct = Math.max(6, Math.round((val / maxVal) * 100));
        const col = document.createElement('div');
        const isSlow = b.medianLatencyMs >= 16000 || (b.effectiveTps > 0 && b.effectiveTps < 28);
        const hasErr = (b.errorCount || 0) > 0;
        col.className = `agy-cp-speed-bar-col${hasErr ? ' is-err' : (isSlow ? ' is-slow' : '')}`;
        col.setAttribute('data-cp-speed-bucket', b.key);
        col.title = `${b.label}: ${b.llmCount} 步 · ${formatCpDuration(b.medianLatencyMs)} · ${formatCpTps(b.effectiveTps)}`;
        col.addEventListener('mouseenter', () => setSpeedHover(b.key, buckets));
        col.addEventListener('mouseleave', () => setSpeedHover('', buckets));

        if (hasErr) {
          const dot = document.createElement('span');
          dot.className = 'agy-cp-speed-err-dot';
          col.appendChild(dot);
        }
        const bar = document.createElement('div');
        bar.className = 'agy-cp-speed-bar';
        bar.style.height = `${pct}%`;
        col.appendChild(bar);
        bars.appendChild(col);
      }
      chart.appendChild(bars);

      const readout = document.createElement('div');
      readout.className = 'agy-cp-hover-readout agy-cp-speed-readout';
      readout.textContent = '悬停柱条可查看该时段有效速度、耗时与异常次数';
      chart.appendChild(readout);
      container.appendChild(chart);
    }

    const models = Array.isArray(data.models) ? data.models : [];
    if (models.length > 0) {
      const mTitle = document.createElement('div');
      mTitle.className = 'agy-cp-section-lbl';
      mTitle.style.padding = '2px 0 0';
      mTitle.textContent = '模型速度对比';
      container.appendChild(mTitle);

      const table = document.createElement('div');
      table.className = 'agy-cp-speed-table';
      const maxTps = Math.max(1, ...models.map(m => Number(m.effectiveTps || 0)));
      for (const m of models) {
        const row = document.createElement('div');
        row.className = 'agy-cp-speed-model-row';

        const nm = document.createElement('span');
        nm.style.fontWeight = '600';
        nm.style.overflow = 'hidden';
        nm.style.textOverflow = 'ellipsis';
        nm.style.whiteSpace = 'nowrap';
        nm.textContent = m.label || m.modelKey;
        nm.title = m.label || m.modelKey;

        const cnt = document.createElement('span');
        cnt.style.color = 'var(--agy-muted)';
        cnt.textContent = `${m.llmCount} 步`;

        const lat = document.createElement('span');
        lat.className = 'is-hide-sm';
        lat.style.color = 'var(--agy-muted)';
        lat.textContent = `中位 ${formatCpDuration(m.medianLatencyMs)} / P90 ${formatCpDuration(m.p90LatencyMs)}`;

        const tps = document.createElement('span');
        tps.style.fontWeight = '600';
        tps.textContent = formatCpTps(m.effectiveTps);

        const barTrack = document.createElement('div');
        barTrack.className = 'agy-cp-speed-model-bar-track is-hide-sm';
        const barFill = document.createElement('div');
        barFill.className = 'agy-cp-speed-model-bar-fill';
        barFill.style.width = `${Math.max(8, Math.round((Number(m.effectiveTps || 0) / maxTps) * 100))}%`;
        barTrack.appendChild(barFill);

        row.appendChild(nm);
        row.appendChild(cnt);
        row.appendChild(lat);
        row.appendChild(tps);
        row.appendChild(barTrack);
        table.appendChild(row);
      }
      container.appendChild(table);
    }

    const recentErrors = Array.isArray(data.recentErrors) ? data.recentErrors : [];
    const slowestSteps = Array.isArray(data.slowestSteps) ? data.slowestSteps : [];
    if (recentErrors.length > 0 || slowestSteps.length > 0) {
      const det = document.createElement('details');
      det.className = 'agy-cp-details';
      const sum = document.createElement('summary');
      sum.textContent = `慢步骤与异常明细 (${recentErrors.length} 异常 · Top ${slowestSteps.length} 慢步骤)`;
      det.appendChild(sum);
      const detBody = document.createElement('div');
      detBody.className = 'agy-cp-details-body';

      for (const e of recentErrors) {
        const row = document.createElement('div');
        row.style.display = 'flex';
        row.style.justifyContent = 'space-between';
        row.style.gap = '8px';
        row.style.color = 'var(--agy-err)';
        const msg = document.createElement('span');
        msg.style.overflow = 'hidden';
        msg.style.textOverflow = 'ellipsis';
        msg.style.whiteSpace = 'nowrap';
        msg.textContent = `[${e.categoryLabel || '异常'}] ${e.conversationTitle || e.conversationId?.slice(0, 8) || ''}: ${e.message}`;
        msg.title = e.message;
        const tm = document.createElement('span');
        tm.style.flexShrink = '0';
        tm.textContent = formatCpTime(e.at);
        row.appendChild(msg);
        row.appendChild(tm);
        detBody.appendChild(row);
      }
      for (const st of slowestSteps) {
        const row = document.createElement('div');
        row.style.display = 'flex';
        row.style.justifyContent = 'space-between';
        row.style.gap = '8px';
        const info = document.createElement('span');
        info.style.overflow = 'hidden';
        info.style.textOverflow = 'ellipsis';
        info.style.whiteSpace = 'nowrap';
        info.style.color = 'var(--agy-card-text)';
        info.textContent = `${st.conversationTitle || st.conversationId?.slice(0, 8) || ''} · ${st.modelLabel} · ${st.out} tok`;
        const tm = document.createElement('span');
        tm.style.flexShrink = '0';
        tm.textContent = `${formatCpDuration(st.totalMs)}${st.ttftMs > 0 ? ` (TTFT ${formatCpDuration(st.ttftMs)})` : ''}`;
        row.appendChild(info);
        row.appendChild(tm);
        detBody.appendChild(row);
      }
      det.appendChild(detBody);
      container.appendChild(det);
    }
  };

  const handleRelaunchClick = async btn => {
    if (!relaunchArmed) {
      relaunchArmed = true;
      btn.textContent = '再次点击确认重启（当前窗口将关闭）';
      btn.classList.remove('primary');
      btn.classList.add('danger');
      if (relaunchConfirmTimer) clearTimeout(relaunchConfirmTimer);
      relaunchConfirmTimer = setTimeout(resetRelaunchConfirm, 5000);
      return;
    }
    resetRelaunchConfirm();
    state.busyAction = 'relaunch';
    renderPage();
    showToast('正在以调试模式重启 Antigravity…', true);
    try {
      const res = await callHost('kit.relaunch');
      if (res) {
        state.kitData = res;
      }
      if (res?.ok) {
        showToast(res.result?.message || '已触发重启，等待新窗口连接…');
      } else {
        showToast(res?.result?.error || res?.error || '自动重启失败，请使用下方命令手动启动', true);
      }
    } catch (err) {
      showToast(`重启失败: ${err?.message || err}`, true);
    } finally {
      state.busyAction = '';
      if (state.open) renderPage();
    }
  };

  const renderPage = () => {
    if (!state.open || !pageEl) return;
    const savedScrollTop = Number(pageEl.scrollTop || 0);
    const prevDiagOpen = Boolean(pageEl.querySelector?.('.agy-cp-details.is-diag')?.open);
    const prevSpeedDetOpen = Boolean(pageEl.querySelector?.('[data-testid="agy-kit-page-speed-card"] .agy-cp-details')?.open);
    pageEl.textContent = '';

    const data = state.kitData || {};
    const s = data.settings || {};
    const h = data.health || {};
    const launch = data.launch || {};
    const u = data.update;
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

    const dragBar = document.createElement('div');
    dragBar.className = 'agy-cp-dragbar';
    pageEl.appendChild(dragBar);

    const wrap = document.createElement('div');
    wrap.className = 'agy-cp-wrap';

    // Header
    const header = document.createElement('header');
    header.className = 'agy-cp-header';
    const brand = document.createElement('div');
    brand.className = 'agy-cp-brand';
    const brandIcon = document.createElement('div');
    brandIcon.className = 'agy-cp-brand-icon';
    brandIcon.appendChild(createSvg(document, 17, ICON_BRAND, 1.75));
    const brandText = document.createElement('div');
    const title = document.createElement('h1');
    title.className = 'agy-cp-title';
    title.textContent = 'Agy Kit ';
    const ver = document.createElement('span');
    ver.className = 'agy-cp-ver';
    ver.textContent = `v${version}`;
    title.appendChild(ver);
    const sub = document.createElement('p');
    sub.className = 'agy-cp-subtitle';
    sub.textContent = '侧边栏增强 · Skill Copilot · 运行速度统计';
    brandText.appendChild(title);
    brandText.appendChild(sub);
    brand.appendChild(brandIcon);
    brand.appendChild(brandText);

    const headerActions = document.createElement('div');
    headerActions.className = 'agy-cp-header-actions';
    const badge = document.createElement('div');
    badge.className = `agy-cp-badge ${badgeKind}`;
    const dot = document.createElement('span');
    dot.className = 'agy-cp-dot';
    const statusTxt = document.createElement('span');
    statusTxt.textContent = badgeText;
    badge.appendChild(dot);
    badge.appendChild(statusTxt);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'agy-cp-btn';
    closeBtn.setAttribute('data-testid', 'agy-kit-page-close');
    closeBtn.textContent = '返回';
    closeBtn.addEventListener('click', close);

    headerActions.appendChild(badge);
    headerActions.appendChild(closeBtn);
    header.appendChild(brand);
    header.appendChild(headerActions);
    wrap.appendChild(header);

    // Optional recovery warning card
    if (connState === 'port-missing' || connState === 'port-stale') {
      const rec = document.createElement('section');
      rec.className = 'agy-cp-card is-warn';
      const recHead = document.createElement('div');
      recHead.style.display = 'flex';
      recHead.style.alignItems = 'center';
      recHead.style.gap = '7px';
      recHead.style.fontWeight = '600';
      recHead.style.color = 'var(--agy-warn)';
      recHead.appendChild(createSvg(document, 15, ICON_WARN, 1.9));
      const recTitle = document.createElement('span');
      recTitle.textContent = '需要开启调试端口';
      recHead.appendChild(recTitle);

      const recDesc = document.createElement('div');
      recDesc.style.fontSize = '12px';
      recDesc.style.color = 'var(--agy-muted)';
      recDesc.textContent = connState === 'port-stale'
        ? '检测到残留的 DevToolsActivePort，当前调试端口不可达，请以调试模式重启 Antigravity。'
        : '原生界面注入依赖 --remote-debugging-port=0，当前未检测到活动调试端口。';

      rec.appendChild(recHead);
      rec.appendChild(recDesc);

      if (launch.canRelaunch) {
        const actions = document.createElement('div');
        actions.className = 'agy-cp-actions';
        const btnRel = document.createElement('button');
        btnRel.type = 'button';
        btnRel.className = 'agy-cp-btn primary';
        btnRel.setAttribute('data-cp-relaunch', 'true');
        btnRel.setAttribute('data-variant', 'primary');
        btnRel.setAttribute('data-default-label', '以调试模式重启 Antigravity');
        btnRel.textContent = '以调试模式重启 Antigravity';
        btnRel.disabled = Boolean(launch.relaunchInProgress || state.busyAction === 'relaunch');
        btnRel.addEventListener('click', () => { void handleRelaunchClick(btnRel); });
        actions.appendChild(btnRel);
        rec.appendChild(actions);
      }

      const cmdBox = document.createElement('div');
      cmdBox.className = 'agy-cp-cmd-box';
      const cmdCode = document.createElement('code');
      cmdCode.className = 'agy-cp-cmd-text';
      cmdCode.textContent = launch.manualCommand || 'open -a Antigravity --args --remote-debugging-port=0';
      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'agy-cp-btn';
      copyBtn.textContent = '复制命令';
      copyBtn.addEventListener('click', async () => {
        try {
          if (globalThis.navigator?.clipboard?.writeText) {
            await globalThis.navigator.clipboard.writeText(cmdCode.textContent);
          }
          showToast('已复制启动命令');
        } catch {
          showToast('请手动复制命令');
        }
      });
      cmdBox.appendChild(cmdCode);
      cmdBox.appendChild(copyBtn);
      rec.appendChild(cmdBox);
      wrap.appendChild(rec);
    }

    // Two-column grid
    const grid = document.createElement('div');
    grid.className = 'agy-cp-grid';

    // Left column: Settings
    const leftCol = document.createElement('div');
    leftCol.className = 'agy-cp-col';
    const settingsCard = document.createElement('section');
    settingsCard.className = 'agy-cp-card is-settings';

    settingsCard.appendChild(buildSwitchRow({
      id: 'agy-cp-opt-enabled',
      title: '启用 Agy Kit 总开关',
      desc: '关闭后立即清理注入样式与 DOM，恢复原始界面',
      isMaster: true,
      icon: ICON_MASTER,
      checked: masterEnabled,
      disabled: false,
      onChange: val => { void updateSettings({ enabled: val }); }
    }));

    const secLbl = document.createElement('div');
    secLbl.className = 'agy-cp-section-lbl';
    secLbl.textContent = '功能模块';
    settingsCard.appendChild(secLbl);

    const featList = document.createElement('div');
    featList.className = `agy-cp-feature-list${masterEnabled ? '' : ' is-disabled'}`;
    const fs = masterEnabled && h.featureStates ? h.featureStates : null;

    for (const def of FEATURE_DEFS) {
      const checked = s[def.key] !== false;
      const modeVal = fs?.[def.stateKey];
      const stateText = modeVal ? def.stateLabels[modeVal] || '' : '';
      featList.appendChild(buildSwitchRow({
        id: `agy-cp-opt-${def.key}`,
        title: def.title,
        desc: def.desc,
        icon: def.icon,
        checked,
        disabled: !masterEnabled,
        stateText,
        onChange: val => { void updateSettings({ [def.key]: val }); }
      }));
    }
    settingsCard.appendChild(featList);
    leftCol.appendChild(settingsCard);
    grid.appendChild(leftCol);

    // Right column: Maintenance & Updates
    const rightCol = document.createElement('div');
    rightCol.className = 'agy-cp-col';

    // Maintenance & Updates card
    const actCard = document.createElement('section');
    actCard.className = 'agy-cp-card';
    const actHead = document.createElement('div');
    actHead.className = 'agy-cp-card-head';
    const actTitle = document.createElement('span');
    actTitle.className = 'agy-cp-card-title';
    actTitle.textContent = '维护与更新';
    actHead.appendChild(actTitle);
    actCard.appendChild(actHead);

    const actions = document.createElement('div');
    actions.className = 'agy-cp-actions';

    const btnReinject = document.createElement('button');
    btnReinject.type = 'button';
    btnReinject.className = 'agy-cp-btn';
    btnReinject.setAttribute('data-testid', 'agy-kit-page-reinject');
    btnReinject.textContent = '重新注入';
    btnReinject.disabled = state.busyAction === 'reinject';
    btnReinject.addEventListener('click', async () => {
      state.busyAction = 'reinject';
      renderPage();
      showToast('正在重新注入…', true);
      try {
        const res = await callHost('kit.reinject');
        if (res) state.kitData = res;
        showToast(res?.ok ? '已重新注入所有主窗口' : (res?.error || '重新注入失败'));
      } catch (err) {
        showToast(`失败: ${err?.message || err}`);
      } finally {
        state.busyAction = '';
        if (state.open) renderPage();
      }
    });
    actions.appendChild(btnReinject);

    const btnCheck = document.createElement('button');
    btnCheck.type = 'button';
    btnCheck.className = 'agy-cp-btn';
    btnCheck.setAttribute('data-testid', 'agy-kit-page-check-update');
    btnCheck.textContent = '检查更新';
    btnCheck.disabled = state.busyAction === 'check' || state.busyAction === 'apply';
    btnCheck.addEventListener('click', async () => {
      state.busyAction = 'check';
      renderPage();
      showToast('正在检查更新…', true);
      try {
        const res = await callHost('kit.update.check');
        if (res) state.kitData = res;
        showToast(res?.update?.message || '检查完成');
      } catch (err) {
        showToast(`检查失败: ${err?.message || err}`);
      } finally {
        state.busyAction = '';
        if (state.open) renderPage();
      }
    });
    actions.appendChild(btnCheck);

    if (u && u.hasUpdate && u.canUpdate) {
      const btnApply = document.createElement('button');
      btnApply.type = 'button';
      btnApply.className = 'agy-cp-btn primary';
      btnApply.setAttribute('data-testid', 'agy-kit-page-apply-update');
      btnApply.textContent = '立即更新';
      btnApply.disabled = state.busyAction === 'apply';
      btnApply.addEventListener('click', async () => {
        state.busyAction = 'apply';
        renderPage();
        showToast('正在拉取更新…', true);
        try {
          const res = await callHost('kit.update.apply');
          if (res) state.kitData = res;
          showToast(res?.update?.message || (res?.ok ? '更新完成' : '更新失败'));
        } catch (err) {
          showToast(`更新失败: ${err?.message || err}`);
        } finally {
          state.busyAction = '';
          if (state.open) renderPage();
        }
      });
      actions.appendChild(btnApply);
    }

    if (launch.canRelaunch && connState === 'connected') {
      const btnRel = document.createElement('button');
      btnRel.type = 'button';
      btnRel.className = 'agy-cp-btn';
      btnRel.setAttribute('data-cp-relaunch', 'true');
      btnRel.setAttribute('data-default-label', '重启调试端口');
      btnRel.textContent = '重启调试端口';
      btnRel.disabled = Boolean(launch.relaunchInProgress || state.busyAction === 'relaunch');
      btnRel.addEventListener('click', () => { void handleRelaunchClick(btnRel); });
      actions.appendChild(btnRel);
    }

    actCard.appendChild(actions);

    const toastEl = document.createElement('div');
    toastEl.className = `agy-cp-toast${state.toast ? '' : ' agy-cp-hidden'}`;
    toastEl.setAttribute('data-testid', 'agy-kit-page-msg');
    toastEl.setAttribute('role', 'status');
    toastEl.setAttribute('aria-live', 'polite');
    toastEl.textContent = state.toast || '';
    actCard.appendChild(toastEl);

    if (u && (u.message || (u.commits && u.commits.length))) {
      const uBox = document.createElement('div');
      uBox.className = `agy-cp-update-box${u.hasUpdate ? ' has-update' : ''}`;
      if (u.message) {
        const uHead = document.createElement('div');
        uHead.style.fontSize = '12px';
        uHead.style.fontWeight = '500';
        uHead.textContent = u.message;
        uBox.appendChild(uHead);
      }
      if (Array.isArray(u.commits) && u.commits.length) {
        const ul = document.createElement('ul');
        ul.className = 'agy-cp-commit-list';
        for (const c of u.commits.slice(0, 3)) {
          const li = document.createElement('li');
          li.className = 'agy-cp-commit-item';
          const sha = document.createElement('code');
          sha.className = 'agy-cp-commit-sha';
          sha.textContent = c.sha || '';
          const subj = document.createElement('span');
          subj.className = 'agy-cp-commit-subj';
          subj.textContent = c.subject || '';
          li.appendChild(sha);
          li.appendChild(subj);
          ul.appendChild(li);
        }
        uBox.appendChild(ul);
      }
      actCard.appendChild(uBox);
    }

    rightCol.appendChild(actCard);
    grid.appendChild(rightCol);
    wrap.appendChild(grid);

    // Full-width Runtime Speed Statistics card
    const speedCard = document.createElement('section');
    speedCard.className = 'agy-cp-card';
    speedCard.setAttribute('data-testid', 'agy-kit-page-speed-card');
    const speedHead = document.createElement('div');
    speedHead.className = 'agy-cp-card-head';
    const speedHeadLeft = document.createElement('div');
    speedHeadLeft.style.display = 'flex';
    speedHeadLeft.style.alignItems = 'center';
    speedHeadLeft.style.gap = '7px';
    speedHeadLeft.style.minWidth = '0';
    const speedTitle = document.createElement('span');
    speedTitle.className = 'agy-cp-card-title';
    speedTitle.textContent = '运行速度统计';
    speedHeadLeft.appendChild(speedTitle);
    if (state.speedData?.summary) {
      const spPill = document.createElement('span');
      spPill.className = `agy-cp-speed-status status-${state.speedData.summary.status || 'idle'}`;
      spPill.textContent = state.speedData.summary.statusLabel || '正常';
      speedHeadLeft.appendChild(spPill);
    }

    const speedHeadRight = document.createElement('div');
    speedHeadRight.className = 'agy-cp-speed-head-right';
    const rangeSeg = document.createElement('div');
    rangeSeg.className = 'agy-cp-seg';
    for (const opt of [
      { id: 'today', range: 'today', scope: 'all', label: '今天' },
      { id: '24h', range: '24h', scope: 'all', label: '24h' },
      { id: '7d', range: '7d', scope: 'all', label: '7天' },
      { id: '30d', range: '30d', scope: 'all', label: '30天' },
      { id: 'current', range: 'all', scope: 'current', label: '当前对话' }
    ]) {
      const rBtn = document.createElement('button');
      rBtn.type = 'button';
      const active = opt.scope === 'current'
        ? state.speedScope === 'current'
        : (state.speedScope === 'all' && state.speedRange === opt.range);
      rBtn.className = `agy-cp-seg-btn${active ? ' is-active' : ''}`;
      rBtn.setAttribute('data-cp-speed-filter', opt.id);
      rBtn.textContent = opt.label;
      rBtn.addEventListener('click', () => {
        state.speedRange = opt.range;
        state.speedScope = opt.scope;
        state.speedHoveredKey = '';
        renderPage();
        void loadSpeedData(false);
      });
      rangeSeg.appendChild(rBtn);
    }
    speedHeadRight.appendChild(rangeSeg);

    const speedRefreshBtn = document.createElement('button');
    speedRefreshBtn.type = 'button';
    speedRefreshBtn.className = 'agy-cp-icon-btn';
    speedRefreshBtn.setAttribute('data-cp-speed-refresh', 'true');
    speedRefreshBtn.title = '刷新运行速度统计';
    speedRefreshBtn.setAttribute('aria-label', '刷新运行速度统计');
    speedRefreshBtn.textContent = '↻';
    speedRefreshBtn.addEventListener('click', () => { void loadSpeedData(true); });
    speedHeadRight.appendChild(speedRefreshBtn);

    speedHead.appendChild(speedHeadLeft);
    speedHead.appendChild(speedHeadRight);
    speedCard.appendChild(speedHead);

    const speedBody = document.createElement('div');
    speedBody.style.display = 'flex';
    speedBody.style.flexDirection = 'column';
    speedBody.style.gap = '9px';
    renderSpeedBody(speedBody);
    if (prevSpeedDetOpen) {
      const detEl = speedBody.querySelector?.('.agy-cp-details');
      if (detEl) detEl.open = true;
    }
    speedCard.appendChild(speedBody);
    wrap.appendChild(speedCard);

    // Diagnostics disclosure
    const errText = h.lastError || '';
    const diag = document.createElement('details');
    diag.className = `agy-cp-details is-diag${errText ? ' has-error' : ''}`;
    if (prevDiagOpen) diag.open = true;
    const diagSum = document.createElement('summary');
    const diagLeft = document.createElement('span');
    diagLeft.textContent = '运行诊断';
    const diagMeta = document.createElement('span');
    diagMeta.style.fontFamily = 'var(--agy-font-mono)';
    diagMeta.style.fontSize = '11px';
    diagMeta.style.color = 'var(--agy-muted)';
    const metaParts = [];
    if (h.debugPort) metaParts.push(`CDP :${h.debugPort}`);
    if (h.bundleHash || bundleHash) metaParts.push(String(h.bundleHash || bundleHash).slice(0, 8));
    diagMeta.textContent = metaParts.length ? metaParts.join(' · ') : '未连接';
    diagSum.appendChild(diagLeft);
    diagSum.appendChild(diagMeta);
    diag.appendChild(diagSum);

    const diagBody = document.createElement('div');
    diagBody.className = 'agy-cp-details-body agy-cp-diag-body';
    if (Array.isArray(h.windows) && h.windows.length) {
      const winLine = document.createElement('div');
      winLine.textContent = `窗口: ${h.windows.map(w => w.title || w.id).join(', ')}`;
      diagBody.appendChild(winLine);
    }
    if (h.featureStates || h.domChecks) {
      const pills = document.createElement('div');
      pills.className = 'agy-cp-pills';
      const makePill = (txt, ok) => {
        const sp = document.createElement('span');
        sp.className = ok ? 'agy-cp-pill ok' : 'agy-cp-pill';
        sp.textContent = txt;
        return sp;
      };
      if (h.featureStates) {
        const f = h.featureStates;
        pills.appendChild(makePill(`图标轨: ${f.sidebarHoverRail || 'native'}`, f.sidebarHoverRail === 'collapsed' || f.sidebarHoverRail === 'floating'));
        pills.appendChild(makePill(`空工作区: ${f.keepEmptyWorkspaces || 'idle'}`, f.keepEmptyWorkspaces === 'active'));
        pills.appendChild(makePill(`顶栏标签: ${f.topBarUnifiedTabs || 'idle'}`, f.topBarUnifiedTabs === 'maximized' || f.topBarUnifiedTabs === 'conversation'));
        pills.appendChild(makePill(`浏览器顶栏: ${f.browserToolbar || 'idle'}`, f.browserToolbar === 'mounted' || f.browserToolbar === 'emulating'));
        pills.appendChild(makePill(`Skill 浮层: ${f.skillCopilot || 'idle'}`, f.skillCopilot === 'mounted' || f.skillCopilot === 'open'));
        pills.appendChild(makePill(`速度统计: ${f.speedStats || 'idle'}`, f.speedStats === 'mounted' || f.speedStats === 'open'));
      }
      if (h.domChecks) {
        for (const [k, v] of Object.entries(h.domChecks)) {
          pills.appendChild(makePill(k, Boolean(v)));
        }
      }
      diagBody.appendChild(pills);
    }
    if (errText) {
      const errEl = document.createElement('div');
      errEl.className = 'agy-cp-diag-error';
      errEl.textContent = `状态提示: ${errText}`;
      diagBody.appendChild(errEl);
      if (lastOpenedError !== errText) {
        lastOpenedError = errText;
        diag.open = true;
      }
    } else {
      lastOpenedError = '';
    }
    if (!diagBody.children.length) {
      const emp = document.createElement('div');
      emp.textContent = '暂无诊断详情';
      diagBody.appendChild(emp);
    }
    diag.appendChild(diagBody);
    wrap.appendChild(diag);

    pageEl.appendChild(wrap);
    if (savedScrollTop > 0) {
      pageEl.scrollTop = savedScrollTop;
    }
  };

  const loadKitState = async () => {
    const seq = ++stateReqSeq;
    try {
      const res = await callHost('kit.state');
      if (disposed || seq !== stateReqSeq) return;
      if (res && typeof res === 'object') {
        state.kitData = res;
        if (state.open) renderPage();
      }
    } catch {}
  };

  const loadSpeedData = async (force = false) => {
    const seq = ++speedReqSeq;
    const reqScope = state.speedScope;
    const reqRange = state.speedRange;
    state.speedLoading = true;
    state.speedError = '';
    if (state.open && !state.speedData) renderPage();
    try {
      const cid = extractConvId(globalThis.location?.pathname || '');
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
        if (state.open) renderPage();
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
      if (state.open) renderPage();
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
    resetRelaunchConfirm();
    document.documentElement?.removeAttribute?.(CONTROL_OPEN_HTML_ATTR);
    if (pageEl) {
      pageEl.remove();
      pageEl = null;
    }
    if (hostEl) {
      hostEl.removeAttribute?.(CONTROL_HOST_ATTR);
      hostEl = null;
    }
    setNavActive(false);
  };

  const open = (opts = {}) => {
    if (disposed) return;
    lastRoutePath = String(globalThis.location?.pathname || '');
    const { host, fixed } = resolvePageHost();
    if (!host) return;
    if (hostEl && hostEl !== host) {
      hostEl.removeAttribute?.(CONTROL_HOST_ATTR);
      pageEl?.remove?.();
      pageEl = null;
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
    }
    state.open = true;
    document.documentElement?.setAttribute?.(CONTROL_OPEN_HTML_ATTR, 'true');
    setNavActive(true);
    renderPage();
    if (opts && opts.section === 'speed') {
      const speedCardEl = pageEl?.querySelector?.('[data-testid="agy-kit-page-speed-card"]');
      speedCardEl?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    }
    void loadKitState();
    void loadSpeedData(false);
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

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute(CONTROL_NAV_ATTR, 'true');
    btn.setAttribute('data-testid', 'agy-kit-nav-item');
    btn.setAttribute('aria-current', state.open ? 'page' : 'false');
    btn.title = 'Agy Kit 控制面板';
    btn.appendChild(createSvg(document, 16, ICON_BRAND, 1.75));
    const lbl = document.createElement('span');
    lbl.className = 'truncate';
    lbl.textContent = 'Agy Kit';
    btn.appendChild(lbl);
    btn.addEventListener('click', e => {
      e.stopPropagation();
      open();
    });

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
    if (target?.closest?.(`[${CONTROL_NAV_ATTR}="true"]`)) return;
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
      }
    }
  }, 5000);

  mountNav();
  try {
    const hot = globalThis.__agyControlPageHotState;
    if (hot && typeof hot === 'object' && Date.now() - Number(hot.savedAt || 0) < 5000) {
      delete globalThis.__agyControlPageHotState;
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
        open: state.open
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
