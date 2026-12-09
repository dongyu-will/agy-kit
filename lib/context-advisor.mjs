import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { formatModelLabel, normalizeModelSlug } from './conversation-utils.mjs';
import { defaultDataDir } from './guide-store.mjs';
import {
  callConversationService,
  compactPromptPaths,
  createSkillPredictor,
  extractJsonObject,
  getConversationInfo,
  inspectConversationActivity,
  readConversationDigest,
  stripMarkdownLinksForPrompt
} from './predictor.mjs';
import { formatContextTokens } from './speed-stats.mjs';
import { normalizeRunUsage } from './run-history.mjs';
import { createBoundedJsonMapStore, getAppDataDir, statOf } from './storage-utils.mjs';

export const CONTEXT_EVAL_TOKENS_THRESHOLD = 120000;
export const CONTEXT_CRITICAL_TOKENS_THRESHOLD = 260000;
export const CONTEXT_EVAL_TURNS_THRESHOLD = 12;
const CONTEXT_EVAL_TTFT_DEGRADED_MS = 8000;
const CONTEXT_EVAL_LOW_CACHE_RATIO = 40;
const CONTEXT_EVAL_RECENT_ERRORS_THRESHOLD = 4;
const CONTEXT_EVAL_LARGE_OUTPUTS_THRESHOLD = 6;
const CONTEXT_EVAL_NOISE_MIN_CHARS = 18000;
const CONTEXT_EVAL_NOISE_RATIO_THRESHOLD = 75;
const CONTEXT_EVAL_IMAGES_THRESHOLD = 2;
const CONTEXT_EVAL_IMAGES_MIN_TOKENS = 80000;
const CONTEXT_EVAL_IMAGES_HARD_THRESHOLD = 4;
const CONTEXT_EVAL_REPEATED_COMPACT_THRESHOLD = 2;
const CONTEXT_EVAL_REPEATED_COMPACT_MIN_TURNS = 4;
const CONTEXT_EVAL_COOLDOWN_TURNS = 2;
const CONTEXT_EVAL_COOLDOWN_TOKENS_DELTA = 40000;
const CONTEXT_SURFACE_MIN_CONFIDENCE = 0.65;
const VALID_HANDOFF_MODELS = new Set(['flash_lite', 'flash', 'pro']);

const VALID_ACTIONS = new Set(['keep', 'compact', 'handoff']);
const VALID_TIMINGS = new Set(['now', 'after_current_step']);

function clampSingleLine(value, maxLen) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  return text.length > maxLen ? text.slice(0, maxLen).trim() : text;
}

function deriveDefaultHandoffTitle(digest) {
  const first = clampSingleLine(digest?.firstUserMessage || digest?.userMessages?.[0] || '', 42);
  return first ? `交接：${first}` : '任务交接';
}

/**
 * Resolve model-tier context thresholds (Flash vs Pro) from a raw model slug or display label.
 */
export function resolveModelContextProfile(rawModel = '') {
  const slug = normalizeModelSlug(rawModel);
  const hasModel = Boolean(slug && slug !== 'unknown');
  const modelKey = hasModel ? slug : '';
  const modelLabel = hasModel ? formatModelLabel(slug) : '';
  const isPro = Boolean(
    hasModel && (
      slug.includes('opus') ||
      slug.startsWith('gemini-4-') ||
      slug.includes('orchestrator') ||
      (/(?:^|-)pro(?:-|$)/.test(slug) && !slug.includes('flash'))
    )
  );

  if (isPro) {
    return {
      tier: 'pro',
      tierLabel: 'Pro 档',
      modelKey,
      modelLabel,
      warnTokens: 160000,
      criticalTokens: 280000,
      lowCacheMinTokens: 100000,
      cooldownTokensDelta: 50000
    };
  }

  return {
    tier: 'flash',
    tierLabel: 'Flash 档',
    modelKey,
    modelLabel,
    warnTokens: CONTEXT_EVAL_TOKENS_THRESHOLD,
    criticalTokens: 240000,
    lowCacheMinTokens: 80000,
    cooldownTokensDelta: CONTEXT_EVAL_COOLDOWN_TOKENS_DELTA
  };
}

/**
 * Evaluate deterministic rule gates to decide whether the small model should assess
 * context compaction or conversation handoff.
 */
