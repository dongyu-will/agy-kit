import {
  buildAgyThemeTokensCss,
  buildAgyScrollbarCss,
  createAgyEl,
  createAgySvg,
  copyAgyText
} from './ui-tokens.mjs';

export const TERMINAL_PAGE_ATTR = 'data-agy-terminal-page';
export const TERMINAL_HOST_ATTR = 'data-agy-terminal-host';
export const TERMINAL_OPEN_HTML_ATTR = 'data-agy-terminal-page-open';
export const TERMINAL_STYLE_ATTR = 'data-agy-terminal-style';
export const XTERM_STYLE_ATTR = 'data-agy-xterm-style';
export const TERMINAL_SIDEBAR_ATTR = 'data-agy-terminal-sidebar';
export const TERMINAL_NEW_CONV_BAR_ATTR = 'data-agy-new-conv-term-bar';
export const WS_TERM_BTN_ATTR = 'data-agy-ws-term-btn';
export const WS_TERM_GROUP_ATTR = 'data-agy-ws-term-group';

const TERMINAL_MATERIAL_PATH = 'M160-160q-33,0-56.5-23.5T80-240v-480q0-33 23.5-56.5T160-800h640q33,0 56.5,23.5T880-720v480q0,33-23.5,56.5T800-160H160Zm0-80h640v-400H160v400Zm140-60 120-120-120-120-42.46,42.46L335.08-420 257.54-342.46 300-300Zm180,0h200v-60H480v60Z';

function createMaterialTerminalSvg(size = 16, doc = globalThis.document, className = '') {
  return createAgySvg(size, [TERMINAL_MATERIAL_PATH], {
    viewBox: '0 -960 960 960',
    fill: 'currentColor',
    className,
    doc
  });
}

const PLUS_ICON_SHAPES = [
  ['path', { d: 'M12 5v14' }],
  ['path', { d: 'M5 12h14' }]
];

const CLOSE_ICON_SHAPES = [
  ['path', { d: 'M18 6 6 18' }],
  ['path', { d: 'M6 6l12 12' }]
];

const RESTART_ICON_SHAPES = [
  ['path', { d: 'M3 12a9 9 0 1 0 3-6.7L3 8' }],
  ['path', { d: 'M3 3v5h5' }]
];

const MINIMIZE_ICON_SHAPES = [
  ['path', { d: 'M15 18l-6-6 6-6' }]
];

const CLEAR_ICON_SHAPES = [
  ['path', { d: 'M3 6h18' }],
  ['path', { d: 'M8 6V4h8v2' }],
  ['path', { d: 'M19 6l-1 14H6L5 6' }]
];

function createTerminalSpinnerSvg(size = 14, doc = globalThis.document, className = '') {
  return createAgySvg(size, [
    ['circle', { cx: '12', cy: '12', r: '9', opacity: '0.22' }],
    ['path', { d: 'M12 3a9 9 0 0 1 9 9' }]
  ], {
    strokeWidth: 2.2,
    className,
    doc
  });
}

function getFiberFromElement(el) {
  if (!el || typeof el !== 'object') return null;
  const key = Object.keys(el).find(k => k.startsWith('__reactFiber$'));
  return key ? el[key] : null;
}

/**
 * Read active workspaces and last selected project from Antigravity's sidebar React fiber.
 */
export function extractWorkspacesFromSidebar(doc = globalThis.document) {
  const listEl = doc?.querySelector?.('[data-testid="conversation-list-sidebar"]');
  const fiber = getFiberFromElement(listEl);
  let cur = fiber;
  let core = null;
  let store = null;

  for (let i = 0; i < 400 && cur; i += 1, cur = cur.return) {
    if (core && store) break;
    const props = cur.memoizedProps;
    const val = props?.value;
    if (val && typeof val === 'object') {
      if (!core && val.core && (val.core.projectManagementService || val.core.storageService)) {
        core = val.core;
      }
      if (!store && val.store && typeof val.store.getState === 'function') {
        store = val.store;
      }
    }
  }

  const storeState = store?.getState?.() || {};
  const sidebarProjects = Array.isArray(storeState?.sidebarProjects?.projects)
    ? storeState.sidebarProjects.projects
    : [];
  const sidebarById = new Map();
  for (const sp of sidebarProjects) {
    if (sp?.id && !sidebarById.has(sp.id)) sidebarById.set(sp.id, sp);
  }

  const rawProjects = core?.projectManagementService?.projectsStateProvider?.getState?.();
  const workspaces = [];
  const seen = new Set();

  if (Array.isArray(rawProjects)) {
    for (const item of rawProjects) {
      if (item?.isPlaceholder) continue;
      const p = item?.project;
      if (!p || typeof p.id !== 'string' || !p.id) continue;
      if (p.id === 'outside-of-project' || p.archived || p.deleted || p.sidecar || p.coordinator) continue;
      if (seen.has(p.id)) continue;
      seen.add(p.id);
      const sp = sidebarById.get(p.id);
      const folderUri = Array.isArray(sp?.folderUris) && sp.folderUris[0] ? sp.folderUris[0] : '';
      workspaces.push({
        id: p.id,
        name: (typeof p.name === 'string' && p.name.trim()) ? p.name.trim() : (sp?.name || p.id),
        folderUri,
        isCloud: p.backendType === 2
      });
    }
  } else {
    for (const sp of sidebarProjects) {
      if (!sp?.id || sp.id === 'outside-of-project' || seen.has(sp.id)) continue;
      seen.add(sp.id);
      workspaces.push({
        id: sp.id,
        name: (typeof sp.name === 'string' && sp.name.trim()) ? sp.name.trim() : sp.id,
        folderUri: Array.isArray(sp.folderUris) && sp.folderUris[0] ? sp.folderUris[0] : '',
        isCloud: false
      });
    }
  }

  const lastProjectRaw = core?.storageService?.get?.('new-convo-last-selected-project');
  const lastProjectId = typeof lastProjectRaw === 'string' ? lastProjectRaw.trim() : '';

  return { workspaces, lastProjectId };
}

/**
 * Normalize CSS colors (including oklch/srgb) into hex/rgb strings that xterm.js accepts.
 */
export function normalizeCssColorForXterm(rawColor, doc = globalThis.document) {
  if (!rawColor || typeof rawColor !== 'string') return '';
  const trimmed = rawColor.trim();
  if (!trimmed || trimmed === 'transparent' || /^rgba\(\s*0+\s*,\s*0+\s*,\s*0+\s*,\s*0+(?:\.0+)?\s*\)$/i.test(trimmed)) {
    return '';
  }
  if (/^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(trimmed)) {
    return trimmed;
  }
  const rgbaMatch = trimmed.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([0-9.]+))?\s*\)$/i);
  if (rgbaMatch) {
    if (rgbaMatch[4] !== undefined && Number(rgbaMatch[4]) <= 0) return '';
    return trimmed;
  }
  try {
    const canvas = doc?.createElement?.('canvas');
    if (canvas && typeof canvas.getContext === 'function') {
      canvas.width = 1;
      canvas.height = 1;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.clearRect?.(0, 0, 1, 1);
        ctx.fillStyle = trimmed;
        ctx.fillRect?.(0, 0, 1, 1);
        const data = ctx.getImageData?.(0, 0, 1, 1)?.data;
        if (data && data.length >= 4 && data[3] > 0) {
          return `rgb(${data[0]}, ${data[1]}, ${data[2]})`;
        }
      }
    }
  } catch {}
  return '';
}

/**
 * Build an Antigravity-aligned xterm.js color palette for dark or light mode.
 */
export function buildXtermTheme(isDark = true, bg = '', fg = '') {
  if (isDark) {
    return {
      background: bg || '#181a1f',
      foreground: fg || '#e6edf3',
      cursor: '#60a5fa',
      cursorAccent: '#181a1f',
      selectionBackground: 'rgba(96, 165, 250, 0.28)',
      black: '#1f2328',
      red: '#f87171',
      green: '#4ade80',
      yellow: '#fbbf24',
      blue: '#60a5fa',
      magenta: '#c084fc',
      cyan: '#22d3ee',
      white: '#e6edf3',
      brightBlack: '#6e7681',
      brightRed: '#fca5a5',
      brightGreen: '#86efac',
      brightYellow: '#fde68a',
      brightBlue: '#93c5fd',
      brightMagenta: '#d8b4fe',
      brightCyan: '#67e8f9',
      brightWhite: '#ffffff'
    };
  }
  return {
    background: bg || '#fafafa',
    foreground: fg || '#1f2328',
    cursor: '#2563eb',
    cursorAccent: '#fafafa',
    selectionBackground: 'rgba(37, 99, 235, 0.18)',
    black: '#24292f',
    red: '#cf222e',
    green: '#1a7f37',
    yellow: '#9a6700',
    blue: '#0969da',
    magenta: '#8250df',
    cyan: '#1b7c83',
    white: '#6e7781',
    brightBlack: '#57606a',
    brightRed: '#a40e26',
    brightGreen: '#116329',
    brightYellow: '#7d4e00',
    brightBlue: '#0550ae',
    brightMagenta: '#6639ba',
    brightCyan: '#3192aa',
    brightWhite: '#1f2328'
  };
}

function utf8ToBase64(str) {
  const txt = String(str ?? '');
  if (!txt) return '';
  if (typeof globalThis.TextEncoder === 'function' && typeof globalThis.btoa === 'function') {
    const bytes = new globalThis.TextEncoder().encode(txt);
    let bin = '';
    const step = 8192;
    for (let i = 0; i < bytes.length; i += step) {
      bin += String.fromCharCode(...bytes.subarray(i, i + step));
    }
    return globalThis.btoa(bin);
  }
  if (typeof globalThis.Buffer === 'function') {
    return globalThis.Buffer.from(txt, 'utf8').toString('base64');
  }
  return '';
}

function base64ToBytes(b64) {
  if (!b64 || typeof b64 !== 'string') return new Uint8Array(0);
  if (typeof globalThis.atob === 'function') {
    const bin = globalThis.atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  }
  if (typeof globalThis.Buffer === 'function') {
    return new Uint8Array(globalThis.Buffer.from(b64, 'base64'));
  }
  return new Uint8Array(0);
}

