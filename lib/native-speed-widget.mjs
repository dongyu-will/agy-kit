import {
  buildAgyScrollbarCss,
  buildAgyThemeTokensCss,
  createAgyEl,
  createAgySvg,
  extractAgyConversationId,
  formatAgyDuration,
  formatAgyTps
} from './ui-tokens.mjs';

const SPEED_STYLE_ID = 'agy-speed-stats-style';
const SPEED_POPOVER_ID = 'agy-speed-stats-popover';
const SPEED_BTN_WRAP_ATTR = 'data-agy-speed-stats-wrap';

export const formatSpeedWidgetDuration = formatAgyDuration;
export const formatSpeedWidgetTps = formatAgyTps;

function buildSpeedWidgetCss() {
  return `
${buildAgyThemeTokensCss(`[${SPEED_BTN_WRAP_ATTR}="true"], #${SPEED_POPOVER_ID}`)}
    [${SPEED_BTN_WRAP_ATTR}="true"],
    #${SPEED_POPOVER_ID} {
      --sp-bg: var(--agy-popover);
      --sp-surface: var(--agy-surface);
      --sp-surface-hover: var(--agy-hover);
      --sp-inset: var(--agy-subtle);
      --sp-hairline: var(--agy-hairline);
      --sp-border: var(--agy-border);
      --sp-text: var(--agy-popover-text);
      --sp-muted: var(--agy-muted);
      --sp-accent: var(--agy-accent);
      --sp-accent-soft: var(--agy-accent-soft);
      --sp-ok: var(--agy-ok);
      --sp-ok-soft: var(--agy-ok-soft);
      --sp-warn: var(--agy-warn);
      --sp-warn-soft: var(--agy-warn-soft);
      --sp-err: var(--agy-err);
      --sp-err-soft: var(--agy-err-soft);
      --sp-track: var(--agy-track);
      --sp-shadow: var(--agy-shadow-popover);
    }
    [${SPEED_BTN_WRAP_ATTR}="true"] {
      display: inline-flex;
      align-items: center;
      margin-left: 4px;
      flex-shrink: 0;
    }
    .agy-sp-trigger {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 28px;
      height: 28px;
      padding: 0;
      border-radius: 9999px;
      border: none;
      background: transparent;
      color: var(--muted-foreground, var(--secondary-foreground, inherit));
      line-height: 1;
      cursor: pointer;
      transition: background-color 120ms ease, color 120ms ease;
    }
    @media (hover: hover) {
      .agy-sp-trigger:hover {
        background: var(--secondary, var(--sp-surface-hover));
        color: var(--foreground, inherit);
      }
    }
    .agy-sp-trigger[aria-expanded="true"] {
      background: var(--secondary, var(--sp-accent-soft));
      color: var(--foreground, var(--sp-accent));
    }
    .agy-sp-trigger.status-fast { color: var(--sp-ok); }
    .agy-sp-trigger.status-slow { color: var(--sp-warn); }
    .agy-sp-trigger.status-degraded { color: var(--sp-err); background: var(--sp-err-soft); }

    .agy-sp-trigger:focus-visible,
    #${SPEED_POPOVER_ID} button:focus-visible {
      outline: 2px solid var(--sp-accent);
      outline-offset: 2px;
    }

    #${SPEED_POPOVER_ID} {
      position: fixed;
      z-index: 2147483002;
      width: min(440px, calc(100vw - 24px));
      max-height: min(640px, calc(100vh - 96px));
      display: flex;
      flex-direction: column;
      border-radius: var(--agy-radius-outer);
      border: 1px solid var(--agy-popover-border, var(--sp-border));
      background: var(--sp-bg);
      color: var(--sp-text);
      box-shadow: var(--sp-shadow);
      font-family: var(--agy-font-sans);
      font-size: 13px;
      line-height: 1.45;
      font-variant-numeric: tabular-nums;
      -webkit-font-smoothing: antialiased;
      overflow: hidden;
    }
    #${SPEED_POPOVER_ID} *, #${SPEED_POPOVER_ID} *::before, #${SPEED_POPOVER_ID} *::after {
      box-sizing: border-box;
    }
    .agy-sp-head {
      padding: 10px 12px;
      border-bottom: 1px solid var(--sp-hairline);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-shrink: 0;
    }
    .agy-sp-head-left {
      display: flex;
      align-items: center;
      gap: 7px;
      min-width: 0;
    }
    .agy-sp-title {
      font-size: 13px;
      font-weight: 600;
      color: inherit;
      white-space: nowrap;
    }
    .agy-sp-status-pill {
      font-size: 10.5px;
      font-weight: 600;
      padding: 2px 7px;
      border-radius: 999px;
      background: var(--sp-inset);
      border: 1px solid var(--sp-hairline);
      color: var(--sp-muted);
      white-space: nowrap;
    }
    .agy-sp-status-pill.status-fast {
      color: var(--sp-ok);
      background: var(--sp-ok-soft);
      border-color: color-mix(in srgb, var(--sp-ok) 32%, transparent);
    }
    .agy-sp-status-pill.status-slow {
      color: var(--sp-warn);
      background: var(--sp-warn-soft);
      border-color: color-mix(in srgb, var(--sp-warn) 32%, transparent);
    }
    .agy-sp-status-pill.status-degraded {
      color: var(--sp-err);
      background: var(--sp-err-soft);
      border-color: color-mix(in srgb, var(--sp-err) 32%, transparent);
    }
    .agy-sp-head-right {
      display: flex;
      align-items: center;
      gap: 5px;
      flex-shrink: 0;
    }
    .agy-sp-icon-btn {
      width: 26px;
      height: 26px;
      border-radius: 7px;
      border: 1px solid var(--sp-border);
      background: var(--sp-surface);
      color: var(--sp-muted);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 13px;
      cursor: pointer;
    }
    @media (hover: hover) {
      .agy-sp-icon-btn:hover {
        background: var(--sp-surface-hover);
        color: var(--sp-text);
      }
    }
    .agy-sp-filters {
      padding: 7px 12px;
      border-bottom: 1px solid var(--sp-hairline);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-shrink: 0;
    }
    .agy-sp-seg {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 2px;
      border-radius: 8px;
      background: var(--sp-inset);
      border: 1px solid var(--sp-hairline);
    }
    .agy-sp-seg-btn {
      border: none;
      background: transparent;
      color: var(--sp-muted);
      font-size: 11px;
      font-weight: 500;
      padding: 3px 8px;
      border-radius: 6px;
      cursor: pointer;
    }
    .agy-sp-seg-btn.is-active {
      background: var(--sp-surface);
      color: var(--sp-text);
      font-weight: 600;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
    }
    .agy-sp-body {
      padding: 10px 12px;
      overflow-x: hidden;
      overflow-y: auto;
      min-height: 0;
      display: flex;
      flex-direction: column;
      gap: 9px;
      flex: 1 1 auto;
    }
