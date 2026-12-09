import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildContextEvaluationPrompt,
  buildHandoffDraftPrompt,
  CONTEXT_CRITICAL_TOKENS_THRESHOLD,
  CONTEXT_EVAL_TOKENS_THRESHOLD,
  CONTEXT_EVAL_TURNS_THRESHOLD,
  createContextAdviceCacheStore,
  createContextAdvisor,
  evaluateContextGate,
  parseContextEvaluationResponse,
  parseHandoffDraftResponse,
  resolveModelContextProfile
} from '../lib/context-advisor.mjs';

function makeTranscriptLines(turns = 1, { compactAtTurn = -1, errorCount = 0 } = {}) {
  const lines = [];
  let step = 0;
  for (let i = 0; i < turns; i += 1) {
    const isCompact = i === compactAtTurn;
    lines.push(JSON.stringify({
      step_index: step++,
      type: 'USER_INPUT',
      content: isCompact
        ? '<USER_REQUEST>\n/compact 保留核心上下文\n</USER_REQUEST>'
        : `<USER_REQUEST>\n第 ${i + 1} 轮需求：实现并验证上下文顾问模块\n</USER_REQUEST>`
    }));
    lines.push(JSON.stringify({
      step_index: step++,
      type: 'PLANNER_RESPONSE',
      content: '',
      tool_calls: [
        { name: 'edit_file', args: { Path: '/tmp/ws/lib/context-advisor.mjs' } },
        { name: 'run_command', args: { CommandLine: 'npm test', toolSummary: 'Run unit tests' } }
      ]
    }));
    lines.push(JSON.stringify({
      step_index: step++,
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      content: `已完成第 ${i + 1} 轮改动并通过测试。`
    }));
  }
  for (let e = 0; e < errorCount; e += 1) {
    lines.push(JSON.stringify({
      step_index: step++,
      type: 'GENERIC',
      status: 'ERROR',
      content: `Tool error #${e + 1}`
    }));
  }
  return `${lines.join('\n')}\n`;
}

