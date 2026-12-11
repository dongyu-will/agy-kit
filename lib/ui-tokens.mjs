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
        if (typeof fn === 'function') {
          if (opts.signal) el.addEventListener(ev, fn, { signal: opts.signal });
          else el.addEventListener(ev, fn);
        }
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

export const PI_LOGO_VIEWBOX = '0 0 16 16';
export const PI_LOGO_PATHS = [
  'M2 2H11V8H8V11H5V14H2V2ZM5 5V8H8V5H5Z',
  'M11 8H14V14H11Z'
];
export const PI_LOGO_COLOR_SHAPES = [
  ['path', { d: 'M2 2H11V8H8V5H2Z', fill: '#F09082' }],
  ['path', { d: 'M2 5H5V8H8V11H5V14H2Z', fill: '#4D9ABF' }],
  ['path', { d: 'M11 8H14V14H11Z', fill: '#F1BE58' }]
];

/**
 * Create the geometric Pi monogram SVG icon (monochrome `currentColor` or 3-color brand mark).
 */
export function createPiLogoSvg(size = 16, doc = globalThis.document, className = '', { color = false } = {}) {
  const svg = createAgySvg(size, color ? PI_LOGO_COLOR_SHAPES : PI_LOGO_PATHS, {
    viewBox: PI_LOGO_VIEWBOX,
    fill: 'currentColor',
    className,
    doc
  });
  svg.setAttribute?.('data-agy-icon', 'pi');
  if (color) {
    svg.setAttribute?.('data-agy-icon-variant', 'color');
  }
  return svg;
}

/**
 * Copy text to clipboard using navigator.clipboard with textarea execCommand fallback.
 */
