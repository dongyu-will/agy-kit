import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import {
  buildAgyScrollbarCss,
  buildAgyThemeTokensCss,
  copyAgyText
} from './ui-tokens.mjs';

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
        finish(new Error('Body too large'));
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

function renderAuxPaneHtml({ version = '0.1.0' } = {}) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="color-scheme" content="light dark" />
  <title>Agy Kit</title>
  <script src="/preload.js"></script>
  <style>
${buildAgyThemeTokensCss(':root', { includeRootColorScheme: true })}

    * { box-sizing: border-box; }

    html, body {
      margin: 0;
      padding: 0;
    }
${buildAgyScrollbarCss('html, body')}

    body {
      background: var(--agy-bg);
      color: var(--agy-text);
      font-family: var(--agy-font-sans) !important;
      font-size: 13px;
      line-height: 1.45;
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
      color: var(--agy-accent);
      background: color-mix(in srgb, var(--agy-accent) 12%, transparent);
      border: 1px solid color-mix(in srgb, var(--agy-accent) 22%, transparent);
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
      color: var(--agy-muted);
      font-variant-numeric: tabular-nums;
    }
    .subtitle {
      margin: 1px 0 0;
      font-size: 11.5px;
      color: var(--agy-muted);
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
      border: 1px solid var(--agy-border);
      background: var(--agy-subtle);
      color: var(--agy-muted);
      font-variant-numeric: tabular-nums;
      line-height: 1.3;
      white-space: nowrap;
    }
    .badge.ok { color: var(--agy-ok); background: var(--agy-ok-soft); border-color: var(--agy-ok-border); }
    .badge.warn { color: var(--agy-warn); background: var(--agy-warn-soft); border-color: var(--agy-warn-border); }
    .badge.err { color: var(--agy-err); background: var(--agy-err-soft); border-color: var(--agy-err-border); }
    .dot {
      width: 6.5px;
      height: 6.5px;
      border-radius: 50%;
      background: currentColor;
      opacity: 0.75;
    }
    .dot.ok { opacity: 1; box-shadow: 0 0 0 2.5px color-mix(in srgb, currentColor 22%, transparent); }
    .dot.warn, .dot.err { opacity: 1; }

    .card {
      border: 1px solid var(--agy-border);
      border-radius: var(--agy-radius-outer);
      padding: 12px;
      background: var(--agy-surface);
      color: var(--agy-card-text);
      box-shadow: var(--agy-shadow-card);
    }
    .card-warn {
      border-color: var(--agy-warn-border);
      background: var(--agy-warn-soft);
    }
    .card-settings { padding: 6px; }
    .card-actions { padding: 12px; display: flex; flex-direction: column; gap: 10px; }

    .alert-head {
      display: flex;
      align-items: center;
      gap: 7px;
      font-size: 12.5px;
      font-weight: 600;
      color: var(--agy-warn);
    }
    .muted { color: var(--agy-muted); font-size: 12px; margin: 6px 0 0; line-height: 1.45; }
    .muted code {
      font-family: var(--agy-font-mono);
      font-size: 11px;
      padding: 1px 4px;
      border-radius: var(--agy-radius-chip);
      background: var(--agy-subtle);
    }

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
      background: var(--agy-subtle);
      border: 1px solid var(--agy-hairline);
    }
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
      color: var(--agy-accent);
      background: color-mix(in srgb, var(--agy-accent) 12%, transparent);
      border: 1px solid color-mix(in srgb, var(--agy-accent) 22%, transparent);
    }
    .row-copy { min-width: 0; flex: 1; }
    .row-title {
      font-weight: 500;
      font-size: 12.5px;
      line-height: 1.35;
      color: inherit;
    }
    .row-desc {
      font-size: 11.5px;
      line-height: 1.4;
      color: var(--agy-muted);
      margin-top: 2px;
    }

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
      background: var(--muted, color-mix(in srgb, var(--foreground, var(--agy-fg-fallback)) 20%, transparent));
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
      background: #ffffff;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.24);
      transition: transform 0.16s cubic-bezier(0.2, 0.8, 0.2, 1);
    }
    .switch input:checked + .slider { background: var(--agy-accent); }
    .switch input:checked + .slider::before { transform: translateX(14px); }
    .switch input:focus-visible + .slider {
      outline: 2px solid var(--agy-accent);
      outline-offset: 2px;
    }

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
      transition: background-color 0.12s ease, border-color 0.12s ease, filter 0.12s ease;
      -webkit-tap-highlight-color: transparent;
    }
    button.has-icon { padding-inline: 10px 12px; }
    button svg { flex-shrink: 0; opacity: 0.85; }
    button:disabled { opacity: 0.5; cursor: wait; }
    button:focus-visible {
      outline: 2px solid var(--agy-accent);
      outline-offset: 2px;
    }
    button.btn-primary {
      background: var(--agy-accent);
      color: var(--agy-accent-fg);
      border-color: transparent;
    }
    button.btn-danger {
      background: var(--agy-err);
      color: var(--agy-err-fg);
      border-color: transparent;
    }

    @media (hover: hover) {
      .row:hover { background: var(--agy-hover); }
      button:not(:disabled):hover { background: var(--agy-hover); }
      button.btn-primary:not(:disabled):hover { background: var(--agy-accent); filter: brightness(1.08); }
      button.btn-danger:not(:disabled):hover { background: var(--agy-err); filter: brightness(1.08); }
    }

    .toast-msg {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 6px 9px;
      border-radius: 8px;
      font-size: 11.5px;
      color: inherit;
      background: var(--agy-subtle);
      border: 1px solid var(--agy-hairline);
    }

    .cmd-box {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-top: 9px;
      padding: 6px 8px;
      border-radius: 8px;
      border: 1px solid var(--agy-border);
      background: var(--agy-surface);
    }
    .cmd-text {
      font-family: var(--agy-font-mono);
      font-size: 11px;
      word-break: break-all;
      user-select: all;
      color: inherit;
    }
    .hint-note {
      font-size: 11.5px;
      color: var(--agy-muted);
      line-height: 1.45;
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
          <p class="subtitle">CDP 恢复与主开关（完整设置请使用侧边栏 Agy Kit 页面）</p>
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

    <section class="card card-settings">
      <label class="row" for="opt-enabled">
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
      </div>
      <div class="hint-note">模块开关、运行速度、Skill 统计与插件更新已统一迁移到侧边栏原生 <strong>Agy Kit</strong> 控制页。</div>
      <div id="msg" class="toast-msg hidden" role="status" aria-live="polite"></div>
    </section>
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
      var copyText = ${copyAgyText.toString()};
      var byId = function (id) { return document.getElementById(id); };
      var elBadge = byId('status-badge'), elDot = byId('dot'), elStatus = byId('statusText');
      var elRecovery = byId('recovery-card'), elRecoveryDesc = byId('recovery-desc');
      var elBtnRelaunch = byId('btn-relaunch'), elManualCmd = byId('manual-cmd'), elBtnCopy = byId('btn-copy-cmd');
      var elEnabled = byId('opt-enabled'), elBtn = byId('btn-reinject'), elMsg = byId('msg');
      var msgTimer = null;
      var confirmResetTimer = null;
      var relaunchArmed = false;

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

      function applyState(data) {
        if (!data) return;
        var s = data.settings || {};
        var h = data.health || {};
        var launch = data.launch || {};
        var masterEnabled = s.enabled !== false;

        elEnabled.checked = masterEnabled;

        var connState = h.connectionState || (h.connected ? 'connected' : 'port-missing');
        var badgeKind = 'err';
        if (connState === 'connected') {
          badgeKind = masterEnabled ? 'ok' : 'warn';
          elStatus.textContent = (masterEnabled ? '运行正常 (' : '已暂停 (') + (h.windowCount || 0) + ' 窗口)';
        } else if (connState === 'waiting-window') {
          badgeKind = 'warn';
          elStatus.textContent = '等待主窗口';
        } else {
          elStatus.textContent = (connState === 'port-missing' || connState === 'port-stale') ? '未开启调试端口' : '连接异常';
        }
        elBadge.className = 'badge ' + badgeKind;
        elDot.className = 'dot ' + badgeKind;

        if (connState === 'port-missing' || connState === 'port-stale') {
          elRecovery.classList.remove('hidden');
          elRecoveryDesc.textContent = connState === 'port-stale'
            ? '检测到残留的 DevToolsActivePort，当前调试端口不可达，请以调试模式重启 Antigravity。'
            : '原生界面注入依赖 --remote-debugging-port=0，当前未检测到活动调试端口。';
          elManualCmd.textContent = launch.manualCommand || 'open -a Antigravity --args --remote-debugging-port=0';
          elBtnRelaunch.classList.toggle('hidden', !launch.canRelaunch);
          if (launch.canRelaunch) elBtnRelaunch.disabled = Boolean(launch.relaunchInProgress);
        } else {
          elRecovery.classList.add('hidden');
          resetRelaunchConfirm();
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
        if (await copyText(cmd)) {
          elBtnCopy.textContent = '已复制';
          setTimeout(function () { elBtnCopy.textContent = '复制命令'; }, 2000);
        } else {
          showMsg('复制失败，请手动复制');
        }
      });

      elBtn.addEventListener('click', async function () {
        elBtn.disabled = true;
        showMsg('正在重新注入…', true);
        try {
          var res = await fetch('/api/reinject', { method: 'POST', headers: apiHeaders(), body: '{}' });
          var data = await res.json().catch(function () { return {}; });
          if (res.ok) {
            applyState(data);
            showMsg('已重新注入');
          } else {
            showMsg(data.error || ('操作失败 (' + res.status + ')'));
          }
        } catch (err) {
          showMsg('操作失败: ' + err.message);
        } finally {
          elBtn.disabled = false;
        }
      });

      void refresh();
      setInterval(refresh, 3000);
    })();
  </script>