export function evaluateContextGate({ digest, metrics = null, lastEvaluated = null } = {}) {
  const profile = resolveModelContextProfile(metrics?.latestModelKey || metrics?.latestModelLabel || '');
  const promptTokens = Math.max(0, Number(metrics?.latestPromptTokens || 0) || 0);
  const formattedTokens = formatContextTokens(promptTokens);
  const userTurns = Math.max(0, Number(digest?.userTurnCount || 0) || 0);
  const turnsSinceLastCompact = Math.max(0, Number(digest?.turnsSinceLastCompact ?? userTurns) || 0);
  const compactCount = Math.max(0, Number(digest?.compactCount || 0) || 0);
  const toolOutputChars = Math.max(0, Number(digest?.toolOutputChars || 0) || 0);
  const toolNoiseRatio = Math.max(0, Number(digest?.toolNoiseRatio || 0) || 0);
  const largeToolOutputCount = Math.max(0, Number(digest?.largeToolOutputCount || 0) || 0);
  const imageCount = Math.max(0, Number(digest?.imageCount || 0) || 0);
  const medianTtftMs = Math.max(0, Number(metrics?.medianTtftMs || 0) || 0);
  const p90TtftMs = Math.max(0, Number(metrics?.p90TtftMs || 0) || 0);
  const hasMeasuredCache = metrics?.cacheHitRatio !== undefined &&
    metrics?.cacheHitRatio !== null &&
    Number.isFinite(Number(metrics.cacheHitRatio));
  const cacheHitRatio = hasMeasuredCache ? Math.max(0, Number(metrics.cacheHitRatio)) : 0;
  const llmCount = Math.max(0, Number(metrics?.llmCount || 0) || 0);
  const errorCount = Math.max(0, Number(metrics?.errorCount || 0) || 0);
  const recentErrorCount = Math.max(0, Number(digest?.recentErrorCount || 0) || 0);
  const speedStatus = String(metrics?.status || 'idle');
  const effectiveTps = Math.max(0, Number(metrics?.effectiveTps || 0) || 0);
  const medianLatencyMs = Math.max(0, Number(metrics?.medianLatencyMs || 0) || 0);

  const triggers = [];
  const triggerLabels = [];

  if (promptTokens >= profile.warnTokens) {
    triggers.push('high_tokens');
    triggerLabels.push(
      profile.modelKey
        ? `上下文达 ${formattedTokens}（${profile.tierLabel}线 ${formatContextTokens(profile.warnTokens)}）`
        : `上下文达 ${formattedTokens}`
    );
  }
  if (turnsSinceLastCompact >= CONTEXT_EVAL_TURNS_THRESHOLD) {
    triggers.push('many_turns');
    triggerLabels.push(`连续 ${turnsSinceLastCompact} 轮未压缩`);
  }
  if (llmCount >= 3 && medianTtftMs >= CONTEXT_EVAL_TTFT_DEGRADED_MS) {
    triggers.push('slow_ttft');
    triggerLabels.push(`首字中位 ${(medianTtftMs / 1000).toFixed(1)}s`);
  }
  if (llmCount >= 4 && promptTokens >= profile.lowCacheMinTokens && hasMeasuredCache && cacheHitRatio < CONTEXT_EVAL_LOW_CACHE_RATIO) {
    triggers.push('low_cache');
    triggerLabels.push(`缓存命中 ${cacheHitRatio}%`);
  }
  if (recentErrorCount >= CONTEXT_EVAL_RECENT_ERRORS_THRESHOLD) {
    triggers.push('error_loop');
    triggerLabels.push(`近期异常 ${recentErrorCount} 次`);
  }
  if (
    speedStatus === 'degraded' &&
    (medianTtftMs >= CONTEXT_EVAL_TTFT_DEGRADED_MS ||
      (effectiveTps > 0 && effectiveTps < 20) ||
      medianLatencyMs >= 25000)
  ) {
    triggers.push('speed_degraded');
    triggerLabels.push('响应速度降级');
  }
  if (
    userTurns >= 3 &&
    (largeToolOutputCount >= CONTEXT_EVAL_LARGE_OUTPUTS_THRESHOLD ||
      (toolOutputChars >= CONTEXT_EVAL_NOISE_MIN_CHARS && toolNoiseRatio >= CONTEXT_EVAL_NOISE_RATIO_THRESHOLD))
  ) {
    triggers.push('high_noise');
    triggerLabels.push(`工具噪声 ${toolNoiseRatio}%（大输出 ${largeToolOutputCount} 次）`);
  }
  if (
    (imageCount >= CONTEXT_EVAL_IMAGES_THRESHOLD && promptTokens >= CONTEXT_EVAL_IMAGES_MIN_TOKENS) ||
    imageCount >= CONTEXT_EVAL_IMAGES_HARD_THRESHOLD
  ) {
    triggers.push('heavy_images');
    triggerLabels.push(`含 ${imageCount} 张图片上下文`);
  }
  if (compactCount >= CONTEXT_EVAL_REPEATED_COMPACT_THRESHOLD && turnsSinceLastCompact >= CONTEXT_EVAL_REPEATED_COMPACT_MIN_TURNS) {
    triggers.push('repeated_compact');
    triggerLabels.push(`已压缩 ${compactCount} 次（易摘要失真）`);
  }

  let shouldAutoEvaluate = Boolean(
    digest?.exists &&
    (digest.userMessages?.length > 0 || digest.assistantReplies?.length > 0) &&
    triggers.length > 0
  );

  if (shouldAutoEvaluate && digest?.hasCompacted && turnsSinceLastCompact < 3 && promptTokens < profile.warnTokens) {
    shouldAutoEvaluate = false;
  }

  if (shouldAutoEvaluate && lastEvaluated) {
    if (lastEvaluated.transcriptSignature && lastEvaluated.transcriptSignature === digest.signature) {
      shouldAutoEvaluate = false;
    } else {
      const prevTurns = Number(lastEvaluated.userTurnCount || 0);
      const prevTokens = Number(lastEvaluated.promptTokens || 0);
      const turnsDelta = userTurns - prevTurns;
      const tokensDelta = promptTokens - prevTokens;
      const crossedCritical = promptTokens >= profile.criticalTokens && prevTokens < profile.criticalTokens;
      if (turnsDelta < CONTEXT_EVAL_COOLDOWN_TURNS && tokensDelta < profile.cooldownTokensDelta && !crossedCritical) {
        shouldAutoEvaluate = false;
      }
    }
  }

  return {
    shouldAutoEvaluate,
    triggers,
    triggerLabels,
    profile,
    metrics: {
      promptTokens,
      formattedTokens,
      userTurns,
      turnsSinceLastCompact,
      compactCount,
      toolNoiseRatio,
      largeToolOutputCount,
      imageCount,
      modelTier: profile.tier,
      modelTierLabel: profile.tierLabel,
      modelLabel: profile.modelLabel,
      warnTokens: profile.warnTokens,
      criticalTokens: profile.criticalTokens,
      medianTtftMs,
      p90TtftMs,
      cacheHitRatio,
      llmCount,
      errorCount,
      recentErrorCount,
      speedStatus
    }
  };
}

