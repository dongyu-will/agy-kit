import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createGuideStore } from '../lib/guide-store.mjs';
import {
  buildGuideGenerationPrompt,
  buildPredictionPrompt,
  callAntigravityModel,
  callGeminiApi,
  callOpenAiCompatibleApi,
  compactPromptPaths,
  createPredictionCacheStore,
  createPredictorSettingsStore,
  createSkillPredictor,
  normalizeLeadingSlashPrompt,
  parseGeneratedGuidesResponse,
  parsePredictionResponse,
  readConversationDigest,
  refinePredictions,
  resolveChannelConfig,
  stripMarkdownLinksForPrompt
} from '../lib/predictor.mjs';

test('readConversationDigest extracts USER_INPUT, double-quoted tool args, touched files, and used skills', () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-predict-digest-'));
  try {
    const convId = 'conv-abc-123';
    const logsDir = join(root, 'brain', convId, '.system_generated', 'logs');
    mkdirSync(logsDir, { recursive: true });
    const lines = [
      JSON.stringify({
        step_index: 0,
        type: 'USER_INPUT',
        content: '<USER_REQUEST>\n帮我用 /better-ui 优化侧边栏按钮\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\ntime\n</ADDITIONAL_METADATA>'
      }),
      JSON.stringify({
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        content: '',
        tool_calls: [
          { name: 'read_file', args: { Path: '/Users/demo/.gemini/config/skills/better-ui/SKILL.md' } },
          { name: 'edit_file', args: { Path: '"/Users/demo/project/lib/native-composer-widget.mjs"' } },
          { name: 'run_command', args: { CommandLine: '"npm test"', toolSummary: '"Run unit tests"' } }
        ]
      }),
      JSON.stringify({
        step_index: 2,
        type: 'PLANNER_RESPONSE',
        content: '已经优化好侧边栏按钮样式。'
      }),
      'malformed-json-line'
    ];
    writeFileSync(join(logsDir, 'transcript.jsonl'), `${lines.join('\n')}\n`, 'utf8');

    const digest = readConversationDigest(convId, {
      appDataDir: root,
      workspaces: [{ path: '/Users/demo/project', name: 'project' }]
    });
    assert.equal(digest.exists, true);
    assert.equal(digest.lastStepIndex, 2);
    assert.equal(digest.lineCount, 3);
    assert.deepEqual(digest.userMessages, ['帮我用 /better-ui 优化侧边栏按钮']);
    assert.deepEqual(digest.usedSlashCommands, ['better-ui']);
    assert.deepEqual(digest.usedSkillPaths, ['/Users/demo/.gemini/config/skills/better-ui/SKILL.md']);
    assert.deepEqual(digest.touchedFiles, [
      '/Users/demo/.gemini/config/skills/better-ui/SKILL.md',
      '/Users/demo/project/lib/native-composer-widget.mjs'
    ]);
    assert.deepEqual(digest.commands, ['Run unit tests']);
    assert.deepEqual(digest.assistantReplies, ['已经优化好侧边栏按钮样式。']);
    assert.match(digest.signature, /^2:3:\d+$/);

    const bad = readConversationDigest('../etc', { appDataDir: root });
    assert.equal(bad.exists, false);

    const mentionId = 'conv-compact-mention';
    const mentionDir = join(root, 'brain', mentionId, '.system_generated', 'logs');
    mkdirSync(mentionDir, { recursive: true });
    writeFileSync(join(mentionDir, 'transcript.jsonl'), [
      JSON.stringify({ step_index: 0, type: 'USER_INPUT', content: '<USER_REQUEST>\nShould I run /compact now?\n</USER_REQUEST>' }),
      JSON.stringify({ step_index: 1, type: 'PLANNER_RESPONSE', content: 'Not yet.' })
    ].join('\n'), 'utf8');
    const mentionDigest = readConversationDigest(mentionId, { appDataDir: root });
    assert.equal(mentionDigest.hasCompacted, false);
    assert.equal(mentionDigest.turnsSinceLastCompact, 1);

    const cmdId = 'conv-compact-cmd';
    const cmdDir = join(root, 'brain', cmdId, '.system_generated', 'logs');
    mkdirSync(cmdDir, { recursive: true });
    writeFileSync(join(cmdDir, 'transcript.jsonl'), [
      JSON.stringify({ step_index: 0, type: 'USER_INPUT', content: '<USER_REQUEST>\nFirst turn\n</USER_REQUEST>' }),
      JSON.stringify({ step_index: 1, type: 'USER_INPUT', content: '<USER_REQUEST>\n/compact keep summary\n</USER_REQUEST>' })
    ].join('\n'), 'utf8');
    const cmdDigest = readConversationDigest(cmdId, { appDataDir: root });
    assert.equal(cmdDigest.hasCompacted, true);
    assert.equal(cmdDigest.compactCount, 1);
    assert.equal(cmdDigest.turnsSinceLastCompact, 0);

    // Signal-to-noise, large/truncated outputs, image reads/inline images, and reset on /compact
    const noiseId = 'conv-noise-images';
    const noiseDir = join(root, 'brain', noiseId, '.system_generated', 'logs');
    mkdirSync(noiseDir, { recursive: true });
    writeFileSync(join(noiseDir, 'transcript.jsonl'), [
      JSON.stringify({ step_index: 0, type: 'USER_INPUT', content: '<USER_REQUEST>\n分析截图\n</USER_REQUEST>' }),
      JSON.stringify({
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        content: '',
        tool_calls: [{ name: 'read_file', args: { Path: '/tmp/old-shot.png' } }]
      }),
      JSON.stringify({ step_index: 2, type: 'GENERIC', content: 'x'.repeat(5000), truncated_fields: ['content'] }),
      JSON.stringify({ step_index: 3, type: 'USER_INPUT', content: '<USER_REQUEST>\n/compact 清理旧图与日志\n</USER_REQUEST>' }),
      JSON.stringify({ step_index: 4, type: 'USER_INPUT', content: '<USER_REQUEST>\n看下这张新截图\n</USER_REQUEST>' }),
      JSON.stringify({
        step_index: 5,
        type: 'PLANNER_RESPONSE',
        content: '',
        tool_calls: [{ name: 'read_file', args: { Path: '/tmp/new-shot.webp' } }]
      }),
      JSON.stringify({ step_index: 6, type: 'GENERIC', content: `data:image/png;base64,AAA ${'y'.repeat(4200)}` }),
      JSON.stringify({ step_index: 7, type: 'PLANNER_RESPONSE', status: 'DONE', content: '新截图已分析完毕。' })
    ].join('\n'), 'utf8');
    const noiseDigest = readConversationDigest(noiseId, { appDataDir: root });
    assert.equal(noiseDigest.compactCount, 1);
    assert.equal(noiseDigest.turnsSinceLastCompact, 1);
    assert.equal(noiseDigest.imageCount, 2);
    assert.equal(noiseDigest.largeToolOutputCount, 1);
    assert.ok(noiseDigest.toolNoiseRatio >= 90);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('parsePredictionResponse handles raw JSON, fenced JSON, name fallback, and deduplication', () => {
  const mergedItems = [
    {
      id: 'global:ego-browser',
      name: 'ego-browser',
      displayTitle: '浏览器自动化',
      slashCommand: '/ego-browser',
      source: 'global',
      pluginName: '',
      workspaceName: '',
      triggerMode: 'both',
      enabled: true,
      filePath: '/skills/ego-browser/SKILL.md',
      displaySummary: '打开页面实测 UI'
    },
    {
      id: 'plugin:agy-pstack/pstack-unslop',
      name: 'pstack-unslop',
      displayTitle: '代码去冗余',
      slashCommand: '/pstack-unslop',
      source: 'plugin',
      pluginName: 'pstack',
      workspaceName: '',
      triggerMode: 'manual',
      enabled: true,
      filePath: '/skills/pstack-unslop/SKILL.md',
      displaySummary: '清理代码冗余'
    }
  ];

  const fencedReply = `Here is the JSON:\n\`\`\`json
{
  "stage": "刚完成侧边栏 UI 修改",
  "predictions": [
    { "id": "global:ego-browser", "confidence": "high", "reason": "刚改完页面需要浏览器实测效果", "prompt": "/ego-browser 打开本地面板预览一下" },
    { "id": "pstack-unslop", "confidence": "medium", "reason": "按名称回退匹配", "prompt": "" },
    { "id": "global:ego-browser", "confidence": "low", "reason": "重复项应去重" },
    { "id": "non-existent", "confidence": "high", "reason": "不存在的 Skill 应过滤" }
  ]
}
\`\`\``;

  const parsed = parsePredictionResponse(fencedReply, mergedItems);
  assert.equal(parsed.stage, '刚完成侧边栏 UI 修改');
  assert.equal(parsed.predictions.length, 2);
  assert.equal(parsed.predictions[0].id, 'global:ego-browser');
  assert.equal(parsed.predictions[0].confidence, 'high');
  assert.equal(parsed.predictions[1].id, 'plugin:agy-pstack/pstack-unslop');
  assert.equal(parsed.predictions[1].confidence, 'medium');
  assert.match(parsed.predictions[1].prompt, /^\/pstack-unslop/);

  const emptyParsed = parsePredictionResponse('{"stage":"日常沟通阶段","predictions":[]}', mergedItems);
  assert.equal(emptyParsed.stage, '日常沟通阶段');
  assert.deepEqual(emptyParsed.predictions, []);

  const fourItems = [
    ...mergedItems,
    { id: 'global:s3', name: 's3', displayTitle: 'S3', slashCommand: '/s3', source: 'global', enabled: true, filePath: '/s3/SKILL.md', displaySummary: 'S3' },
    { id: 'global:s4', name: 's4', displayTitle: 'S4', slashCommand: '/s4', source: 'global', enabled: true, filePath: '/s4/SKILL.md', displaySummary: 'S4' }
  ];
  const cappedParsed = parsePredictionResponse(JSON.stringify({
    stage: '多候选场景',
    predictions: [
      { id: 'global:ego-browser', confidence: 'high', reason: 'r1', prompt: 'p1' },
      { id: 'plugin:agy-pstack/pstack-unslop', confidence: 'high', reason: 'r2', prompt: 'p2' },
      { id: 'global:s3', confidence: 'medium', reason: 'r3', prompt: 'p3' },
      { id: 'global:s4', confidence: 'medium', reason: 'r4', prompt: 'p4' }
    ]
  }), fourItems);
  assert.deepEqual(cappedParsed.predictions.map(p => p.id), [
    'global:ego-browser',
    'plugin:agy-pstack/pstack-unslop',
    'global:s3'
  ]);
});

test('settings store and resolveChannelConfig support auto fallback, masking, preserving, and clearing keys', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-predict-settings-'));
  try {
    const store = createPredictorSettingsStore(dir);
    const agyEnv = { ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:1234', ANTIGRAVITY_CSRF_TOKEN: 'csrf-1' };

    const initPub = store.getPublic(agyEnv);
    assert.equal(initPub.effectiveChannel, 'antigravity');
    assert.equal(initPub.effectiveModel, 'flash_lite');
    assert.equal(initPub.handoffAntigravityModel, 'flash');
    assert.equal(initPub.handoffApiModel, '');
    assert.equal(initPub.effectiveHandoffChannel, 'antigravity');
    assert.equal(initPub.effectiveHandoffModel, 'flash');
    assert.equal(initPub.hasApiKey, false);
    assert.equal(initPub.autoContextAdvice, false);

    const updated1 = store.update({ apiKey: 'sk-test-1234567890' }, agyEnv);
    assert.equal(updated1.hasApiKey, true);
    assert.equal(updated1.apiKeyMask, 'sk-t...7890');
    assert.equal('apiKey' in updated1, false);
    assert.equal(updated1.effectiveChannel, 'openai');
    assert.equal(updated1.effectiveModel, 'gpt-4o-mini');
    assert.equal(updated1.effectiveHandoffChannel, 'openai');
    assert.equal(updated1.effectiveHandoffModel, 'gpt-4o');

    const updated2 = store.update({
      autoPredict: true,
      autoContextAdvice: true,
      handoffAntigravityModel: 'pro',
      handoffApiModel: 'gpt-4.1'
    }, agyEnv);
    assert.equal(updated2.hasApiKey, true);
    assert.equal(updated2.autoPredict, true);
    assert.equal(updated2.autoContextAdvice, true);
    assert.equal(updated2.handoffAntigravityModel, 'pro');
    assert.equal(updated2.handoffApiModel, 'gpt-4.1');
    assert.equal(updated2.effectiveHandoffModel, 'gpt-4.1');

    // Invalid handoffAntigravityModel is ignored; keeping previously saved 'pro'
    const ignoredInvalid = store.update({ handoffAntigravityModel: 'flash_lite' }, agyEnv);
    assert.equal(ignoredInvalid.handoffAntigravityModel, 'pro');

    const cleared = store.update({ clearApiKey: true, handoffApiModel: '' }, agyEnv);
    assert.equal(cleared.hasApiKey, false);
    assert.equal(cleared.effectiveChannel, 'antigravity');
    assert.equal(cleared.effectiveModel, 'flash_lite');
    assert.equal(cleared.effectiveHandoffChannel, 'antigravity');
    assert.equal(cleared.effectiveHandoffModel, 'pro');

    // Task-based resolveChannelConfig checks across antigravity, gemini, openai
    assert.equal(resolveChannelConfig({ provider: 'antigravity' }, agyEnv).model, 'flash_lite');
    assert.equal(resolveChannelConfig({ provider: 'antigravity', antigravityModel: 'flash' }, agyEnv, { task: 'default' }).model, 'flash');
    assert.equal(resolveChannelConfig({ provider: 'antigravity', antigravityModel: 'flash' }, agyEnv, { task: 'context_eval' }).model, 'flash_lite');
    assert.equal(resolveChannelConfig({ provider: 'antigravity' }, agyEnv, { task: 'handoff' }).model, 'flash');
    assert.equal(
      resolveChannelConfig({ provider: 'antigravity', handoffAntigravityModel: 'flash_lite' }, agyEnv, { task: 'handoff' }).model,
      'flash'
    );
    assert.equal(
      resolveChannelConfig({ provider: 'antigravity', handoffAntigravityModel: 'pro' }, agyEnv, { task: 'handoff' }).model,
      'pro'
    );

    const envGemini = resolveChannelConfig({ provider: 'auto' }, { GEMINI_API_KEY: 'AIza-test', ...agyEnv });
    assert.equal(envGemini.channel, 'gemini');
    assert.equal(envGemini.model, 'gemini-2.5-flash-lite');
    assert.equal(
      resolveChannelConfig({ provider: 'gemini' }, { GEMINI_API_KEY: 'AIza-test' }, { task: 'handoff' }).model,
      'gemini-2.5-flash'
    );
    assert.equal(
      resolveChannelConfig({ provider: 'gemini', apiModel: 'gemini-custom' }, { GEMINI_API_KEY: 'AIza-test' }, { task: 'handoff' }).model,
      'gemini-custom'
    );
    assert.equal(
      resolveChannelConfig({ provider: 'gemini', apiModel: 'gemini-custom', handoffApiModel: 'gemini-2.5-pro' }, { GEMINI_API_KEY: 'AIza-test' }, { task: 'handoff' }).model,
      'gemini-2.5-pro'
    );

    assert.equal(
      resolveChannelConfig({ provider: 'openai' }, { OPENAI_API_KEY: 'sk-test' }, { task: 'handoff' }).model,
      'gpt-4o'
    );
    assert.equal(
      resolveChannelConfig({ provider: 'openai', apiModel: 'gpt-4o-custom' }, { OPENAI_API_KEY: 'sk-test' }, { task: 'handoff' }).model,
      'gpt-4o-custom'
    );
    assert.equal(
      resolveChannelConfig({ provider: 'openai', apiModel: 'gpt-4o-custom', handoffApiModel: 'gpt-4.1' }, { OPENAI_API_KEY: 'sk-test' }, { task: 'handoff' }).model,
      'gpt-4.1'
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('callAntigravityModel archives, polls, reads temp transcript, and always deletes temp conversation on success and failure', async () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-predict-ls-'));
  try {
    const env = { ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:9999', ANTIGRAVITY_CSRF_TOKEN: 'csrf-xyz' };
    const calls = [];
    let pollCount = 0;

    const mockFetchSuccess = async (url, init) => {
      const method = url.split('/').pop();
      const body = JSON.parse(init.body);
      calls.push({ method, body });
      if (method === 'CreateConversation') {
        const tempDir = join(root, 'brain', 'temp-conv-1', '.system_generated', 'logs');
        mkdirSync(tempDir, { recursive: true });
        writeFileSync(join(tempDir, 'transcript.jsonl'), `${JSON.stringify({
          step_index: 1,
          type: 'PLANNER_RESPONSE',
          input_tokens: 420,
          output_tokens: 35,
          cache_read_tokens: 120,
          model: 'gemini-3.5-flash-extra-low',
          content: '{"stage":"done","predictions":[]}'
        })}\n`, 'utf8');
        return { ok: true, json: async () => ({ conversation: { id: 'temp-conv-1' } }) };
      }
      if (method === 'UpdateConversation') {
        return { ok: true, json: async () => ({}) };
      }
      if (method === 'GetConversation') {
        pollCount += 1;
        return {
          ok: true,
          json: async () => ({ state: { runState: pollCount >= 2 ? 'RUN_STATE_IDLE' : 'RUN_STATE_RUNNING' } })
        };
      }
      if (method === 'DeleteConversation') {
        return { ok: true, json: async () => ({}) };
      }
      throw new Error(`Unexpected method: ${method}`);
    };

    let agyUsage = null;
    const reply = await callAntigravityModel('predict please', {
      env,
      appDataDir: root,
      model: 'flash_lite',
      fetchImpl: mockFetchSuccess,
      pollIntervalMs: 5,
      timeoutMs: 1000,
      onUsage: u => { agyUsage = u; }
    });
    assert.equal(reply, '{"stage":"done","predictions":[]}');
    assert.equal(agyUsage?.inputTokens, 420);
    assert.equal(agyUsage?.outputTokens, 35);
    assert.equal(agyUsage?.cachedTokens, 120);
    assert.equal(agyUsage?.resolvedModelLabel, 'gemini-3.5-flash-extra-low');
    assert.deepEqual(calls.map(c => c.method), [
      'CreateConversation',
      'UpdateConversation',
      'GetConversation',
      'GetConversation',
      'DeleteConversation'
    ]);
    assert.equal(calls[1].body.annotations.archived, true);
    assert.equal(calls[4].body.conversationId, 'temp-conv-1');

    // Also passes through 'pro' to CreateConversation and waits across retries for matching step_index in transcript_full.jsonl
    const truncatedFetch = async (url, init) => {
      const method = url.split('/').pop();
      const body = JSON.parse(init.body);
      calls.push({ method, body });
      if (method === 'CreateConversation') {
        const tempDir = join(root, 'brain', 'temp-conv-2', '.system_generated', 'logs');
        mkdirSync(tempDir, { recursive: true });
        writeFileSync(join(tempDir, 'transcript.jsonl'), `${JSON.stringify({
          step_index: 2,
          type: 'PLANNER_RESPONSE',
          truncated_fields: ['content'],
          content: '{"title":"截断'
        })}\n`, 'utf8');
        // Seed transcript_full.jsonl with a mismatched step_index first to verify retry ignores stale step
        writeFileSync(join(tempDir, 'transcript_full.jsonl'), `${JSON.stringify({
          step_index: 1,
          type: 'PLANNER_RESPONSE',
          content: '{"wrong":"step"}'
        })}\n`, 'utf8');
        setTimeout(() => {
          writeFileSync(join(tempDir, 'transcript_full.jsonl'), `${JSON.stringify({
            step_index: 1,
            type: 'PLANNER_RESPONSE',
            content: '{"wrong":"step"}'
          })}\n${JSON.stringify({
            step_index: 2,
            type: 'PLANNER_RESPONSE',
            content: '{"title":"完整交接标题","prompt":"完整交接 Prompt 内容"}'
          })}\n`, 'utf8');
        }, 30);
        return { ok: true, json: async () => ({ conversation: { id: 'temp-conv-2' } }) };
      }
      if (method === 'UpdateConversation' || method === 'DeleteConversation') {
        return { ok: true, json: async () => ({}) };
      }
      if (method === 'GetConversation') {
        return { ok: true, json: async () => ({ state: { runState: 'RUN_STATE_IDLE' } }) };
      }
      throw new Error(`Unexpected method: ${method}`);
    };
    const fullReply = await callAntigravityModel('handoff please', {
      env,
      appDataDir: root,
      model: 'pro',
      fetchImpl: truncatedFetch,
      pollIntervalMs: 5,
      timeoutMs: 1000
    });
    assert.equal(calls[5].method, 'CreateConversation');
    assert.equal(calls[5].body.model, 'pro');
    assert.equal(fullReply, '{"title":"完整交接标题","prompt":"完整交接 Prompt 内容"}');

    const failCalls = [];
    const mockFetchFail = async (url) => {
      const method = url.split('/').pop();
      failCalls.push(method);
      if (method === 'CreateConversation') {
        return { ok: true, json: async () => ({ conversation: { id: 'temp-conv-err' } }) };
      }
      if (method === 'UpdateConversation' || method === 'DeleteConversation') {
        return { ok: true, json: async () => ({}) };
      }
      if (method === 'GetConversation') {
        return { ok: false, status: 500, text: async () => 'boom' };
      }
      return { ok: true, json: async () => ({}) };
    };

    await assert.rejects(
      () => callAntigravityModel('predict', {
        env,
        appDataDir: root,
        fetchImpl: mockFetchFail,
        pollIntervalMs: 5,
        timeoutMs: 1000
      }),
      /GetConversation/
    );
    assert.equal(failCalls.includes('DeleteConversation'), true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('callGeminiApi and callOpenAiCompatibleApi send expected headers and parse JSON responses', async () => {
  let geminiUsage = null;
  const geminiOut = await callGeminiApi('hello', {
    apiKey: 'AIza-secret',
    onUsage: u => { geminiUsage = u; },
    fetchImpl: async (url, init) => {
      assert.doesNotMatch(url, /AIza-secret/);
      assert.equal(init.headers['x-goog-api-key'], 'AIza-secret');
      return {
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: '{"stage":"g","predictions":[]}' }] } }],
          usageMetadata: { promptTokenCount: 210, candidatesTokenCount: 24, cachedContentTokenCount: 90, totalTokenCount: 234 }
        })
      };
    }
  });
  assert.equal(geminiOut, '{"stage":"g","predictions":[]}');
  assert.deepEqual(geminiUsage, { inputTokens: 210, outputTokens: 24, cachedTokens: 90, thinkingTokens: 0, totalTokens: 234 });

  // disableThinking adds thinkingBudget: 0 only on Gemini 2.5 Flash models
  let flashBody = null;
  await callGeminiApi('fast', {
    apiKey: 'AIza-secret',
    apiModel: 'gemini-2.5-flash',
    disableThinking: true,
    fetchImpl: async (_url, init) => {
      flashBody = JSON.parse(init.body);
      return {
        ok: true,
        json: async () => ({ candidates: [{ content: { parts: [{ text: '{}' }] } }] })
      };
    }
  });
  assert.deepEqual(flashBody?.generationConfig?.thinkingConfig, { thinkingBudget: 0 });

  let proBody = null;
  await callGeminiApi('pro', {
    apiKey: 'AIza-secret',
    apiModel: 'gemini-2.5-pro',
    disableThinking: true,
    fetchImpl: async (_url, init) => {
      proBody = JSON.parse(init.body);
      return {
        ok: true,
        json: async () => ({ candidates: [{ content: { parts: [{ text: '{}' }] } }] })
      };
    }
  });
  assert.equal('thinkingConfig' in (proBody?.generationConfig || {}), false);

  let defaultThinkBody = null;
  await callGeminiApi('flash-with-thinking', {
    apiKey: 'AIza-secret',
    apiModel: 'gemini-2.5-flash-lite',
    disableThinking: false,
    fetchImpl: async (_url, init) => {
      defaultThinkBody = JSON.parse(init.body);
      return {
        ok: true,
        json: async () => ({ candidates: [{ content: { parts: [{ text: '{}' }] } }] })
      };
    }
  });
  assert.equal('thinkingConfig' in (defaultThinkBody?.generationConfig || {}), false);

  let openaiUsage = null;
  const openaiOut = await callOpenAiCompatibleApi('hello', {
    apiKey: 'sk-secret',
    onUsage: u => { openaiUsage = u; },
    fetchImpl: async (url, init) => {
      assert.match(url, /\/chat\/completions$/);
      assert.equal(init.headers.Authorization, 'Bearer sk-secret');
      return {
        ok: true,
        json: async () => ({
          choices: [{ message: { content: '{"stage":"o","predictions":[]}' } }],
          usage: { prompt_tokens: 180, completion_tokens: 30, total_tokens: 210, prompt_tokens_details: { cached_tokens: 40 } }
        })
      };
    }
  });
  assert.equal(openaiOut, '{"stage":"o","predictions":[]}');
  assert.deepEqual(openaiUsage, { inputTokens: 180, outputTokens: 30, cachedTokens: 40, thinkingTokens: 0, totalTokens: 210 });
});

test('createSkillPredictor caches by transcript signature and deduplicates concurrent calls', async () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-predict-orch-'));
  try {
    const convId = 'conv-cache-1';
    const logsDir = join(root, 'brain', convId, '.system_generated', 'logs');
    mkdirSync(logsDir, { recursive: true });
    writeFileSync(join(logsDir, 'transcript.jsonl'), `${JSON.stringify({
      step_index: 0,
      type: 'USER_INPUT',
      content: '<USER_REQUEST>\n测试缓存\n</USER_REQUEST>'
    })}\n`, 'utf8');

    let llmCalls = 0;
    const predictor = createSkillPredictor({
      dataDir: join(root, 'data'),
      appDataDir: root,
      env: { GEMINI_API_KEY: 'AIza-mock' },
      fetchImpl: async () => {
        llmCalls += 1;
        await new Promise(r => setTimeout(r, 20));
        return {
          ok: true,
          json: async () => ({
            candidates: [{
              content: {
                parts: [{
                  text: JSON.stringify({
                    stage: '测试中',
                    predictions: [{
                      id: 'global:ego-browser',
                      confidence: 'high',
                      reason: '测试推荐理由',
                      prompt: '/ego-browser 检查页面'
                    }]
                  })
                }]
              }
            }]
          })
        };
      }
    });

    const items = [{
      id: 'global:ego-browser',
      name: 'ego-browser',
      displayTitle: '浏览器',
      slashCommand: '/ego-browser',
      source: 'global',
      pluginName: '',
      workspaceName: '',
      triggerMode: 'both',
      enabled: true,
      filePath: '/skills/ego-browser/SKILL.md',
      displaySummary: '浏览器'
    }];

    const promptPreview = buildPredictionPrompt(readConversationDigest(convId, { appDataDir: root }), items);
    assert.match(promptPreview, /global:ego-browser/);

    const [r1, r2] = await Promise.all([
      predictor.predict({ conversationId: convId, mergedItems: items }),
      predictor.predict({ conversationId: convId, mergedItems: items })
    ]);
    assert.equal(llmCalls, 1);
    assert.equal(r1.predictions[0].id, 'global:ego-browser');
    assert.equal(r2.predictions[0].id, 'global:ego-browser');

    const r3 = await predictor.predict({ conversationId: convId, mergedItems: items, force: false });
    assert.equal(llmCalls, 1);
    assert.equal(r3.fromCache, true);
    assert.ok(r1.runId);

    // Run history records only the non-cached run, and supports adoption tracking
    const hist = predictor.runHistoryStore.query();
    assert.equal(hist.summary.totalRuns, 1);
    assert.equal(hist.runs[0].id, r1.runId);
    assert.equal(hist.runs[0].kind, 'predict');
    assert.equal(hist.runs[0].usageSource, 'estimated');
    assert.ok(hist.runs[0].totalTokens > 0);
    predictor.runHistoryStore.markAdopted({ runId: r1.runId, skillId: 'global:ego-browser', skillName: '浏览器' });
    assert.equal(predictor.runHistoryStore.query().summary.adoptionRate, 100);

    // invokeModel routes task='handoff' to handoff tier while default stays lightweight
    const requestedUrls = [];
    const routedPredictor = createSkillPredictor({
      dataDir: join(root, 'data-routed'),
      appDataDir: root,
      env: { GEMINI_API_KEY: 'AIza-mock' },
      fetchImpl: async url => {
        requestedUrls.push(url);
        return {
          ok: true,
          json: async () => ({
            candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }]
          })
        };
      }
    });
    const defRes = await routedPredictor.invokeModel('hello');
    const handoffRes = await routedPredictor.invokeModel('hello', { task: 'handoff' });
    assert.equal(defRes.model, 'gemini-2.5-flash-lite');
    assert.equal(handoffRes.model, 'gemini-2.5-flash');
    assert.match(requestedUrls[0], /gemini-2\.5-flash-lite:generateContent/);
    assert.match(requestedUrls[1], /gemini-2\.5-flash:generateContent/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('buildGuideGenerationPrompt, parseGeneratedGuidesResponse, and predictor.generateGuides persist Chinese cards', async () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-guide-gen-'));
  try {
    const store = createGuideStore(join(root, 'data'));
    const pendingSkills = [
      {
        id: 'global:ego-browser',
        name: 'ego-browser',
        slashCommand: '/ego-browser',
        source: 'global',
        pluginName: '',
        enabled: true,
        guideStatus: 'missing',
        contentHash: 'hash_ego_1',
        category: '前端与浏览器',
        description: 'Open and inspect websites.',
        headings: ['Usage']
      },
      {
        id: 'plugin:agy-pstack/pstack-unslop',
        name: 'pstack-unslop',
        slashCommand: '/pstack-unslop',
        source: 'plugin',
        pluginName: 'agy-pstack',
        enabled: true,
        guideStatus: 'missing',
        contentHash: 'hash_unslop_2',
        category: '开发与代码',
        description: 'Strip AI filler.',
        headings: []
      }
    ];

    const prompt = buildGuideGenerationPrompt(pendingSkills);
    assert.match(prompt, /global:ego-browser/);
    assert.match(prompt, /pstack-unslop/);

    const rawReply = `\`\`\`json
{
  "guides": {
    "global:ego-browser": {
      "title": "浏览器实测验收",
      "category": "前端与浏览器",
      "summary": "打开本地或线上网页，点击交互并截图排查问题。",
      "whenToUse": ["需要真机预览页面效果时"],
      "prompts": ["/ego-browser 打开当前开发页面截图检查"],
      "distinction": ""
    },
    "pstack-unslop": {
      "title": "去 AI 腔与废话",
      "category": "invalid-cat",
      "summary": "精简文档与回复里的冗余套话。",
      "whenToUse": ["觉得文档太啰嗦时"],
      "prompts": ["/pstack-unslop 精简这份 README"]
    },
    "unknown-skill": {
      "title": "忽略不存在的",
      "summary": "应过滤"
    }
  }
}
\`\`\``;

    const parsed = parseGeneratedGuidesResponse(rawReply, pendingSkills);
    assert.equal(Object.keys(parsed).length, 2);
    assert.equal(parsed['global:ego-browser'].hash, 'hash_ego_1');
    assert.equal(parsed['plugin:agy-pstack/pstack-unslop'].hash, 'hash_unslop_2');
    assert.equal(parsed['plugin:agy-pstack/pstack-unslop'].category, '开发与代码');

    const predictor = createSkillPredictor({
      dataDir: join(root, 'data'),
      appDataDir: root,
      env: { GEMINI_API_KEY: 'AIza-mock' },
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: rawReply }] } }]
        })
      })
    });

    const genRes = await predictor.generateGuides({
      pendingSkills,
      guideStore: store,
      limit: 10
    });
    assert.equal(genRes.generatedCount, 2);
    assert.equal(genRes.remainingPending, 0);
    assert.equal(store.get('global:ego-browser')?.title, '浏览器实测验收');
    assert.equal(store.get('plugin:agy-pstack/pstack-unslop')?.hash, 'hash_unslop_2');

    const store2 = createGuideStore(join(root, 'data2'));
    let splitCall = 0;
    const splitPredictor = createSkillPredictor({
      dataDir: join(root, 'data2'),
      appDataDir: root,
      env: { GEMINI_API_KEY: 'AIza-mock' },
      fetchImpl: async () => {
        splitCall += 1;
        if (splitCall === 1) {
          return {
            ok: true,
            json: async () => ({
              candidates: [{ content: { parts: [{ text: 'not-valid-json' }] } }]
            })
          };
        }
        const target = splitCall === 2 ? pendingSkills[0] : pendingSkills[1];
        return {
          ok: true,
          json: async () => ({
            candidates: [{
              content: {
                parts: [{
                  text: `{"guides":{"${target.id}":{"title":"恢复成功","category":"开发与代码","summary":"二分恢复生成",},},}`
                }]
              }
            }]
          })
        };
      }
    });
    const splitRes = await splitPredictor.generateGuides({ pendingSkills, guideStore: store2, limit: 6 });
    assert.equal(splitCall, 3);
    assert.equal(splitRes.generatedCount, 2);
    assert.equal(store2.get('global:ego-browser')?.title, '恢复成功');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('readConversationDigest tracks turnCompleted, subagentIds (ignoring run_command noise), and non-daemon background tasks', () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-predict-turn-'));
  try {
    const convId = 'conv-turn-1';
    const logsDir = join(root, 'brain', convId, '.system_generated', 'logs');
    mkdirSync(logsDir, { recursive: true });
    const writeLines = lines => {
      writeFileSync(join(logsDir, 'transcript.jsonl'), `${lines.map(l => JSON.stringify(l)).join('\n')}\n`, 'utf8');
    };

    writeLines([
      { step_index: 0, type: 'USER_INPUT', status: 'DONE', created_at: '2026-12-04T07:00:00Z', content: '<USER_REQUEST>测试</USER_REQUEST>' },
      { step_index: 1, type: 'PLANNER_RESPONSE', status: 'DONE', created_at: '2026-12-04T07:00:02Z', content: '已完成全部修改。' },
      { step_index: 2, type: 'CHECKPOINT', status: 'DONE', created_at: '2026-12-04T07:00:03Z', content: '# Resuming from a compaction' }
    ]);
    let d = readConversationDigest(convId, { appDataDir: root });
    assert.equal(d.turnCompleted, true);
    assert.equal(d.lastEntryType, 'PLANNER_RESPONSE');

    writeLines([
      { step_index: 0, type: 'USER_INPUT', status: 'DONE', content: '<USER_REQUEST>出方案</USER_REQUEST>' },
      {
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        content: '请确认方案。',
        tool_calls: [{ name: 'exit_plan_mode', args: { plan: '...' } }]
      }
    ]);
    assert.equal(readConversationDigest(convId, { appDataDir: root }).turnCompleted, false);

    writeLines([
      { step_index: 0, type: 'USER_INPUT', status: 'DONE', content: '<USER_REQUEST>选型</USER_REQUEST>' },
      {
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        content: '',
        tool_calls: [{ name: 'ask_question', args: { questions: '[]' } }]
      }
    ]);
    assert.equal(readConversationDigest(convId, { appDataDir: root }).turnCompleted, false);

    writeLines([
      { step_index: 0, type: 'USER_INPUT', status: 'DONE', content: '<USER_REQUEST>hi</USER_REQUEST>' }
    ]);
    assert.equal(readConversationDigest(convId, { appDataDir: root }).turnCompleted, false);

    writeLines([
      { step_index: 0, type: 'USER_INPUT', status: 'DONE', content: '<USER_REQUEST>hi</USER_REQUEST>' },
      { step_index: 1, type: 'PLANNER_RESPONSE', status: 'RUNNING', content: '生成中...' }
    ]);
    assert.equal(readConversationDigest(convId, { appDataDir: root }).turnCompleted, false);

    writeLines([
      { step_index: 0, type: 'USER_INPUT', status: 'DONE', created_at: '2026-12-04T07:00:00Z', content: '<USER_REQUEST>跑任务</USER_REQUEST>' },
      {
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: '2026-12-04T07:00:01Z',
        content: '先跑一个命令再拉子代理。',
        tool_calls: [{ name: 'run_command', args: { CommandLine: '"echo test"', IsDaemon: 'false' } }]
      },
      {
        step_index: 2,
        type: 'GENERIC',
        status: 'DONE',
        created_at: '2026-12-04T07:00:02Z',
        content: 'Created the following subagent:\n{\n  "conversationId": "fake-from-stdout"\n}'
      },
      {
        step_index: 3,
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: '2026-12-04T07:00:03Z',
        content: '启动服务并启动 2 个子代理。',
        tool_calls: [
          { name: 'run_command', args: { CommandLine: '"pnpm dev"', IsDaemon: 'true' } },
          { name: 'run_command', args: { CommandLine: '"npm run build"', IsDaemon: 'false' } },
          { name: 'invoke_subagent', args: { TypeName: 'research', Role: 'R1', Prompt: 'p1' } },
          { name: 'invoke_subagent', args: { TypeName: 'research', Role: 'R2', Prompt: 'p2' } }
        ]
      },
      {
        step_index: 4,
        type: 'GENERIC',
        status: 'RUNNING',
        created_at: '2026-12-04T07:00:04Z',
        content: 'Tool is running as a background task with task id: conv-turn-1/task-4\nTask Description: pnpm dev\n'
      },
      {
        step_index: 5,
        type: 'GENERIC',
        status: 'RUNNING',
        created_at: '2026-12-04T07:00:05Z',
        content: 'Tool is running as a background task with task id: conv-turn-1/task-5\nTask Description: npm run build\n'
      },
      {
        step_index: 6,
        type: 'GENERIC',
        status: 'DONE',
        created_at: '2026-12-04T07:00:06Z',
        content: 'Created the following subagent:\n{\n  "conversationId": "sub-real-1"\n}'
      },
      {
        step_index: 7,
        type: 'GENERIC',
        status: 'DONE',
        created_at: '2026-12-04T07:00:07Z',
        content: 'Created the following subagent:\n{\n  "conversationId": "sub-real-2"\n}'
      },
      {
        step_index: 8,
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: '2026-12-04T07:00:08Z',
        content: '补充消息并关闭 sub-real-2。',
        tool_calls: [
          { name: 'send_message', args: { Recipient: '"sub-real-3"', Message: 'hi' } },
          { name: 'manage_subagents', args: { Action: '"kill"', ConversationIds: '["sub-real-2"]' } }
        ]
      },
      {
        step_index: 9,
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: '2026-12-04T07:00:09Z',
        content: '等待子代理与构建任务完成。'
      }
    ]);

    d = readConversationDigest(convId, { appDataDir: root });
    assert.equal(d.turnCompleted, true);
    assert.deepEqual(d.subagentIds, ['sub-real-1', 'sub-real-3']);
    assert.equal(d.subagentIds.includes('fake-from-stdout'), false);
    assert.equal(d.subagentIds.includes('sub-real-2'), false);
    assert.deepEqual(d.pendingBackgroundTasks, ['conv-turn-1/task-5']);

    writeLines([
      { step_index: 0, type: 'USER_INPUT', status: 'DONE', created_at: '2026-12-04T07:00:00Z', content: '<USER_REQUEST>跑任务</USER_REQUEST>' },
      {
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: '2026-12-04T07:00:01Z',
        content: '',
        tool_calls: [{ name: 'run_command', args: { CommandLine: '"npm run build"' } }]
      },
      {
        step_index: 2,
        type: 'GENERIC',
        status: 'RUNNING',
        created_at: '2026-12-04T07:00:02Z',
        content: 'Tool is running as a background task with task id: conv-turn-1/task-2\nTask Description: npm run build\n'
      },
      {
        step_index: 3,
        type: 'SYSTEM_MESSAGE',
        status: 'DONE',
        created_at: '2026-12-04T07:00:10Z',
        content: '<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-04T07:00:10Z sender=conv-turn-1/task-2 priority=MESSAGE_PRIORITY_HIGH content=Task id "conv-turn-1/task-2" finished with result:\nCommand exited with code 0.\n</SYSTEM_MESSAGE>'
      },
      {
        step_index: 4,
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: '2026-12-04T07:00:12Z',
        content: '构建已完成。'
      }
    ]);
    assert.deepEqual(readConversationDigest(convId, { appDataDir: root }).pendingBackgroundTasks, []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('createSkillPredictor gates auto-prediction on subagents, grandchild subagents, background tasks, turn completion, and settle window', async () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-predict-gate-'));
  try {
    const convId = 'conv-main-1';
    const childId = 'conv-child-1';
    const grandId = 'conv-grand-1';
    for (const id of [convId, childId, grandId]) {
      mkdirSync(join(root, 'brain', id, '.system_generated', 'logs'), { recursive: true });
    }

    const writeTranscript = (id, lines) => {
      writeFileSync(
        join(root, 'brain', id, '.system_generated', 'logs', 'transcript.jsonl'),
        `${lines.map(l => JSON.stringify(l)).join('\n')}\n`,
        'utf8'
      );
    };

    const items = [{
      id: 'global:ego-browser',
      name: 'ego-browser',
      displayTitle: '浏览器',
      slashCommand: '/ego-browser',
      source: 'global',
      pluginName: '',
      workspaceName: '',
      triggerMode: 'both',
      enabled: true,
      filePath: '/skills/ego-browser/SKILL.md',
      displaySummary: '浏览器'
    }];

    const convStates = new Map([
      [convId, { runState: 'RUN_STATE_IDLE', updateTime: '2026-12-04T07:00:00Z' }],
      [childId, { runState: 'RUN_STATE_IDLE', updateTime: '2026-12-04T07:00:00Z' }],
      [grandId, { runState: 'RUN_STATE_RUNNING', updateTime: '2026-12-04T07:00:05Z' }]
    ]);

    let llmCalls = 0;
    let fakeNow = Date.now() + 60000;

    const predictor = createSkillPredictor({
      dataDir: join(root, 'data'),
      appDataDir: root,
      env: {
        GEMINI_API_KEY: 'AIza-mock',
        ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:9999',
        ANTIGRAVITY_CSRF_TOKEN: 'csrf-mock'
      },
      idleSettleMs: 3000,
      nowImpl: () => fakeNow,
      fetchImpl: async (url, init) => {
        if (url.includes('/product.v1.ConversationService/GetConversation')) {
          const body = JSON.parse(init.body);
          const st = convStates.get(body.conversationId) || { runState: 'RUN_STATE_IDLE', updateTime: '' };
          return {
            ok: true,
            json: async () => ({ id: body.conversationId, state: st })
          };
        }
        llmCalls += 1;
        return {
          ok: true,
          json: async () => ({
            candidates: [{
              content: {
                parts: [{
                  text: JSON.stringify({
                    stage: '已完成',
                    predictions: [{
                      id: 'global:ego-browser',
                      confidence: 'high',
                      reason: '可以验收',
                      prompt: '/ego-browser 检查一下'
                    }]
                  })
                }]
              }
            }]
          })
        };
      }
    });

    writeTranscript(convId, [
      { step_index: 0, type: 'USER_INPUT', status: 'DONE', content: '<USER_REQUEST>审查</USER_REQUEST>' },
      { step_index: 1, type: 'PLANNER_RESPONSE', status: 'DONE', content: '启动子代理', tool_calls: [{ name: 'invoke_subagent', args: {} }] },
      { step_index: 2, type: 'GENERIC', status: 'DONE', content: `Created the following subagent:\n{\n  "conversationId": "${childId}"\n}` },
      { step_index: 3, type: 'PLANNER_RESPONSE', status: 'DONE', content: '等待子代理回传。' }
    ]);
    writeTranscript(childId, [
      { step_index: 0, type: 'PLANNER_RESPONSE', status: 'DONE', content: '拉起孙子代理', tool_calls: [{ name: 'invoke_subagent', args: {} }] },
      { step_index: 1, type: 'GENERIC', status: 'DONE', content: `Created the following subagent:\n{\n  "conversationId": "${grandId}"\n}` },
      { step_index: 2, type: 'PLANNER_RESPONSE', status: 'DONE', content: '等待。' }
    ]);

    let status = await predictor.getStatus({ conversationId: convId });
    assert.equal(status.runState, 'RUN_STATE_IDLE');
    assert.equal(status.effectiveRunState, 'RUN_STATE_RUNNING');
    assert.equal(status.readyForAutoPredict, false);
    assert.equal(status.busyReason, 'subagents_running');
    assert.equal(status.activeSubagentCount, 1);

    const skippedSub = await predictor.predict({ conversationId: convId, mergedItems: items, auto: true });
    assert.equal(skippedSub.skipped, true);
    assert.equal(skippedSub.reason, 'subagents_running');
    assert.equal(llmCalls, 0);

    const parentMtime = readConversationDigest(convId, { appDataDir: root }).mtimeMs;
    fakeNow = parentMtime + 5000;
    convStates.set(grandId, { runState: 'RUN_STATE_IDLE', updateTime: new Date(parentMtime + 3000).toISOString() });
    status = await predictor.getStatus({ conversationId: convId });
    assert.equal(status.readyForAutoPredict, false);
    assert.equal(status.busyReason, 'subagent_wakeup_pending');

    fakeNow = parentMtime + 60000;
    convStates.set(grandId, { runState: 'RUN_STATE_IDLE', updateTime: new Date(parentMtime - 1000).toISOString() });
    writeTranscript(convId, [
      { step_index: 0, type: 'USER_INPUT', status: 'DONE', content: '<USER_REQUEST>构建</USER_REQUEST>' },
      { step_index: 1, type: 'PLANNER_RESPONSE', status: 'DONE', content: '跑构建', tool_calls: [{ name: 'run_command', args: { CommandLine: '"npm run build"' } }] },
      { step_index: 2, type: 'GENERIC', status: 'RUNNING', content: 'Tool is running as a background task with task id: conv-main-1/task-2\nTask Description: npm run build\n' },
      { step_index: 3, type: 'PLANNER_RESPONSE', status: 'DONE', content: '等待构建完成通知。' }
    ]);
    status = await predictor.getStatus({ conversationId: convId });
    assert.equal(status.readyForAutoPredict, false);
    assert.equal(status.busyReason, 'background_tasks_running');
    assert.equal(status.activeBackgroundTaskCount, 1);

    writeTranscript(convId, [
      { step_index: 0, type: 'USER_INPUT', status: 'DONE', content: '<USER_REQUEST>改代码</USER_REQUEST>' },
      { step_index: 1, type: 'PLANNER_RESPONSE', status: 'DONE', content: '请审阅计划', tool_calls: [{ name: 'exit_plan_mode', args: { plan: '...' } }] }
    ]);
    status = await predictor.getStatus({ conversationId: convId });
    assert.equal(status.readyForAutoPredict, false);
    assert.equal(status.busyReason, 'turn_incomplete');

    const manualDuringIncomplete = await predictor.predict({ conversationId: convId, mergedItems: items, force: true });
    assert.equal(manualDuringIncomplete.predictions[0].id, 'global:ego-browser');
    assert.equal(llmCalls, 1);

    writeTranscript(convId, [
      { step_index: 0, type: 'USER_INPUT', status: 'DONE', content: '<USER_REQUEST>启动并测试</USER_REQUEST>' },
      { step_index: 1, type: 'PLANNER_RESPONSE', status: 'DONE', content: '启动 dev', tool_calls: [{ name: 'run_command', args: { CommandLine: '"pnpm dev"', IsDaemon: 'true' } }] },
      { step_index: 2, type: 'GENERIC', status: 'RUNNING', content: 'Tool is running as a background task with task id: conv-main-1/task-2\nTask Description: pnpm dev\n' },
      { step_index: 3, type: 'PLANNER_RESPONSE', status: 'DONE', content: '服务已启动，全部完成。' }
    ]);
    const doneMtime = readConversationDigest(convId, { appDataDir: root }).mtimeMs;
    fakeNow = doneMtime + 500;
    status = await predictor.getStatus({ conversationId: convId });
    assert.equal(status.readyForAutoPredict, false);
    assert.equal(status.busyReason, 'settling');

    fakeNow = doneMtime + 4000;
    status = await predictor.getStatus({ conversationId: convId });
    assert.equal(status.readyForAutoPredict, true);
    assert.equal(status.busyReason, '');
    assert.equal(status.effectiveRunState, 'RUN_STATE_IDLE');

    const autoRes = await predictor.predict({ conversationId: convId, mergedItems: items, auto: true });
    assert.equal(autoRes.predictions[0].id, 'global:ego-browser');
    assert.equal(llmCalls, 2);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('createSkillPredictor skips auto-prediction on subagent conversations while allowing manual prediction', async () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-predict-subconv-'));
  try {
    const parentId = 'conv-parent-root';
    const subId = 'conv-sub-only';
    mkdirSync(join(root, 'brain', subId, '.system_generated', 'logs'), { recursive: true });
    writeFileSync(
      join(root, 'brain', subId, '.system_generated', 'logs', 'transcript.jsonl'),
      `${[
        { step_index: 0, type: 'USER_INPUT', status: 'DONE', content: '<USER_REQUEST>审查子任务</USER_REQUEST>' },
        { step_index: 1, type: 'PLANNER_RESPONSE', status: 'DONE', content: '回传结果', tool_calls: [{ name: 'send_message', args: { Recipient: `"${parentId}"`, Message: 'done' } }] },
        { step_index: 2, type: 'PLANNER_RESPONSE', status: 'DONE', content: '已向父对话汇报结果。' }
      ].map(l => JSON.stringify(l)).join('\n')}\n`,
      'utf8'
    );

    const queriedConvIds = [];
    let llmCalls = 0;
    const predictor = createSkillPredictor({
      dataDir: join(root, 'data'),
      appDataDir: root,
      env: {
        GEMINI_API_KEY: 'AIza-mock',
        ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:9999',
        ANTIGRAVITY_CSRF_TOKEN: 'csrf-mock'
      },
      idleSettleMs: 0,
      fetchImpl: async (url, init) => {
        if (url.includes('/product.v1.ConversationService/GetConversation')) {
          const body = JSON.parse(init.body);
          queriedConvIds.push(body.conversationId);
          return {
            ok: true,
            json: async () => ({
              id: body.conversationId,
              metadata: { parentConversationId: parentId, rootConversationId: parentId },
              state: { runState: 'RUN_STATE_IDLE', updateTime: '2026-12-04T07:00:00Z' }
            })
          };
        }
        llmCalls += 1;
        return {
          ok: true,
          json: async () => ({
            candidates: [{
              content: {
                parts: [{
                  text: JSON.stringify({
                    stage: '子任务完成',
                    predictions: [{
                      id: 'global:ego-browser',
                      confidence: 'high',
                      reason: '手动预测可用',
                      prompt: '/ego-browser 验收一下'
                    }]
                  })
                }]
              }
            }]
          })
        };
      }
    });

    const items = [{
      id: 'global:ego-browser',
      name: 'ego-browser',
      displayTitle: '浏览器',
      slashCommand: '/ego-browser',
      source: 'global',
      pluginName: '',
      workspaceName: '',
      triggerMode: 'both',
      enabled: true,
      filePath: '/skills/ego-browser/SKILL.md',
      displaySummary: '浏览器'
    }];

    const status = await predictor.getStatus({ conversationId: subId });
    assert.equal(status.isSubagentConversation, true);
    assert.equal(status.parentConversationId, parentId);
    assert.equal(status.readyForAutoPredict, false);
    assert.equal(status.busyReason, 'subagent_conversation');
    assert.equal(status.activeSubagentCount, 0);
    assert.deepEqual(queriedConvIds, [subId]);

    const autoSkipped = await predictor.predict({ conversationId: subId, mergedItems: items, auto: true });
    assert.equal(autoSkipped.skipped, true);
    assert.equal(autoSkipped.reason, 'subagent_conversation');
    assert.equal(llmCalls, 0);

    const manualRes = await predictor.predict({ conversationId: subId, mergedItems: items, force: true });
    assert.equal(manualRes.predictions[0].id, 'global:ego-browser');
    assert.equal(llmCalls, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('readConversationDigest and buildPredictionPrompt distinguish read-only inspection from code edits and extract page comments', () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-predict-edits-'));
  try {
    const convId = 'conv-ro-vs-edit';
    const logsDir = join(root, 'brain', convId, '.system_generated', 'logs');
    mkdirSync(logsDir, { recursive: true });
    const scratchPath = join(root, 'brain', convId, 'scratch', 'inspect.mjs');

    const longStart = '排查发现分页数量固定为15条。' + '说明'.repeat(220);
    const longEnd = '如果你希望优化这里，可以告诉我你的偏好再开始改。';
    const fullReply = `${longStart}${longEnd}`;

    const writeLines = lines => {
      writeFileSync(join(logsDir, 'transcript.jsonl'), `${lines.map(l => JSON.stringify(l)).join('\n')}\n`, 'utf8');
    };

    writeLines([
      {
        step_index: 0,
        type: 'USER_INPUT',
        status: 'DONE',
        content: [
          'Comments on artifact URI: http://127.0.0.1:3000/orders/list (page title: "订单列表")',
          '',
          'Selection:',
          '>[Element: main] ORDER ID',
          '',
          'Comment: "为什么下面那么空就下一页了"',
          '<USER_REQUEST>',
          '',
          '</USER_REQUEST>',
          '<ADDITIONAL_METADATA>',
          'Active Document: ...',
          '</ADDITIONAL_METADATA>'
        ].join('\n')
      },
      {
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        content: '正在排查订单列表页面代码。',
        tool_calls: [
          { name: 'read_file', args: { Path: '/Users/demo/project/orders-table.tsx' } },
          { name: 'write_file', args: { Path: scratchPath } }
        ]
      },
      {
        step_index: 2,
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        content: fullReply
      }
    ]);

    const items = [{
      id: 'global:ego-browser',
      name: 'ego-browser',
      displayTitle: '浏览器自动化',
      slashCommand: '/ego-browser',
      source: 'global',
      pluginName: '',
      workspaceName: '',
      triggerMode: 'both',
      enabled: true,
      filePath: '/skills/ego-browser/SKILL.md',
      displaySummary: '浏览器检查'
    }];

    const roDigest = readConversationDigest(convId, { appDataDir: root });
    assert.equal(roDigest.userMessages.length, 1);
    assert.match(roDigest.userMessages[0], /\/orders\/list/);
    assert.match(roDigest.userMessages[0], /为什么下面那么空就下一页了/);
    assert.equal(roDigest.hasCodeEdits, false);
    assert.equal(roDigest.hasCodeEditsInCurrentTurn, false);
    assert.deepEqual(roDigest.modifiedFiles, []);
    assert.deepEqual(roDigest.modifiedFilesInCurrentTurn, []);
    assert.deepEqual(roDigest.readFiles, ['/Users/demo/project/orders-table.tsx']);
    assert.equal(roDigest.assistantReplies.length, 1);
    assert.match(roDigest.assistantReplies[0], /^排查发现分页数量固定为15条/);
    assert.match(roDigest.assistantReplies[0], /如果你希望优化这里，可以告诉我你的偏好再开始改。$/);

    const roPrompt = buildPredictionPrompt(roDigest, items);
    assert.doesNotMatch(roPrompt, /recentTouchedFiles/);
    assert.doesNotMatch(roPrompt, /结合刚才具体改动的文件/);
    assert.match(roPrompt, /0 到 3 个/);
    assert.match(roPrompt, /"hasCodeEditsInCurrentTurn":false/);
    assert.match(roPrompt, /主会话工具记录中未发现文件编辑操作/);
    assert.match(roPrompt, /recentReadFiles/);

    writeLines([
      {
        step_index: 0,
        type: 'USER_INPUT',
        status: 'DONE',
        content: '<USER_REQUEST>为什么下面那么空</USER_REQUEST>'
      },
      {
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        content: '我看了代码，还没改。',
        tool_calls: [{ name: 'read_file', args: { Path: '/Users/demo/project/orders-table.tsx' } }]
      },
      {
        step_index: 2,
        type: 'USER_INPUT',
        status: 'DONE',
        content: '<USER_REQUEST>改成50条一页</USER_REQUEST>'
      },
      {
        step_index: 3,
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        content: '正在修改分页常量。',
        tool_calls: [{ name: 'edit_file', args: { Path: '/Users/demo/project/orders-table.tsx' } }]
      },
      {
        step_index: 4,
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        content: '已将分页调整为 50 条。'
      }
    ]);

    const editDigest = readConversationDigest(convId, { appDataDir: root });
    assert.equal(editDigest.hasCodeEdits, true);
    assert.equal(editDigest.hasCodeEditsInCurrentTurn, true);
    assert.deepEqual(editDigest.modifiedFilesInCurrentTurn, ['/Users/demo/project/orders-table.tsx']);
    assert.deepEqual(editDigest.modifiedFiles, ['/Users/demo/project/orders-table.tsx']);

    const editPrompt = buildPredictionPrompt(editDigest, items);
    assert.match(editPrompt, /"hasCodeEditsInCurrentTurn":true/);
    assert.match(editPrompt, /本轮主会话记录到修改了 1 个项目文件/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('prediction excludes passive-only (auto) skills from prompt catalog, parsed output, and cached reads', async () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-predict-exclude-auto-'));
  try {
    const convId = 'conv-exclude-auto';
    const logsDir = join(root, 'brain', convId, '.system_generated', 'logs');
    mkdirSync(logsDir, { recursive: true });
    writeFileSync(
      join(logsDir, 'transcript.jsonl'),
      `${JSON.stringify({
        step_index: 0,
        type: 'USER_INPUT',
        status: 'DONE',
        content: '<USER_REQUEST>帮我整理对话并检查页面布局</USER_REQUEST>'
      })}\n${JSON.stringify({
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        content: '好的，先确认需要处理的页面和对话范围。'
      })}\n`,
      'utf8'
    );

    const digest = readConversationDigest(convId, { appDataDir: root });
    const items = [
      {
        id: 'builtin:conversations',
        name: 'conversations',
        displayTitle: '会话管理',
        slashCommand: '',
        source: 'builtin',
        triggerMode: 'auto',
        enabled: true,
        filePath: '/builtin/conversations/SKILL.md',
        displaySummary: '被动会话管理工具'
      },
      {
        id: 'global:better-layout',
        name: 'better-layout',
        displayTitle: '页面布局',
        slashCommand: '/better-layout',
        source: 'global',
        triggerMode: 'both',
        enabled: true,
        filePath: '/global/better-layout/SKILL.md',
        displaySummary: '优化页面布局'
      },
      {
        id: 'global:interface-review',
        name: 'interface-review',
        displayTitle: '界面评审',
        slashCommand: '/interface-review',
        source: 'global',
        triggerMode: 'manual',
        enabled: true,
        filePath: '/global/interface-review/SKILL.md',
        displaySummary: '评审界面设计'
      }
    ];

    const prompt = buildPredictionPrompt(digest, items);
    assert.doesNotMatch(prompt, /builtin:conversations/);
    assert.match(prompt, /global:better-layout/);
    assert.match(prompt, /global:interface-review/);

    const parsed = parsePredictionResponse(JSON.stringify({
      stage: '准备检查页面布局',
      predictions: [
        { id: 'builtin:conversations', confidence: 'high', reason: '管理会话', prompt: '管理会话' },
        { id: 'global:better-layout', confidence: 'high', reason: '排查布局', prompt: '/better-layout 检查页面' },
        { id: 'global:interface-review', confidence: 'medium', reason: '做一次界面评审', prompt: '/interface-review 评审当前界面' }
      ]
    }), items);
    assert.deepEqual(parsed.predictions.map(p => p.id), ['global:better-layout', 'global:interface-review']);

    const cacheStore = createPredictionCacheStore(root);
    cacheStore.set(convId, {
      conversationId: convId,
      transcriptSignature: digest.signature,
      channel: 'gemini',
      model: 'gemini-2.5-flash-lite',
      stage: '旧缓存阶段',
      predictions: [
        { id: 'builtin:conversations', name: 'conversations', triggerMode: 'auto', confidence: 'high', reason: '旧自动', prompt: '旧' },
        { id: 'global:better-layout', name: 'better-layout', triggerMode: 'both', confidence: 'high', reason: '保留', prompt: '/better-layout' }
      ],
      updatedAt: '2026-12-05T07:00:00.000Z'
    });

    const predictor = createSkillPredictor({
      dataDir: root,
      appDataDir: root,
      env: { GEMINI_API_KEY: 'AIza-mock' }
    });
    const status = await predictor.getStatus({ conversationId: convId });
    assert.deepEqual(status.cachedPrediction.predictions.map(p => p.id), ['global:better-layout']);

    const cachedRes = await predictor.predict({ conversationId: convId, mergedItems: items, force: false });
    assert.equal(cachedRes.fromCache, true);
    assert.deepEqual(cachedRes.predictions.map(p => p.id), ['global:better-layout']);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('prediction excludes background copilotRole skills, prioritizes manual skills, and parses copilotRole in guide generation', async () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-predict-bg-role-'));
  try {
    const convId = 'conv-bg-role';
    const logsDir = join(root, 'brain', convId, '.system_generated', 'logs');
    mkdirSync(logsDir, { recursive: true });
    writeFileSync(
      join(logsDir, 'transcript.jsonl'),
      `${JSON.stringify({
        step_index: 0,
        type: 'USER_INPUT',
        status: 'DONE',
        content: '<USER_REQUEST>帮我做网页验收并检查代码</USER_REQUEST>'
      })}\n${JSON.stringify({
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        content: '已完成初步代码梳理。'
      })}\n`,
      'utf8'
    );

    const digest = readConversationDigest(convId, { appDataDir: root });
    const items = [
      {
        id: 'global:ego-browser',
        name: 'ego-browser',
        displayTitle: 'Ego 浏览器',
        slashCommand: '/ego-browser',
        source: 'global',
        triggerMode: 'both',
        copilotRole: 'background',
        enabled: true,
        filePath: '/global/ego-browser/SKILL.md',
        displaySummary: '规则强制使用的浏览器规范'
      },
      {
        id: 'builtin:swarm_monitor',
        name: 'swarm_monitor',
        displayTitle: '群组监控',
        slashCommand: '',
        source: 'builtin',
        triggerMode: 'both',
        internalOnly: true,
        copilotRole: 'action',
        enabled: true,
        filePath: '/builtin/swarm_monitor/SKILL.md',
        displaySummary: '仅限内部监控worker'
      },
      {
        id: 'plugin:agy-skill-guide/skill-guide',
        name: 'skill-guide',
        displayTitle: 'Skill 说明书',
        slashCommand: '/skill-guide',
        source: 'plugin',
        triggerMode: 'both',
        copilotRole: 'action',
        enabled: true,
        filePath: '/plugin/skill-guide/SKILL.md',
        displaySummary: '自身说明书技能'
      },
      {
        id: 'global:better-ui',
        name: 'better-ui',
        displayTitle: 'UI 精修',
        slashCommand: '/better-ui',
        source: 'global',
        triggerMode: 'both',
        copilotRole: 'action',
        enabled: true,
        filePath: '/global/better-ui/SKILL.md',
        displaySummary: '细节打磨'
      },
      {
        id: 'global:interface-review',
        name: 'interface-review',
        displayTitle: '界面评审',
        slashCommand: '/interface-review',
        source: 'global',
        triggerMode: 'manual',
        copilotRole: 'action',
        enabled: true,
        filePath: '/global/interface-review/SKILL.md',
        displaySummary: '手动触发的界面评审'
      }
    ];

    const prompt = buildPredictionPrompt(digest, items);
    assert.doesNotMatch(prompt, /global:ego-browser/);
    assert.doesNotMatch(prompt, /builtin:swarm_monitor/);
    assert.doesNotMatch(prompt, /skill-guide/);
    assert.match(prompt, /global:interface-review\|界面评审\|manual\|/);
    assert.ok(prompt.indexOf('global:interface-review') < prompt.indexOf('global:better-ui'));

    const parsed = parsePredictionResponse(JSON.stringify({
      stage: '准备检查界面',
      predictions: [
        { id: 'global:ego-browser', confidence: 'high', reason: '打开浏览器', prompt: '/ego-browser' },
        { id: 'builtin:swarm_monitor', confidence: 'high', reason: '内部监控', prompt: '/swarm_monitor' },
        { id: 'plugin:agy-skill-guide/skill-guide', confidence: 'high', reason: '查看说明书', prompt: '/skill-guide' },
        { id: 'global:interface-review', confidence: 'high', reason: '手动评审界面', prompt: '/interface-review' }
      ]
    }), items);
    assert.deepEqual(parsed.predictions.map(p => p.id), ['global:interface-review']);
    assert.equal(parsed.predictions[0].copilotRole, 'action');

    const cacheStore = createPredictionCacheStore(root);
    cacheStore.set(convId, {
      conversationId: convId,
      transcriptSignature: digest.signature,
      channel: 'gemini',
      model: 'gemini-2.5-flash-lite',
      stage: '旧缓存',
      predictions: [
        { id: 'global:ego-browser', name: 'ego-browser', triggerMode: 'both', copilotRole: 'action', confidence: 'high', reason: '旧记录', prompt: '/ego-browser' },
        { id: 'builtin:swarm_monitor', name: 'swarm_monitor', triggerMode: 'both', internalOnly: true, copilotRole: 'action', confidence: 'high', reason: '内部', prompt: '/swarm_monitor' },
        { id: 'plugin:agy-skill-guide/skill-guide', name: 'skill-guide', triggerMode: 'both', copilotRole: 'action', confidence: 'high', reason: '自身', prompt: '/skill-guide' },
        { id: 'global:interface-review', name: 'interface-review', triggerMode: 'manual', copilotRole: 'action', confidence: 'high', reason: '保留', prompt: '/interface-review' }
      ],
      updatedAt: '2026-12-06T00:00:00.000Z'
    });

    const predictor = createSkillPredictor({
      dataDir: root,
      appDataDir: root,
      env: { GEMINI_API_KEY: 'AIza-mock' }
    });
    const status = await predictor.getStatus({ conversationId: convId, mergedItems: items });
    assert.deepEqual(status.cachedPrediction.predictions.map(p => p.id), ['global:interface-review']);

    const cachedRes = await predictor.predict({ conversationId: convId, mergedItems: items, force: false });
    assert.deepEqual(cachedRes.predictions.map(p => p.id), ['global:interface-review']);

    const pendingBatch = [
      { id: 'global:doc-skill', name: 'doc-skill', triggerMode: 'both', slashCommand: '/doc-skill', contentHash: 'h1', description: 'Docs', headings: [] },
      { id: 'global:manual-skill', name: 'manual-skill', triggerMode: 'manual', slashCommand: '/manual-skill', contentHash: 'h2', description: 'Manual', headings: [] }
    ];
    const genPrompt = buildGuideGenerationPrompt(pendingBatch);
    assert.match(genPrompt, /"copilotRole"/);
    assert.match(genPrompt, /"taskWeight"/);
    assert.match(genPrompt, /"whenNotToUse"/);
    const parsedGuides = parseGeneratedGuidesResponse(JSON.stringify({
      guides: {
        'global:doc-skill': {
          title: '文档指南',
          category: 'Antigravity 管理',
          summary: '参考文档',
          whenNotToUse: '无需手动调用',
          copilotRole: 'background',
          taskWeight: 'light'
        },
        'global:manual-skill': {
          title: '手动工具',
          category: '开发与代码',
          summary: '手动任务',
          whenNotToUse: '单行小修小补无需使用',
          copilotRole: 'background',
          taskWeight: 'heavy'
        }
      }
    }), pendingBatch);
    assert.equal(parsedGuides['global:doc-skill'].copilotRole, 'background');
    assert.equal(parsedGuides['global:doc-skill'].taskWeight, 'light');
    assert.equal(parsedGuides['global:manual-skill'].copilotRole, 'action');
    assert.equal(parsedGuides['global:manual-skill'].taskWeight, 'heavy');
    assert.equal(parsedGuides['global:manual-skill'].whenNotToUse, '单行小修小补无需使用');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('readConversationDigest tracks agy-fast apply_edits scale and refinePredictions caps reviews and tiny-edit heavy skills', async () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-predict-scale-'));
  try {
    const convTiny = 'conv-tiny-edit';
    const logsTiny = join(root, 'brain', convTiny, '.system_generated', 'logs');
    mkdirSync(logsTiny, { recursive: true });
    writeFileSync(join(logsTiny, 'transcript.jsonl'), [
      JSON.stringify({ step_index: 0, type: 'USER_INPUT', status: 'DONE', content: '<USER_REQUEST>把按钮文案从确定改成保存</USER_REQUEST>' }),
      JSON.stringify({
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        content: '',
        tool_calls: [
          {
            name: 'mcp_agy-fast_fast_apply_edits',
            args: {
              cwd: '/Users/demo/proj',
              edits: [{ path: 'src/button.tsx', hunks: [{ target: '确定', replacement: '保存' }] }]
            }
          }
        ]
      }),
      JSON.stringify({ step_index: 2, type: 'PLANNER_RESPONSE', status: 'DONE', content: '已将按钮文案修改为「保存」。' })
    ].join('\n'), 'utf8');

    const tinyDigest = readConversationDigest(convTiny, { appDataDir: root });
    assert.equal(tinyDigest.hasCodeEditsInCurrentTurn, true);
    assert.deepEqual(tinyDigest.modifiedFilesInCurrentTurn, ['/Users/demo/proj/src/button.tsx']);
    assert.equal(tinyDigest.editOpsInCurrentTurn, 1);
    assert.equal(tinyDigest.changeScaleInCurrentTurn, 'tiny');
    assert.equal(tinyDigest.changeScaleInConversation, 'tiny');

    const items = [
      {
        id: 'plugin:agy-pstack/pstack-interrogate',
        name: 'pstack-interrogate',
        displayTitle: 'Pstack 敌意代码审查',
        slashCommand: '/pstack-interrogate',
        source: 'plugin',
        triggerMode: 'manual',
        copilotRole: 'action',
        taskWeight: 'heavy',
        enabled: true,
        filePath: '/skills/pstack-interrogate/SKILL.md',
        displaySummary: '对抗性代码审查',
        displayWhenNotToUse: '单行小修小补无需使用',
        displayDistinction: '重型实测审查'
      },
      {
        id: 'global:interface-review',
        name: 'interface-review',
        displayTitle: '界面改动质量审查',
        slashCommand: '/interface-review',
        source: 'global',
        triggerMode: 'manual',
        copilotRole: 'action',
        taskWeight: 'heavy',
        enabled: true,
        filePath: '/skills/interface-review/SKILL.md',
        displaySummary: '全面界面质量审查'
      },
      {
        id: 'global:better-writing',
        name: 'better-writing',
        displayTitle: '界面文案优化',
        slashCommand: '/better-writing',
        source: 'global',
        triggerMode: 'both',
        copilotRole: 'action',
        taskWeight: 'light',
        enabled: true,
        filePath: '/skills/better-writing/SKILL.md',
        displaySummary: '按钮与提示文案润色'
      }
    ];

    const tinyPrompt = buildPredictionPrompt(tinyDigest, items);
    assert.match(tinyPrompt, /"changeScaleInCurrentTurn":"tiny"/);
    assert.match(tinyPrompt, /plugin:agy-pstack\/pstack-interrogate\|Pstack 敌意代码审查\|manual\|heavy\|对抗性代码审查/);
    assert.match(tinyPrompt, /\|避坑:单行小修小补无需使用/);
    assert.match(tinyPrompt, /\|区别:重型实测审查/);
    assert.doesNotMatch(tinyPrompt, /"summary":|"category":/);
    assert.match(tinyPrompt, /杀鸡不用牛刀/);

    // Direct refinePredictions checks
    const samplePreds = [
      { id: 'plugin:agy-pstack/pstack-interrogate', name: 'pstack-interrogate', slashCommand: '/pstack-interrogate', taskWeight: 'heavy', confidence: 'high' },
      { id: 'global:interface-review', name: 'interface-review', slashCommand: '/interface-review', taskWeight: 'heavy', confidence: 'medium' },
      { id: 'global:better-writing', name: 'better-writing', slashCommand: '/better-writing', taskWeight: 'light', confidence: 'medium' }
    ];
    // On tiny edit: heavy skills are filtered out unless explicitly requested; light skill stays
    assert.deepEqual(
      refinePredictions(samplePreds, { digest: tinyDigest }).map(p => p.name),
      ['better-writing']
    );
    // On medium/large edit: single-review cap keeps only the first review skill + light skill
    const mediumDigest = {
      ...tinyDigest,
      changeScaleInCurrentTurn: 'medium',
      changeScaleInConversation: 'medium'
    };
    assert.deepEqual(
      refinePredictions(samplePreds, { digest: mediumDigest }).map(p => p.name),
      ['pstack-interrogate', 'better-writing']
    );
    // If user explicitly asks for pstack-interrogate even on a tiny edit, keep it
    const explicitTinyDigest = {
      ...tinyDigest,
      userMessages: ['改完按钮文案了，准备跑 /pstack-interrogate 检查']
    };
    assert.deepEqual(
      refinePredictions(samplePreds, { digest: explicitTinyDigest }).map(p => p.name),
      ['pstack-interrogate', 'better-writing']
    );

    // End-to-end predictor.predict applies refinePredictions before caching
    const predictor = createSkillPredictor({
      dataDir: root,
      appDataDir: root,
      env: { GEMINI_API_KEY: 'AIza-mock' },
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({
          candidates: [{
            content: {
              parts: [{
                text: JSON.stringify({
                  stage: '修改按钮文案',
                  predictions: [
                    { id: 'plugin:agy-pstack/pstack-interrogate', confidence: 'high', reason: '刚改完代码做审查', prompt: '/pstack-interrogate' },
                    { id: 'global:better-writing', confidence: 'medium', reason: '可顺带检查按钮文案风格', prompt: '/better-writing' }
                  ]
                })
              }]
            }
          }]
        })
      })
    });

    const res = await predictor.predict({ conversationId: convTiny, mergedItems: items, force: true });
    assert.deepEqual(res.predictions.map(p => p.name), ['better-writing']);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('stripMarkdownLinksForPrompt and compactPromptPaths clean file:// links and workspace/home prefixes', () => {
  assert.equal(
    stripMarkdownLinksForPrompt('已在 [predictor.mjs](file:///Users/demo/agy-kit/lib/predictor.mjs#L10-L20) 与 [官网](https://example.com) 更新'),
    '已在 predictor.mjs 与 [官网](https://example.com) 更新'
  );

  assert.deepEqual(
    compactPromptPaths(
      ['/Users/demo/agy-kit/lib/predictor.mjs', '/Users/demo/notes/todo.md', '/tmp/other.txt'],
      [{ path: '/Users/demo/agy-kit', name: 'agy-kit' }],
      '/Users/demo'
    ),
    ['lib/predictor.mjs', '~/notes/todo.md', '/tmp/other.txt']
  );

  assert.deepEqual(
    compactPromptPaths(
      ['/Users/demo/agy-kit/lib/a.mjs', '/Users/demo/figra/src/b.ts'],
      [
        { path: '/Users/demo/agy-kit', name: 'agy-kit' },
        { path: '/Users/demo/figra', name: 'figra' }
      ],
      '/Users/demo'
    ),
    ['agy-kit/lib/a.mjs', 'figra/src/b.ts']
  );

  const prompt = buildPredictionPrompt(
    {
      workspaces: [{ path: '/Users/demo/agy-kit', name: 'agy-kit' }],
      modifiedFilesInCurrentTurn: ['/Users/demo/agy-kit/lib/predictor.mjs'],
      modifiedFiles: ['/Users/demo/agy-kit/lib/predictor.mjs'],
      readFiles: ['/Users/demo/agy-kit/lib/context-advisor.mjs'],
      userMessages: ['改一下提示词'],
      assistantReplies: ['已更新 [predictor.mjs](file:///Users/demo/agy-kit/lib/predictor.mjs#L1-L10)。'],
      commands: []
    },
    [
      {
        id: 'global:better-writing',
        name: 'better-writing',
        displayTitle: '文案优化',
        slashCommand: '/better-writing',
        triggerMode: 'both',
        taskWeight: 'light',
        enabled: true,
        filePath: '/skills/better-writing/SKILL.md',
        displaySummary: '优化提示文案'
      }
    ]
  );
  assert.doesNotMatch(prompt, /file:\/\/\/Users\/demo/);
  assert.doesNotMatch(prompt, /\/Users\/demo\/agy-kit\//);
  assert.match(prompt, /"modifiedFilesInCurrentTurn":\["lib\/predictor\.mjs"\]/);
  assert.match(prompt, /"recentReadFiles":\["lib\/context-advisor\.mjs"\]/);
  assert.match(prompt, /已更新 predictor\.mjs。/);
  assert.match(prompt, /global:better-writing\|文案优化\|both\|light\|优化提示文案/);
});

test('normalizeLeadingSlashPrompt hoists inline commands, strips lead-ins, and protects file paths', () => {
  // Already leading (exact, uppercase, punctuation, newline)
  assert.equal(normalizeLeadingSlashPrompt('/pstack-architect 先梳理', '/pstack-architect'), '/pstack-architect 先梳理');
  assert.equal(normalizeLeadingSlashPrompt('/PSTACK-ARCHITECT 先梳理', '/pstack-architect'), '/pstack-architect 先梳理');
  assert.equal(normalizeLeadingSlashPrompt('/pstack-architect：先梳理', '/pstack-architect'), '/pstack-architect 先梳理');
  assert.equal(normalizeLeadingSlashPrompt('/compact\n保留要点', '/compact'), '/compact\n保留要点');

  // Inline Chinese & English lead-ins
  assert.equal(normalizeLeadingSlashPrompt('使用 /pstack-architect 先梳理', '/pstack-architect'), '/pstack-architect 先梳理');
  assert.equal(normalizeLeadingSlashPrompt('请使用 `/pstack-architect` 先梳理', '/pstack-architect'), '/pstack-architect 先梳理');
  assert.equal(normalizeLeadingSlashPrompt('帮我用 /pstack-architect 对比两套方案', '/pstack-architect'), '/pstack-architect 对比两套方案');
  assert.equal(
    normalizeLeadingSlashPrompt('在重构前，使用 /pstack-architect 对比两套方案', '/pstack-architect'),
    '/pstack-architect 在重构前，对比两套方案'
  );
  assert.equal(
    normalizeLeadingSlashPrompt('针对 auth.mjs 用 /pstack-architect 评估', '/pstack-architect'),
    '/pstack-architect 针对 auth.mjs 评估'
  );
  assert.equal(
    normalizeLeadingSlashPrompt('Use /pstack-architect to compare two architectures', '/pstack-architect'),
    '/pstack-architect compare two architectures'
  );
  assert.equal(normalizeLeadingSlashPrompt('请使用 /pstack-architect', '/pstack-architect'), '/pstack-architect');

  // Missing slash command
  assert.equal(normalizeLeadingSlashPrompt('先梳理两个架构方案', '/pstack-architect'), '/pstack-architect 先梳理两个架构方案');

  // File path protection (must not treat /Users/foo/pstack-architect/SKILL.md as the slash command)
  assert.equal(
    normalizeLeadingSlashPrompt('查看 /Users/foo/pstack-architect/SKILL.md', '/pstack-architect'),
    '/pstack-architect 查看 /Users/foo/pstack-architect/SKILL.md'
  );

  // Duplicate command dedupe
  assert.equal(
    normalizeLeadingSlashPrompt('使用 /pstack-architect：/pstack-architect 先梳理', '/pstack-architect'),
    '/pstack-architect 先梳理'
  );

  // Passthrough when slashCommand is empty
  assert.equal(normalizeLeadingSlashPrompt('使用自然语言处理当前任务', ''), '使用自然语言处理当前任务');

  // Compound-word non-mangling (must not strip trailing 用 from 复用)
  assert.equal(normalizeLeadingSlashPrompt('复用 /pstack-architect', '/pstack-architect'), '/pstack-architect 复用');
});

test('parsePredictionResponse, buildPredictionPrompt, and cached predictions enforce leading slash commands', async () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-predict-leading-slash-'));
  try {
    const convId = 'conv-leading-slash';
    const logsDir = join(root, 'brain', convId, '.system_generated', 'logs');
    mkdirSync(logsDir, { recursive: true });
    writeFileSync(
      join(logsDir, 'transcript.jsonl'),
      `${JSON.stringify({
        step_index: 0,
        type: 'USER_INPUT',
        status: 'DONE',
        content: '<USER_REQUEST>想先梳理两套重构架构方案</USER_REQUEST>'
      })}\n${JSON.stringify({
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        content: '我们可以先分析当前模块边界。'
      })}\n`,
      'utf8'
    );

    const items = [
      {
        id: 'plugin:agy-pstack/pstack-architect',
        name: 'pstack-architect',
        displayTitle: '架构对比',
        slashCommand: '/pstack-architect',
        source: 'plugin',
        pluginName: 'agy-pstack',
        triggerMode: 'manual',
        copilotRole: 'action',
        enabled: true,
        filePath: '/plugins/agy-pstack/skills/pstack-architect/SKILL.md',
        displaySummary: '对比两套架构方案'
      },
      {
        id: 'global:auto-helper',
        name: 'auto-helper',
        displayTitle: '自动助手',
        slashCommand: '',
        source: 'global',
        triggerMode: 'both',
        copilotRole: 'action',
        enabled: true,
        filePath: '/global/auto-helper/SKILL.md',
        displaySummary: '无斜杠命令技能'
      }
    ];

    const digest = readConversationDigest(convId, { appDataDir: root });
    const llmPrompt = buildPredictionPrompt(digest, items);
    assert.match(llmPrompt, /必须严格以 `\/命令 ` 开头/);

    const parsed = parsePredictionResponse(JSON.stringify({
      stage: '架构方案设计阶段',
      predictions: [
        {
          id: 'plugin:agy-pstack/pstack-architect',
          confidence: 'high',
          reason: '适合先出两套对比方案',
          prompt: '使用 `/pstack-architect` 先梳理两套对比方案'
        },
        {
          id: 'global:auto-helper',
          confidence: 'medium',
          reason: '无斜杠命令保持原样',
          prompt: '帮我用 auto-helper 补充上下文'
        }
      ]
    }), items);
    assert.equal(parsed.predictions[0].prompt, '/pstack-architect 先梳理两套对比方案');
    assert.equal(parsed.predictions[1].prompt, '帮我用 auto-helper 补充上下文');

    const missingSlashParsed = parsePredictionResponse(JSON.stringify({
      stage: '架构方案设计阶段',
      predictions: [
        {
          id: 'plugin:agy-pstack/pstack-architect',
          confidence: 'high',
          reason: '补全前置斜杠',
          prompt: '先梳理两套对比方案'
        }
      ]
    }), items);
    assert.equal(missingSlashParsed.predictions[0].prompt, '/pstack-architect 先梳理两套对比方案');

    // Legacy cached predictions with non-leading prompt are normalized on load
    const cacheStore = createPredictionCacheStore(root);
    cacheStore.set(convId, {
      conversationId: convId,
      transcriptSignature: digest.signature,
      channel: 'gemini',
      model: 'gemini-2.5-flash-lite',
      stage: '旧缓存阶段',
      predictions: [
        {
          id: 'plugin:agy-pstack/pstack-architect',
          name: 'pstack-architect',
          slashCommand: '/pstack-architect',
          triggerMode: 'manual',
          copilotRole: 'action',
          confidence: 'high',
          reason: '缓存里的旧话术',
          prompt: '使用 /pstack-architect 先梳理两套对比方案'
        }
      ],
      updatedAt: '2026-12-09T07:00:00.000Z'
    });

    const predictor = createSkillPredictor({
      dataDir: root,
      appDataDir: root,
      env: { GEMINI_API_KEY: 'AIza-mock' }
    });
    const status = await predictor.getStatus({ conversationId: convId, mergedItems: items });
    assert.equal(status.cachedPrediction.predictions[0].prompt, '/pstack-architect 先梳理两套对比方案');

    const cachedRes = await predictor.predict({ conversationId: convId, mergedItems: items, force: false });
    assert.equal(cachedRes.fromCache, true);
    assert.equal(cachedRes.predictions[0].prompt, '/pstack-architect 先梳理两套对比方案');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
