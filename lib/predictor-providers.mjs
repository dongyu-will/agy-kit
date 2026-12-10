import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { defaultDataDir } from './guide-store.mjs';
import { parseCreatedAtMs, readConversationDigest, VALID_CONV_ID } from './predictor-digest.mjs';
import { extractConversationSpeedFromDb } from './speed-stats.mjs';
import { createMtimeJsonStore, getAppDataDir } from './storage-utils.mjs';

const VALID_PROVIDERS = new Set(['auto', 'antigravity', 'gemini', 'openai']);
const VALID_AGY_MODELS = new Set(['flash_lite', 'flash']);
const VALID_AGY_HANDOFF_MODELS = new Set(['flash', 'pro']);
const VALID_ALL_AGY_MODELS = new Set(['flash_lite', 'flash', 'pro']);
const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash-lite';
const DEFAULT_GEMINI_HANDOFF_MODEL = 'gemini-2.5-flash';
const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';
const DEFAULT_OPENAI_HANDOFF_MODEL = 'gpt-4o';
const BUSY_EFFECTIVE_REASONS = new Set([
  'running',
  'subagents_running',
  'background_tasks_running',
  'turn_incomplete',
  'settling',
  'subagent_wakeup_pending'
]);

function maskApiKey(key) {
  const clean = String(key || '').trim();
  if (!clean) return '';
  if (clean.length <= 8) return '****';
  return `${clean.slice(0, 4)}...${clean.slice(-4)}`;
}

function sanitizeSettings(raw) {
  const input = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const provider = VALID_PROVIDERS.has(input.provider) ? input.provider : 'auto';
  const antigravityModel = VALID_AGY_MODELS.has(input.antigravityModel) ? input.antigravityModel : 'flash_lite';
  const handoffAntigravityModel = VALID_AGY_HANDOFF_MODELS.has(input.handoffAntigravityModel)
    ? input.handoffAntigravityModel
    : 'flash';
  return {
    provider,
    antigravityModel,
    handoffAntigravityModel,
    apiKey: typeof input.apiKey === 'string' ? input.apiKey.trim() : '',
    apiBaseUrl: typeof input.apiBaseUrl === 'string' ? input.apiBaseUrl.trim() : '',
    apiModel: typeof input.apiModel === 'string' ? input.apiModel.trim() : '',
    handoffApiModel: typeof input.handoffApiModel === 'string' ? input.handoffApiModel.trim() : '',
    autoPredict: Boolean(input.autoPredict),
    autoContextAdvice: Boolean(input.autoContextAdvice)
  };
}

/**
 * Resolve which LLM channel & model should be used given persisted settings and env vars.
 */
export function resolveChannelConfig(settings, env = process.env, { task = 'default' } = {}) {
  const s = sanitizeSettings(settings);
  const isHandoff = task === 'handoff';
  const antigravityModel = isHandoff
    ? s.handoffAntigravityModel
    : (task === 'context_eval' ? 'flash_lite' : s.antigravityModel);
  const geminiModel = isHandoff
    ? (s.handoffApiModel || s.apiModel || DEFAULT_GEMINI_HANDOFF_MODEL)
    : (s.apiModel || DEFAULT_GEMINI_MODEL);
  const openaiModel = isHandoff
    ? (s.handoffApiModel || s.apiModel || DEFAULT_OPENAI_HANDOFF_MODEL)
    : (s.apiModel || DEFAULT_OPENAI_MODEL);
  const agyReady = Boolean(env.ANTIGRAVITY_LS_ADDRESS && env.ANTIGRAVITY_CSRF_TOKEN);

  const buildChannel = channel => {
    if (channel === 'antigravity') {
      return { channel: 'antigravity', model: antigravityModel, apiKey: '', apiBaseUrl: '' };
    }
    if (channel === 'gemini') {
      return {
        channel: 'gemini',
        apiKey: s.apiKey || String(env.GEMINI_API_KEY || '').trim(),
        apiBaseUrl: s.apiBaseUrl || 'https://generativelanguage.googleapis.com',
        model: geminiModel
      };
    }
    if (channel === 'openai') {
      return {
        channel: 'openai',
        apiKey: s.apiKey || String(env.OPENAI_API_KEY || '').trim(),
        apiBaseUrl: s.apiBaseUrl || 'https://api.openai.com/v1',
        model: openaiModel
      };
    }
    return { channel: 'none', model: '', apiKey: '', apiBaseUrl: '' };
  };

  if (s.provider === 'antigravity') return buildChannel(agyReady ? 'antigravity' : 'none');
  if (s.provider === 'gemini' || s.provider === 'openai') return buildChannel(s.provider);

  if (s.apiKey) {
    const looksOpenAi =
      (s.apiBaseUrl && !s.apiBaseUrl.includes('generativelanguage.googleapis.com')) ||
      s.apiKey.startsWith('sk-');
    return buildChannel(looksOpenAi ? 'openai' : 'gemini');
  }
  if (env.GEMINI_API_KEY) return buildChannel('gemini');
  if (env.OPENAI_API_KEY) return buildChannel('openai');
  return buildChannel(agyReady ? 'antigravity' : 'none');
}

