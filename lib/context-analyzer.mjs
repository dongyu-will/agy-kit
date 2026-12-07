/**
 * Local read-only conversation context analyzer for Agy Kit.
 *
 * Reads Antigravity's on-disk conversation transcripts (`transcript_full.jsonl` /
 * `transcript.jsonl`), SQLite conversation metadata (`conversations/<id>.db`),
 * and customization/MCP directories to calculate remaining context capacity,
 * category breakdown, compaction history, and prompt cache hit rates with
 * zero external dependencies and zero LLM calls.
 */

import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve as resolvePath } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseSkillFrontmatter } from './scanner.mjs';

export const DEFAULT_CONTEXT_LIMIT = 1048576; // 1M tokens
export const CONVERSATION_ID_RE = /^[A-Za-z0-9._-]{4,128}$/;

const MAX_TRANSCRIPT_FULL_BYTES = 32 * 1024 * 1024;
const MAX_LINE_JSON_BYTES = 2 * 1024 * 1024;
const INVENTORY_TTL_MS = 10000;

const MODEL_IDS = Object.freeze({
  246: 'gemini-2.5-pro',
  312: 'gemini-2.5-flash',
  313: 'gemini-2.5-flash-thinking',
  329: 'gemini-2.5-flash-thinking',
  330: 'gemini-2.5-flash-lite',
  281: 'claude-sonnet-4',
  282: 'claude-sonnet-4',
  290: 'claude-opus-4',
  291: 'claude-opus-4',
  333: 'claude-sonnet-4-5',
  334: 'claude-sonnet-4-5',
  340: 'claude-haiku-4-5',
  341: 'claude-haiku-4-5',
  342: 'gpt-oss-120b-medium',
  1016: 'gemini-3.1-pro',
  1018: 'gemini-3-flash-preview',
  1020: 'gemini-3.5-flash-medium',
  1021: 'gemini-3.1-flash-image',
  1026: 'claude-opus-4-6',
  1035: 'claude-sonnet-4-6',
  1036: 'gemini-3.1-pro',
  1037: 'gemini-3.1-pro',
  1047: 'gemini-3-flash-preview',
  1050: 'gemini-3.1-flash-lite',
  1071: 'gemini-3.6-flash-high',
  1072: 'gemini-3.6-flash-medium',
  1073: 'gemini-3.6-flash-low',
  1084: 'gemini-3-flash-preview',
  1132: 'gemini-3.5-flash-high',
  1133: 'gemini-3.5-flash-high',
  1187: 'gemini-3.5-flash-extra-low',
  1196: 'gemini-3.6-flash',
  1266: 'gemini-3.6-flash',
  1298: 'gemini-3.7-flash-high',
  1299: 'gemini-3.7-flash-medium',
  1300: 'gemini-3.7-flash-low',
  1301: 'gemini-3.7-flash-tiered',
  1318: 'gemini-3.8-flash-high',
  1319: 'gemini-3.8-flash-medium',
  1320: 'gemini-3.8-flash-low',
  1322: 'gemini-3.8-flash-tiered',
  1400: 'claude-opus-5-5-low',
  1401: 'claude-opus-5-5-medium',
  1402: 'claude-opus-5-5-high',
  1403: 'claude-sonnet-5-5-low',
  1404: 'claude-sonnet-5-5-medium',
  1405: 'claude-sonnet-5-5-high',
  1417: 'gemini-4-argon-high',
  1418: 'gemini-4-argon-medium',
  1419: 'gemini-4-argon-low',
  1427: 'gemini-4-carbon-high',
  1437: 'gemini-4-carbon-medium',
  1438: 'gemini-4-carbon-low',
  1525: 'gemini-4-hydrogen-high',
  1526: 'gemini-4-hydrogen-medium',
  1527: 'gemini-4-hydrogen-low',
  1528: 'gemini-4-hydrogen-xhigh',
  1667: 'gemini-pro-orchestrator',
  1669: 'gemini-flash-worker-agy',
  1681: 'gemini-pro-orchestrator-argon'
});

const BUILTIN_SUBAGENTS = Object.freeze([
  { name: 'self', description: 'Subagent inheriting full parent config and tools.' },
  { name: 'research', description: 'Read-only codebase and web research subagent.' },
  { name: 'browser', description: 'Built-in webview browser automation subagent.' },
  { name: 'image-generator', description: 'Image generation and editing subagent.' }
]);

const textDecoder = new TextDecoder('utf-8', { fatal: true });
const fileCache = new Map();
const modelCache = new Map();
const inventoryCache = new Map();
const analysisCache = new Map();

function isValidConversationId(id) {
  return typeof id === 'string' && CONVERSATION_ID_RE.test(id) && !id.includes('..');
}

function statOf(filePath) {
  try {
    const s = statSync(filePath);
    return { mtime: s.mtimeMs, size: s.size, isFile: s.isFile(), isDir: s.isDirectory() };
  } catch {
    return { mtime: 0, size: -1, isFile: false, isDir: false };
  }
}