test('evaluateContextGate checks triggers, post-compact grace window, cooldown, and critical threshold bypass', () => {
  const baseDigest = {
    exists: true,
    signature: '10:15:1000',
    userTurnCount: 4,
    turnsSinceLastCompact: 4,
    hasCompacted: false,
    recentErrorCount: 0,
    userMessages: ['实现功能'],
    assistantReplies: ['已完成']
  };

  // Below all thresholds -> no trigger
  const idleGate = evaluateContextGate({
    digest: baseDigest,
    metrics: { latestPromptTokens: 45000, medianTtftMs: 1200, cacheHitRatio: 88, llmCount: 5, errorCount: 0, status: 'fast' }
  });
  assert.equal(idleGate.shouldAutoEvaluate, false);
  assert.deepEqual(idleGate.triggers, []);

  // Lifetime errorCount / degraded status without recent errors or slow TTFT does not trigger
  const staleDegradedGate = evaluateContextGate({
    digest: { ...baseDigest, recentErrorCount: 0 },
    metrics: { latestPromptTokens: 45000, medianTtftMs: 1200, effectiveTps: 60, medianLatencyMs: 5000, errorCount: 5, status: 'degraded' }
  });
  assert.equal(staleDegradedGate.shouldAutoEvaluate, false);
  assert.deepEqual(staleDegradedGate.triggers, []);

  // Lifetime errorCount alone does not trigger error_loop; measured 0% cache hit rate does trigger low_cache
  const zeroCacheGate = evaluateContextGate({
    digest: { ...baseDigest, recentErrorCount: 0 },
    metrics: { latestPromptTokens: 90000, cacheHitRatio: 0, llmCount: 5, errorCount: 5, status: 'normal' }
  });
  assert.equal(zeroCacheGate.shouldAutoEvaluate, true);
  assert.deepEqual(zeroCacheGate.triggers, ['low_cache']);

  // Heavy tokens + slow TTFT + low cache + recent error loop
  const heavyGate = evaluateContextGate({
    digest: { ...baseDigest, userTurnCount: CONTEXT_EVAL_TURNS_THRESHOLD, turnsSinceLastCompact: CONTEXT_EVAL_TURNS_THRESHOLD, recentErrorCount: 4 },
    metrics: {
      latestPromptTokens: CONTEXT_EVAL_TOKENS_THRESHOLD + 25000,
      medianTtftMs: 9200,
      cacheHitRatio: 25,
      llmCount: 6,
      errorCount: 3,
      status: 'degraded'
    }
  });
  assert.equal(heavyGate.shouldAutoEvaluate, true);
  assert.deepEqual(heavyGate.triggers, [
    'high_tokens',
    'many_turns',
    'slow_ttft',
    'low_cache',
    'error_loop',
    'speed_degraded'
  ]);

  // Post-compact grace window suppresses auto eval when tokens < 120k and < 3 turns since compact
  const compactedGate = evaluateContextGate({
    digest: { ...baseDigest, hasCompacted: true, turnsSinceLastCompact: 2, userTurnCount: 15, recentErrorCount: 4 },
    metrics: { latestPromptTokens: 60000, errorCount: 4, llmCount: 6, status: 'degraded' }
  });
  assert.equal(compactedGate.shouldAutoEvaluate, false);

  // Cooldown: identical signature skipped
  const sameSigGate = evaluateContextGate({
    digest: baseDigest,
    metrics: { latestPromptTokens: 150000 },
    lastEvaluated: { transcriptSignature: '10:15:1000', userTurnCount: 4, promptTokens: 150000 }
  });
  assert.equal(sameSigGate.shouldAutoEvaluate, false);

  // Cooldown: small delta (<2 turns and <40k tokens) skipped
  const coolGate = evaluateContextGate({
    digest: { ...baseDigest, signature: '12:18:2000', userTurnCount: 5 },
    metrics: { latestPromptTokens: 165000 },
    lastEvaluated: { transcriptSignature: '10:15:1000', userTurnCount: 4, promptTokens: 150000 }
  });
  assert.equal(coolGate.shouldAutoEvaluate, false);

  // Cooldown bypassed when crossing critical threshold (260k)
  const criticalGate = evaluateContextGate({
    digest: { ...baseDigest, signature: '13:20:3000', userTurnCount: 5 },
    metrics: { latestPromptTokens: CONTEXT_CRITICAL_TOKENS_THRESHOLD + 5000 },
    lastEvaluated: { transcriptSignature: '10:15:1000', userTurnCount: 4, promptTokens: 230000 }
  });
  assert.equal(criticalGate.shouldAutoEvaluate, true);
});

test('resolveModelContextProfile & evaluateContextGate calibrate thresholds by Flash/Pro tier, noise, images, and repeated compactions', () => {
  assert.equal(resolveModelContextProfile('gemini-2.5-flash-lite').tier, 'flash');
  assert.equal(resolveModelContextProfile('gemini-3-flash-preview').tier, 'flash');
  assert.equal(resolveModelContextProfile('').tier, 'flash');
  assert.equal(resolveModelContextProfile('gemini-4-neon-high').tier, 'pro');
  assert.equal(resolveModelContextProfile('claude-opus-4-6').tier, 'pro');
  assert.equal(resolveModelContextProfile('gemini-3.1-pro').tier, 'pro');

  const baseDigest = {
    exists: true,
    signature: '20:30:5000',
    userTurnCount: 4,
    turnsSinceLastCompact: 4,
    hasCompacted: false,
    compactCount: 0,
    toolOutputChars: 0,
    toolNoiseRatio: 0,
    largeToolOutputCount: 0,
    imageCount: 0,
    recentErrorCount: 0,
    userMessages: ['继续'],
    assistantReplies: ['完成']
  };

  // 140k triggers Flash (120k line), stays quiet on Pro (160k line)
  const proGate = evaluateContextGate({
    digest: baseDigest,
    metrics: { latestPromptTokens: 140000, latestModelKey: 'gemini-4-neon-high' }
  });
  assert.equal(proGate.shouldAutoEvaluate, false);
  assert.equal(proGate.metrics.modelTier, 'pro');

  const flashGate = evaluateContextGate({
    digest: baseDigest,
    metrics: { latestPromptTokens: 140000, latestModelKey: 'gemini-3-flash-preview' }
  });
  assert.equal(flashGate.shouldAutoEvaluate, true);
  assert.deepEqual(flashGate.triggers, ['high_tokens']);
  assert.match(flashGate.triggerLabels[0], /Flash 档线 120k/);

  // High noise + heavy images + repeated compactions trigger even with low token count
  const noisyGate = evaluateContextGate({
    digest: {
      ...baseDigest,
      hasCompacted: true,
      compactCount: 2,
      turnsSinceLastCompact: 4,
      toolOutputChars: 24000,
      toolNoiseRatio: 84,
      largeToolOutputCount: 6,
      imageCount: 2
    },
    metrics: { latestPromptTokens: 85000, latestModelKey: 'gemini-4-neon-high' }
  });
  assert.equal(noisyGate.shouldAutoEvaluate, true);
  assert.deepEqual(noisyGate.triggers, ['high_noise', 'heavy_images', 'repeated_compact']);
});