/**
 * Persistent settings store for predictor model channel and auto-predict preferences.
 */
export function createPredictorSettingsStore(dataDir = defaultDataDir()) {
  const store = createMtimeJsonStore({
    filePath: join(dataDir, 'settings.json'),
    defaultValue: () => sanitizeSettings({}),
    parse: parsed => sanitizeSettings(parsed),
    serialize: state => ({ version: 1, ...state }),
    logTag: '[agy-skill-guide]'
  });

  const toPublicSettings = (state, env = process.env) => {
    const resolved = resolveChannelConfig(state, env);
    const resolvedHandoff = resolveChannelConfig(state, env, { task: 'handoff' });
    const envKeyHint = env.GEMINI_API_KEY ? 'gemini' : (env.OPENAI_API_KEY ? 'openai' : '');
    return {
      provider: state.provider,
      antigravityModel: state.antigravityModel,
      handoffAntigravityModel: state.handoffAntigravityModel,
      apiBaseUrl: state.apiBaseUrl,
      apiModel: state.apiModel,
      handoffApiModel: state.handoffApiModel,
      autoPredict: state.autoPredict,
      autoContextAdvice: state.autoContextAdvice,
      hasApiKey: Boolean(state.apiKey),
      apiKeyMask: maskApiKey(state.apiKey),
      envKeyHint,
      antigravityAvailable: Boolean(env.ANTIGRAVITY_LS_ADDRESS && env.ANTIGRAVITY_CSRF_TOKEN),
      effectiveChannel: resolved.channel,
      effectiveModel: resolved.model,
      effectiveHandoffChannel: resolvedHandoff.channel,
      effectiveHandoffModel: resolvedHandoff.model
    };
  };

  return {
    filePath: store.filePath,
    getRaw() {
      return { ...store.get() };
    },
    getPublic(env = process.env) {
      return toPublicSettings(store.get(), env);
    },
    update(patch = {}, env = process.env) {
      const nextState = store.update(state => {
        const input = patch && typeof patch === 'object' ? patch : {};
        const next = { ...state };
        if (VALID_PROVIDERS.has(input.provider)) next.provider = input.provider;
        if (VALID_AGY_MODELS.has(input.antigravityModel)) next.antigravityModel = input.antigravityModel;
        if (VALID_AGY_HANDOFF_MODELS.has(input.handoffAntigravityModel)) {
          next.handoffAntigravityModel = input.handoffAntigravityModel;
        }
        if (typeof input.apiBaseUrl === 'string') next.apiBaseUrl = input.apiBaseUrl.trim();
        if (typeof input.apiModel === 'string') next.apiModel = input.apiModel.trim();
        if (typeof input.handoffApiModel === 'string') next.handoffApiModel = input.handoffApiModel.trim();
        if (typeof input.autoPredict === 'boolean') next.autoPredict = input.autoPredict;
        if (typeof input.autoContextAdvice === 'boolean') next.autoContextAdvice = input.autoContextAdvice;
        if (input.clearApiKey === true) {
          next.apiKey = '';
        } else if (typeof input.apiKey === 'string' && input.apiKey.trim()) {
          next.apiKey = input.apiKey.trim();
        }
        return sanitizeSettings(next);
      });
      return toPublicSettings(nextState, env);
    }
  };
}

