import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, watch } from 'node:fs';
import { basename, dirname, extname, resolve } from 'node:path';

const CLIENT_BUNDLE_FILES = new Set([
  'native-sidebar-rail.mjs',
  'native-empty-workspaces.mjs',
  'native-topbar-tabs.mjs',
  'native-browser-toolbar.mjs',
  'native-composer-widget.mjs',
  'native-terminal-page.mjs',
  'native-control-page.mjs',
  'client-runtime.js'
]);

const ALLOWED_EXTENSIONS = new Set(['.mjs', '.js', '.json']);

/**
 * Determine whether automatic two-tier hot-reload should be enabled.
 * Enabled by default; set AGY_KIT_HOT_RELOAD=0/false/off to disable.
 */
export function isHotReloadEnabled(env = process.env) {
  const raw = env?.AGY_KIT_HOT_RELOAD;
  if (raw == null || String(raw).trim() === '') return true;
  const normalized = String(raw).trim().toLowerCase();
  return normalized !== '0' && normalized !== 'false' && normalized !== 'off';
}

/**
 * Classify a changed filename into `'client'`, `'backend'`, or `'ignore'`.
 */
export function classifyChangedFile(filename, scope = 'lib') {
  if (!filename || typeof filename !== 'string') return 'ignore';
  const base = basename(filename);
  if (!base || base.startsWith('.')) return 'ignore';
  if (
    base.endsWith('.tmp') ||
    base.endsWith('.swp') ||
    base.endsWith('.swo') ||
    base.endsWith('~') ||
    base.includes('.tmp.')
  ) {
    return 'ignore';
  }
  if (!ALLOWED_EXTENSIONS.has(extname(base))) return 'ignore';
  if (scope === 'lib' && CLIENT_BUNDLE_FILES.has(base)) return 'client';
  return 'backend';
}

/**
 * Watch plugin frontend and backend directories for two-tier automatic hot-reload.
 */
export function createHotReloader({
  libDir,
  sidecarDir,
  watchImpl = watch,
  debounceMs = 250,
  startupGraceMs = 2000,
  now = () => Date.now(),
  canReloadBackend = () => true,
  onClientChange = () => {},
  onBackendChange = () => {},
  onBackendDeferred = () => {},
  onError = () => {}
} = {}) {
  const startedAt = now();
  const watchers = [];
  const pendingFiles = new Set();
  const deferredBackendFiles = new Set();
  let closed = false;
  let timer = null;
  let pendingKind = null;

  const isBackendAllowed = () => {
    try {
      return Boolean(canReloadBackend());
    } catch {
      return true;
    }
  };

  const scheduleFlush = () => {
    if (closed || !pendingKind) return;
    if (timer) clearTimeout(timer);
    let delay = debounceMs;
    if (pendingKind === 'backend') {
      const remainingGrace = Math.max(0, startupGraceMs - (now() - startedAt));
      delay = Math.max(debounceMs, remainingGrace);
    }
    timer = setTimeout(() => {
      timer = null;
      if (closed || !pendingKind) return;
      const kind = pendingKind;
      const files = [...pendingFiles];
      pendingKind = null;
      pendingFiles.clear();

      if (kind === 'backend') {
        if (!isBackendAllowed()) {
          for (const f of files) deferredBackendFiles.add(f);
          const deferredList = [...deferredBackendFiles];
          Promise.resolve()
            .then(() => onBackendDeferred(deferredList))
            .catch(onError);
          const clientFiles = files.filter(f => CLIENT_BUNDLE_FILES.has(f) || f === 'ui-tokens.mjs');
          if (clientFiles.length > 0) {
            Promise.resolve()
              .then(() => onClientChange(clientFiles))
              .catch(onError);
          }
          return;
        }
        const merged = [...new Set([...deferredBackendFiles, ...files])];
        deferredBackendFiles.clear();
        Promise.resolve()
          .then(() => onBackendChange(merged))
          .catch(onError);
        return;
      }

      Promise.resolve()
        .then(() => onClientChange(files))
        .catch(onError);
    }, delay);
    timer.unref?.();
  };

  const flushDeferredBackend = () => {
    if (closed || deferredBackendFiles.size === 0) return false;
    if (!isBackendAllowed()) return false;
    for (const f of deferredBackendFiles) {
      pendingFiles.add(f);
    }
    deferredBackendFiles.clear();
    pendingKind = 'backend';
    scheduleFlush();
    return true;
  };

  const handleEvent = (scope, filename) => {
    if (closed) return;
    const kind = classifyChangedFile(filename, scope);
    if (kind === 'ignore') return;
    pendingFiles.add(basename(filename));
    if (pendingKind !== 'backend') {
      pendingKind = kind;
    }
    scheduleFlush();
  };

  const addWatcher = (dir, scope) => {
    if (!dir) return;
    try {
      const watcher = watchImpl(dir, { persistent: false }, (_eventType, filename) => {
        handleEvent(scope, filename);
      });
      watcher?.on?.('error', onError);
      if (watcher) watchers.push(watcher);
    } catch (err) {
      onError(err);
    }
  };

  addWatcher(libDir, 'lib');
  addWatcher(sidecarDir, 'sidecar');

  const close = () => {
    if (closed) return;
    closed = true;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    pendingKind = null;
    pendingFiles.clear();
    deferredBackendFiles.clear();
    for (const watcher of watchers) {
      try {
        watcher.close?.();
      } catch {}
    }
    watchers.length = 0;
  };

  return {
    close,
    classifyChangedFile,
    flushDeferredBackend,
    hasPendingBackendReload: () => deferredBackendFiles.size > 0
  };
}

const STATIC_SPECIFIER_RE = /(?:import|export)\s+(?:[^'";]*?\s+from\s+)?['"](\.\.?\/[^'"]+)['"]/g;
const DYNAMIC_SPECIFIER_RE = /\bimport\(\s*['"](\.\.?\/[^'"]+)['"]\s*\)/g;

/**
 * Validate that a backend ESM entry file and all its local relative imports exist and pass syntax checks.
 */
export function validateBackendEntry(entryPath, { checkSyntax = true, execPath = process.execPath } = {}) {
  const visited = new Set();
  const queue = [resolve(entryPath)];

  while (queue.length > 0) {
    const filePath = queue.shift();
    if (visited.has(filePath)) continue;
    if (!existsSync(filePath)) {
      return { ok: false, error: `Missing module: ${filePath}` };
    }
    visited.add(filePath);

    const source = readFileSync(filePath, 'utf8');
    if (checkSyntax) {
      const res = spawnSync(execPath, ['--check', filePath], {
        encoding: 'utf8',
        timeout: 5000
      });
      if (res.status !== 0) {
        const msg = (res.stderr || res.error?.message || `Syntax error in ${filePath}`).trim();
        return { ok: false, error: msg };
      }
    }

    const dir = dirname(filePath);
    for (const re of [STATIC_SPECIFIER_RE, DYNAMIC_SPECIFIER_RE]) {
      re.lastIndex = 0;
      let match;
      while ((match = re.exec(source)) !== null) {
        queue.push(resolve(dir, match[1]));
      }
    }
  }

  return { ok: true, checkedFiles: [...visited] };
}