test('buildContextEvaluationPrompt & parseContextEvaluationResponse parse, clamp, and gate surfacing', () => {
  const prompt = buildContextEvaluationPrompt(
    {
      firstUserMessage: '重构鉴权模块',
      userMessages: ['加上 refresh token 单测'],
      assistantReplies: ['所有单测已通过。'],
      modifiedFiles: ['/repo/auth.mjs'],
      commands: ['npm test'],
      usedSlashCommands: ['compact'],
      hasCompacted: false
    },
    {
      triggerLabels: ['上下文达 185k', '工具噪声 82%（大输出 6 次）', '已压缩 2 次（易摘要失真）'],
      metrics: {
        promptTokens: 185000,
        formattedTokens: '185k',
        modelTier: 'pro',
        modelLabel: 'Gemini 4 Neon (High)',
        warnTokens: 160000,
        criticalTokens: 280000,
        userTurns: 14,
        turnsSinceLastCompact: 14,
        compactCount: 2,
        toolNoiseRatio: 82,
        largeToolOutputCount: 6,
        imageCount: 2,
        medianTtftMs: 4200,
        cacheHitRatio: 72,
        recentErrorCount: 0,
        errorCount: 0,
        speedStatus: 'normal'
      }
    }
  );
  assert.match(prompt, /185k/);
  assert.match(prompt, /重构鉴权模块/);
  assert.match(prompt, /"modelTier":"pro"/);
  assert.match(prompt, /"toolNoiseRatio":82/);
  assert.match(prompt, /"compactCount":2/);

  const compactRes = parseContextEvaluationResponse(
    '```json\n{"action":"compact","timing":"now","confidence":0.88,"reason":"鉴权单测已全绿，历史调试日志较多","compactFocus":"保留 auth.mjs 接口契约与待办 UI 联调","handoffHint":"should be cleared"}\n```'
  );
  assert.equal(compactRes.action, 'compact');
  assert.equal(compactRes.timing, 'now');
  assert.equal(compactRes.confidence, 0.88);
  assert.equal(compactRes.compactFocus, '保留 auth.mjs 接口契约与待办 UI 联调');
  assert.equal(compactRes.handoffHint, '');
  assert.equal(compactRes.shouldSurface, true);

  // Timing after_current_step or low confidence suppresses surfacing
  const deferredRes = parseContextEvaluationResponse(JSON.stringify({
    action: 'handoff',
    timing: 'after_current_step',
    confidence: 0.9,
    reason: '等这一步跑完验证再切新窗口',
    handoffHint: '交接 UI 改造'
  }));
  assert.equal(deferredRes.action, 'handoff');
  assert.equal(deferredRes.shouldSurface, false);
  assert.equal(deferredRes.handoffHint, '交接 UI 改造');

  // Invalid action/timing & string confidence fallbacks
  const clamped = parseContextEvaluationResponse(JSON.stringify({
    action: 'unknown_action',
    timing: 'later',
    confidence: 'high',
    reason: '继续观察'
  }));
  assert.equal(clamped.action, 'keep');
  assert.equal(clamped.timing, 'now');
  assert.equal(clamped.confidence, 0.85);
  assert.equal(clamped.shouldSurface, false);
});

