import {
  buildAgyPageHostCss,
  buildAgyScrollbarCss,
  buildAgyThemeTokensCss
} from './ui-tokens.mjs';

export const CONTROL_STYLE_ID = 'agy-control-page-style';
export const CONTROL_STYLE_ATTR = 'data-agy-control-page-style';
export const CONTROL_NAV_ATTR = 'data-agy-control-nav';
export const CONTROL_PAGE_ATTR = 'data-agy-control-page';
export const CONTROL_HOST_ATTR = 'data-agy-control-host';
export const CONTROL_OPEN_HTML_ATTR = 'data-agy-control-page-open';

export function buildControlPageCss() {
  return `
${buildAgyThemeTokensCss(`[${CONTROL_NAV_ATTR}="true"], [${CONTROL_PAGE_ATTR}="true"]`)}
${buildAgyPageHostCss(CONTROL_HOST_ATTR, CONTROL_PAGE_ATTR, CONTROL_OPEN_HTML_ATTR)}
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
    [${CONTROL_PAGE_ATTR}="true"] summary:focus-visible,
    [${CONTROL_PAGE_ATTR}="true"] input:focus-visible,
    [${CONTROL_PAGE_ATTR}="true"] select:focus-visible {
      outline: 2px solid var(--agy-accent);
      outline-offset: 2px;
    }

    [${CONTROL_PAGE_ATTR}="true"] {
      position: absolute;
      inset: 0;
      z-index: 9999;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      container: agy-cp / inline-size;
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
${buildAgyScrollbarCss(`[${CONTROL_PAGE_ATTR}="true"] .agy-cp-sidebar, [${CONTROL_PAGE_ATTR}="true"] .agy-cp-main-body`)}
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
    .agy-cp-shell {
      flex: 1;
      min-height: 0;
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: auto minmax(0, 1fr);
      -webkit-app-region: no-drag;
      app-region: no-drag;
    }

    /* Left navigation column (stacked header + horizontal tabs on narrow containers) */
    .agy-cp-sidebar {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 8px 14px 10px;
      border-block-end: 1px solid var(--agy-hairline);
      background: color-mix(in srgb, var(--agy-surface) 55%, var(--agy-bg));
      min-width: 0;
    }
    .agy-cp-sidebar-top {
      display: flex;
      flex-direction: column;
      gap: 10px;
      min-width: 0;
    }
    .agy-cp-sidebar-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .agy-cp-brand {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
    }
    .agy-cp-brand-icon {
      width: 30px;
      height: 30px;
      border-radius: var(--agy-radius-card);
      flex-shrink: 0;
      display: grid;
      place-items: center;
      color: var(--agy-accent);
      background: var(--agy-accent-soft);
      border: 1px solid var(--agy-accent-border);
    }
    .agy-cp-brand-title {
      margin: 0;
      font-size: 14.5px;
      font-weight: 600;
      letter-spacing: -0.01em;
      display: flex;
      align-items: baseline;
      gap: 6px;
      line-height: 1.25;
      white-space: nowrap;
    }
    .agy-cp-ver {
      font-size: 11px;
      font-weight: 500;
      color: var(--agy-muted);
      font-variant-numeric: tabular-nums;
    }
    .agy-cp-badge {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 11px;
      font-weight: 500;
      padding: 3px 9px;
      border-radius: var(--agy-radius-pill);
      border: 1px solid var(--agy-border);
      background: var(--agy-subtle);
      color: var(--agy-muted);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      width: fit-content;
    }
    .agy-cp-badge.ok { color: var(--agy-ok); background: var(--agy-ok-soft); border-color: var(--agy-ok-border); }
    .agy-cp-badge.warn { color: var(--agy-warn); background: var(--agy-warn-soft); border-color: var(--agy-warn-border); }
    .agy-cp-badge.err { color: var(--agy-err); background: var(--agy-err-soft); border-color: var(--agy-err-border); }
    .agy-cp-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: currentColor;
      flex-shrink: 0;
    }
    .agy-cp-sidebar-nav {
      display: flex;
      flex-direction: row;
      align-items: center;
      gap: 4px;
      overflow-x: auto;
      padding-block: 1px;
      min-width: 0;
    }
    .agy-cp-nav-group {
      display: contents;
    }
    .agy-cp-nav-item {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 6px 10px;
      border-radius: var(--agy-radius-ctrl);
      border: 1px solid transparent;
      background: transparent;
      color: var(--agy-muted);
      font: inherit;
      font-size: 12.5px;
      font-weight: 500;
      text-align: start;
      white-space: nowrap;
      flex-shrink: 0;
      cursor: pointer;
      user-select: none;
      transition: background-color 0.12s ease, color 0.12s ease, border-color 0.12s ease;
    }
    .agy-cp-nav-item svg {
      flex-shrink: 0;
    }
    @media (hover: hover) {
      .agy-cp-nav-item:not(.is-active):hover {
        background: var(--agy-hover);
        color: var(--agy-text);
      }
    }
    .agy-cp-nav-item.is-active {
      background: var(--agy-accent-soft);
      color: var(--agy-accent);
      border-color: var(--agy-accent-border);
      font-weight: 600;
    }
    .agy-cp-nav-pill {
      margin-inline-start: auto;
      font-size: 10.5px;
      font-weight: 600;
      padding: 1px 6px;
      border-radius: var(--agy-radius-pill);
      background: var(--agy-subtle);
      color: var(--agy-muted);
      border: 1px solid var(--agy-hairline);
      font-variant-numeric: tabular-nums;
      line-height: 1.35;
    }
    .agy-cp-nav-pill.is-ok { color: var(--agy-ok); background: var(--agy-ok-soft); border-color: var(--agy-ok-border); }
    .agy-cp-nav-pill.is-warn { color: var(--agy-warn); background: var(--agy-warn-soft); border-color: var(--agy-warn-border); }
    .agy-cp-nav-pill.is-err { color: var(--agy-err); background: var(--agy-err-soft); border-color: var(--agy-err-border); }
    .agy-cp-nav-pill.is-accent { color: var(--agy-accent); background: var(--agy-accent-soft); border-color: var(--agy-accent-border); }

    /* Right workspace pane */
    .agy-cp-main {
      min-width: 0;
      min-height: 0;
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    .agy-cp-main-head {
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
      padding: 10px 16px;
      border-block-end: 1px solid var(--agy-hairline);
      background: var(--agy-bg);
    }
    .agy-cp-main-title-row {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      min-width: 0;
    }
    .agy-cp-main-title {
      margin: 0;
      font-size: 15.5px;
      font-weight: 600;
      letter-spacing: -0.01em;
      line-height: 1.25;
      color: var(--agy-text);
    }
    .agy-cp-main-head-right {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      margin-inline-start: auto;
    }
    .agy-cp-head-controls {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .agy-cp-toast {
      margin: 8px 16px 0;
      padding: 7px 11px;
      border-radius: var(--agy-radius-card);
      font-size: 12px;
      color: inherit;
      background: var(--agy-subtle);
      border: 1px solid var(--agy-hairline);
      flex-shrink: 0;
    }
    .agy-cp-main-body {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      scrollbar-gutter: stable;
      overscroll-behavior: contain;
      scroll-padding-block-start: 16px;
      padding: 14px 16px 32px;
      container: agy-cp-main / inline-size;
    }
    .agy-cp-pane {
      max-width: 1080px;
      width: 100%;
      margin-inline: auto;
      display: flex;
      flex-direction: column;
      gap: 14px;
      min-width: 0;
    }
    .agy-cp-recovery-slot,
    .agy-cp-section-slot {
      display: flex;
      flex-direction: column;
      gap: 14px;
      min-width: 0;
    }

    /* Inner responsive split layouts */
    .agy-cp-overview-grid,
    .agy-cp-usage-split,
    .agy-cp-settings-grid {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 14px;
      align-items: start;
    }
    .agy-cp-col {
      display: flex;
      flex-direction: column;
      gap: 12px;
      min-width: 0;
    }

    /* Outer split media fallback + container query */
    @supports not (container-type: inline-size) {
      @media (min-width: 760px) {
        .agy-cp-shell {
          grid-template-columns: 224px minmax(0, 1fr);
          grid-template-rows: minmax(0, 1fr);
        }
        .agy-cp-sidebar {
          justify-content: space-between;
          overflow-y: auto;
          overscroll-behavior: contain;
          scrollbar-gutter: stable;
          padding: 14px 10px 14px;
          border-block-end: none;
          border-inline-end: 1px solid var(--agy-hairline);
        }
        .agy-cp-sidebar-head {
          flex-direction: column;
          align-items: flex-start;
          padding-inline: 4px;
        }
        .agy-cp-sidebar-nav {
          flex-direction: column;
          align-items: stretch;
          overflow-x: visible;
          gap: 2px;
        }
        .agy-cp-nav-group {
          display: flex;
          flex-direction: column;
          gap: 2px;
        }
        .agy-cp-nav-group + .agy-cp-nav-group {
          margin-block-start: 8px;
          padding-block-start: 8px;
          border-block-start: 1px solid var(--agy-hairline);
        }
        .agy-cp-nav-item {
          width: 100%;
        }
        .agy-cp-main-head {
          padding: 12px 24px;
        }
        .agy-cp-toast {
          margin: 10px 24px 0;
        }
        .agy-cp-main-body {
          padding: 16px 24px 36px;
        }
        .agy-cp-overview-grid {
          grid-template-columns: minmax(0, 1.35fr) minmax(0, 0.9fr);
        }
        .agy-cp-usage-split.has-recent {
          grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
        }
        .agy-cp-settings-grid {
          grid-template-columns: minmax(0, 1.3fr) minmax(0, 0.85fr);
        }
      }
    }
    @supports (container-type: inline-size) {
      @container agy-cp (min-width: 760px) {
        .agy-cp-shell {
          grid-template-columns: 224px minmax(0, 1fr);
          grid-template-rows: minmax(0, 1fr);
        }
        .agy-cp-sidebar {
          justify-content: space-between;
          overflow-y: auto;
          overscroll-behavior: contain;
          scrollbar-gutter: stable;
          padding: 14px 10px 14px;
          border-block-end: none;
          border-inline-end: 1px solid var(--agy-hairline);
        }
        .agy-cp-sidebar-head {
          flex-direction: column;
          align-items: flex-start;
          padding-inline: 4px;
        }
        .agy-cp-sidebar-nav {
          flex-direction: column;
          align-items: stretch;
          overflow-x: visible;
          gap: 2px;
        }
        .agy-cp-nav-group {
          display: flex;
          flex-direction: column;
          gap: 2px;
        }
        .agy-cp-nav-group + .agy-cp-nav-group {
          margin-block-start: 8px;
          padding-block-start: 8px;
          border-block-start: 1px solid var(--agy-hairline);
        }
        .agy-cp-nav-item {
          width: 100%;
        }
        .agy-cp-main-head {
          padding: 12px 24px;
        }
        .agy-cp-toast {
          margin: 10px 24px 0;
        }
        .agy-cp-main-body {
          padding: 16px 24px 36px;
        }
      }
      @container agy-cp-main (min-width: 700px) {
        .agy-cp-overview-grid {
          grid-template-columns: minmax(0, 1.35fr) minmax(0, 0.9fr);
        }
      }
      @container agy-cp-main (min-width: 680px) {
        .agy-cp-usage-split.has-recent {
          grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
        }
        .agy-cp-settings-grid {
          grid-template-columns: minmax(0, 1.3fr) minmax(0, 0.85fr);
        }
      }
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
      min-width: 0;
    }
    .agy-cp-card.is-settings {
      padding: 10px;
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
      flex-wrap: wrap;
    }
    .agy-cp-card-title {
      font-size: 13px;
      font-weight: 600;
      color: inherit;
    }
    .agy-cp-feature-list {
      display: flex;
      flex-direction: column;
      gap: 4px;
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
      white-space: nowrap;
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
    @media (hover: hover) {
      .agy-cp-btn:not(:disabled):hover { background: var(--agy-hover); color: inherit; }
      .agy-cp-btn.primary:not(:disabled):hover { background: var(--agy-accent); color: var(--agy-accent-fg); filter: brightness(1.08); }
      .agy-cp-btn.danger:not(:disabled):hover { background: var(--agy-err); color: var(--agy-err-fg); filter: brightness(1.08); }
    }
    .agy-cp-icon-btn {
      width: 28px;
      height: 28px;
      padding: 0;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border: 1px solid var(--agy-hairline);
      border-radius: var(--agy-radius-ctrl);
      background: var(--agy-subtle);
      color: var(--agy-muted);
      font-size: 14px;
      line-height: 1;
      cursor: pointer;
      transition: background-color 0.12s ease, color 0.12s ease;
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
    .agy-cp-kpi {
      padding: 9px 11px;
      border-radius: var(--agy-radius-card);
      border: 1px solid var(--agy-hairline);
      background: var(--agy-surface);
      box-shadow: var(--agy-shadow-card);
    }
    .agy-cp-kpi-lbl { font-size: 10.5px; color: var(--agy-muted); }
    .agy-cp-kpi-val {
      margin-top: 2px;
      font-size: 14px;
      font-weight: 600;
      color: inherit;
      font-variant-numeric: tabular-nums;
    }
    .agy-cp-kpi-sub {
      margin-top: 2px;
      font-size: 10.5px;
      color: var(--agy-muted);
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
      padding: 8px 11px;
      font-size: 12px;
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
      padding: 9px 11px;
      display: flex;
      flex-direction: column;
      gap: 6px;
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
      padding: 2px 8px;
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
      font-size: 12px;
      color: var(--agy-muted);
      padding: 14px 6px;
      text-align: center;
    }
    .agy-cp-hidden { display: none !important; }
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
      white-space: nowrap;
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
      padding: 8px 11px;
      border-radius: var(--agy-radius-card);
      border: 1px solid var(--agy-hairline);
      background: var(--agy-surface);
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
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
    }
    .agy-cp-speed-table {
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .agy-cp-speed-model-row {
      display: grid;
      grid-template-columns: minmax(90px, 1fr) auto auto;
      align-items: center;
      gap: 8px;
      padding: 6px 10px;
      border-radius: var(--agy-radius-card);
      border: 1px solid var(--agy-hairline);
      background: var(--agy-subtle);
      font-size: 11px;
      font-variant-numeric: tabular-nums;
    }
    .agy-cp-speed-model-row .is-hide-sm {
      display: none;
    }
    @supports not (container-type: inline-size) {
      @media (min-width: 560px) {
        .agy-cp-speed-kpis {
          grid-template-columns: repeat(4, minmax(0, 1fr));
        }
        .agy-cp-speed-model-row {
          grid-template-columns: minmax(120px, 1.5fr) auto auto auto;
        }
        .agy-cp-speed-model-row .is-hide-sm {
          display: initial;
        }
      }
    }
    @supports (container-type: inline-size) {
      @container agy-cp-main (min-width: 560px) {
        .agy-cp-speed-kpis {
          grid-template-columns: repeat(4, minmax(0, 1fr));
        }
        .agy-cp-speed-model-row {
          grid-template-columns: minmax(120px, 1.5fr) auto auto auto;
        }
        .agy-cp-speed-model-row .is-hide-sm {
          display: initial;
        }
      }
    }

    .agy-cp-skill-toolbar {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }
    .agy-cp-search-wrap {
      position: relative;
      display: flex;
      align-items: center;
      flex: 1 1 220px;
      min-width: 0;
    }
    .agy-cp-search-ico {
      position: absolute;
      inset-inline-start: 10px;
      color: var(--agy-muted);
      pointer-events: none;
      display: inline-flex;
      align-items: center;
    }
    .agy-cp-search {
      width: 100%;
      height: 32px;
      padding: 0 30px;
      border-radius: var(--agy-radius-ctrl);
      border: 1px solid var(--agy-border);
      background: var(--agy-surface);
      color: inherit;
      font-family: inherit;
      font-size: 12px;
      outline: none;
    }
    .agy-cp-search::placeholder { color: var(--agy-muted); }
    .agy-cp-search:focus { border-color: var(--agy-accent); }
    .agy-cp-search-clear {
      position: absolute;
      inset-inline-end: 6px;
      width: 20px;
      height: 20px;
      border: none;
      border-radius: 5px;
      background: transparent;
      color: var(--agy-muted);
      display: none;
      align-items: center;
      justify-content: center;
      cursor: pointer;
    }
    .agy-cp-search-clear.visible { display: inline-flex; }
    @media (hover: hover) {
      .agy-cp-search-clear:hover { background: var(--agy-subtle); color: var(--agy-text); }
    }
    .agy-cp-filter-row {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .agy-cp-filter {
      border: 1px solid transparent;
      background: var(--agy-subtle);
      color: var(--agy-muted);
      border-radius: var(--agy-radius-pill);
      padding: 4px 10px;
      font-family: inherit;
      font-size: 11px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
    }
    .agy-cp-filter.is-sort { margin-inline-start: auto; }
    @media (hover: hover) {
      .agy-cp-filter:not(.is-active):hover { background: var(--agy-hover); color: var(--agy-text); }
    }
    .agy-cp-filter.is-active {
      background: var(--agy-accent);
      color: var(--agy-accent-fg);
      font-weight: 600;
    }
    .agy-cp-banner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      padding: 8px 10px;
      border-radius: var(--agy-radius-card);
      background: var(--agy-warn-soft);
      border: 1px solid var(--agy-warn-border);
      color: var(--agy-warn);
      font-size: 12px;
    }
    .agy-cp-banner.is-err {
      background: var(--agy-err-soft);
      border-color: var(--agy-err-border);
      color: var(--agy-err);
    }
    .agy-cp-skill-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(260px, 100%), 1fr));
      gap: 10px;
    }
    .agy-cp-skill-card {
      padding: 11px 12px;
      border-radius: var(--agy-radius-card);
      border: 1px solid var(--agy-hairline);
      background: var(--agy-surface);
      color: var(--agy-card-text);
      display: flex;
      flex-direction: column;
      gap: 6px;
      min-width: 0;
      box-shadow: var(--agy-shadow-card);
    }
    .agy-cp-skill-card.is-bg {
      background: var(--agy-subtle);
      opacity: 0.92;
      box-shadow: none;
    }
    .agy-cp-skill-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 8px;
    }
    .agy-cp-skill-title {
      font-size: 12.5px;
      font-weight: 600;
      color: inherit;
      line-height: 1.35;
    }
    .agy-cp-skill-sub {
      font-family: var(--agy-font-mono);
      font-size: 10.5px;
      color: var(--agy-muted);
      margin-top: 1px;
      word-break: break-word;
    }
    .agy-cp-skill-tags {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      flex-shrink: 0;
      flex-wrap: wrap;
    }
    .agy-cp-skill-tag {
      font-size: 10px;
      font-weight: 600;
      padding: 1px 6px;
      border-radius: var(--agy-radius-pill);
      border: 1px solid var(--agy-hairline);
      background: var(--agy-subtle);
      color: var(--agy-muted);
      white-space: nowrap;
    }
    .agy-cp-skill-tag.is-high {
      color: var(--agy-ok);
      background: var(--agy-ok-soft);
      border-color: var(--agy-ok-border);
    }
    .agy-cp-skill-reason {
      font-size: 12px;
      color: var(--agy-muted);
      line-height: 1.45;
    }
    .agy-cp-skill-cmd {
      margin-top: auto;
      width: 100%;
      text-align: start;
      padding: 6px 8px;
      border-radius: var(--agy-radius-ctrl);
      border: 1px solid var(--agy-hairline);
      background: var(--agy-subtle);
      color: inherit;
      font-family: inherit;
      font-size: 11.5px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      cursor: pointer;
    }
    @media (hover: hover) {
      .agy-cp-skill-cmd:hover { border-color: var(--agy-border); background: var(--agy-hover); }
    }
    .agy-cp-skill-cmd-hint {
      font-size: 10.5px;
      color: var(--agy-muted);
      flex-shrink: 0;
    }
    .agy-cp-skill-note {
      margin-top: auto;
      font-size: 11px;
      color: var(--agy-muted);
    }
    .agy-cp-bg-toggle {
      width: 100%;
      padding: 7px 10px;
      border-radius: var(--agy-radius-ctrl);
      border: 1px dashed var(--agy-hairline);
      background: transparent;
      color: var(--agy-muted);
      font-family: inherit;
      font-size: 11.5px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      cursor: pointer;
      text-align: start;
    }
    @media (hover: hover) {
      .agy-cp-bg-toggle:hover { background: var(--agy-hover); color: var(--agy-text); border-color: var(--agy-border); }
    }
    .agy-cp-bg-divider {
      font-size: 11px;
      font-weight: 600;
      color: var(--agy-muted);
      padding: 2px 2px 0;
    }

    .agy-cp-usage-kpis {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 10px;
    }
    .agy-cp-usage-kpis .agy-cp-kpi-val {
      font-size: 17px;
      font-weight: 700;
    }
    .agy-cp-rank-list,
    .agy-cp-recent-list {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .agy-cp-rank-row {
      width: 100%;
      text-align: start;
      border: 1px solid var(--agy-hairline);
      border-radius: var(--agy-radius-card);
      padding: 8px 10px;
      background: var(--agy-subtle);
      color: var(--agy-card-text);
      font-family: inherit;
      display: flex;
      flex-direction: column;
      gap: 5px;
      cursor: pointer;
    }
    @media (hover: hover) {
      .agy-cp-rank-row:hover { border-color: var(--agy-border); background: var(--agy-hover); }
    }
    .agy-cp-bar-track {
      width: 100%;
      height: 5px;
      border-radius: 999px;
      background: var(--agy-track);
      overflow: hidden;
    }
    .agy-cp-bar-fill {
      height: 100%;
      border-radius: 999px;
      background: var(--agy-accent);
    }
    .agy-cp-recent-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 7px 10px;
      border-radius: var(--agy-radius-card);
      border: 1px solid var(--agy-hairline);
      background: var(--agy-subtle);
      color: var(--agy-card-text);
    }

    .agy-cp-inline-row {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .agy-cp-form-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
    }
    @supports not (container-type: inline-size) {
      @media (max-width: 540px) {
        .agy-cp-form-grid { grid-template-columns: 1fr; }
      }
    }
    @supports (container-type: inline-size) {
      @container agy-cp-main (max-width: 480px) {
        .agy-cp-form-grid { grid-template-columns: 1fr; }
      }
    }
    .agy-cp-field {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: 0;
    }
    .agy-cp-field label {
      font-size: 11px;
      font-weight: 600;
      color: var(--agy-muted);
    }
    .agy-cp-field input,
    .agy-cp-field select {
      width: 100%;
      height: 30px;
      padding: 0 8px;
      border-radius: var(--agy-radius-ctrl);
      border: 1px solid var(--agy-border);
      background: var(--agy-surface);
      color: var(--agy-text);
      font-family: inherit;
      font-size: 12px;
      outline: none;
    }
    .agy-cp-field input:focus,
    .agy-cp-field select:focus { border-color: var(--agy-accent); }
    .agy-cp-check-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .agy-cp-check-card {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 9px 10px;
      border-radius: var(--agy-radius-card);
      border: 1px solid var(--agy-hairline);
      background: var(--agy-subtle);
      cursor: pointer;
      user-select: none;
    }
    .agy-cp-check-card input[type="checkbox"] {
      width: 15px;
      height: 15px;
      flex-shrink: 0;
      accent-color: var(--agy-accent);
      cursor: pointer;
    }
    .agy-cp-check-title {
      font-size: 12.5px;
      font-weight: 500;
      color: var(--agy-text);
      line-height: 1.35;
    }
    .agy-cp-form-foot {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 8px;
      padding-top: 8px;
      border-top: 1px solid var(--agy-hairline);
    }
    .agy-cp-history-kpis {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 10px;
    }
    @supports not (container-type: inline-size) {
      @media (max-width: 540px) {
        .agy-cp-history-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      }
    }
    @supports (container-type: inline-size) {
      @container agy-cp-main (max-width: 540px) {
        .agy-cp-history-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      }
    }
    .agy-cp-history-kpis .agy-cp-kpi-val {
      font-size: 16px;
      font-weight: 700;
    }
    .agy-cp-history-kpis .agy-cp-kpi-sub {
      margin-top: 2px;
      font-size: 10.5px;
      color: var(--agy-muted);
      font-variant-numeric: tabular-nums;
    }
    .agy-cp-history-list {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .agy-cp-history-item summary {
      align-items: flex-start;
    }
    .agy-cp-history-sum {
      display: flex;
      flex-direction: column;
      gap: 4px;
      flex: 1;
      min-width: 0;
    }
    .agy-cp-history-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      min-width: 0;
    }
    .agy-cp-history-left {
      display: flex;
      align-items: center;
      gap: 5px;
      min-width: 0;
      flex-wrap: wrap;
    }
    .agy-cp-history-title {
      font-size: 12px;
      font-weight: 600;
      color: var(--agy-text);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      min-width: 0;
    }
    .agy-cp-history-meta {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      font-size: 11px;
      color: var(--agy-muted);
      font-variant-numeric: tabular-nums;
    }
    .agy-cp-history-time {
      font-size: 11px;
      color: var(--agy-muted);
      flex-shrink: 0;
      font-variant-numeric: tabular-nums;
    }
    .agy-cp-history-subgrid {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .agy-cp-history-pred {
      padding: 6px 8px;
      border-radius: var(--agy-radius-ctrl);
      border: 1px solid var(--agy-hairline);
      background: var(--agy-surface);
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .agy-cp-history-pred.is-adopted {
      border-color: var(--agy-ok-border);
      background: var(--agy-ok-soft);
    }
    .agy-cp-skill-tag.is-err {
      color: var(--agy-err);
      background: var(--agy-err-soft);
      border-color: var(--agy-err-border);
    }
    .agy-cp-skill-tag.is-accent {
      color: var(--agy-accent);
      background: var(--agy-accent-soft);
      border-color: var(--agy-accent-border);
    }
    @media (prefers-reduced-motion: reduce) {
      [${CONTROL_NAV_ATTR}="true"], [${CONTROL_PAGE_ATTR}="true"] * {
        transition-duration: 0.01ms !important;
      }
    }
  `;
}
