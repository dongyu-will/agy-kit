const CTX_STYLE_ID = 'agy-context-meter-style';
const CTX_POPOVER_ID = 'agy-context-meter-popover';
const CTX_BTN_WRAP_ATTR = 'data-agy-context-meter-wrap';
const CTX_RING_CIRCUMFERENCE = 33.93;

const CTX_CATEGORIES = [
  { key: 'systemCore', label: '系统提示与内置工具', color: '#64748b', optional: true },
  { key: 'customizations', label: '规则 / Skill / Agent', color: '#8b5cf6', optional: true },
  { key: 'mcp', label: 'MCP 工具与说明', color: '#06b6d4', optional: true },
  { key: 'messages', label: '用户消息', color: '#3b82f6', optional: true },
  { key: 'agentResponses', label: '模型回复与思考', color: '#10b981', optional: true },
  { key: 'toolCalls', label: '工具调用与输出', color: '#f59e0b', optional: true },
  { key: 'checkpointBuffer', label: '压缩摘要缓冲', color: '#ec4899', optional: true },
  { key: 'systemMessages', label: '系统消息', color: '#94a3b8', optional: true },
  { key: 'freeSpace', label: '剩余可用', color: 'var(--cm-free)', optional: false }
];

/**
 * Format a token integer into compact human-readable notation (e.g. 92.5k, 512k, 1.05M).
 */