function safeReaddirWithTypes(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

function safeRealpath(targetPath) {
  try {
    return realpathSync(targetPath);
  } catch {
    return null;
  }
}

function readCached(filePath, maxBytes = Infinity) {
  const s = statOf(filePath);
  if (s.size < 0 || !s.isFile) return { text: null, ...s };
  if (s.size > maxBytes) return { text: null, tooLarge: true, ...s };
  const key = `${s.mtime}:${s.size}`;
  const hit = fileCache.get(filePath);
  if (hit && hit.key === key) return { text: hit.text, ...s };
  let text = null;
  try {
    text = readFileSync(filePath, 'utf8');
  } catch {
    return { text: null, ...s };
  }
  if (fileCache.size > 400) fileCache.clear();
  fileCache.set(filePath, { key, text });
  return { text, ...s };
}

function readJsonSafe(filePath) {
  const { text } = readCached(filePath, 2 * 1024 * 1024);
  if (text == null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function unquoteScalar(v) {
  if (typeof v !== 'string') return v == null ? '' : String(v);
  const s = v.trim();
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    try {
      return String(JSON.parse(s));
    } catch {
      return s.slice(1, -1);
    }
  }
  return s;
}

/**
 * Bounded, linear-time protobuf wire decoder (varint, fixed32/64, length-delimited).
 * Never throws on malformed or truncated buffers; stops cleanly on bounds violation.
 */
export function decodeProtoFields(bytes) {
  const result = new Map();
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) return result;
  let offset = 0;

  const readVarint = () => {
    let value = 0n;
    for (let shift = 0n; shift < 70n; shift += 7n) {
      if (offset >= bytes.length) return null;
      const byte = bytes[offset++];
      value |= BigInt(byte & 127) << shift;
      if (byte < 128) {
        return value > BigInt(Number.MAX_SAFE_INTEGER) ? value : Number(value);
      }
    }
    return null;
  };

  while (offset < bytes.length) {
    const tag = readVarint();
    if (tag === null || typeof tag !== 'number') break;
    const fieldNumber = Math.floor(tag / 8);
    const wire = tag % 8;
    if (fieldNumber <= 0) break;

    if (wire === 0) {
      const v = readVarint();
      if (v === null) break;
      let arr = result.get(fieldNumber);
      if (!arr) {
        arr = [];
        result.set(fieldNumber, arr);
      }
      arr.push(v);
    } else if (wire === 1 || wire === 5 || wire === 2) {
      const length = wire === 2 ? readVarint() : wire === 1 ? 8 : 4;
      if (length === null || typeof length !== 'number' || length < 0 || length > bytes.length - offset) break;
      const slice = bytes.subarray(offset, offset + length);
      offset += length;
      if (wire === 2) {
        let arr = result.get(fieldNumber);
        if (!arr) {
          arr = [];
          result.set(fieldNumber, arr);
        }
        arr.push(slice);
      }
    } else {
      break;
    }
  }
  return result;
}

function protoNum(map, key) {
  const v = map.get(key)?.[0];
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

function protoBytes(map, key) {
  const v = map.get(key)?.[0];
  return v instanceof Uint8Array ? v : undefined;
}

function protoNested(map, key) {
  const b = protoBytes(map, key);
  if (!b) return new Map();
  return decodeProtoFields(b);
}

function protoText(map, key) {
  const b = protoBytes(map, key);
  if (!b) return '';
  try {
    return textDecoder.decode(b).trim();
  } catch {
    return '';
  }
}

/**
 * Normalize model slugs from transcript or protobuf metadata into canonical kebab-case form.
 */
export function normalizeModelSlug(rawName) {
  if (!rawName || typeof rawName !== 'string') return '';
  let s = rawName
    .trim()
    .toLowerCase()
    .replace(/\s*\(([^)]*)\)\s*$/, '-$1')
    .replace(/\s+/g, '-');
  if (s.startsWith('claude-')) {
    s = s
      .replace(/^claude-(\d+(?:\.\d+)?)-(sonnet|opus|haiku)/, 'claude-$2-$1')
      .replaceAll('.', '-');
  }
  return s;
}

function isConcreteModelSlug(model) {
  return (
    (model === 'gemini-pro-orchestrator' ||
      model === 'gemini-pro-orchestrator-argon' ||
      model === 'gemini-flash-worker-agy' ||
      /^(?:gemini-\d|claude-(?:sonnet|opus|haiku)-\d|gpt-)/.test(model)) &&
    !/^gemini-3-flash-(?:agent(?:-[ab])?|[ab])$/.test(model) &&
    !/^gemini-4-argon-[bf]$/.test(model) &&
    !/^gemini-3\.8-flash-n$/.test(model)
  );
}

/**
 * Format a canonical model slug into a concise human-readable label.
 */
export function formatModelLabel(slug) {
  const id = normalizeModelSlug(slug);
  if (!id) return 'Default model';
  if (id === 'gemini-pro-orchestrator') return 'Orchestrator (Carbon)';
  if (id === 'gemini-pro-orchestrator-argon') return 'Orchestrator (Argon)';
  if (id === 'gemini-flash-worker-agy') return 'Gemini Flash Worker';
  const effortMatch = id.match(/^(.*?)-(extra-low|low|medium|high|xhigh|tiered)$/);
  const base = effortMatch ? effortMatch[1] : id;
  const effort = effortMatch ? effortMatch[2].replace('-', ' ') : '';
  const claudeMatch = base.match(/^claude-(opus|sonnet|haiku)-(\d+)(?:-(\d+))?$/);
  let label;
  if (claudeMatch) {
    const tier = claudeMatch[1].replace(/^./, c => c.toUpperCase());
    const ver = claudeMatch[3] ? `${claudeMatch[2]}.${claudeMatch[3]}` : claudeMatch[2];
    label = `Claude ${tier} ${ver}`;
  } else if (base.startsWith('gpt-oss-')) {
    label = base.replace(/^gpt-oss-/, 'GPT-OSS ').toUpperCase();
  } else {
    label = base
      .split('-')
      .map(part => (/^\d/.test(part) ? part : part.charAt(0).toUpperCase() + part.slice(1)))
      .join(' ');
  }
  if (!effort) return label;
  const effTitle = effort.replace(/\b\w/g, c => c.toUpperCase());
  return `${label} (${effTitle})`;
}

/**
 * Resolve effective Antigravity context limit and underlying model ceiling.
 */
export function resolveModelContextLimit(rawModel, agyMaxTokenLimit = 0, observedUsedTokens = 0) {
  const modelId = normalizeModelSlug(rawModel);
  let modelMaxTokens = DEFAULT_CONTEXT_LIMIT;

  if (modelId) {
    if (/^gpt-oss-120b/.test(modelId) || /^gemini-3\.1-flash-image/.test(modelId)) {
      modelMaxTokens = 131072;
    } else if (/^claude-(?:sonnet|opus|haiku)-4-5(?:$|-)/.test(modelId) || /^claude-(?:sonnet|opus)-4(?:$|-2)/.test(modelId)) {
      modelMaxTokens = 200000;
    } else if (/^claude-(?:opus|sonnet|haiku)-5(?:$|-)/.test(modelId) || /^claude-(?:opus|sonnet)-4-(?:6|7|8)(?:$|-)/.test(modelId)) {
      modelMaxTokens = 1000000;
    } else if (/^gemini-3-pro-image/.test(modelId)) {
      modelMaxTokens = 65536;
    } else if (/^gemini-2\.5-flash-image/.test(modelId)) {
      modelMaxTokens = 32768;
    } else {
      modelMaxTokens = DEFAULT_CONTEXT_LIMIT;
    }
  }

  let contextLimit;
  let limitSource;
  if (agyMaxTokenLimit > 0) {
    contextLimit = agyMaxTokenLimit;
    limitSource = 'antigravity';
  } else {
    const agyDefault = (modelId.includes('orchestrator') || /^gemini-4-/.test(modelId))
      ? Math.min(modelMaxTokens, 512000)
      : Math.min(modelMaxTokens, 256000);
    if (observedUsedTokens > agyDefault && observedUsedTokens <= modelMaxTokens) {
      contextLimit = observedUsedTokens <= 512000 ? 512000 : modelMaxTokens;
      limitSource = 'antigravity-observed';
    } else {
      contextLimit = agyDefault;
      limitSource = 'antigravity-default';
    }
  }

  return {
    modelId: modelId || '',
    modelLabel: formatModelLabel(modelId),
    contextLimit,
    modelMaxTokens,
    limitSource
  };
}

function extractEntryModelSlug(bytes, isStep) {
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) return '';
  try {
    const root = decodeProtoFields(bytes);
    if (!isStep && protoBytes(root, 1) === undefined) return '';
    const data = isStep ? root : protoNested(root, 1);
    const modelMsg = isStep ? protoNested(data, 24) : data;
    const primaryUsageBytes = protoBytes(data, isStep ? 9 : 4);
    const primaryUsageId = primaryUsageBytes ? protoNum(decodeProtoFields(primaryUsageBytes), 1) : 0;

    const candidates = [
      protoText(modelMsg, isStep ? 12 : 19),
      protoText(modelMsg, isStep ? 8 : 21)
    ]
      .map(normalizeModelSlug)
      .filter(Boolean);

    const concrete = candidates.find(isConcreteModelSlug);
    if (concrete) return concrete;

    const modelId = protoNum(modelMsg, isStep ? 1 : 3) || primaryUsageId;
    if (modelId > 0 && MODEL_IDS[modelId]) return MODEL_IDS[modelId];

    return candidates.find(n => n && !/^model[_-]/.test(n)) || '';
  } catch {
    return '';
  }
}

function mapPlaceholderEnumToSlug(enumName) {
  if (!enumName) return '';
  if (enumName === 'MODEL_OPENAI_GPT_OSS_120B_MEDIUM') return 'gpt-oss-120b-medium';
  if (enumName === 'MODEL_GOOGLE_GEMINI_2_5_FLASH') return 'gemini-2.5-flash';
  if (enumName === 'MODEL_GOOGLE_GEMINI_2_5_PRO') return 'gemini-2.5-pro';
  if (enumName === 'MODEL_CLAUDE_4_5_HAIKU') return 'claude-haiku-4-5';
  const m = enumName.match(/^MODEL_PLACEHOLDER_M(\d+)$/);
  if (m) return MODEL_IDS[1000 + Number(m[1])] || '';
  return '';
}

