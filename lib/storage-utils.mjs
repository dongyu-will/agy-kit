import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

/**
 * Resolve Antigravity appDataDir honoring ANTIGRAVITY_APP_DATA_DIR override.
 */
export function getAppDataDir({ home = homedir(), env = process.env } = {}) {
  return env.ANTIGRAVITY_APP_DATA_DIR || join(home, '.gemini', 'antigravity');
}

/**
 * Safely read and parse a JSON file, returning fallback on missing file or error.
 */
export function readJsonFileSafe(filePath, fallback = null, onError = null) {
  if (!filePath || !existsSync(filePath)) return fallback;
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch (err) {
    if (typeof onError === 'function') onError(err);
    return fallback;
  }
}

/**
 * Atomically write JSON with 0600 permissions via temp file + rename.
 */
export function atomicWriteJson(filePath, data, { pretty = true } = {}) {
  mkdirSync(dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  const text = pretty ? `${JSON.stringify(data, null, 2)}\n` : `${JSON.stringify(data)}\n`;
  writeFileSync(tmpPath, text, { encoding: 'utf8', mode: 0o600 });
  renameSync(tmpPath, filePath);
}

/**
 * Resolve a path's canonical realpath without throwing, optionally using a bounded Map cache.
 */
export function safeRealpath(p, { cache = null, fallbackResolve = true } = {}) {
  if (!p || typeof p !== 'string') return '';
  if (cache?.has(p)) return cache.get(p);
  let resolved;
  try {
    resolved = realpathSync(p);
  } catch {
    resolved = fallbackResolve ? resolve(p) : p;
  }
  if (cache) {
    if (cache.size >= 512) cache.clear();
    cache.set(p, resolved);
  }
  return resolved;
}

/**
 * Replace ASCII control characters (0x00-0x1f, 0x7f) with spaces and trim.
 */
export function stripControlChars(text) {
  return String(text || '').replace(/[\x00-\x1f\x7f]+/g, ' ').trim();
}

/**
 * Collapse whitespace into a single trimmed line, optionally truncated to maxLen.
 */
export function clampSingleLine(text, maxLen = Infinity) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  return Number.isFinite(maxLen) && clean.length > maxLen
    ? clean.slice(0, Math.max(0, maxLen)).trim()
    : clean;
}

/**
 * Unwrap a JSON-string-encoded tool argument value if wrapped in quotes.
 */
export function unwrapArgValue(val) {
  if (typeof val !== 'string') return val;
  const trimmed = val.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (typeof parsed === 'string') return parsed;
    } catch {}
  }
  return val;
}

/**
 * Safely stat a file or directory without throwing.
 */
export function statOf(filePath) {
  try {
    const st = statSync(filePath);
    const mtimeMs = Number(st.mtimeMs || 0);
    return {
      exists: true,
      isFile: st.isFile(),
      isDir: st.isDirectory(),
      mtimeMs,
      mtime: mtimeMs,
      size: Number(st.size || 0)
    };
  } catch {
    return { exists: false, isFile: false, isDir: false, mtimeMs: 0, mtime: 0, size: 0 };
  }
}

/**
 * Safely read directory entries with types, returning an empty list on error.
 */
