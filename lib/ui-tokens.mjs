const AGY_FONT_SANS = '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", Roboto, sans-serif';
const AGY_FONT_MONO = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

const DARK_TOKEN_OVERRIDES = `
      --agy-bg-fallback: #181a1f;
      --agy-fg-fallback: #f3f4f6;
      --agy-ok-fallback: #4ade80;
      --agy-warn-fallback: #fbbf24;
      --agy-err-fallback: #f87171;
      --agy-free: rgba(255, 255, 255, 0.08);
      --agy-track: rgba(255, 255, 255, 0.14);
      --agy-scrollbar-thumb: rgba(248, 250, 252, 0.22);
      --agy-shadow-card: 0 1px 2px oklch(0 0 0 / 0.22);
      --agy-shadow-popover: 0 22px 52px -12px rgba(0, 0, 0, 0.56), 0 0 0 1px var(--agy-hairline);
`;

/**
 * Build unified host-adaptive CSS custom properties scoped to one or more selectors.
 */
export function buildAgyThemeTokensCss(selectorList = ':root', { includeRootColorScheme = false } = {}) {
  const selectors = String(selectorList || ':root')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  const scope = selectors.join(', ');

  const baseTokens = `
    ${scope} {
      ${includeRootColorScheme ? 'color-scheme: light dark;' : ''}
      --agy-bg-fallback: #fafafa;
      --agy-fg-fallback: #1f2328;

      --agy-bg: var(--background, var(--agy-bg-fallback));
      --agy-popover: var(--glass, var(--popover, var(--card, var(--agy-bg))));
      --agy-surface: var(--card, color-mix(in srgb, var(--foreground, var(--agy-fg-fallback)) 3%, var(--agy-bg)));
      --agy-subtle: var(--secondary, color-mix(in srgb, var(--foreground, var(--agy-fg-fallback)) 4.5%, transparent));
      --agy-hover: var(--secondary, var(--accent, color-mix(in srgb, var(--foreground, var(--agy-fg-fallback)) 6%, transparent)));
      --agy-border: var(--card-border, var(--border, color-mix(in srgb, var(--foreground, var(--agy-fg-fallback)) 10%, transparent)));
      --agy-popover-border: var(--glass-border, var(--agy-border));
      --agy-hairline: color-mix(in srgb, var(--foreground, var(--agy-fg-fallback)) 8%, transparent);
      --agy-text: var(--foreground, ${includeRootColorScheme ? 'var(--agy-fg-fallback)' : 'inherit'});
      --agy-popover-text: var(--popover-foreground, var(--agy-text));
      --agy-card-text: var(--card-foreground, var(--agy-text));
      --agy-sidebar-text: var(--sidebar-foreground, var(--agy-text));
      --agy-sidebar-active-bg: var(--sidebar-secondary, var(--sidebar-accent, var(--agy-hover)));
      --agy-sidebar-active-text: var(--sidebar-accent-foreground, var(--agy-text));
      --agy-muted: var(--muted-foreground, var(--secondary-foreground, color-mix(in srgb, currentColor 62%, transparent)));

      --agy-accent: var(--primary, #2563eb);
      --agy-accent-fg: var(--primary-foreground, #ffffff);
      --agy-accent-soft: color-mix(in srgb, var(--agy-accent) 12%, transparent);
      --agy-accent-border: color-mix(in srgb, var(--agy-accent) 28%, transparent);

      --agy-ok-light: #15803d;
      --agy-ok-dark: #4ade80;
      --agy-warn-light: #b45309;
      --agy-warn-dark: #fbbf24;
      --agy-err-light: #dc2626;
      --agy-err-dark: #f87171;

      --agy-ok-fallback: var(--agy-ok-light);
      --agy-warn-fallback: var(--agy-warn-light);
      --agy-err-fallback: var(--agy-err-light);

      --agy-ok: var(--success, var(--agy-ok-fallback));
      --agy-ok-soft: color-mix(in srgb, var(--agy-ok) 12%, transparent);
      --agy-ok-border: color-mix(in srgb, var(--agy-ok) 28%, transparent);
      --agy-warn: var(--warning, var(--agy-warn-fallback));
      --agy-warn-soft: color-mix(in srgb, var(--agy-warn) 13%, transparent);
      --agy-warn-border: color-mix(in srgb, var(--agy-warn) 32%, transparent);
      --agy-err: var(--destructive, var(--error, var(--agy-err-fallback)));
      --agy-err-fg: var(--destructive-foreground, #ffffff);
      --agy-err-soft: color-mix(in srgb, var(--agy-err) 11%, transparent);
      --agy-err-border: color-mix(in srgb, var(--agy-err) 30%, transparent);

      --agy-free: rgba(17, 24, 39, 0.09);
      --agy-track: rgba(17, 24, 39, 0.12);
      --agy-scrollbar-thumb-light: rgba(15, 23, 42, 0.22);
      --agy-scrollbar-thumb-dark: rgba(248, 250, 252, 0.22);
      --agy-scrollbar-thumb: var(--agy-scrollbar-thumb-light);
      --agy-scrollbar-track: transparent;

      --agy-radius-outer: 12px;
      --agy-radius-card: 8px;
      --agy-radius-ctrl: 7px;
      --agy-radius-chip: 5px;
      --agy-radius-pill: 999px;

      --agy-font-sans: ${includeRootColorScheme ? `var(--font-sans, ${AGY_FONT_SANS})` : 'inherit'};
      --agy-font-mono: var(--font-mono, ${AGY_FONT_MONO});

      --agy-shadow-card:
        0 1px 2px oklch(0 0 0 / 0.04),
        0 2px 6px -1px oklch(0 0 0 / 0.04);
      --agy-shadow-popover:
        var(--glass-shadow, 0 14px 34px -10px rgba(10, 10, 12, 0.14), 0 2px 6px -1px rgba(10, 10, 12, 0.05));
    }
  `;

  if (includeRootColorScheme) {
    return `${baseTokens}
    @media (prefers-color-scheme: dark) {
      ${scope} {
        ${DARK_TOKEN_OVERRIDES}
      }
    }
    @supports (color: light-dark(white, black)) {
      ${scope} {
        --agy-bg-fallback: light-dark(#fafafa, #181a1f);
        --agy-fg-fallback: light-dark(#1f2328, #f3f4f6);
        --agy-ok-fallback: light-dark(var(--agy-ok-light), var(--agy-ok-dark));
        --agy-warn-fallback: light-dark(var(--agy-warn-light), var(--agy-warn-dark));
        --agy-err-fallback: light-dark(var(--agy-err-light), var(--agy-err-dark));
        --agy-free: light-dark(rgba(17, 24, 39, 0.09), rgba(255, 255, 255, 0.08));
        --agy-track: light-dark(rgba(17, 24, 39, 0.12), rgba(255, 255, 255, 0.14));
        --agy-scrollbar-thumb: light-dark(var(--agy-scrollbar-thumb-light), var(--agy-scrollbar-thumb-dark));
      }
    }
    `;
  }

  const darkClassSelectors = selectors
    .flatMap(sel => [`html.dark ${sel}`, `body.dark ${sel}`])
    .join(', ');
  const mediaDarkSelectors = selectors
    .map(sel => `html:not(.light) ${sel}`)
    .join(', ');

  return `${baseTokens}
    ${darkClassSelectors} {
      ${DARK_TOKEN_OVERRIDES}
    }
    @media (prefers-color-scheme: dark) {
      ${mediaDarkSelectors} {
        ${DARK_TOKEN_OVERRIDES}
      }
    }
  `;
}

