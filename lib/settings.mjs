import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export const DEFAULT_SETTINGS = Object.freeze({
  enabled: true,
  sidebarHoverRail: true,
  keepEmptyWorkspaces: true,
  topBarUnifiedTabs: true,
  browserToolbar: true,
  skillCopilot: true,
  speedStats: true
});

export function defaultDataDir({ home = homedir(), env = process.env } = {}) {
  const appDataDir = env.ANTIGRAVITY_APP_DATA_DIR || join(home, '.gemini', 'antigravity');
  return join(appDataDir, 'plugin_data', 'agy-kit');
}

export function sanitizeSettings(raw, fallback = DEFAULT_SETTINGS) {
  const base = fallback && typeof fallback === 'object' ? fallback : DEFAULT_SETTINGS;
  const input = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  return {
    enabled: typeof input.enabled === 'boolean' ? input.enabled : Boolean(base.enabled),
    sidebarHoverRail: typeof input.sidebarHoverRail === 'boolean' ? input.sidebarHoverRail : Boolean(base.sidebarHoverRail),
    keepEmptyWorkspaces: typeof input.keepEmptyWorkspaces === 'boolean' ? input.keepEmptyWorkspaces : Boolean(base.keepEmptyWorkspaces),
    topBarUnifiedTabs: typeof input.topBarUnifiedTabs === 'boolean' ? input.topBarUnifiedTabs : Boolean(base.topBarUnifiedTabs),
    browserToolbar: typeof input.browserToolbar === 'boolean' ? input.browserToolbar : Boolean(base.browserToolbar),
    skillCopilot: typeof input.skillCopilot === 'boolean' ? input.skillCopilot : Boolean(base.skillCopilot),
    speedStats: typeof input.speedStats === 'boolean' ? input.speedStats : Boolean(base.speedStats)
  };
}

function atomicWriteJson(filePath, data) {
  const dir = dirname(filePath);
  mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmpPath, `${JSON.stringify(data, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  renameSync(tmpPath, filePath);
}

/**
 * Create a persistent boolean-settings store backed by settings.json.
 */
export function createSettingsStore(dataDir = defaultDataDir()) {
  const filePath = join(dataDir, 'settings.json');
  const listeners = new Set();

  const readFromDisk = () => {
    if (!existsSync(filePath)) return { ...DEFAULT_SETTINGS };
    try {
      const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
      return sanitizeSettings(parsed, DEFAULT_SETTINGS);
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  };

  let current = readFromDisk();

  return {
    filePath,
    get() {
      return { ...current };
    },
    set(patch) {
      if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
        return { ...current };
      }
      const next = sanitizeSettings({ ...current, ...patch }, current);
      current = next;
      atomicWriteJson(filePath, next);
      for (const listener of listeners) {
        try {
          listener({ ...next });
        } catch (err) {
          console.warn('[agy-kit] settings listener failed:', err?.message || err);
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