async function fetchJsonWithTimeout(url, { fetchImpl = fetch, timeoutMs = 20000, headers, body, label }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      signal: controller.signal,
      headers,
      body: JSON.stringify(body)
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`${label} 请求失败 (${res.status}): ${errText.slice(0, 180)}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function emitUsageIfPresent(onUsage, { inputTokens = 0, outputTokens = 0, cachedTokens = 0, thinkingTokens = 0, totalTokens = 0 }) {
  if (typeof onUsage !== 'function') return;
  if (inputTokens > 0 || outputTokens > 0 || totalTokens > 0) {
    onUsage({ inputTokens, outputTokens, cachedTokens, thinkingTokens, totalTokens });
  }
}

/**
 * Call Gemini REST generateContent API directly.
 */
export async function callGeminiApi(
  promptText,
  {
    apiKey,
    apiBaseUrl = 'https://generativelanguage.googleapis.com',
    apiModel = 'gemini-2.5-flash-lite',
    fetchImpl = fetch,
    timeoutMs = 20000,
    disableThinking = false,
    onUsage = null
  } = {}
) {
  if (!apiKey) throw new Error('未配置 Gemini API Key');
  const base = (apiBaseUrl || 'https://generativelanguage.googleapis.com').replace(/\/+$/, '');
  const model = apiModel || 'gemini-2.5-flash-lite';
  const url = `${base}/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const generationConfig = {
    responseMimeType: 'application/json',
    temperature: 0.2
  };
  if (disableThinking && /^gemini-2\.5-flash/i.test(model)) {
    generationConfig.thinkingConfig = { thinkingBudget: 0 };
  }

  const data = await fetchJsonWithTimeout(url, {
    fetchImpl,
    timeoutMs,
    label: 'Gemini API',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey
    },
    body: {
      contents: [{ role: 'user', parts: [{ text: promptText }] }],
      generationConfig
    }
  });
  const parts = data?.candidates?.[0]?.content?.parts;
  const text = Array.isArray(parts) ? parts.map(p => p?.text || '').join('') : '';
  if (!text.trim()) throw new Error('Gemini API 返回内容为空');
  const um = data?.usageMetadata;
  if (um && typeof um === 'object') {
    emitUsageIfPresent(onUsage, {
      inputTokens: Number(um.promptTokenCount || 0) || 0,
      outputTokens: Number(um.candidatesTokenCount || 0) || 0,
      cachedTokens: Number(um.cachedContentTokenCount || 0) || 0,
      thinkingTokens: Number(um.thoughtsTokenCount || 0) || 0,
      totalTokens: Number(um.totalTokenCount || 0) || 0
    });
  }
  return text;
}

/**
 * Call an OpenAI-compatible chat/completions endpoint directly.
 */