/**
 * Build a compact JSON-only prompt asking the lightweight model whether to keep going,
 * compact context, or hand off to a fresh conversation.
 */
export function buildContextEvaluationPrompt(digest, gate) {
  const m = gate?.metrics || {};
  const payload = {
    metrics: {
      promptTokens: m.promptTokens || 0,
      formattedTokens: m.formattedTokens || '0',
      modelTier: m.modelTier || 'flash',
      modelLabel: m.modelLabel || '',
      warnTokens: m.warnTokens || CONTEXT_EVAL_TOKENS_THRESHOLD,
      criticalTokens: m.criticalTokens || CONTEXT_CRITICAL_TOKENS_THRESHOLD,
      userTurns: m.userTurns || 0,
      turnsSinceLastCompact: m.turnsSinceLastCompact || 0,
      compactCount: m.compactCount || 0,
      hasCompactedBefore: Boolean(digest?.hasCompacted),
      toolNoiseRatio: m.toolNoiseRatio || 0,
      largeToolOutputCount: m.largeToolOutputCount || 0,
      imageCount: m.imageCount || 0,
      medianTtftMs: m.medianTtftMs || 0,
      cacheHitRatio: m.cacheHitRatio || 0,
      recentErrorCount: m.recentErrorCount || 0,
      speedErrorCount: m.errorCount || 0,
      speedStatus: m.speedStatus || 'idle'
    },
    triggers: Array.isArray(gate?.triggerLabels) ? gate.triggerLabels : [],
    firstUserMessage: clampSingleLine(stripMarkdownLinksForPrompt(digest?.firstUserMessage || ''), 300),
    recentUserMessages: (digest?.userMessages || []).slice(-6).map(u => clampSingleLine(stripMarkdownLinksForPrompt(u), 240)),
    recentAssistantReplies: (digest?.assistantReplies || []).slice(-3).map(a => clampSingleLine(stripMarkdownLinksForPrompt(a), 320)),
    modifiedFiles: compactPromptPaths((digest?.modifiedFiles || []).slice(-10), digest?.workspaces),
    recentCommands: (digest?.commands || []).slice(-6),
    usedSlashCommands: (digest?.usedSlashCommands || []).slice(-8)
  };

  return [
    '你是 Antigravity 对话上下文健康度顾问。',
    '严格要求：不要调用任何工具，不要读取或修改任何文件，直接仅输出一个合法的 JSON 对象（不要加任何 Markdown 代码块以外的多余解释）。',
    '',
    '请基于下面精简的对话摘要与性能指标，判断当前对话更适合继续、压缩上下文还是新开窗口交接：',
    '- "keep": 仍在同一紧凑子任务关键步骤中（如刚定位问题正改到一半、或强依赖前几轮细节），此时压缩或切换会打断节奏。',
    '- "compact": 同一主线任务还需继续推进，且当前正好落在一个自然断点（刚完成一小步/测试通过/方案刚确定），前文积累了大量过期日志或探索过程（如 toolNoiseRatio>=75% / 大输出较多 / 含图片噪声），适合执行 /compact。',
    '- "handoff": 满足以下之一时推荐新开窗口交接：1) 话题或任务阶段已明显切换，旧上下文主要成噪声；2) 陷入反复试错/推翻重来的上下文中毒状态，压缩反而会保留错误假设；3) 同一窗口已反复 /compact 多次（compactCount>=2）易发生摘要失真；4) 当前阶段已彻底收口（提交/验证完成）或上下文已达临界线继续堆叠代价过高。',
    '',
    '字段规范：',
    '- action: "keep" | "compact" | "handoff"',
    '- timing: "now"（当前就是合适断点/立即切换） | "after_current_step"（先完成手头这一步再操作）',
    '- confidence: 0 到 1 的小数（如 0.85）',
    '- reason: 1 句简洁大白话中文理由（<= 80 字，结合任务进度或性能信号，不要空洞套话）',
    '- compactFocus: 当 action 为 "compact" 时，给出一句给 /compact 的保留焦点（<= 50 字，否则留空字符串 ""）',
    '- handoffHint: 当 action 为 "handoff" 时，给出一句交接重点提示（<= 60 字，否则留空字符串 ""）',
    '',
    '输出 JSON 格式：',
    '{',
    '  "action": "keep",',
    '  "timing": "now",',
    '  "confidence": 0.78,',
    '  "reason": "...",',
    '  "compactFocus": "",',
    '  "handoffHint": ""',
    '}',
    '',
    '对话摘要与指标：',
    JSON.stringify(payload)
  ].join('\n');
}

function normalizeConfidence(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const normalized = raw > 1 && raw <= 100 ? raw / 100 : raw;
    return Math.max(0, Math.min(1, Number(normalized.toFixed(2))));
  }
  if (typeof raw === 'string') {
    const clean = raw.trim().toLowerCase();
    if (clean === 'high') return 0.85;
    if (clean === 'medium') return 0.65;
    if (clean === 'low') return 0.4;
    const n = Number(clean);
    if (Number.isFinite(n)) {
      const normalized = n > 1 && n <= 100 ? n / 100 : n;
      return Math.max(0, Math.min(1, Number(normalized.toFixed(2))));
    }
  }
  return 0.5;
}

/**
 * Parse and validate the small model's context evaluation JSON output.
 */
