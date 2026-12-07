import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';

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

export function renderAuxPaneHtml({ version = '0.1.0' } = {}) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="color-scheme" content="light dark" />
  <title>Agy Kit</title>
  <script src="/preload.js"></script>
  <style>
    :root {
      color-scheme: light dark;
      --surface: var(--card, color-mix(in srgb, var(--foreground, #1f2328) 3%, var(--background, #fafafa)));
      --surface-subtle: color-mix(in srgb, var(--foreground, #1f2328) 4.5%, transparent);
      --surface-hover: var(--accent, color-mix(in srgb, var(--foreground, #1f2328) 7%, transparent));
      --line: var(--border, color-mix(in srgb, var(--foreground, #1f2328) 12%, transparent));
      --line-subtle: color-mix(in srgb, var(--foreground, #1f2328) 8%, transparent);
      --text: var(--foreground, #1f2328);
      --text-muted: var(--muted-foreground, color-mix(in srgb, var(--foreground, #1f2328) 60%, transparent));
      --accent-primary: var(--primary, #2563eb);
      --accent-primary-fg: var(--primary-foreground, #ffffff);

      --ok-light: #15803d;
      --ok-dark: #4ade80;
      --ok-bg-light: rgba(22, 163, 74, 0.1);
      --ok-bg-dark: rgba(74, 222, 128, 0.14);
      --ok-border-light: rgba(22, 163, 74, 0.28);
      --ok-border-dark: rgba(74, 222, 128, 0.28);

      --warn-light: #b45309;
      --warn-dark: #fbbf24;
      --warn-bg-light: rgba(245, 158, 11, 0.1);
      --warn-bg-dark: rgba(251, 191, 36, 0.13);
      --warn-border-light: rgba(217, 119, 6, 0.34);
      --warn-border-dark: rgba(251, 191, 36, 0.3);

      --err-light: #dc2626;
      --err-dark: #f87171;
      --err-bg-light: rgba(220, 38, 38, 0.09);
      --err-bg-dark: rgba(248, 113, 113, 0.14);
      --err-border-light: rgba(220, 38, 38, 0.3);
      --err-border-dark: rgba(248, 113, 113, 0.32);

      --ok: var(--ok-light);
      --ok-bg: var(--ok-bg-light);
      --ok-border: var(--ok-border-light);
      --warn: var(--warn-light);
      --warn-bg: var(--warn-bg-light);
      --warn-border: var(--warn-border-light);
      --err: var(--err-light);
      --err-bg: var(--err-bg-light);
      --err-border: var(--err-border-light);

      --scrollbar-thumb-light: rgba(15, 23, 42, 0.22);
      --scrollbar-thumb-dark: rgba(248, 250, 252, 0.22);
      --scrollbar-thumb: var(--scrollbar-thumb-light);
      --scrollbar-track: transparent;

      --shadow-card:
        0 1px 2px oklch(0 0 0 / 0.04),
        0 2px 6px -1px oklch(0 0 0 / 0.04);
      --switch-track: var(--muted, color-mix(in srgb, var(--foreground, #1f2328) 20%, transparent));
      --switch-knob: #ffffff;
    }

    @media (prefers-color-scheme: dark) {
      :root {
        --ok: var(--ok-dark);
        --ok-bg: var(--ok-bg-dark);
        --ok-border: var(--ok-border-dark);
        --warn: var(--warn-dark);
        --warn-bg: var(--warn-bg-dark);
        --warn-border: var(--warn-border-dark);
        --err: var(--err-dark);
        --err-bg: var(--err-bg-dark);
        --err-border: var(--err-border-dark);
        --scrollbar-thumb: var(--scrollbar-thumb-dark);
        --shadow-card: 0 1px 2px oklch(0 0 0 / 0.22);
      }
    }

    @supports (color: light-dark(white, black)) {
      :root {
        --ok: light-dark(var(--ok-light), var(--ok-dark));
        --ok-bg: light-dark(var(--ok-bg-light), var(--ok-bg-dark));
        --ok-border: light-dark(var(--ok-border-light), var(--ok-border-dark));
        --warn: light-dark(var(--warn-light), var(--warn-dark));
        --warn-bg: light-dark(var(--warn-bg-light), var(--warn-bg-dark));
        --warn-border: light-dark(var(--warn-border-light), var(--warn-border-dark));
        --err: light-dark(var(--err-light), var(--err-dark));
        --err-bg: light-dark(var(--err-bg-light), var(--err-bg-dark));
        --err-border: light-dark(var(--err-border-light), var(--err-border-dark));
        --scrollbar-thumb: light-dark(var(--scrollbar-thumb-light), var(--scrollbar-thumb-dark));
      }
    }

    * { box-sizing: border-box; }

    html, body {
      margin: 0;
      padding: 0;
      overscroll-behavior: contain;
      scrollbar-width: thin;
      scrollbar-color: var(--scrollbar-thumb) var(--scrollbar-track);
    }

    @supports not (scrollbar-color: auto) {
      html, body { scrollbar-width: auto; }
      html::-webkit-scrollbar, body::-webkit-scrollbar { width: 8px; height: 8px; }
      html::-webkit-scrollbar-thumb, body::-webkit-scrollbar-thumb {
        background: var(--scrollbar-thumb);
        border-radius: 999px;
      }
      html::-webkit-scrollbar-track, body::-webkit-scrollbar-track { background: var(--scrollbar-track); }
    }

    body {
      background: var(--background, #fafafa);
      color: var(--text);
      font: 13px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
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

    /* Cards (concentric outer 12px / inner 8px) */
    .card {
      border: 1px solid var(--line);
      border-radius: 12px;
      padding: 12px;
      background: var(--surface);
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
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
      padding: 1px 4px;
      border-radius: 4px;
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
      color: var(--text);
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
      color: var(--text);
      border-radius: 8px;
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
      background: #dc2626;
      color: #ffffff;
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
        background: #dc2626;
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
      color: var(--text);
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
      color: var(--text);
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
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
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
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
      word-break: break-all;
      user-select: all;
      color: var(--text);
    }

    /* Collapsible diagnostics */
    .diag-disclosure {
      border: 1px solid var(--line);
      border-radius: 12px;
      background: var(--surface);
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
      color: var(--text);
    }
    .diag-chevron {
      transition: transform 0.16s ease;
      color: var(--text-muted);
    }
    .diag-disclosure[open] .diag-chevron { transform: rotate(90deg); }
    .diag-meta {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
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
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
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

    /* Context Meter Card (zero-CDP native view) */
    .card-context {
      display: flex;
      flex-direction: column;
      gap: 9px;
      padding: 11px 12px;
    }
    .ctx-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .ctx-head-left {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }
    .ctx-title {
      font-size: 12.5px;
      font-weight: 600;
      color: var(--text);
      white-space: nowrap;
    }
    .ctx-model-chip {
      font-size: 10.5px;
      font-weight: 500;
      padding: 1.5px 6px;
      border-radius: 999px;
      border: 1px solid var(--line);
      background: var(--surface-subtle);
      color: var(--text-muted);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      max-width: 155px;
    }
    .ctx-controls {
      display: flex;
      align-items: center;
      gap: 4px;
      flex-shrink: 0;
    }
    .ctx-seg {
      display: inline-flex;
      padding: 2px;
      border-radius: 7px;
      background: var(--surface-subtle);
      border: 1px solid var(--line-subtle);
      gap: 2px;
    }
    .ctx-seg-btn {
      border: none;
      background: transparent;
      color: var(--text-muted);
      border-radius: 5px;
      padding: 2px 7px;
      font-family: inherit;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
    }
    .ctx-seg-btn.active {
      background: var(--surface);
      color: var(--text);
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08), 0 0 0 1px var(--line-subtle);
    }
    .ctx-icon-btn {
      width: 24px;
      height: 24px;
      padding: 0;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border: 1px solid var(--line);
      border-radius: 6px;
      background: var(--surface-subtle);
      color: var(--text-muted);
      font-size: 13px;
      cursor: pointer;
    }
    .ctx-icon-btn:hover { color: var(--text); background: var(--surface-hover); }
    .ctx-hero {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .ctx-hero-val {
      display: flex;
      align-items: baseline;
      gap: 6px;
    }
    .ctx-hero-num {
      font-size: 17px;
      font-weight: 700;
      letter-spacing: -0.015em;
      font-variant-numeric: tabular-nums;
      color: var(--ok);
    }
    .ctx-hero-num.level-warn { color: var(--warn); }
    .ctx-hero-num.level-critical { color: var(--err); }
    .ctx-hero-pct {
      font-size: 11.5px;
      font-weight: 600;
      color: var(--text-muted);
      font-variant-numeric: tabular-nums;
    }
    .ctx-hero-sub {
      font-size: 11px;
      color: var(--text-muted);
      font-variant-numeric: tabular-nums;
      display: flex;
      align-items: center;
      gap: 5px;
      flex-wrap: wrap;
    }
    .ctx-source-tag {
      font-size: 10px;
      padding: 1px 5px;
      border-radius: 5px;
      border: 1px solid var(--line);
      background: var(--surface-subtle);
      color: var(--text-muted);
    }
    .ctx-bar {
      display: flex;
      height: 10px;
      border-radius: 999px;
      overflow: hidden;
      background: var(--surface-subtle);
      gap: 1px;
    }
    .ctx-bar-seg {
      height: 100%;
      min-width: 2px;
      transition: opacity 0.12s ease;
    }
    .ctx-grid {
      display: grid;
      grid-template-columns: repeat(10, minmax(0, 1fr));
      gap: 3px;
    }
    .ctx-cell {
      height: 10px;
      border-radius: 2.5px;
      transition: opacity 0.12s ease;
    }
    .ctx-bar-seg.dimmed,
    .ctx-cell.dimmed,
    .ctx-cat-row.dimmed { opacity: 0.34; }
    .ctx-cat-row.active { background: var(--surface-hover); }
    .ctx-hover-readout {
      font-size: 10.5px;
      color: var(--text-muted);
      min-height: 14px;
      font-variant-numeric: tabular-nums;
    }
    .ctx-cats {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 2px 8px;
    }
    .ctx-cat-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 5px;
      padding: 3px 5px;
      border-radius: 5px;
      font-size: 11px;
      font-variant-numeric: tabular-nums;
    }
    .ctx-cat-left {
      display: flex;
      align-items: center;
      gap: 5px;
      min-width: 0;
    }
    .ctx-swatch {
      width: 7px;
      height: 7px;
      border-radius: 2px;
      flex-shrink: 0;
    }
    .ctx-cat-name {
      color: var(--text);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .ctx-cat-val {
      color: var(--text-muted);
      font-size: 10.5px;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .ctx-kpis {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 6px;
    }
    .ctx-kpi {
      padding: 6px 8px;
      border-radius: 8px;
      border: 1px solid var(--line-subtle);
      background: var(--surface-subtle);
    }
    .ctx-kpi-lbl {
      font-size: 10px;
      color: var(--text-muted);
    }
    .ctx-kpi-val {
      margin-top: 2px;
      font-size: 12px;
      font-weight: 600;
      color: var(--text);
      font-variant-numeric: tabular-nums;
    }
    .ctx-details {
      border: 1px solid var(--line-subtle);
      border-radius: 8px;
      background: var(--surface-subtle);
      overflow: hidden;
    }
    .ctx-details summary {
      list-style: none;
      padding: 6px 9px;
      font-size: 11px;
      font-weight: 600;
      color: var(--text);
      cursor: pointer;
    }
    .ctx-details summary::-webkit-details-marker { display: none; }
    .ctx-details-body {
      border-top: 1px solid var(--line-subtle);
      padding: 6px 9px;
      display: flex;
      flex-direction: column;
      gap: 3px;
      font-size: 11px;
      color: var(--text-muted);
      font-variant-numeric: tabular-nums;
    }
    .ctx-detail-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .ctx-detail-name {
      color: var(--text);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .ctx-empty {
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

    <section id="context-card" class="card card-context" aria-live="polite">
      <div class="ctx-head">
        <div class="ctx-head-left">
          <span class="ctx-title">当前对话上下文余量</span>
          <span id="ctx-model" class="ctx-model-chip hidden"></span>
        </div>
        <div class="ctx-controls">
          <div class="ctx-seg">
            <button id="ctx-view-bar" type="button" class="ctx-seg-btn active">条形</button>
            <button id="ctx-view-grid" type="button" class="ctx-seg-btn">网格</button>
          </div>
          <button id="ctx-refresh" type="button" class="ctx-icon-btn" title="刷新上下文统计" aria-label="刷新上下文统计">↻</button>
        </div>
      </div>
      <div id="ctx-body">
        <div class="ctx-empty">正在读取当前对话上下文…</div>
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
        <label class="row row-feature" for="opt-rail">
          <div class="row-main">
            <span class="icon-chip" aria-hidden="true">
              <svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                <rect x="3" y="4" width="18" height="16" rx="2.5" />
                <path d="M9 4v16" />
              </svg>
            </span>
            <div class="row-copy">
              <div class="row-title-line">
                <span class="row-title">侧边栏折叠 48px 图标轨与悬浮展开</span>
                <span id="state-rail" class="mode-tag hidden"></span>
              </div>
              <div class="row-desc">折叠左侧栏保留 48px 窄图标轨，悬停浮层展开完整侧栏</div>
            </div>
          </div>
          <span class="switch"><input type="checkbox" role="switch" id="opt-rail" /><span class="slider"></span></span>
        </label>

        <label class="row row-feature" for="opt-topbar">
          <div class="row-main">
            <span class="icon-chip" aria-hidden="true">
              <svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                <rect x="3" y="4" width="18" height="16" rx="2.5" />
                <path d="M3 9h18" />
                <path d="M9 4v5" />
                <path d="M15 4v5" />
              </svg>
            </span>
            <div class="row-copy">
              <div class="row-title-line">
                <span class="row-title">全屏侧边栏顶栏统一标签页</span>
                <span id="state-topbar" class="mode-tag hidden"></span>
              </div>
              <div class="row-desc">右侧栏最大化时，顶栏显示主对话与文件、审查、终端统一标签</div>
            </div>
          </div>
          <span class="switch"><input type="checkbox" role="switch" id="opt-topbar" /><span class="slider"></span></span>
        </label>

        <label class="row row-feature" for="opt-browser-toolbar">
          <div class="row-main">
            <span class="icon-chip" aria-hidden="true">
              <svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                <rect x="5" y="2.5" width="14" height="19" rx="2.5" />
                <path d="M10 18.5h4" />
              </svg>
            </span>
            <div class="row-copy">
              <div class="row-title-line">
                <span class="row-title">内置浏览器顶栏设备分辨率切换</span>
                <span id="state-browser-toolbar" class="mode-tag hidden"></span>
              </div>
              <div class="row-desc">在内置浏览器地址栏右侧提供手机/平板/桌面尺寸与横竖屏切换</div>
            </div>
          </div>
          <span class="switch"><input type="checkbox" role="switch" id="opt-browser-toolbar" /><span class="slider"></span></span>
        </label>

        <label class="row row-feature" for="opt-skill-copilot">
          <div class="row-main">
            <span class="icon-chip" aria-hidden="true">
              <svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                <path d="M12 3l2.2 5.2L19.5 10.5l-5.3 2.3L12 18l-2.2-5.2L4.5 10.5l5.3-2.3L12 3z" />
                <circle cx="18.5" cy="18.5" r="1.5" />
              </svg>
            </span>
            <div class="row-copy">
              <div class="row-title-line">
                <span class="row-title">输入框 Skill Copilot 浮层</span>
                <span id="state-skill-copilot" class="mode-tag hidden"></span>
              </div>
              <div class="row-desc">在对话输入框旁挂载 Skill 面板，支持 AI 预测下一步、中文卡片与使用统计</div>
            </div>
          </div>
          <span class="switch"><input type="checkbox" role="switch" id="opt-skill-copilot" /><span class="slider"></span></span>
        </label>

        <label class="row row-feature" for="opt-context-meter">
          <div class="row-main">
            <span class="icon-chip" aria-hidden="true">
              <svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                <path d="M12 2a10 10 0 1 0 10 10" />
                <path d="M12 2v10l7-7" />
              </svg>
            </span>
            <div class="row-copy">
              <div class="row-title-line">
                <span class="row-title">输入框对话上下文余量</span>
                <span id="state-context-meter" class="mode-tag hidden"></span>
              </div>
              <div class="row-desc">在对话输入框旁实时显示当前会话上下文剩余容量，点击查看 Token 分布与缓存命中</div>
            </div>
          </div>
          <span class="switch"><input type="checkbox" role="switch" id="opt-context-meter" /><span class="slider"></span></span>
        </label>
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
      var elBadge = document.getElementById('status-badge');
      var elDot = document.getElementById('dot');
      var elStatus = document.getElementById('statusText');
      var elDiagDisclosure = document.getElementById('diag-disclosure');
      var elDiagMeta = document.getElementById('diag-meta');
      var elDiag = document.getElementById('diag');
      var elRecovery = document.getElementById('recovery-card');
      var elRecoveryDesc = document.getElementById('recovery-desc');
      var elBtnRelaunch = document.getElementById('btn-relaunch');
      var elManualCmd = document.getElementById('manual-cmd');
      var elBtnCopy = document.getElementById('btn-copy-cmd');
      var elFeatureList = document.getElementById('feature-list');
      var elEnabled = document.getElementById('opt-enabled');
      var elRail = document.getElementById('opt-rail');
      var elTopbar = document.getElementById('opt-topbar');
      var elBrowserToolbar = document.getElementById('opt-browser-toolbar');
      var elSkillCopilot = document.getElementById('opt-skill-copilot');
      var elContextMeter = document.getElementById('opt-context-meter');
      var elStateRail = document.getElementById('state-rail');
      var elStateTopbar = document.getElementById('state-topbar');
      var elStateBrowserToolbar = document.getElementById('state-browser-toolbar');
      var elStateSkillCopilot = document.getElementById('state-skill-copilot');
      var elStateContextMeter = document.getElementById('state-context-meter');
      var elBtn = document.getElementById('btn-reinject');
      var elBtnCheckUpdate = document.getElementById('btn-check-update');
      var elBtnApplyUpdate = document.getElementById('btn-apply-update');
      var elUpdateInfo = document.getElementById('update-info');
      var elMsg = document.getElementById('msg');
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

      function makePill(text, ok) {
        var span = document.createElement('span');
        span.className = ok ? 'pill ok' : 'pill';
        span.textContent = text;
        return span;
      }

      function setModeTag(el, label, visible) {
        if (!el) return;
        if (visible && label) {
          el.textContent = label;
          el.classList.remove('hidden');
        } else {
          el.textContent = '';
          el.classList.add('hidden');
        }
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
          var head = document.createElement('div');
          head.className = 'update-head';
          head.textContent = u.message;
          elUpdateInfo.appendChild(head);
          hasContent = true;
        }
        if (u.commits && u.commits.length) {
          var list = document.createElement('ul');
          list.className = 'commit-list';
          u.commits.slice(0, 3).forEach(function (c) {
            var item = document.createElement('li');
            item.className = 'commit-item';
            var sha = document.createElement('code');
            sha.className = 'commit-sha';
            sha.textContent = c.sha || '';
            var subj = document.createElement('span');
            subj.className = 'commit-subject';
            subj.textContent = c.subject || '';
            item.appendChild(sha);
            item.appendChild(subj);
            list.appendChild(item);
          });
          elUpdateInfo.appendChild(list);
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
        elRail.checked = s.sidebarHoverRail !== false;
        elTopbar.checked = s.topBarUnifiedTabs !== false;
        elBrowserToolbar.checked = s.browserToolbar !== false;
        elSkillCopilot.checked = s.skillCopilot !== false;
        elContextMeter.checked = s.contextMeter !== false;
        elRail.disabled = !masterEnabled;
        elTopbar.disabled = !masterEnabled;
        elBrowserToolbar.disabled = !masterEnabled;
        elSkillCopilot.disabled = !masterEnabled;
        elContextMeter.disabled = !masterEnabled;
        elFeatureList.classList.toggle('is-disabled', !masterEnabled);

        var connState = h.connectionState || (h.connected ? 'connected' : 'port-missing');
        var badgeKind = 'err';
        if (connState === 'connected') {
          if (!masterEnabled) {
            badgeKind = 'warn';
            elStatus.textContent = '已暂停 (' + (h.windowCount || 0) + ' 窗口)';
          } else {
            badgeKind = 'ok';
            elStatus.textContent = '运行正常 (' + (h.windowCount || 0) + ' 窗口)';
          }
        } else if (connState === 'waiting-window') {
          badgeKind = 'warn';
          elStatus.textContent = '等待主窗口';
        } else if (connState === 'port-missing' || connState === 'port-stale') {
          badgeKind = 'err';
          elStatus.textContent = '未开启调试端口';
        } else {
          badgeKind = 'err';
          elStatus.textContent = '连接异常';
        }
        elBadge.className = 'badge ' + badgeKind;
        elDot.className = 'dot ' + badgeKind;

        var fs = (masterEnabled && h.featureStates) ? h.featureStates : null;
        var railMap = { collapsed: '图标轨', floating: '悬浮展开' };
        var topbarMap = { maximized: '全屏标签', conversation: '主对话' };
        var btMap = { mounted: '已挂载', emulating: '模拟中' };
        var scMap = { mounted: '已挂载', open: '面板展开' };
        var cmMap = { mounted: '已挂载', open: '面板展开' };
        setModeTag(elStateRail, fs && railMap[fs.sidebarHoverRail], Boolean(fs && railMap[fs.sidebarHoverRail]));
        setModeTag(elStateTopbar, fs && topbarMap[fs.topBarUnifiedTabs], Boolean(fs && topbarMap[fs.topBarUnifiedTabs]));
        setModeTag(elStateBrowserToolbar, fs && btMap[fs.browserToolbar], Boolean(fs && btMap[fs.browserToolbar]));
        setModeTag(elStateSkillCopilot, fs && scMap[fs.skillCopilot], Boolean(fs && scMap[fs.skillCopilot]));
        setModeTag(elStateContextMeter, fs && cmMap[fs.contextMeter], Boolean(fs && cmMap[fs.contextMeter]));

        var needsRecovery = connState === 'port-missing' || connState === 'port-stale';
        if (needsRecovery) {
          elRecovery.classList.remove('hidden');
          elRecoveryDesc.textContent = connState === 'port-stale'
            ? '检测到残留的 DevToolsActivePort，当前调试端口不可达，请以调试模式重启 Antigravity。'
            : '原生界面注入依赖 --remote-debugging-port=0，当前未检测到活动调试端口。';
          elManualCmd.textContent = launch.manualCommand || 'open -a Antigravity --args --remote-debugging-port=0';
          if (launch.canRelaunch) {
            elBtnRelaunch.classList.remove('hidden');
            elBtnRelaunch.disabled = Boolean(launch.relaunchInProgress);
          } else {
            elBtnRelaunch.classList.add('hidden');
          }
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
          var winLine = document.createElement('div');
          winLine.textContent = '窗口: ' + h.windows.map(function (w) { return w.title || w.id; }).join(', ');
          elDiag.appendChild(winLine);
        }

        if (h.featureStates || h.domChecks) {
          var pills = document.createElement('div');
          pills.className = 'pills';
          if (h.featureStates) {
            var railMode = h.featureStates.sidebarHoverRail || 'native';
            var tabMode = h.featureStates.topBarUnifiedTabs || 'idle';
            var btMode = h.featureStates.browserToolbar || 'idle';
            var scMode = h.featureStates.skillCopilot || 'idle';
            var cmMode = h.featureStates.contextMeter || 'idle';
            pills.appendChild(makePill('图标轨: ' + railMode, railMode === 'collapsed' || railMode === 'floating'));
            pills.appendChild(makePill('顶栏标签: ' + tabMode, tabMode === 'maximized' || tabMode === 'conversation'));
            pills.appendChild(makePill('浏览器顶栏: ' + btMode, btMode === 'mounted' || btMode === 'emulating'));
            pills.appendChild(makePill('Skill 浮层: ' + scMode, scMode === 'mounted' || scMode === 'open'));
            pills.appendChild(makePill('上下文余量: ' + cmMode, cmMode === 'mounted' || cmMode === 'open'));
          }
          if (h.domChecks) {
            Object.keys(h.domChecks).forEach(function (k) {
              pills.appendChild(makePill(k, Boolean(h.domChecks[k])));
            });
          }
          elDiag.appendChild(pills);
        }

        var errText = h.lastError || '';
        elDiagDisclosure.classList.toggle('has-error', Boolean(errText));
        if (errText) {
          var errLine = document.createElement('div');
          errLine.className = 'diag-error';
          errLine.textContent = '状态提示: ' + errText;
          elDiag.appendChild(errLine);
          if (lastOpenedError !== errText) {
            lastOpenedError = errText;
            elDiagDisclosure.open = true;
          }
        } else {
          lastOpenedError = '';
        }
        if (!elDiag.childNodes.length) {
          var emptyLine = document.createElement('div');
          emptyLine.textContent = '暂无诊断详情';
          elDiag.appendChild(emptyLine);
        }

        if (data.update !== undefined) {
          renderUpdateInfo(data.update);
        }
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
      elRail.addEventListener('change', function () { patchSettings({ sidebarHoverRail: elRail.checked }); });
      elTopbar.addEventListener('change', function () { patchSettings({ topBarUnifiedTabs: elTopbar.checked }); });
      elBrowserToolbar.addEventListener('change', function () { patchSettings({ browserToolbar: elBrowserToolbar.checked }); });
      elSkillCopilot.addEventListener('change', function () { patchSettings({ skillCopilot: elSkillCopilot.checked }); });
      elContextMeter.addEventListener('change', function () { patchSettings({ contextMeter: elContextMeter.checked }); });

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

      elBtn.addEventListener('click', async function () {
        elBtn.disabled = true;
        showMsg('正在重新注入…', true);
        try {
          var res = await fetch('/api/reinject', { method: 'POST', headers: apiHeaders(), body: '{}' });
          if (res.ok) {
            applyState(await res.json());
            showMsg('已重新注入');
          } else {
            showMsg('操作失败 (' + res.status + ')');
          }
        } catch (err) {
          showMsg('操作失败: ' + err.message);
        } finally {
          elBtn.disabled = false;
        }
      });

      elBtnCheckUpdate.addEventListener('click', async function () {
        elBtnCheckUpdate.disabled = true;
        elBtnApplyUpdate.disabled = true;
        showMsg('检查更新中…', true);
        try {
          var res = await fetch('/api/update/check', { method: 'POST', headers: apiHeaders(), body: '{}' });
          var data = await res.json().catch(function () { return {}; });
          if (res.ok) {
            applyState(data);
            showMsg((data.update && data.update.message) || '检查完成');
          } else {
            showMsg(data.error || ('检查失败 (' + res.status + ')'));
          }
        } catch (err) {
          showMsg('检查失败: ' + err.message);
        } finally {
          elBtnCheckUpdate.disabled = false;
          elBtnApplyUpdate.disabled = false;
        }
      });

      elBtnApplyUpdate.addEventListener('click', async function () {
        elBtnCheckUpdate.disabled = true;
        elBtnApplyUpdate.disabled = true;
        showMsg('正在拉取更新…', true);
        try {
          var res = await fetch('/api/update/apply', { method: 'POST', headers: apiHeaders(), body: '{}' });
          var data = await res.json().catch(function () { return {}; });
          if (res.ok) {
            applyState(data);
            showMsg((data.update && data.update.message) || '更新完成');
          } else {
            showMsg(data.error || ('更新失败 (' + res.status + ')'));
          }
        } catch (err) {
          showMsg('更新失败: ' + err.message);
        } finally {
          elBtnCheckUpdate.disabled = false;
          elBtnApplyUpdate.disabled = false;
        }
      });

      var elCtxModel = document.getElementById('ctx-model');
      var elCtxBody = document.getElementById('ctx-body');
      var elCtxViewBar = document.getElementById('ctx-view-bar');
      var elCtxViewGrid = document.getElementById('ctx-view-grid');
      var elCtxRefresh = document.getElementById('ctx-refresh');
      var ctxViewMode = 'bar';
      var ctxData = null;
      var ctxWorkspaces = [];
      var ctxReqSeq = 0;

      var CTX_CAT_DEFS = [
        { key: 'systemCore', label: '系统提示与工具', color: '#64748b', optional: true },
        { key: 'customizations', label: '规则 / Skill / Agent', color: '#8b5cf6', optional: true },
        { key: 'mcp', label: 'MCP 工具与说明', color: '#06b6d4', optional: true },
        { key: 'messages', label: '用户消息', color: '#3b82f6', optional: true },
        { key: 'agentResponses', label: '模型回复与思考', color: '#10b981', optional: true },
        { key: 'toolCalls', label: '工具调用与输出', color: '#f59e0b', optional: true },
        { key: 'checkpointBuffer', label: '压缩摘要缓冲', color: '#ec4899', optional: true },
        { key: 'systemMessages', label: '系统消息', color: '#94a3b8', optional: true },
        { key: 'freeSpace', label: '剩余可用', color: 'var(--line)', optional: false }
      ];

      function fmtCtxTokens(n) {
        var num = Number(n);
        if (!isFinite(num) || num <= 0) return '0';
        if (num < 1000) return String(Math.round(num));
        if (num < 1000000) return (num / 1000).toFixed(1).replace(/\\.0$/, '') + 'k';
        return (num / 1000000).toFixed(2).replace(/\\.?0+$/, '') + 'M';
      }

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

      function buildCtxSegments(data) {
        if (!data || !data.found) return [];
        var c = data.categories || {};
        var limit = Math.max(1, Number(data.contextLimit || 1));
        var raw = {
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
        return CTX_CAT_DEFS.map(function (def) {
          var tokens = Math.max(0, raw[def.key] || 0);
          return {
            key: def.key,
            label: def.label,
            color: def.color,
            optional: def.optional,
            tokens: tokens,
            pct: Number(((tokens / limit) * 100).toFixed(1))
          };
        }).filter(function (seg) {
          return !seg.optional || seg.tokens > 0;
        });
      }

      function buildCtxGridCells(segments, totalCells) {
        var count = totalCells || 100;
        var list = segments.filter(function (s) { return s.tokens > 0; });
        if (!list.length) {
          var empty = [];
          for (var z = 0; z < count; z += 1) {
            empty.push({ key: 'freeSpace', label: '剩余可用', color: 'var(--line)', tokens: 0, pct: 100 });
          }
          return empty;
        }
        var totalTok = list.reduce(function (acc, s) { return acc + s.tokens; }, 0);
        var exact = list.map(function (s) { return (s.tokens / totalTok) * count; });
        var counts = exact.map(function (v) { return Math.floor(v); });
        var rems = exact.map(function (v, idx) { return { idx: idx, rem: v - counts[idx] }; });
        if (list.length <= count) {
          for (var i = 0; i < counts.length; i += 1) {
            if (counts[i] === 0) counts[i] = 1;
          }
        }
        var alloc = counts.reduce(function (a, b) { return a + b; }, 0);
        if (alloc < count) {
          rems.sort(function (a, b) { return b.rem - a.rem; });
          var r = 0;
          while (alloc < count) {
            counts[rems[r % rems.length].idx] += 1;
            alloc += 1;
            r += 1;
          }
        } else if (alloc > count) {
          var order = list.map(function (s, idx) { return { idx: idx, tokens: s.tokens }; })
            .sort(function (a, b) { return counts[b.idx] - counts[a.idx] || b.tokens - a.tokens; });
          var guard = 0;
          while (alloc > count && guard < count * 2) {
            var changed = false;
            for (var k = 0; k < order.length; k += 1) {
              if (alloc <= count) break;
              var oi = order[k].idx;
              if (counts[oi] > 1) {
                counts[oi] -= 1;
                alloc -= 1;
                changed = true;
              }
            }
            if (!changed) break;
            guard += 1;
          }
        }
        var out = [];
        for (var j = 0; j < list.length; j += 1) {
          var seg = list[j];
          for (var c = 0; c < counts[j]; c += 1) {
            out.push({ key: seg.key, label: seg.label, color: seg.color, tokens: seg.tokens, pct: seg.pct });
          }
        }
        return out.slice(0, count);
      }

      function setCtxHover(key, segments) {
        var nodes = elCtxBody.querySelectorAll('[data-ctx-cat]');
        for (var i = 0; i < nodes.length; i += 1) {
          var el = nodes[i];
          var match = Boolean(key && el.getAttribute('data-ctx-cat') === key);
          el.classList.toggle('active', match);
          el.classList.toggle('dimmed', Boolean(key && !match));
        }
        var readout = elCtxBody.querySelector('.ctx-hover-readout');
        if (readout) {
          if (!key) {
            readout.textContent = '悬停色块或图例可高亮对应类别';
          } else {
            var hit = segments.find(function (s) { return s.key === key; });
            readout.textContent = hit ? (hit.label + '：' + fmtCtxTokens(hit.tokens) + ' (' + hit.pct + '%)') : '';
          }
        }
      }

      function renderContextCard(data, errText) {
        elCtxViewBar.classList.toggle('active', ctxViewMode === 'bar');
        elCtxViewGrid.classList.toggle('active', ctxViewMode === 'grid');
        elCtxBody.textContent = '';

        if (errText && (!data || !data.found)) {
          elCtxModel.classList.add('hidden');
          var errBox = document.createElement('div');
          errBox.className = 'ctx-empty';
          errBox.textContent = '读取失败：' + errText;
          elCtxBody.appendChild(errBox);
          return;
        }
        if (!data || !data.found) {
          elCtxModel.classList.add('hidden');
          var emp = document.createElement('div');
          emp.className = 'ctx-empty';
          emp.textContent = '新对话尚未产生上下文，发送消息后自动显示。';
          elCtxBody.appendChild(emp);
          return;
        }

        if (data.model && data.model.label) {
          elCtxModel.textContent = data.model.label;
          elCtxModel.title = data.model.id || data.model.label;
          elCtxModel.classList.remove('hidden');
        } else {
          elCtxModel.classList.add('hidden');
        }

        var level = data.level || 'normal';
        var segments = buildCtxSegments(data);

        var hero = document.createElement('div');
        hero.className = 'ctx-hero';
        var heroVal = document.createElement('div');
        heroVal.className = 'ctx-hero-val';
        var num = document.createElement('span');
        num.className = 'ctx-hero-num level-' + level;
        num.textContent = '剩余 ' + fmtCtxTokens(data.freeTokens);
        var pct = document.createElement('span');
        pct.className = 'ctx-hero-pct';
        pct.textContent = data.freePercent + '% 余量';
        heroVal.appendChild(num);
        heroVal.appendChild(pct);

        var sub = document.createElement('div');
        sub.className = 'ctx-hero-sub';
        var usedSpan = document.createElement('span');
        usedSpan.textContent = '已用 ' + fmtCtxTokens(data.usedTokens) + ' / ' + fmtCtxTokens(data.contextLimit) + ' · ' + data.usedPercent + '%';
        sub.appendChild(usedSpan);
        var srcTag = document.createElement('span');
        srcTag.className = 'ctx-source-tag';
        srcTag.textContent = data.limitSource === 'antigravity' ? '会话上限' : '默认上限';
        srcTag.title = '模型物理上限：' + fmtCtxTokens(data.modelMaxTokens || data.contextLimit) + ' tokens';
        sub.appendChild(srcTag);

        hero.appendChild(heroVal);
        hero.appendChild(sub);
        elCtxBody.appendChild(hero);

        if (ctxViewMode === 'grid') {
          var grid = document.createElement('div');
          grid.className = 'ctx-grid';
          var cells = buildCtxGridCells(segments, 100);
          cells.forEach(function (cell) {
            var cel = document.createElement('div');
            cel.className = 'ctx-cell';
            cel.setAttribute('data-ctx-cat', cell.key);
            cel.style.background = cell.color;
            cel.title = cell.label + '：' + fmtCtxTokens(cell.tokens) + ' (' + cell.pct + '%)';
            cel.addEventListener('mouseenter', function () { setCtxHover(cell.key, segments); });
            cel.addEventListener('mouseleave', function () { setCtxHover('', segments); });
            grid.appendChild(cel);
          });
          elCtxBody.appendChild(grid);
        } else {
          var bar = document.createElement('div');
          bar.className = 'ctx-bar';
          segments.forEach(function (seg) {
            var sEl = document.createElement('div');
            sEl.className = 'ctx-bar-seg';
            sEl.setAttribute('data-ctx-cat', seg.key);
            sEl.style.width = Math.max(1, seg.pct) + '%';
            sEl.style.background = seg.color;
            sEl.title = seg.label + '：' + fmtCtxTokens(seg.tokens) + ' (' + seg.pct + '%)';
            sEl.addEventListener('mouseenter', function () { setCtxHover(seg.key, segments); });
            sEl.addEventListener('mouseleave', function () { setCtxHover('', segments); });
            bar.appendChild(sEl);
          });
          elCtxBody.appendChild(bar);
        }

        var readout = document.createElement('div');
        readout.className = 'ctx-hover-readout';
        readout.textContent = '悬停色块或图例可高亮对应类别';
        elCtxBody.appendChild(readout);

        var cats = document.createElement('div');
        cats.className = 'ctx-cats';
        segments.forEach(function (seg) {
          var row = document.createElement('div');
          row.className = 'ctx-cat-row';
          row.setAttribute('data-ctx-cat', seg.key);
          row.addEventListener('mouseenter', function () { setCtxHover(seg.key, segments); });
          row.addEventListener('mouseleave', function () { setCtxHover('', segments); });
          var left = document.createElement('div');
          left.className = 'ctx-cat-left';
          var sw = document.createElement('span');
          sw.className = 'ctx-swatch';
          sw.style.background = seg.color;
          var nm = document.createElement('span');
          nm.className = 'ctx-cat-name';
          nm.textContent = seg.label;
          left.appendChild(sw);
          left.appendChild(nm);
          var val = document.createElement('span');
          val.className = 'ctx-cat-val';
          val.textContent = fmtCtxTokens(seg.tokens) + ' (' + seg.pct + '%)';
          row.appendChild(left);
          row.appendChild(val);
          cats.appendChild(row);
        });
        elCtxBody.appendChild(cats);

        var cache = data.cache || {};
        var comp = data.compaction || {};
        var kpis = document.createElement('div');
        kpis.className = 'ctx-kpis';
        [
          ['上轮缓存', (cache.cacheHitRatio != null ? cache.cacheHitRatio : 0) + '%'],
          ['会话缓存', (cache.sessionCacheHitRatio != null ? cache.sessionCacheHitRatio : 0) + '%'],
          ['压缩次数', comp.count > 0 ? (comp.count + ' 次 (省 ' + fmtCtxTokens(comp.totalSavedTokens) + ')') : '0 次']
        ].forEach(function (pair) {
          var box = document.createElement('div');
          box.className = 'ctx-kpi';
          var l = document.createElement('div');
          l.className = 'ctx-kpi-lbl';
          l.textContent = pair[0];
          var v = document.createElement('div');
          v.className = 'ctx-kpi-val';
          v.textContent = pair[1];
          box.appendChild(l);
          box.appendChild(v);
          kpis.appendChild(box);
        });
        elCtxBody.appendChild(kpis);

        var heavy = (data.details && Array.isArray(data.details.heavyToolCalls)) ? data.details.heavyToolCalls : [];
        if (heavy.length > 0) {
          var detHeavy = document.createElement('details');
          detHeavy.className = 'ctx-details';
          var sumHeavy = document.createElement('summary');
          sumHeavy.textContent = '高占用工具输出 (Top ' + heavy.length + ')';
          detHeavy.appendChild(sumHeavy);
          var bodyHeavy = document.createElement('div');
          bodyHeavy.className = 'ctx-details-body';
          heavy.forEach(function (item) {
            var r = document.createElement('div');
            r.className = 'ctx-detail-item';
            var n = document.createElement('span');
            n.className = 'ctx-detail-name';
            n.textContent = item.label || item.toolName || 'tool';
            var t = document.createElement('span');
            t.textContent = fmtCtxTokens(item.tokens);
            r.appendChild(n);
            r.appendChild(t);
            bodyHeavy.appendChild(r);
          });
          detHeavy.appendChild(bodyHeavy);
          elCtxBody.appendChild(detHeavy);
        }

        var def = data.deferred || {};
        if (Number(def.total || 0) > 0) {
          var detDef = document.createElement('details');
          detDef.className = 'ctx-details';
          var sumDef = document.createElement('summary');
          sumDef.textContent = '延迟加载节省 (' + fmtCtxTokens(def.total) + ')';
          detDef.appendChild(sumDef);
          var bodyDef = document.createElement('div');
          bodyDef.className = 'ctx-details-body';
          [
            ['MCP 工具 Schema', def.mcp || 0],
            ['Skill 正文', def.skills || 0],
            ['条件规则', def.rules || 0]
          ].forEach(function (pair) {
            if (pair[1] <= 0) return;
            var r = document.createElement('div');
            r.className = 'ctx-detail-item';
            var n = document.createElement('span');
            n.className = 'ctx-detail-name';
            n.textContent = pair[0];
            var t = document.createElement('span');
            t.textContent = fmtCtxTokens(pair[1]);
            r.appendChild(n);
            r.appendChild(t);
            bodyDef.appendChild(r);
          });
          detDef.appendChild(bodyDef);
          elCtxBody.appendChild(detDef);
        }
      }

      async function refreshContext(force) {
        var seq = ++ctxReqSeq;
        try {
          var q = new URLSearchParams();
          var cid = resolveSidecarConvId();
          if (cid) q.set('conversationId', cid);
          if (ctxWorkspaces.length) q.set('workspaces', ctxWorkspaces.join('|'));
          if (force) q.set('force', '1');
          var res = await fetch('/api/context?' + q.toString(), { headers: apiHeaders() });
          if (seq !== ctxReqSeq) return;
          if (!res.ok) {
            if (res.status === 501) return;
            renderContextCard(ctxData, 'HTTP ' + res.status);
            return;
          }
          var json = await res.json();
          if (seq !== ctxReqSeq) return;
          ctxData = json;
          renderContextCard(ctxData, '');
        } catch (err) {
          if (seq === ctxReqSeq) renderContextCard(ctxData, err && err.message ? err.message : '请求异常');
        }
      }

      elCtxViewBar.addEventListener('click', function () {
        if (ctxViewMode === 'bar') return;
        ctxViewMode = 'bar';
        renderContextCard(ctxData, '');
      });
      elCtxViewGrid.addEventListener('click', function () {
        if (ctxViewMode === 'grid') return;
        ctxViewMode = 'grid';
        renderContextCard(ctxData, '');
      });
      elCtxRefresh.addEventListener('click', function () {
        void refreshContext(true);
      });

      if (window.sidecar && typeof window.sidecar.onWorkspaceChange === 'function') {
        window.sidecar.onWorkspaceChange(function (uris) {
          ctxWorkspaces = Array.isArray(uris) ? uris : [];
          void refreshContext(false);
        });
      }

      void refresh();
      void refreshContext(false);
      setInterval(function () {
        void refresh();
        void refreshContext(false);
      }, 3000);
    })();
  </script>
</body>
</html>`;
}

export function parseWorkspaceUrisParam(raw) {
  if (!raw || typeof raw !== 'string') return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[')) {
    try {
      const arr = JSON.parse(trimmed);
      return Array.isArray(arr) ? arr.filter(u => typeof u === 'string' && u.trim()) : [];
    } catch {
      return [];
    }
  }
  return trimmed
    .split('|')
    .map(s => s.trim())
    .filter(Boolean);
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
  onContextInspect,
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
          res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: 'unauthorized' }));
          return;
        }

        if (req.method === 'GET' && url.pathname === '/api/status') {
          const state = (await getState?.()) || {};
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ version, ...state }));
          return;
        }

        if (req.method === 'GET' && url.pathname === '/api/context') {
          if (typeof onContextInspect !== 'function') {
            res.writeHead(501, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ error: 'context inspect not supported' }));
            return;
          }
          try {
            const conversationId = String(url.searchParams.get('conversationId') || '').trim();
            const workspaceUris = parseWorkspaceUrisParam(url.searchParams.get('workspaces') || '');
            const forceParam = String(url.searchParams.get('force') || '').toLowerCase();
            const force = forceParam === '1' || forceParam === 'true';
            const result = await onContextInspect({ conversationId, workspaceUris, force });
            res.writeHead(200, {
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': 'no-store'
            });
            res.end(JSON.stringify(result || { ok: false, found: false }));
          } catch (err) {
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ error: err?.message || 'Context inspect failed' }));
          }
          return;
        }

        if (req.method === 'POST' && url.pathname === '/api/settings') {
          try {
            const body = await readJsonBody(req);
            const patch = {};
            for (const key of ['enabled', 'sidebarHoverRail', 'topBarUnifiedTabs', 'browserToolbar', 'skillCopilot', 'contextMeter']) {
              if (key in body) {
                if (typeof body[key] !== 'boolean') {
                  res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
                  res.end(JSON.stringify({ error: `invalid boolean for ${key}` }));
                  return;
                }
                patch[key] = body[key];
              }
            }
            const state = await onSettingsChange?.(patch);
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ version, ...state }));
          } catch (err) {
            res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ error: err.message }));
          }
          return;
        }

        if (req.method === 'POST' && url.pathname === '/api/reinject') {
          try {
            await onReinject?.();
            const state = (await getState?.()) || {};
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ version, ...state }));
          } catch (err) {
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ error: err.message }));
          }
          return;
        }

        if (req.method === 'POST' && url.pathname === '/api/relaunch') {
          if (typeof onRelaunch !== 'function') {
            res.writeHead(501, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ error: 'relaunch not supported' }));
            return;
          }
          try {
            const relaunch = await onRelaunch();
            const state = (await getState?.()) || {};
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ version, ...state, relaunch }));
          } catch (err) {
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ error: err.message }));
          }
          return;
        }

        if (req.method === 'POST' && url.pathname === '/api/update/check') {
          if (typeof onUpdateCheck !== 'function') {
            res.writeHead(501, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ error: 'update check not supported' }));
            return;
          }
          try {
            const update = await onUpdateCheck();
            const state = (await getState?.()) || {};
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ version, ...state, update }));
          } catch (err) {
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ error: err.message }));
          }
          return;
        }

        if (req.method === 'POST' && url.pathname === '/api/update/apply') {
          if (typeof onUpdateApply !== 'function') {
            res.writeHead(501, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ error: 'update apply not supported' }));
            return;
          }
          try {
            const update = await onUpdateApply();
            const state = (await getState?.()) || {};
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ version, ...state, update }));
          } catch (err) {
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ error: err.message }));
          }
          return;
        }
      }

      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
    } catch (err) {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: err?.message || 'Internal server error' }));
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