test('buildHandoffDraftPrompt & parseHandoffDraftResponse support JSON and plain-text fallback', () => {
  const digest = {
    firstUserMessage: '为 agy-kit 增加上下文评估器',
    userMessages: ['完成界面开发与测试'],
    assistantReplies: ['后端已完成，待补 UI。'],
    modifiedFiles: ['/repo/lib/context-advisor.mjs'],
    readFiles: ['/repo/lib/predictor.mjs'],
    commands: ['npm test']
  };
  const prompt = buildHandoffDraftPrompt(digest, {
    metrics: { latestPromptTokens: 245000 },
    evaluation: { handoffHint: '交接前端卡片开发' },
    workspaces: [{ name: 'agy-kit', path: '/repo' }]
  });
  assert.match(prompt, /245k/);
  assert.match(prompt, /交接前端卡片开发/);

  const parsedJson = parseHandoffDraftResponse(
    JSON.stringify({ title: '完成 Skill Copilot 卡片 UI', prompt: '## 当前目标\n接着完成前端 UI。' }),
    digest
  );
  assert.equal(parsedJson.title, '完成 Skill Copilot 卡片 UI');
  assert.match(parsedJson.prompt, /## 当前目标/);

  const parsedText = parseHandoffDraftResponse(
    '## 当前目标\n继续完善上下文评估器的前端提示卡片并运行全量回归测试。',
    digest
  );
  assert.equal(parsedText.title, '交接：为 agy-kit 增加上下文评估器');
  assert.match(parsedText.prompt, /继续完善上下文评估器的前端提示卡片/);
});

test('createContextAdvisor handles auto gate skipping, caching, in-flight dedup, draftHandoff, and createHandoff', async () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-ctx-advisor-'));
  try {
    const convId = 'conv-ctx-1';
    const logsDir = join(root, 'brain', convId, '.system_generated', 'logs');
    mkdirSync(logsDir, { recursive: true });
    writeFileSync(join(logsDir, 'transcript.jsonl'), makeTranscriptLines(3), 'utf8');

    let invokeCalls = 0;
    let resolvePending = null;
    const createdPayloads = [];
    const fetchImpl = async (url, init) => {
      const body = JSON.parse(init?.body || '{}');
      if (url.endsWith('/GetConversation')) {
        return {
          ok: true,
          async json() {
            return {
              state: { runState: 'RUN_STATE_IDLE', updateTime: '2026-12-09T02:00:00Z' },
              metadata: { projectId: 'proj-ctx-9', parentConversationId: '' }
            };
          }
        };
      }
      if (url.endsWith('/CreateConversation')) {
        createdPayloads.push(body);
        return {
          ok: true,
          async json() {
            return { conversation: { id: 'conv-new-handoff-1' } };
          }
        };
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const fakePredictor = {
      getSettings() {
        return { autoContextAdvice: true };
      },
      async invokeModel(promptText) {
        invokeCalls += 1;
        if (promptText.includes('跨会话任务交接编辑')) {
          return {
            rawResponse: JSON.stringify({
              title: '继续完成前端交接 UI',
              prompt: '**当前目标**\n补齐前端预览并跑全量测试。'
            }),
            channel: 'antigravity',
            model: 'flash_lite'
          };
        }
        return new Promise(resolve => {
          resolvePending = resolve;
        });
      }
    };

    let currentTokens = 50000;
    const fakeSpeedStats = {
      getStats() {
        return {
          summary: {
            latestPromptTokens: currentTokens,
            medianTtftMs: 1800,
            cacheHitRatio: 85,
            llmCount: 5,
            errorCount: 0,
            status: 'fast'
          }
        };
      }
    };

    const advisor = createContextAdvisor({
      predictor: fakePredictor,
      speedStatsStore: fakeSpeedStats,
      dataDir: join(root, 'data'),
      appDataDir: root,
      env: { ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:19999', ANTIGRAVITY_CSRF_TOKEN: 'csrf-tok' },
      fetchImpl,
      idleSettleMs: 0
    });

    // 1. Auto evaluate skipped when gate is below threshold
    const skippedRes = await advisor.evaluate({ conversationId: convId, auto: true });
    assert.equal(skippedRes.skipped, true);
    assert.equal(skippedRes.reason, 'gate_not_triggered');
    assert.equal(invokeCalls, 0);

    // 2. Raise tokens above 120k -> status reflects triggered gate, concurrent manual calls deduplicate
    currentTokens = 165000;
    const status = await advisor.getStatus({ conversationId: convId });
    assert.equal(status.autoContextAdvice, true);
    assert.equal(status.gate.shouldAutoEvaluate, true);
    assert.equal(status.gate.metrics.formattedTokens, '165k');

    const p1 = advisor.evaluate({ conversationId: convId });
    const p2 = advisor.evaluate({ conversationId: convId });
    await new Promise(r => setTimeout(r, 10));
    assert.equal(invokeCalls, 1);

    resolvePending({
      rawResponse: JSON.stringify({
        action: 'handoff',
        timing: 'now',
        confidence: 0.91,
        reason: '上下文已达 165k，且本阶段开发已完成',
        handoffHint: '保留改动文件列表与测试计划'
      }),
      channel: 'antigravity',
      model: 'flash_lite'
    });
    const [res1, res2] = await Promise.all([p1, p2]);
    assert.equal(res1.action, 'handoff');
    assert.equal(res1.shouldSurface, true);
    assert.equal(res2.action, 'handoff');

    // 3. Cached read hits without calling model again
    const cachedRes = await advisor.evaluate({ conversationId: convId });
    assert.equal(cachedRes.fromCache, true);
    assert.equal(invokeCalls, 1);

    // Cache store persists to disk
    const cacheStore = createContextAdviceCacheStore(join(root, 'data'));
    assert.equal(cacheStore.get(convId)?.action, 'handoff');

    // 4. draftHandoff preserves projectId and returns parsed draft
    const draft = await advisor.draftHandoff({
      conversationId: convId,
      workspaces: [{ name: 'agy-kit', path: '/tmp/ws' }]
    });
    assert.equal(invokeCalls, 2);
    assert.equal(draft.projectId, 'proj-ctx-9');
    assert.equal(draft.title, '继续完成前端交接 UI');
    assert.match(draft.prompt, /补齐前端预览/);

    // 5. createHandoff rejects when expectedProjectId cannot be verified
    await assert.rejects(
      () => advisor.createHandoff({
        sourceConversationId: convId,
        title: draft.title,
        prompt: draft.prompt,
        expectedProjectId: 'proj-different'
      }),
      /无法确认原会话所属项目工作区/
    );

    // 6. createHandoff calls CreateConversation with projectId and returns new URL
    const created = await advisor.createHandoff({
      sourceConversationId: convId,
      title: draft.title,
      prompt: draft.prompt,
      model: 'pro',
      expectedProjectId: draft.projectId
    });
    assert.equal(created.conversationId, 'conv-new-handoff-1');
    assert.equal(created.url, '/c/conv-new-handoff-1');
    assert.equal(created.projectId, 'proj-ctx-9');
    assert.equal(createdPayloads.length, 1);
    assert.equal(createdPayloads[0].projectId, 'proj-ctx-9');
    assert.equal(createdPayloads[0].model, 'pro');
    assert.deepEqual(createdPayloads[0].tags, ['agy-handoff']);

    // 7. Rejects explicit empty expectedProjectId when conversation actually belongs to a project
    await assert.rejects(
      () => advisor.createHandoff({
        sourceConversationId: convId,
        title: draft.title,
        prompt: draft.prompt,
        expectedProjectId: ''
      }),
      /无法确认原会话所属项目工作区/
    );

    // 8. Fails closed when GetConversation lookup fails during createHandoff
    const failAdvisor = createContextAdvisor({
      predictor: fakePredictor,
      speedStatsStore: fakeSpeedStats,
      dataDir: join(root, 'data-fail'),
      appDataDir: root,
      env: { ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:19999', ANTIGRAVITY_CSRF_TOKEN: 'csrf-tok' },
      fetchImpl: async () => { throw new Error('network down'); }
    });
    await assert.rejects(
      () => failAdvisor.createHandoff({
        sourceConversationId: convId,
        title: draft.title,
        prompt: draft.prompt
      }),
      /无法确认原会话所属项目工作区/
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