export function safeReaddirWithTypes(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

/**
 * Create an mtime-cached JSON file store with automatic reload-on-change and atomic persistence.
 */
export function createMtimeJsonStore({
  filePath,
  defaultValue,
  parse,
  serialize,
  logTag = '[agy-kit]'
}) {
  const resolveDefault = () => {
    if (typeof defaultValue === 'function') return defaultValue();
    if (defaultValue === undefined) return {};
    return structuredClone(defaultValue);
  };

  let state = resolveDefault();
  let lastMtimeMs = -1;

  const reloadIfChanged = () => {
    if (!existsSync(filePath)) {
      state = resolveDefault();
      lastMtimeMs = -1;
      return state;
    }
    try {
      const mtimeMs = statSync(filePath).mtimeMs;
      if (mtimeMs === lastMtimeMs) return state;
      const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
      state = typeof parse === 'function' ? parse(parsed) : parsed;
      lastMtimeMs = mtimeMs;
    } catch (err) {
      if (err?.code === 'ENOENT') {
        state = resolveDefault();
        lastMtimeMs = -1;
      } else {
        console.warn(`${logTag} failed to reload ${filePath}:`, err?.message || err);
      }
    }
    return state;
  };

  const persist = () => {
    const payload = typeof serialize === 'function' ? serialize(state) : state;
    atomicWriteJson(filePath, payload);
    try {
      lastMtimeMs = statSync(filePath).mtimeMs;
    } catch {
      lastMtimeMs = -1;
    }
  };

  reloadIfChanged();

  return {
    filePath,
    get() {
      return reloadIfChanged();
    },
    set(nextState) {
      state = nextState;
      persist();
      return state;
    },
    update(updater) {
      reloadIfChanged();
      const nextState = updater(state);
      if (nextState !== undefined) {
        state = nextState;
        persist();
      }
      return state;
    }
  };
}

/**
 * Create a persistent JSON configuration store with patch sanitization and optional listeners.
 */
export function createJsonConfigStore({ filePath, sanitize, logTag = '[agy-kit]' }) {
  const listeners = new Set();
  let current = sanitize(readJsonFileSafe(filePath, null));

  return {
    filePath,
    get() {
      return { ...current };
    },
    set(patch) {
      if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
        return { ...current };
      }
      const next = sanitize({ ...current, ...patch }, current);
      current = next;
      atomicWriteJson(filePath, next);
      for (const listener of listeners) {
        try {
          listener({ ...next });
        } catch (err) {
          console.warn(`${logTag} settings listener failed:`, err?.message || err);
        }
      }
      return { ...next };
    },
    subscribe(listener) {
      if (typeof listener !== 'function') return () => {};
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
  };
}

/**
 * Create a versioned per-conversation JSON cache with safe load, save, and stale-ID pruning.
 */
export function createConversationJsonCache({
  filePath,
  version = 1,
  checkVersion = true,
  pretty = false,
  lazy = false,
  onLoadError = null,
  onSaveError = null
}) {
  let cache = { version, conversations: {} };
  let loaded = false;

  const load = () => {
    if (loaded) return cache;
    loaded = true;
    const parsed = readJsonFileSafe(filePath, null, onLoadError);
    if (
      parsed &&
      typeof parsed === 'object' &&
      (!checkVersion || parsed.version === version) &&
      parsed.conversations &&
      typeof parsed.conversations === 'object' &&
      !Array.isArray(parsed.conversations)
    ) {
      cache = { version, conversations: { ...parsed.conversations } };
    }
    return cache;
  };

  if (!lazy) load();

  const save = () => {
    try {
      atomicWriteJson(filePath, cache, { pretty });
    } catch (err) {
      if (typeof onSaveError === 'function') onSaveError(err);
    }
  };

  const pruneMissing = validIds => {
    let removed = false;
    for (const cid of Object.keys(cache.conversations)) {
      if (!validIds.has(cid)) {
        delete cache.conversations[cid];
        removed = true;
      }
    }
    return removed;
  };

  return {
    filePath,
    load,
    save,
    pruneMissing,
    get conversations() {
      return cache.conversations;
    },
    clear() {
      const hadEntries = Object.keys(cache.conversations).length > 0;
      cache.conversations = {};
      return hadEntries;
    }
  };
}

/**
 * Create a bounded mtime-cached JSON map store keyed by entry ID and pruned by updatedAt.
 */
export function createBoundedJsonMapStore({ filePath, rootKey, maxEntries = 20, logTag = '[agy-kit]' }) {
  const store = createMtimeJsonStore({
    filePath,
    defaultValue: () => ({}),
    parse: parsed => {
      const map = parsed?.[rootKey] && typeof parsed[rootKey] === 'object' && !Array.isArray(parsed[rootKey])
        ? parsed[rootKey]
        : {};
      return { ...map };
    },
    serialize: records => ({ version: 1, [rootKey]: records }),
    logTag
  });

  return {
    filePath,
    get(id) {
      if (!id) return null;
      return store.get()[id] || null;
    },
    set(id, record) {
      if (!id || !record) return;
      store.update(records => {
        const next = { ...records, [id]: record };
        const sortedEntries = Object.entries(next)
          .sort((a, b) => String(b[1]?.updatedAt || '').localeCompare(String(a[1]?.updatedAt || '')))
          .slice(0, maxEntries);
        return Object.fromEntries(sortedEntries);
      });
    }
  };
}
