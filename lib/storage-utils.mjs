import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

/**
 * Resolve Antigravity appDataDir honoring ANTIGRAVITY_APP_DATA_DIR override.
 */
export function getAppDataDir({ home = homedir(), env = process.env } = {}) {
  return env.ANTIGRAVITY_APP_DATA_DIR || join(home, '.gemini', 'antigravity');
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
 * Create a bounded mtime-cached JSON map store keyed by entry ID and pruned by updatedAt.
 */
export function createBoundedJsonMapStore({ filePath, rootKey, maxEntries = 20, logTag = '[agy-kit]' }) {
  let records = {};
  let lastMtimeMs = -1;

  const reloadIfChanged = () => {
    if (!existsSync(filePath)) {
      records = {};
      lastMtimeMs = -1;
      return;
    }
    try {
      const mtimeMs = statSync(filePath).mtimeMs;
      if (mtimeMs === lastMtimeMs) return;
      const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
      const map = parsed?.[rootKey] && typeof parsed[rootKey] === 'object' && !Array.isArray(parsed[rootKey])
        ? parsed[rootKey]
        : {};
      records = { ...map };
      lastMtimeMs = mtimeMs;
    } catch (err) {
      if (err?.code === 'ENOENT') {
        records = {};
        lastMtimeMs = -1;
      } else {
        console.warn(`${logTag} failed to reload ${filePath}:`, err?.message || err);
      }
    }
  };

  reloadIfChanged();

  const persist = () => {
    atomicWriteJson(filePath, { version: 1, [rootKey]: records });
    try {
      lastMtimeMs = statSync(filePath).mtimeMs;
    } catch {
      lastMtimeMs = -1;
    }
  };

  return {
    filePath,
    get(id) {
      if (!id) return null;
      reloadIfChanged();
      return records[id] || null;
    },
    set(id, record) {
      if (!id || !record) return;
      reloadIfChanged();
      const next = { ...records, [id]: record };
      const sortedEntries = Object.entries(next)
        .sort((a, b) => String(b[1]?.updatedAt || '').localeCompare(String(a[1]?.updatedAt || '')))
        .slice(0, maxEntries);
      records = Object.fromEntries(sortedEntries);
      persist();
    }
  };
}
