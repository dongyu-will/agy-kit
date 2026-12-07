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

/**
 * Extract the conversationId from an Antigravity hub pathname like /c/<id>.
 */
export function extractConversationIdFromPath(pathname = '') {
  const m = String(pathname || '').match(/^\/c\/([A-Za-z0-9._-]{4,128})(?:\/|$)/);
  return m ? m[1] : '';
}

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
    [${BTN_WRAP_ATTR}="true"],
    #${WIDGET_POPOVER_ID} {
      --sg-bg: #fafafa;
      --sg-surface: #ffffff;
      --sg-surface-hover: #f4f5f7;
      --sg-inset: #f2f4f7;
      --sg-hairline: rgba(17, 24, 39, 0.08);
      --sg-border: rgba(17, 24, 39, 0.13);
      --sg-text: #111827;
      --sg-muted: #4b5563;
      --sg-accent: #2563eb;
      --sg-accent-text: #1d4ed8;
      --sg-accent-soft: rgba(37, 99, 235, 0.1);
      --sg-warn: #92400e;
      --sg-warn-bg: rgba(245, 158, 11, 0.12);
      --sg-err: #b91c1c;
      --sg-err-bg: rgba(185, 28, 28, 0.08);
      --sg-shadow: 0 18px 44px -10px rgba(17, 24, 39, 0.22), 0 0 0 1px var(--sg-hairline);
    }
    html.dark [${BTN_WRAP_ATTR}="true"],
    body.dark [${BTN_WRAP_ATTR}="true"],
    html.dark #${WIDGET_POPOVER_ID},
    body.dark #${WIDGET_POPOVER_ID} {
      --sg-bg: #181a1f;
      --sg-surface: #20232a;
      --sg-surface-hover: #272b34;
      --sg-inset: #13151a;
      --sg-hairline: rgba(255, 255, 255, 0.07);
      --sg-border: rgba(255, 255, 255, 0.13);
      --sg-text: #f3f4f6;
      --sg-muted: #9ca3af;
      --sg-accent: #2563eb;
      --sg-accent-text: #93c5fd;
      --sg-accent-soft: rgba(96, 165, 250, 0.16);
      --sg-warn: #fbbf24;
      --sg-warn-bg: rgba(251, 191, 36, 0.14);
      --sg-err: #fca5a5;
      --sg-err-bg: rgba(248, 113, 113, 0.14);
      --sg-shadow: 0 22px 52px -12px rgba(0, 0, 0, 0.56), 0 0 0 1px var(--sg-hairline);
    }
    @media (prefers-color-scheme: dark) {
      html:not(.light) [${BTN_WRAP_ATTR}="true"],
      html:not(.light) #${WIDGET_POPOVER_ID} {
        --sg-bg: #181a1f;
        --sg-surface: #20232a;
        --sg-surface-hover: #272b34;
        --sg-inset: #13151a;
        --sg-hairline: rgba(255, 255, 255, 0.07);
        --sg-border: rgba(255, 255, 255, 0.13);
        --sg-text: #f3f4f6;
        --sg-muted: #9ca3af;
        --sg-accent: #3b82f6;
        --sg-accent-text: #93c5fd;
        --sg-accent-soft: rgba(96, 165, 250, 0.16);
        --sg-warn: #fbbf24;
        --sg-warn-bg: rgba(251, 191, 36, 0.14);
        --sg-err: #fca5a5;
        --sg-err-bg: rgba(248, 113, 113, 0.14);
        --sg-shadow: 0 22px 52px -12px rgba(0, 0, 0, 0.56), 0 0 0 1px var(--sg-hairline);
      }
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
      gap: 5px;
      height: 26px;
      padding: 0 8px;
      border-radius: 7px;
      border: 1px solid transparent;
      background: transparent;
      color: var(--muted-foreground, var(--sg-muted));
      font-family: inherit;
      font-size: 12px;
      font-weight: 500;
      line-height: 1;
      cursor: pointer;
    }
    @media (hover: hover) {
      .agy-sg-trigger:hover {
        background: var(--accent, var(--sg-surface-hover));
        color: var(--foreground, var(--sg-text));
      }
    }
    .agy-sg-trigger[aria-expanded="true"] {
      background: var(--sg-accent-soft);
      color: var(--sg-accent-text);
      border-color: color-mix(in srgb, var(--sg-accent) 26%, transparent);
    }
    .agy-sg-trigger:focus-visible,
    #${WIDGET_POPOVER_ID} button:focus-visible,
    #${WIDGET_POPOVER_ID} input:focus-visible,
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
    #${WIDGET_POPOVER_ID} {
      position: fixed;
      z-index: 2147483000;
      width: min(472px, calc(100vw - 24px));
      max-height: min(560px, calc(100vh - 110px));
      display: flex;
      flex-direction: column;
      border-radius: 12px;
      border: 1px solid var(--sg-border);
      background: var(--popover, var(--sg-bg));
      color: var(--popover-foreground, var(--sg-text));
      box-shadow: var(--sg-shadow);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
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
      overscroll-behavior: contain;
      scrollbar-width: thin;
      flex: 1 1 auto;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .agy-sg-pop-body::-webkit-scrollbar { width: 6px; }
    .agy-sg-pop-body::-webkit-scrollbar-thumb {
      background: rgba(127, 127, 127, 0.28);
      border-radius: 999px;
    }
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
      color: var(--sg-text);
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
      color: #fff;
      border-color: transparent;
      font-weight: 600;
    }
    @media (hover: hover) {
      .agy-sg-btn.primary:hover:not(:disabled) {
        background: #1d4ed8;
        color: #fff;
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
      border-radius: 10px;
      padding: 11px 12px;
      background: var(--sg-surface);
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
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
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
      color: var(--sg-text);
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
      border-radius: 8px;
      border: 1px solid var(--sg-border);
      background: var(--sg-surface);
      color: var(--sg-text);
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
      color: #fff;
      font-weight: 600;
    }
    .agy-sg-banner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      padding: 8px 10px;
      border-radius: 9px;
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
      border-radius: 9px;
      background: var(--sg-err-bg);
      border: 1px solid color-mix(in srgb, var(--sg-err) 28%, transparent);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .agy-sg-field { display: flex; flex-direction: column; gap: 4px; }
    .agy-sg-field label { font-size: 11.5px; font-weight: 600; color: var(--sg-text); }
    .agy-sg-field input,
    .agy-sg-field select {
      width: 100%;
      padding: 6px 9px;
      border-radius: 8px;
      border: 1px solid var(--sg-border);
      background: var(--sg-surface);
      color: var(--sg-text);
      font: inherit;
      font-size: 12px;
    }
    .agy-sg-toast {
      position: fixed;
      z-index: 2147483100;
      bottom: 24px;
      left: 50%;
      transform: translateX(-50%);
      padding: 7px 14px;
      border-radius: 999px;
      background: #111827;
      color: #fff;
      font-size: 12px;
      box-shadow: 0 8px 22px rgba(0, 0, 0, 0.28);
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
    }
    .agy-sg-kpi-val {
      font-size: 16px;
      font-weight: 700;
      line-height: 1.2;
      font-variant-numeric: tabular-nums;
      color: var(--sg-text);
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
      border-radius: 9px;
      padding: 8px 10px;
      background: var(--sg-surface);
      color: var(--sg-text);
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
    lastAutoAt: 0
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
    const toast = document.createElement('div');
    toast.className = 'agy-sg-toast';
    toast.textContent = msg;
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 1800);
  };

  const copyText = async text => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      showToast('已复制到剪贴板');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      showToast('已复制到剪贴板');
    }
  };

  const applyPromptToComposer = async text => {
    const card = state.activeCard;
    if (card && insertTextIntoComposer(card, text, document)) {
      closePopover();
      return;
    }
    await copyText(text);
  };

  const updateTriggerDots = () => {
    const hasPred = Boolean(state.predictResult?.predictions?.length);
    for (const btn of document.querySelectorAll('.agy-sg-trigger')) {
      btn.classList.toggle('has-pred', hasPred);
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
    usageReqSeq += 1;
    skillsReqSeq += 1;
    predictReqSeq += 1;
    guidesReqSeq += 1;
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
    return JSON.stringify({
      cid: state.conversationId,
      loading: state.predictLoading,
      error: state.predictError,
      channel: formatChannelPill(state.predictSettings),
      autoPredict: Boolean(state.predictSettings?.autoPredict),
      stale,
      busyLabel: stale ? formatBusyStaleLabel(state.predictStatus?.busyReason) : '',
      isSubagent: Boolean(state.predictStatus?.isSubagentConversation),
      stage: res?.stage || '',
      predictions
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
      errActions.className = 'agy-sg-row';
      const btnRetry = document.createElement('button');
      btnRetry.type = 'button';
      btnRetry.className = 'agy-sg-btn';
      btnRetry.textContent = '重试';
      btnRetry.addEventListener('click', () => { void runPrediction(true); });
      const btnSettings = document.createElement('button');
      btnSettings.type = 'button';
      btnSettings.className = 'agy-sg-btn';
      btnSettings.textContent = '模型设置';
      btnSettings.addEventListener('click', () => {
        state.subView = 'settings';
        state.clearApiKeyFlag = false;
        renderPopover();
      });
      errActions.appendChild(btnRetry);
      errActions.appendChild(btnSettings);
      err.appendChild(errText);
      err.appendChild(errActions);
      body.appendChild(err);
      return;
    }

    const res = state.predictResult;
    if (!res) {
      const empty = document.createElement('div');
      empty.className = 'agy-sg-empty';
      empty.textContent = state.conversationId
        ? (state.predictStatus?.isSubagentConversation
          ? '当前为子代理会话，自动预测仅对主对话生效（仍可手动点击预测）。'
          : '点击「预测下一步」，根据当前对话进度推荐接下来最适合用的 Skill，点击话术直接填入输入框。')
        : '进入一个对话后，可预测当前对话下一步最适合用的 Skill。';
      body.appendChild(empty);
      return;
    }

    const preds = Array.isArray(res.predictions) ? res.predictions : [];
    const stageRow = document.createElement('div');
    stageRow.className = 'agy-sg-row';
    const stageTxt = document.createElement('span');
    stageTxt.className = 'agy-sg-empty';
    stageTxt.style.padding = '0';
    stageTxt.textContent = res.stage
      ? `当前阶段：${res.stage}`
      : (preds.length ? '已生成下一步建议' : '已完成下一步分析');
    stageRow.appendChild(stageTxt);
    if (state.predictStatus?.stale) {
      const stale = document.createElement('span');
      stale.className = 'agy-sg-tag warn';
      stale.textContent = formatBusyStaleLabel(state.predictStatus?.busyReason);
      stageRow.appendChild(stale);
    }
    body.appendChild(stageRow);

    if (!preds.length) {
      const empty = document.createElement('div');
      empty.className = 'agy-sg-empty';
      empty.textContent = '当前对话阶段暂无需推荐特定 Skill。';
      body.appendChild(empty);
      return;
    }

    for (const p of preds) {
      const card = document.createElement('div');
      card.className = 'agy-sg-card';

      const head = document.createElement('div');
      head.className = 'agy-sg-card-head';
      const titleWrap = document.createElement('div');
      const titleEl = document.createElement('div');
      titleEl.className = 'agy-sg-card-title';
      titleEl.textContent = p.displayTitle || p.name;
      const subEl = document.createElement('div');
      subEl.className = 'agy-sg-card-sub';
      subEl.textContent = p.slashCommand || p.name;
      titleWrap.appendChild(titleEl);
      titleWrap.appendChild(subEl);

      const confTag = document.createElement('span');
      confTag.className = `agy-sg-tag${p.confidence === 'high' ? ' high' : ''}`;
      confTag.textContent = p.confidence === 'high' ? '强推' : '备选';
      head.appendChild(titleWrap);
      head.appendChild(confTag);
      card.appendChild(head);

      const reason = document.createElement('div');
      reason.className = 'agy-sg-reason';
      reason.textContent = p.reason;
      card.appendChild(reason);

      const promptBtn = document.createElement('button');
      promptBtn.type = 'button';
      promptBtn.className = 'agy-sg-prompt';
      const pSpan = document.createElement('span');
      pSpan.textContent = p.prompt;
      const pHint = document.createElement('span');
      pHint.className = 'agy-sg-prompt-hint';
      pHint.textContent = '填入 ↵';
      promptBtn.appendChild(pSpan);
      promptBtn.appendChild(pHint);
      promptBtn.addEventListener('click', () => { void applyPromptToComposer(p.prompt); });
      card.appendChild(promptBtn);

      body.appendChild(card);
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

  const buildSkillsBanner = () => {
    if (!(state.pendingEnabled > 0 || state.guidesGenerating || state.guidesGenError)) {
      return null;
    }
    const genBar = document.createElement('div');
    genBar.className = `agy-sg-banner${state.guidesGenError ? ' is-err' : ''}`;

    const info = document.createElement('span');
    info.textContent = state.guidesGenError
      ? `${state.guidesGenError}（可重试或检查模型设置）`
      : (state.guidesGenerating
        ? `正在调用内置模型翻译… 剩余 ${state.pendingEnabled} 个`
        : `还有 ${state.pendingEnabled} 个 Skill 尚无中文说明`);

    const btnGen = document.createElement('button');
    btnGen.type = 'button';
    btnGen.className = 'agy-sg-btn primary';
    btnGen.disabled = state.guidesGenerating;
    btnGen.textContent = state.guidesGenerating ? '翻译中…' : (state.guidesGenError ? '重试翻译' : 'AI 翻译为中文');
    btnGen.addEventListener('click', () => { void runGuidesTranslation(); });

    genBar.appendChild(info);
    genBar.appendChild(btnGen);
    return genBar;
  };

  const renderSkillsPills = pills => {
    pills.textContent = '';
    const sources = ['all', 'workspace', 'global', 'plugin', 'builtin'].filter(
      s => s === 'all' || getVisibleSkills().some(it => it.source === s)
    );
    for (const src of sources) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `agy-sg-filter${state.sourceFilter === src ? ' active' : ''}`;
      btn.textContent = SOURCE_LABELS[src] || src;
      btn.addEventListener('click', () => {
        state.sourceFilter = src;
        renderPopover({ resetScroll: true });
      });
      pills.appendChild(btn);
    }
    const btnSort = document.createElement('button');
    btnSort.type = 'button';
    btnSort.className = `agy-sg-filter${state.sortByUsage ? ' active' : ''}`;
    btnSort.textContent = '按常用';
    btnSort.addEventListener('click', () => {
      state.sortByUsage = !state.sortByUsage;
      renderPopover({ resetScroll: true });
    });
    pills.appendChild(btnSort);
  };

  const renderSkillsTab = body => {
    const genBar = buildSkillsBanner();
    if (genBar) body.appendChild(genBar);

    const searchWrap = document.createElement('div');
    searchWrap.className = 'agy-sg-search-wrap';
    const searchIco = document.createElement('span');
    searchIco.className = 'agy-sg-search-ico';
    searchIco.setAttribute('aria-hidden', 'true');
    searchIco.innerHTML = '<svg width="13" height="13" viewBox="0 0 16 16" fill="none"><circle cx="7" cy="7" r="4.5" stroke="currentColor" stroke-width="1.5"/><path d="M10.5 10.5L13.5 13.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';

    const search = document.createElement('input');
    search.type = 'text';
    search.className = 'agy-sg-search';
    search.placeholder = '搜当前对话可用 Skill（名称、功能或场景）';
    search.value = state.query;

    const btnSearchClear = document.createElement('button');
    btnSearchClear.type = 'button';
    btnSearchClear.className = `agy-sg-search-clear${state.query ? ' visible' : ''}`;
    btnSearchClear.setAttribute('aria-label', '清空搜索词');
    btnSearchClear.title = '清空搜索词';
    btnSearchClear.innerHTML = '<span aria-hidden="true">×</span>';
    btnSearchClear.addEventListener('click', () => {
      state.query = '';
      search.value = '';
      btnSearchClear.classList.remove('visible');
      renderSkillsList(listWrap);
      search.focus();
    });

    search.addEventListener('input', () => {
      state.query = search.value;
      btnSearchClear.classList.toggle('visible', Boolean(state.query));
      renderSkillsList(listWrap);
    });

    searchWrap.appendChild(searchIco);
    searchWrap.appendChild(search);
    searchWrap.appendChild(btnSearchClear);
    body.appendChild(searchWrap);

    const pills = document.createElement('div');
    pills.className = 'agy-sg-pills';
    renderSkillsPills(pills);
    body.appendChild(pills);

    const listWrap = document.createElement('div');
    listWrap.setAttribute('data-sg-skills-list', 'true');
    listWrap.style.display = 'flex';
    listWrap.style.flexDirection = 'column';
    listWrap.style.gap = '7px';
    renderSkillsList(listWrap);
    body.appendChild(listWrap);
  };

  const buildSkillCard = (item, { isBackground = false } = {}) => {
    const card = document.createElement('div');
    card.className = `agy-sg-card${isBackground ? ' is-bg' : ''}`;

    const head = document.createElement('div');
    head.className = 'agy-sg-card-head';
    const left = document.createElement('div');
    const title = document.createElement('div');
    title.className = 'agy-sg-card-title';
    title.textContent = item.displayTitle || item.name;
    const sub = document.createElement('div');
    sub.className = 'agy-sg-card-sub';
    const scopeSub = item.source === 'workspace' ? item.workspaceName : item.pluginName;
    const cmd = item.slashCommand || item.name;
    sub.textContent = scopeSub ? `${cmd} · ${scopeSub}` : cmd;
    left.appendChild(title);
    left.appendChild(sub);

    const tags = document.createElement('div');
    tags.className = 'agy-sg-row';
    const srcTag = document.createElement('span');
    srcTag.className = 'agy-sg-tag';
    srcTag.textContent = SOURCE_LABELS[item.source] || item.source;
    tags.appendChild(srcTag);

    if (isBackground) {
      const bgTag = document.createElement('span');
      bgTag.className = 'agy-sg-tag';
      bgTag.textContent = '自动生效';
      tags.appendChild(bgTag);
    }

    if (item.usageCount > 0) {
      const useTag = document.createElement('span');
      useTag.className = 'agy-sg-tag';
      useTag.textContent = `用过 ${item.usageCount} 次`;
      tags.appendChild(useTag);
    }

    if (item.overriddenSources?.length) {
      const ov = document.createElement('span');
      ov.className = 'agy-sg-tag';
      ov.textContent = '覆盖同名';
      tags.appendChild(ov);
    }
    head.appendChild(left);
    head.appendChild(tags);
    card.appendChild(head);

    const sum = document.createElement('div');
    sum.className = 'agy-sg-reason';
    sum.textContent = item.displaySummary;
    card.appendChild(sum);

    if (item.triggerMode === 'auto' || !item.slashCommand) {
      const note = document.createElement('div');
      note.className = 'agy-sg-bg-note';
      note.textContent = '由 Agent 按场景自动启用';
      card.appendChild(note);
      return card;
    }

    const firstPrompt = (item.displayPrompts && item.displayPrompts[0]) || cmd;
    const pBtn = document.createElement('button');
    pBtn.type = 'button';
    pBtn.className = 'agy-sg-prompt';
    const pSpan = document.createElement('span');
    pSpan.textContent = firstPrompt;
    const pHint = document.createElement('span');
    pHint.className = 'agy-sg-prompt-hint';
    pHint.textContent = '填入 ↵';
    pBtn.appendChild(pSpan);
    pBtn.appendChild(pHint);
    pBtn.addEventListener('click', () => { void applyPromptToComposer(firstPrompt); });
    card.appendChild(pBtn);

    return card;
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
      const empty = document.createElement('div');
      empty.className = 'agy-sg-empty';
      const msg = document.createElement('span');
      const hasFilter = Boolean(trimmed || state.sourceFilter !== 'all');
      msg.textContent = trimmed
        ? `当前对话下没有匹配「${trimmed}」的 Skill。`
        : '当前对话下没有匹配的可用 Skill。';
      empty.appendChild(msg);
      if (hasFilter) {
        const resetBtn = document.createElement('button');
        resetBtn.type = 'button';
        resetBtn.className = 'agy-sg-btn';
        resetBtn.textContent = '清空筛选';
        resetBtn.addEventListener('click', () => {
          state.query = '';
          state.sourceFilter = 'all';
          renderPopover({ resetScroll: true });
        });
        empty.appendChild(resetBtn);
      }
      container.appendChild(empty);
      return;
    }

    let listItems = filtered;
    if (state.sortByUsage) {
      listItems = filtered.slice().sort((a, b) => {
        const diff = (b.usageCount || 0) - (a.usageCount || 0);
        if (diff !== 0) return diff;
        return (Date.parse(b.lastUsedAt || '') || 0) - (Date.parse(a.lastUsedAt || '') || 0);
      });
    }

    const actionFiltered = [];
    const bgFiltered = [];
    for (const item of listItems) {
      if (isBackgroundSkill(item)) bgFiltered.push(item);
      else actionFiltered.push(item);
    }

    for (const item of actionFiltered) {
      container.appendChild(buildSkillCard(item, { isBackground: false }));
    }

    if (!bgFiltered.length) return;

    if (q) {
      const divider = document.createElement('div');
      divider.className = 'agy-sg-bg-divider';
      divider.textContent = `后台自动生效（${bgFiltered.length}）`;
      container.appendChild(divider);
      for (const item of bgFiltered) {
        container.appendChild(buildSkillCard(item, { isBackground: true }));
      }
      return;
    }

    if (!actionFiltered.length) {
      const divider = document.createElement('div');
      divider.className = 'agy-sg-bg-divider';
      divider.textContent = `该来源下均为后台自动生效的能力（${bgFiltered.length}）`;
      container.appendChild(divider);
      for (const item of bgFiltered) {
        container.appendChild(buildSkillCard(item, { isBackground: true }));
      }
      return;
    }

    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'agy-sg-bg-toggle';
    toggleBtn.setAttribute('data-sg-bg-toggle', 'true');
    const toggleLbl = document.createElement('span');
    toggleLbl.textContent = state.showBackgroundSkills
      ? `收起 ${bgFiltered.length} 个后台自动生效的能力`
      : `另有 ${bgFiltered.length} 个后台自动生效的能力（无需手动触发）`;
    const toggleArrow = document.createElement('span');
    toggleArrow.textContent = state.showBackgroundSkills ? '▾' : '▸';
    toggleBtn.appendChild(toggleLbl);
    toggleBtn.appendChild(toggleArrow);
    toggleBtn.addEventListener('click', () => {
      state.showBackgroundSkills = !state.showBackgroundSkills;
      renderSkillsList(container);
    });
    container.appendChild(toggleBtn);

    if (state.showBackgroundSkills) {
      const bgWrap = document.createElement('div');
      bgWrap.setAttribute('data-sg-bg-list', 'true');
      bgWrap.style.display = 'flex';
      bgWrap.style.flexDirection = 'column';
      bgWrap.style.gap = '7px';
      for (const item of bgFiltered) {
        bgWrap.appendChild(buildSkillCard(item, { isBackground: true }));
      }
      container.appendChild(bgWrap);
    }
  };

  const renderSettingsView = body => {
    const s = state.predictSettings || {};
    const bar = document.createElement('div');
    bar.className = 'agy-sg-bar';
    const btnBack = document.createElement('button');
    btnBack.type = 'button';
    btnBack.className = 'agy-sg-btn';
    btnBack.textContent = '← 返回';
    btnBack.addEventListener('click', () => {
      state.subView = null;
      renderPopover();
    });
    const title = document.createElement('span');
    title.className = 'agy-sg-card-title';
    title.textContent = '预测模型设置';
    bar.appendChild(btnBack);
    bar.appendChild(title);
    body.appendChild(bar);

    const makeField = (labelText, inputEl) => {
      const wrap = document.createElement('div');
      wrap.className = 'agy-sg-field';
      const lbl = document.createElement('label');
      lbl.textContent = labelText;
      wrap.appendChild(lbl);
      wrap.appendChild(inputEl);
      return wrap;
    };

    const selProvider = document.createElement('select');
    for (const [val, txt] of [
      ['auto', '自动（有 Key 优先直连，否则用内置模型）'],
      ['antigravity', 'Antigravity 内置轻量模型（免 Key）'],
      ['gemini', 'Gemini API 直连'],
      ['openai', 'OpenAI 兼容 API 直连']
    ]) {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = txt;
      selProvider.appendChild(opt);
    }
    selProvider.value = s.provider || 'auto';
    body.appendChild(makeField('模型通道', selProvider));

    const selAgy = document.createElement('select');
    for (const [val, txt] of [
      ['flash_lite', 'flash_lite（最快）'],
      ['flash', 'flash（理解更强）']
    ]) {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = txt;
      selAgy.appendChild(opt);
    }
    selAgy.value = s.antigravityModel || 'flash_lite';
    body.appendChild(makeField('Antigravity 内置模型', selAgy));

    const keyInput = document.createElement('input');
    keyInput.type = 'password';
    keyInput.placeholder = s.hasApiKey ? `已保存：${s.apiKeyMask}（留空保持不变）` : '可选，留空默认使用内置模型';
    const keyRow = document.createElement('div');
    keyRow.className = 'agy-sg-row';
    keyInput.style.flex = '1';
    const btnClear = document.createElement('button');
    btnClear.type = 'button';
    btnClear.className = 'agy-sg-btn danger';
    btnClear.textContent = '清除 Key';
    btnClear.addEventListener('click', () => {
      state.clearApiKeyFlag = !state.clearApiKeyFlag;
      if (state.clearApiKeyFlag) {
        keyInput.value = '';
        keyInput.placeholder = '保存后将清除已存 Key';
        btnClear.textContent = '撤销清除';
      } else {
        keyInput.placeholder = s.hasApiKey ? `已保存：${s.apiKeyMask}（留空保持不变）` : '可选，留空默认使用内置模型';
        btnClear.textContent = '清除 Key';
      }
    });
    keyRow.appendChild(keyInput);
    keyRow.appendChild(btnClear);
    const keyWrap = document.createElement('div');
    keyWrap.className = 'agy-sg-field';
    const keyLbl = document.createElement('label');
    keyLbl.textContent = 'API Key（可选）';
    keyWrap.appendChild(keyLbl);
    keyWrap.appendChild(keyRow);
    body.appendChild(keyWrap);

    const baseInput = document.createElement('input');
    baseInput.type = 'text';
    baseInput.value = s.apiBaseUrl || '';
    baseInput.placeholder = '可选，自定义 Base URL';
    body.appendChild(makeField('Base URL（可选）', baseInput));

    const modelInput = document.createElement('input');
    modelInput.type = 'text';
    modelInput.value = s.apiModel || '';
    modelInput.placeholder = '可选，自定义模型名';
    body.appendChild(makeField('模型名（可选）', modelInput));

    const foot = document.createElement('div');
    foot.className = 'agy-sg-bar';
    foot.style.justifyContent = 'flex-end';
    const btnSave = document.createElement('button');
    btnSave.type = 'button';
    btnSave.className = 'agy-sg-btn primary';
    btnSave.textContent = '保存设置';
    btnSave.addEventListener('click', async () => {
      try {
        const res = await callHost('predict.settings.update', {
          patch: {
            provider: selProvider.value,
            antigravityModel: selAgy.value,
            apiKey: keyInput.value.trim(),
            clearApiKey: state.clearApiKeyFlag,
            apiBaseUrl: baseInput.value.trim(),
            apiModel: modelInput.value.trim()
          }
        });
        if (res?.ok) {
          state.predictSettings = res.settings;
          state.subView = null;
          renderPopover();
        }
      } catch {}
    });
    foot.appendChild(btnSave);
    body.appendChild(foot);
  };

  const renderUsageTab = body => {
    const bar = document.createElement('div');
    bar.className = 'agy-sg-bar';

    const leftPills = document.createElement('div');
    leftPills.className = 'agy-sg-pills';
    for (const [val, label] of [['all', '全部对话'], ['current', '当前对话']]) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `agy-sg-filter${state.usageScope === val ? ' active' : ''}`;
      btn.textContent = label;
      btn.addEventListener('click', () => {
        state.usageScope = val;
        void loadUsageStats(false, { resetScroll: true });
      });
      leftPills.appendChild(btn);
    }
    for (const [val, label] of [['all', '全部'], ['7d', '7天'], ['30d', '30天']]) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `agy-sg-filter${state.usageRange === val ? ' active' : ''}`;
      btn.textContent = label;
      btn.addEventListener('click', () => {
        state.usageRange = val;
        void loadUsageStats(false, { resetScroll: true });
      });
      leftPills.appendChild(btn);
    }

    const btnRefresh = document.createElement('button');
    btnRefresh.type = 'button';
    btnRefresh.className = 'agy-sg-btn ghost';
    btnRefresh.disabled = state.usageLoading;
    btnRefresh.textContent = state.usageLoading ? '刷新中…' : '刷新';
    btnRefresh.addEventListener('click', () => { void loadUsageStats(true); });

    bar.appendChild(leftPills);
    bar.appendChild(btnRefresh);
    body.appendChild(bar);

    if (state.usageLoading && !state.usageStats) {
      const loading = document.createElement('div');
      loading.className = 'agy-sg-empty';
      loading.textContent = '正在统计本地对话 Skill 调用记录…';
      body.appendChild(loading);
      return;
    }

    if (state.usageError) {
      const err = document.createElement('div');
      err.className = 'agy-sg-err';
      const msg = document.createElement('span');
      msg.textContent = state.usageError;
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'agy-sg-btn';
      retry.textContent = '重试';
      retry.addEventListener('click', () => { void loadUsageStats(true); });
      err.appendChild(msg);
      err.appendChild(retry);
      body.appendChild(err);
      return;
    }

    const data = state.usageStats || { summary: {}, ranking: [], recent: [] };
    const sum = data.summary || {};

    const kpis = document.createElement('div');
    kpis.className = 'agy-sg-kpis';
    for (const [val, lbl] of [
      [sum.totalUses || 0, '总调用'],
      [sum.uniqueSkills || 0, '已用 Skill'],
      [sum.totalConversations || 0, '涉及对话']
    ]) {
      const box = document.createElement('div');
      box.className = 'agy-sg-kpi';
      const v = document.createElement('div');
      v.className = 'agy-sg-kpi-val';
      v.textContent = String(val);
      const l = document.createElement('div');
      l.className = 'agy-sg-kpi-lbl';
      l.textContent = lbl;
      box.appendChild(v);
      box.appendChild(l);
      kpis.appendChild(box);
    }
    body.appendChild(kpis);

    const ranking = Array.isArray(data.ranking) ? data.ranking.slice(0, 10) : [];
    const rkTitle = document.createElement('div');
    rkTitle.className = 'agy-sg-sec-title';
    rkTitle.textContent = '常用排行（点击直接填入）';
    body.appendChild(rkTitle);

    if (!ranking.length) {
      const emp = document.createElement('div');
      emp.className = 'agy-sg-empty';
      emp.textContent = '当前范围内暂无 Skill 使用记录。';
      body.appendChild(emp);
    } else {
      const maxCount = ranking[0].count || 1;
      for (let i = 0; i < ranking.length; i += 1) {
        const item = ranking[i];
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'agy-sg-rank-row';
        row.addEventListener('click', () => {
          void applyPromptToComposer(item.slashCommand || item.name);
        });

        const top = document.createElement('div');
        top.className = 'agy-sg-bar';
        const nm = document.createElement('span');
        nm.className = 'agy-sg-card-title';
        nm.textContent = `${i + 1}. ${item.displayTitle || item.name}`;
        const meta = document.createElement('span');
        meta.className = 'agy-sg-card-sub';
        meta.textContent = `${item.count} 次  ${formatRelTime(item.lastUsedAt)}`;
        top.appendChild(nm);
        top.appendChild(meta);
        row.appendChild(top);

        const track = document.createElement('div');
        track.className = 'agy-sg-bar-track';
        const fill = document.createElement('div');
        fill.className = 'agy-sg-bar-fill';
        fill.style.width = `${Math.max(5, Math.round((item.count / maxCount) * 100))}%`;
        track.appendChild(fill);
        row.appendChild(track);
        body.appendChild(row);
      }
    }

    const recent = Array.isArray(data.recent) ? data.recent.slice(0, 8) : [];
    if (recent.length) {
      const recTitle = document.createElement('div');
      recTitle.className = 'agy-sg-sec-title';
      recTitle.textContent = '最近记录';
      body.appendChild(recTitle);

      const kindLabels = { read: '说明书', slash: '斜杠', both: '斜杠+说明书' };
      for (const ev of recent) {
        const card = document.createElement('div');
        card.className = 'agy-sg-card';
        const top = document.createElement('div');
        top.className = 'agy-sg-bar';
        const nm = document.createElement('span');
        nm.className = 'agy-sg-reason';
        nm.style.fontWeight = '600';
        nm.textContent = ev.displayTitle || ev.name;
        const right = document.createElement('div');
        right.className = 'agy-sg-row';
        const kTag = document.createElement('span');
        kTag.className = 'agy-sg-tag';
        kTag.textContent = kindLabels[ev.kind] || ev.kind;
        right.appendChild(kTag);
        if (ev.isCurrentConversation) {
          const cTag = document.createElement('span');
          cTag.className = 'agy-sg-tag high';
          cTag.textContent = '当前';
          right.appendChild(cTag);
        }
        const tm = document.createElement('span');
        tm.className = 'agy-sg-card-sub';
        tm.textContent = formatRelTime(ev.at);
        right.appendChild(tm);
        top.appendChild(nm);
        top.appendChild(right);
        card.appendChild(top);
        body.appendChild(card);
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

    const head = document.createElement('div');
    head.className = 'agy-sg-pop-head';

    const tabs = document.createElement('div');
    tabs.className = 'agy-sg-tabs';

    const tabPred = document.createElement('button');
    tabPred.type = 'button';
    tabPred.className = `agy-sg-tab${state.activeTab === 'predict' ? ' active' : ''}`;
    tabPred.textContent = '预测下一步';
    tabPred.addEventListener('click', () => {
      state.activeTab = 'predict';
      state.subView = null;
      renderPopover();
    });

    const tabSkills = document.createElement('button');
    tabSkills.type = 'button';
    tabSkills.setAttribute('data-sg-tab', 'skills');
    tabSkills.className = `agy-sg-tab${state.activeTab === 'skills' ? ' active' : ''}`;
    tabSkills.textContent = `Skill (${getActionSkills().length})`;
    tabSkills.addEventListener('click', () => {
      state.activeTab = 'skills';
      state.subView = null;
      renderPopover();
      if (!state.skills.length) void loadSkills(false);
    });

    const tabUsage = document.createElement('button');
    tabUsage.type = 'button';
    tabUsage.className = `agy-sg-tab${state.activeTab === 'usage' ? ' active' : ''}`;
    tabUsage.textContent = '统计';
    tabUsage.addEventListener('click', () => {
      state.activeTab = 'usage';
      state.subView = null;
      renderPopover();
      void loadUsageStats(false);
    });

    tabs.appendChild(tabPred);
    tabs.appendChild(tabSkills);
    tabs.appendChild(tabUsage);

    const btnClose = document.createElement('button');
    btnClose.type = 'button';
    btnClose.className = 'agy-sg-icon-btn';
    btnClose.setAttribute('aria-label', '关闭 Skill 面板');
    btnClose.title = '关闭 Skill 面板';
    btnClose.innerHTML = '<span aria-hidden="true">×</span>';
    btnClose.addEventListener('click', closePopover);

    head.appendChild(tabs);
    head.appendChild(btnClose);
    popoverEl.appendChild(head);

    const body = document.createElement('div');
    body.className = 'agy-sg-pop-body';
    if (state.subView === 'settings') {
      renderSettingsView(body);
    } else if (state.activeTab === 'skills') {
      renderSkillsTab(body);
    } else if (state.activeTab === 'usage') {
      renderUsageTab(body);
    } else {
      renderPredictTab(body);
    }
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
      btn.innerHTML = '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 1.5l1.6 3.7 3.9 1.6-3.9 1.6L8 12.1 6.4 8.4 2.5 6.8l3.9-1.6L8 1.5z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><circle cx="12.5" cy="12.5" r="1.4" fill="currentColor"/></svg><span>Skill</span><span class="agy-sg-trigger-dot"></span>';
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
    const nextCid = extractConversationIdFromPath(location.pathname);
    if (nextCid !== state.conversationId) {
      resetConversationState(nextCid);
      updateTriggerDots();
      if (state.open) {
        renderPopover();
        void loadSkills(false);
        if (state.activeTab === 'usage') void loadUsageStats(false);
      }
      if (nextCid) void syncPredictStatus(false);
    } else if (
      document.visibilityState === 'visible' &&
      nextCid &&
      (state.open || !state.predictSettings || Boolean(state.predictSettings.autoPredict))
    ) {
      void syncPredictStatus(true);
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