export async function callOpenAiCompatibleApi(
  promptText,
  {
    apiKey,
    apiBaseUrl = 'https://api.openai.com/v1',
    apiModel = 'gpt-4o-mini',
    fetchImpl = fetch,
    timeoutMs = 20000,
    onUsage = null
  } = {}
) {
  if (!apiKey) throw new Error('未配置 OpenAI 兼容 API Key');
  const base = (apiBaseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const model = apiModel || 'gpt-4o-mini';
  const url = `${base}/chat/completions`;

  const data = await fetchJsonWithTimeout(url, {
    fetchImpl,
    timeoutMs,
    label: 'OpenAI API',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`
    },
    body: {
      model,
      temperature: 0.2,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: 'You are a concise assistant that outputs strictly valid JSON.' },
        { role: 'user', content: promptText }
      ]
    }
  });
  const content = data?.choices?.[0]?.message?.content;
  const text = typeof content === 'string'
    ? content
    : (Array.isArray(content) ? content.map(c => c?.text || '').join('') : '');
  if (!text.trim()) throw new Error('OpenAI API 返回内容为空');
  const u = data?.usage;
  if (u && typeof u === 'object') {
    emitUsageIfPresent(onUsage, {
      inputTokens: Number(u.prompt_tokens || 0) || 0,
      outputTokens: Number(u.completion_tokens || 0) || 0,
      cachedTokens: Number(u.prompt_tokens_details?.cached_tokens || 0) || 0,
      thinkingTokens: Number(u.completion_tokens_details?.reasoning_tokens || 0) || 0,
      totalTokens: Number(u.total_tokens || 0) || 0
    });
  }
  return text;
}

export async function callConversationService(method, body, { env = process.env, fetchImpl = fetch } = {}) {
  const lsAddr = env.ANTIGRAVITY_LS_ADDRESS;
  const csrf = env.ANTIGRAVITY_CSRF_TOKEN;
  if (!lsAddr || !csrf) {
    throw new Error('当前环境缺少 Antigravity 本地服务凭据');
  }
  const url = `http://${lsAddr}/product.v1.ConversationService/${method}`;
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Connect-Protocol-Version': '1',
      'x-antigravity-csrf-token': csrf
    },
    body: JSON.stringify(body)
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`ConversationService.${method} 失败 (${res.status}): ${text.slice(0, 160)}`);
  }
  return res.json();
}

/**
 * Query current conversation's runState, projectId, parentConversationId,
 * and state updateTime via ConversationService.GetConversation.
 */
export async function getConversationInfo(conversationId, { env = process.env, fetchImpl = fetch } = {}) {
  const emptyInfo = {
    ok: false,
    runState: '',
    projectId: '',
    environmentId: '',
    parentConversationId: '',
    updateTime: ''
  };
  if (!conversationId || !env.ANTIGRAVITY_LS_ADDRESS || !env.ANTIGRAVITY_CSRF_TOKEN) {
    return emptyInfo;
  }
  try {
    const data = await callConversationService('GetConversation', { conversationId }, { env, fetchImpl });
    return {
      ok: true,
      runState: String(data?.state?.runState || ''),
      projectId: String(data?.metadata?.projectId || ''),
      environmentId: String(data?.metadata?.environmentId || ''),
      parentConversationId: String(data?.metadata?.parentConversationId || ''),
      updateTime: String(data?.state?.updateTime || '')
    };
  } catch {
    return emptyInfo;
  }
}

/**
 * Inspect whether a conversation and its active subagents/background tasks are truly idle
 * and ready for auto-prediction.
 */
