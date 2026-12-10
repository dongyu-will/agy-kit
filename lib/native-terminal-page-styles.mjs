import {
  buildAgyPageHostCss,
  buildAgyThemeTokensCss,
  buildAgyScrollbarCss,
  createAgySvg,
  createPiLogoSvg,
  getAgyReactFiber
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

export const TERMINAL_MATERIAL_PATH = 'M160-160q-33,0-56.5-23.5T80-240v-480q0-33 23.5-56.5T160-800h640q33,0 56.5,23.5T880-720v480q0,33-23.5,56.5T800-160H160Zm0-80h640v-400H160v400Zm140-60 120-120-120-120-42.46,42.46L335.08-420 257.54-342.46 300-300Zm180,0h200v-60H480v60Z';

export const TERM_PLUS_ICON_SHAPES = [
  ['path', { d: 'M12 5v14' }],
  ['path', { d: 'M5 12h14' }]
];

export const TERM_CLOSE_ICON_SHAPES = [
  ['path', { d: 'M18 6 6 18' }],
  ['path', { d: 'M6 6l12 12' }]
];

export const TERM_RESTART_ICON_SHAPES = [
  ['path', { d: 'M3 12a9 9 0 1 0 3-6.7L3 8' }],
  ['path', { d: 'M3 3v5h5' }]
];

export const TERM_MINIMIZE_ICON_SHAPES = [
  ['path', { d: 'M15 18l-6-6 6-6' }]
];

export const TERM_CLEAR_ICON_SHAPES = [
  ['path', { d: 'M3 6h18' }],
  ['path', { d: 'M8 6V4h8v2' }],
  ['path', { d: 'M19 6l-1 14H6L5 6' }]
];

export function createMaterialTerminalSvg(size = 16, doc = globalThis.document, className = '') {
  const svg = createAgySvg(size, [TERMINAL_MATERIAL_PATH], {
    viewBox: '0 -960 960 960',
    fill: 'currentColor',
    className,
    doc
  });
  svg.setAttribute?.('data-agy-icon', 'terminal');
  return svg;
}

export function isTermPiPreset(preset) {
  return !preset || preset === 'pi';
}

export function createTermSessionIconSvg(preset, size = 16, doc = globalThis.document, className = '') {
  return isTermPiPreset(preset)
    ? createPiLogoSvg(size, doc, className)
    : createMaterialTerminalSvg(size, doc, className);
}

export function createTerminalSpinnerSvg(size = 14, doc = globalThis.document, className = '') {
  return createAgySvg(size, [
    ['circle', { cx: '12', cy: '12', r: '9', opacity: '0.22' }],
    ['path', { d: 'M12 3a9 9 0 0 1 9 9' }]
  ], {
    strokeWidth: 2.2,
    className,
    doc
  });
}

/**
 * Read active workspaces and last selected project from Antigravity's sidebar React fiber.
 */
export function extractWorkspacesFromSidebar(doc = globalThis.document) {
  const listEl = doc?.querySelector?.('[data-testid="conversation-list-sidebar"]');
  const fiber = getAgyReactFiber(listEl);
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

export function termUtf8ToBase64(str) {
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

export function termBase64ToBytes(b64) {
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

export function buildTerminalCss() {
  return `
${buildAgyThemeTokensCss(`[${TERMINAL_PAGE_ATTR}="true"], [${TERMINAL_SIDEBAR_ATTR}="true"], [${TERMINAL_NEW_CONV_BAR_ATTR}="true"], [${WS_TERM_GROUP_ATTR}]`)}
${buildAgyPageHostCss(TERMINAL_HOST_ATTR, TERMINAL_PAGE_ATTR, TERMINAL_OPEN_HTML_ATTR)}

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