/**
 * Build consistent thin scrollbar styles with @supports fallback for WebKit/Blink.
 */
export function buildAgyScrollbarCss(selector) {
  const sel = String(selector || '').trim();
  if (!sel) return '';
  const targets = sel.split(',').map(s => s.trim()).filter(Boolean);
  const webkitTargets = targets.map(s => `${s}::-webkit-scrollbar`).join(', ');
  const webkitThumbs = targets.map(s => `${s}::-webkit-scrollbar-thumb`).join(', ');
  const webkitTracks = targets.map(s => `${s}::-webkit-scrollbar-track`).join(', ');
  const overlayTargets = targets
    .map(s => (s === 'html' ? 'html.overlay-scrollbars' : `html.overlay-scrollbars ${s}`))
    .join(', ');
  const overlayWebkitTargets = targets
    .map(s => (s === 'html' ? 'html.overlay-scrollbars::-webkit-scrollbar' : `html.overlay-scrollbars ${s}::-webkit-scrollbar`))
    .join(', ');

  return `
    ${sel} {
      overscroll-behavior: contain;
      scrollbar-width: thin;
      scrollbar-color: var(--agy-scrollbar-thumb) var(--agy-scrollbar-track);
    }
    ${overlayTargets} {
      scrollbar-width: none;
      scrollbar-gutter: auto;
    }
    ${overlayWebkitTargets} {
      display: none;
      width: 0;
      height: 0;
    }
    @supports not (scrollbar-color: auto) {
      ${sel} {
        scrollbar-width: auto;
      }
      ${webkitTargets} {
        width: 6px;
        height: 6px;
      }
      ${webkitThumbs} {
        background: var(--agy-scrollbar-thumb);
        border-radius: 999px;
      }
      ${webkitTracks} {
        background: var(--agy-scrollbar-track);
      }
    }
  `;
}

/**
 * Extract the conversation ID from a `/c/<id>` hub pathname.
 */