export async function inspectConversationActivity({
  conversationId = '',
  digest,
  env = process.env,
  home = homedir(),
  appDataDir = getAppDataDir({ home, env }),
  fetchImpl = fetch,
  nowMs = Date.now(),
  idleSettleMs = 3000
} = {}) {
  const info = conversationId
    ? await getConversationInfo(conversationId, { env, fetchImpl })
    : { runState: '', projectId: '', parentConversationId: '', updateTime: '' };
  const runState = info.runState;
  const parentConversationId = info.parentConversationId;
  const isSubagentConversation = Boolean(parentConversationId && parentConversationId !== conversationId);
  const hasTranscript = Boolean(digest?.exists && (digest.userMessages?.length > 0 || digest.assistantReplies?.length > 0));

  if (isSubagentConversation) {
    return {
      hasTranscript,
      runState,
      effectiveRunState: runState,
      readyForAutoPredict: false,
      busyReason: 'subagent_conversation',
      isSubagentConversation: true,
      parentConversationId,
      turnCompleted: Boolean(digest?.turnCompleted),
      activeSubagentCount: 0,
      activeBackgroundTaskCount: Array.isArray(digest?.pendingBackgroundTasks)
        ? digest.pendingBackgroundTasks.length
        : 0
    };
  }

  let activeSubagentCount = 0;
  let latestChildUpdateMs = 0;

  if (
    conversationId &&
    runState === 'RUN_STATE_IDLE' &&
    env.ANTIGRAVITY_LS_ADDRESS &&
    env.ANTIGRAVITY_CSRF_TOKEN
  ) {
    const visited = new Set([conversationId]);
    let frontier = (digest?.subagentIds || []).filter(id => {
      if (!id || visited.has(id) || !VALID_CONV_ID.test(id)) return false;
      visited.add(id);
      return true;
    }).slice(0, 20);

    for (let depth = 1; depth <= 3 && frontier.length > 0; depth += 1) {
      const batch = frontier;
      frontier = [];
      const infos = await Promise.all(batch.map(async id => ({
        id,
        info: await getConversationInfo(id, { env, fetchImpl })
      })));

      for (const { id, info: childInfo } of infos) {
        if (childInfo.parentConversationId) {
          visited.add(childInfo.parentConversationId);
        }
        if (childInfo.runState === 'RUN_STATE_RUNNING' || childInfo.runState === 'RUN_STATE_CANCELLING') {
          activeSubagentCount += 1;
        }
        const childUpdateMs = parseCreatedAtMs(childInfo.updateTime);
        if (childUpdateMs > latestChildUpdateMs) {
          latestChildUpdateMs = childUpdateMs;
        }
        if (depth < 3 && visited.size < 20) {
          const childDigest = readConversationDigest(id, { home, env, appDataDir });
          for (const grandId of childDigest.subagentIds || []) {
            if (!grandId || visited.has(grandId) || !VALID_CONV_ID.test(grandId)) continue;
            if (visited.size >= 20) break;
            visited.add(grandId);
            frontier.push(grandId);
          }
        }
      }
    }

    if (activeSubagentCount === 0 && digest?.hasSwarmOrWorkflowInTurn) {
      try {
        const listed = await callConversationService('ListConversations', {
          parentConversationId: conversationId,
          pageSize: 30,
          includeArchived: true
        }, { env, fetchImpl });
        for (const c of listed?.conversations || []) {
          const cState = String(c?.state?.runState || '');
          if (cState === 'RUN_STATE_RUNNING' || cState === 'RUN_STATE_CANCELLING') {
            activeSubagentCount += 1;
          }
          const cUpdateMs = parseCreatedAtMs(c?.state?.updateTime);
          if (cUpdateMs > latestChildUpdateMs) {
            latestChildUpdateMs = cUpdateMs;
          }
        }
      } catch {}
    }
  }

  const activeBackgroundTaskCount = Array.isArray(digest?.pendingBackgroundTasks)
    ? digest.pendingBackgroundTasks.length
    : 0;

  let busyReason = '';
  let readyForAutoPredict = false;

  if (!hasTranscript) {
    busyReason = 'no_transcript';
  } else if (runState === 'RUN_STATE_RUNNING' || runState === 'RUN_STATE_CANCELLING') {
    busyReason = 'running';
  } else if (runState !== 'RUN_STATE_IDLE') {
    busyReason = 'unknown_state';
  } else if (activeSubagentCount > 0) {
    busyReason = 'subagents_running';
  } else if (activeBackgroundTaskCount > 0) {
    busyReason = 'background_tasks_running';
  } else if (!digest.turnCompleted) {
    busyReason = 'turn_incomplete';
  } else if (idleSettleMs > 0 && digest.mtimeMs > 0 && (nowMs - digest.mtimeMs) < idleSettleMs) {
    busyReason = 'settling';
  } else if (
    idleSettleMs > 0 &&
    latestChildUpdateMs > digest.mtimeMs &&
    (nowMs - latestChildUpdateMs) < Math.max(idleSettleMs * 2, 6000)
  ) {
    busyReason = 'subagent_wakeup_pending';
  } else {
    readyForAutoPredict = true;
  }

  const effectiveRunState = BUSY_EFFECTIVE_REASONS.has(busyReason) ? 'RUN_STATE_RUNNING' : runState;

  return {
    hasTranscript,
    runState,
    effectiveRunState,
    readyForAutoPredict,
    busyReason,
    isSubagentConversation: false,
    parentConversationId,
    turnCompleted: Boolean(digest?.turnCompleted),
    activeSubagentCount,
    activeBackgroundTaskCount
  };
}