/**
 * Inspect `<appDataDir>/conversations/<id>.db` and `antigravity_state.pbtxt`
 * to retrieve Antigravity's per-conversation max token limit and fallback model slug.
 */
export function detectConversationModelAndLimit(appDataDir, conversationId, transcriptModel = '') {
  const cleanTranscriptModel = normalizeModelSlug(transcriptModel);
  const dbPath = join(appDataDir, 'conversations', `${conversationId}.db`);
  const walPath = `${dbPath}-wal`;
  const pbtxtPath = join(appDataDir, 'antigravity_state.pbtxt');
  const dbSt = statOf(dbPath);
  const walSt = statOf(walPath);
  const pbSt = statOf(pbtxtPath);
  const fingerprint = `${dbSt.mtime}:${dbSt.size}/${walSt.mtime}:${walSt.size}/${pbSt.mtime}:${pbSt.size}/${cleanTranscriptModel}`;

  const cacheKey = `${appDataDir}|${conversationId}`;
  const hit = modelCache.get(cacheKey);
  if (hit && hit.fingerprint === fingerprint) {
    return hit.value;
  }

  const foundSlugs = cleanTranscriptModel ? [cleanTranscriptModel] : [];
  let agyMaxTokenLimit = 0;

  if (dbSt.isFile && dbSt.size > 0) {
    let db = null;
    try {
      db = new DatabaseSync(dbPath, { readOnly: true });
      const tables = new Set(
        db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(r => r.name)
      );

      if (tables.has('executor_metadata')) {
        const emRow = db
          .prepare('SELECT data FROM executor_metadata ORDER BY rowid DESC LIMIT 1')
          .get();
        if (emRow?.data instanceof Uint8Array) {
          const root = decodeProtoFields(emRow.data);
          const cc = protoNested(root, 10);
          const cp = protoNested(cc, 2);
          const lim = protoNum(cp, 5);
          if (lim > 0) agyMaxTokenLimit = lim;
        }
      }

      if (!cleanTranscriptModel && tables.has('steps')) {
        const sRows = db
          .prepare('SELECT idx, metadata FROM steps WHERE metadata IS NOT NULL ORDER BY idx DESC LIMIT 8')
          .all();
        for (const r of sRows) {
          if (r?.metadata instanceof Uint8Array) {
            const slug = extractEntryModelSlug(r.metadata, true);
            if (slug) foundSlugs.push(slug);
          }
        }
      }

      if (!cleanTranscriptModel && tables.has('gen_metadata')) {
        const rowIds = db
          .prepare('SELECT rowid AS rowid FROM gen_metadata ORDER BY rowid DESC LIMIT 5')
          .all();
        const getGen = db.prepare('SELECT idx, data FROM gen_metadata WHERE rowid = ?');
        for (const { rowid } of rowIds) {
          if (rowid === undefined) continue;
          const row = getGen.get(rowid);
          if (row?.data instanceof Uint8Array) {
            const slug = extractEntryModelSlug(row.data, false);
            if (slug) foundSlugs.push(slug);
          }
        }
      }
    } catch {
      // Fall back cleanly on locked or partial SQLite DB
    } finally {
      try {
        db?.close();
      } catch {}
    }
  }

  let modelSlug =
    foundSlugs.find(s => isConcreteModelSlug(s) && s !== 'gemini-flash-worker-agy') ||
    foundSlugs.find(s => isConcreteModelSlug(s)) ||
    foundSlugs[0] ||
    '';

  if (!modelSlug && pbSt.isFile) {
    const { text } = readCached(pbtxtPath, 512 * 1024);
    const m = text?.match(/last_selected_agent_model:\s*(\S+)/);
    if (m) modelSlug = mapPlaceholderEnumToSlug(m[1]);
  }

  const value = { modelSlug, agyMaxTokenLimit, fingerprint };
  if (modelCache.size > 200) modelCache.clear();
  modelCache.set(cacheKey, { fingerprint, value });
  return value;
}

/**
 * O(N) token estimator sampling at most the first 2000 chars for punctuation density.
 */
export function estTextTokens(text) {
  if (!text || typeof text !== 'string') return 0;
  const len = text.length;
  if (len === 0) return 0;
  const sample = len > 2000 ? text.slice(0, 2000) : text;
  let punct = 0;
  for (let i = 0; i < sample.length; i++) {
    const c = sample.charCodeAt(i);
    if (c === 123 || c === 125 || c === 91 || c === 93 || c === 58 || c === 34 || c === 60 || c === 62 || c === 92) {
      punct++;
    }
  }
  const density = punct / sample.length;
  const charsPerToken = density > 0.08 ? 3.45 : 3.85;
  return Math.max(1, Math.ceil(len / charsPerToken));
}

function estStepTokens(step) {
  if (!step || typeof step !== 'object') return 0;
  let tok = 0;
  if (typeof step.content === 'string' && step.content) {
    tok += estTextTokens(step.content);
  }
  if (typeof step.thinking === 'string' && step.thinking) {
    tok += estTextTokens(step.thinking);
  }
  if (Array.isArray(step.tool_calls) && step.tool_calls.length > 0) {
    for (const tc of step.tool_calls) {
      tok += 12;
      if (tc?.args && typeof tc.args === 'object') {
        try {
          tok += estTextTokens(JSON.stringify(tc.args));
        } catch {}
      }
    }
  }
  if (Array.isArray(step.media)) {
    tok += step.media.length * 258;
  }
  return tok + 6;
}

function readConfigDisabledMap(configDir) {
  const cfg = readJsonSafe(join(configDir, 'config.json'));
  const map = new Map();
  if (cfg?.plugins && typeof cfg.plugins === 'object') {
    for (const [dir, entry] of Object.entries(cfg.plugins)) {
      if (entry && typeof entry.enabled === 'boolean') {
        map.set(dir, entry.enabled);
      }
    }
  }
  return map;
}

function collectEnabledPlugins({ appDataDir, configDir, workspaceDirs }) {
  const byName = new Map();
  const enabledOverride = readConfigDisabledMap(configDir);
  const roots = [
    ...workspaceDirs.map(w => ({ dir: join(w, '.agents', 'plugins'), isBuiltin: false })),
    { dir: join(configDir, 'plugins'), isBuiltin: false },
    { dir: join(appDataDir, 'builtin', 'plugins'), isBuiltin: true }
  ];

  for (const root of roots) {
    for (const entry of safeReaddirWithTypes(root.dir)) {
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
      const pPath = join(root.dir, entry.name);
      const manifest = readJsonSafe(join(pPath, 'plugin.json'));
      if (manifest?.disabled === true) continue;
      if (!root.isBuiltin && enabledOverride.get(entry.name) === false) continue;
      const name = manifest?.name || entry.name;
      if (!byName.has(name)) {
        byName.set(name, { name, dir: entry.name, path: pPath, isBuiltin: root.isBuiltin });
      }
    }
  }
  return [...byName.values()];
}

function findMarkdownFiles(dir, recursive = false, maxDepth = 4) {
  const out = [];
  const walk = (d, depth) => {
    for (const entry of safeReaddirWithTypes(d)) {
      const full = join(d, entry.name);
      if (entry.isDirectory() || entry.isSymbolicLink()) {
        if (recursive && depth < maxDepth) walk(full, depth + 1);
      } else if (entry.isFile() && entry.name.endsWith('.md')) {
        out.push(full);
      }
    }
  };
  walk(dir, 0);
  return out;
}