export function extractAgyConversationId(pathname = '') {
  const match = String(pathname || '').match(/^\/c\/([A-Za-z0-9._-]+)(?:[/?#]|$)/);
  return match ? match[1] : '';
}

/**
 * Format duration in milliseconds into concise ms/s/m notation.
 */
export function formatAgyDuration(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n < 0) return '—';
  if (n === 0) return '0s';
  if (n < 1000) return `${Math.round(n)}ms`;
  const sec = n / 1000;
  if (sec < 60) return `${sec.toFixed(1).replace(/\.0$/, '')}s`;
  const mins = Math.floor(sec / 60);
  const remSec = Math.round(sec % 60);
  return remSec > 0 ? `${mins}m ${remSec}s` : `${mins}m`;
}

/**
 * Format throughput in tokens per second.
 */
export function formatAgyTps(tps) {
  const n = Number(tps);
  if (!Number.isFinite(n) || n <= 0) return '—';
  return `${n.toFixed(1)} tok/s`;
}

/**
 * Create a DOM element with compact options and children, compatible with MockEl test DOMs.
 */
export function createAgyEl(tag, opts = null, ...children) {
  const doc = opts?.doc || globalThis.document;
  const el = doc.createElement(tag);
  if (opts) {
    if (opts.cls) el.className = opts.cls;
    if (opts.id) el.id = opts.id;
    if (opts.type !== undefined) el.type = opts.type;
    if (opts.value !== undefined) el.value = opts.value;
    if (opts.checked !== undefined) el.checked = Boolean(opts.checked);
    if (opts.disabled !== undefined) el.disabled = Boolean(opts.disabled);
    if (opts.title !== undefined) el.title = opts.title;
    if (opts.placeholder !== undefined) el.placeholder = opts.placeholder;
    if (opts.text !== undefined) el.textContent = opts.text;
    else if (opts.html !== undefined) el.innerHTML = opts.html;
    if (opts.attrs) {
      for (const [k, v] of Object.entries(opts.attrs)) {
        if (v !== undefined && v !== null) el.setAttribute(k, String(v));
      }
    }
    if (opts.style && el.style) Object.assign(el.style, opts.style);
    if (opts.on) {
      for (const [ev, fn] of Object.entries(opts.on)) {
        if (typeof fn === 'function') el.addEventListener(ev, fn);
      }
    }
  }
  const appendItem = item => {
    if (item === null || item === undefined || item === false) return;
    if (Array.isArray(item)) {
      for (const sub of item) appendItem(sub);
      return;
    }
    if (typeof item === 'string' || typeof item === 'number') {
      if (typeof doc.createTextNode === 'function') {
        el.appendChild(doc.createTextNode(String(item)));
      } else {
        const span = doc.createElement('span');
        span.textContent = String(item);
        el.appendChild(span);
      }
      return;
    }
    el.appendChild(item);
  };
  for (const child of children) appendItem(child);
  return el;
}

/**
 * Create a vector SVG icon element using stroke or fill shapes.
 */
export function createAgySvg(
  size,
  shapes = [],
  { strokeWidth = 1.75, viewBox = '0 0 24 24', fill = 'none', className = '', doc = globalThis.document } = {}
) {
  const ns = 'http://www.w3.org/2000/svg';
  const make = tag => (typeof doc?.createElementNS === 'function' ? doc.createElementNS(ns, tag) : doc.createElement(tag));
  const svg = make('svg');
  svg.setAttribute?.('width', String(size));
  svg.setAttribute?.('height', String(size));
  svg.setAttribute?.('viewBox', viewBox);
  svg.setAttribute?.('fill', fill);
  if (fill === 'none') {
    svg.setAttribute?.('stroke', 'currentColor');
    svg.setAttribute?.('stroke-width', String(strokeWidth));
    svg.setAttribute?.('stroke-linecap', 'round');
    svg.setAttribute?.('stroke-linejoin', 'round');
  }
  svg.setAttribute?.('aria-hidden', 'true');
  if (className) svg.setAttribute?.('class', className);
  for (const shape of shapes) {
    const [tag, attrs] = typeof shape === 'string' ? ['path', { d: shape }] : shape;
    const node = make(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      node.setAttribute?.(k, String(v));
    }
    svg.appendChild?.(node);
  }
  return svg;
}

/**
 * Copy text to clipboard using navigator.clipboard with textarea execCommand fallback.
 */
export const copyAgyText = async (text, doc = globalThis.document) => {
  if (!text) return false;
  try {
    if (globalThis.navigator?.clipboard?.writeText) {
      await globalThis.navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}
  try {
    const ta = doc.createElement('textarea');
    ta.value = text;
    doc.body?.appendChild?.(ta);
    ta.select?.();
    const ok = Boolean(doc.execCommand?.('copy'));
    ta.remove?.();
    return ok;
  } catch {
    return false;
  }
}
