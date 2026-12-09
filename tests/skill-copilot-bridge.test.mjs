import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createGuideStore } from '../lib/guide-store.mjs';
import { createSkillCopilotBridge } from '../lib/skill-copilot-bridge.mjs';
import { createUsageStatsStore } from '../lib/usage-stats.mjs';

test('createSkillCopilotBridge routes Skill Copilot actions and rejects unknown actions', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-kit-sc-bridge-'));
  try {
    const guideStore = createGuideStore(dir);
    const usageStore = createUsageStatsStore(dir, { appDataDir: dir });
    const fakePredictor = {
      async getStatus({ conversationId, workspaces }) {
        return { readyForAutoPredict: false, conversationId, workspaces };
      },
      async predict() {
        return { skipped: true, reason: 'not_ready' };
      },
      updateSettings(patch) {
        return { autoPredict: Boolean(patch.autoPredict) };
      },
      async generateGuides() {
        return { generatedCount: 0, remainingPending: 0 };
      }
    };

    const bridge = createSkillCopilotBridge({
      guideStore,
      usageStore,
      predictor: fakePredictor,
      getConversationInfoImpl: async () => ({ projectId: 'proj-1' }),
      resolveProjectWorkspaceDirsImpl: () => ['/tmp/ws-alpha'],
      scanSkillsImpl: () => [
        {
          id: 'workspace:demo',
          name: 'demo',
          description: 'Demo skill',
          source: 'workspace',
          workspaceName: 'ws-alpha',
          pluginName: '',
          enabled: true,
          triggerMode: 'both',
          slashCommand: '/demo',
          category: '开发与代码',
          contentHash: 'h1'
        }
      ]
    });

    assert.equal(bridge.handlesAction('skills.list'), true);
    assert.equal(bridge.handlesAction('usage.stats'), true);
    assert.equal(bridge.handlesAction('predict.status'), true);
    assert.equal(bridge.handlesAction('emulation.status'), false);

    const listRes = await bridge.handleBridgeAction('skills.list', { conversationId: 'conv-1' });
    assert.equal(listRes.ok, true);
    assert.deepEqual(listRes.scope.workspaces, [{ path: '/tmp/ws-alpha', name: 'ws-alpha' }]);
    assert.equal(listRes.items.length, 1);
    assert.equal(listRes.items[0].name, 'demo');

    const statsRes = await bridge.handleBridgeAction('usage.stats', { conversationId: 'conv-1', range: '7d', scope: 'all' });
    assert.equal(statsRes.ok, true);

    const predRes = await bridge.handleBridgeAction('predict.status', { conversationId: 'conv-1' });
    assert.equal(predRes.ok, true);
    assert.equal(predRes.conversationId, 'conv-1');

    const unknownRes = await bridge.handleBridgeAction('emulation.status', {});
    assert.equal(unknownRes.ok, false);
    assert.match(unknownRes.error, /Unknown action/);

    const fakeAdvisor = {
      async getStatus({ conversationId, workspaces }) {
        return { conversationId, workspaces, gate: { shouldAutoEvaluate: true }, cachedAdvice: null };
      },
      async evaluate({ conversationId, auto }) {
        return auto ? { skipped: true, reason: 'gate_not_triggered', gate: { shouldAutoEvaluate: false } } : { action: 'compact', shouldSurface: true };
      },
      async draftHandoff({ conversationId }) {
        return { sourceConversationId: conversationId, title: '续接测试', prompt: '继续测试' };
      }
    };
    const ctxBridge = createSkillCopilotBridge({
      guideStore,
      usageStore,
      predictor: fakePredictor,
      contextAdvisor: fakeAdvisor,
      getConversationInfoImpl: async () => ({ projectId: 'proj-1' }),
      resolveProjectWorkspaceDirsImpl: () => ['/tmp/ws-alpha'],
      scanSkillsImpl: () => []
    });

    assert.equal(ctxBridge.handlesAction('context.status'), true);
    assert.equal(ctxBridge.handlesAction('context.evaluate'), true);
    assert.equal(ctxBridge.handlesAction('context.handoff.draft'), true);
    assert.equal(ctxBridge.handlesAction('context.handoff.create'), false);

    const ctxStatus = await ctxBridge.handleBridgeAction('context.status', { conversationId: 'conv-1' });
    assert.equal(ctxStatus.ok, true);
    assert.equal(ctxStatus.workspaces[0].name, 'ws-alpha');

    const ctxSkip = await ctxBridge.handleBridgeAction('context.evaluate', { conversationId: 'conv-1', auto: true });
    assert.equal(ctxSkip.ok, true);
    assert.equal(ctxSkip.skipped, true);

    const ctxEval = await ctxBridge.handleBridgeAction('context.evaluate', { conversationId: 'conv-1', force: true });
    assert.equal(ctxEval.ok, true);
    assert.equal(ctxEval.advice.action, 'compact');

    const ctxDraft = await ctxBridge.handleBridgeAction('context.handoff.draft', { conversationId: 'conv-1' });
    assert.equal(ctxDraft.ok, true);
    assert.equal(ctxDraft.draft.title, '续接测试');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
