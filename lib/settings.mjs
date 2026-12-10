import { homedir } from 'node:os';
import { join } from 'node:path';
import { createJsonConfigStore, getAppDataDir } from './storage-utils.mjs';

export const DEFAULT_SETTINGS = Object.freeze({
  enabled: true,
  sidebarHoverRail: true,
  keepEmptyWorkspaces: true,
  topBarUnifiedTabs: true,
  browserToolbar: true,
  skillCopilot: true,
  terminalConversations: true
});

export const SETTING_KEYS = Object.freeze(Object.keys(DEFAULT_SETTINGS));

export function defaultDataDir({ home = homedir(), env = process.env } = {}) {
  return join(getAppDataDir({ home, env }), 'plugin_data', 'agy-kit');
}

export function sanitizeSettings(raw, fallback = DEFAULT_SETTINGS) {
  const base = fallback && typeof fallback === 'object' ? fallback : DEFAULT_SETTINGS;
  const input = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const result = {};
  for (const key of SETTING_KEYS) {
    result[key] = typeof input[key] === 'boolean' ? input[key] : Boolean(base[key]);
  }
  return result;
}

/**
 * Create a persistent boolean-settings store backed by settings.json.
 */
export function createSettingsStore(dataDir = defaultDataDir()) {
  return createJsonConfigStore({
    filePath: join(dataDir, 'settings.json'),
    sanitize: sanitizeSettings,
    logTag: '[agy-kit]'
  });
}
