import { basename } from 'node:path';
import { requireVerifiedHub } from './cdp-host.mjs';
import { createContextAdvisor } from './context-advisor.mjs';
import { createGuideStore } from './guide-store.mjs';
import { createSkillPredictor, getConversationInfo, isPendingGuideSkill } from './predictor.mjs';
import { EMPTY_HISTORY_SUMMARY } from './run-history.mjs';
import { resolveProjectWorkspaceDirs, scanSkills } from './scanner.mjs';
import { createUsageStatsStore } from './usage-stats.mjs';

const SKILL_COPILOT_ACTIONS = new Set([
  'skills.list',
  'usage.stats',
  'predict.status',
  'predict.run',
  'predict.settings.update',
  'predict.history.list',
  'predict.history.adopt',
  'predict.history.clear',
  'guides.generate',
  'context.status',
  'context.evaluate',
  'context.handoff.create'
]);

export const PRIVILEGED_SKILL_COPILOT_ACTIONS = new Set([
  'predict.run',
  'predict.settings.update',
  'predict.history.adopt',
  'predict.history.clear',
  'guides.generate',
  'context.evaluate',
  'context.handoff.create'
]);

/**
 * Create the backend bridge router for Skill Copilot widget actions.
 */
export function createSkillCopilotBridge({
  guideStore = createGuideStore(),
  predictor = createSkillPredictor(),
  usageStore = createUsageStatsStore(),
  speedStatsStore = null,
  contextAdvisor = null,
  getConversationInfoImpl = getConversationInfo,
  resolveProjectWorkspaceDirsImpl = resolveProjectWorkspaceDirs,
  scanSkillsImpl = scanSkills
} = {}) {
  const advisor = contextAdvisor || createContextAdvisor({ predictor, speedStatsStore });
  const workspaceCache = new Map();
  const skillScanCache = new Map();

  async function resolveConversationWorkspaces(conversationId) {
    if (!conversationId) return [];
    const now = Date.now();
    const cached = workspaceCache.get(conversationId);
    if (cached && now - cached.at < 5000) {
      return cached.workspaceDirs;
    }
    const info = await getConversationInfoImpl(conversationId);
    const workspaceDirs = info?.projectId ? resolveProjectWorkspaceDirsImpl(info.projectId) : [];
    if (workspaceCache.size >= 32) {
      const oldest = workspaceCache.keys().next().value;
      if (oldest !== undefined) workspaceCache.delete(oldest);
    }
    workspaceCache.set(conversationId, { workspaceDirs, at: now });
    return workspaceDirs;
  }

  function scanForWorkspaces(workspaceDirs, force = false) {
    const key = workspaceDirs.join('\0');
    const now = Date.now();
    const cached = skillScanCache.get(key);
    if (!force && cached && now - cached.at < 2000) {
      return cached.skills;
    }
    const skills = scanSkillsImpl({ workspaceDirs, includeDisabled: false });
    if (skillScanCache.size >= 16) {
      const oldest = skillScanCache.keys().next().value;
      if (oldest !== undefined) skillScanCache.delete(oldest);
    }
    skillScanCache.set(key, { skills, at: now });
    return skills;
  }

  async function resolveScope(conversationId, { scan = false, force = false } = {}) {
    const workspaceDirs = await resolveConversationWorkspaces(conversationId);
    const workspaces = workspaceDirs.map(p => ({ path: p, name: basename(p) || p }));
    if (!scan) {
      return { conversationId, workspaces, skills: null, merged: null };
    }
    const skills = scanForWorkspaces(workspaceDirs, force);
    const merged = guideStore.mergeWithSkills(skills);
    return { conversationId, workspaces, skills, merged };
  }

  async function handleBridgeAction(action, params = {}, meta = {}) {
    const conversationId = typeof params.conversationId === 'string' ? params.conversationId.trim() : '';

    if (PRIVILEGED_SKILL_COPILOT_ACTIONS.has(action)) {
      const auth = await requireVerifiedHub(
        meta,
        action === 'context.handoff.create'
          ? {
              untrustedError: '仅允许在受信任的主界面上下文中创建交接会话',
              originError: '非本地回环来源禁止创建交接会话'
            }
          : undefined
      );
      if (!auth.ok) return auth;
    }

    if (action === 'skills.list') {
      const force = Boolean(params.refresh);
      const { workspaces, merged } = await resolveScope(conversationId, { scan: true, force });
      const items = usageStore.enrichItems(merged.items, { conversationId, force });
      return {
        ok: true,
        scope: { conversationId, workspaces },
        ...merged,
        items
      };
    }

    if (action === 'usage.stats') {
      const force = Boolean(params.force);
      const { merged } = await resolveScope(conversationId, { scan: true, force });
      const stats = usageStore.getStats({
        skills: merged.items,
        conversationId,
        range: params.range || 'all',
        scope: params.scope || 'all',
        force
      });
      return { ok: true, ...stats };
    }

    if (action === 'predict.status') {
      const { workspaces, merged } = await resolveScope(conversationId, { scan: true });
      const status = await predictor.getStatus({ conversationId, workspaces, mergedItems: merged.items });
      return { ok: true, ...status };
    }

    if (action === 'predict.run') {
      const { workspaces, merged } = await resolveScope(conversationId, { scan: true });
      const prediction = await predictor.predict({
        conversationId,
        workspaces,
        mergedItems: merged.items,
        force: Boolean(params.force),
        auto: Boolean(params.auto)
      });
      if (prediction?.skipped) {
        return { ok: true, skipped: true, reason: prediction.reason || 'not_ready' };
      }
      return { ok: true, prediction };
    }

    if (action === 'predict.settings.update') {
      const settings = predictor.updateSettings(params.patch || {});
      return { ok: true, settings };
    }

    if (action === 'predict.history.list') {
      const store = predictor?.runHistoryStore;
      if (!store || typeof store.query !== 'function') {
        return {
          ok: true,
          summary: {
            ...EMPTY_HISTORY_SUMMARY,
            byKind: { ...EMPTY_HISTORY_SUMMARY.byKind }
          },
          runs: [],
          totalMatched: 0,
          totalStored: 0
        };
      }
      const result = store.query({
        scope: params.scope || 'all',
        conversationId,
        kind: params.kind || 'all',
        range: params.range || 'all',
        limit: Number(params.limit) || 60
      });
      return { ok: true, ...result };
    }

    if (action === 'predict.history.adopt') {
      const store = predictor?.runHistoryStore;
      const updated = store?.markAdopted?.({
        runId: typeof params.runId === 'string' ? params.runId.trim() : '',
        conversationId,
        skillId: typeof params.skillId === 'string' ? params.skillId.trim() : '',
        skillName: typeof params.skillName === 'string' ? params.skillName.trim() : ''
      }) || null;
      return { ok: true, adopted: Boolean(updated) };
    }

    if (action === 'predict.history.clear') {
      const store = predictor?.runHistoryStore;
      store?.clear?.();
      return { ok: true };
    }

    if (action === 'guides.generate') {
      const { workspaces, skills, merged } = await resolveScope(conversationId, { scan: true });
      const pendingSkills = merged.items.filter(isPendingGuideSkill);
      const genResult = await predictor.generateGuides({
        pendingSkills,
        guideStore,
        limit: Number(params.limit) || 12
      });
      const refreshed = guideStore.mergeWithSkills(skills);
      const items = usageStore.enrichItems(refreshed.items, { conversationId, force: false });
      return {
        ok: true,
        ...genResult,
        scope: { conversationId, workspaces },
        ...refreshed,
        items
      };
    }

    if (action === 'context.status') {
      const { workspaces } = await resolveScope(conversationId);
      const status = await advisor.getStatus({ conversationId, workspaces });
      return { ok: true, ...status };
    }

    if (action === 'context.evaluate') {
      const { workspaces } = await resolveScope(conversationId);
      const result = await advisor.evaluate({
        conversationId,
        workspaces,
        force: Boolean(params.force),
        auto: Boolean(params.auto)
      });
      if (result?.skipped) {
        return {
          ok: true,
          skipped: true,
          reason: result.reason || 'not_ready',
          gate: result.gate || null
        };
      }
      return { ok: true, advice: result };
    }

    if (action === 'context.handoff.create') {
      if (!conversationId) {
        return { ok: false, error: '当前未检测到对话 ID，无法创建交接会话' };
      }
      const { workspaces } = await resolveScope(conversationId);
      const created = await advisor.createHandoff({
        conversationId,
        workspaces,
        model: typeof params.model === 'string' ? params.model.trim() : ''
      });
      return { ok: true, ...created };
    }

    return { ok: false, error: `Unknown action: ${action}` };
  }

  return {
    handlesAction: action => SKILL_COPILOT_ACTIONS.has(action),
    handleBridgeAction
  };
}
