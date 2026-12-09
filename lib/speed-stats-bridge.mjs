import { findLatestConversationId } from './conversation-utils.mjs';
import { createSpeedStatsStore } from './speed-stats.mjs';

const SPEED_STATS_ACTIONS = new Set(['speed.stats']);

/**
 * Create the backend bridge router for Runtime Speed Statistics actions.
 */
export function createSpeedStatsBridge({
  speedStatsStore = createSpeedStatsStore(),
  findLatestConversationIdImpl = findLatestConversationId
} = {}) {
  async function getStats({
    range = 'today',
    scope = 'all',
    conversationId = '',
    force = false,
    fallbackLatest = false
  } = {}) {
    let cid = typeof conversationId === 'string' ? conversationId.trim() : '';
    let usedFallback = false;
    if (scope === 'current' && !cid && fallbackLatest) {
      cid = String(findLatestConversationIdImpl() || '').trim();
      usedFallback = Boolean(cid);
    }
    return speedStatsStore.getStats({
      range,
      scope,
      conversationId: cid,
      force: Boolean(force),
      suppressCurrentContextAlert: usedFallback
    });
  }

  async function handleBridgeAction(action, params = {}) {
    if (action === 'speed.stats') {
      return getStats({
        range: params.range,
        scope: params.scope,
        conversationId: params.conversationId,
        force: Boolean(params.force),
        fallbackLatest: Boolean(params.fallbackLatest)
      });
    }
    return { ok: false, error: `Unknown action: ${action}` };
  }

  return {
    handlesAction: action => SPEED_STATS_ACTIONS.has(action),
    handleBridgeAction,
    getStats,
    speedStatsStore
  };
}