${buildAgyScrollbarCss(`#${SPEED_POPOVER_ID} .agy-sp-body`)}
    .agy-sp-diag {
      padding: 7px 9px;
      border-radius: 8px;
      border: 1px solid var(--sp-hairline);
      background: var(--sp-inset);
      color: var(--sp-muted);
      font-size: 11.5px;
      line-height: 1.4;
    }
    .agy-sp-diag.is-warn {
      border-color: color-mix(in srgb, var(--sp-warn) 34%, transparent);
      background: var(--sp-warn-soft);
      color: var(--sp-text);
    }
    .agy-sp-diag.is-err {
      border-color: color-mix(in srgb, var(--sp-err) 34%, transparent);
      background: var(--sp-err-soft);
      color: var(--sp-text);
    }
    .agy-sp-kpis {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 6px;
    }
    .agy-sp-kpi {
      padding: 7px 9px;
      border-radius: 8px;
      border: 1px solid var(--sp-hairline);
      background: var(--sp-surface);
    }
    .agy-sp-kpi-lbl {
      font-size: 10.5px;
      color: var(--sp-muted);
    }
    .agy-sp-kpi-val {
      margin-top: 2px;
      font-size: 13.5px;
      font-weight: 700;
      color: var(--sp-text);
    }
    .agy-sp-kpi-sub {
      margin-top: 1px;
      font-size: 10.5px;
      color: var(--sp-muted);
    }
    .agy-sp-chart-box {
      padding: 8px 9px;
      border-radius: 8px;
      border: 1px solid var(--sp-hairline);
      background: var(--sp-surface);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .agy-sp-chart-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .agy-sp-chart-title {
      font-size: 11px;
      font-weight: 600;
      color: var(--sp-muted);
    }
    .agy-sp-bars {
      display: flex;
      align-items: flex-end;
      gap: 3px;
      height: 58px;
      padding: 4px 2px 2px;
      border-bottom: 1px solid var(--sp-hairline);
    }
    .agy-sp-bar-col {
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
    .agy-sp-bar {
      width: 100%;
      max-width: 16px;
      min-height: 3px;
      border-radius: 3px 3px 1px 1px;
      background: var(--sp-accent);
      opacity: 0.85;
      transition: opacity 0.12s ease;
    }
    .agy-sp-bar-col.is-slow .agy-sp-bar { background: var(--sp-warn); }
    .agy-sp-bar-col.is-err .agy-sp-bar { background: var(--sp-err); }
    .agy-sp-bar-col.is-active .agy-sp-bar { opacity: 1; box-shadow: 0 0 0 1px var(--sp-text); }
    .agy-sp-err-dot {
      position: absolute;
      top: 0;
      width: 5px;
      height: 5px;
      border-radius: 50%;
      background: var(--sp-err);
    }
    .agy-sp-readout {
      font-size: 10.5px;
      color: var(--sp-muted);
      min-height: 15px;
    }
    .agy-sp-models {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .agy-sp-model-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 5px 8px;
      border-radius: 7px;
      border: 1px solid var(--sp-hairline);
      background: var(--sp-surface);
      font-size: 11px;
    }
    .agy-sp-model-name {
      font-weight: 600;
      color: var(--sp-text);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      min-width: 0;
    }
    .agy-sp-model-meta {
      color: var(--sp-muted);
      white-space: nowrap;
      flex-shrink: 0;
    }
    .agy-sp-foot {
      padding: 8px 12px;
      border-top: 1px solid var(--sp-hairline);
      background: var(--sp-inset);
      display: flex;
      align-items: center;
      justify-content: flex-end;
      flex-shrink: 0;
    }
    .agy-sp-link-btn {
      border: none;
      background: transparent;
      color: var(--sp-accent);
      font-size: 11.5px;
      font-weight: 600;
      cursor: pointer;
      padding: 2px 4px;
      border-radius: 5px;
    }
    @media (hover: hover) {
      .agy-sp-link-btn:hover {
        background: var(--sp-accent-soft);
      }
    }
    .agy-sp-empty {
      font-size: 11.5px;
      color: var(--sp-muted);
      text-align: center;
      padding: 16px 8px;
    }
  `;
}

/**
 * Mount a compact Runtime Speed Stats button inside Antigravity composer cards
 * with an interactive speed & latency quick-glance popover.
 */
export function createSpeedStatsWidget({
  version = '0.1.0',
  bundleHash = '',
  callBridge,
  onOpenControlPage
} = {}) {
  let disposed = false;
  let reqSeq = 0;
  let pollTick = 0;

  const state = {
    open: false,
    conversationId: extractAgyConversationId(globalThis.location?.pathname || ''),
    activeCard: null,
    activeTrigger: null,
    range: 'today',
    scope: 'all',
    metric: 'tps',
    loading: false,
    error: '',
    data: null,
    hoveredKey: ''
  };

  const mountedWraps = new Set();
  let popoverEl = null;

  let styleEl = document.getElementById?.(SPEED_STYLE_ID) || null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = SPEED_STYLE_ID;
    styleEl.textContent = buildSpeedWidgetCss();
    document.head?.appendChild?.(styleEl);
  }

  const callHost = async (action, params = {}) => {
    if (typeof callBridge !== 'function') {
      return { ok: false, error: 'Bridge unavailable' };
    }
    return callBridge(action, params);
  };

  const applyButtonVisual = btn => {
    const data = state.data;
    const isExpanded = state.open && btn === state.activeTrigger;
    btn.setAttribute('aria-expanded', isExpanded ? 'true' : 'false');
    btn.classList.remove('status-fast', 'status-normal', 'status-slow', 'status-degraded');

    const s = data?.summary;
    if (s && s.llmCount > 0) {
      const st = s.status || 'normal';
      btn.classList.add(`status-${st}`);
      const scopeLabel = state.scope === 'current' ? '当前对话' : (state.range === '7d' ? '近7天' : '今日');
      const tpsPart = s.effectiveTps > 0 ? `${scopeLabel}有效 ${formatSpeedWidgetTps(s.effectiveTps)} · ` : '';
      const ctxPart = s.contextAlert?.scope === 'current' && s.contextAlert?.formattedTokens
        ? ` · 当前上下文 ${s.contextAlert.formattedTokens}（建议 /compact）`
        : '';
      const titleText = `运行速度统计 · ${tpsPart}单步中位 ${formatSpeedWidgetDuration(s.medianLatencyMs)} · 异常 ${s.errorCount || 0} 次${ctxPart}`;
      btn.title = titleText;
      btn.setAttribute('aria-label', titleText);
    } else {
      const ctxPart = s?.contextAlert?.scope === 'current' && s.contextAlert?.formattedTokens
        ? ` · 当前上下文 ${s.contextAlert.formattedTokens}（建议 /compact）`
        : '';
      const titleText = ctxPart ? `运行速度统计${ctxPart}` : '查看运行速度统计';
      btn.title = titleText;
      btn.setAttribute('aria-label', titleText);
    }
  };

  const updateAllTriggers = () => {
    for (const btn of document.querySelectorAll?.('.agy-sp-trigger') || []) {
      applyButtonVisual(btn);
    }
  };

  const positionPopover = () => {
    if (!popoverEl || !state.open) return;
    const anchor = state.activeCard || state.activeTrigger;
    if (!anchor || !anchor.isConnected) return;
    const rect = anchor.getBoundingClientRect();
    const popWidth = Math.min(440, window.innerWidth - 24);
    let left = rect.left;
    if (left + popWidth > window.innerWidth - 12) {
      left = window.innerWidth - popWidth - 12;
    }
    if (left < 12) left = 12;
    const bottomOffset = Math.max(12, window.innerHeight - rect.top + 8);
    popoverEl.style.left = `${Math.round(left)}px`;
    popoverEl.style.bottom = `${Math.round(bottomOffset)}px`;
    popoverEl.style.maxHeight = `${Math.max(240, Math.min(640, rect.top - 24))}px`;
  };

  const closePopover = () => {
    state.open = false;
    state.hoveredKey = '';
    if (popoverEl) {
      popoverEl.remove();
      popoverEl = null;
    }
    updateAllTriggers();
  };

  const setHoveredBucket = (key, buckets = []) => {
    state.hoveredKey = key || '';
    if (!popoverEl) return;
    for (const el of popoverEl.querySelectorAll?.('[data-sp-bucket]') || []) {
      const k = el.getAttribute('data-sp-bucket');
      el.classList.toggle('is-active', Boolean(key && k === key));
    }
    const readout = popoverEl.querySelector?.('.agy-sp-readout');
    if (readout) {
      if (!key) {
        readout.textContent = '悬停柱条查看该时段速度、耗时与异常次数';
      } else {
        const b = buckets.find(item => item.key === key);
        if (!b) {
          readout.textContent = '';
        } else {
          const errPart = b.errorCount > 0 ? ` · 异常 ${b.errorCount} 次` : '';
          const tpsPart = b.effectiveTps > 0 ? ` · ${formatSpeedWidgetTps(b.effectiveTps)}` : '';
          readout.textContent = `${b.label}：${b.llmCount} 步 · 中位 ${formatSpeedWidgetDuration(b.medianLatencyMs)}${tpsPart}${errPart}`;
        }
      }
    }
  };

  const renderPopover = () => {
    if (!state.open) return;
    if (!popoverEl) {
      popoverEl = document.createElement('div');
      popoverEl.id = SPEED_POPOVER_ID;
      popoverEl.setAttribute('role', 'dialog');
      popoverEl.setAttribute('aria-label', '运行速度统计');
      popoverEl.setAttribute('data-browser-occluder', 'true');
      document.body.appendChild(popoverEl);
    }

    const prevBody = popoverEl.querySelector?.('.agy-sp-body');
    const savedScrollTop = prevBody ? Number(prevBody.scrollTop || 0) : 0;
    popoverEl.textContent = '';

    const data = state.data;
    const s = data?.summary;

    // Header
    const headLeft = createAgyEl('div', { cls: 'agy-sp-head-left' },
      createAgyEl('span', { cls: 'agy-sp-title', text: '运行速度统计' }),
      s ? createAgyEl('span', { cls: `agy-sp-status-pill status-${s.status || 'idle'}`, text: s.statusLabel || '正常' }) : null
    );
    const headRight = createAgyEl('div', { cls: 'agy-sp-head-right' },
      createAgyEl('button', {
        type: 'button',
        cls: 'agy-sp-icon-btn',
        title: '立即刷新',
        text: '↻',
        attrs: { 'data-sp-refresh': 'true', 'aria-label': '刷新速度统计' },
        on: { click: () => { void loadSpeed(true); } }
      }),
      createAgyEl('button', {
        type: 'button',
        cls: 'agy-sp-icon-btn',
        title: '关闭',
        text: '×',
        attrs: { 'aria-label': '关闭速度统计面板' },
        on: { click: closePopover }
      })
    );
    popoverEl.appendChild(createAgyEl('div', { cls: 'agy-sp-head' }, headLeft, headRight));

    // Filter bar
    const rangeSeg = createAgyEl('div', { cls: 'agy-sp-seg' },
      [
        { id: 'today', range: 'today', scope: 'all', label: '今天' },
        { id: '7d', range: '7d', scope: 'all', label: '7天' },
        { id: 'current', range: 'all', scope: 'current', label: '当前对话' }
      ].map(opt => {
        const active = opt.scope === 'current'
          ? state.scope === 'current'
          : (state.scope === 'all' && state.range === opt.range);
        return createAgyEl('button', {
          type: 'button',
          cls: `agy-sp-seg-btn${active ? ' is-active' : ''}`,
          text: opt.label,
          attrs: { 'data-sp-filter': opt.id },
          on: {
            click: () => {
              state.range = opt.range;
              state.scope = opt.scope;
              state.hoveredKey = '';
              renderPopover();
              void loadSpeed(false);
            }
          }
        });
      })
    );
    const metricSeg = createAgyEl('div', { cls: 'agy-sp-seg' },
      [
        { key: 'tps', label: '速度' },
        { key: 'latency', label: '耗时' }
      ].map(mOpt => createAgyEl('button', {
        type: 'button',
        cls: `agy-sp-seg-btn${state.metric === mOpt.key ? ' is-active' : ''}`,
        text: mOpt.label,
        attrs: { 'data-sp-metric': mOpt.key },
        on: {
          click: () => {
            if (state.metric === mOpt.key) return;
            state.metric = mOpt.key;
            renderPopover();
          }
        }
      }))
    );
    popoverEl.appendChild(createAgyEl('div', { cls: 'agy-sp-filters' }, rangeSeg, metricSeg));

    // Body
    const body = createAgyEl('div', { cls: 'agy-sp-body' });
    const buildCtxBanner = alert => createAgyEl('div', {
      cls: 'agy-sp-diag is-warn',
      text: alert.message,
      attrs: { 'data-sp-context-alert': 'true', 'data-context-level': alert.level || 'warn' }
    });

    if (state.loading && !data) {
      body.appendChild(createAgyEl('div', { cls: 'agy-sp-empty', text: '正在分析运行速度日志…' }));
    } else if (state.error && !data) {
      body.appendChild(createAgyEl('div', { cls: 'agy-sp-empty', text: `加载失败：${state.error}` }));
    } else if (!s || s.llmCount === 0) {
      if (s?.contextAlert?.message) body.appendChild(buildCtxBanner(s.contextAlert));
      body.appendChild(createAgyEl('div', { cls: 'agy-sp-empty', text: s?.diagnosis || '所选范围内暂无模型响应记录' }));
    } else {
      const diagTone = s.status === 'degraded' || (s.errorCount || 0) >= 3
        ? ' is-err'
        : (s.status === 'slow' || (s.errorCount || 0) > 0 ? ' is-warn' : '');
      body.appendChild(createAgyEl('div', { cls: `agy-sp-diag${diagTone}`, text: s.diagnosis || '' }));
      if (s.contextAlert?.message) body.appendChild(buildCtxBanner(s.contextAlert));

      const kpiItems = [
        ['有效输出速度', formatSpeedWidgetTps(s.effectiveTps), s.streamTps > 0 ? `流式 ${formatSpeedWidgetTps(s.streamTps)}` : `共 ${s.llmCount} 步`],
        ['单步响应中位', formatSpeedWidgetDuration(s.medianLatencyMs), `P90 ${formatSpeedWidgetDuration(s.p90LatencyMs)}`],
        ['首字响应 TTFT', s.medianTtftMs > 0 ? formatSpeedWidgetDuration(s.medianTtftMs) : '—', s.p90TtftMs > 0 ? `P90 ${formatSpeedWidgetDuration(s.p90TtftMs)}` : '本地估算'],
        ['本地工具 / 异常', s.toolCount > 0 ? formatSpeedWidgetDuration(s.medianToolMs) : '0 次', `异常重试 ${s.errorCount || 0} 次`]
      ];
      body.appendChild(createAgyEl('div', { cls: 'agy-sp-kpis' },
        kpiItems.map(([lbl, val, sub]) => createAgyEl('div', { cls: 'agy-sp-kpi' },
          createAgyEl('div', { cls: 'agy-sp-kpi-lbl', text: lbl }),
          createAgyEl('div', { cls: 'agy-sp-kpi-val', text: val }),
          createAgyEl('div', { cls: 'agy-sp-kpi-sub', text: sub })
        ))
      ));

      const buckets = Array.isArray(data.buckets) ? data.buckets.slice(-24) : [];
      if (buckets.length > 0) {
        const vals = buckets.map(b => (state.metric === 'tps' ? Number(b.effectiveTps || 0) : Number(b.medianLatencyMs || 0)));
        const maxVal = Math.max(1, ...vals);
        const bars = createAgyEl('div', { cls: 'agy-sp-bars' },
          buckets.map((b, i) => {
            const pct = Math.max(8, Math.round((vals[i] / maxVal) * 100));
            const isSlow = b.medianLatencyMs >= 16000 || (b.effectiveTps > 0 && b.effectiveTps < 28);
            const hasErr = (b.errorCount || 0) > 0;
            return createAgyEl('div', {
              cls: `agy-sp-bar-col${hasErr ? ' is-err' : (isSlow ? ' is-slow' : '')}`,
              title: `${b.label}: ${b.llmCount} 步 · ${formatSpeedWidgetDuration(b.medianLatencyMs)} · ${formatSpeedWidgetTps(b.effectiveTps)}`,
              attrs: { 'data-sp-bucket': b.key },
              on: {
                mouseenter: () => setHoveredBucket(b.key, buckets),
                mouseleave: () => setHoveredBucket('', buckets)
              }
            },
              hasErr ? createAgyEl('span', { cls: 'agy-sp-err-dot' }) : null,
              createAgyEl('div', { cls: 'agy-sp-bar', style: { height: `${pct}%` } })
            );
          })
        );
        body.appendChild(createAgyEl('div', { cls: 'agy-sp-chart-box' },
          createAgyEl('div', { cls: 'agy-sp-chart-head' },
            createAgyEl('span', {
              cls: 'agy-sp-chart-title',
              text: state.scope === 'current'
                ? `最近 ${buckets.length} 步 (${state.metric === 'tps' ? 'tok/s' : '耗时'})`
                : `分时段趋势 (${state.metric === 'tps' ? 'tok/s' : '中位耗时'})`
            })
          ),
          bars,
          createAgyEl('div', { cls: 'agy-sp-readout', text: '悬停柱条查看该时段速度、耗时与异常次数' })
        ));
      }

      const models = Array.isArray(data.models) ? data.models.slice(0, 4) : [];
      if (models.length > 0) {
        body.appendChild(createAgyEl('div', { cls: 'agy-sp-models' },
          models.map(m => {
            const tpsTxt = m.effectiveTps > 0 ? ` · ${formatSpeedWidgetTps(m.effectiveTps)}` : '';
            return createAgyEl('div', { cls: 'agy-sp-model-row' },
              createAgyEl('span', { cls: 'agy-sp-model-name', text: m.label || m.modelKey, title: m.label || m.modelKey }),
              createAgyEl('span', { cls: 'agy-sp-model-meta', text: `${m.llmCount} 步 · ${formatSpeedWidgetDuration(m.medianLatencyMs)}${tpsTxt}` })
            );
          })
        ));
      }
    }

    popoverEl.appendChild(body);

    if (typeof onOpenControlPage === 'function') {
      popoverEl.appendChild(createAgyEl('div', { cls: 'agy-sp-foot' },
        createAgyEl('button', {
          type: 'button',
          cls: 'agy-sp-link-btn',
          text: '在控制面板查看完整统计 →',
          attrs: { 'data-sp-open-page': 'true' },
          on: {
            click: () => {
              closePopover();
              onOpenControlPage('speed');
            }
          }
        })
      ));
    }

    positionPopover();
    if (savedScrollTop > 0) {
      body.scrollTop = savedScrollTop;
    }
  };

  const loadSpeed = async (force = false) => {
    const seq = ++reqSeq;
    const reqScope = state.scope;
    const reqRange = state.range;
    const reqCid = state.conversationId;
    state.loading = true;
    state.error = '';
    if (state.open && !state.data) renderPopover();
    try {
      const res = await callHost('speed.stats', {
        range: reqRange,
        scope: reqScope,
        conversationId: reqCid,
        force: Boolean(force),
        fallbackLatest: reqScope === 'current'
      });
      if (disposed || seq !== reqSeq) return;
      if (!res?.ok) {
        state.error = res?.error || '获取速度统计失败';
      } else {
        state.data = res;
      }
    } catch (err) {
      if (disposed || seq !== reqSeq) return;
      state.error = err?.message || '获取速度统计失败';
    } finally {
      if (!disposed && seq === reqSeq) {
        state.loading = false;
        updateAllTriggers();
        if (state.open) renderPopover();
      }
    }
  };

  const togglePopover = (card, btn) => {
    if (state.open && state.activeTrigger === btn) {
      closePopover();
      return;
    }
    const nextCid = extractAgyConversationId(globalThis.location?.pathname || '');
    if (nextCid !== state.conversationId) {
      state.conversationId = nextCid;
    }
    state.activeCard = card;
    state.activeTrigger = btn;
    state.open = true;
    renderPopover();
    updateAllTriggers();
    void loadSpeed(true);
  };

  const mountButtons = () => {
    if (disposed) return;
    for (const w of mountedWraps) {
      if (!w.isConnected) mountedWraps.delete(w);
    }
    let mountedNew = 0;
    const triggers = document.querySelectorAll?.('[data-testid="model-selector-trigger"]') || [];
    for (const model of triggers) {
      const card = model.closest?.('.surface-composer-card');
      if (!card) continue;
      const existing = card.querySelector?.(`[${SPEED_BTN_WRAP_ATTR}="true"]`);
      if (existing) {
        mountedWraps.add(existing);
        continue;
      }

      let anchor = model;
      const getStyle = globalThis.getComputedStyle;
      while (anchor.parentElement && typeof getStyle === 'function' && getStyle(anchor.parentElement).display !== 'flex') {
        anchor = anchor.parentElement;
      }
      if (!anchor.parentElement) continue;

      const btn = createAgyEl('button', {
        type: 'button',
        cls: 'agy-sp-trigger',
        attrs: { 'aria-expanded': 'false', 'aria-label': '查看运行速度统计' },
        on: {
          click: e => {
            e.stopPropagation();
            togglePopover(card, btn);
          }
        }
      }, createAgySvg(15, ['M12 14l4-4', 'M3.34 19a10 10 0 1 1 17.32 0'], { strokeWidth: 1.75 }));
      const wrap = createAgyEl('span', { attrs: { [SPEED_BTN_WRAP_ATTR]: 'true' } }, btn);
      const skillWrap = anchor.parentElement.querySelector?.('[data-agy-skill-guide-btn-wrap="true"]');
      const afterNode = (skillWrap && skillWrap.parentElement === anchor.parentElement)
        ? skillWrap
        : anchor;
      anchor.parentElement.insertBefore(wrap, afterNode.nextSibling);
      mountedWraps.add(wrap);
      mountedNew += 1;
    }
    if (mountedNew > 0) updateAllTriggers();
  };

  let mountTimer = null;
  let mountTimerDueAt = 0;
  const scheduleMount = (delayMs = 60) => {
    if (disposed) return;
    const due = Date.now() + delayMs;
    if (mountTimer) {
      if (due >= mountTimerDueAt) return;
      clearTimeout(mountTimer);
    }
    mountTimerDueAt = due;
    mountTimer = setTimeout(() => {
      mountTimer = null;
      mountTimerDueAt = 0;
      mountButtons();
    }, delayMs);
  };

  const getTargetEl = target => (typeof target?.closest === 'function' ? target : target?.parentElement || null);
  const observer = typeof MutationObserver === 'function'
    ? new MutationObserver(mutations => {
        if (disposed) return;
        let disconnected = false;
        for (const w of mountedWraps) {
          if (!w.isConnected) {
            mountedWraps.delete(w);
            disconnected = true;
          }
        }
        if (disconnected) {
          scheduleMount(60);
          return;
        }
        const hasMounted = mountedWraps.size > 0;
        let lastTargetEl = null;
        let lastIgnored = false;
        let lastInMainBody = false;
        for (const m of mutations) {
          if (!m.addedNodes || m.addedNodes.length === 0) continue;
          const targetEl = getTargetEl(m.target);
          if (targetEl !== lastTargetEl) {
            lastTargetEl = targetEl;
            lastIgnored = Boolean(
              (popoverEl && targetEl && popoverEl.contains?.(targetEl)) ||
              targetEl?.closest?.('[role="navigation"], [data-side-panel-body]')
            );
            lastInMainBody = !lastIgnored && hasMounted && Boolean(targetEl?.closest?.('[data-main-content-body]'));
          }
          if (lastIgnored) continue;
          if (!hasMounted) {
            for (const node of m.addedNodes) {
              if (node?.nodeType === 1) {
                scheduleMount(60);
                return;
              }
            }
            continue;
          }
          for (const node of m.addedNodes) {
            if (node?.nodeType !== 1) continue;
            if (node.matches?.('.surface-composer-card, [data-testid="model-selector-trigger"], [data-agy-skill-guide-btn-wrap="true"]')) {
              scheduleMount(160);
              return;
            }
            if (!lastInMainBody && node.querySelector?.('[data-testid="model-selector-trigger"]')) {
              scheduleMount(160);
              return;
            }
          }
        }
      })
    : null;
  if (document.body) {
    observer?.observe?.(document.body, { childList: true, subtree: true });
  }

  const onDocClick = e => {
    if (!state.open) return;
    const target = e.target;
    if (popoverEl && popoverEl.contains?.(target)) return;
    if (target?.closest?.(`[${SPEED_BTN_WRAP_ATTR}="true"]`)) return;
    closePopover();
  };

  const onKeyDown = e => {
    if (e.key === 'Escape' && state.open) {
      closePopover();
    }
  };

  const onResize = () => {
    if (state.open) positionPopover();
  };

  const onConversationChange = nextCid => {
    const cleanNext = typeof nextCid === 'string' && nextCid !== 'new' && !nextCid.startsWith('new:')
      ? nextCid
      : extractAgyConversationId(globalThis.location?.pathname || '');
    if (cleanNext === state.conversationId) return;
    state.conversationId = cleanNext;
    if (state.scope === 'current') {
      state.data = null;
      state.error = '';
      if (state.open) renderPopover();
      void loadSpeed(false);
    } else {
      void loadSpeed(false);
    }
  };

  document.addEventListener?.('click', onDocClick, true);
  document.addEventListener?.('keydown', onKeyDown, true);
  globalThis.addEventListener?.('resize', onResize);

  const pollTimer = setInterval(() => {
    if (disposed) return;
    const nextCid = extractAgyConversationId(globalThis.location?.pathname || '');
    if (nextCid !== state.conversationId) {
      onConversationChange(nextCid);
    } else if (document.visibilityState === 'visible') {
      pollTick += 1;
      if (state.open || pollTick % 5 === 0) {
        void loadSpeed(false);
      }
    }
    mountButtons();
  }, 6000);

  mountButtons();
  try {
    const hot = globalThis.__agySpeedWidgetHotState;
    if (hot && typeof hot === 'object' && Date.now() - Number(hot.savedAt || 0) < 5000) {
      delete globalThis.__agySpeedWidgetHotState;
      if (hot.range) state.range = hot.range;
      if (hot.scope) state.scope = hot.scope;
      if (hot.metric) state.metric = hot.metric;
      if (hot.open) {
        const btn = document.querySelector?.(`[${SPEED_BTN_WRAP_ATTR}="true"] .agy-sp-trigger`);
        const card = btn?.closest?.('.surface-composer-card');
        if (card && btn) {
          togglePopover(card, btn);
        }
      }
    }
  } catch {}
  void loadSpeed(false);

  return {
    version,
    bundleHash,
    onConversationChange,
    status() {
      return {
        healthy: !disposed,
        bundleHash,
        conversationId: state.conversationId,
        mountedButtons: document.querySelectorAll?.(`[${SPEED_BTN_WRAP_ATTR}="true"]`)?.length || 0,
        popoverOpen: state.open
      };
    },
    dispose({ preserveHotState = true } = {}) {
      if (disposed) return;
      disposed = true;
      observer?.disconnect?.();
      mountedWraps.clear();
      if (mountTimer) clearTimeout(mountTimer);
      clearInterval(pollTimer);
      document.removeEventListener?.('click', onDocClick, true);
      document.removeEventListener?.('keydown', onKeyDown, true);
      globalThis.removeEventListener?.('resize', onResize);
      try {
        if (preserveHotState) {
          globalThis.__agySpeedWidgetHotState = {
            open: state.open,
            range: state.range,
            scope: state.scope,
            metric: state.metric,
            savedAt: Date.now()
          };
        } else {
          delete globalThis.__agySpeedWidgetHotState;
        }
      } catch {}
      closePopover();
      for (const el of document.querySelectorAll?.(`[${SPEED_BTN_WRAP_ATTR}="true"]`) || []) {
        el.remove();
      }
      styleEl?.remove?.();
    }
  };
}