function readFullPlannerReply(fullPath, targetStepIndex = null) {
  if (!existsSync(fullPath)) return '';
  try {
    const lines = readFileSync(fullPath, 'utf8').split('\n');
    const hasTarget = targetStepIndex !== null && targetStepIndex !== undefined;
    for (let i = lines.length - 1; i >= 0; i -= 1) {
      const line = lines[i].trim();
      if (!line) continue;
      try {
        const obj = JSON.parse(line);
        if (obj?.type !== 'PLANNER_RESPONSE' || typeof obj.content !== 'string' || !obj.content.trim()) {
          continue;
        }
        if (hasTarget && obj.step_index !== targetStepIndex) {
          continue;
        }
        return obj.content.trim();
      } catch {}
    }
  } catch {}
  return '';
}

function readLatestPlannerReply(transcriptPath, { allowTruncatedFallback = false } = {}) {
  if (!existsSync(transcriptPath)) return '';
  try {
    const lines = readFileSync(transcriptPath, 'utf8').split('\n');
    for (let i = lines.length - 1; i >= 0; i -= 1) {
      const line = lines[i].trim();
      if (!line) continue;
      try {
        const obj = JSON.parse(line);
        if (obj?.type === 'PLANNER_RESPONSE' && typeof obj.content === 'string' && obj.content.trim()) {
          const isTruncated = Array.isArray(obj.truncated_fields) && obj.truncated_fields.includes('content');
          if (isTruncated) {
            const fullPath = join(dirname(transcriptPath), 'transcript_full.jsonl');
            const fullReply = readFullPlannerReply(fullPath, obj.step_index);
            if (fullReply) return fullReply;
            return allowTruncatedFallback ? obj.content.trim() : '';
          }
          return obj.content.trim();
        }
      } catch {}
    }
  } catch {}
  return '';
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function readAntigravityTempUsage(appDataDir, tempId, transcriptPath) {
  if (appDataDir && tempId) {
    const dbPath = join(appDataDir, 'conversations', `${tempId}.db`);
    const extracted = extractConversationSpeedFromDb(dbPath);
    if (extracted && Array.isArray(extracted.llm) && extracted.llm.length > 0) {
      let inputTokens = 0;
      let outputTokens = 0;
      let cachedTokens = 0;
      let thinkingTokens = 0;
      let resolvedModelLabel = '';
      for (const row of extracted.llm) {
        outputTokens += Number(row[4] || 0) || 0;
        inputTokens += Number(row[5] || 0) || 0;
        cachedTokens += Number(row[6] || 0) || 0;
        thinkingTokens += Number(row[7] || 0) || 0;
        const modelStr = String(extracted.models?.[row[8]] || '');
        const sepIdx = modelStr.indexOf('|');
        const lbl = sepIdx >= 0 ? modelStr.slice(sepIdx + 1) : '';
        if (lbl && lbl !== '未知模型') resolvedModelLabel = lbl;
      }
      if (inputTokens > 0 || outputTokens > 0) {
        return {
          inputTokens,
          outputTokens,
          cachedTokens,
          thinkingTokens,
          totalTokens: inputTokens + outputTokens + thinkingTokens,
          resolvedModelLabel
        };
      }
    }
  }

  if (transcriptPath && existsSync(transcriptPath)) {
    try {
      let inputTokens = 0;
      let outputTokens = 0;
      let cachedTokens = 0;
      let thinkingTokens = 0;
      let resolvedModelLabel = '';
      for (const line of readFileSync(transcriptPath, 'utf8').split('\n')) {
        if (!line || !line.trim()) continue;
        try {
          const obj = JSON.parse(line);
          if (obj?.type !== 'PLANNER_RESPONSE') continue;
          inputTokens += Number(obj.input_tokens || 0) || 0;
          outputTokens += Number(obj.output_tokens || 0) || 0;
          cachedTokens += Number(obj.cache_read_tokens || 0) || 0;
          thinkingTokens += Number(obj.thinking_tokens || 0) || 0;
          if (typeof obj.model === 'string' && obj.model.trim()) {
            resolvedModelLabel = obj.model.trim();
          }
        } catch {}
      }
      if (inputTokens > 0 || outputTokens > 0) {
        return {
          inputTokens,
          outputTokens,
          cachedTokens,
          thinkingTokens,
          totalTokens: inputTokens + outputTokens + thinkingTokens,
          resolvedModelLabel
        };
      }
    } catch {}
  }

  return null;
}

/**
 * Silently invoke Antigravity's built-in lightweight model (flash_lite / flash)
 * in a temporary archived conversation, read its JSON reply, and always delete it.
 */
export async function callAntigravityModel(
  promptText,
  {
    env = process.env,
    home = homedir(),
    appDataDir = getAppDataDir({ home, env }),
    model = 'flash_lite',
    fetchImpl = fetch,
    pollIntervalMs = 150,
    timeoutMs = 30000,
    title = '[Skill Guide Predict]',
    tags = ['agy-skill-guide-predict'],
    onUsage = null
  } = {}
) {
  const created = await callConversationService('CreateConversation', {
    title,
    model: VALID_ALL_AGY_MODELS.has(model) ? model : 'flash_lite',
    tags: Array.isArray(tags) && tags.length > 0 ? tags : ['agy-skill-guide-predict'],
    prompt: [{ text: promptText }]
  }, { env, fetchImpl });

  const tempId = created?.conversation?.id || created?.id || '';
  if (!tempId) {
    throw new Error('创建临时预测会话失败');
  }

  const archivePromise = callConversationService('UpdateConversation', {
    conversationId: tempId,
    annotations: { archived: true }
  }, { env, fetchImpl }).catch(() => {});

  try {
    const deadline = Date.now() + timeoutMs;
    let finalState = '';
    while (Date.now() < deadline) {
      await sleep(pollIntervalMs);
      const conv = await callConversationService('GetConversation', { conversationId: tempId }, { env, fetchImpl });
      finalState = String(conv?.state?.runState || '');
      if (finalState === 'RUN_STATE_IDLE' || finalState === 'RUN_STATE_CANCELLING') {
        break;
      }
    }

    if (finalState !== 'RUN_STATE_IDLE') {
      throw new Error('内置模型响应超时，请稍后重试');
    }

    const transcriptPath = join(appDataDir, 'brain', tempId, '.system_generated', 'logs', 'transcript.jsonl');
    let reply = '';
    for (let attempt = 0; attempt < 6; attempt += 1) {
      reply = readLatestPlannerReply(transcriptPath, { allowTruncatedFallback: attempt === 5 });
      if (reply) break;
      await sleep(100);
    }

    if (!reply) {
      throw new Error('未读取到内置模型的预测输出');
    }
    if (typeof onUsage === 'function') {
      const usage = readAntigravityTempUsage(appDataDir, tempId, transcriptPath);
      if (usage) onUsage(usage);
    }
    return reply;
  } finally {
    await archivePromise;
    await callConversationService('DeleteConversation', { conversationId: tempId }, { env, fetchImpl }).catch(() => {});
  }
}