/**
 * Scan workspace, global, plugin, builtin, and MCP directories to measure
 * upfront vs deferred customization tokens.
 */
export function scanCustomizationInventory({
  appDataDir,
  configDir,
  workspaceDirs = [],
  readFileRealPaths = new Set()
} = {}) {
  const sortedPaths = [...readFileRealPaths].sort().join('|');
  const cacheKey = `${appDataDir}|${configDir}|${workspaceDirs.join('|')}|${sortedPaths}`;
  const now = Date.now();
  const hit = inventoryCache.get(cacheKey);
  if (hit && now - hit.builtAt < INVENTORY_TTL_MS) {
    return hit.data;
  }

  const plugins = collectEnabledPlugins({ appDataDir, configDir, workspaceDirs });

  // 1. Rules
  let activeRulesTokens = 0;
  let deferredRulesTokens = 0;
  const seenRulePaths = new Set();

  const addRuleFile = (filePath, forceAlways = false) => {
    const real = safeRealpath(filePath);
    if (!real || seenRulePaths.has(real)) return;
    seenRulePaths.add(real);
    const { text } = readCached(real, 512 * 1024);
    if (text == null) return;
    const { frontmatter, body } = parseSkillFrontmatter(text);
    const tokens = estTextTokens(body || text);
    const trigger = String(frontmatter.trigger || '').toLowerCase();
    const isConditional = !forceAlways && (
      trigger === 'glob' ||
      trigger === 'model_decision' ||
      (Boolean(frontmatter.description) && trigger !== 'always_on') ||
      Boolean(frontmatter.globs)
    );
    const loaded = !isConditional || readFileRealPaths.has(real);
    if (loaded) activeRulesTokens += tokens;
    else deferredRulesTokens += tokens;
  };

  for (const w of workspaceDirs) {
    addRuleFile(join(w, 'GEMINI.md'), true);
    addRuleFile(join(w, 'AGENTS.md'), true);
    for (const f of findMarkdownFiles(join(w, '.agents', 'rules'), true)) {
      addRuleFile(f, false);
    }
  }
  addRuleFile(join(configDir, 'GEMINI.md'), true);
  for (const f of findMarkdownFiles(join(configDir, 'rules'), true)) {
    addRuleFile(f, false);
  }
  for (const p of plugins) {
    for (const f of findMarkdownFiles(join(p.path, 'rules'), true)) {
      addRuleFile(f, false);
    }
  }

  // 2. Skills (frontmatter index always active; full SKILL.md body loaded on demand)
  const skillRoots = [
    ...workspaceDirs.map(w => join(w, '.agents', 'skills')),
    join(configDir, 'skills'),
    ...plugins.map(p => join(p.path, 'skills')),
    join(appDataDir, 'builtin', 'skills')
  ];
  const seenSkillNames = new Set();
  const seenSkillPaths = new Set();
  let activeSkillsIndexTokens = 0;
  let loadedSkillsBodyTokens = 0;
  let deferredSkillsTokens = 0;

  for (const sr of skillRoots) {
    for (const entry of safeReaddirWithTypes(sr)) {
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
      const skillDir = join(sr, entry.name);
      const skillFile = join(skillDir, 'SKILL.md');
      if (!existsSync(skillFile)) continue;
      const real = safeRealpath(skillFile);
      if (!real || seenSkillPaths.has(real)) continue;
      const { text } = readCached(real, 512 * 1024);
      if (text == null) continue;
      const { frontmatter, body } = parseSkillFrontmatter(text);
      const name = String(frontmatter.name || entry.name);
      if (seenSkillNames.has(name)) continue;
      seenSkillNames.add(name);
      seenSkillPaths.add(real);

      const desc = String(frontmatter.description || '');
      const indexTokens = estTextTokens(`- ${name} (${skillFile}): ${desc}`);
      const bodyTokens = estTextTokens(body);
      const loaded = readFileRealPaths.has(real);

      activeSkillsIndexTokens += indexTokens;
      if (loaded) loadedSkillsBodyTokens += bodyTokens;
      else deferredSkillsTokens += bodyTokens;
    }
  }

  // 3. Custom Agents & Built-in Subagents
  const agentRoots = [
    ...workspaceDirs.map(w => join(w, '.agents', 'agents')),
    join(configDir, 'agents'),
    ...plugins.map(p => join(p.path, 'agents'))
  ];
  const seenAgentNames = new Set();
  let customAgentsTokens = 0;

  for (const ar of agentRoots) {
    for (const f of findMarkdownFiles(ar, false)) {
      const real = safeRealpath(f);
      if (!real) continue;
      const { text } = readCached(real, 256 * 1024);
      if (text == null) continue;
      const { frontmatter } = parseSkillFrontmatter(text);
      const name = String(frontmatter.name || basename(f, '.md'));
      if (seenAgentNames.has(name)) continue;
      seenAgentNames.add(name);
      customAgentsTokens += estTextTokens(`- ${name}: ${frontmatter.description || text.slice(0, 200)}`);
    }
  }
  for (const ba of BUILTIN_SUBAGENTS) {
    if (seenAgentNames.has(ba.name)) continue;
    customAgentsTokens += estTextTokens(`- ${ba.name}: ${ba.description}`) + 25;
  }

  // 4. MCP Servers, Schemas & Instructions
  const mcpConfigs = new Map();
  const ingestMcpConfig = (cfgPath, prefix = '') => {
    const cfg = readJsonSafe(cfgPath);
    const servers = cfg?.mcpServers && typeof cfg.mcpServers === 'object' ? cfg.mcpServers : null;
    if (!servers) return;
    for (const [name, s] of Object.entries(servers)) {
      const fullName = prefix ? `${prefix}_${name}` : name;
      mcpConfigs.set(fullName, { disabled: Boolean(s?.disabled) });
    }
  };
  ingestMcpConfig(join(configDir, 'mcp_config.json'));
  for (const p of plugins) {
    ingestMcpConfig(join(p.path, 'mcp_config.json'), p.name);
  }

  const mcpRoot = join(appDataDir, 'mcp');
  const seenServers = new Set();
  let mcpActiveManifestTokens = 0;
  let mcpInstructionsTokens = 0;
  let mcpDeferredTokens = 0;
  let mcpLoadedSchemaTokens = 0;

  for (const entry of safeReaddirWithTypes(mcpRoot)) {
    if (!entry.isDirectory()) continue;
    const serverName = entry.name;
    seenServers.add(serverName);
    const serverDir = join(mcpRoot, serverName);
    const disabled = mcpConfigs.get(serverName)?.disabled === true;
    if (disabled) continue;

    const instPath = safeRealpath(join(serverDir, 'instructions.md'));
    if (instPath) {
      const { text } = readCached(instPath, 256 * 1024);
      if (text) mcpInstructionsTokens += estTextTokens(text);
    }

    const toolNames = [];
    for (const f of safeReaddirWithTypes(serverDir)) {
      if (!f.isFile() || !f.name.endsWith('.json')) continue;
      const tPath = safeRealpath(join(serverDir, f.name));
      if (!tPath) continue;
      const { text } = readCached(tPath, 256 * 1024);
      if (text == null) continue;
      const tTok = estTextTokens(text);
      toolNames.push(f.name.replace(/\.json$/, ''));
      if (readFileRealPaths.has(tPath)) mcpLoadedSchemaTokens += tTok;
      else mcpDeferredTokens += tTok;
    }

    const manifestHeaderTok = toolNames.length
      ? estTextTokens(`# ${serverName}\nLazy:\n${toolNames.join('\n')}`)
      : estTextTokens(`# ${serverName}`);
    mcpActiveManifestTokens += manifestHeaderTok;
  }

  for (const [name, info] of mcpConfigs.entries()) {
    if (seenServers.has(name) || info.disabled) continue;
    mcpActiveManifestTokens += 12;
  }

  const data = {
    activeRulesTokens,
    deferredRulesTokens,
    activeSkillsIndexTokens,
    loadedSkillsBodyTokens,
    deferredSkillsTokens,
    customAgentsTokens,
    mcpActiveManifestTokens,
    mcpInstructionsTokens,
    mcpDeferredTokens,
    mcpLoadedSchemaTokens
  };

  if (inventoryCache.size > 40) inventoryCache.clear();
  inventoryCache.set(cacheKey, { builtAt: now, data });
  return data;
}

