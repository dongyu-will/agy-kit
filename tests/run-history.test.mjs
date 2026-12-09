import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createRunHistoryStore,
  estimateTextTokens,
  normalizeRunUsage
} from '../lib/run-history.mjs';

test('estimateTextTokens and normalizeRunUsage distinguish exact vs estimated usage', () => {
  assert.equal(estimateTextTokens(''), 0);
  assert.ok(estimateTextTokens('你好世界') >= 3);
  assert.ok(estimateTextTokens('hello world') >= 3);

  const exact = normalizeRunUsage(
    { inputTokens: 1200, outputTokens: 180, cachedTokens: 400, thinkingTokens: 50, resolvedModelLabel: 'Gemini 2.5 Flash Lite' },
    { promptText: 'ignored', responseText: 'ignored' }
  );
  assert.deepEqual(exact, {
    inputTokens: 1200,
    outputTokens: 180,
    cachedTokens: 400,
    thinkingTokens: 50,
    totalTokens: 1430,
    resolvedModelLabel: 'Gemini 2.5 Flash Lite',
    usageSource: 'exact'
  });

  const estimated = normalizeRunUsage(null, {
    promptText: '测试预测提示词',
    responseText: '{"stage":"done"}'
  });
  assert.equal(estimated.usageSource, 'estimated');
  assert.ok(estimated.inputTokens > 0);
  assert.ok(estimated.outputTokens > 0);
  assert.equal(estimated.totalTokens, estimated.inputTokens + estimated.outputTokens);
});

test('createRunHistoryStore persists, prunes, filters, aggregates adoption rate, and clears', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-run-history-'));
  try {
    const store = createRunHistoryStore(dir, { maxEntries: 5 });
    const now = Date.parse('2026-12-09T10:00:00.000Z');

    const r1 = store.append({
      kind: 'predict',
      trigger: 'auto',
      status: 'ok',
      at: '2026-12-09T09:50:00.000Z',
      conversationId: 'conv-1',
      conversationTitle: '修复登录页样式',
      channel: 'antigravity',
      model: 'flash_lite',
      durationMs: 1200,
      inputTokens: 1000,
      outputTokens: 100,
      usageSource: 'exact',
      summary: '推荐 界面审查',
      detail: {
        stage: '编码完成',
        predictions: [{ id: 'global:better-ui', name: 'better-ui', displayTitle: '界面审查', confidence: 'high', reason: '刚改完样式' }]
      }
    });

    store.append({
      kind: 'predict',
      trigger: 'manual',
      status: 'ok',
      at: '2026-12-09T09:55:00.000Z',
      conversationId: 'conv-2',
      conversationTitle: '排查构建',
      channel: 'gemini',
      model: 'gemini-2.5-flash-lite',
      durationMs: 800,
      inputTokens: 500,
      outputTokens: 50,
      usageSource: 'estimated',
      summary: '推荐 代码精简',
      detail: {
        predictions: [{ id: 'plugin:pstack-unslop', name: 'pstack-unslop', displayTitle: '代码精简' }]
      }
    });

    store.append({
      kind: 'context_eval',
      trigger: 'auto',
      status: 'ok',
      at: '2026-12-01T08:00:00.000Z',
      conversationId: 'conv-1',
      channel: 'antigravity',
      model: 'flash_lite',
      durationMs: 900,
      inputTokens: 700,
      outputTokens: 80,
      usageSource: 'exact',
      summary: '建议压缩 · 调试日志较多',
      detail: { action: 'compact', reason: '调试日志较多' }
    });

    store.append({
      kind: 'handoff',
      trigger: 'manual',
      status: 'error',
      at: '2026-12-09T09:58:00.000Z',
      conversationId: 'conv-1',
      channel: 'antigravity',
      model: 'flash',
      durationMs: 2100,
      inputTokens: 1200,
      outputTokens: 0,
      usageSource: 'estimated',
      error: '模型超时',
      summary: '交接摘要失败'
    });

    // Adopt r1 explicitly by runId
    const adopted = store.markAdopted({ runId: r1.id, skillId: 'global:better-ui', skillName: '界面审查' });
    assert.equal(adopted.adopted.skillId, 'global:better-ui');

    // Reload from disk via a fresh instance
    const store2 = createRunHistoryStore(dir, { maxEntries: 5 });
    const allRes = store2.query({ scope: 'all', kind: 'all', range: 'all', nowMs: now });
    assert.equal(allRes.totalStored, 4);
    assert.equal(allRes.summary.totalRuns, 4);
    assert.equal(allRes.summary.okRuns, 3);
    assert.equal(allRes.summary.errorRuns, 1);
    assert.equal(allRes.summary.autoRuns, 2);
    assert.equal(allRes.summary.manualRuns, 2);
    assert.equal(allRes.summary.totalTokens, 3630);
    assert.equal(allRes.summary.avgDurationMs, 1250);
    assert.equal(allRes.summary.predictRuns, 2);
    assert.equal(allRes.summary.predictWithHits, 2);
    assert.equal(allRes.summary.predictAdopted, 1);
    assert.equal(allRes.summary.adoptionRate, 50);

    // Filter by current conversation and range
    const curRes = store2.query({ scope: 'current', conversationId: 'conv-1', range: '7d', nowMs: now });
    assert.equal(curRes.summary.totalRuns, 2); // 12-01 is >7d old
    assert.deepEqual(curRes.runs.map(r => r.kind), ['handoff', 'predict']);

    // Adopt by conversationId + skillName fallback (without runId)
    const adopted2 = store2.markAdopted({ conversationId: 'conv-2', skillName: '代码精简' });
    assert.equal(adopted2.adopted.skillName, '代码精简');
    assert.equal(store2.query({ kind: 'predict', nowMs: now }).summary.adoptionRate, 100);

    // MaxEntries pruning keeps newest 5
    store2.append({ kind: 'guides', summary: 'g1', at: '2026-12-09T10:01:00.000Z' });
    store2.append({ kind: 'guides', summary: 'g2', at: '2026-12-09T10:02:00.000Z' });
    assert.equal(store2.query({ nowMs: now }).totalStored, 5);

    store2.clear();
    assert.equal(store2.query({ nowMs: now }).totalStored, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