export function parseContextEvaluationResponse(rawText) {
  const parsed = extractJsonObject(rawText);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('上下文评估结果格式无效');
  }

  const rawAction = String(parsed.action || '').trim().toLowerCase();
  const action = VALID_ACTIONS.has(rawAction) ? rawAction : 'keep';

  const rawTiming = String(parsed.timing || '').trim().toLowerCase();
  const timing = VALID_TIMINGS.has(rawTiming) ? rawTiming : 'now';

  const confidence = normalizeConfidence(parsed.confidence);
  const reason = clampSingleLine(parsed.reason || '', 160);
  const compactFocus = action === 'compact' ? clampSingleLine(parsed.compactFocus || '', 80) : '';
  const handoffHint = action === 'handoff' ? clampSingleLine(parsed.handoffHint || '', 120) : '';

  const shouldSurface =
    (action === 'compact' || action === 'handoff') &&
    timing === 'now' &&
    confidence >= CONTEXT_SURFACE_MIN_CONFIDENCE;

  return {
    action,
    timing,
    confidence,
    reason,
    compactFocus,
    handoffHint,
    shouldSurface
  };
}

/**
 * Resolve unmistakable healthy ('keep') or critical/repeated-compact ('handoff')
 * context states locally without waiting for an LLM round-trip.
 */
export function evaluateContextFastPath({ digest, gate } = {}) {
  const m = gate?.metrics || {};
  const triggers = Array.isArray(gate?.triggers) ? gate.triggers : [];
  const triggerLabels = Array.isArray(gate?.triggerLabels) ? gate.triggerLabels : [];

  const promptTokens = Math.max(0, Number(m.promptTokens || 0) || 0);
  const formattedTokens = m.formattedTokens || formatContextTokens(promptTokens) || '0';
  const warnTokens = Math.max(1, Number(m.warnTokens || CONTEXT_EVAL_TOKENS_THRESHOLD) || CONTEXT_EVAL_TOKENS_THRESHOLD);
  const criticalTokens = Math.max(warnTokens, Number(m.criticalTokens || CONTEXT_CRITICAL_TOKENS_THRESHOLD) || CONTEXT_CRITICAL_TOKENS_THRESHOLD);
  const turnsSinceLastCompact = Math.max(0, Number(m.turnsSinceLastCompact || 0) || 0);
  const compactCount = Math.max(0, Number(m.compactCount || 0) || 0);
  const toolNoiseRatio = Math.max(0, Number(m.toolNoiseRatio || 0) || 0);
  const largeToolOutputCount = Math.max(0, Number(m.largeToolOutputCount || 0) || 0);
  const recentErrorCount = Math.max(0, Number(m.recentErrorCount || 0) || 0);

  if (
    triggers.length === 0 &&
    promptTokens < Math.round(warnTokens * 0.8) &&
    turnsSinceLastCompact < 8 &&
    recentErrorCount < 2 &&
    compactCount < 2 &&
    !(toolNoiseRatio >= 75 && largeToolOutputCount >= 4)
  ) {
    return {
      action: 'keep',
      timing: 'now',
      confidence: 0.92,
      reason: promptTokens > 0
        ? `当前上下文 ${formattedTokens}（未达 ${formatContextTokens(warnTokens)} 预警线），各项指标正常，继续对话即可。`
        : `当前仅进行了 ${Math.max(1, turnsSinceLastCompact)} 轮对话，上下文健康，继续对话即可。`,
      compactFocus: '',
      handoffHint: '',
      shouldSurface: false
    };
  }

  if (promptTokens >= criticalTokens || (compactCount >= 2 && promptTokens >= warnTokens)) {
    const extraSignals = triggerLabels
      .filter((lbl, idx) => !(idx === 0 && String(lbl || '').includes(formattedTokens)))
      .slice(0, 2);
    const baseReason = promptTokens >= criticalTokens
      ? `上下文已达 ${formattedTokens}（超 ${formatContextTokens(criticalTokens)} 临界线）`
      : `当前窗口已压缩 ${compactCount} 次且上下文达 ${formattedTokens}`;
    const suffix = extraSignals.length > 0 ? `，且${extraSignals.join('、')}` : '';
    const reason = clampSingleLine(`${baseReason}${suffix}，继续堆叠代价过高，建议新开窗口交接。`, 160);

    const recentFiles = Array.isArray(digest?.modifiedFiles)
      ? digest.modifiedFiles.slice(-3).map(p => basename(String(p || ''))).filter(Boolean)
      : [];
    const handoffHint = recentFiles.length > 0
      ? clampSingleLine(`带上 ${recentFiles.join('、')} 等近期改动与当前进度，在新窗口直接续推。`, 120)
      : '提炼当前已完成结论与下一步待办，新窗口零冗余续推。';

    return {
      action: 'handoff',
      timing: 'now',
      confidence: 0.95,
      reason,
      compactFocus: '',
      handoffHint,
      shouldSurface: true
    };
  }

  return null;
}

/**
 * Build a JSON-only prompt that synthesizes a concise handoff prompt for a fresh conversation.
 */
export function buildHandoffDraftPrompt(digest, { metrics = null, evaluation = null, workspaces = [] } = {}) {
  const payload = {
    workspaces: (workspaces || []).map(w => w?.name || basename(w?.path || '')).filter(Boolean),
    formattedTokens: formatContextTokens(metrics?.latestPromptTokens || 0) || '',
    handoffHint: clampSingleLine(evaluation?.handoffHint || evaluation?.reason || '', 160),
    firstUserMessage: clampSingleLine(digest?.firstUserMessage || '', 300),
    recentUserMessages: (digest?.userMessages || []).slice(-6).map(u => clampSingleLine(u, 260)),
    recentAssistantReplies: (digest?.assistantReplies || []).slice(-3).map(a => clampSingleLine(a, 360)),
    modifiedFiles: (digest?.modifiedFiles || []).slice(-12),
    readFiles: (digest?.readFiles || []).slice(-10),
    recentCommands: (digest?.commands || []).slice(-8)
  };

  return [
    '你是 Antigravity 跨会话任务交接编辑。',
    '严格要求：不要调用任何工具，不要读取或修改任何文件，直接仅输出一个合法的 JSON 对象。',
    '',
    '请把原对话的当前进度提炼成一份可以直接发给新会话 Agent 的交接开场白，使新窗口能零冗余地接着干：',
    '1. `title`: 新会话标题（8~24字，准确概括待续任务，避免「交接」二字占满）。',
    '2. `prompt`: 一份紧凑清晰的中文 Markdown 交接指令（约 250~600 字），按以下小节组织（无内容的小节可省略）：',
    '   - **当前目标**：新窗口要继续完成的核心目标',
    '   - **已完成与已确认事实**：已经改完/验证通过的关键结论（只写确定事实，不要复述尝试过程）',
    '   - **关键文件**：涉及的主要文件路径',
    '   - **下一步待办**：紧接着要做的 1~3 件事',
    '   - **约束与避坑**：已踩过的坑或必须遵守的限制',
    '',
    '输出 JSON 格式：',
    '{',
    '  "title": "...",',
    '  "prompt": "..."',
    '}',
    '',
    '原对话摘要：',
    JSON.stringify(payload)
  ].join('\n');
}