function buildTerminalCss() {
  return `
${buildAgyThemeTokensCss(`[${TERMINAL_PAGE_ATTR}="true"], [${TERMINAL_SIDEBAR_ATTR}="true"], [${TERMINAL_NEW_CONV_BAR_ATTR}="true"], [${WS_TERM_GROUP_ATTR}]`)}
    [${TERMINAL_HOST_ATTR}="true"] {
      position: relative !important;
      z-index: 1 !important;
      isolation: isolate !important;
      overflow: hidden !important;
    }
    [${TERMINAL_HOST_ATTR}="true"] > :not([${TERMINAL_PAGE_ATTR}="true"]) {
      visibility: hidden !important;
      pointer-events: none !important;
    }
    html[${TERMINAL_OPEN_HTML_ATTR}="true"] .agy-floating-composer-host,
    html[${TERMINAL_OPEN_HTML_ATTR}="true"] [data-testid="aux-pane-floating-composer-host"],
    html[${TERMINAL_OPEN_HTML_ATTR}="true"] [data-testid="aux-pane-floating-composer"] {
      display: none !important;
      pointer-events: none !important;
    }

    [${TERMINAL_NEW_CONV_BAR_ATTR}="true"] {
      display: flex;
      justify-content: center;
      width: 100%;
      margin: 0 auto 10px;
      font-family: var(--agy-font-sans);
      font-size: 12px;
      box-sizing: border-box;
    }
    .agy-term-mode-group {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 3px;
      border-radius: 9999px;
      background: var(--secondary, var(--agy-subtle));
      border: 1px solid var(--agy-hairline);
    }
    .agy-term-mode-pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      height: 26px;
      padding: 0 11px;
      border-radius: 9999px;
      border: none;
      background: transparent;
      color: var(--muted-foreground, var(--agy-muted));
      font: inherit;
      font-weight: 500;
      cursor: pointer;
      transition: background-color 120ms ease, color 120ms ease, box-shadow 120ms ease;
    }
    .agy-term-mode-pill.is-active {
      background: var(--card, var(--agy-bg));
      color: var(--foreground, var(--agy-text));
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06);
    }
    .agy-term-mode-pill:not(.is-active):hover {
      color: var(--foreground, var(--agy-text));
    }

    [${WS_TERM_BTN_ATTR}="true"] {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 24px;
      height: 24px;
      padding: 0;
      border: none;
      border-radius: 9999px;
      background: transparent;
      color: var(--muted-foreground, #8e8e93);
      opacity: 0;
      cursor: pointer;
      flex-shrink: 0;
      transition: background-color 120ms ease, color 120ms ease, opacity 120ms ease;
    }
    [data-sidebar-section-drop-id]:hover [${WS_TERM_BTN_ATTR}="true"],
    [data-sidebar-section-drop-id]:focus-within [${WS_TERM_BTN_ATTR}="true"],
    [${WS_TERM_BTN_ATTR}="true"]:focus-visible {
      opacity: 1;
    }
    [${WS_TERM_BTN_ATTR}="true"]:hover,
    [${WS_TERM_BTN_ATTR}="true"]:focus-visible {
      opacity: 1;
      background: var(--sidebar-secondary, rgba(127, 127, 127, 0.18));
      color: var(--foreground, inherit);
      outline: none;
    }

    [${TERMINAL_SIDEBAR_ATTR}="true"] {
      display: flex;
      flex-direction: column;
      padding: 4px 8px 6px;
      gap: 2px;
      font-family: var(--agy-font-sans);
    }
    .agy-term-sb-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 2px 4px;
      min-height: 24px;
    }
    .agy-term-sb-toggle {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      border: none;
      background: transparent;
      color: var(--muted-foreground, var(--agy-muted));
      font: inherit;
      font-size: 12px;
      font-weight: 450;
      padding: 2px 4px;
      border-radius: 4px;
      cursor: pointer;
    }
    .agy-term-sb-toggle:hover {
      color: var(--foreground, var(--agy-text));
    }
    .agy-term-sb-add {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 22px;
      height: 22px;
      border: none;
      border-radius: 9999px;
      background: transparent;
      color: var(--muted-foreground, var(--agy-muted));
      cursor: pointer;
    }
    .agy-term-sb-add:hover {
      background: var(--sidebar-secondary, var(--agy-sidebar-active-bg));
      color: var(--foreground, var(--agy-text));
    }
    .agy-term-sb-row {
      display: flex;
      align-items: center;
      gap: 6px;
      width: 100%;
      padding: 5px 8px;
      min-height: 30px;
      border-radius: 7px;
      color: var(--sidebar-foreground, var(--secondary-foreground, var(--agy-sidebar-text)));
      font-size: 13px;
      font-weight: 400;
      line-height: 18px;
      cursor: pointer;
      user-select: none;
      box-sizing: border-box;
      transition: background-color 120ms ease, color 120ms ease;
    }
    .agy-term-sb-row:hover {
      background: var(--sidebar-muted, rgba(127, 127, 127, 0.12));
      color: var(--foreground, var(--agy-sidebar-active-text));
    }
    .agy-term-sb-row[aria-current="page"],
    .agy-term-sb-row[data-selected="true"] {
      background: var(--sidebar-secondary, var(--sidebar-accent, var(--agy-sidebar-active-bg)));
      color: var(--sidebar-accent-foreground, var(--foreground, var(--agy-sidebar-active-text)));
      font-weight: 450;
    }
    .agy-term-sb-icon {
      position: relative;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 16px;
      height: 16px;
      flex-shrink: 0;
      color: var(--muted-foreground, currentColor);
    }
    .agy-term-sb-row:hover .agy-term-sb-icon,
    .agy-term-sb-row[aria-current="page"] .agy-term-sb-icon,
    .agy-term-sb-row[data-selected="true"] .agy-term-sb-icon {
      color: currentColor;
    }
    .agy-term-sb-status-dot {
      position: absolute;
      right: -2px;
      bottom: -1px;
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: var(--agy-ok);
      box-shadow: 0 0 0 1.5px var(--sidebar, var(--agy-bg));
    }
    .agy-term-sb-status-dot.is-working {
      background: var(--agy-accent);
      animation: agyTermPulse 1.2s ease-in-out infinite;
    }
    .agy-term-sb-status-dot.is-blocked {
      background: var(--agy-warn);
      animation: agyTermPulse 1.2s ease-in-out infinite;
    }
    .agy-term-sb-status-dot.is-error {
      background: var(--agy-err);
    }
    .agy-term-sb-status-dot.is-exited {
      display: none;
    }
    .agy-term-sb-row[data-session-activity="working"] .agy-term-sb-icon {
      color: var(--agy-accent);
    }
    .agy-term-sb-row[data-session-status="exited"] .agy-term-sb-icon,
    .agy-term-sb-row[data-session-status="exited"] .agy-term-sb-title {
      opacity: 0.6;
    }
    .agy-term-sb-state {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      flex-shrink: 0;
    }
    .agy-term-spinner {
      width: 14px;
      height: 14px;
      display: block;
      color: var(--agy-accent);
      animation: agyTermSpin 0.85s linear infinite;
      flex-shrink: 0;
    }
    .agy-term-spinner.is-sm {
      width: 12px;
      height: 12px;
    }
    .agy-term-sb-pill {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      padding: 1px 6px;
      border-radius: 9999px;
      font-size: 10.5px;
      font-weight: 500;
      line-height: 14px;
      white-space: nowrap;
    }
    .agy-term-sb-pill.is-blocked {
      color: var(--agy-warn);
      background: var(--agy-warn-soft);
      border: 1px solid var(--agy-warn-border);
    }
    .agy-term-sb-pill.is-exited {
      color: var(--muted-foreground, var(--agy-muted));
      opacity: 0.78;
      padding: 0 2px;
      font-weight: 400;
    }
    .agy-term-sb-row:hover .agy-term-sb-pill.is-exited,
    .agy-term-sb-row:focus-within .agy-term-sb-pill.is-exited,
    .agy-term-sb-row[aria-current="page"] .agy-term-sb-pill.is-exited,
    .agy-term-sb-row[data-selected="true"] .agy-term-sb-pill.is-exited {
      display: none;
    }
    .agy-term-sb-badge-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      flex-shrink: 0;
    }
    .agy-term-sb-badge-dot.is-done {
      background: var(--agy-ok);
    }
    .agy-term-sb-badge-dot.is-error {
      background: var(--agy-err);
    }
    .agy-term-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      flex-shrink: 0;
      background: var(--agy-ok);
    }
    .agy-term-dot.is-blocked {
      background: var(--agy-warn);
      animation: agyTermPulse 1.2s ease-in-out infinite;
    }
    .agy-term-dot.is-error {
      background: var(--agy-err);
    }
    .agy-term-dot.is-exited {
      background: var(--agy-muted);
      opacity: 0.5;
    }
    .agy-term-sb-title {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .agy-term-sb-input {
      flex: 1;
      min-width: 0;
      height: 20px;
      padding: 0 4px;
      border: 1px solid var(--agy-accent);
      border-radius: 4px;
      background: var(--agy-bg);
      color: var(--agy-text);
      font: inherit;
      font-size: 12.5px;
      outline: none;
    }
    .agy-term-sb-actions {
      display: none;
      align-items: center;
      gap: 2px;
      flex-shrink: 0;
    }
    .agy-term-sb-row:hover .agy-term-sb-actions,
    .agy-term-sb-row:focus-within .agy-term-sb-actions,
    .agy-term-sb-row[aria-current="page"] .agy-term-sb-actions,
    .agy-term-sb-row[data-selected="true"] .agy-term-sb-actions {
      display: inline-flex;
    }
    .agy-term-sb-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 22px;
      height: 22px;
      border: none;
      border-radius: 9999px;
      background: transparent;
      color: var(--muted-foreground, var(--agy-muted));
      cursor: pointer;
      padding: 0;
      transition: background-color 120ms ease, color 120ms ease;
    }
    .agy-term-sb-btn:hover {
      background: var(--sidebar-secondary, rgba(127, 127, 127, 0.18));
      color: var(--foreground, var(--agy-text));
    }
    [${WS_TERM_GROUP_ATTR}] {
      display: flex;
      flex-direction: column;
      gap: 2px;
      width: 100%;
      font-family: var(--agy-font-sans);
    }
    [${WS_TERM_GROUP_ATTR}][data-inline-host="empty-workspace"] .agy-term-sb-row.is-inline {
      padding: 5px 8px;
      min-height: 30px;
      font-size: 13px;
      line-height: 18px;
      border-radius: 7px;
    }
    [${WS_TERM_GROUP_ATTR}][data-inline-host="native-project"] .agy-term-sb-row.is-inline {
      margin-left: var(--agy-conv-ml, 0px);
      margin-right: var(--agy-conv-mr, 0px);
      padding-top: var(--agy-conv-pt, 5px);
      padding-bottom: var(--agy-conv-pb, 5px);
      padding-left: var(--agy-conv-pl, 24px);
      padding-right: var(--agy-conv-pr, 8px);
      min-height: var(--agy-conv-h, 30px);
      font-size: var(--agy-conv-fs, 13px);
      line-height: var(--agy-conv-lh, 18px);
      font-weight: var(--agy-conv-fw, 400);
      border-radius: var(--agy-conv-radius, 7px);
    }
    [${WS_TERM_GROUP_ATTR}][data-virtual-inline="true"] {
      position: absolute;
      top: 0;
      left: 0;
      width: 100%;
      box-sizing: border-box;
      z-index: 1;
    }

    [${TERMINAL_PAGE_ATTR}="true"] {
      position: absolute;
      inset: 0;
      z-index: 9998;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      overscroll-behavior: contain;
      background: var(--agy-bg);
      color: var(--agy-text);
      font-family: var(--agy-font-sans);
      font-size: 13px;
      -webkit-font-smoothing: antialiased;
    }
    [${TERMINAL_PAGE_ATTR}="true"][data-fixed="true"] {
      position: fixed;
      z-index: 41;
    }
    [${TERMINAL_PAGE_ATTR}="true"] *,
    [${TERMINAL_PAGE_ATTR}="true"] *::before,
    [${TERMINAL_PAGE_ATTR}="true"] *::after {
      box-sizing: border-box;
    }
    .agy-term-topbar {
      height: 40px;
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 0 10px 0 12px;
      border-block-end: 1px solid var(--agy-hairline);
      background: var(--agy-bg);
      -webkit-app-region: drag;
      app-region: drag;
    }
    .agy-term-tabs-wrap {
      display: flex;
      align-items: center;
      gap: 2px;
      min-width: 0;
      flex: 1;
      overflow-x: auto;
      -webkit-app-region: no-drag;
      app-region: no-drag;
    }
    .agy-term-tab {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      max-width: 210px;
      height: 28px;
      padding: 0 6px 0 10px;
      border-radius: 7px;
      border: none;
      background: transparent;
      color: var(--muted-foreground, var(--agy-muted));
      font: inherit;
      font-size: 12.5px;
      font-weight: 450;
      cursor: pointer;
      flex-shrink: 0;
      transition: background-color 120ms ease, color 120ms ease;
    }
    .agy-term-tab:hover {
      background: var(--secondary, var(--agy-hover));
      color: var(--foreground, var(--agy-text));
    }
    .agy-term-tab[aria-selected="true"] {
      background: var(--secondary, var(--agy-hover));
      color: var(--foreground, var(--agy-text));
      font-weight: 500;
    }
    .agy-term-tab-label {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .agy-term-tab-close {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 18px;
      height: 18px;
      border: none;
      border-radius: 9999px;
      background: transparent;
      color: inherit;
      opacity: 0;
      padding: 0;
      cursor: pointer;
      transition: opacity 100ms ease, background-color 120ms ease;
    }
    .agy-term-tab:hover .agy-term-tab-close,
    .agy-term-tab[aria-selected="true"] .agy-term-tab-close {
      opacity: 0.7;
    }
    .agy-term-tab-close:hover {
      opacity: 1 !important;
      background: var(--agy-hover);
    }
    .agy-term-controls {
      display: flex;
      align-items: center;
      gap: 4px;
      flex-shrink: 0;
      -webkit-app-region: no-drag;
      app-region: no-drag;
    }
    .agy-term-cwd-label {
      max-width: 220px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      padding-inline: 6px;
      color: var(--muted-foreground, var(--agy-muted));
      font-family: var(--agy-font-mono);
      font-size: 11.5px;
    }
    .agy-term-exited-badge {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      height: 22px;
      padding: 0 8px;
      border-radius: 9999px;
      font-size: 11px;
      font-weight: 500;
      border: 1px solid var(--agy-border);
      background: var(--secondary, var(--agy-subtle));
      color: var(--muted-foreground, var(--agy-muted));
    }
    .agy-term-ghost-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      height: 28px;
      min-width: 28px;
      padding: 0 7px;
      border-radius: 7px;
      border: none;
      background: transparent;
      color: var(--muted-foreground, var(--agy-muted));
      font: inherit;
      font-size: 12px;
      font-weight: 450;
      cursor: pointer;
      transition: background-color 120ms ease, color 120ms ease;
    }
    .agy-term-ghost-btn:hover {
      background: var(--secondary, var(--agy-hover));
      color: var(--foreground, var(--agy-text));
    }
    .agy-term-ghost-btn.is-danger:hover {
      color: var(--agy-err);
      background: var(--agy-err-soft);
    }
    .agy-term-primary-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      height: 28px;
      padding: 0 11px;
      border-radius: 7px;
      border: none;
      background: var(--agy-accent);
      color: var(--agy-accent-fg);
      font: inherit;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
    }
    .agy-term-primary-btn:hover {
      opacity: 0.92;
    }
    .agy-term-launcher {
      position: absolute;
      top: 44px;
      left: 12px;
      z-index: 20;
      width: 280px;
      padding: 12px;
      border-radius: 10px;
      background: var(--popover, var(--agy-popover));
      border: 1px solid var(--border, var(--agy-popover-border));
      box-shadow: var(--agy-shadow-popover);
      backdrop-filter: blur(16px);
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .agy-term-launcher label {
      font-size: 11.5px;
      color: var(--muted-foreground, var(--agy-muted));
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .agy-term-launcher select,
    .agy-term-launcher input {
      width: 100%;
      height: 30px;
      padding: 0 8px;
      border-radius: 7px;
      border: 1px solid var(--border, var(--agy-border));
      background: var(--background, var(--agy-bg));
      color: var(--foreground, var(--agy-text));
      font: inherit;
      font-size: 12.5px;
      outline: none;
    }
    .agy-term-launcher select:focus,
    .agy-term-launcher input:focus {
      border-color: var(--agy-accent);
    }
    .agy-term-launcher-actions {
      display: flex;
      justify-content: flex-end;
      gap: 6px;
      padding-top: 2px;
    }
    .agy-term-body {
      position: relative;
      flex: 1;
      min-height: 0;
      padding: 12px 16px 14px;
      overflow: hidden;
      overscroll-behavior: contain;
      background: var(--agy-bg);
    }
    .agy-term-viewport {
      position: relative;
      width: 100%;
      height: 100%;
      overflow: hidden;
      contain: layout paint style;
    }
    .agy-term-pane {
      width: 100%;
      height: 100%;
      overflow: hidden;
      contain: layout paint style;
    }
    .agy-term-loading {
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      pointer-events: none;
      color: var(--muted-foreground, var(--agy-muted));
      font-family: var(--agy-font-mono);
      font-size: 12px;
      opacity: 0.85;
    }
    .agy-term-loading-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: var(--agy-accent);
      animation: agyTermPulse 1s ease-in-out infinite;
    }
    @keyframes agyTermPulse {
      0%, 100% { opacity: 0.35; }
      50% { opacity: 1; }
    }
    @keyframes agyTermSpin {
      to { transform: rotate(360deg); }
    }
    @media (prefers-reduced-motion: reduce) {
      .agy-term-spinner,
      .agy-term-sb-status-dot.is-working,
      .agy-term-sb-status-dot.is-blocked,
      .agy-term-dot.is-blocked,
      .agy-term-loading-dot {
        animation: none;
      }
    }
    .agy-term-viewport .xterm {
      height: 100%;
      overscroll-behavior: contain;
    }
    [${TERMINAL_PAGE_ATTR}="true"] .xterm .xterm-scrollable-element > .scrollbar > .slider {
      background: var(--agy-scrollbar-thumb) !important;
      border-radius: 999px;
    }
    [${TERMINAL_PAGE_ATTR}="true"] .xterm-viewport {
      overscroll-behavior: contain;
    }
${buildAgyScrollbarCss(`[${TERMINAL_PAGE_ATTR}="true"] .xterm-viewport`)}
    .agy-term-banner {
      padding: 8px 12px;
      border-block-end: 1px solid var(--agy-err-border);
      background: var(--agy-err-soft);
      color: var(--agy-err);
      font-size: 12px;
      flex-shrink: 0;
    }
    [data-agy-terminal-toast="true"] {
      position: fixed;
      right: 16px;
      bottom: 16px;
      z-index: 10020;
      max-width: 360px;
      padding: 9px 12px;
      border-radius: var(--agy-radius-card);
      border: 1px solid var(--agy-err-border);
      background: var(--agy-popover);
      color: var(--agy-err);
      box-shadow: var(--agy-shadow-popover);
      font-family: var(--agy-font-sans);
      font-size: 12px;
      line-height: 1.4;
    }
  `;
}

