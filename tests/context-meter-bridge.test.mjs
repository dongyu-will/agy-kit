import test from 'node:test';
import assert from 'node:assert/strict';
import { createContextMeterBridge } from '../lib/context-meter-bridge.mjs';

test('createContextMeterBridge routes context.inspect, rejects unknown actions, and tolerates missing LS', async () => {
  const calls = [];
  const bridge = createContextMeterBridge({
    getConversationInfoImpl: async () => {
      throw new Error('缺少本地服务凭据');
    },
    resolveProjectWorkspaceDirsImpl: () => ['/tmp/ws-unused'],
    analyzeContextImpl: (conversationId, opts) => {
      calls.push({ conversationId, opts });
      if (!conversationId) {
        return { found: false, conversationId: '', reason: 'no_conversation' };
      }
      return {
        found: true,
        conversationId,
        usedTokens: 12000,
        freeTokens: 500000,
        contextLimit: 512000,
        workspaceCount: opts.workspaceDirs.length
      };
    }
  });

  assert.equal(bridge.handlesAction('context.inspect'), true);
  assert.equal(bridge.handlesAction('skills.list'), false);

  const emptyRes = await bridge.handleBridgeAction('context.inspect', { conversationId: '' });
  assert.equal(emptyRes.ok, true);
  assert.equal(emptyRes.found, false);
  assert.equal(emptyRes.reason, 'no_conversation');

  const res = await bridge.handleBridgeAction('context.inspect', {
    conversationId: 'conv-abc-123',
    force: true
  });
  assert.equal(res.ok, true);
  assert.equal(res.found, true);
  assert.equal(res.usedTokens, 12000);
  assert.equal(res.workspaceCount, 0);
  assert.equal(calls[1].opts.force, true);

  const unknown = await bridge.handleBridgeAction('unknown.action', {});
  assert.equal(unknown.ok, false);
  assert.match(unknown.error, /Unknown action/);

  // inspectContext supports fallbackLatest and file:// workspaceUris conversion
  const latestCalls = [];
  const bridgeLatest = createContextMeterBridge({
    findLatestConversationIdImpl: () => 'conv-latest-99',
    getConversationInfoImpl: async () => { throw new Error('offline'); },
    analyzeContextImpl: (conversationId, opts) => {
      latestCalls.push({ conversationId, opts });
      return { found: true, conversationId, workspaceDirs: opts.workspaceDirs };
    }
  });
  const latestRes = await bridgeLatest.inspectContext({
    conversationId: '',
    workspaceUris: ['file:///tmp/ws-one', 'not-a-uri'],
    fallbackLatest: true,
    force: true
  });
  assert.equal(latestRes.ok, true);
  assert.equal(latestRes.conversationId, 'conv-latest-99');
  assert.deepEqual(latestRes.workspaceDirs, ['/tmp/ws-one']);
  assert.equal(latestCalls[0].opts.force, true);
});