/**
 * Parse and normalize the handoff draft response, with plain-text fallback.
 */
export function parseHandoffDraftResponse(rawText, digest = null) {
  const raw = String(rawText || '').trim();
  if (!raw) {
    throw new Error('交接摘要生成结果为空');
  }

  let parsed = null;
  try {
    parsed = extractJsonObject(raw);
  } catch {
    parsed = null;
  }

  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const prompt = String(parsed.prompt || '').trim().slice(0, 4000);
    if (prompt) {
      const title = clampSingleLine(parsed.title || '', 60) || deriveDefaultHandoffTitle(digest);
      return { title, prompt };
    }
  }

  const stripped = raw.replace(/^```(?:markdown|md|text)?\s*/i, '').replace(/\s*```$/, '').trim();
  if (stripped.length >= 20) {
    return {
      title: deriveDefaultHandoffTitle(digest),
      prompt: stripped.slice(0, 4000)
    };
  }

  throw new Error('交接摘要格式无效');
}

/**
 * Persistent bounded cache of context evaluation results keyed by conversationId.
 */
export function createContextAdviceCacheStore(dataDir = defaultDataDir(), maxEntries = 20) {
  return createBoundedJsonMapStore({
    filePath: join(dataDir, 'context-advice.json'),
    rootKey: 'advice',
    maxEntries,
    logTag: '[agy-kit]'
  });
}

/**
 * Create the Context Advisor orchestrator combining deterministic rule gates,
 * small-model semantic assessment, and on-demand handoff creation.
 */