/**
 * Create the native Pi/Terminal conversation widget integrated into Antigravity.
 */
export function createTerminalPageWidget({
  doc = globalThis.document,
  version = '0.1.0',
  bundleHash = '',
  enabled = () => true,
  callBridge = null,
  onBeforeOpen = null,
  onAvailabilityChange = null,
  onSessionsChange = null,
  TerminalClass = null,
  FitAddonClass = null
} = {}) {
  const win = doc?.defaultView || globalThis.window || null;
  let disposed = false;
  let syncing = false;
  let lastSessionsSig = '';
  let styleEl = null;
  let xtermStyleEl = null;
  let pageEl = null;
  let hostEl = null;
  let sidebarEl = null;
  let newConvBarEl = null;
  let toastEl = null;
  let toastTimer = null;
  let observer = null;
  let themeObserver = null;
  let resizeObserver = null;
  let resizeTimer = null;
  let syncTimer = null;
  let lastRoutePath = String(globalThis.location?.pathname || '');
  let runtimeLoaded = false;
  let runtimeLoadPromise = null;
  let idlePreloadHandle = null;
  let idlePreloadIsIdleCb = false;

  let termInstance = null;
  let fitAddonInstance = null;
  let termDataDisposable = null;
  let viewportEl = null;
  let loadingEl = null;
  let loadingTimer = null;
  let boundTermSessionId = '';
  let pendingAttach = null;
  let attachRequestSeq = 0;
  let initialListLoaded = false;
  let listInFlight = false;
  let listRetryTimer = null;
  let lastListAttemptAt = 0;
  let lastSidebarRenderSig = '';
  const sessionViews = new Map();
  const earlyDataBuffers = new Map();
  const prevActivityById = new Map();
  const unreadActivityById = new Map();
  let applyingVirtualLayout = false;
  let virtualContainerObserver = null;
  let observedVirtualContainer = null;
  let observedScrollList = null;
  let virtualResyncRaf = null;

  const parseTransformTranslateY = raw => {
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
  };

  const getVirtualItemBaseY = (el, containerRect = null) => {
    if (!el) return null;
    const ty = parseTransformTranslateY(el.style?.transform || '');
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
  };

  const getVirtualItemHeight = el => {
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
  };

  const onVirtualListScroll = () => {
    if (!disposed) scheduleVirtualResync();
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
    if (disposed || virtualResyncRaf !== null) return;
    const run = () => {
      virtualResyncRaf = null;
      if (disposed) return;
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
        if (disposed || applyingVirtualLayout) return;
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

  const reconcileSessionActivities = sessions => {
    const liveIds = new Set();
    for (const s of sessions || []) {
      if (!s?.id) continue;
      liveIds.add(s.id);
      const isRunning = s.status === 'running';
      const cur = isRunning ? (s.activity || 'idle') : 'exited';
      const prev = prevActivityById.get(s.id);
      const isViewed = Boolean(state.open && state.activeId === s.id);
      if (!isRunning || cur === 'working' || cur === 'blocked' || cur === 'idle' || isViewed) {
        unreadActivityById.delete(s.id);
      } else if ((cur === 'done' || cur === 'error') && prev !== cur) {
        unreadActivityById.set(s.id, cur);
      }
      prevActivityById.set(s.id, cur);
    }
    for (const id of [...prevActivityById.keys()]) {
      if (!liveIds.has(id)) {
        prevActivityById.delete(id);
        unreadActivityById.delete(id);
      }
    }
  };

  const resolveVisualActivity = sess => {
    if (!sess || sess.status !== 'running') return 'exited';
    const act = sess.activity || 'idle';
    if (act === 'working') return 'working';
    if (act === 'blocked') return 'blocked';
    const unread = unreadActivityById.get(sess.id);
    if (unread === 'error') return 'error';
    if (unread === 'done') return 'done';
    return 'idle';
  };

  const formatSessionTooltip = (sess, visualActivity) => {
    const statusLabels = {
      working: '运行中',
      blocked: '等待确认',
      done: '已完成',
      error: '出错',
      idle: '在线',
      exited: '已退出'
    };
    const label = statusLabels[visualActivity] || '在线';
    const title = String(sess?.title || 'Pi').trim() || 'Pi';
    const rawMsg = typeof sess?.activityMessage === 'string' ? sess.activityMessage.trim() : '';
    const msg = rawMsg && rawMsg !== title ? ` (${rawMsg})` : '';
    const head = `${title} · ${label}${msg} — ${sess?.cwd || ''}`;
    const summary = typeof sess?.summary === 'string' ? sess.summary.trim() : '';
    return summary && summary !== title ? `${head}\n${summary}` : head;
  };

  const state = {
    open: false,
    activeId: '',
    available: true,
    unavailableReason: '',
    sessions: [],
    config: { defaultPreset: 'pi', customCommand: '', fontSize: 13 },
    sidebarCollapsed: false,
    renamingId: '',
    launcherOpen: false,
    errorText: '',
    loadingText: '',
    creating: false
  };

  const invokeBridge = async (action, params = {}) => {
    if (disposed || typeof callBridge !== 'function') {
      return { ok: false, error: 'Bridge unavailable' };
    }
    try {
      return await callBridge(action, params);
    } catch (err) {
      return { ok: false, error: err?.message || String(err) };
    }
  };

  const isEnabled = () => {
    if (disposed || !state.available) return false;
    try {
      return Boolean(enabled());
    } catch {
      return false;
    }
  };

  const showTransientError = msg => {
    if (disposed || !msg || !doc?.body) return;
    ensureStyle();
    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    if (!toastEl || !toastEl.isConnected) {
      toastEl = createAgyEl('div', {
        doc,
        attrs: {
          'data-agy-terminal-toast': 'true',
          'data-testid': 'agy-terminal-toast',
          role: 'alert'
        }
      });
      doc.body.appendChild(toastEl);
    }
    toastEl.textContent = String(msg);
    toastTimer = setTimeout(() => {
      toastTimer = null;
      try { toastEl?.remove?.(); } catch {}
      toastEl = null;
    }, 4000);
    toastTimer.unref?.();
  };

  const detectDarkMode = () => {
    const htmlCls = doc?.documentElement?.className || '';
    const bodyCls = doc?.body?.className || '';
    if (/\bdark\b/i.test(htmlCls) || /\bdark\b/i.test(bodyCls)) return true;
    if (/\blight\b/i.test(htmlCls) || /\blight\b/i.test(bodyCls)) return false;
    try {
      return Boolean(win?.matchMedia?.('(prefers-color-scheme: dark)')?.matches);
    } catch {
      return true;
    }
  };

  const currentXtermTheme = () => {
    const isDark = detectDarkMode();
    let bg = '';
    let fg = '';
    try {
      if (pageEl && typeof win?.getComputedStyle === 'function') {
        const cs = win.getComputedStyle(pageEl);
        bg = normalizeCssColorForXterm(cs?.backgroundColor, doc);
        fg = normalizeCssColorForXterm(cs?.color, doc);
      }
    } catch {}
    return buildXtermTheme(isDark, bg, fg);
  };

  const ensureStyle = () => {
    if (styleEl && styleEl.isConnected) return;
    const existing = doc?.querySelector?.(`style[${TERMINAL_STYLE_ATTR}="true"]`);
    if (existing) {
      styleEl = existing;
      return;
    }
    const target = doc?.head || doc?.documentElement;
    if (!target || typeof doc?.createElement !== 'function') return;
    const style = doc.createElement('style');
    style.setAttribute(TERMINAL_STYLE_ATTR, 'true');
    style.textContent = buildTerminalCss();
    target.appendChild(style);
    styleEl = style;
  };

  const ensureXtermCss = cssText => {
    if (!cssText || (xtermStyleEl && xtermStyleEl.isConnected)) return;
    const existing = doc?.querySelector?.(`style[${XTERM_STYLE_ATTR}="true"]`);
    if (existing) {
      xtermStyleEl = existing;
      return;
    }
    const target = doc?.head || doc?.documentElement;
    if (!target || typeof doc?.createElement !== 'function') return;
    const style = doc.createElement('style');
    style.setAttribute(XTERM_STYLE_ATTR, 'true');
    style.textContent = cssText;
    target.appendChild(style);
    xtermStyleEl = style;
  };

  const resolvePageHost = () => {
    const sheet = doc?.querySelector?.('.agy-sheet');
    if (sheet) return { host: sheet, fixed: false };
    const mainBody = doc?.querySelector?.('[data-main-content-body]');
    if (mainBody) return { host: mainBody, fixed: false };
    const splitMain = doc?.querySelector?.('[data-testid="sidebar-split"] > :nth-child(2)');
    if (splitMain) return { host: splitMain, fixed: false };
    return { host: doc?.body || null, fixed: true };
  };

  const detachActiveViewBinding = () => {
    if (resizeTimer) {
      clearTimeout(resizeTimer);
      resizeTimer = null;
    }
    try { resizeObserver?.disconnect?.(); } catch {}
    resizeObserver = null;
    try { termDataDisposable?.dispose?.(); } catch {}
    termDataDisposable = null;
    boundTermSessionId = '';
    termInstance = null;
    fitAddonInstance = null;
  };

  const cancelViewWriteRaf = view => {
    if (!view || view.writeRaf === null || view.writeRaf === undefined) return;
    if (typeof win?.cancelAnimationFrame === 'function') {
      try { win.cancelAnimationFrame(view.writeRaf); } catch {}
    }
    view.writeRaf = null;
  };

  const flushViewWriteQueue = view => {
    cancelViewWriteRaf(view);
    if (!view || !Array.isArray(view.writeQueue) || view.writeQueue.length === 0) {
      if (view) {
        view.writeQueue = [];
        view.writeQueueBytes = 0;
      }
      return;
    }
    const queue = view.writeQueue;
    const totalBytes = view.writeQueueBytes || 0;
    view.writeQueue = [];
    view.writeQueueBytes = 0;
    if (!view.term) return;
    let payload = queue[0];
    if (queue.length > 1) {
      const size = totalBytes > 0 ? totalBytes : queue.reduce((sum, b) => sum + b.length, 0);
      payload = new Uint8Array(size);
      let offset = 0;
      for (const chunk of queue) {
        payload.set(chunk, offset);
        offset += chunk.length;
      }
    }
    view.term.write(payload);
    view.hasOutput = true;
    if (state.open && state.activeId === view.id) {
      clearLoadingIndicator();
    }
  };

  const disposeSessionView = id => {
    const view = sessionViews.get(id);
    if (!view) return;
    sessionViews.delete(id);
    cancelViewWriteRaf(view);
    view.writeQueue = [];
    view.writeQueueBytes = 0;
    if (boundTermSessionId === id || termInstance === view.term) {
      detachActiveViewBinding();
    }
    try { view.dataDisposable?.dispose?.(); } catch {}
    view.dataDisposable = null;
    try { view.term?.dispose?.(); } catch {}
    try { view.paneEl?.remove?.(); } catch {}
  };

  const disposeAllSessionViews = () => {
    for (const id of [...sessionViews.keys()]) {
      disposeSessionView(id);
    }
    detachActiveViewBinding();
    viewportEl = null;
  };

  const pruneSessionViews = () => {
    const liveById = new Map(state.sessions.map(s => [s.id, s]));
    for (const [id, view] of [...sessionViews.entries()]) {
      const sess = liveById.get(id);
      if (!sess) {
        disposeSessionView(id);
        continue;
      }
      if (sess.generation !== undefined && Number(sess.generation) !== Number(view.generation || 1)) {
        disposeSessionView(id);
      }
    }
  };

  const hideOtherPanes = (viewport, keepId = '') => {
    for (const view of sessionViews.values()) {
      if (view.id === keepId) continue;
      if (view.paneEl && view.paneEl.style) {
        view.paneEl.style.display = 'none';
      }
    }
    if (viewport && !keepId) {
      for (const child of [...(viewport.children || [])]) {
        if (child.style) child.style.display = 'none';
      }
    }
  };

  const clearLoadingIndicator = () => {
    state.loadingText = '';
    if (loadingTimer) {
      clearTimeout(loadingTimer);
      loadingTimer = null;
    }
    if (loadingEl) {
      try { loadingEl.remove(); } catch {}
      loadingEl = null;
    }
  };

  const setLoadingIndicator = text => {
    if (loadingTimer) {
      clearTimeout(loadingTimer);
      loadingTimer = null;
    }
    const clean = typeof text === 'string' ? text.trim() : '';
    state.loadingText = clean;
    if (!clean || !state.open || !pageEl) {
      if (loadingEl) {
        try { loadingEl.remove(); } catch {}
        loadingEl = null;
      }
      return;
    }
    const body = pageEl.querySelector?.('.agy-term-body');
    if (!body) return;
    if (!loadingEl || !loadingEl.isConnected || loadingEl.parentElement !== body) {
      try { loadingEl?.remove?.(); } catch {}
      loadingEl = createAgyEl('div', {
        doc,
        cls: 'agy-term-loading',
        attrs: { 'data-testid': 'agy-term-loading' }
      },
        createAgyEl('span', { doc, cls: 'agy-term-loading-dot' }),
        createAgyEl('span', { doc, text: clean })
      );
      body.appendChild(loadingEl);
    } else if (loadingEl.children?.[1]) {
      loadingEl.children[1].textContent = clean;
    }
    loadingTimer = setTimeout(() => {
      loadingTimer = null;
      clearLoadingIndicator();
    }, 1500);
    loadingTimer.unref?.();
  };

  const estimateGridSize = viewport => {
    const w = Number(viewport?.clientWidth || 0);
    const h = Number(viewport?.clientHeight || 0);
    if (w > 100 && h > 60) {
      const fontSize = state.config?.fontSize || 13;
      const cellW = fontSize * 0.605;
      const cellH = fontSize * 1.22;
      return {
        cols: Math.max(20, Math.min(500, Math.floor(w / cellW))),
        rows: Math.max(5, Math.min(200, Math.floor(h / cellH)))
      };
    }
    return {
      cols: termInstance?.cols || 120,
      rows: termInstance?.rows || 36
    };
  };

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

  const ensureXtermRuntime = async () => {
    if (TerminalClass) return true;
    const hasGlobal = Boolean(
      globalThis.Terminal && (globalThis.FitAddon?.FitAddon || globalThis.FitAddon)
    );
    if (runtimeLoaded && hasGlobal) return true;
    if (runtimeLoadPromise) return runtimeLoadPromise;
    runtimeLoadPromise = (async () => {
      const res = await invokeBridge('terminal.ensureRuntime', { expectMissing: true });
      if (!res?.ok) {
        state.errorText = res?.error || '无法加载 xterm 终端运行时';
        return false;
      }
      if (res.css) ensureXtermCss(res.css);
      runtimeLoaded = true;
      return Boolean(globalThis.Terminal);
    })().finally(() => {
      runtimeLoadPromise = null;
    });
    return runtimeLoadPromise;
  };

  const cancelIdlePreload = () => {
    if (idlePreloadHandle === null) return;
    if (idlePreloadIsIdleCb && typeof globalThis.cancelIdleCallback === 'function') {
      try { globalThis.cancelIdleCallback(idlePreloadHandle); } catch {}
    } else {
      clearTimeout(idlePreloadHandle);
    }
    idlePreloadHandle = null;
    idlePreloadIsIdleCb = false;
  };

  const scheduleIdlePreload = () => {
    if (disposed || TerminalClass || runtimeLoaded || runtimeLoadPromise || idlePreloadHandle !== null) return;
    if (!state.available || !isEnabled()) return;
    const run = () => {
      idlePreloadHandle = null;
      idlePreloadIsIdleCb = false;
      if (disposed || !state.available || !isEnabled() || TerminalClass || runtimeLoaded) return;
      void ensureXtermRuntime();
    };
    if (typeof globalThis.requestIdleCallback === 'function') {
      idlePreloadIsIdleCb = true;
      idlePreloadHandle = globalThis.requestIdleCallback(run, { timeout: 1500 });
    } else {
      idlePreloadIsIdleCb = false;
      idlePreloadHandle = setTimeout(run, 250);
      idlePreloadHandle.unref?.();
    }
  };

  const syncTerminalSize = () => {
    if (!state.open || !state.activeId || !termInstance || !fitAddonInstance) return;
    try {
      fitAddonInstance.fit?.();
      if (Number.isFinite(termInstance.cols) && Number.isFinite(termInstance.rows)) {
        void invokeBridge('terminal.resize', {
          id: state.activeId,
          cols: termInstance.cols,
          rows: termInstance.rows
        });
      }
    } catch {}
  };

  const writeBytesToView = (view, bytes, { coalesce = false } = {}) => {
    if (!view?.term || !bytes || bytes.length === 0) return;
    if (coalesce && Array.isArray(view.writeQueue) && typeof win?.requestAnimationFrame === 'function') {
      view.writeQueue.push(bytes);
      view.writeQueueBytes = (view.writeQueueBytes || 0) + bytes.length;
      if (view.writeQueueBytes >= 65536) {
        flushViewWriteQueue(view);
      } else if (view.writeRaf === null) {
        view.writeRaf = win.requestAnimationFrame(() => {
          view.writeRaf = null;
          flushViewWriteQueue(view);
        });
      }
      return;
    }
    if (Array.isArray(view.writeQueue) && view.writeQueue.length > 0) {
      flushViewWriteQueue(view);
    }
    view.term.write(bytes);
    view.hasOutput = true;
    if (state.open && state.activeId === view.id) {
      clearLoadingIndicator();
    }
  };

  const bindViewListeners = (view, viewport) => {
    if (!view || !view.term) return;
    try { termDataDisposable?.dispose?.(); } catch {}
    try { view.dataDisposable?.dispose?.(); } catch {}
    const d = view.term.onData?.(data => {
      if (!boundTermSessionId || boundTermSessionId !== state.activeId || boundTermSessionId !== view.id || !data) return;
      clearLoadingIndicator();
      const dataBase64 = utf8ToBase64(data);
      if (dataBase64) {
        void invokeBridge('terminal.input', { id: boundTermSessionId, dataBase64 });
      }
    }) || null;
    view.dataDisposable = d;
    termDataDisposable = d;

    try { resizeObserver?.disconnect?.(); } catch {}
    resizeObserver = null;
    if (typeof globalThis.ResizeObserver === 'function' && viewport) {
      resizeObserver = new globalThis.ResizeObserver(() => {
        if (resizeTimer) clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
          resizeTimer = null;
          syncTerminalSize();
        }, 50);
      });
      resizeObserver.observe(viewport);
    }
  };

  const mountXtermInto = async (
    viewport,
    replayBase64,
    boundSessionId,
    replaySeq = 0,
    { clearLoadingOnMount = false, replayGeneration = 1, attachSeq = null } = {}
  ) => {
    detachActiveViewBinding();
    if (
      !viewport ||
      !state.open ||
      state.activeId !== boundSessionId ||
      (attachSeq !== null && attachSeq !== attachRequestSeq)
    ) {
      return;
    }

    const ok = await ensureXtermRuntime();
    if (
      !ok ||
      !state.open ||
      viewport !== viewportEl ||
      state.activeId !== boundSessionId ||
      (attachSeq !== null && attachSeq !== attachRequestSeq)
    ) {
      if (pendingAttach?.id === boundSessionId) pendingAttach = null;
      clearLoadingIndicator();
      renderPage();
      return;
    }

    if (sessionViews.has(boundSessionId)) {
      disposeSessionView(boundSessionId);
    }

    const TermCtor = TerminalClass || globalThis.Terminal;
    const FitCtor = FitAddonClass || globalThis.FitAddon?.FitAddon || globalThis.FitAddon;

    if (typeof TermCtor !== 'function') {
      if (pendingAttach?.id === boundSessionId) pendingAttach = null;
      clearLoadingIndicator();
      const pre = createAgyEl('pre', {
        doc,
        text: 'xterm.js 未就绪，请检查插件资源。',
        style: { margin: '12px', fontFamily: 'var(--agy-font-mono)' }
      });
      hideOtherPanes(viewport, '');
      viewport.appendChild(pre);
      return;
    }

    hideOtherPanes(viewport, boundSessionId);
    const paneEl = createAgyEl('div', {
      doc,
      cls: 'agy-term-pane',
      attrs: { 'data-agy-term-pane': boundSessionId }
    });
    viewport.appendChild(paneEl);

    const term = new TermCtor({
      cursorBlink: true,
      fontSize: state.config?.fontSize || 13,
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
      theme: currentXtermTheme(),
      scrollback: 5000,
      allowProposedApi: true
    });

    let fitAddon = null;
    if (typeof FitCtor === 'function') {
      fitAddon = new FitCtor();
      term.loadAddon?.(fitAddon);
    }

    term.attachCustomKeyEventHandler?.(ev => {
      if (!ev || ev.type !== 'keydown') return true;
      const key = String(ev.key || '').toLowerCase();
      if (ev.metaKey && !ev.ctrlKey && !ev.altKey) {
        if (key === 'c' && term.hasSelection?.()) {
          void copyAgyText(term.getSelection(), doc);
          return false;
        }
        if (key === 'k') {
          term.clear?.();
          return false;
        }
      }
      return true;
    });

    term.open(paneEl);
    const view = {
      id: boundSessionId,
      paneEl,
      term,
      fitAddon,
      dataDisposable: null,
      lastSeq: Number(replaySeq || 0),
      generation: Number(replayGeneration || 1),
      hasOutput: false,
      writeQueue: [],
      writeQueueBytes: 0,
      writeRaf: null
    };
    sessionViews.set(boundSessionId, view);
    termInstance = term;
    fitAddonInstance = fitAddon;
    boundTermSessionId = boundSessionId;

    if (replayBase64) {
      const bytes = base64ToBytes(replayBase64);
      if (bytes.length > 0) {
        writeBytesToView(view, bytes);
      }
    }

    if (pendingAttach && pendingAttach.id === boundSessionId) {
      const buffered = pendingAttach.buffer;
      pendingAttach = null;
      for (const item of buffered) {
        if (item.generation !== undefined && Number(item.generation) !== view.generation) continue;
        const seqNum = Number(item.seq || 0);
        if (seqNum > view.lastSeq && item.dataBase64) {
          const bytes = base64ToBytes(item.dataBase64);
          if (bytes.length > 0) writeBytesToView(view, bytes);
        }
        if (seqNum > view.lastSeq) view.lastSeq = seqNum;
      }
    }

    bindViewListeners(view, viewport);
    syncTerminalSize();
    if (clearLoadingOnMount) {
      clearLoadingIndicator();
    }
    try { term.focus?.(); } catch {}
  };

  const attachAndRenderSession = async sessionId => {
    if (!sessionId) return;
    const reqId = ++attachRequestSeq;
    detachActiveViewBinding();
    pendingAttach = { id: sessionId, buffer: [] };

    state.activeId = sessionId;
    state.errorText = '';
    unreadActivityById.delete(sessionId);
    const cached = sessionViews.get(sessionId) || null;
    if (!cached) {
      state.loadingText = '正在连接终端…';
    } else {
      state.loadingText = '';
    }
    renderSidebarSessions();
    renderPage();

    const viewport = viewportEl || pageEl?.querySelector?.('[data-testid="agy-term-viewport"]');

    if (cached && viewport) {
      hideOtherPanes(viewport, sessionId);
      if (cached.paneEl.parentElement !== viewport) {
        viewport.appendChild(cached.paneEl);
      }
      if (cached.paneEl.style) cached.paneEl.style.display = 'block';
      try {
        if (cached.term.options) {
          cached.term.options.theme = currentXtermTheme();
          cached.term.options.fontSize = state.config?.fontSize || 13;
        }
      } catch {}
      termInstance = cached.term;
      fitAddonInstance = cached.fitAddon;
      boundTermSessionId = sessionId;
      clearLoadingIndicator();
      try {
        cached.fitAddon?.fit?.();
        cached.term.refresh?.(0, Math.max(0, (cached.term.rows || 1) - 1));
        cached.term.focus?.();
      } catch {}

      const cols = cached.term.cols || 120;
      const rows = cached.term.rows || 36;
      const res = await invokeBridge('terminal.attach', {
        id: sessionId,
        cols,
        rows,
        sinceSeq: cached.lastSeq,
        sinceGeneration: cached.generation || 1
      });
      if (disposed || !state.open || state.activeId !== sessionId || reqId !== attachRequestSeq) {
        if (pendingAttach?.id === sessionId) pendingAttach = null;
        return;
      }
      if (!res?.ok) {
        if (pendingAttach?.id === sessionId) pendingAttach = null;
        state.errorText = res?.error || '无法连接终端会话';
        renderPage();
        return;
      }
      const nextGeneration = Number(res.generation || res.session?.generation || cached.generation || 1);
      const generationChanged = nextGeneration !== Number(cached.generation || 1);
      if (res.incremental !== true || generationChanged) {
        if (res.replayBase64 || generationChanged) {
          try { cached.term.reset?.(); } catch {}
        }
        cached.lastSeq = 0;
      }
      cached.generation = nextGeneration;
      if (Array.isArray(res.sessions)) {
        state.sessions = res.sessions;
        reconcileSessionActivities(state.sessions);
        pruneSessionViews();
      }
      if (res.config) state.config = res.config;
      renderSidebarSessions();
      renderPageHeaderOnly();

      if (!sessionViews.has(sessionId)) {
        const activeViewport = viewportEl || pageEl?.querySelector?.('[data-testid="agy-term-viewport"]');
        if (activeViewport) {
          await mountXtermInto(activeViewport, res.replayBase64 || '', sessionId, Number(res.seq || 0), {
            clearLoadingOnMount: true,
            replayGeneration: nextGeneration,
            attachSeq: reqId
          });
        } else if (pendingAttach?.id === sessionId) {
          pendingAttach = null;
        }
        return;
      }

      if (res.replayBase64) {
        const bytes = base64ToBytes(res.replayBase64);
        if (bytes.length > 0) writeBytesToView(cached, bytes);
      }
      const resSeq = Number(res.seq || 0);
      if (resSeq > cached.lastSeq) cached.lastSeq = resSeq;

      if (pendingAttach && pendingAttach.id === sessionId) {
        const buffered = pendingAttach.buffer;
        pendingAttach = null;
        for (const item of buffered) {
          if (item.generation !== undefined && Number(item.generation) !== cached.generation) continue;
          const seqNum = Number(item.seq || 0);
          if (seqNum > cached.lastSeq && item.dataBase64) {
            const bytes = base64ToBytes(item.dataBase64);
            if (bytes.length > 0) writeBytesToView(cached, bytes);
          }
          if (seqNum > cached.lastSeq) cached.lastSeq = seqNum;
        }
      }
      bindViewListeners(cached, viewport);
      syncTerminalSize();
      try { cached.term.focus?.(); } catch {}
      return;
    }

    hideOtherPanes(viewport, '');
    const { cols, rows } = estimateGridSize(viewport);
    const [, res] = await Promise.all([
      ensureXtermRuntime(),
      invokeBridge('terminal.attach', { id: sessionId, cols, rows })
    ]);
    if (disposed || !state.open || state.activeId !== sessionId || reqId !== attachRequestSeq) {
      if (pendingAttach?.id === sessionId) pendingAttach = null;
      return;
    }
    if (!res?.ok) {
      if (pendingAttach?.id === sessionId) pendingAttach = null;
      clearLoadingIndicator();
      state.errorText = res?.error || '无法连接终端会话';
      renderPage();
      return;
    }
    if (Array.isArray(res.sessions)) {
      state.sessions = res.sessions;
      reconcileSessionActivities(state.sessions);
      pruneSessionViews();
    }
    if (res.config) state.config = res.config;
    renderSidebarSessions();
    renderPageHeaderOnly();

    const activeViewport = viewportEl || pageEl?.querySelector?.('[data-testid="agy-term-viewport"]');
    if (activeViewport) {
      await mountXtermInto(activeViewport, res.replayBase64 || '', sessionId, Number(res.seq || 0), {
        clearLoadingOnMount: true,
        replayGeneration: Number(res.generation || res.session?.generation || 1),
        attachSeq: reqId
      });
    } else if (pendingAttach?.id === sessionId) {
      pendingAttach = null;
      clearLoadingIndicator();
    }
  };

  const ensurePageOpen = () => {
    if (!isEnabled()) return false;
    const wasOpen = state.open;
    if (!wasOpen) {
      try { onBeforeOpen?.(); } catch {}
    }
    ensureStyle();
    const { host, fixed } = resolvePageHost();
    if (!host) return false;
    if (hostEl && hostEl !== host) {
      hostEl.removeAttribute?.(TERMINAL_HOST_ATTR);
      pageEl?.remove?.();
      pageEl = null;
      viewportEl = null;
      loadingEl = null;
    }
    hostEl = host;
    if (!fixed) {
      hostEl.setAttribute(TERMINAL_HOST_ATTR, 'true');
    }
    if (!pageEl || !pageEl.isConnected) {
      pageEl = createAgyEl('div', {
        doc,
        attrs: {
          [TERMINAL_PAGE_ATTR]: 'true',
          'data-testid': 'agy-terminal-page',
          'data-browser-occluder': 'true',
          role: 'region',
          'aria-label': 'Pi 终端页面',
          ...(fixed ? { 'data-fixed': 'true' } : {})
        }
      });
      hostEl.appendChild(pageEl);
      viewportEl = null;
      loadingEl = null;
    }
    state.open = true;
    doc?.documentElement?.setAttribute?.(TERMINAL_OPEN_HTML_ATTR, 'true');
    if (!wasOpen) {
      mountNewConvBar();
    }
    return true;
  };

  const hide = () => {
    if (!state.open && !pageEl) return;
    attachRequestSeq += 1;
    const prevId = state.activeId;
    for (const view of sessionViews.values()) {
      flushViewWriteQueue(view);
    }
    state.open = false;
    state.launcherOpen = false;
    pendingAttach = null;
    clearLoadingIndicator();
    detachActiveViewBinding();
    doc?.documentElement?.removeAttribute?.(TERMINAL_OPEN_HTML_ATTR);
    if (pageEl) {
      try { pageEl.remove(); } catch {}
      pageEl = null;
    }
    viewportEl = null;
    loadingEl = null;
    if (hostEl) {
      hostEl.removeAttribute?.(TERMINAL_HOST_ATTR);
      hostEl = null;
    }
    if (prevId) {
      void invokeBridge('terminal.detach', { id: prevId });
    }
    renderSidebarSessions();
    mountNewConvBar();
  };

  const openSession = async sessionId => {
    if (!ensurePageOpen()) return;
    await attachAndRenderSession(sessionId);
  };

  const createAndOpen = async ({ projectId = '', projectName = '', cwd = '', preset, customCommand } = {}) => {
    if (!isEnabled() || state.creating) return null;
    state.creating = true;
    state.errorText = '';
    const wasOpen = state.open;
    const prevActiveId = state.activeId;
    earlyDataBuffers.clear();

    try {
      if (!ensurePageOpen()) return null;
      detachActiveViewBinding();
      const effectivePreset = preset || state.config?.defaultPreset || 'pi';
      state.activeId = '';
      state.loadingText = effectivePreset === 'shell' ? '正在启动 Shell…' : '正在启动 Pi 终端…';
      renderSidebarSessions();
      renderPage();

      const viewport = viewportEl || pageEl?.querySelector?.('[data-testid="agy-term-viewport"]');
      hideOtherPanes(viewport, '');
      const { cols, rows } = estimateGridSize(viewport);
      const runtimePromise = ensureXtermRuntime();
      const res = await invokeBridge('terminal.create', {
        projectId,
        projectName,
        cwd,
        preset,
        customCommand,
        cols,
        rows
      });

      if (disposed) return null;
      if (!res?.ok || !res.session) {
        earlyDataBuffers.clear();
        clearLoadingIndicator();
        const errMsg = res?.error || '创建终端失败';
        if (!wasOpen) {
          state.errorText = '';
          hide();
          showTransientError(errMsg);
        } else {
          state.errorText = errMsg;
          state.activeId = prevActiveId;
          renderSidebarSessions();
          renderPage();
          const prevView = prevActiveId ? sessionViews.get(prevActiveId) : null;
          if (prevView && prevView.paneEl?.style) {
            prevView.paneEl.style.display = 'block';
            termInstance = prevView.term;
            fitAddonInstance = prevView.fitAddon;
            boundTermSessionId = prevActiveId;
            bindViewListeners(prevView, viewportEl);
          }
        }
        return null;
      }

      if (Array.isArray(res.sessions)) {
        state.sessions = res.sessions;
        reconcileSessionActivities(state.sessions);
        pruneSessionViews();
      }
      if (res.config) state.config = res.config;
      notifySessionsIfChanged();

      if (!state.open) {
        earlyDataBuffers.clear();
        renderSidebarSessions();
        return res.session;
      }

      if (res.attached === true) {
        const sid = res.session.id;
        const reqId = ++attachRequestSeq;
        const early = earlyDataBuffers.get(sid) || [];
        earlyDataBuffers.delete(sid);
        pendingAttach = { id: sid, buffer: early };
        state.activeId = sid;
        state.errorText = '';
        renderSidebarSessions();
        renderPage();
        await runtimePromise;
        if (disposed || !state.open || state.activeId !== sid || reqId !== attachRequestSeq) {
          if (pendingAttach?.id === sid) pendingAttach = null;
          return res.session;
        }
        const activeViewport = viewportEl || pageEl?.querySelector?.('[data-testid="agy-term-viewport"]');
        if (activeViewport) {
          await mountXtermInto(activeViewport, res.replayBase64 || '', sid, Number(res.seq || 0), {
            clearLoadingOnMount: res.session.status === 'exited',
            replayGeneration: Number(res.generation || res.session?.generation || 1),
            attachSeq: reqId
          });
        } else if (pendingAttach?.id === sid) {
          pendingAttach = null;
        }
      } else {
        earlyDataBuffers.clear();
        await openSession(res.session.id);
      }
      return res.session;
    } finally {
      state.creating = false;
    }
  };

  const openForWorkspace = async item => {
    const projectId = item?.id || '';
    const projectName = item?.name || '';
    const cwd = item?.folderUri || '';
    return createAndOpen({ projectId, projectName, cwd });
  };

  const openOrCreate = async () => {
    if (!isEnabled()) return;
    if (state.sessions.length > 0) {
      const targetId = state.activeId && state.sessions.some(s => s.id === state.activeId)
        ? state.activeId
        : state.sessions[state.sessions.length - 1].id;
      await openSession(targetId);
      return;
    }
    const { target } = resolveWorkspaceForNewConversation();
    await createAndOpen({
      projectId: target.id,
      projectName: target.name,
      cwd: target.folderUri
    });
  };

  const renderLauncherPopover = () => {
    if (!state.launcherOpen || !pageEl) return null;
    const { workspaces, lastProjectId } = extractWorkspacesFromSidebar(doc);
    const activeSess = state.sessions.find(s => s.id === state.activeId) || null;
    const defaultProjId = activeSess?.projectId || lastProjectId || workspaces[0]?.id || '';

    const wsSelect = createAgyEl('select', { doc, attrs: { 'data-testid': 'agy-term-launcher-ws' } },
      workspaces.map(w => createAgyEl('option', { doc, value: w.id, text: w.name })),
      createAgyEl('option', { doc, value: '__home__', text: '主目录 (~)' })
    );
    wsSelect.value = defaultProjId || '__home__';

    const presetSelect = createAgyEl('select', { doc, attrs: { 'data-testid': 'agy-term-launcher-preset' } }, [
      createAgyEl('option', { doc, value: 'pi', text: 'Pi 编程助手 (pi)' }),
      createAgyEl('option', { doc, value: 'shell', text: '系统 Shell' }),
      createAgyEl('option', { doc, value: 'custom', text: '自定义命令' })
    ]);
    presetSelect.value = state.config?.defaultPreset || 'pi';

    const customInput = createAgyEl('input', {
      doc,
      type: 'text',
      value: state.config?.customCommand || '',
      placeholder: '例如: pi --resume 或 zsh',
      attrs: { 'data-testid': 'agy-term-launcher-custom' }
    });
    const customLabel = createAgyEl('label', {
      doc,
      text: '自定义命令',
      style: { display: presetSelect.value === 'custom' ? 'flex' : 'none' }
    }, customInput);

    presetSelect.addEventListener('change', () => {
      customLabel.style.display = presetSelect.value === 'custom' ? 'flex' : 'none';
    });

    const launchBtn = createAgyEl('button', {
      doc,
      type: 'button',
      cls: 'agy-term-primary-btn',
      text: '启动',
      attrs: { 'data-testid': 'agy-term-launcher-submit' },
      on: {
        click: () => {
          const selectedId = wsSelect.value === '__home__' ? '' : wsSelect.value;
          const ws = workspaces.find(w => w.id === selectedId) || null;
          state.launcherOpen = false;
          void createAndOpen({
            projectId: ws?.id || '',
            projectName: ws?.name || '',
            cwd: ws?.folderUri || '',
            preset: presetSelect.value,
            customCommand: customInput.value
          });
        }
      }
    });

    const cancelBtn = createAgyEl('button', {
      doc,
      type: 'button',
      cls: 'agy-term-ghost-btn',
      text: '取消',
      on: {
        click: () => {
          state.launcherOpen = false;
          renderPageHeaderOnly();
        }
      }
    });

    return createAgyEl('div', { doc, cls: 'agy-term-launcher', attrs: { 'data-testid': 'agy-term-launcher' } },
      createAgyEl('label', { doc, text: '工作区' }, wsSelect),
      createAgyEl('label', { doc, text: '启动模式' }, presetSelect),
      customLabel,
      createAgyEl('div', { doc, cls: 'agy-term-launcher-actions' }, cancelBtn, launchBtn)
    );
  };

  const buildTopbarEl = () => {
    const active = state.sessions.find(s => s.id === state.activeId) || null;
    const isRunning = active?.status === 'running';

    const tabsWrap = createAgyEl('div', { doc, cls: 'agy-term-tabs-wrap', attrs: { role: 'tablist' } },
      state.sessions.map(sess => {
        const selected = sess.id === state.activeId;
        const closeBtn = createAgyEl('button', {
          doc,
          type: 'button',
          cls: 'agy-term-tab-close',
          title: '关闭终端',
          attrs: { 'aria-label': `关闭 ${sess.title}` },
          on: {
            click: ev => {
              ev.stopPropagation();
              void closeSessionById(sess.id);
            }
          }
        }, createAgySvg(11, CLOSE_ICON_SHAPES, { doc, strokeWidth: 2 }));

        return createAgyEl('button', {
          doc,
          type: 'button',
          cls: 'agy-term-tab',
          title: formatSessionTooltip(sess, resolveVisualActivity(sess)),
          attrs: {
            role: 'tab',
            'data-testid': 'agy-term-tab',
            'data-session-id': sess.id,
            'aria-selected': selected ? 'true' : 'false'
          },
          on: {
            click: () => {
              if (sess.id !== state.activeId) {
                void openSession(sess.id);
              }
            }
          }
        },
          sess.status === 'running' && sess.activity === 'working'
            ? createTerminalSpinnerSvg(12, doc, 'agy-term-spinner is-sm')
            : createAgyEl('span', {
                doc,
                cls: `agy-term-dot${
                  sess.status !== 'running'
                    ? ' is-exited'
                    : (sess.activity === 'blocked' ? ' is-blocked' : (sess.activity === 'error' ? ' is-error' : ''))
                }`
              }),
          createAgyEl('span', { doc, cls: 'agy-term-tab-label', text: sess.title }),
          closeBtn
        );
      }),
      createAgyEl('button', {
        doc,
        type: 'button',
        cls: 'agy-term-ghost-btn',
        title: '新建终端标签',
        attrs: { 'data-testid': 'agy-term-new-btn' },
        on: {
          click: () => {
            state.launcherOpen = !state.launcherOpen;
            renderPageHeaderOnly();
          }
        }
      }, createAgySvg(14, PLUS_ICON_SHAPES, { doc, strokeWidth: 1.85 }))
    );

    const controls = createAgyEl('div', { doc, cls: 'agy-term-controls' },
      active?.cwd
        ? createAgyEl('span', { doc, cls: 'agy-term-cwd-label', text: active.cwd, title: active.cwd })
        : null,
      active && !isRunning
        ? createAgyEl('span', {
            doc,
            cls: 'agy-term-exited-badge',
            text: `已退出 (${active.exitCode ?? 0})`
          })
        : null,
      active
        ? createAgyEl('button', {
            doc,
            type: 'button',
            cls: 'agy-term-ghost-btn',
            title: '重启终端进程',
            attrs: { 'data-testid': 'agy-term-restart' },
            on: {
              click: () => {
                void restartSessionById(active.id);
              }
            }
          }, createAgySvg(13, RESTART_ICON_SHAPES, { doc }), isRunning ? null : '重启')
        : null,
      active
        ? createAgyEl('button', {
            doc,
            type: 'button',
            cls: 'agy-term-ghost-btn',
            title: '清空屏幕 (Cmd+K)',
            attrs: { 'data-testid': 'agy-term-clear' },
            on: {
              click: () => {
                termInstance?.clear?.();
                termInstance?.focus?.();
              }
            }
          }, createAgySvg(13, CLEAR_ICON_SHAPES, { doc }))
        : null,
      createAgyEl('button', {
        doc,
        type: 'button',
        cls: 'agy-term-ghost-btn',
        title: '返回对话（终端在后台保持运行）',
        attrs: { 'data-testid': 'agy-term-hide' },
        on: { click: () => hide() }
      }, createAgySvg(13, MINIMIZE_ICON_SHAPES, { doc }), '对话'),
      active
        ? createAgyEl('button', {
            doc,
            type: 'button',
            cls: 'agy-term-ghost-btn is-danger',
            title: '终止并移除此终端',
            attrs: { 'data-testid': 'agy-term-kill' },
            on: {
              click: () => {
                void closeSessionById(active.id);
              }
            }
          }, createAgySvg(13, CLOSE_ICON_SHAPES, { doc }))
        : null
    );

    return createAgyEl('div', { doc, cls: 'agy-term-topbar' }, tabsWrap, controls);
  };

  const renderPageHeaderOnly = () => {
    if (!pageEl || !state.open) return;
    const oldTopbar = pageEl.querySelector?.('.agy-term-topbar');
    const nextTopbar = buildTopbarEl();
    if (oldTopbar && oldTopbar.parentNode === pageEl) {
      pageEl.replaceChild(nextTopbar, oldTopbar);
    }
    const oldLauncher = pageEl.querySelector?.('[data-testid="agy-term-launcher"]');
    if (oldLauncher) oldLauncher.remove();
    const nextLauncher = renderLauncherPopover();
    if (nextLauncher) pageEl.appendChild(nextLauncher);
  };

  const renderPage = () => {
    if (!pageEl || !state.open) return;
    const existingBody = pageEl.querySelector?.('.agy-term-body');
    const existingViewport = pageEl.querySelector?.('[data-testid="agy-term-viewport"]');
    if (existingBody && existingViewport && existingViewport === viewportEl) {
      renderPageHeaderOnly();
      const oldBanner = pageEl.querySelector?.('.agy-term-banner');
      if (state.errorText) {
        if (oldBanner) oldBanner.textContent = state.errorText;
        else {
          const banner = createAgyEl('div', { doc, cls: 'agy-term-banner', text: state.errorText });
          pageEl.insertBefore(banner, existingBody);
        }
      } else if (oldBanner) {
        oldBanner.remove();
      }
      if (state.loadingText) {
        setLoadingIndicator(state.loadingText);
      } else {
        clearLoadingIndicator();
      }
      return;
    }

    pageEl.textContent = '';
    pageEl.appendChild(buildTopbarEl());
    const launcher = renderLauncherPopover();
    if (launcher) pageEl.appendChild(launcher);
    if (state.errorText) {
      pageEl.appendChild(createAgyEl('div', { doc, cls: 'agy-term-banner', text: state.errorText }));
    }
    const viewport = createAgyEl('div', {
      doc,
      cls: 'agy-term-viewport',
      attrs: { 'data-testid': 'agy-term-viewport' }
    });
    viewportEl = viewport;
    const body = createAgyEl('div', { doc, cls: 'agy-term-body' }, viewport);
    pageEl.appendChild(body);
    if (state.loadingText) {
      setLoadingIndicator(state.loadingText);
    } else {
      clearLoadingIndicator();
    }
  };

  const restartSessionById = async id => {
    disposeSessionView(id);
    const cols = termInstance?.cols || 120;
    const rows = termInstance?.rows || 36;
    const res = await invokeBridge('terminal.restart', { id, cols, rows });
    if (res?.ok) {
      if (Array.isArray(res.sessions)) {
        state.sessions = res.sessions;
        reconcileSessionActivities(state.sessions);
        pruneSessionViews();
      }
      notifySessionsIfChanged();
      renderSidebarSessions();
      if (state.open && state.activeId === id) {
        await attachAndRenderSession(id);
      }
    }
  };

  const closeSessionById = async id => {
    const res = await invokeBridge('terminal.close', { id });
    if (disposed) return;
    if (!res?.ok) {
      const errMsg = res?.error || '关闭终端失败';
      if (state.open) {
        state.errorText = errMsg;
        renderPage();
      } else {
        showTransientError(errMsg);
      }
      return;
    }
    disposeSessionView(id);
    if (Array.isArray(res.sessions)) {
      state.sessions = res.sessions;
    } else {
      state.sessions = state.sessions.filter(s => s.id !== id);
    }
    reconcileSessionActivities(state.sessions);
    pruneSessionViews();
    notifySessionsIfChanged();
    if (state.activeId === id) {
      if (state.sessions.length > 0 && state.open) {
        await openSession(state.sessions[state.sessions.length - 1].id);
      } else {
        state.activeId = '';
        hide();
      }
    } else {
      renderSidebarSessions();
      if (state.open) renderPageHeaderOnly();
    }
  };

  const uriToComparablePath = raw => {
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
  };

  const resolveSessionProjectId = (sess, workspaces) => {
    if (sess?.projectId) return sess.projectId;
    const cwdPath = uriToComparablePath(sess?.cwd || '');
    if (!cwdPath || !Array.isArray(workspaces)) return '';
    for (const w of workspaces) {
      const wPath = uriToComparablePath(w?.folderUri || '');
      if (wPath && wPath === cwdPath) return w.id;
    }
    return '';
  };

  const notifySessionsIfChanged = () => {
    const sig = state.sessions
      .map(s => `${s.id}:${s.projectId || ''}:${s.status}:${s.activity || 'idle'}:${s.activityKind || ''}:${s.activityMessage || ''}:${s.titleSource || 'default'}:${s.title}:${s.summary || ''}`)
      .join('|');
    if (sig === lastSessionsSig) return;
    lastSessionsSig = sig;
    try { onSessionsChange?.(); } catch {}
  };

  const hasSessionsForProject = projectId =>
    Boolean(isEnabled() && projectId && state.sessions.some(s => s.projectId === projectId));

  const formatInlineSessionTitle = sess => {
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
  };

  const applyConvRowMetrics = (groupEl, refRow) => {
    if (!groupEl || !refRow || typeof win?.getComputedStyle !== 'function') return;
    try {
      const rowCs = win.getComputedStyle(refRow);
      const metricTarget = refRow.querySelector?.('a') || refRow;
      const cs = metricTarget === refRow ? rowCs : win.getComputedStyle(metricTarget);
      const setVar = (k, v, allowZero = false) => {
        if (!v) return;
        const parsed = Number.parseFloat(v);
        if (Number.isFinite(parsed) && (allowZero ? parsed >= 0 : parsed > 0)) {
          groupEl.style.setProperty(k, v);
        }
      };
      setVar('--agy-conv-pt', cs?.paddingTop, true);
      setVar('--agy-conv-pb', cs?.paddingBottom, true);
      setVar('--agy-conv-pl', cs?.paddingLeft);
      setVar('--agy-conv-pr', cs?.paddingRight);
      setVar('--agy-conv-h', cs?.height);
      setVar('--agy-conv-fs', cs?.fontSize);
      setVar('--agy-conv-lh', cs?.lineHeight);
      setVar('--agy-conv-fw', cs?.fontWeight);
      setVar('--agy-conv-radius', cs?.borderRadius);
      setVar('--agy-conv-ml', rowCs?.marginLeft, true);
      setVar('--agy-conv-mr', rowCs?.marginRight, true);
    } catch {}
  };

  const buildSessionRow = (sess, { compactInProject = false } = {}) => {
    const isCurrent = state.open && state.activeId === sess.id;
    const isRenaming = state.renamingId === sess.id;
    const displayTitle = compactInProject ? formatInlineSessionTitle(sess) : sess.title;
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
      createMaterialTerminalSvg(16, doc),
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
          }, createAgySvg(12, RESTART_ICON_SHAPES, { doc }))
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
      }, createAgySvg(12, CLOSE_ICON_SHAPES, { doc }))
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

  const findNativeProjectHost = (listEl, pid, wsName, nativeCards) => {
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
  };

  const isVirtualizedRowElement = el => {
    if (!el) return false;
    if (el.hasAttribute?.('data-index')) return true;
    let pos = el.style?.position || '';
    if (!pos && typeof win?.getComputedStyle === 'function') {
      try { pos = win.getComputedStyle(el)?.position || ''; } catch {}
    }
    return pos === 'absolute';
  };

  const resolveVirtualRowHost = (host, listEl) => {
    if (!host) return null;
    if (isVirtualizedRowElement(host)) return host;
    const parent = host.parentElement;
    if (parent && parent !== listEl && isVirtualizedRowElement(parent)) {
      return parent;
    }
    return null;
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
      const pid = resolveSessionProjectId(sess, workspaces);
      if (!pid) continue;
      if (!byProject.has(pid)) byProject.set(pid, []);
      byProject.get(pid).push(sess);
    }

    const emptyRoot = listEl.querySelector?.('[data-agy-empty-workspaces="true"]') || null;
    const nativeCards = [...(listEl.querySelectorAll?.('[data-project-card="true"]') || [])]
      .filter(c => !c.closest?.('[data-agy-empty-workspaces="true"]'));

    const projStates = [];
    let allExpectedConnected = true;
    let hasUnplacedEstimate = state.sessions.some(s => !resolveSessionProjectId(s, workspaces));
    for (const [pid, projSessions] of byProject.entries()) {
      const emptyItem = emptyRoot?.querySelector?.(`[data-agy-empty-workspace-id="${pid}"]`) || null;
      if (emptyItem) {
        const drawer = emptyItem.querySelector?.('[data-testid="agy-ew-drawer"]') || null;
        projStates.push(`${pid}:ew:${drawer ? 1 : 0}`);
        if (drawer) {
          const existingGroup = listEl.querySelector?.(`[${WS_TERM_GROUP_ATTR}="${pid}"]`);
          if (!existingGroup || existingGroup.parentElement !== drawer) allExpectedConnected = false;
        }
        continue;
      }
      const wsName = wsById.get(pid)?.name || projSessions[0]?.projectName || '';
      const host = findNativeProjectHost(listEl, pid, wsName, nativeCards);
      if (!host) {
        projStates.push(`${pid}:none`);
        hasUnplacedEstimate = true;
        continue;
      }
      const card = host.querySelector?.('[data-project-card="true"]')
        || (host.getAttribute?.('data-project-card') === 'true' ? host : null);
      const expanded = card?.getAttribute?.('aria-expanded') !== 'false' ? 1 : 0;
      const virtualRow = resolveVirtualRowHost(host, listEl);
      if (virtualRow && virtualRow.parentElement) {
        const virtContainer = virtualRow.parentElement;
        const baseY = getVirtualItemBaseY(virtualRow, virtContainer.getBoundingClientRect?.() || null);
        if (baseY === null) {
          projStates.push(`${pid}:vunknown`);
          hasUnplacedEstimate = true;
          continue;
        }
        const rowH = getVirtualItemHeight(virtualRow);
        projStates.push(`${pid}:nat:v:${expanded}:${Math.round(baseY)}:${Math.round(rowH)}`);
        if (expanded) {
          const existingGroup = listEl.querySelector?.(`[${WS_TERM_GROUP_ATTR}="${pid}"]`);
          if (!existingGroup || !existingGroup.isConnected || existingGroup.parentElement !== virtContainer) {
            allExpectedConnected = false;
          }
        }
        continue;
      }
      projStates.push(`${pid}:nat:f:${expanded}`);
      if (expanded) {
        const existingGroup = listEl.querySelector?.(`[${WS_TERM_GROUP_ATTR}="${pid}"]`);
        if (!existingGroup || !existingGroup.isConnected) {
          allExpectedConnected = false;
        }
      }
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

    for (const el of doc?.querySelectorAll?.(`[${WS_TERM_GROUP_ATTR}]`) || []) {
      const pid = el.getAttribute?.(WS_TERM_GROUP_ATTR) || '';
      if (!byProject.has(pid)) {
        try { el.remove(); } catch {}
      }
    }

    const placedIds = new Set();
    const virtualPlacements = [];

    for (const [pid, projSessions] of byProject.entries()) {
      const emptyItem = emptyRoot?.querySelector?.(`[data-agy-empty-workspace-id="${pid}"]`) || null;
      if (emptyItem) {
        const drawer = emptyItem.querySelector?.('[data-testid="agy-ew-drawer"]') || null;
        const existingGroup = listEl.querySelector?.(`[${WS_TERM_GROUP_ATTR}="${pid}"]`) || null;
        if (!drawer) {
          if (existingGroup) {
            try { existingGroup.remove(); } catch {}
          }
          for (const s of projSessions) placedIds.add(s.id);
          continue;
        }
        const groupEl = existingGroup || createAgyEl('div', {
          doc,
          attrs: { [WS_TERM_GROUP_ATTR]: pid, 'data-inline-host': 'empty-workspace' }
        });
        groupEl.setAttribute('data-inline-host', 'empty-workspace');
        groupEl.removeAttribute?.('data-virtual-inline');
        if (groupEl.style) {
          groupEl.style.transform = '';
          groupEl.style.paddingLeft = '';
          groupEl.style.paddingRight = '';
        }
        if (groupEl.parentElement !== drawer) {
          drawer.insertBefore(groupEl, drawer.firstChild || null);
        }
        groupEl.textContent = '';
        for (const sess of projSessions) {
          groupEl.appendChild(buildSessionRow(sess, { compactInProject: true }));
          placedIds.add(sess.id);
        }
        continue;
      }

      const wsName = wsById.get(pid)?.name || projSessions[0]?.projectName || '';
      const host = findNativeProjectHost(listEl, pid, wsName, nativeCards);
      if (!host) {
        const staleGroup = listEl.querySelector?.(`[${WS_TERM_GROUP_ATTR}="${pid}"]`);
        if (staleGroup) {
          try { staleGroup.remove(); } catch {}
        }
        continue;
      }

      const card = host.querySelector?.('[data-project-card="true"]')
        || (host.getAttribute?.('data-project-card') === 'true' ? host : null);
      if (card?.getAttribute?.('aria-expanded') === 'false') {
        const staleGroup = listEl.querySelector?.(`[${WS_TERM_GROUP_ATTR}="${pid}"]`);
        if (staleGroup) {
          try { staleGroup.remove(); } catch {}
        }
        for (const s of projSessions) placedIds.add(s.id);
        continue;
      }

      const virtualRow = resolveVirtualRowHost(host, listEl);
      if (virtualRow && virtualRow.parentElement) {
        virtualPlacements.push({
          pid,
          virtualRow,
          virtContainer: virtualRow.parentElement,
          projSessions
        });
        continue;
      }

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

      let groupEl = listEl.querySelector?.(`[${WS_TERM_GROUP_ATTR}="${pid}"]`) || null;
      if (!groupEl) {
        groupEl = createAgyEl('div', {
          doc,
          attrs: { [WS_TERM_GROUP_ATTR]: pid, 'data-inline-host': 'native-project' }
        });
      } else {
        groupEl.setAttribute('data-inline-host', 'native-project');
        groupEl.removeAttribute?.('data-virtual-inline');
        if (groupEl.style) {
          groupEl.style.transform = '';
          groupEl.style.paddingLeft = '';
          groupEl.style.paddingRight = '';
        }
      }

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
      groupEl.textContent = '';
      for (const sess of projSessions) {
        groupEl.appendChild(buildSessionRow(sess, { compactInProject: true }));
        placedIds.add(sess.id);
      }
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
          const validEntries = [];
          for (const entry of entries) {
            const baseY = getVirtualItemBaseY(entry.virtualRow, containerRect);
            if (baseY === null) {
              const staleGroup = listEl.querySelector?.(`[${WS_TERM_GROUP_ATTR}="${entry.pid}"]`);
              if (staleGroup) {
                try { staleGroup.remove(); } catch {}
              }
              continue;
            }
            validEntries.push({
              ...entry,
              baseY,
              rowH: getVirtualItemHeight(entry.virtualRow)
            });
          }
          if (validEntries.length === 0) continue;

          activeContainers.add(virtContainer);
          if (!firstActiveContainer) firstActiveContainer = virtContainer;
          validEntries.sort((a, b) => a.baseY - b.baseY);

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
          for (const entry of validEntries) {
            let groupEl = listEl.querySelector?.(`[${WS_TERM_GROUP_ATTR}="${entry.pid}"]`) || null;
            if (!groupEl) {
              groupEl = createAgyEl('div', {
                doc,
                attrs: {
                  [WS_TERM_GROUP_ATTR]: entry.pid,
                  'data-inline-host': 'native-project',
                  'data-virtual-inline': 'true'
                }
              });
            } else {
              groupEl.setAttribute('data-inline-host', 'native-project');
              groupEl.setAttribute('data-virtual-inline', 'true');
            }
            if (groupEl.parentElement !== virtContainer) {
              virtContainer.appendChild(groupEl);
            }
            applyConvRowMetrics(groupEl, refConvRow);
            if (groupEl.style) {
              groupEl.style.paddingLeft = wrapPadLeft;
              groupEl.style.paddingRight = wrapPadRight;
            }
            groupEl.textContent = '';
            for (const sess of entry.projSessions) {
              groupEl.appendChild(buildSessionRow(sess, { compactInProject: true }));
              placedIds.add(sess.id);
            }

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
            const childBaseY = getVirtualItemBaseY(child, containerRect);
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
      }, createAgySvg(13, PLUS_ICON_SHAPES, { doc, strokeWidth: 2 }))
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
        createAgyEl('button', {
          doc,
          type: 'button',
          cls: 'agy-term-mode-pill',
          attrs: { 'data-testid': 'agy-new-conv-open-pi', title: `在 ${targetDesc} 打开 Pi 终端页` },
          on: {
            click: ev => {
              ev.stopPropagation();
              const resolved = resolveWorkspaceForNewConversation().target;
              void createAndOpen({
                projectId: resolved.id,
                projectName: resolved.name,
                cwd: resolved.folderUri,
                preset: 'pi'
              });
            }
          }
        }, createMaterialTerminalSvg(14, doc), 'Pi 终端'),
        createAgyEl('button', {
          doc,
          type: 'button',
          cls: 'agy-term-mode-pill',
          text: 'Shell',
          attrs: { 'data-testid': 'agy-new-conv-open-shell', title: `在 ${targetDesc} 打开系统 Shell` },
          on: {
            click: ev => {
              ev.stopPropagation();
              const resolved = resolveWorkspaceForNewConversation().target;
              void createAndOpen({
                projectId: resolved.id,
                projectName: resolved.name,
                cwd: resolved.folderUri,
                preset: 'shell'
              });
            }
          }
        })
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

    const cards = listEl.querySelectorAll?.('[data-project-card="true"]') || [];
    for (const card of cards) {
      if (card.closest?.('[data-agy-empty-workspaces="true"]')) continue;
      const header = card.closest?.('[data-sidebar-section-drop-id]') || card.parentElement || card;
      if (!header || header.querySelector?.(`[${WS_TERM_BTN_ATTR}="true"]`)) continue;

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
      }, createMaterialTerminalSvg(16, doc));

      const existingBtns = [...(header.querySelectorAll?.('button') || [])].filter(b => b !== card);
      if (existingBtns.length > 0 && existingBtns[0].parentElement) {
        existingBtns[0].parentElement.insertBefore(btn, existingBtns[0]);
      } else {
        header.appendChild(btn);
      }
    }
  };

  const fetchTerminalList = async ({ force = false } = {}) => {
    if (disposed || !isEnabled() || listInFlight) return;
    if (initialListLoaded && !force) return;
    const elapsed = Date.now() - lastListAttemptAt;
    if (!force && lastListAttemptAt > 0 && elapsed < 400) {
      if (!listRetryTimer) {
        listRetryTimer = setTimeout(() => {
          listRetryTimer = null;
          void fetchTerminalList({ force: true });
        }, Math.max(50, 400 - elapsed));
        listRetryTimer.unref?.();
      }
      return;
    }
    if (listRetryTimer) {
      clearTimeout(listRetryTimer);
      listRetryTimer = null;
    }
    listInFlight = true;
    lastListAttemptAt = Date.now();
    let res = null;
    try {
      res = await invokeBridge('terminal.list', {});
    } finally {
      listInFlight = false;
    }
    if (disposed) return;
    if (!res?.ok) {
      if (!initialListLoaded && isEnabled() && !listRetryTimer) {
        listRetryTimer = setTimeout(() => {
          listRetryTimer = null;
          void fetchTerminalList({ force: true });
        }, 500);
        listRetryTimer.unref?.();
      }
      return;
    }
    initialListLoaded = true;
    const prevAvailable = state.available;
    state.available = res.available !== false;
    state.unavailableReason = typeof res.unavailableReason === 'string' ? res.unavailableReason : '';
    if (Array.isArray(res.sessions)) {
      state.sessions = res.sessions;
      reconcileSessionActivities(state.sessions);
      pruneSessionViews();
    }
    if (res.config) state.config = res.config;
    if (prevAvailable !== state.available) {
      sync();
      try { onAvailabilityChange?.(state.available); } catch {}
    } else {
      notifySessionsIfChanged();
      renderSidebarSessions();
    }
    scheduleIdlePreload();
    try {
      const hot = globalThis.__agyTerminalHotState;
      if (hot && typeof hot === 'object' && Date.now() - Number(hot.savedAt || 0) < 5000) {
        delete globalThis.__agyTerminalHotState;
        if (hot.open && hot.activeId && state.available && state.sessions.some(s => s.id === hot.activeId)) {
          void openSession(hot.activeId);
        }
      }
    } catch {}
  };

  const sync = () => {
    if (disposed || syncing) return;
    syncing = true;
    try {
      if (!isEnabled()) {
        hide();
        renderSidebarSessions();
        mountNewConvBar();
        mountWorkspaceButtons();
        return;
      }
      ensureStyle();
      const wsInfo = extractWorkspacesFromSidebar(doc);
      mountNewConvBar(wsInfo);
      mountWorkspaceButtons(wsInfo);
      renderSidebarSessions(wsInfo);
      if (!initialListLoaded && !listInFlight) {
        void fetchTerminalList();
      }
    } finally {
      syncing = false;
    }
  };

  const scheduleSync = () => {
    if (disposed || syncTimer) return;
    syncTimer = setTimeout(() => {
      syncTimer = null;
      sync();
    }, 60);
    syncTimer.unref?.();
  };

  const onRouteChange = nextPath => {
    const clean = String(nextPath || '');
    if (clean === lastRoutePath) return;
    lastRoutePath = clean;
    if (state.open) {
      hide();
    } else {
      mountNewConvBar();
    }
  };

  const onTerminalEvent = evt => {
    if (disposed || !evt || typeof evt !== 'object') return;
    if (evt.type === 'data') {
      if (pendingAttach && pendingAttach.id === evt.id) {
        if (evt.dataBase64) {
          pendingAttach.buffer.push({
            seq: Number(evt.seq || 0),
            generation: evt.generation !== undefined ? Number(evt.generation) : undefined,
            dataBase64: evt.dataBase64
          });
        }
        return;
      }
      if (
        state.open &&
        termInstance &&
        boundTermSessionId === evt.id &&
        evt.id === state.activeId &&
        evt.dataBase64
      ) {
        const view = sessionViews.get(evt.id);
        if (evt.generation !== undefined && view && Number(evt.generation) !== view.generation) {
          return;
        }
        const bytes = base64ToBytes(evt.dataBase64);
        if (bytes.length > 0) {
          writeBytesToView(view || { id: evt.id, term: termInstance }, bytes, { coalesce: Boolean(view) });
        }
        if (view && Number.isFinite(Number(evt.seq))) {
          view.lastSeq = Math.max(view.lastSeq, Number(evt.seq));
        }
        return;
      }
      if (state.creating && evt.id && evt.dataBase64) {
        let arr = earlyDataBuffers.get(evt.id);
        if (!arr) {
          arr = [];
          earlyDataBuffers.set(evt.id, arr);
        }
        if (arr.length < 200) {
          arr.push({
            seq: Number(evt.seq || 0),
            generation: evt.generation !== undefined ? Number(evt.generation) : undefined,
            dataBase64: evt.dataBase64
          });
        }
      }
      return;
    }
    if (evt.type === 'sessions' || evt.type === 'exit') {
      if (Array.isArray(evt.sessions)) {
        state.sessions = evt.sessions;
        reconcileSessionActivities(state.sessions);
        pruneSessionViews();
      }
      if (evt.type === 'exit' && state.open && evt.id === state.activeId) {
        clearLoadingIndicator();
      }
      notifySessionsIfChanged();
      renderSidebarSessions();
      if (state.open) {
        renderPageHeaderOnly();
      }
    }
  };

  const onDocClick = ev => {
    if (!state.open || disposed) return;
    const target = ev?.target;
    if (!target) return;
    if (target.closest?.(`[${TERMINAL_PAGE_ATTR}="true"]`)) return;
    if (target.closest?.(`[${TERMINAL_SIDEBAR_ATTR}="true"]`)) return;
    if (target.closest?.(`[${WS_TERM_GROUP_ATTR}]`)) return;
    if (target.closest?.(`[${WS_TERM_BTN_ATTR}="true"]`)) return;
    if (target.closest?.('[data-agy-ew-new-term-btn="true"]')) return;
    if (target.closest?.('[role="navigation"]')) {
      hide();
    }
  };

  doc?.addEventListener?.('click', onDocClick, true);

  if (typeof globalThis.MutationObserver === 'function' && doc?.body) {
    observer = new globalThis.MutationObserver(mutations => {
      if (disposed || applyingVirtualLayout) return;
      for (const m of mutations) {
        const t = m?.target;
        if (t && (
          t === pageEl ||
          pageEl?.contains?.(t) ||
          t === sidebarEl ||
          sidebarEl?.contains?.(t) ||
          t.closest?.(`[${WS_TERM_GROUP_ATTR}]`)
        )) {
          continue;
        }
        scheduleSync();
        return;
      }
    });
    observer.observe(doc.body, { childList: true, subtree: true });

    themeObserver = new globalThis.MutationObserver(() => {
      if (termInstance && state.open) {
        try {
          if (termInstance.options) {
            termInstance.options.theme = currentXtermTheme();
          }
        } catch {}
      }
    });
    if (doc.documentElement) {
      themeObserver.observe(doc.documentElement, { attributes: true, attributeFilter: ['class'] });
    }
    if (doc.body) {
      themeObserver.observe(doc.body, { attributes: true, attributeFilter: ['class'] });
    }
  }

  sync();

  return {
    version,
    bundleHash,
    sync,
    openSession,
    openForWorkspace,
    openOrCreate,
    createAndOpen,
    hide,
    onRouteChange,
    onTerminalEvent,
    isAvailable: () => state.available,
    hasSessionsForProject,
    get mode() {
      if (!isEnabled()) return 'idle';
      if (state.open) return 'open';
      if (state.sessions.some(s => s.status === 'running')) return 'active';
      return 'mounted';
    },
    status() {
      return {
        healthy: !disposed,
        open: state.open,
        activeId: state.activeId,
        sessionCount: state.sessions.length
      };
    },
    dispose({ preserveHotState = true } = {}) {
      if (disposed) return;
      disposed = true;
      attachRequestSeq += 1;
      if (listRetryTimer) {
        clearTimeout(listRetryTimer);
        listRetryTimer = null;
      }
      cancelIdlePreload();
      clearLoadingIndicator();
      earlyDataBuffers.clear();
      prevActivityById.clear();
      unreadActivityById.clear();
      clearVirtualShifts();
      if (toastTimer) {
        clearTimeout(toastTimer);
        toastTimer = null;
      }
      try { toastEl?.remove?.(); } catch {}
      toastEl = null;
      pendingAttach = null;
      if (syncTimer) {
        clearTimeout(syncTimer);
        syncTimer = null;
      }
      observer?.disconnect?.();
      themeObserver?.disconnect?.();
      doc?.removeEventListener?.('click', onDocClick, true);
      try {
        if (preserveHotState && state.open) {
          globalThis.__agyTerminalHotState = {
            open: true,
            activeId: state.activeId,
            savedAt: Date.now()
          };
        } else {
          delete globalThis.__agyTerminalHotState;
        }
      } catch {}
      disposeAllSessionViews();
      doc?.documentElement?.removeAttribute?.(TERMINAL_OPEN_HTML_ATTR);
      try { pageEl?.remove?.(); } catch {}
      pageEl = null;
      loadingEl = null;
      if (hostEl) {
        hostEl.removeAttribute?.(TERMINAL_HOST_ATTR);
        hostEl = null;
      }
      try { sidebarEl?.remove?.(); } catch {}
      sidebarEl = null;
      clearInlineProjectGroups();
      try { newConvBarEl?.remove?.(); } catch {}
      newConvBarEl = null;
      for (const btn of doc?.querySelectorAll?.(`[${WS_TERM_BTN_ATTR}="true"]`) || []) {
        try { btn.remove(); } catch {}
      }
      try { styleEl?.remove?.(); } catch {}
      styleEl = null;
      try { xtermStyleEl?.remove?.(); } catch {}
      xtermStyleEl = null;
    }
  };
}
