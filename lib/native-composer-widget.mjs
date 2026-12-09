import {
  buildAgyScrollbarCss,
  buildAgyThemeTokensCss,
  copyAgyText,
  createAgyEl,
  extractAgyConversationId
} from './ui-tokens.mjs';

const WIDGET_STYLE_ID = 'agy-skill-guide-style';
const WIDGET_POPOVER_ID = 'agy-skill-guide-popover';
const BTN_WRAP_ATTR = 'data-agy-skill-guide-btn-wrap';

const SOURCE_LABELS = {
  all: '全部',
  workspace: '工作区',
  global: '全局',
  plugin: '插件',
  builtin: '内置'
};

export const extractConversationIdFromPath = extractAgyConversationId;

/**
 * Insert text into an Antigravity composer card's Lexical or contenteditable editor.
 */
export function insertTextIntoComposer(card, text, doc = globalThis.document) {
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

function buildWidgetCss() {
  return `
${buildAgyThemeTokensCss(`[${BTN_WRAP_ATTR}="true"], #${WIDGET_POPOVER_ID}`)}
    [${BTN_WRAP_ATTR}="true"],
    #${WIDGET_POPOVER_ID} {
      --sg-bg: var(--agy-popover);
      --sg-surface: var(--agy-surface);
      --sg-surface-hover: var(--agy-hover);
      --sg-inset: var(--agy-subtle);
      --sg-hairline: var(--agy-hairline);
      --sg-border: var(--agy-border);
      --sg-text: var(--agy-popover-text);
      --sg-muted: var(--agy-muted);
      --sg-accent: var(--agy-accent);
      --sg-accent-text: var(--agy-accent);
      --sg-accent-soft: var(--agy-accent-soft);
      --sg-warn: var(--agy-warn);
      --sg-warn-bg: var(--agy-warn-soft);
      --sg-err: var(--agy-err);
      --sg-err-bg: var(--agy-err-soft);
      --sg-shadow: var(--agy-shadow-popover);
    }
    [${BTN_WRAP_ATTR}="true"] {
      display: inline-flex;
      align-items: center;
      margin-left: 4px;
      flex-shrink: 0;
    }
    .agy-sg-trigger {
      position: relative;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      height: 28px;
      padding: 0 8px 0 6px;
      border-radius: 9999px;
      border: none;
      background: transparent;
      color: var(--secondary-foreground, var(--muted-foreground, inherit));
      font-family: inherit;
      font-size: 12px;
      font-weight: inherit;
      line-height: 16px;
      cursor: pointer;
    }
    @media (hover: hover) {
      .agy-sg-trigger:hover {
        background: var(--secondary, var(--sg-surface-hover));
        color: var(--foreground, inherit);
      }
    }
    .agy-sg-trigger[aria-expanded="true"] {
      background: var(--secondary, var(--sg-accent-soft));
      color: var(--foreground, var(--sg-accent-text));
    }
    .agy-sg-trigger:focus-visible,
    #${WIDGET_POPOVER_ID} button:focus-visible,
    #${WIDGET_POPOVER_ID} input:focus-visible,
    #${WIDGET_POPOVER_ID} textarea:focus-visible,
    #${WIDGET_POPOVER_ID} select:focus-visible {
      outline: 2px solid var(--sg-accent);
      outline-offset: 2px;
    }
    .agy-sg-trigger-dot {
      width: 5px;
      height: 5px;
      border-radius: 999px;
      background: var(--sg-accent);
      display: none;
    }
    .agy-sg-trigger.has-pred .agy-sg-trigger-dot {
      display: inline-block;
    }
    .agy-sg-trigger.has-ctx-warn .agy-sg-trigger-dot {
      display: inline-block;
      background: var(--sg-warn);
    }
    #${WIDGET_POPOVER_ID} {
      position: fixed;
      z-index: 2147483000;
      width: min(472px, calc(100vw - 24px));
      max-height: min(560px, calc(100vh - 110px));
      display: flex;
      flex-direction: column;
      border-radius: var(--agy-radius-outer);
      border: 1px solid var(--agy-popover-border, var(--sg-border));
      background: var(--sg-bg);
      color: var(--sg-text);
      box-shadow: var(--sg-shadow);
      font-family: var(--agy-font-sans);
      font-size: 13px;
      line-height: 1.5;
      -webkit-font-smoothing: antialiased;
      overflow: hidden;
    }
    #${WIDGET_POPOVER_ID} *, #${WIDGET_POPOVER_ID} *::before, #${WIDGET_POPOVER_ID} *::after {
      box-sizing: border-box;
    }
    .agy-sg-pop-head {
      padding: 10px 12px;
      border-bottom: 1px solid var(--sg-hairline);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-shrink: 0;
    }
    .agy-sg-tabs {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 3px;
      border-radius: 9px;
      background: var(--sg-inset);
    }
    .agy-sg-tab {
      border: none;
      background: transparent;
      color: var(--sg-muted);
      border-radius: 7px;
      padding: 4px 10px;
      font-family: inherit;
      font-size: 12px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      line-height: 1.3;
      cursor: pointer;
    }
    @media (hover: hover) {
      .agy-sg-tab:not(.active):hover { color: var(--sg-text); }
    }
    .agy-sg-tab.active {
      background: var(--sg-surface);
      color: var(--sg-text);
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08), 0 0 0 1px var(--sg-hairline);
    }
    .agy-sg-icon-btn {
      width: 26px;
      height: 26px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border: none;
      background: transparent;
      color: var(--sg-muted);
      border-radius: 7px;
      font-size: 15px;
      line-height: 1;
      cursor: pointer;
    }
    @media (hover: hover) {
      .agy-sg-icon-btn:hover { background: var(--sg-surface-hover); color: var(--sg-text); }
    }
    .agy-sg-pop-body {
      padding: 12px;
      overflow-y: auto;
      flex: 1 1 auto;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
${buildAgyScrollbarCss('.agy-sg-pop-body')}
    .agy-sg-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .agy-sg-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .agy-sg-pill {
      font-size: 11px;
      padding: 3px 8px;
      border-radius: 999px;
      border: none;
      color: var(--sg-muted);
      background: var(--sg-inset);
    }
    .agy-sg-btn {
      border: 1px solid var(--sg-border);
      background: var(--sg-surface);
      color: inherit;
      border-radius: 7px;
      padding: 5px 10px;
      font-family: inherit;
      font-size: 12px;
      font-weight: 500;
      line-height: 1.2;
      cursor: pointer;
    }
    @media (hover: hover) {
      .agy-sg-btn:hover:not(:disabled) { background: var(--sg-surface-hover); }
    }
    .agy-sg-btn.primary {
      background: var(--sg-accent);
      color: var(--agy-accent-fg);
      border-color: transparent;
      font-weight: 600;
    }
    @media (hover: hover) {
      .agy-sg-btn.primary:hover:not(:disabled) {
        background: var(--sg-accent);
        color: var(--agy-accent-fg);
        filter: brightness(1.08);
      }
    }
    .agy-sg-btn:disabled { opacity: 0.55; cursor: wait; }
    .agy-sg-btn.ghost {
      border-color: transparent;
      background: transparent;
      color: var(--sg-muted);
      padding: 4px 8px;
      font-size: 11.5px;
    }
    @media (hover: hover) {
      .agy-sg-btn.ghost:hover:not(:disabled) { background: var(--sg-surface-hover); color: var(--sg-text); }
    }
    .agy-sg-btn.danger {
      border-color: color-mix(in srgb, var(--sg-err) 35%, transparent);
      background: var(--sg-err-bg);
      color: var(--sg-err);
    }
    @media (hover: hover) {
      .agy-sg-btn.danger:hover:not(:disabled) {
        background: color-mix(in srgb, var(--sg-err) 16%, transparent);
      }
    }
    .agy-sg-check {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 11.5px;
      color: var(--sg-muted);
      cursor: pointer;
      user-select: none;
    }
    .agy-sg-check input[type="checkbox"] {
      appearance: none;
      -webkit-appearance: none;
      position: relative;
      width: 28px;
      height: 16px;
      margin: 0;
      border-radius: 999px;
      background: rgba(127, 127, 127, 0.34);
      cursor: pointer;
      flex-shrink: 0;
    }
    .agy-sg-check input[type="checkbox"]::after {
      content: "";
      position: absolute;
      top: 2px;
      left: 2px;
      width: 12px;
      height: 12px;
      border-radius: 999px;
      background: #ffffff;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.24);
    }
    .agy-sg-check input[type="checkbox"]:checked {
      background: var(--sg-accent);
    }
    .agy-sg-check input[type="checkbox"]:checked::after {
      transform: translateX(12px);
    }
    .agy-sg-card {
      border: 1px solid var(--sg-hairline);
      border-radius: var(--agy-radius-card);
      padding: 11px 12px;
      background: var(--sg-surface);
      color: var(--agy-card-text);
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    @media (hover: hover) {
      .agy-sg-card:hover { border-color: var(--sg-border); }
    }
    .agy-sg-card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
    .agy-sg-card-title { font-weight: 600; font-size: 13px; line-height: 1.35; word-break: break-word; }
    .agy-sg-card-sub {
      font-family: var(--agy-font-mono);
      font-size: 11px;
      color: var(--sg-muted);
      margin-top: 1px;
      word-break: break-all;
    }
    .agy-sg-tag {
      font-size: 10.5px;
      font-weight: 600;
      padding: 2px 7px;
      border-radius: 999px;
      white-space: nowrap;
      border: none;
      color: var(--sg-muted);
      background: var(--sg-inset);
    }
    .agy-sg-tag.high {
      color: var(--sg-accent-text);
      background: var(--sg-accent-soft);
    }
    .agy-sg-tag.warn {
      color: var(--sg-warn);
      background: var(--sg-warn-bg);
    }
    .agy-sg-reason { font-size: 12px; line-height: 1.5; color: var(--sg-text); opacity: 0.92; }
    .agy-sg-prompt {
      text-align: left;
      width: 100%;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 7px 10px;
      border-radius: 8px;
      font-family: inherit;
      font-size: 11.5px;
      line-height: 1.4;
      border: 1px solid var(--sg-hairline);
      background: var(--sg-inset);
      color: inherit;
      cursor: pointer;
      word-break: break-word;
    }
    @media (hover: hover) {
      .agy-sg-prompt:hover {
        border-color: color-mix(in srgb, var(--sg-accent) 45%, transparent);
        background: var(--sg-accent-soft);
      }
    }
    .agy-sg-prompt-hint {
      font-size: 10.5px;
      color: var(--sg-accent-text);
      flex-shrink: 0;
      font-weight: 600;
      white-space: nowrap;
    }
    .agy-sg-search-wrap {
      position: relative;
      display: flex;
      align-items: center;
    }
    .agy-sg-search-ico {
      position: absolute;
      left: 10px;
      color: var(--sg-muted);
      pointer-events: none;
      display: inline-flex;
      align-items: center;
    }
    .agy-sg-search {
      width: 100%;
      height: 32px;
      padding: 0 30px;
      border-radius: var(--agy-radius-ctrl);
      border: 1px solid var(--sg-border);
      background: var(--sg-surface);
      color: inherit;
      font-family: inherit;
      font-size: 12px;
      outline: none;
    }
    .agy-sg-search::placeholder { color: var(--sg-muted); }
    .agy-sg-search:focus { border-color: var(--sg-accent); }
    .agy-sg-search-clear {
      position: absolute;
      right: 6px;
      width: 20px;
      height: 20px;
      border: none;
      border-radius: 5px;
      background: transparent;
      color: var(--sg-muted);
      display: none;
      align-items: center;
      justify-content: center;
      font-size: 14px;
      line-height: 1;
      cursor: pointer;
    }
    .agy-sg-search-clear.visible { display: inline-flex; }
    @media (hover: hover) {
      .agy-sg-search-clear:hover { background: var(--sg-inset); color: var(--sg-text); }
    }
    .agy-sg-pills { display: flex; gap: 5px; flex-wrap: wrap; }
    .agy-sg-filter {
      border: none;
      background: var(--sg-inset);
      color: var(--sg-muted);
      border-radius: 999px;
      padding: 3px 9px;
      font-family: inherit;
      font-size: 11px;
      font-weight: 500;
      cursor: pointer;
    }
    @media (hover: hover) {
      .agy-sg-filter:not(.active):hover { background: var(--sg-surface-hover); color: var(--sg-text); }
    }
    .agy-sg-filter.active {
      background: var(--sg-accent);
      color: var(--agy-accent-fg);
      font-weight: 600;
    }
    .agy-sg-banner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      padding: 8px 10px;
      border-radius: var(--agy-radius-card);
      background: var(--sg-warn-bg);
      border: 1px solid color-mix(in srgb, var(--sg-warn) 28%, transparent);
      color: var(--sg-warn);
      font-size: 11.5px;
    }
    .agy-sg-banner.is-err {
      background: var(--sg-err-bg);
      border-color: color-mix(in srgb, var(--sg-err) 30%, transparent);
      color: var(--sg-err);
    }
    .agy-sg-empty {
      font-size: 12px;
      color: var(--sg-muted);
      padding: 12px 4px;
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 8px;
    }
    .agy-sg-err {
      font-size: 12px;
      color: var(--sg-err);
      padding: 10px 12px;
      border-radius: var(--agy-radius-card);
      background: var(--sg-err-bg);
      border: 1px solid color-mix(in srgb, var(--sg-err) 28%, transparent);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .agy-sg-field { display: flex; flex-direction: column; gap: 4px; }
    .agy-sg-field label { font-size: 11.5px; font-weight: 600; color: inherit; }
    .agy-sg-field input,
    .agy-sg-field textarea,
    .agy-sg-field select {
      width: 100%;
      padding: 6px 9px;
      border-radius: var(--agy-radius-ctrl);
      border: 1px solid var(--sg-border);
      background: var(--sg-surface);
      color: inherit;
      font: inherit;
      font-size: 12px;
    }
    .agy-sg-field textarea {
      min-height: 168px;
      resize: vertical;
      line-height: 1.5;
    }
    .agy-sg-ctx-card {
      border: 1px solid var(--sg-hairline);
      border-radius: var(--agy-radius-card);
      padding: 9px 11px;
      background: var(--sg-inset);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .agy-sg-ctx-card.is-compact {
      background: var(--sg-warn-bg);
      border-color: color-mix(in srgb, var(--sg-warn) 32%, transparent);
    }
    .agy-sg-ctx-card.is-handoff {
      background: var(--sg-err-bg);
      border-color: color-mix(in srgb, var(--sg-err) 32%, transparent);
    }
    .agy-sg-ctx-card.is-quiet {
      padding: 7px 10px;
      gap: 4px;
    }
    .agy-sg-ctx-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }
    .agy-sg-ctx-title {
      font-size: 12px;
      font-weight: 600;
      line-height: 1.3;
    }
    .agy-sg-ctx-card.is-compact .agy-sg-ctx-title {
      color: var(--sg-warn);
    }
    .agy-sg-ctx-card.is-handoff .agy-sg-ctx-title {
      color: var(--sg-err);
    }
    .agy-sg-ctx-metrics {
      font-size: 11px;
      color: var(--sg-muted);
      font-variant-numeric: tabular-nums;
      line-height: 1.35;
    }
    .agy-sg-ctx-focus {
      font-family: var(--agy-font-mono);
      font-size: 11px;
      color: var(--sg-muted);
      padding: 4px 7px;
      border-radius: 6px;
      background: color-mix(in srgb, var(--sg-surface) 75%, transparent);
      border: 1px solid var(--sg-hairline);
      word-break: break-word;
    }
    .agy-sg-ctx-actions {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
      margin-top: 2px;
    }
    .agy-sg-toast {
      position: fixed;
      z-index: 2147483100;
      bottom: 24px;
      left: 50%;
      transform: translateX(-50%);
      padding: 7px 14px;
      border-radius: var(--agy-radius-pill);
      background: var(--agy-popover);
      color: var(--agy-popover-text);
      border: 1px solid var(--agy-border);
      font-family: var(--agy-font-sans);
      font-size: 12px;
      box-shadow: var(--agy-shadow-popover);
      pointer-events: none;
    }
    .agy-sg-kpis {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 6px;
    }
    .agy-sg-kpi {
      padding: 8px 9px;
      border-radius: 8px;
      background: var(--sg-inset);
      border: 1px solid var(--sg-hairline);
      color: var(--agy-card-text);
    }
    .agy-sg-kpi-val {
      font-size: 16px;
      font-weight: 700;
      line-height: 1.2;
      font-variant-numeric: tabular-nums;
      color: inherit;
    }
    .agy-sg-kpi-lbl {
      font-size: 10.5px;
      color: var(--sg-muted);
      margin-top: 2px;
    }
    .agy-sg-sec-title {
      font-size: 11px;
      font-weight: 600;
      color: var(--sg-muted);
      margin-top: 2px;
    }
    .agy-sg-rank-row {
      width: 100%;
      text-align: left;
      border: 1px solid var(--sg-hairline);
      border-radius: var(--agy-radius-card);
      padding: 8px 10px;
      background: var(--sg-surface);
      color: var(--agy-card-text);
      font-family: inherit;
      display: flex;
      flex-direction: column;
      gap: 5px;
      cursor: pointer;
    }
    @media (hover: hover) {
      .agy-sg-rank-row:hover { border-color: var(--sg-border); background: var(--sg-surface-hover); }
    }
    .agy-sg-bar-track {
      width: 100%;
      height: 4px;
      border-radius: 999px;
      background: var(--sg-inset);
      overflow: hidden;
    }
    .agy-sg-bar-fill {
      height: 100%;
      border-radius: 999px;
      background: var(--sg-accent);
    }
    .agy-sg-bg-toggle {
      width: 100%;
      margin-top: 4px;
      padding: 7px 10px;
      border-radius: 8px;
      border: 1px dashed var(--sg-hairline);
      background: transparent;
      color: var(--sg-muted);
      font-family: inherit;
      font-size: 11.5px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      cursor: pointer;
      text-align: left;
    }
    @media (hover: hover) {
      .agy-sg-bg-toggle:hover {
        background: var(--sg-surface-hover);
        color: var(--sg-text);
        border-color: var(--sg-border);
      }
    }
    .agy-sg-bg-divider {
      font-size: 11px;
      font-weight: 600;
      color: var(--sg-muted);
      padding: 4px 2px 0;
    }
    .agy-sg-card.is-bg {
      background: var(--sg-inset);
      opacity: 0.88;
    }
    .agy-sg-bg-note {
      font-size: 11px;
      color: var(--sg-muted);
      line-height: 1.4;
    }
    @media (prefers-reduced-motion: no-preference) {
      .agy-sg-trigger,
      .agy-sg-tab,
      .agy-sg-icon-btn,
      .agy-sg-btn,
      .agy-sg-card,
      .agy-sg-prompt,
      .agy-sg-filter,
      .agy-sg-check input[type="checkbox"],
      .agy-sg-check input[type="checkbox"]::after {
        transition: background-color 150ms ease-out, border-color 150ms ease-out, color 150ms ease-out, transform 150ms ease-out, filter 150ms ease-out;
      }
    }
  `;
}

/**
 * Mount the composer "Skill" button and floating popover inside Antigravity hub pages.
 */
export function createComposerSkillWidget({
  version = '0.1.0',
  bundleHash = '',
  bridgeCall,
  callBridge
}) {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return {
      version,
      bundleHash,
      status: () => ({ healthy: false, mountedButtons: 0 }),
      resolveBridge: () => {},
      dispose: () => {}
    };
  }

  let disposed = false;
  const pendingBridge = new Map();
  let reqSeq = 0;

  const callHost = (action, params = {}, timeoutMs = 35000) => {
    if (disposed) {
      return Promise.reject(new Error('Disposed'));
    }
    if (typeof callBridge === 'function') {
      return Promise.resolve(callBridge(action, params, timeoutMs));
    }
    if (typeof bridgeCall !== 'function') {
      return Promise.reject(new Error('Bridge unavailable'));
    }
    const id = `sg-${++reqSeq}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pendingBridge.delete(id);
        reject(new Error('请求超时'));
      }, timeoutMs);
      pendingBridge.set(id, { resolve, reject, timer });
      try {
        bridgeCall(JSON.stringify({ id, action, params }));
      } catch (err) {
        clearTimeout(timer);
        pendingBridge.delete(id);
        reject(err);
      }
    });
  };

  const resolveBridge = (id, result) => {
    const entry = pendingBridge.get(id);
    if (!entry) return;
    clearTimeout(entry.timer);
    pendingBridge.delete(id);
    entry.resolve(result);
  };

  const state = {
    open: false,
    activeTab: 'predict',
    subView: null,
    activeCard: null,
    activeTrigger: null,
    conversationId: extractConversationIdFromPath(location.pathname),
    skills: [],
    pendingEnabled: 0,
    guidesGenerating: false,
    guidesGenError: '',
    sourceFilter: 'all',
    sortByUsage: false,
    showBackgroundSkills: false,
    query: '',
    usageStats: null,
    usageLoading: false,
    usageError: '',
    usageRange: 'all',
    usageScope: 'all',
    predictStatus: null,
    predictSettings: null,
    predictResult: null,
    predictLoading: false,
    predictError: '',
    clearApiKeyFlag: false,
    lastAutoSig: '',
    lastAutoAt: 0,
    contextStatus: null,
    contextAdvice: null,
    contextLoading: false,
    contextError: '',
    contextDismissedSig: '',
    lastContextAutoSig: '',
    lastContextAutoAt: 0,
    handoffLoading: false,
    handoffError: '',
    handoffErrorStage: '',
    handoffCreating: false,
    handoffDraft: null
  };

  const formatRelTime = iso => {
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
  };

  let usageReqSeq = 0;
  let skillsReqSeq = 0;
  let predictReqSeq = 0;
  let guidesReqSeq = 0;
  let contextReqSeq = 0;
  let handoffDraftSeq = 0;
  let handoffCreateSeq = 0;
  let pollTick = 0;
  const mountedWraps = new Set();

  const loadUsageStats = async (force = false, { resetScroll = false } = {}) => {
    const seq = ++usageReqSeq;
    const reqCid = state.conversationId;
    state.usageLoading = true;
    state.usageError = '';
    if (state.open && state.activeTab === 'usage' && !state.subView) renderPopover({ resetScroll });
    try {
      const res = await callHost('usage.stats', {
        conversationId: reqCid,
        range: state.usageRange,
        scope: state.usageScope,
        force
      });
      if (disposed || seq !== usageReqSeq || reqCid !== state.conversationId) return;
      if (!res?.ok) {
        state.usageError = res?.error || '统计加载失败';
      } else {
        state.usageStats = res;
      }
    } catch (err) {
      if (disposed || seq !== usageReqSeq || reqCid !== state.conversationId) return;
      state.usageError = err?.message || '统计加载失败';
    } finally {
      if (!disposed && seq === usageReqSeq) {
        state.usageLoading = false;
        if (state.open && state.activeTab === 'usage' && !state.subView) renderPopover();
      }
    }
  };

  let styleEl = document.getElementById?.(WIDGET_STYLE_ID) || null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = WIDGET_STYLE_ID;
    styleEl.textContent = buildWidgetCss();
    document.head?.appendChild?.(styleEl);
  }

  let popoverEl = null;
  let lastRenderedViewKey = '';

  const showToast = msg => {
    const toast = createAgyEl('div', { cls: 'agy-sg-toast', text: msg });
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 1800);
  };

  const copyText = async text => {
    if (await copyAgyText(text, document)) {
      showToast('已复制到剪贴板');
      return true;
    }
    return false;
  };

  const applyPromptToComposer = async text => {
    const card = state.activeCard;
    if (card && insertTextIntoComposer(card, text, document)) {
      closePopover();
      return;
    }
    await copyText(text);
  };

  const applyCompactToComposer = async text => {
    const card = state.activeCard;
    const editor = card?.querySelector?.(
      '[data-lexical-editor="true"], [data-testid="agent-input-box"] [contenteditable="true"], [contenteditable="true"]'
    );
    if (editor && String(editor.textContent || '').trim()) {
      const copied = await copyText(text);
      showToast(copied ? '输入框已有草稿，已复制 /compact 命令（请清空后发送）' : `输入框已有草稿，请清空后手动输入 ${text}`);
      return;
    }
    await applyPromptToComposer(text);
  };

  const isContextAdviceStale = (advice = state.contextAdvice) => {
    if (!advice) return false;
    const statusSig = state.contextStatus?.transcriptSignature || '';
    if (statusSig && advice.transcriptSignature && advice.transcriptSignature !== statusSig) {
      return true;
    }
    return Boolean(state.contextStatus?.stale && state.contextStatus?.cachedAdvice?.transcriptSignature === advice.transcriptSignature);
  };

  const hasActiveContextAction = () => {
    const advice = state.contextAdvice;
    if (!advice || !advice.shouldSurface || isContextAdviceStale(advice)) return false;
    if (advice.action !== 'compact' && advice.action !== 'handoff') return false;
    if (advice.transcriptSignature && advice.transcriptSignature === state.contextDismissedSig) return false;
    return true;
  };

  const updateTriggerDots = () => {
    const hasPred = Boolean(state.predictResult?.predictions?.length);
    const hasCtxWarn = hasActiveContextAction();
    const title = hasCtxWarn
      ? (state.contextAdvice?.action === 'handoff'
          ? 'Skill Copilot · 建议新开窗口交接任务'
          : 'Skill Copilot · 建议 /compact 压缩上下文')
      : 'Skill Copilot · 预测下一步与中文说明';
    for (const btn of document.querySelectorAll('.agy-sg-trigger')) {
      btn.classList.toggle('has-pred', hasPred);
      btn.classList.toggle('has-ctx-warn', hasCtxWarn);
      btn.title = title;
      btn.setAttribute('aria-expanded', state.open && btn === state.activeTrigger ? 'true' : 'false');
    }
  };

  const positionPopover = () => {
    if (!popoverEl || !state.open) return;
    const anchor = state.activeCard || state.activeTrigger;
    if (!anchor || !anchor.isConnected) return;
    const rect = anchor.getBoundingClientRect();
    const popWidth = Math.min(460, window.innerWidth - 24);
    let left = rect.left;
    if (left + popWidth > window.innerWidth - 12) {
      left = window.innerWidth - popWidth - 12;
    }
    if (left < 12) left = 12;
    const bottomOffset = Math.max(12, window.innerHeight - rect.top + 8);
    popoverEl.style.left = `${Math.round(left)}px`;
    popoverEl.style.bottom = `${Math.round(bottomOffset)}px`;
    popoverEl.style.maxHeight = `${Math.max(240, Math.min(540, rect.top - 24))}px`;
  };

  const closePopover = () => {
    state.open = false;
    state.subView = null;
    lastRenderedViewKey = '';
    if (popoverEl) {
      popoverEl.remove();
      popoverEl = null;
    }
    updateTriggerDots();
  };

  const formatChannelPill = settings => {
    if (!settings) return '内置 flash_lite';
    if (settings.effectiveChannel === 'antigravity') return `内置 ${settings.effectiveModel || 'flash_lite'}`;
    if (settings.effectiveChannel === 'gemini') return `Gemini · ${settings.effectiveModel || 'flash-lite'}`;
    if (settings.effectiveChannel === 'openai') return `OpenAI · ${settings.effectiveModel || 'model'}`;
    return '未配置模型';
  };

  const resetConversationState = nextCid => {
    state.conversationId = nextCid;
    state.predictResult = null;
    state.predictStatus = null;
    state.predictLoading = false;
    state.predictError = '';
    state.lastAutoSig = '';
    state.lastAutoAt = 0;
    state.skills = [];
    state.pendingEnabled = 0;
    state.showBackgroundSkills = false;
    state.guidesGenerating = false;
    state.guidesGenError = '';
    state.usageStats = null;
    state.usageError = '';
    state.usageLoading = false;
    state.contextStatus = null;
    state.contextAdvice = null;
    state.contextLoading = false;
    state.contextError = '';
    state.contextDismissedSig = '';
    state.lastContextAutoSig = '';
    state.lastContextAutoAt = 0;
    state.handoffLoading = false;
    state.handoffError = '';
    state.handoffErrorStage = '';
    state.handoffCreating = false;
    state.handoffDraft = null;
    usageReqSeq += 1;
    skillsReqSeq += 1;
    predictReqSeq += 1;
    guidesReqSeq += 1;
    contextReqSeq += 1;
    handoffDraftSeq += 1;
    handoffCreateSeq += 1;
  };

  const isInternalSkill = item => Boolean(item && item.internalOnly);

  const isBackgroundSkill = item => Boolean(
    item && (item.copilotRole === 'background' || item.triggerMode === 'auto')
  );

  const getVisibleSkills = () => state.skills.filter(it => !isInternalSkill(it));

  const getActionSkills = () => getVisibleSkills().filter(it => !isBackgroundSkill(it));

  const updatePopoverChrome = () => {
    if (!popoverEl || !state.open) return;
    const tabSkills = popoverEl.querySelector?.('[data-sg-tab="skills"]');
    if (tabSkills) tabSkills.textContent = `Skill (${getActionSkills().length})`;
  };

  const syncPredictAutoCheckbox = () => {
    const chk = popoverEl?.querySelector?.('[data-sg-auto-predict="true"]');
    if (chk) chk.checked = Boolean(state.predictSettings?.autoPredict);
  };

  const formatBusyStaleLabel = reason => {
    if (reason === 'subagent_conversation') return '子代理会话';
    if (reason === 'subagents_running' || reason === 'subagent_wakeup_pending') return '子代理运行中';
    if (reason === 'background_tasks_running') return '后台任务运行中';
    if (reason === 'running' || reason === 'turn_incomplete' || reason === 'settling') return '对话进行中';
    return '对话已推进';
  };

  const getPredictViewSignature = () => {
    const stale = Boolean(state.predictStatus?.stale);
    const res = state.predictResult;
    const predictions = Array.isArray(res?.predictions)
      ? res.predictions.map(p => ({
          name: p.name || '',
          displayTitle: p.displayTitle || '',
          slashCommand: p.slashCommand || '',
          confidence: p.confidence || '',
          reason: p.reason || '',
          prompt: p.prompt || ''
        }))
      : null;
    const ctxAdvice = state.contextAdvice;
    const ctxMetrics = state.contextStatus?.gate?.metrics || ctxAdvice?.metrics || null;
    return JSON.stringify({
      cid: state.conversationId,
      loading: state.predictLoading,
      error: state.predictError,
      channel: formatChannelPill(state.predictSettings),
      autoPredict: Boolean(state.predictSettings?.autoPredict),
      autoContextAdvice: Boolean(state.predictSettings?.autoContextAdvice),
      stale,
      busyLabel: stale ? formatBusyStaleLabel(state.predictStatus?.busyReason) : '',
      isSubagent: Boolean(state.predictStatus?.isSubagentConversation),
      stage: res?.stage || '',
      predictions,
      ctxLoading: state.contextLoading,
      ctxError: state.contextError,
      ctxDismissed: state.contextDismissedSig,
      ctxStale: isContextAdviceStale(ctxAdvice),
      ctxMetrics: ctxMetrics
        ? `${ctxMetrics.formattedTokens || ''}:${ctxMetrics.userTurns || 0}:${ctxMetrics.medianTtftMs || 0}:${ctxMetrics.cacheHitRatio || 0}:${ctxMetrics.toolNoiseRatio || 0}:${ctxMetrics.imageCount || 0}:${ctxMetrics.compactCount || 0}:${ctxMetrics.modelTier || ''}`
        : '',
      ctxAdvice: ctxAdvice ? {
        action: ctxAdvice.action,
        timing: ctxAdvice.timing,
        confidence: ctxAdvice.confidence,
        reason: ctxAdvice.reason,
        compactFocus: ctxAdvice.compactFocus,
        sig: ctxAdvice.transcriptSignature
      } : null
    });
  };

  const getSkillsViewSignature = () => JSON.stringify({
    pendingEnabled: state.pendingEnabled,
    showBackgroundSkills: state.showBackgroundSkills,
    skills: state.skills
  });

  const loadSkills = async (force = false) => {
    const seq = ++skillsReqSeq;
    const reqCid = state.conversationId;
    try {
      const res = await callHost('skills.list', {
        conversationId: reqCid,
        refresh: force
      });
      if (disposed || seq !== skillsReqSeq || reqCid !== state.conversationId) return;
      if (res?.ok) {
        const prevSig = getSkillsViewSignature();
        state.skills = Array.isArray(res.items) ? res.items : [];
        state.pendingEnabled = Number(res.stats?.pendingEnabled || 0);
        if (state.open) {
          if (state.activeTab === 'skills' && !state.subView) {
            if (getSkillsViewSignature() !== prevSig) renderPopover();
          } else {
            updatePopoverChrome();
          }
        }
      }
    } catch {}
  };

  const runPrediction = async (force = true, { auto = false } = {}) => {
    if (state.predictLoading) return;
    const cid = state.conversationId;
    if (!cid) return;
    const seq = ++predictReqSeq;
    state.predictLoading = true;
    state.predictError = '';
    if (state.open && state.activeTab === 'predict' && !state.subView) renderPopover();
    try {
      const res = await callHost('predict.run', {
        conversationId: cid,
        force,
        auto: Boolean(auto)
      }, 40000);
      if (disposed || seq !== predictReqSeq || cid !== state.conversationId) return;
      if (res?.ok && res.skipped) {
        state.lastAutoSig = '';
        state.lastAutoAt = 0;
        return;
      }
      if (res?.ok && res.prediction) {
        state.predictResult = res.prediction;
        state.lastAutoSig = res.prediction.transcriptSignature || state.lastAutoSig;
        if (state.predictStatus) state.predictStatus.stale = false;
      } else {
        state.predictError = res?.error || '预测失败';
      }
    } catch (err) {
      if (disposed || seq !== predictReqSeq || cid !== state.conversationId) return;
      state.predictError = err?.message || '预测失败';
    } finally {
      if (!disposed && seq === predictReqSeq) {
        state.predictLoading = false;
        updateTriggerDots();
        if (state.open && state.activeTab === 'predict' && !state.subView) renderPopover();
      }
    }
  };

  const navigateToConversation = newId => {
    if (!newId) return;
    const safeSelectorId = String(newId).replace(/["\\]/g, '\\$&');
    const sidebarLink = document.querySelector?.(`a[href="/c/${safeSelectorId}"]`);
    if (sidebarLink && typeof sidebarLink.click === 'function') {
      sidebarLink.click();
      return;
    }
    const targetUrl = `/c/${encodeURIComponent(newId)}`;
    if (typeof window?.location?.assign === 'function') {
      window.location.assign(targetUrl);
    } else if (window?.location) {
      window.location.href = targetUrl;
    }
  };

  const runContextEvaluate = async (force = true, { auto = false } = {}) => {
    if (state.contextLoading) return;
    const cid = state.conversationId;
    if (!cid) return;
    const seq = ++contextReqSeq;
    state.contextLoading = true;
    state.contextError = '';
    if (force) state.contextDismissedSig = '';
    if (state.open && state.activeTab === 'predict' && !state.subView) renderPopover();
    try {
      const res = await callHost('context.evaluate', {
        conversationId: cid,
        force: Boolean(force),
        auto: Boolean(auto)
      }, 40000);
      if (disposed || seq !== contextReqSeq || cid !== state.conversationId) return;
      if (res?.ok && res.skipped) {
        if (auto) {
          state.lastContextAutoSig = '';
          state.lastContextAutoAt = 0;
        }
        return;
      }
      if (res?.ok && res.advice) {
        state.contextAdvice = res.advice;
        state.lastContextAutoSig = res.advice.transcriptSignature || state.lastContextAutoSig;
      } else {
        state.contextError = res?.error || '上下文评估失败';
      }
    } catch (err) {
      if (disposed || seq !== contextReqSeq || cid !== state.conversationId) return;
      state.contextError = err?.message || '上下文评估失败';
    } finally {
      if (!disposed && seq === contextReqSeq) {
        state.contextLoading = false;
        updateTriggerDots();
        if (state.open && state.activeTab === 'predict' && !state.subView) renderPopover();
      }
    }
  };

  const syncHandoffStaleBanner = () => {
    if (!state.open || state.subView !== 'handoff' || !popoverEl || !state.handoffDraft) return;
    const body = popoverEl.querySelector?.('.agy-sg-pop-body');
    if (!body) return;
    const currentSig = state.contextStatus?.transcriptSignature || state.contextAdvice?.transcriptSignature || '';
    const isStale = Boolean(
      state.handoffDraft.transcriptSignature &&
      currentSig &&
      state.handoffDraft.transcriptSignature !== currentSig
    );
    const existing = body.querySelector?.('[data-sg-handoff-stale="true"]') || null;
    if (isStale && !existing) {
      const staleBanner = document.createElement('div');
      staleBanner.className = 'agy-sg-banner';
      staleBanner.setAttribute('data-sg-handoff-stale', 'true');
      staleBanner.textContent = '原对话已推进，当前交接内容可能已过期，可点击右上角「重新生成」更新。';
      const firstBar = body.querySelector?.('.agy-sg-bar');
      const anchor = firstBar ? firstBar.nextSibling : body.firstChild;
      body.insertBefore(staleBanner, anchor || null);
    } else if (!isStale && existing) {
      existing.remove();
    }
  };

  const syncContextStatus = async (allowAutoTrigger = false) => {
    const cid = state.conversationId;
    if (!cid) return;
    try {
      const res = await callHost('context.status', { conversationId: cid });
      if (disposed || !res?.ok || cid !== state.conversationId) return;
      const prevSig = getPredictViewSignature();
      state.contextStatus = res;
      if (res.cachedAdvice && (!state.contextAdvice || !state.contextAdvice.updatedAt || res.cachedAdvice.updatedAt >= state.contextAdvice.updatedAt)) {
        state.contextAdvice = res.cachedAdvice;
      }
      updateTriggerDots();
      if (state.open && state.activeTab === 'predict' && !state.subView) {
        if (getPredictViewSignature() !== prevSig) renderPopover();
      } else if (state.open && state.subView === 'handoff') {
        syncHandoffStaleBanner();
      }
      if (
        allowAutoTrigger &&
        res.autoContextAdvice === true &&
        res.hasTranscript &&
        res.readyForAutoEvaluate &&
        res.gate?.shouldAutoEvaluate &&
        !state.contextLoading &&
        res.transcriptSignature &&
        res.transcriptSignature !== state.lastContextAutoSig &&
        Date.now() - state.lastContextAutoAt >= 20000
      ) {
        state.lastContextAutoSig = res.transcriptSignature;
        state.lastContextAutoAt = Date.now();
        void runContextEvaluate(false, { auto: true });
      }
    } catch {}
  };

  const openHandoffDraft = async (regenerate = false) => {
    const cid = state.conversationId;
    if (!cid) return;
    state.subView = 'handoff';
    state.handoffError = '';
    state.handoffErrorStage = '';
    const currentSig = state.contextStatus?.transcriptSignature || state.contextAdvice?.transcriptSignature || '';
    const existing = state.handoffDraft;
    const sameConv = Boolean(existing && existing.sourceConversationId === cid);
    const isFresh = sameConv && (!currentSig || existing.transcriptSignature === currentSig);
    if (!regenerate && (isFresh || (sameConv && existing.dirty) || state.handoffCreating)) {
      renderPopover({ resetScroll: true });
      return;
    }
    const seq = ++handoffDraftSeq;
    state.handoffLoading = true;
    renderPopover({ resetScroll: true });
    try {
      const res = await callHost('context.handoff.draft', { conversationId: cid }, 45000);
      if (disposed || seq !== handoffDraftSeq || cid !== state.conversationId) return;
      if (res?.ok && res.draft) {
        state.handoffDraft = {
          ...res.draft,
          model: state.handoffDraft?.model || '',
          dirty: false
        };
      } else {
        state.handoffError = res?.error || '生成交接摘要失败';
        state.handoffErrorStage = 'draft';
      }
    } catch (err) {
      if (disposed || seq !== handoffDraftSeq || cid !== state.conversationId) return;
      state.handoffError = err?.message || '生成交接摘要失败';
      state.handoffErrorStage = 'draft';
    } finally {
      if (!disposed && seq === handoffDraftSeq) {
        state.handoffLoading = false;
        if (state.open && state.subView === 'handoff') renderPopover();
      }
    }
  };

  const submitHandoffCreate = async () => {
    if (state.handoffCreating) return;
    const draft = state.handoffDraft;
    const prompt = String(draft?.prompt || '').trim();
    if (!prompt) {
      state.handoffError = '交接 Prompt 不能为空';
      state.handoffErrorStage = 'create';
      if (state.open && state.subView === 'handoff') renderPopover();
      return;
    }
    const seq = ++handoffCreateSeq;
    const cid = state.conversationId;
    state.handoffCreating = true;
    state.handoffError = '';
    state.handoffErrorStage = '';
    if (state.open && state.subView === 'handoff') renderPopover();
    try {
      const res = await callHost('context.handoff.create', {
        conversationId: cid,
        title: String(draft?.title || '').trim(),
        prompt,
        model: String(draft?.model || '').trim(),
        expectedProjectId: String(draft?.projectId || '').trim()
      }, 25000);
      if (disposed || seq !== handoffCreateSeq) return;
      if (res?.ok && res.conversationId) {
        const liveCid = extractConversationIdFromPath(location.pathname);
        if (cid !== state.conversationId || (liveCid && liveCid !== cid)) {
          return;
        }
        showToast('已创建新会话，正在跳转…');
        closePopover();
        navigateToConversation(res.conversationId);
      } else {
        state.handoffError = res?.error || '创建新会话失败';
        state.handoffErrorStage = 'create';
      }
    } catch (err) {
      if (disposed || seq !== handoffCreateSeq) return;
      state.handoffError = err?.message || '创建新会话失败';
      state.handoffErrorStage = 'create';
    } finally {
      if (!disposed && seq === handoffCreateSeq) {
        state.handoffCreating = false;
        if (state.open && state.subView === 'handoff') renderPopover();
      }
    }
  };

  const syncPredictStatus = async (allowAutoTrigger = false) => {
    const cid = state.conversationId;
    if (!cid) return;
    try {
      const res = await callHost('predict.status', { conversationId: cid });
      if (disposed || !res?.ok || cid !== state.conversationId) return;
      const prevSig = getPredictViewSignature();
      state.predictStatus = res;
      state.predictSettings = res.settings || state.predictSettings;
      if (res.cachedPrediction && (!state.predictResult || !state.predictResult.updatedAt || res.cachedPrediction.updatedAt >= state.predictResult.updatedAt)) {
        state.predictResult = res.cachedPrediction;
      }
      updateTriggerDots();
      if (state.open && state.activeTab === 'predict' && !state.subView) {
        if (getPredictViewSignature() !== prevSig) renderPopover();
        else syncPredictAutoCheckbox();
      }
      if (!state.contextStatus && state.predictSettings?.autoContextAdvice === true) {
        void syncContextStatus(false);
      }
      const ready = typeof res.readyForAutoPredict === 'boolean'
        ? res.readyForAutoPredict
        : res.runState === 'RUN_STATE_IDLE';
      if (
        allowAutoTrigger &&
        state.predictSettings?.autoPredict &&
        res.hasTranscript &&
        ready &&
        !state.predictLoading &&
        res.transcriptSignature &&
        res.transcriptSignature !== state.lastAutoSig &&
        (!res.cachedPrediction || res.cachedPrediction.transcriptSignature !== res.transcriptSignature) &&
        Date.now() - state.lastAutoAt >= 15000
      ) {
        state.lastAutoSig = res.transcriptSignature;
        state.lastAutoAt = Date.now();
        void runPrediction(false, { auto: true });
      }
    } catch {}
  };

  const formatContextMetricsLine = metrics => {
    if (!metrics) return '';
    const parts = [];
    if (metrics.formattedTokens) parts.push(metrics.formattedTokens);
    if (metrics.userTurns > 0) parts.push(`${metrics.userTurns} 轮`);
    if (metrics.medianTtftMs >= 1000) parts.push(`首字 ${(metrics.medianTtftMs / 1000).toFixed(1)}s`);
    if (metrics.cacheHitRatio > 0) parts.push(`缓存 ${Math.round(metrics.cacheHitRatio)}%`);
    if (metrics.toolNoiseRatio >= 70 && metrics.largeToolOutputCount >= 3) parts.push(`噪声 ${metrics.toolNoiseRatio}%`);
    if (metrics.imageCount >= 2) parts.push(`图片 ${metrics.imageCount}`);
    if (metrics.compactCount >= 2) parts.push(`已压 ${metrics.compactCount} 次`);
    return parts.join(' · ');
  };

  const renderContextAdvisorCard = body => {
    if (!state.conversationId) return;

    const metrics = state.contextStatus?.gate?.metrics || state.contextAdvice?.metrics || null;
    const metricsLine = formatContextMetricsLine(metrics);
    const advice = state.contextAdvice;
    const isStale = isContextAdviceStale(advice);
    const activeSig = advice?.transcriptSignature || state.contextStatus?.transcriptSignature || '';
    const isDismissed = Boolean(activeSig && activeSig === state.contextDismissedSig);

    if (state.contextLoading && !advice) {
      const card = document.createElement('div');
      card.className = 'agy-sg-ctx-card is-quiet';
      card.setAttribute('data-sg-context-card', 'true');
      card.setAttribute('data-context-action', 'loading');
      const head = document.createElement('div');
      head.className = 'agy-sg-ctx-head';
      const title = document.createElement('span');
      title.className = 'agy-sg-ctx-title';
      title.textContent = '正在评估上下文健康度与切换时机…';
      head.appendChild(title);
      card.appendChild(head);
      if (metricsLine) {
        const mEl = document.createElement('div');
        mEl.className = 'agy-sg-ctx-metrics';
        mEl.textContent = metricsLine;
        card.appendChild(mEl);
      }
      body.appendChild(card);
      return;
    }

    if (state.contextError) {
      const errCard = document.createElement('div');
      errCard.className = 'agy-sg-err';
      errCard.setAttribute('data-sg-context-card', 'true');
      errCard.setAttribute('data-context-action', 'error');
      const msg = document.createElement('span');
      msg.textContent = state.contextError;
      const row = document.createElement('div');
      row.className = 'agy-sg-row';
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'agy-sg-btn';
      retry.setAttribute('data-sg-context-eval', 'true');
      retry.textContent = '重试评估';
      retry.addEventListener('click', () => { void runContextEvaluate(true); });
      row.appendChild(retry);
      errCard.appendChild(msg);
      errCard.appendChild(row);
      body.appendChild(errCard);
      return;
    }

    if (advice && (advice.action === 'compact' || advice.action === 'handoff') && !isDismissed && !isStale) {
      const isHandoff = advice.action === 'handoff';
      const card = document.createElement('div');
      card.className = `agy-sg-ctx-card ${isHandoff ? 'is-handoff' : 'is-compact'}`;
      card.setAttribute('data-sg-context-card', 'true');
      card.setAttribute('data-context-action', advice.action);

      const head = document.createElement('div');
      head.className = 'agy-sg-ctx-head';
      const headLeft = document.createElement('div');
      headLeft.className = 'agy-sg-row';
      const title = document.createElement('span');
      title.className = 'agy-sg-ctx-title';
      title.textContent = isHandoff ? '建议新开窗口交接' : '建议压缩上下文';
      headLeft.appendChild(title);

      const timingTag = document.createElement('span');
      timingTag.className = `agy-sg-tag${advice.timing === 'now' ? ' warn' : ''}`;
      const confPct = Number.isFinite(Number(advice.confidence))
        ? ` · ${Math.round(Number(advice.confidence) * 100)}%`
        : '';
      timingTag.textContent = `${advice.timing === 'now' ? '最佳断点' : '当前步后'}${confPct}`;
      headLeft.appendChild(timingTag);

      const btnDismiss = document.createElement('button');
      btnDismiss.type = 'button';
      btnDismiss.className = 'agy-sg-icon-btn';
      btnDismiss.setAttribute('data-sg-context-dismiss', 'true');
      btnDismiss.setAttribute('aria-label', '暂不处理此上下文建议');
      btnDismiss.title = '忽略本轮建议';
      btnDismiss.textContent = '×';
      btnDismiss.addEventListener('click', () => {
        state.contextDismissedSig = activeSig || '__dismissed__';
        updateTriggerDots();
        renderPopover();
      });

      head.appendChild(headLeft);
      head.appendChild(btnDismiss);
      card.appendChild(head);

      if (metricsLine) {
        const mEl = document.createElement('div');
        mEl.className = 'agy-sg-ctx-metrics';
        mEl.textContent = metricsLine;
        card.appendChild(mEl);
      }

      if (advice.reason) {
        const rEl = document.createElement('div');
        rEl.className = 'agy-sg-reason';
        rEl.textContent = advice.reason;
        card.appendChild(rEl);
      }

      if (!isHandoff && advice.compactFocus) {
        const fEl = document.createElement('div');
        fEl.className = 'agy-sg-ctx-focus';
        fEl.textContent = `/compact ${advice.compactFocus}`;
        card.appendChild(fEl);
      }

      const actions = document.createElement('div');
      actions.className = 'agy-sg-ctx-actions';

      if (isHandoff) {
        const btnHandoff = document.createElement('button');
        btnHandoff.type = 'button';
        btnHandoff.className = 'agy-sg-btn primary';
        btnHandoff.setAttribute('data-sg-context-handoff', 'true');
        btnHandoff.textContent = '生成交接并新开';
        btnHandoff.addEventListener('click', () => { void openHandoffDraft(false); });
        actions.appendChild(btnHandoff);

        const btnCompactAlt = document.createElement('button');
        btnCompactAlt.type = 'button';
        btnCompactAlt.className = 'agy-sg-btn';
        btnCompactAlt.setAttribute('data-sg-context-compact', 'true');
        btnCompactAlt.textContent = '改用 /compact';
        btnCompactAlt.addEventListener('click', () => { void applyCompactToComposer('/compact'); });
        actions.appendChild(btnCompactAlt);
      } else {
        const compactCmd = advice.compactFocus ? `/compact ${advice.compactFocus}` : '/compact';
        const btnCompact = document.createElement('button');
        btnCompact.type = 'button';
        btnCompact.className = 'agy-sg-btn primary';
        btnCompact.setAttribute('data-sg-context-compact', 'true');
        btnCompact.textContent = '填入 /compact';
        btnCompact.addEventListener('click', () => { void applyCompactToComposer(compactCmd); });
        actions.appendChild(btnCompact);

        const btnHandoffAlt = document.createElement('button');
        btnHandoffAlt.type = 'button';
        btnHandoffAlt.className = 'agy-sg-btn';
        btnHandoffAlt.setAttribute('data-sg-context-handoff', 'true');
        btnHandoffAlt.textContent = '新开交接…';
        btnHandoffAlt.addEventListener('click', () => { void openHandoffDraft(false); });
        actions.appendChild(btnHandoffAlt);
      }

      const btnReEval = document.createElement('button');
      btnReEval.type = 'button';
      btnReEval.className = 'agy-sg-btn ghost';
      btnReEval.setAttribute('data-sg-context-eval', 'true');
      btnReEval.disabled = state.contextLoading;
      btnReEval.textContent = state.contextLoading ? '评估中…' : '重评';
      btnReEval.addEventListener('click', () => { void runContextEvaluate(true); });
      actions.appendChild(btnReEval);

      card.appendChild(actions);
      body.appendChild(card);
      return;
    }

    const quietCard = document.createElement('div');
    quietCard.className = 'agy-sg-ctx-card is-quiet';
    quietCard.setAttribute('data-sg-context-card', 'true');
    quietCard.setAttribute('data-context-action', isDismissed ? 'dismissed' : (advice?.action || 'idle'));

    const qHead = document.createElement('div');
    qHead.className = 'agy-sg-ctx-head';
    const qLeft = document.createElement('div');
    qLeft.className = 'agy-sg-row';

    const qTitle = document.createElement('span');
    qTitle.className = 'agy-sg-ctx-title';
    qTitle.textContent = isStale
      ? '上下文已更新'
      : ((!isDismissed && advice?.action === 'keep') ? '上下文健康 · 建议继续' : '上下文健康度');
    qLeft.appendChild(qTitle);

    if (metricsLine) {
      const mPill = document.createElement('span');
      mPill.className = 'agy-sg-pill';
      mPill.textContent = metricsLine;
      qLeft.appendChild(mPill);
    }

    const qRight = document.createElement('div');
    qRight.className = 'agy-sg-row';
    if (state.predictSettings && !state.predictSettings.autoContextAdvice) {
      const btnAutoOn = document.createElement('button');
      btnAutoOn.type = 'button';
      btnAutoOn.className = 'agy-sg-btn ghost';
      btnAutoOn.setAttribute('data-sg-context-enable-auto', 'true');
      btnAutoOn.title = '开启后将在达到阈值且对话空闲时自动评估';
      btnAutoOn.textContent = '开启自动';
      btnAutoOn.addEventListener('click', async () => {
        try {
          const res = await callHost('predict.settings.update', { patch: { autoContextAdvice: true } });
          if (!disposed && res?.ok) {
            state.predictSettings = res.settings;
            void syncContextStatus(true);
            renderPopover();
          }
        } catch {}
      });
      qRight.appendChild(btnAutoOn);
    }
    const btnEval = document.createElement('button');
    btnEval.type = 'button';
    btnEval.className = 'agy-sg-btn ghost';
    btnEval.setAttribute('data-sg-context-eval', 'true');
    btnEval.disabled = state.contextLoading;
    btnEval.textContent = state.contextLoading ? '评估中…' : (advice ? '重评' : '评估');
    btnEval.addEventListener('click', () => { void runContextEvaluate(true); });
    qRight.appendChild(btnEval);

    qHead.appendChild(qLeft);
    qHead.appendChild(qRight);
    quietCard.appendChild(qHead);

    if (!isDismissed && !isStale && advice?.reason) {
      const qReason = document.createElement('div');
      qReason.className = 'agy-sg-ctx-metrics';
      qReason.textContent = advice.reason;
      quietCard.appendChild(qReason);
    }

    body.appendChild(quietCard);
  };

  const renderPredictTab = body => {
    const bar = document.createElement('div');
    bar.className = 'agy-sg-bar';

    const left = document.createElement('div');
    left.className = 'agy-sg-row';
    const pill = document.createElement('span');
    pill.className = 'agy-sg-pill';
    pill.textContent = formatChannelPill(state.predictSettings);
    left.appendChild(pill);

    const right = document.createElement('div');
    right.className = 'agy-sg-row';

    const autoLabel = document.createElement('label');
    autoLabel.className = 'agy-sg-check';
    autoLabel.title = '开启后将在每轮对话结束时自动刷新预测';
    const autoChk = document.createElement('input');
    autoChk.type = 'checkbox';
    autoChk.setAttribute('data-sg-auto-predict', 'true');
    autoChk.checked = Boolean(state.predictSettings?.autoPredict);
    autoChk.addEventListener('change', async () => {
      const nextVal = autoChk.checked;
      try {
        const res = await callHost('predict.settings.update', { patch: { autoPredict: nextVal } });
        if (disposed) return;
        if (res?.ok) {
          state.predictSettings = res.settings;
          syncPredictAutoCheckbox();
          if (nextVal) void syncPredictStatus(true);
          return;
        }
      } catch {}
      if (!disposed) {
        syncPredictAutoCheckbox();
      }
    });
    autoLabel.appendChild(autoChk);
    autoLabel.appendChild(document.createTextNode('自动'));
    right.appendChild(autoLabel);

    const btnSet = document.createElement('button');
    btnSet.type = 'button';
    btnSet.className = 'agy-sg-btn ghost';
    btnSet.textContent = '设置';
    btnSet.addEventListener('click', () => {
      state.subView = 'settings';
      state.clearApiKeyFlag = false;
      renderPopover();
    });
    right.appendChild(btnSet);

    const btnRun = document.createElement('button');
    btnRun.type = 'button';
    btnRun.className = 'agy-sg-btn primary';
    btnRun.disabled = state.predictLoading || !state.conversationId;
    btnRun.textContent = state.predictLoading ? '预测中…' : '预测下一步';
    btnRun.addEventListener('click', () => { void runPrediction(true); });
    right.appendChild(btnRun);

    bar.appendChild(left);
    bar.appendChild(right);
    body.appendChild(bar);

    renderContextAdvisorCard(body);

    if (state.predictLoading && !state.predictResult) {
      const el = document.createElement('div');
      el.className = 'agy-sg-empty';
      el.textContent = '正在分析当前对话上下文与可用 Skill…';
      body.appendChild(el);
      return;
    }

    if (state.predictError) {
      const err = document.createElement('div');
      err.className = 'agy-sg-err';
      const errText = document.createElement('span');
      errText.textContent = state.predictError;
      const errActions = document.createElement('div');
      body.appendChild(createAgyEl('div', { cls: 'agy-sg-err' },
        createAgyEl('span', { text: state.predictError }),
        createAgyEl('div', { cls: 'agy-sg-row' },
          createAgyEl('button', { type: 'button', cls: 'agy-sg-btn', text: '重试', on: { click: () => { void runPrediction(true); } } }),
          createAgyEl('button', {
            type: 'button',
            cls: 'agy-sg-btn',
            text: '模型设置',
            on: {
              click: () => {
                state.subView = 'settings';
                state.clearApiKeyFlag = false;
                renderPopover();
              }
            }
          })
        )
      ));
      return;
    }

    const res = state.predictResult;
    if (!res) {
      body.appendChild(createAgyEl('div', {
        cls: 'agy-sg-empty',
        text: state.conversationId
          ? (state.predictStatus?.isSubagentConversation
            ? '当前为子代理会话，自动预测仅对主对话生效（仍可手动点击预测）。'
            : '点击「预测下一步」，根据当前对话进度推荐接下来最适合用的 Skill，点击话术直接填入输入框。')
          : '进入一个对话后，可预测当前对话下一步最适合用的 Skill。'
      }));
      return;
    }

    const preds = Array.isArray(res.predictions) ? res.predictions : [];
    body.appendChild(createAgyEl('div', { cls: 'agy-sg-row' },
      createAgyEl('span', {
        cls: 'agy-sg-empty',
        style: { padding: '0' },
        text: res.stage ? `当前阶段：${res.stage}` : (preds.length ? '已生成下一步建议' : '已完成下一步分析')
      }),
      state.predictStatus?.stale
        ? createAgyEl('span', { cls: 'agy-sg-tag warn', text: formatBusyStaleLabel(state.predictStatus?.busyReason) })
        : null
    ));

    if (!preds.length) {
      body.appendChild(createAgyEl('div', { cls: 'agy-sg-empty', text: '当前对话阶段暂无需推荐特定 Skill。' }));
      return;
    }

    for (const p of preds) {
      body.appendChild(createAgyEl('div', { cls: 'agy-sg-card' },
        createAgyEl('div', { cls: 'agy-sg-card-head' },
          createAgyEl('div', null,
            createAgyEl('div', { cls: 'agy-sg-card-title', text: p.displayTitle || p.name }),
            createAgyEl('div', { cls: 'agy-sg-card-sub', text: p.slashCommand || p.name })
          ),
          createAgyEl('span', {
            cls: `agy-sg-tag${p.confidence === 'high' ? ' high' : ''}`,
            text: p.confidence === 'high' ? '强推' : '备选'
          })
        ),
        createAgyEl('div', { cls: 'agy-sg-reason', text: p.reason }),
        createAgyEl('button', {
          type: 'button',
          cls: 'agy-sg-prompt',
          on: { click: () => { void applyPromptToComposer(p.prompt); } }
        },
          createAgyEl('span', { text: p.prompt }),
          createAgyEl('span', { cls: 'agy-sg-prompt-hint', text: '填入 ↵' })
        )
      ));
    }
  };

  const runGuidesTranslation = async () => {
    if (state.guidesGenerating) return;
    const seq = ++guidesReqSeq;
    const reqCid = state.conversationId;
    state.guidesGenerating = true;
    state.guidesGenError = '';
    if (state.open) {
      if (state.activeTab === 'skills' && !state.subView) renderPopover();
      else updatePopoverChrome();
    }
    try {
      for (let round = 0; round < 20; round += 1) {
        const res = await callHost('guides.generate', {
          conversationId: reqCid,
          limit: 6
        }, 55000);
        if (disposed || seq !== guidesReqSeq || reqCid !== state.conversationId) return;
        if (!res?.ok) {
          state.guidesGenError = res?.error || '翻译失败';
          break;
        }
        state.skills = Array.isArray(res.items) ? res.items : state.skills;
        state.pendingEnabled = Number(res.stats?.pendingEnabled || 0);
        if (state.open) {
          if (state.activeTab === 'skills' && !state.subView) renderPopover();
          else updatePopoverChrome();
        }
        if (!res.remainingPending || res.generatedCount === 0) break;
      }
    } catch (err) {
      if (disposed || seq !== guidesReqSeq || reqCid !== state.conversationId) return;
      state.guidesGenError = err?.message || '翻译失败';
    } finally {
      if (!disposed && seq === guidesReqSeq && reqCid === state.conversationId) {
        state.guidesGenerating = false;
        if (state.open) {
          if (state.activeTab === 'skills' && !state.subView) renderPopover();
          else updatePopoverChrome();
        }
      }
    }
  };

  const makeField = (labelText, inputEl) => createAgyEl('div', { cls: 'agy-sg-field' },
    createAgyEl('label', { text: labelText }),
    inputEl
  );

  const makeSelect = (options, value, attrs = null, onChange = null) => {
    const sel = createAgyEl('select', { attrs, on: onChange ? { change: onChange } : null },
      options.map(([val, txt]) => createAgyEl('option', { value: val, text: txt }))
    );
    sel.value = value;
    return sel;
  };

  const buildSkillsBanner = () => {
    if (!(state.pendingEnabled > 0 || state.guidesGenerating || state.guidesGenError)) {
      return null;
    }
    return createAgyEl('div', { cls: `agy-sg-banner${state.guidesGenError ? ' is-err' : ''}` },
      createAgyEl('span', {
        text: state.guidesGenError
          ? `${state.guidesGenError}（可重试或检查模型设置）`
          : (state.guidesGenerating
            ? `正在调用内置模型翻译… 剩余 ${state.pendingEnabled} 个`
            : `还有 ${state.pendingEnabled} 个 Skill 尚无中文说明`)
      }),
      createAgyEl('button', {
        type: 'button',
        cls: 'agy-sg-btn primary',
        disabled: state.guidesGenerating,
        text: state.guidesGenerating ? '翻译中…' : (state.guidesGenError ? '重试翻译' : 'AI 翻译为中文'),
        on: { click: () => { void runGuidesTranslation(); } }
      })
    );
  };

  const renderSkillsPills = pills => {
    pills.textContent = '';
    const sources = ['all', 'workspace', 'global', 'plugin', 'builtin'].filter(
      s => s === 'all' || getVisibleSkills().some(it => it.source === s)
    );
    for (const src of sources) {
      pills.appendChild(createAgyEl('button', {
        type: 'button',
        cls: `agy-sg-filter${state.sourceFilter === src ? ' active' : ''}`,
        text: SOURCE_LABELS[src] || src,
        on: { click: () => { state.sourceFilter = src; renderPopover({ resetScroll: true }); } }
      }));
    }
    pills.appendChild(createAgyEl('button', {
      type: 'button',
      cls: `agy-sg-filter${state.sortByUsage ? ' active' : ''}`,
      text: '按常用',
      on: { click: () => { state.sortByUsage = !state.sortByUsage; renderPopover({ resetScroll: true }); } }
    }));
  };

  const renderSkillsTab = body => {
    const genBar = buildSkillsBanner();
    if (genBar) body.appendChild(genBar);

    let listWrap;
    let btnSearchClear;
    const search = createAgyEl('input', {
      type: 'text',
      cls: 'agy-sg-search',
      placeholder: '搜当前对话可用 Skill（名称、功能或场景）',
      value: state.query,
      on: {
        input: () => {
          state.query = search.value;
          btnSearchClear.classList.toggle('visible', Boolean(state.query));
          renderSkillsList(listWrap);
        }
      }
    });
    btnSearchClear = createAgyEl('button', {
      type: 'button',
      cls: `agy-sg-search-clear${state.query ? ' visible' : ''}`,
      title: '清空搜索词',
      attrs: { 'aria-label': '清空搜索词' },
      html: '<span aria-hidden="true">×</span>',
      on: {
        click: () => {
          state.query = '';
          search.value = '';
          btnSearchClear.classList.remove('visible');
          renderSkillsList(listWrap);
          search.focus();
        }
      }
    });
    body.appendChild(createAgyEl('div', { cls: 'agy-sg-search-wrap' },
      createAgyEl('span', {
        cls: 'agy-sg-search-ico',
        attrs: { 'aria-hidden': 'true' },
        html: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none"><circle cx="7" cy="7" r="4.5" stroke="currentColor" stroke-width="1.5"/><path d="M10.5 10.5L13.5 13.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>'
      }),
      search,
      btnSearchClear
    ));

    const pills = createAgyEl('div', { cls: 'agy-sg-pills' });
    renderSkillsPills(pills);
    body.appendChild(pills);

    listWrap = createAgyEl('div', {
      attrs: { 'data-sg-skills-list': 'true' },
      style: { display: 'flex', flexDirection: 'column', gap: '7px' }
    });
    renderSkillsList(listWrap);
    body.appendChild(listWrap);
  };

  const buildSkillCard = (item, { isBackground = false } = {}) => {
    const scopeSub = item.source === 'workspace' ? item.workspaceName : item.pluginName;
    const cmd = item.slashCommand || item.name;
    const firstPrompt = (item.displayPrompts && item.displayPrompts[0]) || cmd;
    const tagList = [
      SOURCE_LABELS[item.source] || item.source,
      isBackground ? '自动生效' : null,
      item.usageCount > 0 ? `用过 ${item.usageCount} 次` : null,
      item.overriddenSources?.length ? '覆盖同名' : null
    ].filter(Boolean);

    return createAgyEl('div', { cls: `agy-sg-card${isBackground ? ' is-bg' : ''}` },
      createAgyEl('div', { cls: 'agy-sg-card-head' },
        createAgyEl('div', null,
          createAgyEl('div', { cls: 'agy-sg-card-title', text: item.displayTitle || item.name }),
          createAgyEl('div', { cls: 'agy-sg-card-sub', text: scopeSub ? `${cmd} · ${scopeSub}` : cmd })
        ),
        createAgyEl('div', { cls: 'agy-sg-row' }, tagList.map(t => createAgyEl('span', { cls: 'agy-sg-tag', text: t })))
      ),
      createAgyEl('div', { cls: 'agy-sg-reason', text: item.displaySummary }),
      (item.triggerMode === 'auto' || !item.slashCommand)
        ? createAgyEl('div', { cls: 'agy-sg-bg-note', text: '由 Agent 按场景自动启用' })
        : createAgyEl('button', {
            type: 'button',
            cls: 'agy-sg-prompt',
            on: { click: () => { void applyPromptToComposer(firstPrompt); } }
          },
            createAgyEl('span', { text: firstPrompt }),
            createAgyEl('span', { cls: 'agy-sg-prompt-hint', text: '填入 ↵' })
          )
    );
  };

  const renderSkillsList = container => {
    container.textContent = '';
    const trimmed = state.query.trim();
    const q = trimmed.toLowerCase();
    const filtered = getVisibleSkills().filter(it => {
      if (state.sourceFilter !== 'all' && it.source !== state.sourceFilter) return false;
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
      const hasFilter = Boolean(trimmed || state.sourceFilter !== 'all');
      container.appendChild(createAgyEl('div', { cls: 'agy-sg-empty' },
        createAgyEl('span', {
          text: trimmed ? `当前对话下没有匹配「${trimmed}」的 Skill。` : '当前对话下没有匹配的可用 Skill。'
        }),
        hasFilter && createAgyEl('button', {
          type: 'button',
          cls: 'agy-sg-btn',
          text: '清空筛选',
          on: { click: () => { state.query = ''; state.sourceFilter = 'all'; renderPopover({ resetScroll: true }); } }
        })
      ));
      return;
    }

    let listItems = filtered;
    if (state.sortByUsage) {
      listItems = filtered.slice().sort((a, b) => {
        const diff = (b.usageCount || 0) - (a.usageCount || 0);
        return diff !== 0 ? diff : (Date.parse(b.lastUsedAt || '') || 0) - (Date.parse(a.lastUsedAt || '') || 0);
      });
    }

    const actionFiltered = [];
    const bgFiltered = [];
    for (const item of listItems) {
      (isBackgroundSkill(item) ? bgFiltered : actionFiltered).push(item);
    }

    for (const item of actionFiltered) {
      container.appendChild(buildSkillCard(item, { isBackground: false }));
    }
    if (!bgFiltered.length) return;

    if (q || !actionFiltered.length) {
      container.appendChild(createAgyEl('div', {
        cls: 'agy-sg-bg-divider',
        text: q
          ? `后台自动生效（${bgFiltered.length}）`
          : `该来源下均为后台自动生效的能力（${bgFiltered.length}）`
      }));
      for (const item of bgFiltered) {
        container.appendChild(buildSkillCard(item, { isBackground: true }));
      }
      return;
    }

    container.appendChild(createAgyEl('button', {
      type: 'button',
      cls: 'agy-sg-bg-toggle',
      attrs: { 'data-sg-bg-toggle': 'true' },
      on: { click: () => { state.showBackgroundSkills = !state.showBackgroundSkills; renderSkillsList(container); } }
    },
      createAgyEl('span', {
        text: state.showBackgroundSkills
          ? `收起 ${bgFiltered.length} 个后台自动生效的能力`
          : `另有 ${bgFiltered.length} 个后台自动生效的能力（无需手动触发）`
      }),
      createAgyEl('span', { text: state.showBackgroundSkills ? '▾' : '▸' })
    ));

    if (state.showBackgroundSkills) {
      container.appendChild(createAgyEl('div', {
        attrs: { 'data-sg-bg-list': 'true' },
        style: { display: 'flex', flexDirection: 'column', gap: '7px' }
      }, bgFiltered.map(item => buildSkillCard(item, { isBackground: true }))));
    }
  };

  const renderSettingsView = body => {
    const s = state.predictSettings || {};
    body.appendChild(createAgyEl('div', { cls: 'agy-sg-bar' },
      createAgyEl('button', {
        type: 'button',
        cls: 'agy-sg-btn',
        text: '← 返回',
        on: { click: () => { state.subView = null; renderPopover(); } }
      }),
      createAgyEl('span', { cls: 'agy-sg-card-title', text: '预测模型设置' })
    ));

    const selProvider = makeSelect([
      ['auto', '自动（有 Key 优先直连，否则用内置模型）'],
      ['antigravity', 'Antigravity 内置轻量模型（免 Key）'],
      ['gemini', 'Gemini API 直连'],
      ['openai', 'OpenAI 兼容 API 直连']
    ], s.provider || 'auto');
    body.appendChild(makeField('模型通道', selProvider));

    const selAgy = makeSelect([
      ['flash_lite', 'flash_lite（最快）'],
      ['flash', 'flash（理解更强）']
    ], s.antigravityModel || 'flash_lite');
    body.appendChild(makeField('Antigravity 内置模型', selAgy));

    const defaultKeyPh = s.hasApiKey ? `已保存：${s.apiKeyMask}（留空保持不变）` : '可选，留空默认使用内置模型';
    const keyInput = createAgyEl('input', { type: 'password', placeholder: defaultKeyPh, style: { flex: '1' } });
    const btnClear = createAgyEl('button', {
      type: 'button',
      cls: 'agy-sg-btn danger',
      text: '清除 Key',
      on: {
        click: () => {
          state.clearApiKeyFlag = !state.clearApiKeyFlag;
          if (state.clearApiKeyFlag) {
            keyInput.value = '';
            keyInput.placeholder = '保存后将清除已存 Key';
            btnClear.textContent = '撤销清除';
          } else {
            keyInput.placeholder = defaultKeyPh;
            btnClear.textContent = '清除 Key';
          }
        }
      }
    });
    body.appendChild(makeField('API Key（可选）', createAgyEl('div', { cls: 'agy-sg-row' }, keyInput, btnClear)));

    const baseInput = createAgyEl('input', { type: 'text', value: s.apiBaseUrl || '', placeholder: '可选，自定义 Base URL' });
    body.appendChild(makeField('Base URL（可选）', baseInput));

    const modelInput = createAgyEl('input', { type: 'text', value: s.apiModel || '', placeholder: '可选，自定义模型名' });
    body.appendChild(makeField('模型名（可选）', modelInput));

    const autoCtxChk = createAgyEl('input', {
      type: 'checkbox',
      checked: Boolean(s.autoContextAdvice),
      attrs: { 'data-sg-auto-context-advice': 'true' }
    });
    body.appendChild(createAgyEl('label', { cls: 'agy-sg-check' },
      autoCtxChk,
      '规则触发时自动评估压缩 / 新开窗口交接'
    ));

    body.appendChild(createAgyEl('div', { cls: 'agy-sg-bar', style: { justifyContent: 'flex-end' } },
      createAgyEl('button', {
        type: 'button',
        cls: 'agy-sg-btn primary',
        text: '保存设置',
        on: {
          click: async () => {
            try {
              const res = await callHost('predict.settings.update', {
                patch: {
                  provider: selProvider.value,
                  antigravityModel: selAgy.value,
                  apiKey: keyInput.value.trim(),
                  clearApiKey: state.clearApiKeyFlag,
                  apiBaseUrl: baseInput.value.trim(),
                  apiModel: modelInput.value.trim(),
                  autoContextAdvice: autoCtxChk.checked
                }
              });
              if (res?.ok) {
                state.predictSettings = res.settings;
                state.subView = null;
                renderPopover();
              }
            } catch {}
          }
        }
      })
    ));
  };

  const renderHandoffView = body => {
    body.appendChild(createAgyEl('div', { cls: 'agy-sg-bar' },
      createAgyEl('div', { cls: 'agy-sg-row' },
        createAgyEl('button', {
          type: 'button',
          cls: 'agy-sg-btn',
          text: '← 返回',
          on: { click: () => { state.subView = null; renderPopover(); } }
        }),
        createAgyEl('span', { cls: 'agy-sg-card-title', text: '新窗口任务交接' })
      ),
      createAgyEl('button', {
        type: 'button',
        cls: 'agy-sg-btn ghost',
        disabled: state.handoffLoading || state.handoffCreating,
        text: state.handoffLoading ? '生成中…' : '重新生成',
        attrs: { 'data-sg-handoff-regen': 'true' },
        on: { click: () => { void openHandoffDraft(true); } }
      })
    ));

    if (state.handoffLoading) {
      body.appendChild(createAgyEl('div', { cls: 'agy-sg-empty', text: '正在提炼关键结论、待办与文件路径，生成交接包…' }));
      return;
    }

    if (state.handoffError) {
      const retryCreate = state.handoffErrorStage === 'create' && state.handoffDraft;
      body.appendChild(createAgyEl('div', { cls: 'agy-sg-err' },
        createAgyEl('span', { text: state.handoffError }),
        createAgyEl('div', { cls: 'agy-sg-row' },
          createAgyEl('button', {
            type: 'button',
            cls: 'agy-sg-btn',
            text: retryCreate ? '重试创建' : '重试',
            attrs: { [retryCreate ? 'data-sg-handoff-retry-create' : 'data-sg-handoff-retry-draft']: 'true' },
            on: { click: () => { void (retryCreate ? submitHandoffCreate() : openHandoffDraft(true)); } }
          })
        )
      ));
      if (!state.handoffDraft) return;
    }

    const draft = state.handoffDraft;
    if (!draft) {
      body.appendChild(createAgyEl('div', { cls: 'agy-sg-empty', text: '点击右上角「重新生成」以构建交接摘要。' }));
      return;
    }

    const currentSig = state.contextStatus?.transcriptSignature || state.contextAdvice?.transcriptSignature || '';
    if (draft.transcriptSignature && currentSig && draft.transcriptSignature !== currentSig) {
      body.appendChild(createAgyEl('div', {
        cls: 'agy-sg-banner',
        attrs: { 'data-sg-handoff-stale': 'true' },
        text: '原对话已推进，当前交接内容可能已过期，可点击右上角「重新生成」更新。'
      }));
    }

    const titleInput = createAgyEl('input', {
      type: 'text',
      value: draft.title || '',
      placeholder: '新会话标题',
      attrs: { 'data-sg-handoff-title': 'true' },
      on: {
        input: () => {
          if (state.handoffDraft) {
            state.handoffDraft.title = titleInput.value;
            state.handoffDraft.dirty = true;
          }
        }
      }
    });
    body.appendChild(makeField('新会话标题', titleInput));

    const modelSel = makeSelect([
      ['', '默认模型'],
      ['pro', 'Pro（复杂推理 / 编码）'],
      ['flash', 'Flash（均衡快速）'],
      ['flash_lite', 'Flash Lite（轻量极速）']
    ], draft.model || '', { 'data-sg-handoff-model': 'true' }, e => {
      if (state.handoffDraft) state.handoffDraft.model = (e.currentTarget || e.target).value;
    });
    body.appendChild(makeField('新窗口模型', modelSel));

    const promptArea = createAgyEl('textarea', {
      value: draft.prompt || '',
      placeholder: '交接开场白…',
      attrs: { 'data-sg-handoff-prompt': 'true' },
      on: {
        input: () => {
          if (state.handoffDraft) {
            state.handoffDraft.prompt = promptArea.value;
            state.handoffDraft.dirty = true;
          }
        }
      }
    });
    body.appendChild(makeField('交接 Prompt（可直接编辑）', promptArea));

    if (draft.projectId) {
      body.appendChild(createAgyEl('div', {
        cls: 'agy-sg-ctx-metrics',
        text: '新会话将继承当前项目工作区，创建后自动跳转。'
      }));
    }

    body.appendChild(createAgyEl('div', { cls: 'agy-sg-bar', style: { justifyContent: 'flex-end' } },
      createAgyEl('button', {
        type: 'button',
        cls: 'agy-sg-btn',
        disabled: state.handoffCreating,
        text: '复制 Prompt',
        attrs: { 'data-sg-handoff-copy': 'true' },
        on: { click: () => { void copyText(state.handoffDraft?.prompt || ''); } }
      }),
      createAgyEl('button', {
        type: 'button',
        cls: 'agy-sg-btn primary',
        disabled: state.handoffCreating,
        text: state.handoffCreating ? '创建中…' : '创建并跳转新会话',
        attrs: { 'data-sg-handoff-create': 'true' },
        on: { click: () => { void submitHandoffCreate(); } }
      })
    ));
  };

  const renderUsageTab = body => {
    const leftPills = createAgyEl('div', { cls: 'agy-sg-pills' },
      [['all', '全部对话'], ['current', '当前对话']].map(([val, label]) => createAgyEl('button', {
        type: 'button',
        cls: `agy-sg-filter${state.usageScope === val ? ' active' : ''}`,
        text: label,
        on: { click: () => { state.usageScope = val; void loadUsageStats(false, { resetScroll: true }); } }
      })),
      [['all', '全部'], ['7d', '7天'], ['30d', '30天']].map(([val, label]) => createAgyEl('button', {
        type: 'button',
        cls: `agy-sg-filter${state.usageRange === val ? ' active' : ''}`,
        text: label,
        on: { click: () => { state.usageRange = val; void loadUsageStats(false, { resetScroll: true }); } }
      }))
    );
    body.appendChild(createAgyEl('div', { cls: 'agy-sg-bar' },
      leftPills,
      createAgyEl('button', {
        type: 'button',
        cls: 'agy-sg-btn ghost',
        disabled: state.usageLoading,
        text: state.usageLoading ? '刷新中…' : '刷新',
        on: { click: () => { void loadUsageStats(true); } }
      })
    ));

    if (state.usageLoading && !state.usageStats) {
      body.appendChild(createAgyEl('div', { cls: 'agy-sg-empty', text: '正在统计本地对话 Skill 调用记录…' }));
      return;
    }

    if (state.usageError) {
      body.appendChild(createAgyEl('div', { cls: 'agy-sg-err' },
        createAgyEl('span', { text: state.usageError }),
        createAgyEl('button', { type: 'button', cls: 'agy-sg-btn', text: '重试', on: { click: () => { void loadUsageStats(true); } } })
      ));
      return;
    }

    const data = state.usageStats || { summary: {}, ranking: [], recent: [] };
    const sum = data.summary || {};

    body.appendChild(createAgyEl('div', { cls: 'agy-sg-kpis' },
      [[sum.totalUses || 0, '总调用'], [sum.uniqueSkills || 0, '已用 Skill'], [sum.totalConversations || 0, '涉及对话']].map(([val, lbl]) =>
        createAgyEl('div', { cls: 'agy-sg-kpi' },
          createAgyEl('div', { cls: 'agy-sg-kpi-val', text: String(val) }),
          createAgyEl('div', { cls: 'agy-sg-kpi-lbl', text: lbl })
        )
      )
    ));

    const ranking = Array.isArray(data.ranking) ? data.ranking.slice(0, 10) : [];
    body.appendChild(createAgyEl('div', { cls: 'agy-sg-sec-title', text: '常用排行（点击直接填入）' }));

    if (!ranking.length) {
      body.appendChild(createAgyEl('div', { cls: 'agy-sg-empty', text: '当前范围内暂无 Skill 使用记录。' }));
    } else {
      const maxCount = ranking[0].count || 1;
      for (let i = 0; i < ranking.length; i += 1) {
        const item = ranking[i];
        body.appendChild(createAgyEl('button', {
          type: 'button',
          cls: 'agy-sg-rank-row',
          on: { click: () => { void applyPromptToComposer(item.slashCommand || item.name); } }
        },
          createAgyEl('div', { cls: 'agy-sg-bar' },
            createAgyEl('span', { cls: 'agy-sg-card-title', text: `${i + 1}. ${item.displayTitle || item.name}` }),
            createAgyEl('span', { cls: 'agy-sg-card-sub', text: `${item.count} 次  ${formatRelTime(item.lastUsedAt)}` })
          ),
          createAgyEl('div', { cls: 'agy-sg-bar-track' },
            createAgyEl('div', { cls: 'agy-sg-bar-fill', style: { width: `${Math.max(5, Math.round((item.count / maxCount) * 100))}%` } })
          )
        ));
      }
    }

    const recent = Array.isArray(data.recent) ? data.recent.slice(0, 8) : [];
    if (recent.length) {
      body.appendChild(createAgyEl('div', { cls: 'agy-sg-sec-title', text: '最近记录' }));
      const kindLabels = { read: '说明书', slash: '斜杠', both: '斜杠+说明书' };
      for (const ev of recent) {
        body.appendChild(createAgyEl('div', { cls: 'agy-sg-card' },
          createAgyEl('div', { cls: 'agy-sg-bar' },
            createAgyEl('span', { cls: 'agy-sg-reason', text: ev.displayTitle || ev.name, style: { fontWeight: '600' } }),
            createAgyEl('div', { cls: 'agy-sg-row' },
              createAgyEl('span', { cls: 'agy-sg-tag', text: kindLabels[ev.kind] || ev.kind }),
              ev.isCurrentConversation ? createAgyEl('span', { cls: 'agy-sg-tag high', text: '当前' }) : null,
              createAgyEl('span', { cls: 'agy-sg-card-sub', text: formatRelTime(ev.at) })
            )
          )
        ));
      }
    }
  };

  const renderPopover = ({ resetScroll = false } = {}) => {
    if (!state.open) return;
    if (!popoverEl) {
      popoverEl = document.createElement('div');
      popoverEl.id = WIDGET_POPOVER_ID;
      popoverEl.setAttribute('data-browser-occluder', 'true');
      document.body.appendChild(popoverEl);
    }
    const viewKey = `${state.conversationId}|${state.activeTab}|${state.subView || ''}`;
    const prevBody = popoverEl?.querySelector?.('.agy-sg-pop-body') || null;
    const sameView = !resetScroll && Boolean(prevBody) && lastRenderedViewKey === viewKey;
    const savedScrollTop = sameView ? Number(prevBody.scrollTop || 0) : 0;

    if (sameView && state.activeTab === 'skills' && !state.subView) {
      const searchWrap = prevBody.querySelector?.('.agy-sg-search-wrap') || null;
      const pillsEl = prevBody.querySelector?.('.agy-sg-pills') || null;
      const listWrap = prevBody.querySelector?.('[data-sg-skills-list="true"]') || null;
      if (searchWrap && pillsEl && listWrap) {
        updatePopoverChrome();
        const oldBanner = prevBody.querySelector?.('.agy-sg-banner') || null;
        const nextBanner = buildSkillsBanner();
        if (nextBanner && oldBanner) {
          prevBody.insertBefore(nextBanner, oldBanner);
          oldBanner.remove();
        } else if (nextBanner) {
          prevBody.insertBefore(nextBanner, searchWrap);
        } else if (oldBanner) {
          oldBanner.remove();
        }
        renderSkillsPills(pillsEl);
        renderSkillsList(listWrap);
        positionPopover();
        if (savedScrollTop > 0) {
          prevBody.scrollTop = savedScrollTop;
        }
        return;
      }
    }

    popoverEl.textContent = '';

    const tabDefs = [
      ['predict', '预测下一步', null, () => { state.activeTab = 'predict'; state.subView = null; renderPopover(); }],
      ['skills', `Skill (${getActionSkills().length})`, { 'data-sg-tab': 'skills' }, () => {
        state.activeTab = 'skills';
        state.subView = null;
        renderPopover();
        if (!state.skills.length) void loadSkills(false);
      }],
      ['usage', '统计', null, () => { state.activeTab = 'usage'; state.subView = null; renderPopover(); void loadUsageStats(false); }]
    ];
    popoverEl.appendChild(createAgyEl('div', { cls: 'agy-sg-pop-head' },
      createAgyEl('div', { cls: 'agy-sg-tabs' }, tabDefs.map(([id, text, attrs, onClick]) =>
        createAgyEl('button', {
          type: 'button',
          cls: `agy-sg-tab${state.activeTab === id ? ' active' : ''}`,
          text,
          attrs,
          on: { click: onClick }
        })
      )),
      createAgyEl('button', {
        type: 'button',
        cls: 'agy-sg-icon-btn',
        title: '关闭 Skill 面板',
        attrs: { 'aria-label': '关闭 Skill 面板' },
        html: '<span aria-hidden="true">×</span>',
        on: { click: closePopover }
      })
    ));

    const body = createAgyEl('div', { cls: 'agy-sg-pop-body' });
    if (state.subView === 'settings') renderSettingsView(body);
    else if (state.subView === 'handoff') renderHandoffView(body);
    else if (state.activeTab === 'skills') renderSkillsTab(body);
    else if (state.activeTab === 'usage') renderUsageTab(body);
    else renderPredictTab(body);
    popoverEl.appendChild(body);
    positionPopover();
    lastRenderedViewKey = viewKey;
    if (savedScrollTop > 0) {
      body.scrollTop = savedScrollTop;
    }
  };

  const togglePopover = (card, btn) => {
    if (state.open && state.activeTrigger === btn) {
      closePopover();
      return;
    }
    const nextCid = extractConversationIdFromPath(location.pathname);
    if (nextCid !== state.conversationId) {
      resetConversationState(nextCid);
    }
    state.activeCard = card;
    state.activeTrigger = btn;
    state.open = true;
    state.subView = null;
    renderPopover();
    updateTriggerDots();
    void loadSkills(false);
    void syncPredictStatus(false);
    void syncContextStatus(false);
    if (state.activeTab === 'usage') void loadUsageStats(false);
  };

  const mountButtons = () => {
    if (disposed) return;
    for (const w of mountedWraps) {
      if (!w.isConnected) mountedWraps.delete(w);
    }
    let mountedNew = 0;
    const triggers = document.querySelectorAll('[data-testid="model-selector-trigger"]');
    for (const model of triggers) {
      const card = model.closest('.surface-composer-card');
      if (!card) continue;
      const existing = card.querySelector(`[${BTN_WRAP_ATTR}="true"]`);
      if (existing) {
        mountedWraps.add(existing);
        continue;
      }

      let anchor = model;
      while (anchor.parentElement && getComputedStyle(anchor.parentElement).display !== 'flex') {
        anchor = anchor.parentElement;
      }
      if (!anchor.parentElement) continue;

      const wrap = document.createElement('span');
      wrap.setAttribute(BTN_WRAP_ATTR, 'true');

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'agy-sg-trigger';
      btn.title = 'Skill Copilot · 预测下一步与中文说明';
      btn.setAttribute('aria-expanded', 'false');
      btn.innerHTML = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 1.5l1.6 3.7 3.9 1.6-3.9 1.6L8 12.1 6.4 8.4 2.5 6.8l3.9-1.6L8 1.5z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><circle cx="12.5" cy="12.5" r="1.4" fill="currentColor"/></svg><span>Skill</span><span class="agy-sg-trigger-dot"></span>';
      btn.addEventListener('click', e => {
        e.stopPropagation();
        togglePopover(card, btn);
      });

      wrap.appendChild(btn);
      anchor.parentElement.insertBefore(wrap, anchor.nextSibling);
      mountedWraps.add(wrap);
      mountedNew += 1;
    }
    if (mountedNew > 0) updateTriggerDots();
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
            if (node.matches?.('.surface-composer-card, [data-testid="model-selector-trigger"]')) {
              scheduleMount(200);
              return;
            }
            if (!lastInMainBody && node.querySelector?.('[data-testid="model-selector-trigger"]')) {
              scheduleMount(200);
              return;
            }
          }
        }
      })
    : null;
  observer?.observe?.(document.body, { childList: true, subtree: true });

  const onDocClick = e => {
    if (!state.open) return;
    const target = e.target;
    if (popoverEl && popoverEl.contains(target)) return;
    if (target?.closest?.(`[${BTN_WRAP_ATTR}="true"]`)) return;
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

  document.addEventListener('click', onDocClick, true);
  document.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('resize', onResize);

  const pollTimer = setInterval(() => {
    if (disposed) return;
    pollTick += 1;
    const nextCid = extractConversationIdFromPath(location.pathname);
    if (nextCid !== state.conversationId) {
      resetConversationState(nextCid);
      updateTriggerDots();
      if (state.open) {
        renderPopover();
        void loadSkills(false);
        if (state.activeTab === 'usage') void loadUsageStats(false);
      }
      if (nextCid) {
        void syncPredictStatus(false);
        if (state.open || Boolean(state.predictSettings?.autoContextAdvice)) {
          void syncContextStatus(false);
        }
      }
    } else if (document.visibilityState === 'visible' && nextCid) {
      if (state.open || !state.predictSettings || Boolean(state.predictSettings.autoPredict)) {
        void syncPredictStatus(true);
      }
      if (state.open || (Boolean(state.predictSettings?.autoContextAdvice) && pollTick % 2 === 0)) {
        void syncContextStatus(true);
      }
    }
    mountButtons();
  }, 5000);

  mountButtons();
  try {
    const hot = globalThis.__agySkillGuideHotState;
    if (hot && typeof hot === 'object' && Date.now() - Number(hot.savedAt || 0) < 5000) {
      delete globalThis.__agySkillGuideHotState;
      if (hot.activeTab === 'predict' || hot.activeTab === 'skills' || hot.activeTab === 'usage') {
        state.activeTab = hot.activeTab;
      }
      if (typeof hot.sortByUsage === 'boolean') {
        state.sortByUsage = hot.sortByUsage;
      }
      if (typeof hot.showBackgroundSkills === 'boolean') {
        state.showBackgroundSkills = hot.showBackgroundSkills;
      }
      if (typeof hot.query === 'string') {
        state.query = hot.query;
      }
      if (typeof hot.sourceFilter === 'string') {
        state.sourceFilter = hot.sourceFilter;
      }
      if (hot.usageScope === 'all' || hot.usageScope === 'current') {
        state.usageScope = hot.usageScope;
      }
      if (hot.usageRange === 'all' || hot.usageRange === '7d' || hot.usageRange === '30d') {
        state.usageRange = hot.usageRange;
      }
      if (hot.open) {
        const btn = document.querySelector(`[${BTN_WRAP_ATTR}="true"] .agy-sg-trigger`);
        const card = btn?.closest?.('.surface-composer-card');
        if (card && btn) {
          togglePopover(card, btn);
        }
      }
    }
  } catch {}
  if (state.conversationId) {
    void syncPredictStatus(false);
  }

  return {
    version,
    bundleHash,
    status() {
      return {
        healthy: !disposed,
        bundleHash,
        conversationId: state.conversationId,
        mountedButtons: document.querySelectorAll?.(`[${BTN_WRAP_ATTR}="true"]`)?.length || 0,
        popoverOpen: state.open
      };
    },
    resolveBridge,
    dispose({ preserveHotState = true } = {}) {
      if (disposed) return;
      disposed = true;
      observer?.disconnect?.();
      mountedWraps.clear();
      if (mountTimer) clearTimeout(mountTimer);
      clearInterval(pollTimer);
      document.removeEventListener?.('click', onDocClick, true);
      document.removeEventListener?.('keydown', onKeyDown, true);
      window.removeEventListener?.('resize', onResize);
      try {
        if (preserveHotState) {
          globalThis.__agySkillGuideHotState = {
            open: state.open,
            activeTab: state.activeTab,
            query: state.query,
            sourceFilter: state.sourceFilter,
            sortByUsage: state.sortByUsage,
            showBackgroundSkills: state.showBackgroundSkills,
            usageScope: state.usageScope,
            usageRange: state.usageRange,
            savedAt: Date.now()
          };
        } else {
          delete globalThis.__agySkillGuideHotState;
        }
      } catch {}
      closePopover();
      for (const el of document.querySelectorAll?.(`[${BTN_WRAP_ATTR}="true"]`) || []) {
        el.remove();
      }
      styleEl?.remove?.();
      for (const entry of pendingBridge.values()) {
        clearTimeout(entry.timer);
        entry.reject(new Error('Disposed'));
      }
      pendingBridge.clear();
      try { delete globalThis.__agySkillGuide; } catch {}
    }
  };
}
