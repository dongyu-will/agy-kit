import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { inferDefaultTaskWeight } from './scanner.mjs';
import { atomicWriteJson, getAppDataDir } from './storage-utils.mjs';

const LEGACY_SKILL_DATA_FILES = ['guides.json', 'predictions.json', 'settings.json', 'usage-stats.json'];

/**
 * Copy legacy agy-skill-guide data files into agy-kit/skill-copilot when absent.
 */
export function migrateLegacySkillData({ home = homedir(), env = process.env, targetDir = '' } = {}) {
  const appDataDir = getAppDataDir({ home, env });
  const legacyDir = join(appDataDir, 'plugin_data', 'agy-skill-guide');
  const resolvedTarget = targetDir || join(appDataDir, 'plugin_data', 'agy-kit', 'skill-copilot');
  if (!existsSync(legacyDir)) return [];

  const copied = [];
  for (const file of LEGACY_SKILL_DATA_FILES) {
    const src = join(legacyDir, file);
    const dst = join(resolvedTarget, file);
    if (!existsSync(src) || existsSync(dst)) continue;
    mkdirSync(resolvedTarget, { recursive: true });
    const content = readFileSync(src);
    const tmpPath = `${dst}.${process.pid}.${Date.now()}.tmp`;
    writeFileSync(tmpPath, content, { mode: 0o600 });
    renameSync(tmpPath, dst);
    copied.push(file);
  }
  return copied;
}

export function defaultDataDir({ home = homedir(), env = process.env } = {}) {
  const targetDir = join(getAppDataDir({ home, env }), 'plugin_data', 'agy-kit', 'skill-copilot');
  try {
    migrateLegacySkillData({ home, env, targetDir });
  } catch {}
  return targetDir;
}

function normalizeStringArray(arr, maxItems = 6) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (const item of arr) {
    const clean = String(item ?? '').trim();
    if (clean) {
      out.push(clean);
      if (out.length >= maxItems) break;
    }
  }
  return out;
}

/**
 * Resolve effective copilotRole ('action' | 'background') combining static triggers,
 * rule enforcement, and persisted Chinese guide classification.
 */
export function resolveCopilotRole(skill, guide) {
  if (skill?.triggerMode === 'manual') return 'action';
  if (skill?.triggerMode === 'auto') return 'background';
  if (skill?.explicitCopilotRole === 'action' || skill?.explicitCopilotRole === 'background') {
    return skill.explicitCopilotRole;
  }
  if (skill?.ruleEnforced || skill?.internalOnly) return 'background';
  if (skill?.copilotRole === 'background') return 'background';
  if (guide?.copilotRole === 'background') return 'background';
  if (guide?.copilotRole === 'action') return 'action';
  return 'action';
}

const VALID_TASK_WEIGHTS = new Set(['light', 'standard', 'heavy']);

/**
 * Resolve effective taskWeight ('light' | 'standard' | 'heavy') from explicit skill metadata,
 * persisted guide card, scanned heuristics, and fallback text heuristics on legacy guide cards.
 */
export function resolveTaskWeight(skill, guide) {
  const explicit = typeof skill?.explicitTaskWeight === 'string'
    ? skill.explicitTaskWeight.trim().toLowerCase()
    : '';
  if (VALID_TASK_WEIGHTS.has(explicit)) return explicit;

  const fromGuide = typeof guide?.taskWeight === 'string'
    ? guide.taskWeight.trim().toLowerCase()
    : '';
  if (VALID_TASK_WEIGHTS.has(fromGuide)) return fromGuide;

  const fromSkill = typeof skill?.taskWeight === 'string'
    ? skill.taskWeight.trim().toLowerCase()
    : '';
  if (fromSkill === 'heavy' || fromSkill === 'light') return fromSkill;

  return inferDefaultTaskWeight({
    name: skill?.name || '',
    description: [skill?.description, guide?.summary, guide?.distinction, guide?.whenNotToUse]
      .filter(Boolean)
      .join(' ')
  });
}

/**
 * Normalize a Chinese skill guide entry before persisting or rendering.
 */
function sanitizeGuideEntry(raw, fallbackHash = '') {
  const input = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const hash = typeof input.hash === 'string' && input.hash.trim()
    ? input.hash.trim()
    : String(fallbackHash || '').trim();
  const rawRole = typeof input.copilotRole === 'string'
    ? input.copilotRole.trim().toLowerCase()
    : '';
  const copilotRole = rawRole === 'action' || rawRole === 'background' ? rawRole : '';
  const rawWeight = typeof input.taskWeight === 'string'
    ? input.taskWeight.trim().toLowerCase()
    : '';
  const taskWeight = VALID_TASK_WEIGHTS.has(rawWeight) ? rawWeight : '';
  return {
    hash,
    title: String(input.title || '').trim(),
    category: String(input.category || '').trim(),
    summary: String(input.summary || '').trim(),
    whenToUse: normalizeStringArray(input.whenToUse, 6),
    whenNotToUse: String(input.whenNotToUse || '').trim(),
    prompts: normalizeStringArray(input.prompts, 6),
    distinction: String(input.distinction || '').trim(),
    ...(copilotRole ? { copilotRole } : {}),
    ...(taskWeight ? { taskWeight } : {}),
    updatedAt: typeof input.updatedAt === 'string' && input.updatedAt.trim()
      ? input.updatedAt.trim()
      : new Date().toISOString()
  };
}

