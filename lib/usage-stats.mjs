import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { defaultDataDir } from './guide-store.mjs';

const VALID_CONV_ID = /^[A-Za-z0-9._-]+$/;
const READ_TOOL_NAMES = new Set(['read_file', 'view_file', 'view_file_outline', 'view_code_item']);
const PATH_ARG_KEYS = ['Path', 'TargetFile', 'AbsolutePath', 'FilePath'];
const DEDUP_WINDOW_MS = 120 * 1000;

function atomicWriteJson(filePath, data) {
  mkdirSync(dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmpPath, `${JSON.stringify(data, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  renameSync(tmpPath, filePath);
}

function getAppDataDir({ home = homedir(), env = process.env } = {}) {
  return env.ANTIGRAVITY_APP_DATA_DIR || join(home, '.gemini', 'antigravity');
}

function unwrapArgValue(val) {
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

function extractUserRequestBody(raw) {
  const text = String(raw || '');
  const openTag = '<USER_REQUEST>';
  const closeTag = '</USER_REQUEST>';
  const startIdx = text.indexOf(openTag);
  let body = '';
  if (startIdx !== -1) {
    const endIdx = text.lastIndexOf(closeTag);
    body = endIdx > startIdx
      ? text.slice(startIdx + openTag.length, endIdx)
      : text.slice(startIdx + openTag.length);
  } else {
    body = text
      .replace(/<SYSTEM_MESSAGE>[\s\S]*?<\/SYSTEM_MESSAGE>/g, '')
      .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/g, '')
      .replace(/<USER_SETTINGS_CHANGE>[\s\S]*?<\/USER_SETTINGS_CHANGE>/g, '');
  }
  return body.replace(/\s+/g, ' ').trim();
}

function normalizeLookupKey(str) {
  return String(str || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function normalizeFsPath(p) {
  return String(p || '').trim().replace(/\\/g, '/');
}

function extractSkillDirName(filePath) {
  const clean = normalizeFsPath(filePath);
  const dir = basename(dirname(clean));
  return dir || basename(clean);
}

function isValidSkillMdPath(cleanPath) {
  const norm = normalizeFsPath(cleanPath);
  if (!norm.endsWith('/SKILL.md') || norm.length <= '/SKILL.md'.length) {
    return false;
  }
  const dirName = extractSkillDirName(norm);
  if (!dirName || dirName === '.' || dirName === '..' || dirName === 'SKILL.md') {
    return false;
  }
  return true;
}

function isInstalledSkillRootPath(normPath) {
  return /(?:^|\/)(?:\.gemini\/(?:config|antigravity)\/(?:builtin\/)?(?:plugins\/[^/]+\/)?skills|\.agents?\/skills|\.claude\/skills)\/[^/]+\/SKILL\.md$/i.test(normPath);
}

/**
 * Parse one conversation's transcript.jsonl for SKILL.md reads and /slash commands.
 */
export function extractConversationUsageEvents(transcriptPath) {
  if (!transcriptPath || !existsSync(transcriptPath)) return [];

  let fallbackAt = '';
  let raw = '';
  try {
    const st = statSync(transcriptPath);
    fallbackAt = new Date(st.mtimeMs || Date.now()).toISOString();
    raw = readFileSync(transcriptPath, 'utf8');
  } catch {
    return [];
  }

  const events = [];
  for (const line of raw.split('\n')) {
    if (!line || (!line.includes('SKILL.md') && !line.includes('"USER_INPUT"'))) {
      continue;
    }
    let obj;
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }

    const at = typeof obj?.created_at === 'string' && obj.created_at.trim()
      ? obj.created_at.trim()
      : fallbackAt;

    if (obj?.type === 'USER_INPUT') {
      const body = extractUserRequestBody(obj.content);
      if (!body || !body.includes('/')) continue;
      for (const m of body.matchAll(/(?:^|[\s\u4e00-\u9fff(（【「『:：,，;；])\/([a-zA-Z0-9][a-zA-Z0-9_-]{1,63}(?:\.[0-9]+)*)(?![/\w?#=-]|\.[a-zA-Z])/g)) {
        events.push({
          kind: 'slash',
          slashName: m[1],
          at
        });
      }
      continue;
    }

    if (obj?.type === 'PLANNER_RESPONSE' && Array.isArray(obj.tool_calls)) {
      const seenPathsInTurn = new Set();
      for (const tc of obj.tool_calls) {
        const toolName = String(tc?.name || '');
        if (!READ_TOOL_NAMES.has(toolName)) continue;
        const args = tc?.args && typeof tc.args === 'object' ? tc.args : {};
        for (const key of PATH_ARG_KEYS) {
          const val = unwrapArgValue(args[key]);
          if (typeof val !== 'string') continue;
          const cleanPath = val.trim();
          if (!isValidSkillMdPath(cleanPath)) continue;
          const normPath = normalizeFsPath(cleanPath);
          if (seenPathsInTurn.has(normPath)) continue;
          seenPathsInTurn.add(normPath);
          events.push({
            kind: 'read',
            filePath: cleanPath,
            at
          });
        }
      }
    }
  }

  return events;
}

/**
 * Create an incremental Skill usage store cached under dataDir/usage-stats.json.
 */
export function createUsageStatsStore(
  dataDir = defaultDataDir(),
  { appDataDir = '', env = process.env, home = homedir() } = {}
) {
  const filePath = join(dataDir, 'usage-stats.json');
  const resolvedAppDataDir = appDataDir || getAppDataDir({ home, env });
  const brainDir = join(resolvedAppDataDir, 'brain');
  const realpathCache = new Map();

  let cache = { version: 1, conversations: {} };
  try {
    if (existsSync(filePath)) {
      const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
      if (parsed && typeof parsed === 'object' && parsed.conversations && typeof parsed.conversations === 'object') {
        cache = { version: 1, conversations: { ...parsed.conversations } };
      }
    }
  } catch {}

  let lastRefreshAt = 0;

  const safeRealpath = p => {
    if (!p) return '';
    if (realpathCache.has(p)) return realpathCache.get(p);
    let resolved = p;
    try {
      if (existsSync(p)) resolved = realpathSync(p);
    } catch {}
    if (realpathCache.size >= 512) realpathCache.clear();
    realpathCache.set(p, resolved);
    return resolved;
  };

  const refresh = (force = false) => {
    const now = Date.now();
    if (!force && lastRefreshAt > 0 && now - lastRefreshAt < 5000) {
      return;
    }
    lastRefreshAt = now;

    if (!existsSync(brainDir)) {
      if (Object.keys(cache.conversations).length > 0) {
        cache.conversations = {};
        try {
          atomicWriteJson(filePath, cache);
        } catch {}
      }
      return;
    }

    let entries;
    try {
      entries = readdirSync(brainDir, { withFileTypes: true });
    } catch {
      return;
    }

    let dirty = false;
    const seenIds = new Set();

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const cid = entry.name;
      if (!VALID_CONV_ID.test(cid)) continue;
      const transcriptPath = join(brainDir, cid, '.system_generated', 'logs', 'transcript.jsonl');
      if (!existsSync(transcriptPath)) continue;
      seenIds.add(cid);

      let st;
      try {
        st = statSync(transcriptPath);
      } catch {
        continue;
      }
      const prev = cache.conversations[cid];
      if (prev && prev.mtimeMs === st.mtimeMs && prev.size === st.size && Array.isArray(prev.events)) {
        continue;
      }

      const events = extractConversationUsageEvents(transcriptPath);
      cache.conversations[cid] = {
        mtimeMs: st.mtimeMs,
        size: st.size,
        events
      };
      dirty = true;
    }

    for (const existingCid of Object.keys(cache.conversations)) {
      if (!seenIds.has(existingCid)) {
        delete cache.conversations[existingCid];
        dirty = true;
      }
    }

    if (dirty) {
      try {
        atomicWriteJson(filePath, cache);
      } catch {}
    }
  };

  const buildLookups = skills => {
    const byPath = new Map();
    const byExactSlash = new Map();
    const byNormalizedSlash = new Map();
    const byExactName = new Map();

    for (const skill of skills) {
      if (!skill) continue;
      if (skill.filePath) {
        const normPath = normalizeFsPath(skill.filePath);
        if (normPath && !byPath.has(normPath)) byPath.set(normPath, skill);
        const rp = normalizeFsPath(safeRealpath(skill.filePath));
        if (rp && !byPath.has(rp)) byPath.set(rp, skill);
      }
      const rawName = String(skill.name || '').trim().toLowerCase();
      if (rawName && !byExactName.has(rawName)) {
        byExactName.set(rawName, skill);
      }
      const rawSlash = String(skill.slashCommand || '').replace(/^\//, '').trim();
      if (rawSlash) {
        const lower = rawSlash.toLowerCase();
        if (!byExactSlash.has(lower)) byExactSlash.set(lower, skill);
        const norm = normalizeLookupKey(rawSlash);
        if (norm && !byNormalizedSlash.has(norm)) byNormalizedSlash.set(norm, skill);
      }
    }

    return { byPath, byExactSlash, byNormalizedSlash, byExactName };
  };

  const getStats = ({
    skills = [],
    conversationId = '',
    range = 'all',
    scope = 'all',
    force = false
  } = {}) => {
    refresh(force);

    const normalizedRange = range === '7d' || range === '30d' ? range : 'all';
    const normalizedScope = scope === 'current' ? 'current' : 'all';
    const cleanCid = typeof conversationId === 'string' ? conversationId.trim() : '';

    const now = Date.now();
    const cutoffMs = normalizedRange === '7d'
      ? now - 7 * 86400 * 1000
      : (normalizedRange === '30d' ? now - 30 * 86400 * 1000 : 0);

    const { byPath, byExactSlash, byNormalizedSlash, byExactName } = buildLookups(skills);
    const dedupedEvents = [];

    const convIds = normalizedScope === 'current'
      ? (cleanCid && cache.conversations[cleanCid] ? [cleanCid] : [])
      : Object.keys(cache.conversations);

    for (const cid of convIds) {
      const conv = cache.conversations[cid];
      if (!conv || !Array.isArray(conv.events) || conv.events.length === 0) continue;

      const parsedEvents = [];
      for (const ev of conv.events) {
        if (!ev || typeof ev !== 'object') continue;
        const ts = Date.parse(ev.at || '') || 0;
        if (cutoffMs > 0 && ts < cutoffMs) continue;
        parsedEvents.push({ ...ev, ts });
      }
      parsedEvents.sort((a, b) => a.ts - b.ts);

      const lastByKey = new Map();
      for (const ev of parsedEvents) {
        let matched = null;
        let key = '';
        let fallbackName = '';

        if (ev.kind === 'read' && ev.filePath) {
          const normEvPath = normalizeFsPath(ev.filePath);
          const normRealPath = normalizeFsPath(safeRealpath(ev.filePath));
          matched = byPath.get(normEvPath) || byPath.get(normRealPath) || null;
          if (!matched && isInstalledSkillRootPath(normEvPath)) {
            matched = byExactName.get(extractSkillDirName(normEvPath).toLowerCase()) || null;
          }
          if (matched) {
            key = `id:${matched.id}`;
          } else {
            if (!isValidSkillMdPath(ev.filePath)) continue;
            fallbackName = extractSkillDirName(ev.filePath);
            key = `path:${normEvPath.toLowerCase()}`;
          }
        } else if (ev.kind === 'slash' && ev.slashName) {
          const lower = String(ev.slashName).toLowerCase();
          matched = byExactSlash.get(lower) || byNormalizedSlash.get(normalizeLookupKey(ev.slashName)) || null;
          if (!matched) continue;
          key = `id:${matched.id}`;
        } else {
          continue;
        }

        const prev = lastByKey.get(key);
        if (prev && Math.abs(ev.ts - prev.ts) <= DEDUP_WINDOW_MS) {
          if (prev.rec.kind !== ev.kind) {
            prev.rec.kind = 'both';
          }
          continue;
        }

        const rec = {
          key,
          skillId: matched ? matched.id : '',
          name: matched ? matched.name : fallbackName,
          displayTitle: matched ? (matched.displayTitle || matched.name) : fallbackName,
          slashCommand: matched ? (matched.slashCommand || '') : `/${fallbackName}`,
          source: matched ? matched.source : 'other',
          inCurrentScope: Boolean(matched),
          conversationId: cid,
          at: ev.at || new Date(ev.ts).toISOString(),
          ts: ev.ts,
          kind: ev.kind,
          isCurrentConversation: Boolean(cleanCid && cid === cleanCid)
        };
        lastByKey.set(key, { ts: ev.ts, rec });
        dedupedEvents.push(rec);
      }
    }

    const aggMap = new Map();
    const usedConvSet = new Set();

    for (const rec of dedupedEvents) {
      usedConvSet.add(rec.conversationId);
      let agg = aggMap.get(rec.key);
      if (!agg) {
        agg = {
          key: rec.key,
          skillId: rec.skillId,
          name: rec.name,
          displayTitle: rec.displayTitle,
          slashCommand: rec.slashCommand,
          source: rec.source,
          inCurrentScope: rec.inCurrentScope,
          count: 0,
          convSet: new Set(),
          lastUsedAt: rec.at,
          lastTs: rec.ts,
          currentConvCount: 0
        };
        aggMap.set(rec.key, agg);
      }
      agg.count += 1;
      agg.convSet.add(rec.conversationId);
      if (rec.isCurrentConversation) agg.currentConvCount += 1;
      if (rec.ts >= agg.lastTs) {
        agg.lastTs = rec.ts;
        agg.lastUsedAt = rec.at;
      }
    }

    const ranking = [...aggMap.values()]
      .sort((a, b) => (b.count - a.count) || (b.lastTs - a.lastTs))
      .map(agg => ({
        key: agg.key,
        skillId: agg.skillId,
        name: agg.name,
        displayTitle: agg.displayTitle,
        slashCommand: agg.slashCommand,
        source: agg.source,
        inCurrentScope: agg.inCurrentScope,
        count: agg.count,
        conversationCount: agg.convSet.size,
        lastUsedAt: agg.lastUsedAt,
        currentConvCount: agg.currentConvCount
      }));

    const bySkill = Object.create(null);
    for (const item of ranking) {
      if (item.skillId) {
        bySkill[item.skillId] = {
          count: item.count,
          conversationCount: item.conversationCount,
          lastUsedAt: item.lastUsedAt,
          currentConvCount: item.currentConvCount
        };
      }
    }

    const recent = dedupedEvents
      .slice()
      .sort((a, b) => b.ts - a.ts)
      .slice(0, 30)
      .map(({ ts: _ts, key: _key, ...rest }) => rest);

    const unused = [];
    for (const skill of skills) {
      if (!skill || skill.enabled === false) continue;
      if (!Object.hasOwn(bySkill, skill.id)) {
        unused.push({
          id: skill.id,
          name: skill.name,
          displayTitle: skill.displayTitle || skill.name,
          slashCommand: skill.slashCommand || '',
          source: skill.source,
          displayCategory: skill.displayCategory || ''
        });
      }
    }

    return {
      summary: {
        totalUses: dedupedEvents.length,
        uniqueSkills: ranking.length,
        totalConversations: usedConvSet.size,
        unusedCount: unused.length,
        scannedConversations: Object.keys(cache.conversations).length,
        range: normalizedRange,
        scope: normalizedScope
      },
      bySkill,
      ranking,
      recent,
      unused
    };
  };

  const enrichItems = (items = [], { conversationId = '', force = false } = {}) => {
    const stats = getStats({
      skills: items,
      conversationId,
      range: 'all',
      scope: 'all',
      force
    });
    return items.map(item => {
      const hit = Object.hasOwn(stats.bySkill, item.id) ? stats.bySkill[item.id] : null;
      return {
        ...item,
        usageCount: hit ? hit.count : 0,
        usageConversations: hit ? hit.conversationCount : 0,
        lastUsedAt: hit ? hit.lastUsedAt : '',
        currentConvUses: hit ? hit.currentConvCount : 0
      };
    });
  };

  return {
    filePath,
    refresh,
    getStats,
    enrichItems
  };
}