</body>
</html>`;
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

  const sendJson = (res, status, payload, extraHeaders) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...extraHeaders });
    res.end(JSON.stringify(payload));
  };

  const handleActionPost = async (res, handler, unsupportedName, resultKey) => {
    if (resultKey && typeof handler !== 'function') {
      sendJson(res, 501, { error: `${unsupportedName} not supported` });
      return;
    }
    try {
      const out = await handler?.();
      const state = (await getState?.()) || {};
      sendJson(res, 200, resultKey ? { version, ...state, [resultKey]: out } : { version, ...state });
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
  };

  const postActionRoutes = new Map([
    ['/api/reinject', [() => onReinject, null, null]],
    ['/api/relaunch', [() => onRelaunch, 'relaunch', 'relaunch']]
  ]);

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
          sendJson(res, 401, { error: 'unauthorized' });
          return;
        }

        if (req.method === 'GET' && url.pathname === '/api/status') {
          sendJson(res, 200, { version, ...((await getState?.()) || {}) });
          return;
        }

        if (req.method === 'POST' && url.pathname === '/api/settings') {
          try {
            const body = await readJsonBody(req);
            const patch = {};
            if ('enabled' in body) {
              if (typeof body.enabled !== 'boolean') {
                sendJson(res, 400, { error: 'invalid boolean for enabled' });
                return;
              }
              patch.enabled = body.enabled;
            }
            const state = await onSettingsChange?.(patch);
            sendJson(res, 200, { version, ...state });
          } catch (err) {
            sendJson(res, 400, { error: err.message });
          }
          return;
        }

        if (req.method === 'POST' && postActionRoutes.has(url.pathname)) {
          const [getHandler, name, resultKey] = postActionRoutes.get(url.pathname);
          await handleActionPost(res, getHandler(), name, resultKey);
          return;
        }
      }

      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
    } catch (err) {
      if (!res.headersSent) {
        sendJson(res, 500, { error: err?.message || 'Internal server error' });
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
