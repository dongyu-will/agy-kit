import test from 'node:test';
import assert from 'node:assert/strict';
import { createSpeedStatsBridge } from '../lib/speed-stats-bridge.mjs';

test('createSpeedStatsBridge routes speed.stats, handles fallbackLatest, and rejects unknown actions', async () => {
  const calls = [];
  const bridge = createSpeedStatsBridge({
    speedStatsStore: {
      getStats(opts) {
        calls.push(opts);
        return {
          ok: true,
          ...opts,
          summary: { llmCount: 3 }
        };
      }
    },
    findLatestConversationIdImpl: () => 'latest-conv-999'
  });

  assert.equal(bridge.handlesAction('speed.stats'), true);
  assert.equal(bridge.handlesAction('unknown.action'), false);

  const res1 = await bridge.handleBridgeAction('speed.stats', {
    range: '7d',
    scope: 'all',
    force: true
  });
  assert.equal(res1.ok, true);
  assert.equal(res1.range, '7d');
  assert.equal(res1.scope, 'all');
  assert.equal(res1.force, true);

  const res2 = await bridge.handleBridgeAction('speed.stats', {
    scope: 'current',
    conversationId: '',
    fallbackLatest: true
  });
  assert.equal(res2.ok, true);
  assert.equal(res2.conversationId, 'latest-conv-999');
  assert.equal(calls.at(-1)?.suppressCurrentContextAlert, true);

  const resExplicit = await bridge.handleBridgeAction('speed.stats', {
    scope: 'current',
    conversationId: 'explicit-conv-1',
    fallbackLatest: true
  });
  assert.equal(resExplicit.ok, true);
  assert.equal(calls.at(-1)?.suppressCurrentContextAlert, false);

  const res3 = await bridge.handleBridgeAction('speed.unknown', {});
  assert.equal(res3.ok, false);
  assert.match(res3.error, /Unknown action/);
});
