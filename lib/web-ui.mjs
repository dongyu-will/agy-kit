import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { buildAgyScrollbarCss, buildAgyThemeTokensCss } from './ui-tokens.mjs';

function findPreloadJs(env = process.env, home = homedir()) {
  const candidates = [
    env.ANTIGRAVITY_APP_DATA_DIR && join(env.ANTIGRAVITY_APP_DATA_DIR, 'lib', 'node_modules', 'sidecar_sdk', 'preload.js'),
    join(home, '.gemini', 'antigravity', 'lib', 'node_modules', 'sidecar_sdk', 'preload.js')
  ].filter(Boolean);
  for (const p of candidates) {
    if (existsSync(p)) {
      try { return readFileSync(p, 'utf8'); } catch {}
    }
  }
  return '';
}

function readJsonBody(req, maxBytes = 65536) {
  return new Promise((resolve, reject) => {
    let raw = '';
    let settled = false;
    const finish = (err, value) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve(value);
    };
    req.on('data', chunk => {
      if (settled) return;
      raw += chunk;
      if (raw.length > maxBytes) {
        finish(new Error('Request body too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (settled) return;
      if (!raw.trim()) {
        finish(null, {});
        return;
      }
      try { finish(null, JSON.parse(raw)); }
      catch { finish(new Error('Invalid JSON body')); }
    });
    req.on('error', err => finish(err));
  });
}

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

const WEB_UI_FEATURES = [
  {
    id: 'rail',
    key: 'sidebarHoverRail',
    title: '侧边栏折叠 48px 图标轨与悬浮展开',
    desc: '折叠左侧栏保留 48px 窄图标轨，悬停浮层展开完整侧栏',
    icon: '<rect x="3" y="4" width="18" height="16" rx="2.5" /><path d="M9 4v16" />',
    diag: '图标轨',
    fallback: 'native',
    okModes: ['collapsed', 'floating'],
    modeMap: { collapsed: '图标轨', floating: '悬浮展开' }
  },
  {
    id: 'empty-workspaces',
    key: 'keepEmptyWorkspaces',
    title: '保留无活跃对话工作区',
    desc: '工作区下所有对话归档后仍在侧边栏保持可见，支持新建对话、置顶与删除',
    icon: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />',
    diag: '空工作区',
    fallback: 'idle',
    okModes: ['active'],
    modeMap: { active: '已展示' }
  },
  {
    id: 'topbar',
    key: 'topBarUnifiedTabs',
    title: '全屏侧边栏顶栏统一标签页',
    desc: '右侧栏最大化时，顶栏显示主对话与文件、审查、终端统一标签',
    icon: '<rect x="3" y="4" width="18" height="16" rx="2.5" /><path d="M3 9h18" /><path d="M9 4v5" /><path d="M15 4v5" />',
    diag: '顶栏标签',
    fallback: 'idle',
    okModes: ['maximized', 'conversation'],
    modeMap: { maximized: '全屏标签', conversation: '主对话' }
  },
  {
    id: 'browser-toolbar',
    key: 'browserToolbar',
    title: '内置浏览器顶栏设备分辨率切换',
    desc: '在内置浏览器地址栏右侧提供手机/平板/桌面尺寸与横竖屏切换',
    icon: '<rect x="5" y="2.5" width="14" height="19" rx="2.5" /><path d="M10 18.5h4" />',
    diag: '浏览器顶栏',
    fallback: 'idle',
    okModes: ['mounted', 'emulating'],
    modeMap: { mounted: '已挂载', emulating: '模拟中' }
  },
  {
    id: 'skill-copilot',
    key: 'skillCopilot',
    title: '输入框 Skill Copilot 浮层',
    desc: '在对话输入框旁挂载 Skill 面板，支持 AI 预测下一步、中文卡片与使用统计',
    icon: '<path d="M12 3l2.2 5.2L19.5 10.5l-5.3 2.3L12 18l-2.2-5.2L4.5 10.5l5.3-2.3L12 3z" /><circle cx="18.5" cy="18.5" r="1.5" />',
    diag: 'Skill 浮层',
    fallback: 'idle',
    okModes: ['mounted', 'open'],
    modeMap: { mounted: '已挂载', open: '面板展开' }
  },
  {
    id: 'speed-stats',
    key: 'speedStats',
    title: '输入框运行速度统计',
    desc: '在输入框旁快捷查看模型吐字速度、TTFT 首字延迟与异常重试',
    icon: '<path d="M12 14l4-4" /><path d="M3.34 19a10 10 0 1 1 17.32 0" />',
    diag: '速度统计',
    fallback: 'idle',
    okModes: ['mounted', 'open'],
    modeMap: { mounted: '已挂载', open: '面板展开' }
  }
];

function renderFeatureRowsHtml() {
  return WEB_UI_FEATURES.map(f => `        <label class="row row-feature" for="opt-${f.id}">
          <div class="row-main">
            <span class="icon-chip" aria-hidden="true">
              <svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${f.icon}</svg>
            </span>
            <div class="row-copy">
              <div class="row-title-line">
                <span class="row-title">${f.title}</span>
                <span id="state-${f.id}" class="mode-tag hidden"></span>
              </div>
              <div class="row-desc">${f.desc}</div>
            </div>
          </div>
          <span class="switch"><input type="checkbox" role="switch" id="opt-${f.id}" /><span class="slider"></span></span>
        </label>`).join('\n\n');
}

function renderAuxPaneHtml({ version = '0.1.0' } = {}) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="color-scheme" content="light dark" />
  <title>Agy Kit</title>
  <script src="/preload.js"></script>
  <style>
${buildAgyThemeTokensCss(':root', { includeRootColorScheme: true })}
    :root {
      --surface: var(--agy-surface);
      --surface-subtle: var(--agy-subtle);
      --surface-hover: var(--agy-hover);
      --line: var(--agy-border);
      --line-subtle: var(--agy-hairline);
      --text: var(--agy-text);
      --text-muted: var(--agy-muted);
      --accent-primary: var(--agy-accent);
      --accent-primary-fg: var(--agy-accent-fg);

      --ok: var(--agy-ok);
      --ok-bg: var(--agy-ok-soft);
      --ok-border: var(--agy-ok-border);
      --warn: var(--agy-warn);
      --warn-bg: var(--agy-warn-soft);
      --warn-border: var(--agy-warn-border);
      --err: var(--agy-err);
      --err-bg: var(--agy-err-soft);
      --err-border: var(--agy-err-border);

      --scrollbar-thumb: var(--agy-scrollbar-thumb);
      --scrollbar-track: var(--agy-scrollbar-track);

      --shadow-card: var(--agy-shadow-card);
      --switch-track: var(--muted, color-mix(in srgb, var(--foreground, var(--agy-fg-fallback)) 20%, transparent));
      --switch-knob: #ffffff;
    }

    * { box-sizing: border-box; }

    html, body {
      margin: 0;
      padding: 0;
    }
${buildAgyScrollbarCss('html, body')}

    body {
      background: var(--agy-bg);
      color: var(--text);
      font-family: var(--agy-font-sans) !important;
      font-size: 13px;
      line-height: 1.45;
      -webkit-font-smoothing: antialiased;
    }

    .wrap {
      max-width: 540px;
      margin: 0 auto;
      padding: 14px 12px 18px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    /* Header */
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 2px 2px 4px;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
    }
    .brand-icon {
      width: 28px;
      height: 28px;
      border-radius: 8px;
      flex-shrink: 0;
      display: grid;
      place-items: center;
      color: var(--accent-primary);
      background: color-mix(in srgb, var(--accent-primary) 12%, transparent);
      border: 1px solid color-mix(in srgb, var(--accent-primary) 22%, transparent);
    }
    .brand-text { min-width: 0; }
    .title {
      font-size: 14px;
      font-weight: 600;
      letter-spacing: -0.01em;
      margin: 0;
      display: flex;
      align-items: baseline;
      gap: 6px;
      line-height: 1.25;
    }
    .ver {
      font-size: 11px;
      font-weight: 500;
      color: var(--text-muted);
      font-variant-numeric: tabular-nums;
    }
    .subtitle {
      margin: 1px 0 0;
      font-size: 11.5px;
      color: var(--text-muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
      font-size: 11.5px;
      font-weight: 500;
      padding: 3px 9px;
      border-radius: 999px;
      border: 1px solid var(--line);
      background: var(--surface-subtle);
      color: var(--text-muted);
      font-variant-numeric: tabular-nums;
      line-height: 1.3;
      white-space: nowrap;
    }
    .badge.ok { color: var(--ok); background: var(--ok-bg); border-color: var(--ok-border); }
    .badge.warn { color: var(--warn); background: var(--warn-bg); border-color: var(--warn-border); }
    .badge.err { color: var(--err); background: var(--err-bg); border-color: var(--err-border); }
    .dot {
      width: 6.5px;
      height: 6.5px;
      border-radius: 50%;
      background: currentColor;
      opacity: 0.75;
    }
    .dot.ok { opacity: 1; box-shadow: 0 0 0 2.5px color-mix(in srgb, currentColor 22%, transparent); }
    .dot.warn { opacity: 1; }
    .dot.err { opacity: 1; }

    /* Cards (concentric outer 12px / inner 8px / control 7px) */
    .card {
      border: 1px solid var(--line);
      border-radius: var(--agy-radius-outer);
      padding: 12px;
      background: var(--surface);
      color: var(--agy-card-text);
      box-shadow: var(--shadow-card);
    }
    .card-warn {
      border-color: var(--warn-border);
      background: var(--warn-bg);
    }
    .card-settings { padding: 6px; }
    .card-actions { padding: 12px; display: flex; flex-direction: column; gap: 10px; }

    .alert-head {
      display: flex;
      align-items: center;
      gap: 7px;
      font-size: 12.5px;
      font-weight: 600;
      color: var(--warn);
    }
    .muted { color: var(--text-muted); font-size: 12px; margin: 6px 0 0; line-height: 1.45; }
    .muted code {
      font-family: var(--agy-font-mono);
      font-size: 11px;
      padding: 1px 4px;
      border-radius: var(--agy-radius-chip);
      background: var(--surface-subtle);
    }

    /* Switch rows */
    .section-label {
      font-size: 10.5px;
      font-weight: 600;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: var(--text-muted);
      padding: 8px 8px 4px;
    }
    .feature-list {
      display: flex;
      flex-direction: column;
      gap: 2px;
      transition: opacity 0.16s ease;
    }
    .feature-list.is-disabled { opacity: 0.52; }

    .row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 8px;
      border-radius: 8px;
      cursor: pointer;
      user-select: none;
      transition: background-color 0.12s ease;
      -webkit-tap-highlight-color: transparent;
    }
    .row-master {
      background: var(--surface-subtle);
      border: 1px solid var(--line-subtle);
    }
    .feature-list.is-disabled .row-feature { cursor: not-allowed; }
    .row-main {
      display: flex;
      align-items: flex-start;
      gap: 9px;
      min-width: 0;
      flex: 1;
    }
    .icon-chip {
      width: 24px;
      height: 24px;
      border-radius: 7px;
      flex-shrink: 0;
      display: grid;
      place-items: center;
      margin-top: 1px;
      color: var(--text-muted);
      background: var(--surface-subtle);
      border: 1px solid var(--line-subtle);
    }
    .row-master .icon-chip {
      color: var(--accent-primary);
      background: color-mix(in srgb, var(--accent-primary) 12%, transparent);
      border-color: color-mix(in srgb, var(--accent-primary) 22%, transparent);
    }
    .row-copy { min-width: 0; flex: 1; }
    .row-title-line {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;
    }
    .row-title {
      font-weight: 500;
      font-size: 12.5px;
      line-height: 1.35;
      color: inherit;
    }
    .row-desc {
      font-size: 11.5px;
      line-height: 1.4;
      color: var(--text-muted);
      margin-top: 2px;
    }

    .mode-tag {
      font-size: 10.5px;
      font-weight: 500;
      padding: 1px 6px;
      border-radius: 999px;
      color: var(--ok);
      background: var(--ok-bg);
      border: 1px solid var(--ok-border);
      line-height: 1.35;
      white-space: nowrap;
    }

    /* Toggle switch */
    .switch {
      position: relative;
      display: inline-block;
      width: 34px;
      height: 20px;
      flex-shrink: 0;
      -webkit-tap-highlight-color: transparent;
    }
    .switch input {
      position: absolute;
      opacity: 0;
      width: 100%;
      height: 100%;
      margin: 0;
      cursor: pointer;
    }
    .slider {
      position: absolute;
      inset: 0;
      border-radius: 999px;
      pointer-events: none;
      background: var(--switch-track);
      transition: background-color 0.16s ease;
    }
    .slider::before {
      content: "";
      position: absolute;
      left: 2.5px;
      top: 2.5px;
      width: 15px;
      height: 15px;
      border-radius: 50%;
      background: var(--switch-knob);
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.24);
      transition: transform 0.16s cubic-bezier(0.2, 0.8, 0.2, 1);
    }
    .switch input:checked + .slider { background: var(--accent-primary); }
    .switch input:checked + .slider::before { transform: translateX(14px); }
    .switch input:disabled { cursor: not-allowed; }
    .switch input:disabled + .slider { opacity: 0.45; }
    .switch input:focus-visible + .slider {
      outline: 2px solid var(--accent-primary);
      outline-offset: 2px;
    }

    /* Buttons */
    .actions {
      display: flex;
      align-items: center;
      gap: 7px;
      flex-wrap: wrap;
    }
    button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      border: 1px solid var(--line);
      background: var(--surface-subtle);
      color: inherit;
      border-radius: var(--agy-radius-ctrl);
      padding: 6px 11px;
      font: inherit;
      font-size: 12px;
      font-weight: 500;
      line-height: 1.3;
      cursor: pointer;
      transition: background-color 0.12s ease, border-color 0.12s ease, filter 0.12s ease;
      -webkit-tap-highlight-color: transparent;
    }
    button.has-icon { padding-inline: 10px 12px; }
    button svg { flex-shrink: 0; opacity: 0.85; }
    button:disabled { opacity: 0.5; cursor: wait; }
    button:focus-visible {
      outline: 2px solid var(--accent-primary);
      outline-offset: 2px;
    }
    button.btn-primary {
      background: var(--accent-primary);
      color: var(--accent-primary-fg);
      border-color: transparent;
    }
    button.btn-primary svg { opacity: 1; }
    button.btn-danger {
      background: var(--agy-err);
      color: var(--agy-err-fg);
      border-color: transparent;
    }

    @media (hover: hover) {
      .row-master:hover { background: var(--surface-hover); }
      .feature-list:not(.is-disabled) .row-feature:hover { background: var(--surface-hover); }
      button:not(:disabled):hover { background: var(--surface-hover); }
      button.btn-primary:not(:disabled):hover {
        background: var(--accent-primary);
        filter: brightness(1.08);
      }
      button.btn-danger:not(:disabled):hover {
        background: var(--agy-err);
        filter: brightness(1.08);
      }
      .diag-summary:hover { background: var(--surface-hover); }
    }

    /* Status toast & Update box */
    .toast-msg {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 6px 9px;
      border-radius: 8px;
      font-size: 11.5px;
      color: inherit;
      background: var(--surface-subtle);
      border: 1px solid var(--line-subtle);
    }
    .update-box {
      padding: 9px 10px;
      border-radius: 8px;
      border: 1px solid var(--line-subtle);
      background: var(--surface-subtle);
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .update-box.has-update {
      border-color: color-mix(in srgb, var(--accent-primary) 30%, var(--line));
      background: color-mix(in srgb, var(--accent-primary) 7%, var(--surface-subtle));
    }
    .update-head {
      font-size: 12px;
      font-weight: 500;
      color: inherit;
      line-height: 1.4;
    }
    .commit-list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .commit-item {
      display: flex;
      align-items: baseline;
      gap: 6px;
      font-size: 11.5px;
      line-height: 1.4;
      min-width: 0;
    }
    .commit-sha {
      font-family: var(--agy-font-mono);
      font-size: 10.5px;
      padding: 1px 5px;
      border-radius: 4px;
      flex-shrink: 0;
      color: var(--text-muted);
      background: var(--surface);
      border: 1px solid var(--line-subtle);
      font-variant-numeric: tabular-nums;
    }
    .commit-subject {
      color: var(--text-muted);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    /* Recovery command box */
    .cmd-box {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-top: 9px;
      padding: 6px 8px;
      border-radius: 8px;
      border: 1px solid var(--line);
      background: var(--surface);
    }
    .cmd-text {
      font-family: var(--agy-font-mono);
      font-size: 11px;
      word-break: break-all;
      user-select: all;
      color: inherit;
    }

    /* Collapsible diagnostics */
    .diag-disclosure {
      border: 1px solid var(--line);
      border-radius: 12px;
      background: var(--surface);
      color: var(--agy-card-text);
      overflow: hidden;
    }
    .diag-disclosure.has-error { border-color: var(--err-border); }
    .diag-summary {
      list-style: none;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 9px 12px;
      cursor: pointer;
      user-select: none;
      font-size: 12px;
      color: var(--text-muted);
      transition: background-color 0.12s ease;
      -webkit-tap-highlight-color: transparent;
    }
    .diag-summary::-webkit-details-marker { display: none; }
    .diag-summary:focus-visible {
      outline: 2px solid var(--accent-primary);
      outline-offset: -2px;
    }
    .diag-summary-left {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-weight: 500;
      color: var(--agy-card-text);
    }
    .diag-chevron {
      transition: transform 0.16s ease;
      color: var(--text-muted);
    }
    .diag-disclosure[open] .diag-chevron { transform: rotate(90deg); }
    .diag-meta {
      font-family: var(--agy-font-mono);
      font-size: 11px;
      color: var(--text-muted);
      font-variant-numeric: tabular-nums;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .diag-body {
      border-top: 1px solid var(--line-subtle);
      padding: 10px 12px;
      font-family: var(--agy-font-mono);
      font-size: 11px;
      color: var(--text-muted);
      display: flex;
      flex-direction: column;
      gap: 7px;
      word-break: break-all;
    }
    .pills { display: flex; flex-wrap: wrap; gap: 5px; }
    .pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 7px;
      border-radius: 6px;
      font-size: 11px;
      border: 1px solid var(--line);
      background: var(--surface-subtle);
      color: var(--text-muted);
    }
    .pill.ok {
      border-color: var(--ok-border);
      background: var(--ok-bg);
      color: var(--ok);
    }
    .diag-error {
      padding: 6px 8px;
      border-radius: 7px;
      border: 1px solid var(--err-border);
      background: var(--err-bg);
      color: var(--err);
    }

    /* Auxiliary Cards (zero-CDP native view) */
    .card-context {
      display: flex;
      flex-direction: column;
      gap: 9px;
      padding: 11px 12px;
    }
    .sp-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .sp-head-left {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }
    .sp-title {
      font-size: 12.5px;
      font-weight: 600;
      color: inherit;
      white-space: nowrap;
    }
    .sp-icon-btn {
      width: 26px;
      height: 26px;
      padding: 0;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border: 1px solid transparent;
      border-radius: var(--agy-radius-ctrl);
      background: transparent;
      color: var(--text-muted);
      font-size: 15px;
      line-height: 1;
      cursor: pointer;
    }
    .sp-icon-btn:hover { color: var(--text); background: var(--surface-hover); }
    .sp-hover-readout {
      font-size: 10.5px;
      color: var(--text-muted);
      min-height: 14px;
      font-variant-numeric: tabular-nums;
    }
    .sp-kpi {
      padding: 6px 8px;
      border-radius: 8px;
      border: 1px solid var(--line-subtle);
      background: var(--surface-subtle);
    }
    .sp-kpi-lbl {
      font-size: 10px;
      color: var(--text-muted);
    }
    .sp-kpi-val {
      margin-top: 2px;
      font-size: 12px;
      font-weight: 600;
      color: inherit;
      font-variant-numeric: tabular-nums;
    }
    .sp-details {
      border: 1px solid var(--line-subtle);
      border-radius: var(--agy-radius-card);
      background: var(--surface-subtle);
      overflow: hidden;
    }
    .sp-details summary {
      list-style: none;
      padding: 6px 9px;
      font-size: 11px;
      font-weight: 600;
      color: inherit;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      transition: background-color 0.12s ease;
    }
    .sp-details summary::after {
      content: "›";
      font-size: 13px;
      line-height: 1;
      color: var(--text-muted);
      transition: transform 0.14s ease;
    }
    .sp-details[open] summary::after { transform: rotate(90deg); }
    @media (hover: hover) {
      .sp-details summary:hover { background: var(--surface-hover); }
    }
    .sp-details summary::-webkit-details-marker { display: none; }
    .sp-details-body {
      border-top: 1px solid var(--line-subtle);
      padding: 6px 9px;
      display: flex;
      flex-direction: column;
      gap: 3px;
      font-size: 11px;
      color: var(--text-muted);
      font-variant-numeric: tabular-nums;
    }
    .sp-detail-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .sp-detail-name {
      color: var(--agy-card-text);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .sp-empty {
      font-size: 11.5px;
      color: var(--text-muted);
      padding: 8px 4px;
      text-align: center;
    }

    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after {
        transition-duration: 0.01ms !important;
        animation-duration: 0.01ms !important;
      }
    }

    .hidden { display: none !important; }

    /* Runtime Speed Card */
    .sp-head-right {
      display: flex;
      align-items: center;
      gap: 5px;
      flex-wrap: wrap;
    }
    .sp-seg {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 2px;
      border-radius: 7px;
      border: 1px solid var(--line-subtle);
      background: var(--surface-subtle);
    }
    .sp-seg-btn {
      border: none;
      background: transparent;
      color: var(--text-muted);
      font-size: 10.5px;
      font-weight: 500;
      padding: 2px 6px;
      border-radius: 5px;
      cursor: pointer;
    }
    .sp-seg-btn.is-active {
      background: var(--surface);
      color: var(--text);
      font-weight: 600;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
    }
    .sp-status-pill {
      font-size: 10.5px;
      font-weight: 600;
      padding: 2px 7px;
      border-radius: 999px;
      border: 1px solid var(--line);
      background: var(--surface-subtle);
      color: var(--text-muted);
      white-space: nowrap;
    }
    .sp-status-pill.status-fast { color: var(--ok); background: var(--ok-bg); border-color: var(--ok-border); }
    .sp-status-pill.status-slow { color: var(--warn); background: var(--warn-bg); border-color: var(--warn-border); }
    .sp-status-pill.status-degraded { color: var(--err); background: var(--err-bg); border-color: var(--err-border); }
    .sp-diag {
      padding: 6px 8px;
      border-radius: 7px;
      border: 1px solid var(--line-subtle);
      background: var(--surface-subtle);
      color: var(--text-muted);
      font-size: 11.5px;
      line-height: 1.4;
    }
    .sp-diag.is-warn { border-color: var(--warn-border); background: var(--warn-bg); color: var(--text); }
    .sp-diag.is-err { border-color: var(--err-border); background: var(--err-bg); color: var(--text); }
    .sp-kpis {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 6px;
    }
    .sp-kpi-sub {
      margin-top: 1px;
      font-size: 10px;
      color: var(--text-muted);
      font-variant-numeric: tabular-nums;
    }
    .sp-chart-box {
      padding: 7px 8px;
      border-radius: 8px;
      border: 1px solid var(--line-subtle);
      background: var(--surface-subtle);
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .sp-chart-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .sp-bars {
      display: flex;
      align-items: flex-end;
      gap: 3px;
      height: 54px;
      padding: 4px 2px 2px;
      border-bottom: 1px solid var(--line-subtle);
    }
    .sp-bar-col {
      flex: 1 1 0;
      min-width: 4px;
      height: 100%;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: flex-end;
      position: relative;
      cursor: pointer;
    }
    .sp-bar {
      width: 100%;
      max-width: 16px;
      min-height: 3px;
      border-radius: 3px 3px 1px 1px;
      background: var(--accent-primary);
      opacity: 0.85;
    }
    .sp-bar-col.is-slow .sp-bar { background: var(--warn); }
    .sp-bar-col.is-err .sp-bar { background: var(--err); }
    .sp-bar-col.is-active .sp-bar { opacity: 1; box-shadow: 0 0 0 1px var(--text); }
    .sp-err-dot {
      position: absolute;
      top: 0;
      width: 5px;
      height: 5px;
      border-radius: 50%;
      background: var(--err);
    }
    .sp-models {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .sp-model-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 5px 7px;
      border-radius: 7px;
      border: 1px solid var(--line-subtle);
      background: var(--surface-subtle);
      font-size: 11px;
      font-variant-numeric: tabular-nums;
    }
    .sp-model-name {
      font-weight: 600;
      color: var(--agy-card-text);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      min-width: 0;
    }
    .sp-model-meta {
      color: var(--text-muted);
      white-space: nowrap;
      flex-shrink: 0;
    }
  </style>
</head>
<body>
  <div class="wrap">
    <header class="header">
      <div class="brand">
        <div class="brand-icon" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
            <rect x="3" y="4" width="18" height="16" rx="3" />
            <path d="M9 4v16" />
            <path d="M13 9h4" />
            <path d="M13 13h4" />
          </svg>
        </div>
        <div class="brand-text">
          <h1 class="title">Agy Kit <span class="ver">v${escapeHtml(version)}</span></h1>
          <p class="subtitle">Antigravity 原生界面增强与 Skill 副驾驶</p>
        </div>
      </div>
      <span id="status-badge" class="badge"><span id="dot" class="dot"></span><span id="statusText">检测中…</span></span>
    </header>

    <section id="recovery-card" class="card card-warn hidden" aria-live="polite">
      <div class="alert-head">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
          <path d="M12 9v4" />
          <path d="M12 17h.01" />
        </svg>
        <span>需要开启 Antigravity 调试端口</span>
      </div>
      <p class="muted" id="recovery-desc">原生界面注入依赖 <code>--remote-debugging-port=0</code>，请以调试模式启动或重启 Antigravity。</p>
      <div class="actions" style="margin-top:9px;">
        <button id="btn-relaunch" type="button" class="btn-primary hidden">以调试模式重启 Antigravity</button>
      </div>
      <div class="cmd-box">
        <code id="manual-cmd" class="cmd-text"></code>
        <button id="btn-copy-cmd" type="button" style="flex-shrink:0;padding:4px 9px;">复制命令</button>
      </div>
    </section>

    <section id="speed-card" class="card card-context" aria-live="polite">
      <div class="sp-head">
        <div class="sp-head-left">
          <span class="sp-title">运行速度统计</span>
          <span id="sp-status" class="sp-status-pill hidden"></span>
        </div>
        <div class="sp-head-right">
          <div id="sp-range-seg" class="sp-seg">
            <button type="button" class="sp-seg-btn is-active" data-sp-range="today" data-sp-scope="all">今天</button>
            <button type="button" class="sp-seg-btn" data-sp-range="24h" data-sp-scope="all">24h</button>
            <button type="button" class="sp-seg-btn" data-sp-range="7d" data-sp-scope="all">7天</button>
            <button type="button" class="sp-seg-btn" data-sp-range="30d" data-sp-scope="all">30天</button>
            <button type="button" class="sp-seg-btn" data-sp-range="all" data-sp-scope="current">当前</button>
          </div>
          <button id="sp-refresh" type="button" class="sp-icon-btn" title="刷新运行速度统计" aria-label="刷新运行速度统计">↻</button>
        </div>
      </div>
      <div id="sp-body" style="display:flex;flex-direction:column;gap:8px;">
        <div class="sp-empty">正在加载运行速度统计…</div>
      </div>
    </section>

    <section class="card card-settings">
      <label class="row row-master" for="opt-enabled">
        <div class="row-main">
          <span class="icon-chip" aria-hidden="true">
            <svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 2v10" />
              <path d="M18.4 6.6a9 9 0 1 1-12.77.04" />
            </svg>
          </span>
          <div class="row-copy">
            <div class="row-title">启用 Agy Kit 总开关</div>
            <div class="row-desc">关闭后立即清理注入样式与 DOM，恢复原始界面</div>
          </div>
        </div>
        <span class="switch"><input type="checkbox" role="switch" id="opt-enabled" /><span class="slider"></span></span>
      </label>

      <div class="section-label">功能模块</div>

      <div id="feature-list" class="feature-list">
${renderFeatureRowsHtml()}
      </div>
    </section>

    <section class="card card-actions">
      <div class="actions">
        <button id="btn-reinject" type="button" class="has-icon">
          <svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M21 12a9 9 0 1 1-2.64-6.36" />
            <path d="M21 3v6h-6" />
          </svg>
          <span>重新注入</span>
        </button>
        <button id="btn-check-update" type="button" class="has-icon">
          <svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 3v12" />
            <path d="m7 10 5 5 5-5" />
            <path d="M5 20h14" />
          </svg>
          <span>检查更新</span>
        </button>
        <button id="btn-apply-update" type="button" class="btn-primary has-icon hidden">
          <svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 19V5" />
            <path d="m5 12 7-7 7 7" />
          </svg>
          <span>立即更新</span>
        </button>
      </div>
      <div id="msg" class="toast-msg hidden" role="status" aria-live="polite"></div>
      <div id="update-info" class="update-box hidden"></div>
    </section>

    <details id="diag-disclosure" class="diag-disclosure">
      <summary class="diag-summary">
        <span class="diag-summary-left">
          <svg class="diag-chevron" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="m9 18 6-6-6-6" />
          </svg>
          <span>运行诊断</span>
        </span>
        <span id="diag-meta" class="diag-meta">未连接</span>
      </summary>
      <div id="diag" class="diag-body"></div>
    </details>
  </div>
  <script>
    (function () {
      function getToken() {
        var cfg = window.__ANTIGRAVITY_SIDECAR_CONFIG__;
        if (cfg && typeof cfg.token === 'string' && cfg.token) return cfg.token;
        var q = window.__ANTIGRAVITY_SIDECAR_SEARCH__ || window.location.search || '';
        if (q && q[0] !== '?') q = '?' + q;
        return new URLSearchParams(q).get('token') || '';
      }
      function apiHeaders() {
        var t = getToken();
        var h = { 'Content-Type': 'application/json' };
        if (t) h['x-sidecar-token'] = t;
        return h;
      }
      async function copyText(text) {
        if (!text) return false;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(text);
          return true;
        }
        var ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        return true;
      }
      var byId = function (id) { return document.getElementById(id); };
      function el(tag, cls, text, children) {
        var n = document.createElement(tag);
        if (cls) n.className = cls;
        if (text !== undefined && text !== null) n.textContent = text;
        if (children) children.forEach(function (c) { if (c) n.appendChild(c); });
        return n;
      }
      var elBadge = byId('status-badge'), elDot = byId('dot'), elStatus = byId('statusText');
      var elDiagDisclosure = byId('diag-disclosure'), elDiagMeta = byId('diag-meta'), elDiag = byId('diag');
      var elRecovery = byId('recovery-card'), elRecoveryDesc = byId('recovery-desc');
      var elBtnRelaunch = byId('btn-relaunch'), elManualCmd = byId('manual-cmd'), elBtnCopy = byId('btn-copy-cmd');
      var elFeatureList = byId('feature-list'), elEnabled = byId('opt-enabled');
      var featureItems = ${JSON.stringify(WEB_UI_FEATURES.map(f => ({
        optId: `opt-${f.id}`,
        stateId: `state-${f.id}`,
        key: f.key,
        diag: f.diag,
        fallback: f.fallback,
        okModes: f.okModes,
        modeMap: f.modeMap
      })))}.map(function (f) {
        f.elOpt = byId('opt-' + f.optId.slice(4));
        f.elState = byId(f.stateId);
        return f;
      });
      var elBtn = byId('btn-reinject'), elBtnCheckUpdate = byId('btn-check-update'), elBtnApplyUpdate = byId('btn-apply-update');
      var elUpdateInfo = byId('update-info'), elMsg = byId('msg');
      var msgTimer = null;
      var confirmResetTimer = null;
      var relaunchArmed = false;
      var lastOpenedError = '';

      function showMsg(text, sticky) {
        if (msgTimer) { clearTimeout(msgTimer); msgTimer = null; }
        elMsg.textContent = text || '';
        elMsg.classList.toggle('hidden', !text);
        if (text && !sticky) {
          msgTimer = setTimeout(function () {
            elMsg.textContent = '';
            elMsg.classList.add('hidden');
            msgTimer = null;
          }, 2500);
        }
      }

      function resetRelaunchConfirm() {
        relaunchArmed = false;
        if (confirmResetTimer) { clearTimeout(confirmResetTimer); confirmResetTimer = null; }
        elBtnRelaunch.textContent = '以调试模式重启 Antigravity';
        elBtnRelaunch.className = 'btn-primary';
      }

      function makePill(text, ok) { return el('span', ok ? 'pill ok' : 'pill', text); }

      function setModeTag(node, label, visible) {
        if (!node) return;
        node.textContent = (visible && label) ? label : '';
        node.classList.toggle('hidden', !(visible && label));
      }

      function renderUpdateInfo(u) {
        elUpdateInfo.textContent = '';
        if (!u) {
          elUpdateInfo.classList.remove('has-update');
          elUpdateInfo.classList.add('hidden');
          elBtnApplyUpdate.classList.add('hidden');
          return;
        }
        var hasContent = false;
        if (u.message) {
          elUpdateInfo.appendChild(el('div', 'update-head', u.message));
          hasContent = true;
        }
        if (u.commits && u.commits.length) {
          elUpdateInfo.appendChild(el('ul', 'commit-list', null, u.commits.slice(0, 3).map(function (c) {
            return el('li', 'commit-item', null, [
              el('code', 'commit-sha', c.sha || ''),
              el('span', 'commit-subject', c.subject || '')
            ]);
          })));
          hasContent = true;
        }
        elUpdateInfo.classList.toggle('has-update', Boolean(u.hasUpdate));
        elUpdateInfo.classList.toggle('hidden', !hasContent);
        elBtnApplyUpdate.classList.toggle('hidden', !(u.hasUpdate && u.canUpdate));
      }

      function applyState(data) {
        if (!data) return;
        var s = data.settings || {};
        var h = data.health || {};
        var launch = data.launch || {};
        var masterEnabled = s.enabled !== false;

        elEnabled.checked = masterEnabled;
        elFeatureList.classList.toggle('is-disabled', !masterEnabled);

        var connState = h.connectionState || (h.connected ? 'connected' : 'port-missing');
        var badgeKind = 'err';
        if (connState === 'connected') {
          badgeKind = masterEnabled ? 'ok' : 'warn';
          elStatus.textContent = (masterEnabled ? '运行正常 (' : '已暂停 (') + (h.windowCount || 0) + ' 窗口)';
        } else if (connState === 'waiting-window') {
          badgeKind = 'warn';
          elStatus.textContent = '等待主窗口';
        } else {
          elStatus.textContent = (connState === 'port-missing' || connState === 'port-stale') ? '未开启调试端口' : '连接异常';
        }
        elBadge.className = 'badge ' + badgeKind;
        elDot.className = 'dot ' + badgeKind;

        var fs = (masterEnabled && h.featureStates) ? h.featureStates : null;
        featureItems.forEach(function (f) {
          f.elOpt.checked = s[f.key] !== false;
          f.elOpt.disabled = !masterEnabled;
          var label = fs && f.modeMap[fs[f.key]];
          setModeTag(f.elState, label, Boolean(label));
        });

        if (connState === 'port-missing' || connState === 'port-stale') {
          elRecovery.classList.remove('hidden');
          elRecoveryDesc.textContent = connState === 'port-stale'
            ? '检测到残留的 DevToolsActivePort，当前调试端口不可达，请以调试模式重启 Antigravity。'
            : '原生界面注入依赖 --remote-debugging-port=0，当前未检测到活动调试端口。';
          elManualCmd.textContent = launch.manualCommand || 'open -a Antigravity --args --remote-debugging-port=0';
          elBtnRelaunch.classList.toggle('hidden', !launch.canRelaunch);
          if (launch.canRelaunch) elBtnRelaunch.disabled = Boolean(launch.relaunchInProgress);
        } else {
          elRecovery.classList.add('hidden');
          resetRelaunchConfirm();
        }

        var metaParts = [];
        if (h.debugPort) metaParts.push('CDP :' + h.debugPort);
        if (h.bundleHash) metaParts.push(String(h.bundleHash).slice(0, 8));
        elDiagMeta.textContent = metaParts.length ? metaParts.join(' · ') : '未连接';

        elDiag.textContent = '';
        if (h.windows && h.windows.length) {
          elDiag.appendChild(el('div', null, '窗口: ' + h.windows.map(function (w) { return w.title || w.id; }).join(', ')));
        }

        if (h.featureStates || h.domChecks) {
          var pills = el('div', 'pills');
          if (h.featureStates) {
            featureItems.forEach(function (f) {
              var mode = h.featureStates[f.key] || f.fallback;
              pills.appendChild(makePill(f.diag + ': ' + mode, f.okModes.indexOf(mode) !== -1));
            });
          }
          if (h.domChecks) {
            Object.keys(h.domChecks).forEach(function (k) { pills.appendChild(makePill(k, Boolean(h.domChecks[k]))); });
          }
          elDiag.appendChild(pills);
        }

        var errText = h.lastError || '';
        elDiagDisclosure.classList.toggle('has-error', Boolean(errText));
        if (errText) {
          elDiag.appendChild(el('div', 'diag-error', '状态提示: ' + errText));
          if (lastOpenedError !== errText) {
            lastOpenedError = errText;
            elDiagDisclosure.open = true;
          }
        } else {
          lastOpenedError = '';
        }
        if (!elDiag.childNodes.length) {
          elDiag.appendChild(el('div', null, '暂无诊断详情'));
        }
        if (data.update !== undefined) renderUpdateInfo(data.update);
      }

      async function refresh() {
        try {
          var res = await fetch('/api/status', { headers: apiHeaders() });
          if (res.ok) applyState(await res.json());
        } catch {}
      }

      async function patchSettings(patch) {
        showMsg('保存中…', true);
        try {
          var res = await fetch('/api/settings', {
            method: 'POST',
            headers: apiHeaders(),
            body: JSON.stringify(patch)
          });
          if (res.ok) {
            applyState(await res.json());
            showMsg('已即时生效');
          } else {
            showMsg('保存失败 (' + res.status + ')');
          }
        } catch (err) {
          showMsg('保存失败: ' + err.message);
        }
      }

      elEnabled.addEventListener('change', function () { patchSettings({ enabled: elEnabled.checked }); });
      featureItems.forEach(function (f) {
        f.elOpt.addEventListener('change', function () {
          var p = {};
          p[f.key] = f.elOpt.checked;
          patchSettings(p);
        });
      });

      elBtnRelaunch.addEventListener('click', async function () {
        if (!relaunchArmed) {
          relaunchArmed = true;
          elBtnRelaunch.textContent = '确认立即重启 Antigravity';
          elBtnRelaunch.className = 'btn-danger';
          confirmResetTimer = setTimeout(resetRelaunchConfirm, 5000);
          return;
        }
        resetRelaunchConfirm();
        elBtnRelaunch.disabled = true;
        showMsg('正在调度重启…', true);
        try {
          var res = await fetch('/api/relaunch', { method: 'POST', headers: apiHeaders(), body: '{}' });
          var data = await res.json().catch(function () { return {}; });
          if (res.ok) {
            applyState(data);
            showMsg((data.relaunch && data.relaunch.message) || '已调度重启');
          } else {
            showMsg(data.error || ('重启失败 (' + res.status + ')'));
          }
        } catch (err) {
          showMsg('重启失败: ' + err.message);
        } finally {
          elBtnRelaunch.disabled = false;
        }
      });

      elBtnCopy.addEventListener('click', async function () {
        var cmd = elManualCmd.textContent || '';
        if (!cmd) return;
        try {
          await copyText(cmd);
          elBtnCopy.textContent = '已复制';
          setTimeout(function () { elBtnCopy.textContent = '复制命令'; }, 2000);
        } catch {
          showMsg('复制失败，请手动复制');
        }
      });

      async function runPostAction(url, btns, busyMsg, okMsg, errPrefix, field) {
        btns.forEach(function (b) { b.disabled = true; });
        showMsg(busyMsg, true);
        try {
          var res = await fetch(url, { method: 'POST', headers: apiHeaders(), body: '{}' });
          var data = field ? await res.json().catch(function () { return {}; }) : null;
          if (res.ok) {
            applyState(data || await res.json());
            showMsg((field && data[field] && data[field].message) || okMsg);
          } else {
            showMsg((data && data.error) || (errPrefix + ' (' + res.status + ')'));
          }
        } catch (err) {
          showMsg(errPrefix + ': ' + err.message);
        } finally {
          btns.forEach(function (b) { b.disabled = false; });
        }
      }

      elBtn.addEventListener('click', function () {
        void runPostAction('/api/reinject', [elBtn], '正在重新注入…', '已重新注入', '操作失败');
      });
      elBtnCheckUpdate.addEventListener('click', function () {
        void runPostAction('/api/update/check', [elBtnCheckUpdate, elBtnApplyUpdate], '检查更新中…', '检查完成', '检查失败', 'update');
      });
      elBtnApplyUpdate.addEventListener('click', function () {
        void runPostAction('/api/update/apply', [elBtnCheckUpdate, elBtnApplyUpdate], '正在拉取更新…', '更新完成', '更新失败', 'update');
      });

      function resolveSidecarConvId() {
        if (window.sidecar && typeof window.sidecar.conversationId === 'string' && window.sidecar.conversationId) {
          return window.sidecar.conversationId;
        }
        var cfg = window.__ANTIGRAVITY_SIDECAR_CONFIG__;
        if (cfg && typeof cfg.conversationId === 'string' && cfg.conversationId) return cfg.conversationId;
        var q = window.__ANTIGRAVITY_SIDECAR_SEARCH__ || window.location.search || '';
        if (q && q[0] !== '?') q = '?' + q;
        return new URLSearchParams(q).get('conversationId') || '';
      }

      if (window.sidecar && typeof window.sidecar.onWorkspaceChange === 'function') {
        window.sidecar.onWorkspaceChange(function () {
          if (speedScope === 'current') void refreshSpeed(false);
        });
      }

      var elSpStatus = document.getElementById('sp-status');
      var elSpBody = document.getElementById('sp-body');
      var elSpRefresh = document.getElementById('sp-refresh');
      var elSpRangeSeg = document.getElementById('sp-range-seg');
      var speedData = null;
      var speedRange = 'today';
      var speedScope = 'all';
      var speedMetric = 'tps';
      var speedReqSeq = 0;
      var speedPollTick = 0;

      function fmtSpDur(ms) {
        var n = Number(ms);
        if (!isFinite(n) || n < 0) return '—';
        if (n === 0) return '0s';
        if (n < 1000) return Math.round(n) + 'ms';
        var sec = n / 1000;
        if (sec < 60) return sec.toFixed(1).replace(/\\.0$/, '') + 's';
        var mins = Math.floor(sec / 60);
        var rem = Math.round(sec % 60);
        return rem > 0 ? (mins + 'm ' + rem + 's') : (mins + 'm');
      }

      function fmtSpTps(tps) {
        var n = Number(tps);
        if (!isFinite(n) || n <= 0) return '—';
        return n.toFixed(1) + ' tok/s';
      }

      function fmtSpTime(tsMs) {
        if (!tsMs) return '';
        var d = new Date(tsMs);
        var p = function (n) { return String(n).padStart(2, '0'); };
        return p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
      }

      function setSpHover(key, buckets) {
        var nodes = elSpBody.querySelectorAll('[data-sp-bucket]');
        for (var i = 0; i < nodes.length; i += 1) {
          nodes[i].classList.toggle('is-active', Boolean(key && nodes[i].getAttribute('data-sp-bucket') === key));
        }
        var readout = elSpBody.querySelector('.sp-hover-readout');
        if (readout) {
          if (!key) {
            readout.textContent = '悬停柱条查看该时段速度、耗时与异常次数';
          } else {
            var hit = buckets.find(function (b) { return b.key === key; });
            if (!hit) {
              readout.textContent = '';
            } else {
              var errP = hit.errorCount > 0 ? (' · 异常 ' + hit.errorCount + ' 次') : '';
              var tpsP = hit.effectiveTps > 0 ? (' · ' + fmtSpTps(hit.effectiveTps)) : '';
              readout.textContent = hit.label + '：' + hit.llmCount + ' 步 · 中位 ' + fmtSpDur(hit.medianLatencyMs) + tpsP + errP;
            }
          }
        }
      }

      function renderSpeedCard(data, errText) {
        var prevDet = elSpBody.querySelector('details');
        var prevDetOpen = Boolean(prevDet && prevDet.open);
        elSpBody.textContent = '';
        var s = data && data.summary;

        if (errText && (!data || !s)) {
          elSpStatus.classList.add('hidden');
          elSpBody.appendChild(el('div', 'sp-empty', '加载失败：' + errText));
          return;
        }
        if (!s || s.llmCount === 0) {
          elSpStatus.classList.add('hidden');
          if (s && s.contextAlert && s.contextAlert.message) {
            var ctxEmptyBanner = el('div', 'sp-diag is-warn', s.contextAlert.message);
            ctxEmptyBanner.setAttribute('data-sp-context-alert', 'true');
            elSpBody.appendChild(ctxEmptyBanner);
          }
          elSpBody.appendChild(el('div', 'sp-empty', (s && s.diagnosis) || '所选时间范围内暂无模型运行记录'));
          return;
        }

        elSpStatus.textContent = s.statusLabel || '正常';
        elSpStatus.className = 'sp-status-pill status-' + (s.status || 'idle');
        elSpStatus.classList.remove('hidden');

        var tone = (s.status === 'degraded' || (s.errorCount || 0) >= 3)
          ? ' is-err'
          : ((s.status === 'slow' || (s.errorCount || 0) > 0) ? ' is-warn' : '');
        elSpBody.appendChild(el('div', 'sp-diag' + tone, s.diagnosis || ''));

        if (s.contextAlert && s.contextAlert.message) {
          var ctxBanner = el('div', 'sp-diag is-warn', s.contextAlert.message);
          ctxBanner.setAttribute('data-sp-context-alert', 'true');
          elSpBody.appendChild(ctxBanner);
        }

        elSpBody.appendChild(el('div', 'sp-kpis', null, [
          ['有效输出速度', fmtSpTps(s.effectiveTps), s.streamTps > 0 ? ('流式 ' + fmtSpTps(s.streamTps)) : ('共 ' + s.llmCount + ' 步')],
          ['单步响应中位', fmtSpDur(s.medianLatencyMs), 'P90 ' + fmtSpDur(s.p90LatencyMs)],
          ['首字响应 TTFT', s.medianTtftMs > 0 ? fmtSpDur(s.medianTtftMs) : '—', '缓存命中 ' + (s.cacheHitRatio != null ? s.cacheHitRatio : 0) + '%'],
          ['本地工具 / 异常', s.toolCount > 0 ? fmtSpDur(s.medianToolMs) : '0 次', '异常重试 ' + (s.errorCount || 0) + ' 次']
        ].map(function (item) {
          return el('div', 'sp-kpi', null, [
            el('div', 'sp-kpi-lbl', item[0]),
            el('div', 'sp-kpi-val', item[1]),
            el('div', 'sp-kpi-sub', item[2])
          ]);
        })));

        var buckets = Array.isArray(data.buckets) ? data.buckets.slice(-24) : [];
        if (buckets.length > 0) {
          var cTitle = el('span', null, speedScope === 'current' ? ('最近 ' + buckets.length + ' 步') : '分时段趋势');
          cTitle.style.fontSize = '11px';
          cTitle.style.fontWeight = '600';
          cTitle.style.color = 'var(--text-muted)';
          var mSeg = el('div', 'sp-seg', null, [['tps', '速度'], ['latency', '耗时']].map(function (opt) {
            var mb = el('button', 'sp-seg-btn' + (speedMetric === opt[0] ? ' is-active' : ''), opt[1]);
            mb.type = 'button';
            mb.addEventListener('click', function () {
              if (speedMetric === opt[0]) return;
              speedMetric = opt[0];
              renderSpeedCard(speedData, '');
            });
            return mb;
          }));
          var vals = buckets.map(function (b) {
            return speedMetric === 'tps' ? Number(b.effectiveTps || 0) : Number(b.medianLatencyMs || 0);
          });
          var maxVal = Math.max.apply(null, [1].concat(vals));
          var bars = el('div', 'sp-bars', null, buckets.map(function (b, idx) {
            var pct = Math.max(8, Math.round((vals[idx] / maxVal) * 100));
            var isSlow = b.medianLatencyMs >= 16000 || (b.effectiveTps > 0 && b.effectiveTps < 28);
            var hasErr = (b.errorCount || 0) > 0;
            var bar = el('div', 'sp-bar');
            bar.style.height = pct + '%';
            var col = el('div', 'sp-bar-col' + (hasErr ? ' is-err' : (isSlow ? ' is-slow' : '')), null, [
              hasErr ? el('span', 'sp-err-dot') : null,
              bar
            ]);
            col.setAttribute('data-sp-bucket', b.key);
            col.title = b.label + ': ' + b.llmCount + ' 步 · ' + fmtSpDur(b.medianLatencyMs) + ' · ' + fmtSpTps(b.effectiveTps);
            col.addEventListener('mouseenter', function () { setSpHover(b.key, buckets); });
            col.addEventListener('mouseleave', function () { setSpHover('', buckets); });
            return col;
          }));
          elSpBody.appendChild(el('div', 'sp-chart-box', null, [
            el('div', 'sp-chart-head', null, [cTitle, mSeg]),
            bars,
            el('div', 'sp-hover-readout', '悬停柱条查看该时段速度、耗时与异常次数')
          ]));
        }

        var models = Array.isArray(data.models) ? data.models.slice(0, 4) : [];
        if (models.length > 0) {
          elSpBody.appendChild(el('div', 'sp-models', null, models.map(function (m) {
            return el('div', 'sp-model-row', null, [
              el('span', 'sp-model-name', m.label || m.modelKey),
              el('span', 'sp-model-meta', m.llmCount + ' 步 · ' + fmtSpDur(m.medianLatencyMs) + (m.effectiveTps > 0 ? (' · ' + fmtSpTps(m.effectiveTps)) : ''))
            ]);
          })));
        }

        var rErrs = Array.isArray(data.recentErrors) ? data.recentErrors : [];
        var sSteps = Array.isArray(data.slowestSteps) ? data.slowestSteps : [];
        if (rErrs.length > 0 || sSteps.length > 0) {
          var dBody = el('div', 'sp-details-body', null, rErrs.map(function (e) {
            var n = el('span', 'sp-detail-name', '[' + (e.categoryLabel || '异常') + '] ' + (e.conversationTitle || '') + ': ' + e.message);
            n.style.color = 'var(--err)';
            var r = el('div', 'sp-detail-item', null, [n, el('span', null, fmtSpTime(e.at))]);
            r.style.color = 'var(--err)';
            return r;
          }).concat(sSteps.map(function (st) {
            return el('div', 'sp-detail-item', null, [
              el('span', 'sp-detail-name', (st.conversationTitle || '') + ' · ' + st.modelLabel),
              el('span', null, fmtSpDur(st.totalMs))
            ]);
          })));
          var det = el('details', 'sp-details', null, [
            el('summary', null, '慢步骤与异常明细 (' + rErrs.length + ' 异常 · Top ' + sSteps.length + ' 慢步骤)'),
            dBody
          ]);
          if (prevDetOpen) det.open = true;
          elSpBody.appendChild(det);
        }
      }

      async function refreshSpeed(force) {
        var seq = ++speedReqSeq;
        try {
          var q = new URLSearchParams();
          q.set('range', speedRange);
          q.set('scope', speedScope);
          var cid = resolveSidecarConvId();
          if (cid) q.set('conversationId', cid);
          if (force) q.set('force', '1');
          var res = await fetch('/api/speed?' + q.toString(), { headers: apiHeaders() });
          if (seq !== speedReqSeq) return;
          if (!res.ok) {
            if (res.status === 501) return;
            renderSpeedCard(speedData, 'HTTP ' + res.status);
            return;
          }
          var json = await res.json();
          if (seq !== speedReqSeq) return;
          speedData = json;
          renderSpeedCard(speedData, '');
        } catch (err) {
          if (seq === speedReqSeq) renderSpeedCard(speedData, err && err.message ? err.message : '请求异常');
        }
      }

      elSpRefresh.addEventListener('click', function () {
        void refreshSpeed(true);
      });
      var spBtns = elSpRangeSeg.querySelectorAll('button');
      for (var bi = 0; bi < spBtns.length; bi += 1) {
        (function (btn) {
          btn.addEventListener('click', function () {
            speedRange = btn.getAttribute('data-sp-range') || 'today';
            speedScope = btn.getAttribute('data-sp-scope') || 'all';
            for (var j = 0; j < spBtns.length; j += 1) {
              spBtns[j].classList.toggle('is-active', spBtns[j] === btn);
            }
            void refreshSpeed(false);
          });
        })(spBtns[bi]);
      }

      void refresh();
      void refreshSpeed(false);
      setInterval(function () {
        void refresh();
        speedPollTick += 1;
        if (speedPollTick % 5 === 0) {
          void refreshSpeed(false);
        }
      }, 3000);
    })();
  </script>
</body>
</html>`;
}

/**
 * Start the sidecar auxiliary pane HTTP server on 127.0.0.1.
 */
export function startSidecarWebUi({
  port = Number(process.env.ANTIGRAVITY_SIDECAR_WEB_PORT || 0),
  token = process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN || '',
  version = '0.1.0',
  getState,
  onSettingsChange,
  onReinject,
  onRelaunch,
  onSpeedStats,
  onUpdateCheck,
  onUpdateApply,
  env = process.env
} = {}) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    return Promise.resolve(async () => {});
  }
  const preloadJs = findPreloadJs(env);
  const cleanToken = typeof token === 'string' ? token.trim() : '';

  const authorized = (req, url) => {
    if (!cleanToken) return true;
    const rawHeader = req.headers['x-sidecar-token'];
    const provided = String((Array.isArray(rawHeader) ? rawHeader[0] : rawHeader) || url.searchParams.get('token') || '');
    return provided === cleanToken;
  };

  const sendJson = (res, status, payload, extraHeaders) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...extraHeaders });
    res.end(JSON.stringify(payload));
  };

  const handleActionPost = async (res, handler, unsupportedName, resultKey) => {
    if (resultKey && typeof handler !== 'function') {
      sendJson(res, 501, { error: `${unsupportedName} not supported` });
      return;
    }
    try {
      const out = await handler?.();
      const state = (await getState?.()) || {};
      sendJson(res, 200, resultKey ? { version, ...state, [resultKey]: out } : { version, ...state });
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
  };

  const postActionRoutes = new Map([
    ['/api/reinject', [() => onReinject, null, null]],
    ['/api/relaunch', [() => onRelaunch, 'relaunch', 'relaunch']],
    ['/api/update/check', [() => onUpdateCheck, 'update check', 'update']],
    ['/api/update/apply', [() => onUpdateApply, 'update apply', 'update']]
  ]);

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1');

      if (req.method === 'GET' && url.pathname === '/preload.js') {
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
        res.end(preloadJs);
        return;
      }

      if (req.method === 'GET' && url.pathname === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(renderAuxPaneHtml({ version }));
        return;
      }

      if (url.pathname.startsWith('/api/')) {
        if (!authorized(req, url)) {
          sendJson(res, 401, { error: 'unauthorized' });
          return;
        }

        if (req.method === 'GET' && url.pathname === '/api/status') {
          sendJson(res, 200, { version, ...((await getState?.()) || {}) });
          return;
        }

        if (req.method === 'GET' && url.pathname === '/api/speed') {
          if (typeof onSpeedStats !== 'function') {
            sendJson(res, 501, { error: 'speed stats not supported' });
            return;
          }
          try {
            const range = String(url.searchParams.get('range') || 'today').trim();
            const scope = String(url.searchParams.get('scope') || 'all').trim();
            const conversationId = String(url.searchParams.get('conversationId') || '').trim();
            const forceParam = String(url.searchParams.get('force') || '').toLowerCase();
            const result = await onSpeedStats({
              range,
              scope,
              conversationId,
              force: forceParam === '1' || forceParam === 'true'
            });
            sendJson(res, 200, result || { ok: false }, { 'Cache-Control': 'no-store' });
          } catch (err) {
            sendJson(res, 500, { error: err?.message || 'Speed stats failed' });
          }
          return;
        }

        if (req.method === 'POST' && url.pathname === '/api/settings') {
          try {
            const body = await readJsonBody(req);
            const patch = {};
            for (const f of WEB_UI_FEATURES) {
              if (f.key in body) {
                if (typeof body[f.key] !== 'boolean') {
                  sendJson(res, 400, { error: `invalid boolean for ${f.key}` });
                  return;
                }
                patch[f.key] = body[f.key];
              }
            }
            if ('enabled' in body) {
              if (typeof body.enabled !== 'boolean') {
                sendJson(res, 400, { error: 'invalid boolean for enabled' });
                return;
              }
              patch.enabled = body.enabled;
            }
            const state = await onSettingsChange?.(patch);
            sendJson(res, 200, { version, ...state });
          } catch (err) {
            sendJson(res, 400, { error: err.message });
          }
          return;
        }

        if (req.method === 'POST' && postActionRoutes.has(url.pathname)) {
          const [getHandler, name, resultKey] = postActionRoutes.get(url.pathname);
          await handleActionPost(res, getHandler(), name, resultKey);
          return;
        }
      }

      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
    } catch (err) {
      if (!res.headersSent) {
        sendJson(res, 500, { error: err?.message || 'Internal server error' });
      } else {
        res.end();
      }
    }
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      const addr = server.address();
      const close = () => new Promise(done => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          clearTimeout(allTimer);
          clearTimeout(fallbackTimer);
          done();
        };
        const allTimer = setTimeout(() => {
          server.closeAllConnections?.();
        }, 200);
        allTimer.unref?.();
        const fallbackTimer = setTimeout(finish, 500);
        fallbackTimer.unref?.();
        server.close(finish);
        server.closeIdleConnections?.();
      });
      close.port = addr.port;
      close.origin = `http://127.0.0.1:${addr.port}`;
      resolve(close);
    });
  });
}
