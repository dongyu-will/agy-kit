import { isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeConversationContext, findLatestConversationId } from './context-analyzer.mjs';
import { getConversationInfo } from './predictor.mjs';
import { resolveProjectWorkspaceDirs } from './scanner.mjs';

export const CONTEXT_METER_ACTIONS = new Set(['context.inspect']);

function uriToLocalPath(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('file://')) {
    try {
      return fileURLToPath(trimmed);
    } catch {
      return '';
    }
  }
  return isAbsolute(trimmed) ? trimmed : '';
}

/**
 * Create the backend bridge router for Context Meter actions.
 */
export function createContextMeterBridge({
  analyzeContextImpl = analyzeConversationContext,
  findLatestConversationIdImpl = findLatestConversationId,
  getConversationInfoImpl = getConversationInfo,
  resolveProjectWorkspaceDirsImpl = resolveProjectWorkspaceDirs
} = {}) {
  const workspaceCache = new Map();

  async function resolveConversationWorkspaces(conversationId) {
    if (!conversationId) return [];
    const now = Date.now();
    const cached = workspaceCache.get(conversationId);
    if (cached && now - cached.at < 5000) {
      return cached.workspaceDirs;
    }
    let workspaceDirs = [];
    try {
      const info = await getConversationInfoImpl(conversationId);
      if (info?.projectId) {
        workspaceDirs = resolveProjectWorkspaceDirsImpl(info.projectId) || [];
      }
    } catch {
      // Missing LS credentials or unreachable LS must not block local context inspection.
      workspaceDirs = [];
    }
    if (workspaceCache.size >= 32) {
      const oldest = workspaceCache.keys().next().value;
      if (oldest !== undefined) workspaceCache.delete(oldest);
    }
    workspaceCache.set(conversationId, { workspaceDirs, at: now });
    return workspaceDirs;
  }

  async function inspectContext({
    conversationId = '',
    workspaceUris = [],
    force = false,
    fallbackLatest = false
  } = {}) {
    let cid = typeof conversationId === 'string' ? conversationId.trim() : '';
    if (!cid && fallbackLatest) {
      cid = String(findLatestConversationIdImpl() || '').trim();
    }

    const explicitDirs = Array.isArray(workspaceUris)
      ? [...new Set(workspaceUris.map(uriToLocalPath).filter(Boolean))]
      : [];
    const workspaceDirs = explicitDirs.length > 0
      ? explicitDirs
      : await resolveConversationWorkspaces(cid);

    const result = await analyzeContextImpl(cid, { workspaceDirs, force: Boolean(force) });
    return { ok: true, ...result };
  }

  async function handleBridgeAction(action, params = {}) {
    if (action === 'context.inspect') {
      return inspectContext({
        conversationId: params.conversationId,
        workspaceUris: params.workspaceUris,
        force: Boolean(params.force),
        fallbackLatest: Boolean(params.fallbackLatest)
      });
    }

    return { ok: false, error: `Unknown action: ${action}` };
  }

  return {
    handlesAction: action => CONTEXT_METER_ACTIONS.has(action),
    handleBridgeAction,
    inspectContext
  };
}