export function formatContextTokens(n) {
  const num = Number(n);
  if (!Number.isFinite(num) || num <= 0) return '0';
  if (num < 1000) return String(Math.round(num));
  if (num < 1_000_000) {
    return `${(num / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  }
  return `${(num / 1_000_000).toFixed(2).replace(/\.?0+$/, '')}M`;
}

/**
 * Classify context utilization percentage into 'normal', 'warn', or 'critical'.
 */
export function getContextMeterLevel(usedPercent) {
  const pct = Number(usedPercent);
  if (!Number.isFinite(pct)) return 'normal';
  if (pct >= 85) return 'critical';
  if (pct >= 65) return 'warn';
  return 'normal';
}

/**
 * Convert category segments into an exact-length grid cell array (default 100 cells for 10x10 grid).
 */
export function buildContextGridCells(segments, totalCells = 100) {
  const count = Math.max(0, Math.floor(Number(totalCells) || 0));
  if (count === 0) return [];
  const list = Array.isArray(segments) ? segments.filter(s => s && Number(s.tokens) > 0) : [];
  if (!list.length) {
    return Array.from({ length: count }, () => ({
      key: 'freeSpace',
      label: '剩余可用',
      color: 'var(--cm-free)',
      tokens: 0,
      pct: 100
    }));
  }

  const totalTokens = list.reduce((acc, s) => acc + Number(s.tokens || 0), 0);
  if (totalTokens <= 0) return [];

  const exact = list.map(s => (Number(s.tokens) / totalTokens) * count);
  const counts = exact.map(v => Math.floor(v));
  const remainders = exact.map((v, idx) => ({ idx, rem: v - counts[idx] }));

  // Guarantee at least 1 cell for every non-zero segment when totalCells >= active segment count
  if (list.length <= count) {
    for (let i = 0; i < counts.length; i++) {
      if (counts[i] === 0) counts[i] = 1;
    }
  }

  let allocated = counts.reduce((a, b) => a + b, 0);
  if (allocated < count) {
    remainders.sort((a, b) => b.rem - a.rem);
    let rIdx = 0;
    while (allocated < count) {
      counts[remainders[rIdx % remainders.length].idx] += 1;
      allocated += 1;
      rIdx += 1;
    }
  } else if (allocated > count) {
    const shrinkOrder = list
      .map((s, idx) => ({ idx, count: counts[idx], tokens: Number(s.tokens) }))
      .sort((a, b) => b.count - a.count || b.tokens - a.tokens);
    let guard = 0;
    while (allocated > count && guard < count * 2) {
      let changed = false;
      for (const item of shrinkOrder) {
        if (allocated <= count) break;
        if (counts[item.idx] > 1) {
          counts[item.idx] -= 1;
          allocated -= 1;
          changed = true;
        }
      }
      if (!changed) break;
      guard += 1;
    }
  }

  const cells = [];
  for (let i = 0; i < list.length; i++) {
    const seg = list[i];
    for (let c = 0; c < counts[i]; c++) {
      cells.push({
        key: seg.key,
        label: seg.label,
        color: seg.color,
        tokens: seg.tokens,
        pct: seg.pct
      });
    }
  }
  return cells.slice(0, count);
}

function extractContextConversationId(pathname = '') {
  const m = String(pathname || '').match(/^\/c\/([A-Za-z0-9._-]{4,128})(?:\/|$)/);
  return m ? m[1] : '';
}

function insertContextCommandIntoComposer(card, text, doc = globalThis.document) {
  const cleanText = String(text || '');
  if (!card || !cleanText) return false;
  const editor = card.querySelector?.(
    '[data-lexical-editor="true"], [data-testid="agent-input-box"] [contenteditable="true"], [contenteditable="true"]'
  );
  if (!editor) return false;

  const currentText = String(editor.textContent || '');
  const prefix = currentText && !/\s$/.test(currentText) ? ' ' : '';
  const payload = prefix + cleanText;

  const le = editor.__lexicalEditor;
  if (le && typeof le.update === 'function') {
    try {
      le.update(() => {
        const root = le.getEditorState?.()?._nodeMap?.get?.('root');
        root?.selectEnd?.()?.insertText?.(payload);
      }, { discrete: true });
      editor.focus?.();
      if (String(editor.textContent || '').includes(cleanText)) {
        return true;
      }
    } catch {}
  }

  try {
    editor.focus?.();
    const sel = doc?.getSelection?.() || globalThis.getSelection?.();
    if (sel && doc?.createRange) {
      const range = doc.createRange();
      range.selectNodeContents(editor);
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);
    }
    if (typeof doc?.execCommand === 'function') {
      const ok = doc.execCommand('insertText', false, payload);
      if (ok || String(editor.textContent || '').includes(cleanText)) {
        return true;
      }
    }
  } catch {}

  return false;
}

function buildContextSegments(data) {
  if (!data || !data.found) return [];
  const c = data.categories || {};
  const limit = Math.max(1, Number(data.contextLimit || 1));
  const rawValues = {
    systemCore: Number(c.systemTools || 0) + Number(c.systemPrompt || 0),
    customizations: Number(c.rulesFiles || 0) + Number(c.skills || 0) + Number(c.customAgents || 0),
    mcp: Number(c.mcpTools || 0) + Number(c.mcpInstructions || 0),
    messages: Number(c.messages || 0),
    agentResponses: Number(c.agentResponses || 0),
    toolCalls: Number(c.toolCalls || 0),
    checkpointBuffer: Number(c.checkpointBuffer || 0),
    systemMessages: Number(c.systemMessages || 0),
    freeSpace: Number(c.freeSpace != null ? c.freeSpace : data.freeTokens || 0)
  };

  return CTX_CATEGORIES
    .map(def => {
      const tokens = Math.max(0, rawValues[def.key] || 0);
      return {
        key: def.key,
        label: def.label,
        color: def.color,
        optional: def.optional,
        tokens,
        pct: Number(((tokens / limit) * 100).toFixed(1))
      };
    })
    .filter(seg => !seg.optional || seg.tokens > 0);
}

function buildContextMeterCss() {
  return `
    [${CTX_BTN_WRAP_ATTR}="true"],
    #${CTX_POPOVER_ID} {
      --cm-bg: #fafafa;
      --cm-surface: #ffffff;
      --cm-surface-hover: #f4f5f7;
      --cm-inset: #f2f4f7;
      --cm-hairline: rgba(17, 24, 39, 0.08);
      --cm-border: rgba(17, 24, 39, 0.13);
      --cm-text: #111827;
      --cm-muted: #4b5563;
      --cm-accent: #2563eb;
      --cm-accent-text: #1d4ed8;
      --cm-accent-soft: rgba(37, 99, 235, 0.1);
      --cm-ok: #15803d;
      --cm-ok-soft: rgba(22, 163, 74, 0.12);
      --cm-warn: #b45309;
      --cm-warn-soft: rgba(245, 158, 11, 0.14);
      --cm-crit: #dc2626;
      --cm-crit-soft: rgba(220, 38, 38, 0.12);
      --cm-free: rgba(17, 24, 39, 0.09);
      --cm-track: rgba(17, 24, 39, 0.12);
      --cm-shadow: 0 18px 44px -10px rgba(17, 24, 39, 0.22), 0 0 0 1px var(--cm-hairline);
    }
    html.dark [${CTX_BTN_WRAP_ATTR}="true"],
    body.dark [${CTX_BTN_WRAP_ATTR}="true"],
    html.dark #${CTX_POPOVER_ID},
    body.dark #${CTX_POPOVER_ID} {
      --cm-bg: #181a1f;
      --cm-surface: #20232a;
      --cm-surface-hover: #272b34;
      --cm-inset: #13151a;
      --cm-hairline: rgba(255, 255, 255, 0.07);
      --cm-border: rgba(255, 255, 255, 0.13);
      --cm-text: #f3f4f6;
      --cm-muted: #9ca3af;
      --cm-accent: #3b82f6;
      --cm-accent-text: #93c5fd;
      --cm-accent-soft: rgba(96, 165, 250, 0.16);
      --cm-ok: #4ade80;
      --cm-ok-soft: rgba(74, 222, 128, 0.14);
      --cm-warn: #fbbf24;
      --cm-warn-soft: rgba(251, 191, 36, 0.15);
      --cm-crit: #f87171;
      --cm-crit-soft: rgba(248, 113, 113, 0.16);
      --cm-free: rgba(255, 255, 255, 0.08);
      --cm-track: rgba(255, 255, 255, 0.14);
      --cm-shadow: 0 22px 52px -12px rgba(0, 0, 0, 0.56), 0 0 0 1px var(--cm-hairline);
    }
    @media (prefers-color-scheme: dark) {
      html:not(.light) [${CTX_BTN_WRAP_ATTR}="true"],
      html:not(.light) #${CTX_POPOVER_ID} {
        --cm-bg: #181a1f;
        --cm-surface: #20232a;
        --cm-surface-hover: #272b34;
        --cm-inset: #13151a;
        --cm-hairline: rgba(255, 255, 255, 0.07);
        --cm-border: rgba(255, 255, 255, 0.13);
        --cm-text: #f3f4f6;
        --cm-muted: #9ca3af;
        --cm-accent: #3b82f6;
        --cm-accent-text: #93c5fd;
        --cm-accent-soft: rgba(96, 165, 250, 0.16);
        --cm-ok: #4ade80;
        --cm-ok-soft: rgba(74, 222, 128, 0.14);
        --cm-warn: #fbbf24;
        --cm-warn-soft: rgba(251, 191, 36, 0.15);
        --cm-crit: #f87171;
        --cm-crit-soft: rgba(248, 113, 113, 0.16);
        --cm-free: rgba(255, 255, 255, 0.08);
        --cm-track: rgba(255, 255, 255, 0.14);
        --cm-shadow: 0 22px 52px -12px rgba(0, 0, 0, 0.56), 0 0 0 1px var(--cm-hairline);
      }
    }
    [${CTX_BTN_WRAP_ATTR}="true"] {
      display: inline-flex;
      align-items: center;
      margin-left: 4px;
      flex-shrink: 0;
    }
    .agy-cm-trigger {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      height: 26px;
      padding: 0 8px;
      border-radius: 7px;
      border: 1px solid transparent;
      background: transparent;
      color: var(--muted-foreground, var(--cm-muted));
      font-family: inherit;
      font-size: 12px;
      font-weight: 500;
      font-variant-numeric: tabular-nums;
      line-height: 1;
      cursor: pointer;
    }
    @media (hover: hover) {
      .agy-cm-trigger:hover {
        background: var(--accent, var(--cm-surface-hover));
        color: var(--foreground, var(--cm-text));
      }
    }
    .agy-cm-trigger[aria-expanded="true"] {
      background: var(--cm-accent-soft);
      color: var(--cm-accent-text);
      border-color: color-mix(in srgb, var(--cm-accent) 26%, transparent);
    }
    .agy-cm-trigger.level-normal .agy-cm-ring-arc { stroke: var(--cm-ok); }
    .agy-cm-trigger.level-warn { color: var(--cm-warn); }
    .agy-cm-trigger.level-warn .agy-cm-ring-arc { stroke: var(--cm-warn); }
    .agy-cm-trigger.level-critical { color: var(--cm-crit); background: var(--cm-crit-soft); }
    .agy-cm-trigger.level-critical .agy-cm-ring-arc { stroke: var(--cm-crit); }
    .agy-cm-ring-track { stroke: var(--cm-track); }
    .agy-cm-ring-arc { stroke: var(--cm-muted); transition: stroke-dashoffset 0.2s ease, stroke 0.2s ease; }

    .agy-cm-trigger:focus-visible,
    #${CTX_POPOVER_ID} button:focus-visible,
    #${CTX_POPOVER_ID} summary:focus-visible {
      outline: 2px solid var(--cm-accent);
      outline-offset: 2px;
    }

    #${CTX_POPOVER_ID} {
      position: fixed;
      z-index: 2147483001;
      width: min(440px, calc(100vw - 24px));
      max-height: min(560px, calc(100vh - 110px));
      display: flex;
      flex-direction: column;
      border-radius: 12px;
      border: 1px solid var(--cm-border);
      background: var(--popover, var(--cm-bg));
      color: var(--popover-foreground, var(--cm-text));
      box-shadow: var(--cm-shadow);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
      font-size: 13px;
      line-height: 1.45;
      font-variant-numeric: tabular-nums;
      -webkit-font-smoothing: antialiased;
      overflow: hidden;
    }
    #${CTX_POPOVER_ID} *, #${CTX_POPOVER_ID} *::before, #${CTX_POPOVER_ID} *::after {
      box-sizing: border-box;
    }
    .agy-cm-head {
      padding: 10px 12px;
      border-bottom: 1px solid var(--cm-hairline);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-shrink: 0;
    }
    .agy-cm-head-left {
      display: flex;
      align-items: center;
      gap: 7px;
      min-width: 0;
    }
    .agy-cm-title {
      font-size: 13px;
      font-weight: 600;
      color: var(--cm-text);
      white-space: nowrap;
    }
    .agy-cm-model-chip {
      font-size: 11px;
      font-weight: 500;
      padding: 2px 7px;
      border-radius: 999px;
      background: var(--cm-inset);
      border: 1px solid var(--cm-hairline);
      color: var(--cm-muted);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      max-width: 170px;
    }
    .agy-cm-head-right {
      display: flex;
      align-items: center;
      gap: 5px;
      flex-shrink: 0;
    }
    .agy-cm-seg {
      display: inline-flex;
      padding: 2px;
      border-radius: 8px;
      background: var(--cm-inset);
      gap: 2px;
    }
    .agy-cm-seg-btn {
      border: none;
      background: transparent;
      color: var(--cm-muted);
      border-radius: 6px;
      padding: 3px 8px;
      font-family: inherit;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
    }
    .agy-cm-seg-btn.active {
      background: var(--cm-surface);
      color: var(--cm-text);
      box-shadow: 0 1px 2px rgba(0,0,0,0.08), 0 0 0 1px var(--cm-hairline);
    }
    .agy-cm-icon-btn {
      width: 26px;
      height: 26px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border: none;
      border-radius: 7px;
      background: transparent;
      color: var(--cm-muted);
      cursor: pointer;
      font-size: 15px;
      line-height: 1;
    }
    @media (hover: hover) {
      .agy-cm-icon-btn:hover {
        background: var(--cm-surface-hover);
        color: var(--cm-text);
      }
    }
    .agy-cm-body {
      padding: 12px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 11px;
    }
    .agy-cm-hero {
      padding: 11px 12px;
      border-radius: 10px;
      border: 1px solid var(--cm-hairline);
      background: var(--cm-surface);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .agy-cm-hero-main { min-width: 0; }
    .agy-cm-hero-val {
      display: flex;
      align-items: baseline;
      gap: 7px;
      flex-wrap: wrap;
    }
    .agy-cm-hero-num {
      font-size: 18px;
      font-weight: 700;
      letter-spacing: -0.015em;
      color: var(--cm-text);
    }
    .agy-cm-hero-num.level-warn { color: var(--cm-warn); }
    .agy-cm-hero-num.level-critical { color: var(--cm-crit); }
    .agy-cm-hero-pct {
      font-size: 12px;
      font-weight: 600;
      color: var(--cm-muted);
    }
    .agy-cm-hero-sub {
      margin-top: 3px;
      font-size: 11.5px;
      color: var(--cm-muted);
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .agy-cm-source-tag {
      font-size: 10.5px;
      padding: 1px 5px;
      border-radius: 5px;
      background: var(--cm-inset);
      border: 1px solid var(--cm-hairline);
      color: var(--cm-muted);
    }
    .agy-cm-compact-btn {
      flex-shrink: 0;
      border: 1px solid var(--cm-border);
      background: var(--cm-inset);
      color: var(--cm-text);
      border-radius: 8px;
      padding: 6px 10px;
      font-family: inherit;
      font-size: 11.5px;
      font-weight: 600;
      cursor: pointer;
    }
    .agy-cm-compact-btn.is-urgent {
      background: var(--cm-warn-soft);
      border-color: color-mix(in srgb, var(--cm-warn) 35%, transparent);
      color: var(--cm-warn);
    }
    @media (hover: hover) {
      .agy-cm-compact-btn:hover { background: var(--cm-surface-hover); }
    }

    .agy-cm-viz {
      padding: 10px;
      border-radius: 10px;
      border: 1px solid var(--cm-hairline);
      background: var(--cm-surface);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .agy-cm-bar {
      display: flex;
      height: 12px;
      border-radius: 999px;
      overflow: hidden;
      background: var(--cm-inset);
      gap: 1px;
    }
    .agy-cm-bar-seg {
      height: 100%;
      min-width: 2px;
      transition: opacity 0.14s ease, transform 0.14s ease;
    }
    .agy-cm-bar-seg.dimmed,
    .agy-cm-cell.dimmed,
    .agy-cm-cat-row.dimmed { opacity: 0.35; }
    .agy-cm-cat-row.active { background: var(--cm-surface-hover); }

    .agy-cm-grid {
      display: grid;
      grid-template-columns: repeat(10, minmax(0, 1fr));
      gap: 3px;
    }
    .agy-cm-cell {
      height: 11px;
      border-radius: 3px;
      transition: opacity 0.12s ease, transform 0.12s ease;
    }
    .agy-cm-hover-readout {
      font-size: 11px;
      color: var(--cm-muted);
      min-height: 16px;
    }

    .agy-cm-cats {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 3px 8px;
    }
    .agy-cm-cat-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding: 4px 6px;
      border-radius: 6px;
      font-size: 11.5px;
      cursor: default;
      transition: background-color 0.12s ease, opacity 0.12s ease;
    }
    .agy-cm-cat-left {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }
    .agy-cm-swatch {
      width: 8px;
      height: 8px;
      border-radius: 2.5px;
      flex-shrink: 0;
    }
    .agy-cm-cat-name {
      color: var(--cm-text);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .agy-cm-cat-val {
      color: var(--cm-muted);
      font-size: 11px;
      white-space: nowrap;
      flex-shrink: 0;
    }

    .agy-cm-kpis {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 6px;
    }
    .agy-cm-kpi {
      padding: 7px 8px;
      border-radius: 8px;
      border: 1px solid var(--cm-hairline);
      background: var(--cm-surface);
    }
    .agy-cm-kpi-lbl {
      font-size: 10.5px;
      color: var(--cm-muted);
    }
    .agy-cm-kpi-val {
      margin-top: 2px;
      font-size: 13px;
      font-weight: 600;
      color: var(--cm-text);
    }

    .agy-cm-details {
      border: 1px solid var(--cm-hairline);
      border-radius: 9px;
      background: var(--cm-surface);
      overflow: hidden;
    }
    .agy-cm-details summary {
      list-style: none;
      padding: 7px 10px;
      font-size: 11.5px;
      font-weight: 600;
      color: var(--cm-text);
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .agy-cm-details summary::-webkit-details-marker { display: none; }
    .agy-cm-details-body {
      border-top: 1px solid var(--cm-hairline);
      padding: 7px 10px;
      display: flex;
      flex-direction: column;
      gap: 4px;
      font-size: 11.5px;
      color: var(--cm-muted);
    }
    .agy-cm-detail-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .agy-cm-detail-name {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: var(--cm-text);
    }
    .agy-cm-empty {
      padding: 18px 12px;
      text-align: center;
      color: var(--cm-muted);
      font-size: 12px;
      border-radius: 10px;
      border: 1px dashed var(--cm-border);
    }

    @media (prefers-reduced-motion: reduce) {
      #${CTX_POPOVER_ID} *, [${CTX_BTN_WRAP_ATTR}="true"] * {
        transition-duration: 0.01ms !important;
      }
    }
  `;
}

/**
 * Mount the Conversation Context Meter button inside Antigravity composer cards
 * and render an interactive context breakdown popover.
 */
export function createContextMeterWidget({
  version = '0.1.0',
  bundleHash = '',
  callBridge
} = {}) {
  let disposed = false;
  let reqSeq = 0;
  let pollTick = 0;

  const state = {
    open: false,
    viewMode: 'bar', // 'bar' | 'grid'
    conversationId: extractContextConversationId(globalThis.location?.pathname || ''),
    activeCard: null,
    activeTrigger: null,
    loading: false,
    error: '',
    data: null,
    hoveredKey: ''
  };

  const mountedWraps = new Set();
  let popoverEl = null;

  let styleEl = document.getElementById?.(CTX_STYLE_ID) || null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = CTX_STYLE_ID;
    styleEl.textContent = buildContextMeterCss();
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
    btn.classList.remove('level-normal', 'level-warn', 'level-critical');

    const arc = btn.querySelector?.('.agy-cm-ring-arc');
    const labelEl = btn.querySelector?.('.agy-cm-trigger-label');

    if (data && data.found) {
      const level = data.level || getContextMeterLevel(data.usedPercent);
      btn.classList.add(`level-${level}`);
      const usedRatio = Math.max(0, Math.min(1, Number(data.usedPercent || 0) / 100));
      const dashOffset = (CTX_RING_CIRCUMFERENCE * (1 - usedRatio)).toFixed(2);
      if (arc) {
        arc.setAttribute('stroke-dasharray', String(CTX_RING_CIRCUMFERENCE));
        arc.setAttribute('stroke-dashoffset', dashOffset);
      }
      if (labelEl) {
        labelEl.textContent = `余 ${Math.round(Number(data.freePercent ?? 100))}%`;
      }
      const cacheStr = data.cache ? ` · 缓存命中 ${data.cache.cacheHitRatio}%` : '';
      btn.title = `上下文余量 ${formatContextTokens(data.freeTokens)} (${data.freePercent}%) · 已用 ${formatContextTokens(data.usedTokens)} / ${formatContextTokens(data.contextLimit)}${cacheStr}`;
    } else {
      if (arc) {
        arc.setAttribute('stroke-dasharray', String(CTX_RING_CIRCUMFERENCE));
        arc.setAttribute('stroke-dashoffset', String(CTX_RING_CIRCUMFERENCE));
      }
      if (labelEl) {
        labelEl.textContent = '上下文';
      }
      btn.title = '查看对话上下文余量';
    }
  };

  const updateAllTriggers = () => {
    for (const btn of document.querySelectorAll?.('.agy-cm-trigger') || []) {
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
    popoverEl.style.maxHeight = `${Math.max(240, Math.min(560, rect.top - 24))}px`;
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

  const setHoveredCategory = (key, segments = []) => {
    state.hoveredKey = key || '';
    if (!popoverEl) return;
    for (const el of popoverEl.querySelectorAll?.('[data-cm-cat]') || []) {
      const cat = el.getAttribute('data-cm-cat');
      const isMatch = Boolean(key && cat === key);
      el.classList.toggle('active', isMatch);
      el.classList.toggle('dimmed', Boolean(key && !isMatch));
    }
    const readout = popoverEl.querySelector?.('.agy-cm-hover-readout');
    if (readout) {
      if (!key) {
        readout.textContent = '悬停色块或图例可高亮对应类别';
      } else {
        const seg = segments.find(s => s.key === key);
        readout.textContent = seg
          ? `${seg.label}：${formatContextTokens(seg.tokens)} (${seg.pct}%)`
          : '';
      }
    }
  };

  const renderPopover = () => {
    if (!state.open) return;
    if (!popoverEl) {
      popoverEl = document.createElement('div');
      popoverEl.id = CTX_POPOVER_ID;
      popoverEl.setAttribute('role', 'dialog');
      popoverEl.setAttribute('aria-label', '对话上下文余量');
      popoverEl.setAttribute('data-browser-occluder', 'true');
      document.body.appendChild(popoverEl);
    }

    const prevBody = popoverEl.querySelector?.('.agy-cm-body');
    const savedScrollTop = prevBody ? Number(prevBody.scrollTop || 0) : 0;
    popoverEl.textContent = '';

    const data = state.data;
    const hasData = Boolean(data && data.found);

    // Header
    const head = document.createElement('div');
    head.className = 'agy-cm-head';

    const headLeft = document.createElement('div');
    headLeft.className = 'agy-cm-head-left';
    const title = document.createElement('span');
    title.className = 'agy-cm-title';
    title.textContent = '上下文余量';
    headLeft.appendChild(title);

    if (hasData && data.model?.label) {
      const chip = document.createElement('span');
      chip.className = 'agy-cm-model-chip';
      chip.textContent = data.model.label;
      chip.title = data.model.id || data.model.label;
      headLeft.appendChild(chip);
    }

    const headRight = document.createElement('div');
    headRight.className = 'agy-cm-head-right';

    const segSwitch = document.createElement('div');
    segSwitch.className = 'agy-cm-seg';
    for (const [mode, label] of [['bar', '条形'], ['grid', '网格']]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `agy-cm-seg-btn${state.viewMode === mode ? ' active' : ''}`;
      b.setAttribute('data-cm-view', mode);
      b.textContent = label;
      b.addEventListener('click', () => {
        if (state.viewMode === mode) return;
        state.viewMode = mode;
        renderPopover();
      });
      segSwitch.appendChild(b);
    }
    headRight.appendChild(segSwitch);

    const btnRefresh = document.createElement('button');
    btnRefresh.type = 'button';
    btnRefresh.className = 'agy-cm-icon-btn';
    btnRefresh.setAttribute('data-cm-refresh', 'true');
    btnRefresh.setAttribute('aria-label', '刷新上下文统计');
    btnRefresh.title = '立即刷新';
    btnRefresh.textContent = '↻';
    btnRefresh.addEventListener('click', () => {
      void loadContext(true);
    });
    headRight.appendChild(btnRefresh);

    const btnClose = document.createElement('button');
    btnClose.type = 'button';
    btnClose.className = 'agy-cm-icon-btn';
    btnClose.setAttribute('aria-label', '关闭上下文面板');
    btnClose.title = '关闭';
    btnClose.textContent = '×';
    btnClose.addEventListener('click', closePopover);
    headRight.appendChild(btnClose);

    head.appendChild(headLeft);
    head.appendChild(headRight);
    popoverEl.appendChild(head);

    // Body
    const body = document.createElement('div');
    body.className = 'agy-cm-body';

    if (state.loading && !hasData) {
      const emp = document.createElement('div');
      emp.className = 'agy-cm-empty';
      emp.textContent = '正在读取本地会话上下文…';
      body.appendChild(emp);
    } else if (state.error && !hasData) {
      const emp = document.createElement('div');
      emp.className = 'agy-cm-empty';
      emp.textContent = `读取失败：${state.error}`;
      body.appendChild(emp);
    } else if (!hasData) {
      const emp = document.createElement('div');
      emp.className = 'agy-cm-empty';
      emp.textContent = '新对话尚未产生上下文，发送消息后自动显示。';
      body.appendChild(emp);
    } else {
      const level = data.level || getContextMeterLevel(data.usedPercent);
      const segments = buildContextSegments(data);

      // Hero card
      const hero = document.createElement('div');
      hero.className = 'agy-cm-hero';
      const heroMain = document.createElement('div');
      heroMain.className = 'agy-cm-hero-main';

      const heroVal = document.createElement('div');
      heroVal.className = 'agy-cm-hero-val';
      const numEl = document.createElement('span');
      numEl.className = `agy-cm-hero-num level-${level}`;
      numEl.textContent = `剩余 ${formatContextTokens(data.freeTokens)}`;
      const pctEl = document.createElement('span');
      pctEl.className = 'agy-cm-hero-pct';
      pctEl.textContent = `${data.freePercent}% 余量`;
      heroVal.appendChild(numEl);
      heroVal.appendChild(pctEl);

      const heroSub = document.createElement('div');
      heroSub.className = 'agy-cm-hero-sub';
      const usedText = document.createElement('span');
      usedText.textContent = `已用 ${formatContextTokens(data.usedTokens)} / ${formatContextTokens(data.contextLimit)} · ${data.usedPercent}%`;
      heroSub.appendChild(usedText);

      const srcBadge = document.createElement('span');
      srcBadge.className = 'agy-cm-source-tag';
      srcBadge.textContent = data.limitSource === 'antigravity' ? '会话上限' : '默认上限';
      srcBadge.title = `模型物理上限：${formatContextTokens(data.modelMaxTokens || data.contextLimit)} tokens`;
      heroSub.appendChild(srcBadge);

      heroMain.appendChild(heroVal);
      heroMain.appendChild(heroSub);
      hero.appendChild(heroMain);

      const btnCompact = document.createElement('button');
      btnCompact.type = 'button';
      btnCompact.className = `agy-cm-compact-btn${level !== 'normal' ? ' is-urgent' : ''}`;
      btnCompact.setAttribute('data-cm-compact', 'true');
      btnCompact.textContent = '插入 /compact';
      btnCompact.title = '在输入框中插入 /compact 压缩对话历史';
      btnCompact.addEventListener('click', () => {
        if (state.activeCard && insertContextCommandIntoComposer(state.activeCard, '/compact', document)) {
          closePopover();
        }
      });
      hero.appendChild(btnCompact);
      body.appendChild(hero);

      // Visualization card
      const viz = document.createElement('div');
      viz.className = 'agy-cm-viz';

      if (state.viewMode === 'grid') {
        const grid = document.createElement('div');
        grid.className = 'agy-cm-grid';
        const cells = buildContextGridCells(segments, 100);
        for (const cell of cells) {
          const el = document.createElement('div');
          el.className = 'agy-cm-cell';
          el.setAttribute('data-cm-cat', cell.key);
          el.style.background = cell.color;
          el.title = `${cell.label}：${formatContextTokens(cell.tokens)} (${cell.pct}%)`;
          el.addEventListener('mouseenter', () => setHoveredCategory(cell.key, segments));
          el.addEventListener('mouseleave', () => setHoveredCategory('', segments));
          grid.appendChild(el);
        }
        viz.appendChild(grid);
      } else {
        const bar = document.createElement('div');
        bar.className = 'agy-cm-bar';
        for (const seg of segments) {
          const segEl = document.createElement('div');
          segEl.className = 'agy-cm-bar-seg';
          segEl.setAttribute('data-cm-cat', seg.key);
          segEl.style.width = `${Math.max(1, seg.pct)}%`;
          segEl.style.background = seg.color;
          segEl.title = `${seg.label}：${formatContextTokens(seg.tokens)} (${seg.pct}%)`;
          segEl.addEventListener('mouseenter', () => setHoveredCategory(seg.key, segments));
          segEl.addEventListener('mouseleave', () => setHoveredCategory('', segments));
          bar.appendChild(segEl);
        }
        viz.appendChild(bar);
      }

      const readout = document.createElement('div');
      readout.className = 'agy-cm-hover-readout';
      readout.textContent = '悬停色块或图例可高亮对应类别';
      viz.appendChild(readout);

      const cats = document.createElement('div');
      cats.className = 'agy-cm-cats';
      for (const seg of segments) {
        const row = document.createElement('div');
        row.className = 'agy-cm-cat-row';
        row.setAttribute('data-cm-cat', seg.key);
        row.addEventListener('mouseenter', () => setHoveredCategory(seg.key, segments));
        row.addEventListener('mouseleave', () => setHoveredCategory('', segments));

        const left = document.createElement('div');
        left.className = 'agy-cm-cat-left';
        const sw = document.createElement('span');
        sw.className = 'agy-cm-swatch';
        sw.style.background = seg.color;
        const nm = document.createElement('span');
        nm.className = 'agy-cm-cat-name';
        nm.textContent = seg.label;
        left.appendChild(sw);
        left.appendChild(nm);

        const val = document.createElement('span');
        val.className = 'agy-cm-cat-val';
        val.textContent = `${formatContextTokens(seg.tokens)} (${seg.pct}%)`;

        row.appendChild(left);
        row.appendChild(val);
        cats.appendChild(row);
      }
      viz.appendChild(cats);
      body.appendChild(viz);

      // Telemetry KPI strip
      const cache = data.cache || {};
      const comp = data.compaction || {};
      const kpis = document.createElement('div');
      kpis.className = 'agy-cm-kpis';
      const kpiItems = [
        ['上轮缓存', `${cache.cacheHitRatio ?? 0}%`],
        ['会话缓存', `${cache.sessionCacheHitRatio ?? 0}%`],
        ['压缩次数', comp.count > 0 ? `${comp.count} 次 (省 ${formatContextTokens(comp.totalSavedTokens)})` : '0 次']
      ];
      for (const [lbl, val] of kpiItems) {
        const box = document.createElement('div');
        box.className = 'agy-cm-kpi';
        const l = document.createElement('div');
        l.className = 'agy-cm-kpi-lbl';
        l.textContent = lbl;
        const v = document.createElement('div');
        v.className = 'agy-cm-kpi-val';
        v.textContent = val;
        box.appendChild(l);
        box.appendChild(v);
        kpis.appendChild(box);
      }
      body.appendChild(kpis);

      // Heavy tool calls (collapsible)
      const heavy = Array.isArray(data.details?.heavyToolCalls) ? data.details.heavyToolCalls : [];
      if (heavy.length > 0) {
        const det = document.createElement('details');
        det.className = 'agy-cm-details';
        const sum = document.createElement('summary');
        sum.textContent = `高占用工具输出 (Top ${heavy.length})`;
        det.appendChild(sum);
        const detBody = document.createElement('div');
        detBody.className = 'agy-cm-details-body';
        for (const item of heavy) {
          const row = document.createElement('div');
          row.className = 'agy-cm-detail-item';
          const nm = document.createElement('span');
          nm.className = 'agy-cm-detail-name';
          nm.textContent = item.label || item.toolName || 'tool';
          nm.title = item.label || item.toolName || 'tool';
          const tk = document.createElement('span');
          tk.textContent = formatContextTokens(item.tokens);
          row.appendChild(nm);
          row.appendChild(tk);
          detBody.appendChild(row);
        }
        det.appendChild(detBody);
        body.appendChild(det);
      }

      // Deferred savings (collapsible)
      const def = data.deferred || {};
      if (Number(def.total || 0) > 0) {
        const det = document.createElement('details');
        det.className = 'agy-cm-details';
        const sum = document.createElement('summary');
        sum.textContent = `延迟加载节省 (${formatContextTokens(def.total)})`;
        det.appendChild(sum);
        const detBody = document.createElement('div');
        detBody.className = 'agy-cm-details-body';
        for (const [lbl, tok] of [
          ['MCP 工具 Schema', def.mcp || 0],
          ['Skill 正文', def.skills || 0],
          ['条件规则', def.rules || 0]
        ]) {
          if (tok <= 0) continue;
          const row = document.createElement('div');
          row.className = 'agy-cm-detail-item';
          const nm = document.createElement('span');
          nm.className = 'agy-cm-detail-name';
          nm.textContent = lbl;
          const tk = document.createElement('span');
          tk.textContent = formatContextTokens(tok);
          row.appendChild(nm);
          row.appendChild(tk);
          detBody.appendChild(row);
        }
        det.appendChild(detBody);
        body.appendChild(det);
      }
    }

    popoverEl.appendChild(body);
    positionPopover();
    if (savedScrollTop > 0) {
      body.scrollTop = savedScrollTop;
    }
  };

  const loadContext = async (force = false) => {
    const cid = state.conversationId;
    if (!cid) {
      state.data = null;
      state.error = '';
      state.loading = false;
      updateAllTriggers();
      if (state.open) renderPopover();
      return;
    }
    const seq = ++reqSeq;
    state.loading = true;
    state.error = '';
    if (state.open && !state.data) renderPopover();
    try {
      const res = await callHost('context.inspect', { conversationId: cid, force });
      if (disposed || seq !== reqSeq || cid !== state.conversationId) return;
      if (!res?.ok) {
        state.error = res?.error || '获取上下文失败';
      } else {
        state.data = res;
      }
    } catch (err) {
      if (disposed || seq !== reqSeq || cid !== state.conversationId) return;
      state.error = err?.message || '获取上下文失败';
    } finally {
      if (!disposed && seq === reqSeq && cid === state.conversationId) {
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
    const nextCid = extractContextConversationId(globalThis.location?.pathname || '');
    if (nextCid !== state.conversationId) {
      onConversationChange(nextCid);
    }
    state.activeCard = card;
    state.activeTrigger = btn;
    state.open = true;
    renderPopover();
    updateAllTriggers();
    void loadContext(true);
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
      const existing = card.querySelector?.(`[${CTX_BTN_WRAP_ATTR}="true"]`);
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

      const wrap = document.createElement('span');
      wrap.setAttribute(CTX_BTN_WRAP_ATTR, 'true');

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'agy-cm-trigger';
      btn.setAttribute('aria-expanded', 'false');

      const createSvgEl = tag => (
        typeof document.createElementNS === 'function'
          ? document.createElementNS('http://www.w3.org/2000/svg', tag)
          : document.createElement(tag)
      );
      const svg = createSvgEl('svg');
      svg.setAttribute('width', '14');
      svg.setAttribute('height', '14');
      svg.setAttribute('viewBox', '0 0 14 14');
      svg.setAttribute('fill', 'none');
      svg.setAttribute('aria-hidden', 'true');

      const track = createSvgEl('circle');
      track.setAttribute('class', 'agy-cm-ring-track');
      track.setAttribute('cx', '7');
      track.setAttribute('cy', '7');
      track.setAttribute('r', '5.4');
      track.setAttribute('stroke-width', '1.6');

      const arc = createSvgEl('circle');
      arc.setAttribute('class', 'agy-cm-ring-arc');
      arc.setAttribute('cx', '7');
      arc.setAttribute('cy', '7');
      arc.setAttribute('r', '5.4');
      arc.setAttribute('stroke-width', '1.6');
      arc.setAttribute('stroke-linecap', 'round');
      arc.setAttribute('transform', 'rotate(-90 7 7)');
      arc.setAttribute('stroke-dasharray', String(CTX_RING_CIRCUMFERENCE));
      arc.setAttribute('stroke-dashoffset', String(CTX_RING_CIRCUMFERENCE));

      svg.appendChild(track);
      svg.appendChild(arc);

      const labelSpan = document.createElement('span');
      labelSpan.className = 'agy-cm-trigger-label';
      labelSpan.textContent = '上下文';

      btn.appendChild(svg);
      btn.appendChild(labelSpan);
      btn.addEventListener('click', e => {
        e.stopPropagation();
        togglePopover(card, btn);
      });

      wrap.appendChild(btn);
      const skillWrap = anchor.parentElement.querySelector?.('[data-agy-skill-guide-btn-wrap="true"]');
      const insertAfter = skillWrap && skillWrap.parentElement === anchor.parentElement ? skillWrap : anchor;
      anchor.parentElement.insertBefore(wrap, insertAfter.nextSibling);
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
    if (target?.closest?.(`[${CTX_BTN_WRAP_ATTR}="true"]`)) return;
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
      : extractContextConversationId(globalThis.location?.pathname || '');
    if (cleanNext === state.conversationId) return;
    state.conversationId = cleanNext;
    state.data = null;
    state.error = '';
    state.loading = false;
    reqSeq += 1;
    updateAllTriggers();
    if (state.open) renderPopover();
    if (cleanNext) void loadContext(false);
  };

  document.addEventListener?.('click', onDocClick, true);
  document.addEventListener?.('keydown', onKeyDown, true);
  globalThis.addEventListener?.('resize', onResize);

  const pollTimer = setInterval(() => {
    if (disposed) return;
    const nextCid = extractContextConversationId(globalThis.location?.pathname || '');
    if (nextCid !== state.conversationId) {
      onConversationChange(nextCid);
    } else if (document.visibilityState === 'visible' && nextCid) {
      pollTick += 1;
      if (state.open || pollTick % 2 === 0) {
        void loadContext(false);
      }
    }
    mountButtons();
  }, 4000);

  mountButtons();
  try {
    const hot = globalThis.__agyContextMeterHotState;
    if (hot && typeof hot === 'object' && Date.now() - Number(hot.savedAt || 0) < 5000) {
      delete globalThis.__agyContextMeterHotState;
      if (hot.viewMode === 'bar' || hot.viewMode === 'grid') {
        state.viewMode = hot.viewMode;
      }
      if (hot.open) {
        const btn = document.querySelector?.(`[${CTX_BTN_WRAP_ATTR}="true"] .agy-cm-trigger`);
        const card = btn?.closest?.('.surface-composer-card');
        if (card && btn) {
          togglePopover(card, btn);
        }
      }
    }
  } catch {}
  if (state.conversationId) {
    void loadContext(false);
  }

  return {
    version,
    bundleHash,
    onConversationChange,
    status() {
      return {
        healthy: !disposed,
        bundleHash,
        conversationId: state.conversationId,
        mountedButtons: document.querySelectorAll?.(`[${CTX_BTN_WRAP_ATTR}="true"]`)?.length || 0,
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
          globalThis.__agyContextMeterHotState = {
            open: state.open,
            viewMode: state.viewMode,
            savedAt: Date.now()
          };
        } else {
          delete globalThis.__agyContextMeterHotState;
        }
      } catch {}
      closePopover();
      for (const el of document.querySelectorAll?.(`[${CTX_BTN_WRAP_ATTR}="true"]`) || []) {
        el.remove();
      }
      styleEl?.remove?.();
    }
  };
}