export function createContextAdvisor({
  predictor = null,
  speedStatsStore = null,
  runHistoryStore = null,
  dataDir = defaultDataDir(),
  env = process.env,
  home = homedir(),
  appDataDir = getAppDataDir({ home, env }),
  fetchImpl = fetch,
  idleSettleMs = 3000,
  nowImpl = () => Date.now()
} = {}) {
  const activePredictor = predictor || createSkillPredictor({
    dataDir,
    runHistoryStore,
    env,
    home,
    appDataDir,
    fetchImpl,
    idleSettleMs,
    nowImpl
  });
  const historyStore = runHistoryStore || activePredictor?.runHistoryStore || null;
  const cacheStore = createContextAdviceCacheStore(dataDir);
  const inFlight = new Map();
  const handoffInFlight = new Map();
  const digestCache = new Map();
  const latestSignatureByConv = new Map();

  function readCachedDigest(conversationId, workspaces = []) {
    if (!conversationId) {
      return readConversationDigest('', { home, env, appDataDir, workspaces });
    }
    const logsDir = join(appDataDir, 'brain', conversationId, '.system_generated', 'logs');
    const fullStat = statOf(join(logsDir, 'transcript_full.jsonl'));
    const compactStat = statOf(join(logsDir, 'transcript.jsonl'));
    const wsKey = Array.isArray(workspaces)
      ? workspaces.map(w => (typeof w === 'string' ? w : w?.path || '')).join('|')
      : '';
    const cacheKey = `${fullStat.mtime}:${fullStat.size}:${compactStat.mtime}:${compactStat.size}:${wsKey}`;
    const cached = digestCache.get(conversationId);
    if (cached && cached.cacheKey === cacheKey) {
      return cached.digest;
    }
    const digest = readConversationDigest(conversationId, { home, env, appDataDir, workspaces });
    if (digestCache.size >= 32) {
      const firstKey = digestCache.keys().next().value;
      if (firstKey !== undefined) digestCache.delete(firstKey);
    }
    digestCache.set(conversationId, { cacheKey, digest });
    if (digest.signature) latestSignatureByConv.set(conversationId, digest.signature);
    return digest;
  }

  function readCurrentMetrics(conversationId) {
    if (!conversationId || typeof speedStatsStore?.getStats !== 'function') return null;
    try {
      const stats = speedStatsStore.getStats({
        range: 'all',
        scope: 'current',
        conversationId,
        force: false
      });
      if (!stats?.summary) return null;
      return {
        ...stats.summary,
        latestModelKey: stats.summary.latestModelKey || stats.models?.[0]?.modelKey || '',
        latestModelLabel: stats.summary.latestModelLabel || stats.models?.[0]?.label || ''
      };
    } catch {
      return null;
    }
  }

  async function generateHandoffDraft({ conversationId, digest, metrics = null, workspaces = [] }) {
    const evaluation = cacheStore.get(conversationId);
    const promptText = buildHandoffDraftPrompt(digest, { metrics, evaluation, workspaces });
    let invokeRes;
    try {
      invokeRes = await activePredictor.invokeModel(promptText, {
        task: 'handoff',
        timeoutMs: 60000,
        title: '[Context Handoff Draft]',
        tags: ['agy-context-advisor']
      });
    } catch (err) {
      if (err && typeof err === 'object' && !err._invokeMeta) {
        err._invokeMeta = {
          channel: '',
          model: '',
          durationMs: 0,
          promptChars: promptText.length,
          usage: normalizeRunUsage(null, { promptText, responseText: '' })
        };
      }
      throw err;
    }

    const { rawResponse, channel, model } = invokeRes;
    const usage = invokeRes.usage || normalizeRunUsage(null, { promptText, responseText: rawResponse });
    const durationMs = Number.isFinite(Number(invokeRes.durationMs)) ? Number(invokeRes.durationMs) : 0;
    const promptChars = Number.isFinite(Number(invokeRes.promptChars)) ? Number(invokeRes.promptChars) : promptText.length;
    const responseChars = Number.isFinite(Number(invokeRes.responseChars))
      ? Number(invokeRes.responseChars)
      : String(rawResponse || '').length;

    let draft;
    try {
      draft = parseHandoffDraftResponse(rawResponse, digest);
    } catch (err) {
      if (err && typeof err === 'object') {
        err._invokeMeta = { channel, model, durationMs, promptChars, responseChars, usage };
      }
      throw err;
    }

    return {
      title: draft.title,
      prompt: draft.prompt,
      channel,
      model,
      durationMs,
      promptChars,
      responseChars,
      usage
    };
  }

  return {
    async getStatus({ conversationId = '', workspaces = [] } = {}) {
      const digest = readCachedDigest(conversationId, workspaces);
      const activity = await inspectConversationActivity({
        conversationId,
        digest,
        env,
        home,
        appDataDir,
        fetchImpl,
        nowMs: nowImpl(),
        idleSettleMs
      });
      const metrics = readCurrentMetrics(conversationId);
      const cachedAdvice = cacheStore.get(conversationId);
      const gate = evaluateContextGate({ digest, metrics, lastEvaluated: cachedAdvice });
      const settings = activePredictor.getSettings();
      const autoContextAdvice = Boolean(settings?.autoContextAdvice);

      return {
        conversationId,
        hasTranscript: activity.hasTranscript,
        transcriptSignature: digest.signature,
        runState: activity.runState,
        effectiveRunState: activity.effectiveRunState,
        readyForAutoEvaluate: activity.readyForAutoPredict,
        busyReason: activity.busyReason,
        isSubagentConversation: activity.isSubagentConversation,
        autoContextAdvice,
        gate,
        cachedAdvice,
        stale: Boolean(cachedAdvice && digest.signature && cachedAdvice.transcriptSignature !== digest.signature)
      };
    },

    async evaluate({ conversationId = '', workspaces = [], force = false, auto = false } = {}) {
      if (!conversationId) {
        throw new Error('当前未检测到对话 ID，请在 Antigravity 对话中使用此功能。');
      }
      const digest = readCachedDigest(conversationId, workspaces);
      if (!digest.exists || (digest.userMessages.length === 0 && digest.assistantReplies.length === 0)) {
        throw new Error('当前对话尚无足够的对话记录，先进行一轮对话后再评估。');
      }

      const evalStartedAt = nowImpl();
      const metrics = readCurrentMetrics(conversationId);
      const cached = cacheStore.get(conversationId);
      const gate = evaluateContextGate({ digest, metrics, lastEvaluated: cached });

      if (auto && !force) {
        const activity = await inspectConversationActivity({
          conversationId,
          digest,
          env,
          home,
          appDataDir,
          fetchImpl,
          nowMs: nowImpl(),
          idleSettleMs
        });
        if (!activity.readyForAutoPredict) {
          return {
            skipped: true,
            reason: activity.busyReason || 'not_ready',
            conversationId,
            transcriptSignature: digest.signature,
            gate
          };
        }
        if (!gate.shouldAutoEvaluate) {
          return {
            skipped: true,
            reason: 'gate_not_triggered',
            conversationId,
            transcriptSignature: digest.signature,
            gate
          };
        }
      }

      if (!force && cached && cached.transcriptSignature === digest.signature) {
        return { ...cached, gate, fromCache: true };
      }

      const fastParsed = evaluateContextFastPath({ digest, gate });
      if (fastParsed) {
        const durationMs = Math.max(0, nowImpl() - evalStartedAt);
        const actionLabel = fastParsed.action === 'handoff'
          ? '建议交接'
          : (fastParsed.action === 'compact' ? '建议压缩' : '保持继续');
        historyStore?.append?.({
          kind: 'context_eval',
          trigger: auto ? 'auto' : 'manual',
          status: 'ok',
          at: new Date(nowImpl()).toISOString(),
          conversationId,
          conversationTitle: digest.firstUserMessage || '',
          channel: 'local',
          model: 'rule-fast-path',
          inputTokens: 0,
          outputTokens: 0,
          cachedTokens: 0,
          thinkingTokens: 0,
          totalTokens: 0,
          usageSource: 'exact',
          durationMs,
          promptChars: 0,
          responseChars: 0,
          summary: fastParsed.reason ? `${actionLabel} · ${fastParsed.reason}` : actionLabel,
          detail: {
            action: fastParsed.action,
            timing: fastParsed.timing,
            confidence: fastParsed.confidence,
            reason: fastParsed.reason,
            compactFocus: fastParsed.compactFocus,
            handoffHint: fastParsed.handoffHint,
            promptTokens: gate.metrics.promptTokens,
            triggers: gate.triggerLabels,
            fastPath: true
          }
        });

        const record = {
          conversationId,
          transcriptSignature: digest.signature,
          userTurnCount: digest.userTurnCount,
          promptTokens: gate.metrics.promptTokens,
          triggers: gate.triggers,
          triggerLabels: gate.triggerLabels,
          metrics: gate.metrics,
          channel: 'local',
          model: 'rule-fast-path',
          fastPath: true,
          ...fastParsed,
          updatedAt: new Date(nowImpl()).toISOString()
        };
        const latestSig = readCachedDigest(conversationId, workspaces).signature || latestSignatureByConv.get(conversationId) || '';
        const superseded = Boolean(latestSig && digest.signature && latestSig !== digest.signature);
        if (!superseded) {
          cacheStore.set(conversationId, record);
        }
        return { ...record, ...(superseded ? { stale: true } : {}), gate, fromCache: false };
      }

      const flightKey = `${conversationId}:${digest.signature}`;
      if (inFlight.has(flightKey)) {
        return inFlight.get(flightKey);
      }

      const task = (async () => {
        const promptText = buildContextEvaluationPrompt(digest, gate);
        let invokeRes;
        try {
          invokeRes = await activePredictor.invokeModel(promptText, {
            task: 'context_eval',
            timeoutMs: 30000,
            title: '[Context Advisor]',
            tags: ['agy-context-advisor']
          });
        } catch (err) {
          const meta = err?._invokeMeta || {};
          const usage = meta.usage || normalizeRunUsage(null, { promptText, responseText: '' });
          historyStore?.append?.({
            kind: 'context_eval',
            trigger: auto ? 'auto' : 'manual',
            status: 'error',
            at: new Date(nowImpl()).toISOString(),
            conversationId,
            conversationTitle: digest.firstUserMessage || '',
            channel: meta.channel || '',
            model: meta.model || '',
            ...usage,
            durationMs: meta.durationMs || 0,
            promptChars: meta.promptChars || promptText.length,
            responseChars: 0,
            error: err?.message || '上下文评估失败',
            summary: '上下文评估失败',
            detail: {}
          });
          throw err;
        }

        const { rawResponse, channel, model } = invokeRes;
        const usage = invokeRes.usage || normalizeRunUsage(null, { promptText, responseText: rawResponse });
        const durationMs = Number.isFinite(Number(invokeRes.durationMs)) ? Number(invokeRes.durationMs) : 0;
        const promptChars = Number.isFinite(Number(invokeRes.promptChars)) ? Number(invokeRes.promptChars) : promptText.length;
        const responseChars = Number.isFinite(Number(invokeRes.responseChars))
          ? Number(invokeRes.responseChars)
          : String(rawResponse || '').length;

        let parsed;
        try {
          parsed = parseContextEvaluationResponse(rawResponse);
        } catch (err) {
          historyStore?.append?.({
            kind: 'context_eval',
            trigger: auto ? 'auto' : 'manual',
            status: 'error',
            at: new Date(nowImpl()).toISOString(),
            conversationId,
            conversationTitle: digest.firstUserMessage || '',
            channel,
            model,
            ...usage,
            durationMs,
            promptChars,
            responseChars,
            error: err?.message || '上下文评估结果格式无效',
            summary: '上下文评估解析失败',
            detail: {}
          });
          throw err;
        }

        const actionLabel = parsed.action === 'handoff'
          ? '建议交接'
          : (parsed.action === 'compact' ? '建议压缩' : '保持继续');
        historyStore?.append?.({
          kind: 'context_eval',
          trigger: auto ? 'auto' : 'manual',
          status: 'ok',
          at: new Date(nowImpl()).toISOString(),
          conversationId,
          conversationTitle: digest.firstUserMessage || '',
          channel,
          model,
          ...usage,
          durationMs,
          promptChars,
          responseChars,
          summary: parsed.reason ? `${actionLabel} · ${parsed.reason}` : actionLabel,
          detail: {
            action: parsed.action,
            timing: parsed.timing,
            confidence: parsed.confidence,
            reason: parsed.reason,
            compactFocus: parsed.compactFocus,
            handoffHint: parsed.handoffHint,
            promptTokens: gate.metrics.promptTokens,
            triggers: gate.triggerLabels
          }
        });

        const record = {
          conversationId,
          transcriptSignature: digest.signature,
          userTurnCount: digest.userTurnCount,
          promptTokens: gate.metrics.promptTokens,
          triggers: gate.triggers,
          triggerLabels: gate.triggerLabels,
          metrics: gate.metrics,
          channel,
          model,
          ...parsed,
          updatedAt: new Date(nowImpl()).toISOString()
        };
        const latestSig = readCachedDigest(conversationId, workspaces).signature || latestSignatureByConv.get(conversationId) || '';
        const superseded = Boolean(latestSig && digest.signature && latestSig !== digest.signature);
        if (!superseded) {
          cacheStore.set(conversationId, record);
        }
        return { ...record, ...(superseded ? { stale: true } : {}), gate, fromCache: false };
      })();

      inFlight.set(flightKey, task);
      try {
        return await task;
      } finally {
        inFlight.delete(flightKey);
      }
    },

    async draftHandoff({ conversationId = '', workspaces = [] } = {}) {
      if (!conversationId) {
        throw new Error('当前未检测到对话 ID，无法生成任务交接摘要。');
      }
      const digest = readCachedDigest(conversationId, workspaces);
      if (!digest.exists || (digest.userMessages.length === 0 && digest.assistantReplies.length === 0)) {
        throw new Error('当前对话尚无足够的对话记录，无法生成交接摘要。');
      }

      const metrics = readCurrentMetrics(conversationId);
      const draft = await generateHandoffDraft({ conversationId, digest, metrics, workspaces });

      return {
        sourceConversationId: conversationId,
        transcriptSignature: digest.signature,
        title: draft.title,
        prompt: draft.prompt,
        channel: draft.channel,
        model: draft.model
      };
    },

    async createHandoff({ conversationId = '', workspaces = [], model = '' } = {}) {
      if (!conversationId) {
        throw new Error('当前未检测到对话 ID，无法新建交接对话。');
      }
      const digest = readCachedDigest(conversationId, workspaces);
      if (!digest.exists || (digest.userMessages.length === 0 && digest.assistantReplies.length === 0)) {
        throw new Error('当前对话尚无足够的对话记录，无法新建交接对话。');
      }
      if (!env.ANTIGRAVITY_LS_ADDRESS || !env.ANTIGRAVITY_CSRF_TOKEN) {
        throw new Error('当前环境缺少 Antigravity 本地服务凭据，无法新建交接对话');
      }

      if (handoffInFlight.has(conversationId)) {
        return handoffInFlight.get(conversationId);
      }

      const task = (async () => {
        const info = await getConversationInfo(conversationId, { env, fetchImpl });
        if (info.ok === false) {
          throw new Error('无法确认原会话所属项目工作区，请稍后重试');
        }

        const metrics = readCurrentMetrics(conversationId);
        let draft;
        try {
          draft = await generateHandoffDraft({ conversationId, digest, metrics, workspaces });
        } catch (err) {
          const meta = err?._invokeMeta || {};
          const usage = meta.usage || normalizeRunUsage(null, { promptText: '', responseText: '' });
          historyStore?.append?.({
            kind: 'handoff',
            trigger: 'manual',
            status: 'error',
            at: new Date(nowImpl()).toISOString(),
            conversationId,
            conversationTitle: digest.firstUserMessage || '',
            channel: meta.channel || '',
            model: meta.model || '',
            ...usage,
            durationMs: meta.durationMs || 0,
            promptChars: meta.promptChars || 0,
            responseChars: meta.responseChars || 0,
            error: err?.message || '生成交接摘要失败',
            summary: '交接摘要失败',
            detail: {}
          });
          throw err;
        }

        const cleanTitle = clampSingleLine(draft.title || '', 80) || deriveDefaultHandoffTitle(digest);
        const cleanPrompt = String(draft.prompt || '').trim();
        if (!cleanPrompt) {
          const emptyErr = new Error('交接摘要生成结果为空');
          historyStore?.append?.({
            kind: 'handoff',
            trigger: 'manual',
            status: 'error',
            at: new Date(nowImpl()).toISOString(),
            conversationId,
            conversationTitle: digest.firstUserMessage || '',
            channel: draft.channel || '',
            model: draft.model || '',
            ...draft.usage,
            durationMs: draft.durationMs || 0,
            promptChars: draft.promptChars || 0,
            responseChars: draft.responseChars || 0,
            error: emptyErr.message,
            summary: '交接摘要为空',
            detail: {}
          });
          throw emptyErr;
        }

        const requestedModel = String(model || '').trim();
        let resolvedModel = VALID_HANDOFF_MODELS.has(requestedModel) ? requestedModel : '';
        if (!resolvedModel) {
          const profile = resolveModelContextProfile(metrics?.latestModelKey || metrics?.latestModelLabel || '');
          if (profile.modelKey && VALID_HANDOFF_MODELS.has(profile.tier)) {
            resolvedModel = profile.tier;
          }
        }

        const body = {
          title: cleanTitle,
          tags: ['agy-handoff'],
          ...(info.projectId ? { projectId: info.projectId } : {}),
          ...(info.projectId && info.environmentId ? { environmentId: info.environmentId } : {}),
          ...(VALID_HANDOFF_MODELS.has(resolvedModel) ? { model: resolvedModel } : {}),
          prompt: [{ text: cleanPrompt }]
        };

        let newId = '';
        try {
          const created = await callConversationService('CreateConversation', body, { env, fetchImpl });
          newId = String(created?.conversation?.id || created?.id || '').trim();
          if (!newId) {
            throw new Error('创建新会话失败：未返回 conversationId');
          }
        } catch (err) {
          historyStore?.append?.({
            kind: 'handoff',
            trigger: 'manual',
            status: 'error',
            at: new Date(nowImpl()).toISOString(),
            conversationId,
            conversationTitle: digest.firstUserMessage || '',
            channel: draft.channel || '',
            model: draft.model || '',
            ...draft.usage,
            durationMs: draft.durationMs || 0,
            promptChars: draft.promptChars || 0,
            responseChars: draft.responseChars || 0,
            error: err?.message || '创建交接会话失败',
            summary: '创建交接会话失败',
            detail: { title: cleanTitle, targetModel: resolvedModel }
          });
          throw err;
        }

        historyStore?.append?.({
          kind: 'handoff',
          trigger: 'manual',
          status: 'ok',
          at: new Date(nowImpl()).toISOString(),
          conversationId,
          conversationTitle: digest.firstUserMessage || '',
          channel: draft.channel || '',
          model: draft.model || '',
          ...draft.usage,
          durationMs: draft.durationMs || 0,
          promptChars: draft.promptChars || 0,
          responseChars: draft.responseChars || 0,
          summary: cleanTitle,
          detail: {
            title: cleanTitle,
            newConversationId: newId,
            projectId: info.projectId || '',
            targetModel: resolvedModel,
            promptPreview: cleanPrompt.slice(0, 200)
          }
        });

        return {
          sourceConversationId: conversationId,
          transcriptSignature: digest.signature,
          conversationId: newId,
          url: `/c/${encodeURIComponent(newId)}`,
          title: cleanTitle,
          prompt: cleanPrompt,
          projectId: info.projectId || '',
          environmentId: info.projectId ? (info.environmentId || '') : '',
          model: resolvedModel,
          channel: draft.channel,
          draftModel: draft.model
        };
      })();

      handoffInFlight.set(conversationId, task);
      try {
        return await task;
      } finally {
        handoffInFlight.delete(conversationId);
      }
    }
  };
}