export const copyAgyText = async (text, doc = globalThis.document) => {
  if (!text) return false;
  try {
    const clipboard = globalThis.navigator?.clipboard?.writeText
      ? globalThis.navigator.clipboard
      : doc?.defaultView?.navigator?.clipboard;
    if (clipboard?.writeText) {
      await clipboard.writeText(text);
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
};

/**
 * Ensure a singleton <style> element keyed by `attr` exists in `doc`.
 */
export function ensureAgyStyle(doc, attr, cssText, currentStyleEl = null) {
  if (currentStyleEl && currentStyleEl.isConnected) return currentStyleEl;
  if (!doc || !attr) return null;
  const existing = doc.querySelector?.(`style[${attr}]`);
  if (existing) return existing;
  const target = doc.head || doc.documentElement;
  if (!target || typeof doc.createElement !== 'function') return null;
  const style = doc.createElement('style');
  style.setAttribute(attr, 'true');
  style.textContent = typeof cssText === 'function' ? cssText() : String(cssText || '');
  target.appendChild(style);
  return style;
}

/**
 * Remove any <style> elements matching `attr` (and an optional tracked node) from `doc`.
 */
export function removeAgyStyle(doc, attr, styleEl = null) {
  if (styleEl) {
    try { styleEl.remove?.(); } catch {}
  }
  const leftovers = attr ? doc?.querySelectorAll?.(`style[${attr}]`) : null;
  if (leftovers) {
    for (const node of leftovers) {
      try { node.remove?.(); } catch {}
    }
  }
  return null;
}

/**
 * Coalesce repeated callbacks into a single requestAnimationFrame (or setTimeout fallback).
 */
export function createAgyRafScheduler(fn, { win = globalThis.window, delayMs = 0 } = {}) {
  let handle = null;
  let isRaf = false;
  const fallbackMs = Number.isFinite(Number(delayMs)) && Number(delayMs) >= 0 ? Number(delayMs) : 0;

  const schedule = () => {
    if (handle !== null || typeof fn !== 'function') return;
    if (typeof win?.requestAnimationFrame === 'function') {
      isRaf = true;
      handle = win.requestAnimationFrame(() => {
        handle = null;
        isRaf = false;
        fn();
      });
    } else {
      isRaf = false;
      handle = setTimeout(() => {
        handle = null;
        fn();
      }, fallbackMs);
      handle?.unref?.();
    }
  };

  const cancel = () => {
    if (handle === null) return;
    if (isRaf && typeof win?.cancelAnimationFrame === 'function') {
      win.cancelAnimationFrame(handle);
    } else {
      clearTimeout(handle);
    }
    handle = null;
    isRaf = false;
  };

  return { schedule, cancel };
}

/**
 * Attach a one-time abort handler to `signal`. Returns `true` if `signal` is already aborted.
 */
export function attachAgyAbortSignal(signal, onAbort) {
  if (!signal) return false;
  if (signal.aborted) return true;
  if (typeof onAbort === 'function') {
    signal.addEventListener?.('abort', onAbort, { once: true });
  }
  return false;
}

/**
 * Read the attached React Fiber node from a DOM element, optionally resolving the current tree.
 */
export function getAgyReactFiber(el, { current = false } = {}) {
  if (!el || typeof el !== 'object') return null;
  const key = Object.keys(el).find(k => k.startsWith('__reactFiber$'));
  const fiber = key ? el[key] : null;
  if (!fiber || !current) return fiber;
  let root = fiber;
  let steps = 0;
  while (root.return && steps < 200) {
    root = root.return;
    steps += 1;
  }
  if (root.stateNode?.current && root.stateNode.current !== root && fiber.alternate) {
    return fiber.alternate;
  }
  return fiber;
}

/**
 * Resolve the native Antigravity container element used to host full-pane plugin pages.
 */
export function resolveAgyPageHost(doc = globalThis.document) {
  const sheet = doc?.querySelector?.('.agy-sheet');
  if (sheet) return { host: sheet, fixed: false };
  const mainBody = doc?.querySelector?.('[data-main-content-body]');
  if (mainBody) return { host: mainBody, fixed: false };
  const splitMain = doc?.querySelector?.('[data-testid="sidebar-split"] > :nth-child(2)');
  if (splitMain) return { host: splitMain, fixed: false };
  return { host: doc?.body || null, fixed: true };
}

/**
 * Build host occlusion and isolation CSS for full-pane native plugin pages.
 */
export function buildAgyPageHostCss(hostAttr, pageAttr, openHtmlAttr) {
  return `
    [${hostAttr}="true"] {
      position: relative !important;
      z-index: 1 !important;
      isolation: isolate !important;
      overflow: hidden !important;
    }
    [${hostAttr}="true"] > :not([${pageAttr}="true"]) {
      visibility: hidden !important;
      pointer-events: none !important;
    }
    html[${openHtmlAttr}="true"] .agy-floating-composer-host,
    html[${openHtmlAttr}="true"] [data-testid="aux-pane-floating-composer-host"],
    html[${openHtmlAttr}="true"] [data-testid="aux-pane-floating-composer"] {
      display: none !important;
      pointer-events: none !important;
    }`;
}

/**
 * Copy numeric computed CSS properties from `fromEl` onto `toEl` as CSS custom properties.
 */
export function copyAgyComputedVars(fromEl, toEl, varNames, { win = globalThis.window } = {}) {
  if (!fromEl || !toEl?.style?.setProperty || !varNames) return;
  const getCs = typeof win?.getComputedStyle === 'function'
    ? win.getComputedStyle.bind(win)
    : (typeof globalThis.getComputedStyle === 'function' ? globalThis.getComputedStyle : null);
  if (!getCs) return;
  try {
    const cs = getCs(fromEl);
    if (!cs) return;
    const entries = Array.isArray(varNames) ? varNames : Object.entries(varNames);
    for (const entry of entries) {
      const cssVar = entry[0];
      const spec = entry[1];
      const prop = Array.isArray(spec) ? spec[0] : spec;
      const allowZero = Array.isArray(spec) ? Boolean(spec[1]) : Boolean(entry[2]);
      const v = cs[prop];
      if (!v) continue;
      const parsed = Number.parseFloat(v);
      if (Number.isFinite(parsed) && (allowZero ? parsed >= 0 : parsed > 0)) {
        toEl.style.setProperty(cssVar, v);
      }
    }
  } catch {}
}

/**
 * Format a timestamp into `MM-DD HH:mm` local time.
 */
export function formatAgyDateTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const p = n => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * Derive the active conversation route key from a Location-like object.
 */
export function getAgyConversationRouteKey(loc = globalThis.location) {
  const pathname = String(loc?.pathname || '');
  const match = pathname.match(/^\/c\/([^/?#]+)/);
  if (match) return match[1];
  if (pathname === '/') {
    const search = String(loc?.search || '');
    return search ? `new:${search}` : 'new';
  }
  return '';
}

export const AGY_FEATURE_DEFS = Object.freeze([
  Object.freeze({
    id: 'rail',
    key: 'sidebarHoverRail',
    stateKey: 'sidebarHoverRail',
    title: '侧边栏折叠图标轨',
    desc: '折叠侧栏保留 48px 图标轨，悬停展开完整侧栏',
    webTitle: '侧边栏折叠 48px 图标轨与悬浮展开',
    webDesc: '折叠左侧栏保留 48px 窄图标轨，悬停浮层展开完整侧栏',
    diag: '图标轨',
    fallback: 'native',
    okModes: Object.freeze(['collapsed', 'floating']),
    stateLabels: Object.freeze({ collapsed: '图标轨', floating: '悬浮展开' }),
    icon: Object.freeze([
      Object.freeze(['rect', Object.freeze({ x: '3', y: '4', width: '18', height: '16', rx: '2.5' })]),
      Object.freeze(['path', Object.freeze({ d: 'M9 4v16' })])
    ])
  }),
  Object.freeze({
    id: 'empty-workspaces',
    key: 'keepEmptyWorkspaces',
    stateKey: 'keepEmptyWorkspaces',
    title: '保留空工作区',
    desc: '所有对话归档后仍保留工作区入口，支持新建与置顶',
    webTitle: '保留无活跃对话工作区',
    webDesc: '工作区下所有对话归档后仍在侧边栏保持可见，支持新建对话、置顶与删除',
    diag: '空工作区',
    fallback: 'idle',
    okModes: Object.freeze(['active']),
    stateLabels: Object.freeze({ active: '已展示' }),
    icon: Object.freeze([
      Object.freeze(['path', Object.freeze({ d: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z' })])
    ])
  }),
  Object.freeze({
    id: 'topbar',
    key: 'topBarUnifiedTabs',
    stateKey: 'topBarUnifiedTabs',
    title: '全屏顶栏统一标签',
    desc: '右侧栏全屏时，顶栏统一展示对话、文件、审查与终端',
    webTitle: '全屏侧边栏顶栏统一标签页',
    webDesc: '右侧栏最大化时，顶栏显示主对话与文件、审查、终端统一标签',
    diag: '顶栏标签',
    fallback: 'idle',
    okModes: Object.freeze(['maximized', 'conversation']),
    stateLabels: Object.freeze({ maximized: '全屏标签', conversation: '主对话' }),
    icon: Object.freeze([
      Object.freeze(['rect', Object.freeze({ x: '3', y: '4', width: '18', height: '16', rx: '2.5' })]),
      Object.freeze(['path', Object.freeze({ d: 'M3 9h18' })]),
      Object.freeze(['path', Object.freeze({ d: 'M9 4v5' })]),
      Object.freeze(['path', Object.freeze({ d: 'M15 4v5' })])
    ])
  }),
  Object.freeze({
    id: 'browser-toolbar',
    key: 'browserToolbar',
    stateKey: 'browserToolbar',
    title: '浏览器设备分辨率',
    desc: '在内置浏览器地址栏右侧切换手机/平板/桌面尺寸与横竖屏',
    webTitle: '内置浏览器顶栏设备分辨率切换',
    webDesc: '在内置浏览器地址栏右侧提供手机/平板/桌面尺寸与横竖屏切换',
    diag: '浏览器顶栏',
    fallback: 'idle',
    okModes: Object.freeze(['mounted', 'emulating']),
    stateLabels: Object.freeze({ mounted: '已挂载', emulating: '模拟中' }),
    icon: Object.freeze([
      Object.freeze(['rect', Object.freeze({ x: '5', y: '2.5', width: '14', height: '19', rx: '2.5' })]),
      Object.freeze(['path', Object.freeze({ d: 'M10 18.5h4' })])
    ])
  }),
  Object.freeze({
    id: 'skill-copilot',
    key: 'skillCopilot',
    stateKey: 'skillCopilot',
    title: 'Skill Copilot 浮层',
    desc: '在输入框旁提供上下文评估、下一步预测与会话交接',
    webTitle: '输入框 Skill Copilot 浮层',
    webDesc: '在对话输入框旁挂载 Skill 面板，支持 AI 预测下一步、中文卡片与使用统计',
    diag: 'Skill 浮层',
    fallback: 'idle',
    okModes: Object.freeze(['mounted', 'open']),
    stateLabels: Object.freeze({ mounted: '已挂载', open: '面板展开' }),
    icon: Object.freeze([
      Object.freeze(['path', Object.freeze({ d: 'M12 3l2.2 5.2L19.5 10.5l-5.3 2.3L12 18l-2.2-5.2L4.5 10.5l5.3-2.3L12 3z' })]),
      Object.freeze(['circle', Object.freeze({ cx: '18.5', cy: '18.5', r: '1.5' })])
    ])
  }),
  Object.freeze({
    id: 'terminal',
    key: 'terminalConversations',
    stateKey: 'terminalConversations',
    title: 'Pi 终端对话页',
    desc: '在工作区新建对话旁直接打开 Pi / 终端页面，切走后后台保活',
    webTitle: 'Pi 终端对话页',
    webDesc: '在新建对话与工作区旁直接打开 Pi / 终端页面，切走后后台保活',
    diag: 'Pi 终端',
    fallback: 'idle',
    okModes: Object.freeze(['mounted', 'active', 'open']),
    stateLabels: Object.freeze({ open: '终端打开', active: '后台运行', mounted: '已就绪' }),
    icon: Object.freeze([
      Object.freeze(['rect', Object.freeze({ x: '3', y: '4', width: '18', height: '16', rx: '2.5' })]),
      Object.freeze(['path', Object.freeze({ d: 'M7 9l3 3-3 3' })]),
      Object.freeze(['path', Object.freeze({ d: 'M12.5 15h4.5' })])
    ])
  })
]);

export const AGY_DEVICE_PRESETS = Object.freeze([
  Object.freeze({ id: 'iphone-se', group: 'mobile', label: 'iPhone SE', width: 375, height: 667, deviceScaleFactor: 2, mobile: true, touch: true, uaMode: 'ios' }),
  Object.freeze({ id: 'iphone-15-pro', group: 'mobile', label: 'iPhone 15 Pro', width: 393, height: 852, deviceScaleFactor: 3, mobile: true, touch: true, uaMode: 'ios' }),
  Object.freeze({ id: 'iphone-15-pro-max', group: 'mobile', label: 'iPhone 15 Pro Max', width: 430, height: 932, deviceScaleFactor: 3, mobile: true, touch: true, uaMode: 'ios' }),
  Object.freeze({ id: 'pixel-8', group: 'mobile', label: 'Pixel 8', width: 412, height: 915, deviceScaleFactor: 3, mobile: true, touch: true, uaMode: 'android' }),
  Object.freeze({ id: 'galaxy-s24', group: 'mobile', label: 'Galaxy S24', width: 360, height: 780, deviceScaleFactor: 3, mobile: true, touch: true, uaMode: 'android' }),
  Object.freeze({ id: 'ipad-mini', group: 'tablet', label: 'iPad Mini', width: 768, height: 1024, deviceScaleFactor: 2, mobile: true, touch: true, uaMode: 'ipad' }),
  Object.freeze({ id: 'ipad-air', group: 'tablet', label: 'iPad Air', width: 820, height: 1180, deviceScaleFactor: 2, mobile: true, touch: true, uaMode: 'ipad' }),
  Object.freeze({ id: 'ipad-pro', group: 'tablet', label: 'iPad Pro', width: 1024, height: 1366, deviceScaleFactor: 2, mobile: true, touch: true, uaMode: 'ipad' }),
  Object.freeze({ id: 'laptop-1280', group: 'desktop', label: 'Laptop 1280', width: 1280, height: 800, deviceScaleFactor: 2, mobile: false, touch: false, uaMode: 'desktop' }),
  Object.freeze({ id: 'desktop-1440', group: 'desktop', label: 'Desktop 1440', width: 1440, height: 900, deviceScaleFactor: 2, mobile: false, touch: false, uaMode: 'desktop' }),
  Object.freeze({ id: 'desktop-1920', group: 'desktop', label: 'Full HD 1920', width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false, touch: false, uaMode: 'desktop' })
]);

/**
 * Compute the largest integer-percent scale (clamped to [0.1, 1]) that fits
 * an emulated viewport (`width` x `height`) inside `container` (`width` x `height`).
 */
export function computeAgyViewportFitScale(width, height, container) {
  const w = Number(width || 0);
  const h = Number(height || 0);
  const cw = Number(container?.width || 0);
  const ch = Number(container?.height || 0);
  const ratios = [];
  if (cw > 0 && w > 0) ratios.push(cw / w);
  if (ch > 0 && h > 0) ratios.push(ch / h);
  if (!ratios.length) return 1;
  const rawFit = Math.min(...ratios, 1);
  const floored = Math.floor((rawFit + 1e-9) * 100) / 100;
  return Math.max(0.1, Math.min(1, floored));
}

export const AGY_ZH_LEADIN_BEFORE_SLASH_RE = /(?:(?:请|帮我|麻烦|可以先|先|直接|再|顺便|可以|建议|不妨|尝试)\s*)*(?:使用|采用|利用|选用|调用|运行|执行|启动|开启|通过|借助|配合|试试|跑一下|跑个|(?<=^|[\s，,。：:；;！？!?、]|请|帮我|先|再|直接|可以|建议|顺便|不妨|并|后|前)用)$/;
export const AGY_EN_LEADIN_BEFORE_SLASH_RE = /(?:^|(?<=[\s,;:]))(?:(?:please|let's|try\s+to)\s+)*(?:use|run|invoke|call|try)$/i;

/**
 * Normalize a skill prompt so any expected `/command` sits at the very start,
 * allowing Antigravity's composer typeahead to commit a real slash mention node.
 */
export function normalizeAgyLeadingSlashPrompt(text, slashCommand) {
  const rawText = String(text || '').trim();
  const cmd = String(slashCommand || '').trim();
  if (!cmd || !/^\/[A-Za-z0-9_:-]+$/.test(cmd)) return rawText;
  if (!rawText) return cmd;

  const escapedCmd = cmd.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const leadingRe = new RegExp(`^${escapedCmd}(?![A-Za-z0-9_./\\\\:-])([\\s\\S]*)$`, 'i');
  const leadingMatch = leadingRe.exec(rawText);
  if (leadingMatch) {
    const tail = leadingMatch[1] || '';
    if (!tail) return cmd;
    if (tail.startsWith('\n')) return `${cmd}${tail}`;
    if (/^[ \t]+/.test(tail)) {
      const rest = tail.replace(/^[ \t]+/, '');
      return rest ? `${cmd} ${rest}` : cmd;
    }
    const rest = tail.replace(/^[：:，,、;；]\s*/, '');
    return rest ? `${cmd} ${rest}` : cmd;
  }

  const inlineRe = new RegExp(
    `(?<![A-Za-z0-9_./\\\\:-])(?:\`(${escapedCmd})\`|'(${escapedCmd})'|"(${escapedCmd})"|「(${escapedCmd})」|(${escapedCmd}))(?![A-Za-z0-9_./\\\\:-])`,
    'i'
  );
  const inlineMatch = inlineRe.exec(rawText);
  if (inlineMatch) {
    let before = rawText.slice(0, inlineMatch.index).replace(/[ \t]+$/, '');
    let after = rawText.slice(inlineMatch.index + inlineMatch[0].length).replace(/^[ \t]+/, '');

    const zhStripped = before.replace(AGY_ZH_LEADIN_BEFORE_SLASH_RE, '');
    if (zhStripped !== before) {
      before = zhStripped.replace(/[ \t]+$/, '');
    } else {
      const enStripped = before.replace(AGY_EN_LEADIN_BEFORE_SLASH_RE, '');
      if (enStripped !== before) {
        before = enStripped.replace(/[ \t]+$/, '');
        after = after.replace(/^to\s+/i, '');
      }
    }

    if (!before) {
      after = after.replace(/^[：:，,、;；]\s*/, '');
      const dupMatch = leadingRe.exec(after);
      if (dupMatch) {
        after = (dupMatch[1] || '').replace(/^[ \t：:，,、;；]+/, '');
      }
    }

    let rest = '';
    if (before && after) {
      const noGap = /[，,。：:；;！？!?、（(\[【「『]$/.test(before) || /^[，,。：:；;！？!?、）)\]】」』]/.test(after);
      rest = noGap ? `${before}${after}` : `${before} ${after}`;
    } else {
      rest = before || after;
    }
    return rest ? `${cmd} ${rest}` : cmd;
  }

  return `${cmd} ${rawText}`;
}