function describeToolCallShort(tc) {
  const name = tc?.name || 'tool';
  const args = tc?.args && typeof tc.args === 'object' ? tc.args : {};
  const pathVal = unquoteScalar(args.Path || args.AbsolutePath || args.TargetFile || '');
  if (pathVal) {
    return `${name}: ${basename(pathVal) || pathVal}`;
  }
  const cmd = unquoteScalar(args.CommandLine || args.command || '');
  if (cmd) {
    const clean = cmd.replace(/\s+/g, ' ').trim();
    return `${name}: ${clean.length > 44 ? `${clean.slice(0, 41)}...` : clean}`;
  }
  const query = unquoteScalar(args.Query || args.Pattern || args.query || '');
  if (query) {
    const clean = query.replace(/\s+/g, ' ').trim();
    return `${name}: ${clean.length > 44 ? `${clean.slice(0, 41)}...` : clean}`;
  }
  return name;
}

function parseTranscriptSteps(filePath) {
  let text = '';
  try {
    text = readFileSync(filePath, 'utf8');
  } catch {
    return [];
  }
  const steps = [];
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.length > MAX_LINE_JSON_BYTES) {
      steps.push({
        type: 'GENERIC',
        content: '',
        _estimatedOversizedTokens: Math.ceil(line.length / 3.85)
      });
      continue;
    }
    try {
      const obj = JSON.parse(line);
      if (obj && typeof obj === 'object') {
        steps.push(obj);
      }
    } catch {
      // Skip partial or malformed JSONL line
    }
  }
  return steps;
}

function stepTokensSafe(step) {
  if (typeof step?._estimatedOversizedTokens === 'number') {
    return step._estimatedOversizedTokens;
  }
  return estStepTokens(step);
}

function reconcileActiveBuckets(buckets, exactTarget) {
  const target = Math.max(0, Math.round(exactTarget));
  const currentSum = Object.values(buckets).reduce((a, b) => a + b, 0);
  if (currentSum === target) return;

  const scalableKeys = [
    'agentReplies',
    'agentThinking',
    'toolCallOutputs',
    'toolCallArgs',
    'userMessages',
    'systemMessages',
    'checkpointBuffer'
  ];
  const scalableSum = scalableKeys.reduce((acc, k) => acc + buckets[k], 0);
  const diff = target - currentSum;

  if (scalableSum > 0 && scalableSum + diff >= 0) {
    const scale = (scalableSum + diff) / scalableSum;
    let allocated = 0;
    const nonZero = scalableKeys.filter(k => buckets[k] > 0);
    for (let i = 0; i < nonZero.length; i++) {
      const k = nonZero[i];
      if (i === nonZero.length - 1) {
        buckets[k] = Math.max(0, scalableSum + diff - allocated);
      } else {
        const nextVal = Math.max(0, Math.round(buckets[k] * scale));
        buckets[k] = nextVal;
        allocated += nextVal;
      }
    }
    return;
  }

  // Fallback: scale all non-zero buckets proportionally to match exactTarget
  if (currentSum > 0) {
    const allKeys = Object.keys(buckets).filter(k => buckets[k] > 0);
    const scale = target / currentSum;
    let allocated = 0;
    for (let i = 0; i < allKeys.length; i++) {
      const k = allKeys[i];
      if (i === allKeys.length - 1) {
        buckets[k] = Math.max(0, target - allocated);
      } else {
        const nextVal = Math.max(0, Math.round(buckets[k] * scale));
        buckets[k] = nextVal;
        allocated += nextVal;
      }
    }
  } else if (target > 0) {
    buckets.systemPrompt = target;
  }
}

/**
 * Analyze local Antigravity transcript and SQLite metadata to compute remaining
 * context window capacity, token breakdown, compaction history, and cache stats.
 */
