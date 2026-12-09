import { basename } from 'node:path';
import { createContextAdvisor } from './context-advisor.mjs';
import { createGuideStore } from './guide-store.mjs';
import { createSkillPredictor, getConversationInfo } from './predictor.mjs';
import { resolveProjectWorkspaceDirs, scanSkills } from './scanner.mjs';
import { createUsageStatsStore } from './usage-stats.mjs';

const SKILL_COPILOT_ACTIONS = new Set([
  'skills.list',
  'usage.stats',
  'predict.status',
  'predict.run',
  'predict.settings.update',
  'guides.generate',
  'context.status',
  'context.evaluate',
  'context.handoff.draft',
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

  async function handleBridgeAction(action, params = {}, meta = {}) {
    const conversationId = typeof params.conversationId === 'string' ? params.conversationId.trim() : '';

    if (action === 'skills.list') {
      const force = Boolean(params.refresh);
      const workspaceDirs = await resolveConversationWorkspaces(conversationId);
      const skills = scanForWorkspaces(workspaceDirs, force);
      const merged = guideStore.mergeWithSkills(skills);
      const items = usageStore.enrichItems(merged.items, { conversationId, force });
      return {
        ok: true,
        scope: {
          conversationId,
          workspaces: workspaceDirs.map(p => ({ path: p, name: basename(p) || p }))
        },
        ...merged,
        items
      };
    }

    if (action === 'usage.stats') {
      const force = Boolean(params.force);
      const workspaceDirs = await resolveConversationWorkspaces(conversationId);
      const skills = scanForWorkspaces(workspaceDirs, force);
      const merged = guideStore.mergeWithSkills(skills);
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
      const workspaceDirs = await resolveConversationWorkspaces(conversationId);
      const workspaces = workspaceDirs.map(p => ({ path: p, name: basename(p) || p }));
      const skills = scanForWorkspaces(workspaceDirs, false);
      const merged = guideStore.mergeWithSkills(skills);
      const status = await predictor.getStatus({ conversationId, workspaces, mergedItems: merged.items });
      return { ok: true, ...status };
    }

    if (action === 'predict.run') {
      const workspaceDirs = await resolveConversationWorkspaces(conversationId);
      const workspaces = workspaceDirs.map(p => ({ path: p, name: basename(p) || p }));
      const skills = scanForWorkspaces(workspaceDirs, false);
      const merged = guideStore.mergeWithSkills(skills);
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

    if (action === 'guides.generate') {
      const workspaceDirs = await resolveConversationWorkspaces(conversationId);
      const skills = scanForWorkspaces(workspaceDirs, false);
      const mergedBefore = guideStore.mergeWithSkills(skills);
      const pendingSkills = mergedBefore.items.filter(
        it => it.enabled && it.triggerMode !== 'auto' && it.copilotRole !== 'background' && it.guideStatus !== 'fresh'
      );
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
        scope: {
          conversationId,
          workspaces: workspaceDirs.map(p => ({ path: p, name: basename(p) || p }))
        },
        ...refreshed,
        items
      };
    }

    if (action === 'context.status') {
      const workspaceDirs = await resolveConversationWorkspaces(conversationId);
      const workspaces = workspaceDirs.map(p => ({ path: p, name: basename(p) || p }));
      const status = await advisor.getStatus({ conversationId, workspaces });
      return { ok: true, ...status };
    }

    if (action === 'context.evaluate') {
      const workspaceDirs = await resolveConversationWorkspaces(conversationId);
      const workspaces = workspaceDirs.map(p => ({ path: p, name: basename(p) || p }));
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

    if (action === 'context.handoff.draft') {
      const workspaceDirs = await resolveConversationWorkspaces(conversationId);
      const workspaces = workspaceDirs.map(p => ({ path: p, name: basename(p) || p }));
      const draft = await advisor.draftHandoff({ conversationId, workspaces });
      return { ok: true, draft };
    }

    if (action === 'context.handoff.create') {
      if (meta && meta.trustedHub === false) {
        return { ok: false, error: '仅允许在受信任的主界面上下文中创建交接会话' };
      }
      if (meta?.clientOrigin && !/^https:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i.test(meta.clientOrigin)) {
        return { ok: false, error: '非本地回环来源禁止创建交接会话' };
      }
      if (!conversationId) {
        return { ok: false, error: '当前未检测到对话 ID，无法创建交接会话' };
      }
      const created = await advisor.createHandoff({
        sourceConversationId: conversationId,
        title: params.title,
        prompt: params.prompt,
        model: params.model,
        expectedProjectId: params.expectedProjectId
      });
      return { ok: true, ...created };
    }

    return { ok: false, error: `Unknown action: ${action}` };
  }

  return {
    handlesAction: action => SKILL_COPILOT_ACTIONS.has(action),
    handleBridgeAction,
    guideStore,
    predictor,
    usageStore,
    contextAdvisor: advisor
  };
}