/**
 * Create a persistent store for curated Chinese skill guide cards backed by guides.json.
 */
export function createGuideStore(dataDir = defaultDataDir()) {
  const filePath = join(dataDir, 'guides.json');
  let guides = {};
  let lastMtimeMs = -1;

  const reloadIfChanged = () => {
    if (!existsSync(filePath)) {
      guides = {};
      lastMtimeMs = -1;
      return;
    }
    try {
      const mtimeMs = statSync(filePath).mtimeMs;
      if (mtimeMs === lastMtimeMs) return;
      const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
      const rawMap = parsed?.guides && typeof parsed.guides === 'object' && !Array.isArray(parsed.guides)
        ? parsed.guides
        : {};
      const next = {};
      for (const [id, entry] of Object.entries(rawMap)) {
        if (id && entry && typeof entry === 'object') {
          next[id] = sanitizeGuideEntry(entry);
        }
      }
      guides = next;
      lastMtimeMs = mtimeMs;
    } catch (err) {
      if (err?.code === 'ENOENT') {
        guides = {};
        lastMtimeMs = -1;
      } else {
        console.warn('[agy-kit] failed to reload guides.json:', err?.message || err);
      }
    }
  };

  reloadIfChanged();

  const persist = () => {
    atomicWriteJson(filePath, { version: 1, guides });
    try {
      lastMtimeMs = statSync(filePath).mtimeMs;
    } catch {
      lastMtimeMs = -1;
    }
  };

  return {
    filePath,
    getAll() {
      reloadIfChanged();
      return { ...guides };
    },
    get(skillId) {
      reloadIfChanged();
      return guides[skillId] || null;
    },
    upsertMany(entriesMap) {
      reloadIfChanged();
      if (!entriesMap || typeof entriesMap !== 'object') {
        return { updatedCount: 0, total: Object.keys(guides).length };
      }
      const next = { ...guides };
      let updatedCount = 0;
      const entries = Array.isArray(entriesMap)
        ? entriesMap.map(item => [item?.id, item])
        : Object.entries(entriesMap);

      for (const [id, rawEntry] of entries) {
        if (!id || typeof id !== 'string' || !rawEntry || typeof rawEntry !== 'object') continue;
        const clean = sanitizeGuideEntry(rawEntry);
        if (!clean.title && !clean.summary && clean.whenToUse.length === 0 && clean.prompts.length === 0) {
          continue;
        }
        next[id] = clean;
        updatedCount += 1;
      }
      if (updatedCount > 0) {
        guides = next;
        persist();
      }
      return { updatedCount, total: Object.keys(guides).length };
    },
    remove(skillId) {
      reloadIfChanged();
      if (!skillId || !(skillId in guides)) {
        return { removed: false, total: Object.keys(guides).length };
      }
      const next = { ...guides };
      delete next[skillId];
      guides = next;
      persist();
      return { removed: true, total: Object.keys(guides).length };
    },
    mergeWithSkills(skills) {
      reloadIfChanged();
      const categoryCounts = new Map();
      const stats = {
        total: 0,
        enabled: 0,
        disabled: 0,
        actionEnabled: 0,
        backgroundEnabled: 0,
        fresh: 0,
        stale: 0,
        missing: 0,
        pendingEnabled: 0
      };

      const items = (Array.isArray(skills) ? skills : []).map(skill => {
        const guide = guides[skill.id] || null;
        let guideStatus = 'missing';
        if (guide) {
          guideStatus = guide.hash && guide.hash === skill.contentHash ? 'fresh' : 'stale';
        }
        const copilotRole = resolveCopilotRole(skill, guide);
        const taskWeight = resolveTaskWeight(skill, guide);

        stats.total += 1;
        if (skill.enabled) {
          stats.enabled += 1;
          if (copilotRole === 'background') stats.backgroundEnabled += 1;
          else stats.actionEnabled += 1;
        } else {
          stats.disabled += 1;
        }
        stats[guideStatus] += 1;
        if (skill.enabled && copilotRole === 'action' && guideStatus !== 'fresh') {
          stats.pendingEnabled += 1;
        }

        const displayCategory = guide?.category || skill.category || '其他';
        if (skill.enabled && copilotRole === 'action') {
          categoryCounts.set(displayCategory, (categoryCounts.get(displayCategory) || 0) + 1);
        }

        const fallbackPrompt = skill.slashCommand
          ? `${skill.slashCommand} `
          : `帮我用 ${skill.name} 处理当前任务`;

        return {
          ...skill,
          copilotRole,
          taskWeight,
          guide,
          guideStatus,
          displayTitle: guide?.title || skill.name,
          displayCategory,
          displaySummary: guide?.summary || skill.description || '暂无简介，可查看原文或生成中文说明书。',
          displayWhenToUse: guide?.whenToUse?.length ? guide.whenToUse : [],
          displayWhenNotToUse: guide?.whenNotToUse || '',
          displayPrompts: guide?.prompts?.length ? guide.prompts : [fallbackPrompt],
          displayDistinction: guide?.distinction || ''
        };
      });

      const categories = [...categoryCounts.entries()]
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

      return { items, stats, categories };
    }
  };
}