export function analyzeConversationContext(conversationId, opts = {}) {
  const cleanId = typeof conversationId === 'string' ? conversationId.trim() : '';
  if (!cleanId) {
    return { found: false, conversationId: '', reason: 'no_conversation' };
  }
  if (!isValidConversationId(cleanId)) {
    return { found: false, conversationId: cleanId, reason: 'invalid_id' };
  }

  const home = opts.home || homedir();
  const env = opts.env || process.env;
  const appDataDir = opts.appDataDir || env.ANTIGRAVITY_APP_DATA_DIR || join(home, '.gemini', 'antigravity');
  const configDir = opts.configDir || join(home, '.gemini', 'config');
  const workspaceDirs = Array.isArray(opts.workspaceDirs) ? opts.workspaceDirs.filter(Boolean) : [];
  const force = Boolean(opts.force);

  const logsDir = join(appDataDir, 'brain', cleanId, '.system_generated', 'logs');
  const fullPath = join(logsDir, 'transcript_full.jsonl');
  const compactPath = join(logsDir, 'transcript.jsonl');
  const fullStat = statOf(fullPath);
  const compactStat = statOf(compactPath);

  let activeTranscriptPath = '';
  let tStat = null;
  if (fullStat.isFile && fullStat.size <= MAX_TRANSCRIPT_FULL_BYTES) {
    activeTranscriptPath = fullPath;
    tStat = fullStat;
  } else if (compactStat.isFile) {
    activeTranscriptPath = compactPath;
    tStat = compactStat;
  } else if (fullStat.isFile) {
    activeTranscriptPath = fullPath;
    tStat = fullStat;
  }

  if (!activeTranscriptPath || !tStat) {
    return { found: false, conversationId: cleanId, reason: 'not_found' };
  }

  const dbPath = join(appDataDir, 'conversations', `${cleanId}.db`);
  const walPath = `${dbPath}-wal`;
  const dbStat = statOf(dbPath);
  const walStat = statOf(walPath);
  const dbFp = `${dbStat.mtime}:${dbStat.size}/${walStat.mtime}:${walStat.size}`;
  const cacheKey = `${activeTranscriptPath}|${tStat.mtime}:${tStat.size}|${dbFp}|${workspaceDirs.join('|')}`;

  if (!force) {
    const cached = analysisCache.get(cacheKey);
    if (cached) return cached;
  }

  const steps = parseTranscriptSteps(activeTranscriptPath);
  const plannerIndices = [];
  const checkpoints = [];
  const turnsHistory = [];
  let lastCompactionStepIdx = -1;
  let lastCheckpointSummaryTokens = 0;
  let sawExplicitCheckpoint = false;
  let latestTranscriptModel = '';

  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    if (s.type === 'CHECKPOINT') {
      const cpPrompt = (s.input_tokens || 0) + (s.cache_read_tokens || 0);
      let prevPlannerTotal = 0;
      if (plannerIndices.length > 0) {
        const ps = steps[plannerIndices[plannerIndices.length - 1]];
        prevPlannerTotal = (ps.input_tokens || 0) + (ps.cache_read_tokens || 0) + (ps.output_tokens || 0);
      }
      const beforeTokens = cpPrompt > 0 ? cpPrompt : prevPlannerTotal;
      const summaryTokens = s.output_tokens > 0 ? s.output_tokens : stepTokensSafe(s);

      let afterTokens = null;
      for (let look = i + 1; look < steps.length; look++) {
        const nextStep = steps[look];
        if (nextStep.type === 'CHECKPOINT') break;
        if (nextStep.type === 'PLANNER_RESPONSE') {
          const np = (nextStep.input_tokens || 0) + (nextStep.cache_read_tokens || 0);
          if (np > 0) {
            afterTokens = np;
            break;
          }
        }
      }

      checkpoints.push({
        stepIndex: s.step_index ?? i,
        beforeTokens,
        afterTokens,
        savedTokens: afterTokens != null ? Math.max(0, beforeTokens - afterTokens) : 0,
        summaryTokens,
        createdAt: s.created_at || null
      });
      lastCompactionStepIdx = i;
      lastCheckpointSummaryTokens = summaryTokens;
      sawExplicitCheckpoint = true;
    } else if (s.type === 'PLANNER_RESPONSE') {
      if (typeof s.model === 'string' && s.model.trim()) {
        latestTranscriptModel = s.model.trim();
      }
      const inp = s.input_tokens || 0;
      const cache = s.cache_read_tokens || 0;
      const promptTokens = inp + cache;
      const outputTokens = s.output_tokens || 0;
      if (promptTokens > 0) {
        let implicitDrop = false;
        if (plannerIndices.length > 0 && !sawExplicitCheckpoint) {
          const prevIdx = plannerIndices[plannerIndices.length - 1];
          const prevPrompt = (steps[prevIdx].input_tokens || 0) + (steps[prevIdx].cache_read_tokens || 0);
          const drop = prevPrompt - promptTokens;
          if (drop > Math.max(5000, prevPrompt * 0.12)) {
            implicitDrop = true;
            lastCompactionStepIdx = i - 1;
            lastCheckpointSummaryTokens = 0;
            checkpoints.push({
              stepIndex: s.step_index ?? i,
              beforeTokens: prevPrompt,
              afterTokens: promptTokens,
              savedTokens: drop,
              summaryTokens: 0,
              createdAt: s.created_at || null
            });
          }
        }
        plannerIndices.push(i);
        turnsHistory.push({
          stepIndex: s.step_index ?? i,
          promptTokens,
          uncachedTokens: inp,
          cachedTokens: cache,
          outputTokens,
          createdAt: s.created_at || null,
          compacted: sawExplicitCheckpoint || implicitDrop
        });
        sawExplicitCheckpoint = false;
      }
    }
  }

  // Collect active-window read_file/view_file paths
  const readFileRealPaths = new Set();
  for (let i = Math.max(0, lastCompactionStepIdx + 1); i < steps.length; i++) {
    const s = steps[i];
    if (s.type !== 'PLANNER_RESPONSE' || !Array.isArray(s.tool_calls)) continue;
    for (const tc of s.tool_calls) {
      const name = tc?.name || '';
      if (name !== 'read_file' && name !== 'view_file') continue;
      const args = tc?.args && typeof tc.args === 'object' ? tc.args : {};
      const p = unquoteScalar(args.Path || args.AbsolutePath || '');
      const real = p ? safeRealpath(p) : null;
      if (real) readFileRealPaths.add(real);
    }
  }

  const customizations = scanCustomizationInventory({
    appDataDir,
    configDir,
    workspaceDirs,
    readFileRealPaths
  });

  // Baseline breakdown from first planner prompt
  const firstPrompt = plannerIndices.length
    ? (steps[plannerIndices[0]].input_tokens || 0) + (steps[plannerIndices[0]].cache_read_tokens || 0)
    : 0;

  let preFirstUserEst = 0;
  let preFirstSysEst = 0;
  const preLimit = plannerIndices.length ? plannerIndices[0] : steps.length;
  for (let i = 0; i < preLimit; i++) {
    const st = steps[i];
    const tok = stepTokensSafe(st);
    if (st.type === 'USER_INPUT') preFirstUserEst += tok;
    else preFirstSysEst += tok;
  }

  const preStepsRaw = preFirstUserEst + preFirstSysEst;
  const preStepsClamped = firstPrompt > 0 ? Math.min(preStepsRaw, Math.floor(firstPrompt * 0.85)) : preStepsRaw;
  const preScale = preStepsRaw > 0 ? preStepsClamped / preStepsRaw : 1;
  const firstUserTokens = Math.round(preFirstUserEst * preScale);
  const firstSysMsgTokens = Math.max(0, preStepsClamped - firstUserTokens);
  const rawFixedBaseline = firstPrompt > 0 ? Math.max(0, firstPrompt - preStepsClamped) : 0;

  let rulesBase = customizations.activeRulesTokens;
  let skillsBase = customizations.activeSkillsIndexTokens;
  let mcpActiveBase = customizations.mcpActiveManifestTokens;
  let mcpInstBase = customizations.mcpInstructionsTokens;
  let agentsBase = customizations.customAgentsTokens;

  const rawCustomSum = rulesBase + skillsBase + mcpActiveBase + mcpInstBase + agentsBase;
  if (rawFixedBaseline > 0 && rawCustomSum > rawFixedBaseline * 0.78) {
    const f = (rawFixedBaseline * 0.78) / rawCustomSum;
    rulesBase = Math.round(rulesBase * f);
    skillsBase = Math.round(skillsBase * f);
    mcpActiveBase = Math.round(mcpActiveBase * f);
    mcpInstBase = Math.round(mcpInstBase * f);
    agentsBase = Math.round(agentsBase * f);
  }
  const scaledCustomSum = rulesBase + skillsBase + mcpActiveBase + mcpInstBase + agentsBase;

  let systemToolsBase = 0;
  let systemPromptBase = 0;
  if (rawFixedBaseline > 0) {
    const sysCore = Math.max(0, rawFixedBaseline - scaledCustomSum);
    systemToolsBase = Math.min(9500, Math.round(sysCore * 0.42));
    systemPromptBase = Math.max(0, sysCore - systemToolsBase);
  } else {
    systemToolsBase = 4800;
    systemPromptBase = 5200;
  }

  const buckets = {
    userMessages: 0,
    agentReplies: 0,
    agentThinking: 0,
    toolCallArgs: 0,
    toolCallOutputs: 0,
    mcpTools: mcpActiveBase,
    mcpInstructions: mcpInstBase,
    systemTools: systemToolsBase,
    systemPrompt: systemPromptBase,
    rulesFiles: rulesBase,
    skillsIndex: skillsBase,
    customAgents: agentsBase,
    systemMessages: 0,
    checkpointBuffer: 0
  };

  const heavyToolCalls = [];
  let cumulativeInputTokens = 0;
  let cumulativeCachedTokens = 0;
  let cumulativeOutputTokens = 0;
  for (const idx of plannerIndices) {
    cumulativeInputTokens += (steps[idx].input_tokens || 0) + (steps[idx].cache_read_tokens || 0);
    cumulativeCachedTokens += steps[idx].cache_read_tokens || 0;
    cumulativeOutputTokens += steps[idx].output_tokens || 0;
  }

  const fixedKeys = ['rulesFiles', 'skillsIndex', 'mcpTools', 'mcpInstructions', 'customAgents', 'systemTools', 'systemPrompt'];
  const fixedBaselineSum = fixedKeys.reduce((acc, k) => acc + buckets[k], 0);
  for (const cp of checkpoints) {
    if (cp.afterTokens == null) {
      cp.afterTokens = fixedBaselineSum + cp.summaryTokens;
      cp.savedTokens = Math.max(0, cp.beforeTokens - cp.afterTokens);
    }
  }

  const lastPlannerIdx = plannerIndices.length ? plannerIndices[plannerIndices.length - 1] : -1;
  const justCompactedPendingPlanner = lastCompactionStepIdx > lastPlannerIdx;

  function attributeStepTokens(st, tok, heavyCtx) {
    if (st.type === 'USER_INPUT') {
      buckets.userMessages += tok;
    } else if (st.source === 'SYSTEM' || st.type === 'SYSTEM_MESSAGE' || st.type === 'CHECKPOINT') {
      buckets.systemMessages += tok;
    } else if (st.type === 'GENERIC') {
      buckets.toolCallOutputs += tok;
      if (heavyCtx && tok > 0) {
        const tc = heavyCtx.calls[heavyCtx.offset.value];
        heavyCtx.offset.value += 1;
        if (tc) {
          heavyToolCalls.push({
            stepIndex: heavyCtx.stepIndex,
            toolName: tc.name || 'tool',
            label: describeToolCallShort(tc),
            tokens: tok
          });
        }
      }
    } else {
      buckets.systemMessages += tok;
    }
  }

  function attributePlannerOutput(st, actualOut, heavyCtx) {
    if (actualOut <= 0) return;
    const thinkEst = typeof st.thinking === 'string' && st.thinking ? estTextTokens(st.thinking) : 0;
    const contentEst = typeof st.content === 'string' && st.content ? estTextTokens(st.content) : 0;
    let argsEst = 0;
    if (Array.isArray(st.tool_calls)) {
      for (const tc of st.tool_calls) {
        argsEst += 12;
        if (tc?.args && typeof tc.args === 'object') {
          try {
            argsEst += estTextTokens(JSON.stringify(tc.args));
          } catch {}
        }
      }
    }
    const totalEst = thinkEst + contentEst + argsEst;
    if (totalEst <= 0) {
      buckets.agentReplies += actualOut;
      return;
    }
    const thinkTok = Math.round((actualOut * thinkEst) / totalEst);
    const argsTok = Math.round((actualOut * argsEst) / totalEst);
    const replyTok = Math.max(0, actualOut - thinkTok - argsTok);
    buckets.agentThinking += thinkTok;
    buckets.toolCallArgs += argsTok;
    buckets.agentReplies += replyTok;
    if (heavyCtx && Array.isArray(st.tool_calls) && argsTok > 0) {
      heavyCtx.calls = st.tool_calls;
      heavyCtx.stepIndex = st.step_index ?? heavyCtx.stepIndex;
    }
  }

  let latestCacheStats = null;

  if (justCompactedPendingPlanner) {
    buckets.checkpointBuffer = lastCheckpointSummaryTokens;
    for (let j = lastCompactionStepIdx + 1; j < steps.length; j++) {
      attributeStepTokens(steps[j], stepTokensSafe(steps[j]), null);
    }
    const livePostCompact = Object.values(buckets).reduce((a, b) => a + b, 0);
    const cpStep = steps[lastCompactionStepIdx];
    turnsHistory.push({
      stepIndex: cpStep.step_index ?? lastCompactionStepIdx,
      promptTokens: livePostCompact,
      uncachedTokens: livePostCompact,
      cachedTokens: 0,
      outputTokens: 0,
      createdAt: cpStep.created_at || null,
      compacted: true
    });
    latestCacheStats = {
      lastPromptTokens: livePostCompact,
      sinceLastCacheTokens: livePostCompact,
      cachedTokens: 0,
      cacheHitRatio: 0,
      lastOutputTokens: 0
    };
  } else if (plannerIndices.length === 0) {
    buckets.userMessages = preFirstUserEst;
    buckets.systemMessages = preFirstSysEst;
  } else {
    const anchorPos = lastCompactionStepIdx >= 0
      ? plannerIndices.findIndex(pIdx => pIdx > lastCompactionStepIdx)
      : 0;
    const anchorStepIdx = plannerIndices[anchorPos];
    const anchorPrompt = (steps[anchorStepIdx].input_tokens || 0) + (steps[anchorStepIdx].cache_read_tokens || 0);

    if (lastCompactionStepIdx < 0) {
      buckets.userMessages = firstUserTokens;
      buckets.systemMessages = firstSysMsgTokens;
    } else {
      if (fixedBaselineSum > anchorPrompt * 0.85) {
        const s = (anchorPrompt * 0.85) / fixedBaselineSum;
        for (const k of fixedKeys) buckets[k] = Math.round(buckets[k] * s);
      }
      const adjustedFixed = fixedKeys.reduce((acc, k) => acc + buckets[k], 0);
      const availablePostFixed = Math.max(0, anchorPrompt - adjustedFixed);

      const postCpSteps = [];
      let postCpEstSum = 0;
      for (let j = lastCompactionStepIdx + 1; j < anchorStepIdx; j++) {
        const est = stepTokensSafe(steps[j]);
        postCpSteps.push({ step: steps[j], est });
        postCpEstSum += est;
      }

      const cpBufWeight = lastCheckpointSummaryTokens > 0
        ? lastCheckpointSummaryTokens
        : Math.max(0, availablePostFixed - postCpEstSum);
      const totalWeight = cpBufWeight + postCpEstSum;
      let allocatedPostCp = 0;

      if (postCpSteps.length > 0 && availablePostFixed > 0) {
        for (const item of postCpSteps) {
          const rawTok = totalWeight <= availablePostFixed
            ? Math.round(item.est)
            : (totalWeight > 0 ? Math.round((availablePostFixed * item.est) / totalWeight) : 0);
          const tok = Math.min(rawTok, Math.max(0, availablePostFixed - allocatedPostCp));
          allocatedPostCp += tok;
          attributeStepTokens(item.step, tok, null);
        }
      }
      buckets.checkpointBuffer = Math.max(0, availablePostFixed - allocatedPostCp);
    }

    for (let k = anchorPos + 1; k < plannerIndices.length; k++) {
      const prevIdx = plannerIndices[k - 1];
      const curIdx = plannerIndices[k];
      const prevStep = steps[prevIdx];
      const curStep = steps[curIdx];
      const prevPrompt = (prevStep.input_tokens || 0) + (prevStep.cache_read_tokens || 0);
      const curPrompt = (curStep.input_tokens || 0) + (curStep.cache_read_tokens || 0);
      const delta = curPrompt - prevPrompt;
      const prevOut = prevStep.output_tokens || 0;

      const intervening = [];
      let estInterveningSum = 0;
      for (let j = prevIdx + 1; j < curIdx; j++) {
        const est = stepTokensSafe(steps[j]);
        intervening.push({ step: steps[j], est });
        estInterveningSum += est;
      }

      let actualPrevOut = 0;
      let actualIntervening = 0;
      if (delta >= prevOut) {
        actualPrevOut = prevOut;
        actualIntervening = delta - prevOut;
      } else if (delta >= 0) {
        actualIntervening = Math.min(delta, estInterveningSum);
        actualPrevOut = Math.max(0, delta - actualIntervening);
      } else {
        // Non-compaction prune (e.g. model switch dropped prior thinking)
        actualIntervening = estInterveningSum;
        let remPrune = estInterveningSum - delta;
        const takeThink = Math.min(buckets.agentThinking, remPrune);
        buckets.agentThinking -= takeThink;
        remPrune -= takeThink;
        if (remPrune > 0) {
          const takeOut = Math.min(buckets.toolCallOutputs, remPrune);
          buckets.toolCallOutputs -= takeOut;
        }
      }

      const heavyCtx = {
        stepIndex: prevStep.step_index ?? prevIdx,
        calls: Array.isArray(prevStep.tool_calls) ? prevStep.tool_calls : [],
        offset: { value: 0 }
      };
      attributePlannerOutput(prevStep, actualPrevOut, heavyCtx);

      if (intervening.length > 0 && actualIntervening > 0) {
        let allocated = 0;
        for (let idx = 0; idx < intervening.length; idx++) {
          const item = intervening[idx];
          const tok = idx === intervening.length - 1
            ? Math.max(0, actualIntervening - allocated)
            : (estInterveningSum > 0 ? Math.round((actualIntervening * item.est) / estInterveningSum) : 0);
          allocated += tok;
          attributeStepTokens(item.step, tok, heavyCtx);
        }
      }
    }

    // Account for latest planner output + trailing steps after lastPlannerIdx
    const lastStep = steps[lastPlannerIdx];
    const lastOut = lastStep.output_tokens || 0;
    const lastPrompt = (lastStep.input_tokens || 0) + (lastStep.cache_read_tokens || 0);
    const trailingHeavyCtx = {
      stepIndex: lastStep.step_index ?? lastPlannerIdx,
      calls: Array.isArray(lastStep.tool_calls) ? lastStep.tool_calls : [],
      offset: { value: 0 }
    };
    attributePlannerOutput(lastStep, lastOut, trailingHeavyCtx);

    let trailingTokens = 0;
    for (let j = lastPlannerIdx + 1; j < steps.length; j++) {
      const tok = stepTokensSafe(steps[j]);
      trailingTokens += tok;
      attributeStepTokens(steps[j], tok, trailingHeavyCtx);
    }

    const exactTarget = lastPrompt + lastOut + trailingTokens;
    reconcileActiveBuckets(buckets, exactTarget);
  }

  const usedTokens = Object.values(buckets).reduce((a, b) => a + b, 0);
  const detected = detectConversationModelAndLimit(appDataDir, cleanId, latestTranscriptModel);
  const modelInfo = resolveModelContextLimit(detected.modelSlug, detected.agyMaxTokenLimit, usedTokens);
  const contextLimit = modelInfo.contextLimit;

  const freeTokens = Math.max(0, contextLimit - usedTokens);
  const rawUsedPct = contextLimit > 0 ? Math.min(100, (usedTokens / contextLimit) * 100) : 0;
  const usedPercent = Number(rawUsedPct.toFixed(1));
  const freePercent = Number(Math.max(0, 100 - usedPercent).toFixed(1));
  const level = usedPercent >= 85 ? 'critical' : (usedPercent >= 65 ? 'warn' : 'normal');

  const latestPlanner = plannerIndices.length ? steps[plannerIndices[plannerIndices.length - 1]] : null;
  const lastInputUncached = latestCacheStats
    ? latestCacheStats.sinceLastCacheTokens
    : (latestPlanner?.input_tokens || 0);
  const lastCacheRead = latestCacheStats
    ? latestCacheStats.cachedTokens
    : (latestPlanner?.cache_read_tokens || 0);
  const lastPromptTotal = latestCacheStats
    ? latestCacheStats.lastPromptTokens
    : (lastInputUncached + lastCacheRead);
  const cacheHitRatio = latestCacheStats
    ? latestCacheStats.cacheHitRatio
    : (lastPromptTotal > 0 ? lastCacheRead / lastPromptTotal : 0);
  const lastOutputTokens = latestCacheStats
    ? latestCacheStats.lastOutputTokens
    : (latestPlanner?.output_tokens || 0);

  heavyToolCalls.sort((a, b) => b.tokens - a.tokens);
  const totalToolCalls = heavyToolCalls.length;
  const topToolCalls = heavyToolCalls.slice(0, 10);

  const toolCallsTotal = buckets.toolCallArgs + buckets.toolCallOutputs;
  const agentResponsesTotal = buckets.agentReplies + buckets.agentThinking;
  const sessionCacheHitRatio = cumulativeInputTokens > 0
    ? Number(((cumulativeCachedTokens / cumulativeInputTokens) * 100).toFixed(1))
    : 0;

  const result = {
    conversationId: cleanId,
    found: true,
    exact: plannerIndices.length > 0 && !justCompactedPendingPlanner,
    model: {
      id: modelInfo.modelId,
      label: modelInfo.modelLabel
    },
    contextLimit,
    modelMaxTokens: modelInfo.modelMaxTokens || contextLimit,
    limitSource: modelInfo.limitSource || 'antigravity-default',
    usedTokens,
    freeTokens,
    usedPercent,
    freePercent,
    level,
    stepCount: steps.length,
    plannerTurnCount: plannerIndices.length,
    lastStepAt: steps.length ? steps[steps.length - 1].created_at || null : null,
    cache: {
      lastPromptTokens: lastPromptTotal,
      sinceLastCacheTokens: lastInputUncached,
      cachedTokens: lastCacheRead,
      cacheHitRatio: Number((cacheHitRatio * 100).toFixed(1)),
      lastOutputTokens,
      cumulativeInputTokens,
      cumulativeCachedTokens,
      sessionCacheHitRatio,
      cumulativeOutputTokens
    },
    compaction: {
      count: checkpoints.length,
      totalSavedTokens: checkpoints.reduce((a, c) => a + c.savedTokens, 0),
      checkpoints
    },
    categories: {
      messages: buckets.userMessages,
      agentResponses: agentResponsesTotal,
      agentReplies: buckets.agentReplies,
      agentThinking: buckets.agentThinking,
      toolCalls: toolCallsTotal,
      toolCallOutputs: buckets.toolCallOutputs,
      toolCallArgs: buckets.toolCallArgs,
      mcpTools: buckets.mcpTools,
      mcpInstructions: buckets.mcpInstructions,
      systemTools: buckets.systemTools,
      systemPrompt: buckets.systemPrompt,
      rulesFiles: buckets.rulesFiles,
      skills: buckets.skillsIndex,
      customAgents: buckets.customAgents,
      systemMessages: buckets.systemMessages,
      checkpointBuffer: buckets.checkpointBuffer,
      freeSpace: freeTokens
    },
    deferred: {
      mcp: customizations.mcpDeferredTokens,
      skills: customizations.deferredSkillsTokens,
      rules: customizations.deferredRulesTokens,
      total:
        customizations.mcpDeferredTokens +
        customizations.deferredSkillsTokens +
        customizations.deferredRulesTokens
    },
    details: {
      totalToolCalls,
      heavyToolCalls: topToolCalls,
      turnsHistory
    }
  };

  if (analysisCache.size > 40) analysisCache.clear();
  analysisCache.set(cacheKey, result);
  return result;
}

/**
 * Scan `<appDataDir>/brain/` for the most recently updated conversation transcript.
 */
export function findLatestConversationId({
  appDataDir,
  home = homedir(),
  env = process.env
} = {}) {
  const resolvedAppData = appDataDir || env.ANTIGRAVITY_APP_DATA_DIR || join(home, '.gemini', 'antigravity');
  const brainRoot = join(resolvedAppData, 'brain');
  let bestId = '';
  let bestMtime = -1;

  for (const entry of safeReaddirWithTypes(brainRoot)) {
    if (!entry.isDirectory()) continue;
    const cid = entry.name;
    if (!isValidConversationId(cid)) continue;
    const logsDir = join(brainRoot, cid, '.system_generated', 'logs');
    const fullStat = statOf(join(logsDir, 'transcript_full.jsonl'));
    const compactStat = statOf(join(logsDir, 'transcript.jsonl'));
    const mtime = Math.max(
      fullStat.isFile ? fullStat.mtime : -1,
      compactStat.isFile ? compactStat.mtime : -1
    );
    if (mtime > bestMtime) {
      bestMtime = mtime;
      bestId = cid;
    }
  }
  return bestId;
}
