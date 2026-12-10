import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { defaultDataDir } from './guide-store.mjs';
import { readConversationDigest, summarizeReplyText } from './predictor-digest.mjs';
import {
  callAntigravityModel,
  callConversationService,
  callGeminiApi,
  callOpenAiCompatibleApi,
  createPredictorSettingsStore,
  getConversationInfo,
  inspectConversationActivity,
  resolveChannelConfig
} from './predictor-providers.mjs';
import { createRunHistoryStore, normalizeRunUsage } from './run-history.mjs';
import { clampSingleLine, createBoundedJsonMapStore, getAppDataDir } from './storage-utils.mjs';
import { normalizeAgyLeadingSlashPrompt } from './ui-tokens.mjs';

export { readConversationDigest } from './predictor-digest.mjs';
export {
  callAntigravityModel,
  callConversationService,
  callGeminiApi,
  callOpenAiCompatibleApi,
  createPredictorSettingsStore,
  getConversationInfo,
  inspectConversationActivity,
  resolveChannelConfig
} from './predictor-providers.mjs';

const CHANGE_SCALE_LABELS = Object.freeze({
  none: '无主会话代码编辑',
  tiny: '极小微调',
  small: '小范围局部改动',
  medium: '中等改动',
  large: '跨模块大改'
});

const GUIDE_CATEGORIES = Object.freeze([
  '界面与设计',
  '前端与浏览器',
  '开发与代码',
  'AI 与媒体',
  '自动化与工作流',
  'Antigravity 管理',
  '其他'
]);

const REVIEW_OR_AUDIT_SKILL_RE = /^(?:interface-review|better-interface|pstack-interrogate|pstack-blast-radius)$|(?:-review|-audit|-interrogate|-blast-radius)$/i;

/**
 * Persistent bounded prediction cache keyed by conversationId, retaining the most recently updated entries.
 */
export function createPredictionCacheStore(dataDir = defaultDataDir(), maxEntries = 20) {
  return createBoundedJsonMapStore({
    filePath: join(dataDir, 'predictions.json'),
    rootKey: 'predictions',
    maxEntries,
    logTag: '[agy-skill-guide]'
  });
}

export function isPendingGuideSkill(item) {
  return Boolean(
    item &&
    item.enabled !== false &&
    item.triggerMode !== 'auto' &&
    item.copilotRole !== 'background' &&
    item.guideStatus !== 'fresh'
  );
}

function isPredictableSkill(item) {
  return Boolean(
    item &&
    item.enabled !== false &&
    item.triggerMode !== 'auto' &&
    item.copilotRole !== 'background' &&
    !item.internalOnly &&
    String(item.name || '').trim().toLowerCase() !== 'skill-guide'
  );
}

function filterCachedPrediction(record, mergedItems = null) {
  if (!record || typeof record !== 'object' || !Array.isArray(record.predictions)) return record;
  const predictableIds = Array.isArray(mergedItems)
    ? new Set(mergedItems.filter(isPredictableSkill).map(it => it.id))
    : null;
  let changed = false;
  const predictions = [];
  for (const p of record.predictions) {
    if (
      !p ||
      p.triggerMode === 'auto' ||
      p.copilotRole === 'background' ||
      p.internalOnly ||
      String(p.name || '').trim().toLowerCase() === 'skill-guide' ||
      (predictableIds && !predictableIds.has(p.id))
    ) {
      changed = true;
      continue;
    }
    if (p.slashCommand && p.prompt) {
      const normalizedPrompt = normalizeLeadingSlashPrompt(p.prompt, p.slashCommand);
      if (normalizedPrompt !== p.prompt) {
        changed = true;
        predictions.push({ ...p, prompt: normalizedPrompt });
        continue;
      }
    }
    predictions.push(p);
  }
  if (!changed) return record;
  return { ...record, predictions };
}

/**
 * Strip file:// Markdown link wrappers down to their visible labels and normalize whitespace for prompts.
 */
export function stripMarkdownLinksForPrompt(text) {
  return String(text || '')
    .replace(/\[([^\]]+)\]\(file:\/\/[^)]+\)/gi, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeSlashPath(p) {
  return String(p || '').replace(/\\/g, '/').replace(/\/+$/, '');
}

/**
 * Shorten file paths relative to active workspaces (or home ~/) to cut prompt token overhead.
 */
export function compactPromptPaths(paths = [], workspaces = [], home = homedir()) {
  const wsList = Array.isArray(workspaces)
    ? workspaces
        .map(w => {
          const rawPath = typeof w === 'string' ? w : (w?.path || '');
          const normPath = normalizeSlashPath(rawPath);
          if (!normPath) return null;
          const name = String((typeof w === 'object' && w?.name) || basename(normPath) || '').trim();
          return { path: normPath, name };
        })
        .filter(Boolean)
        .sort((a, b) => b.path.length - a.path.length)
    : [];
  const multiWs = wsList.length > 1;
  const normHome = normalizeSlashPath(home);

  return (Array.isArray(paths) ? paths : []).map(raw => {
    const p = String(raw || '').replace(/\\/g, '/').trim();
    if (!p) return '';
    for (const ws of wsList) {
      if (p === ws.path) {
        return multiWs && ws.name ? ws.name : '.';
      }
      if (p.startsWith(`${ws.path}/`)) {
        const rel = p.slice(ws.path.length + 1);
        return multiWs && ws.name ? `${ws.name}/${rel}` : rel;
      }
    }
    if (normHome && p.startsWith(`${normHome}/`)) {
      return `~/${p.slice(normHome.length + 1)}`;
    }
    return p;
  }).filter(Boolean);
}

function sanitizeCatalogCell(value, maxLen = 0) {
  return clampSingleLine(
    String(value || '').replace(/\|/g, '/'),
    maxLen > 0 ? maxLen : Infinity
  );
}

/**
 * Build a concise, JSON-only prompt combining conversation digest and active skill catalog.
 */
export function buildPredictionPrompt(digest, mergedItems = []) {
  const active = mergedItems.filter(isPredictableSkill);
  const pool = active
    .slice()
    .sort((a, b) => {
      const wsDiff = (a.source === 'workspace' ? 0 : 1) - (b.source === 'workspace' ? 0 : 1);
      if (wsDiff !== 0) return wsDiff;
      const heavyDiff = (a.taskWeight === 'heavy' ? 1 : 0) - (b.taskWeight === 'heavy' ? 1 : 0);
      if (heavyDiff !== 0) return heavyDiff;
      return (a.triggerMode === 'manual' ? 0 : 1) - (b.triggerMode === 'manual' ? 0 : 1);
    })
    .slice(0, 80);

  const usedPathSet = new Set(digest?.usedSkillPaths || []);
  const usedCmdSet = new Set(digest?.usedSlashCommands || []);

  const catalogLines = pool.map(it => {
    const title = sanitizeCatalogCell(it.displayTitle || it.name, 40);
    const trigger = it.triggerMode === 'manual' ? 'manual' : 'both';
    const weight = it.taskWeight || 'standard';
    const summary = sanitizeCatalogCell(it.displaySummary || it.description || '', 100);
    const avoid = sanitizeCatalogCell(it.displayWhenNotToUse || '', 70);
    const note = sanitizeCatalogCell(it.displayDistinction || '', 70);
    const used = usedPathSet.has(it.filePath) || usedCmdSet.has(it.name);

    const parts = [it.id, title, trigger, weight, summary];
    const cmd = String(it.slashCommand || '').trim();
    if (cmd && cmd !== `/${it.name}`) {
      parts.push(`cmd:${sanitizeCatalogCell(cmd, 48)}`);
    }
    if (used) parts.push('已用');
    if (avoid) parts.push(`避坑:${avoid}`);
    if (note) parts.push(`区别:${note}`);
    return parts.join('|');
  });

  const workspaces = digest?.workspaces || [];
  const modifiedInTurn = Array.isArray(digest?.modifiedFilesInCurrentTurn)
    ? digest.modifiedFilesInCurrentTurn
    : [];
  const modifiedRecent = Array.isArray(digest?.modifiedFiles)
    ? digest.modifiedFiles
    : [];
  const readRecent = Array.isArray(digest?.readFiles)
    ? digest.readFiles
    : (Array.isArray(digest?.touchedFiles) ? digest.touchedFiles : []);
  const hasCodeEditsInCurrentTurn = Boolean(digest?.hasCodeEditsInCurrentTurn ?? modifiedInTurn.length > 0);
  const hasCodeEditsInConversation = Boolean(digest?.hasCodeEdits ?? modifiedRecent.length > 0);
  const changeScaleInCurrentTurn = String(digest?.changeScaleInCurrentTurn || (modifiedInTurn.length > 0 ? 'small' : 'none'));
  const changeScaleInConversation = String(digest?.changeScaleInConversation || (modifiedRecent.length > 0 ? 'small' : 'none'));
  const editOpsInCurrentTurn = Math.max(0, Number(digest?.editOpsInCurrentTurn || 0) || 0);

  let currentTurnStatus = '主会话工具记录中未发现文件编辑操作（如存在用户手改、命令或子代理改动，请结合对话内容判断）';
  if (modifiedInTurn.length > 0) {
    const scaleLabel = CHANGE_SCALE_LABELS[changeScaleInCurrentTurn] || changeScaleInCurrentTurn;
    const opsHint = editOpsInCurrentTurn > 0 ? `，约 ${editOpsInCurrentTurn} 处编辑` : '';
    currentTurnStatus = `本轮主会话记录到修改了 ${modifiedInTurn.length} 个项目文件（改动规模：${scaleLabel}${opsHint}）`;
  } else if (modifiedRecent.length > 0) {
    currentTurnStatus = '本轮主会话未记录到文件编辑操作（本对话更早轮次有文件编辑记录）';
  }

  const contextObj = {
    workspaces: workspaces.map(w => w.name || w.path || w),
    currentTurnStatus,
    hasCodeEditsInCurrentTurn,
    hasCodeEditsInConversation,
    changeScaleInCurrentTurn,
    changeScaleInConversation,
    editOpsInCurrentTurn,
    modifiedFilesInCurrentTurn: compactPromptPaths(modifiedInTurn, workspaces),
    recentModifiedFiles: compactPromptPaths(modifiedRecent, workspaces),
    recentReadFiles: compactPromptPaths(readRecent, workspaces),
    recentUserMessages: (digest?.userMessages || []).map(m => stripMarkdownLinksForPrompt(m)),
    recentAssistantReplies: (digest?.assistantReplies || []).map(r => summarizeReplyText(stripMarkdownLinksForPrompt(r), 450)),
    recentCommands: digest?.commands || []
  };

  return [
    '你是 Antigravity 助手的「下一步 Skill 预测器」。',
    '严格要求：不要调用任何工具，不要读取或修改任何文件，直接只输出一个合法的 JSON 对象（不要加任何前后说明或 Markdown 以外的文字）。',
    '',
    '请根据下面当前对话的最新上下文，从「可用 Skill 候选清单」中预测用户**接下来最可能需要使用**的 0 到 3 个 Skill（宁缺毋滥；如果当前只是常规沟通、小修小补、细节讨论或已经验证收尾，返回空数组 [] 反而是最理想的，绝不要凑数）。',
    '候选清单格式：每行一个 Skill，字段为 `id|标题|trigger|weight|简介`（另有可选后缀：`cmd:` 专属斜杠命令、未标 `cmd:` 时命令默认为 `/<id 最后一段>`；`已用` 表示本对话用过；`避坑:` 表示不适用场景；`区别:` 表示定位边界）。',
    '判断原则：',
    '1. 以对话内容与上下文记录的客观事实为准，区分“读取/排查”和“已修改”：`recentReadFiles` 仅表示读取过的文件，不能仅凭它推断文件已被改动；不要在没有依据时编造“刚改完 / 已修复某文件”。',
    '2. `modifiedFilesInCurrentTurn` 和 `recentModifiedFiles` 只统计主会话的文件编辑工具调用，不包含用户手动修改、命令行脚本或子代理/工作流产生的改动。如果 `recentUserMessages`、`recentAssistantReplies` 或 `recentCommands` 中明确提到已有改动，仍可结合改动实际体量判断。',
    '3. **体量匹配（杀鸡不用牛刀）**：`weight` 表示 Skill 的流程重量（`light` 轻量单点、`standard` 常规、`heavy` 重型审查/架构/发布门禁）。',
    '   - 当本轮或当前对话只是 `tiny` / `small` 局部微调（改文案/标签/样式/常量、1～2 个文件小修、单点 bug 修复），或仍处于方案细节来回讨论尚未定稿、刚克隆仓库探索、或小改动已验证并推送收尾时：**不要推荐 `heavy` 重型 Skill**（如对抗性代码审查、全链路影响分析、全面界面体检、多仓库发布门禁、严谨工程/架构/群组模式、文档三件套治理等）；直接返回 `[]`，或仅在精准匹配时推荐 1 个 `light` 轻量单点或项目专属运维 Skill。',
    '   - 只有当上下文涉及真正的大范围/跨模块改动（`medium` / `large`）、高风险核心逻辑（鉴权/安全/并发/协议）、重大架构决策，或用户明确要求全面审查/上线门禁时，才考虑推荐对应的 `heavy` Skill。',
    '   - 严格遵守各 Skill 的 `避坑:` 与 `区别:` 边界提示。',
    '4. **同类去重**：代码审查、影响范围排查、界面体检或项目审计类 Skill 同一次最多只推荐 **1 个**最贴切的，不要把 2～3 个审查类 Skill 堆叠在一起。',
    '',
    '输出规则：',
    '1. 只能选择候选清单中存在的精确 `id`，不要编造不存在的 Skill。',
    '2. 标有 `已用` 的表示本对话已使用过，除非当前明显还要继续用它，否则优先推荐下一步推进型的 Skill。',
    '3. `reason` 用 20～45 个中文字，结合当前对话的具体进展自然说明为什么现在值得用它，避免“刚完成 XXX，适合做一次对抗性审查”这类千篇一律的模板话术。',
    '4. `prompt` 给出一句可以直接复制发给 Agent 的具体中文话术。**凡是候选 Skill 带有 `/命令`（即 `trigger` 不为 `auto`），`prompt` 必须严格以 `/命令 ` 开头**（例如 `"/pstack-architect 先对比两套方案"`），**禁止**写成 `"使用 /命令 ..."`、`"请用 /命令 ..."` 或仅写自然语言不带 `/命令`（否则界面无法触发原生斜杠菜单节点，带 `disable-model-invocation` 的技能将不会被展开）。',
    '5. `confidence` 只能填 `"high"` 或 `"medium"`。其中 `"high"` 会点亮输入框旁的提示圆点，请保持克制：只有当前阶段明确需要该专属工具或重大/高风险改动后非常有必要时才填 `"high"`，其余常规可选项填 `"medium"`。',
    '6. 仅在任务体量与当前阶段都明显契合时，同等相关度下优先推荐 `manual` 的 Skill；不要因为它是 `manual` 就强行推荐，也不要推荐 Agent 平时会自动遵守的背景规范类能力。',
    '',
    '输出 JSON 格式：',
    '{',
    '  "stage": "一句话准确概括当前对话所处真实阶段",',
    '  "predictions": [',
    '    {',
    '      "id": "候选清单中的精确 id",',
    '      "confidence": "high",',
    '      "reason": "推荐理由",',
    '      "prompt": "可直接复制发送的中文话术"',
    '    }',
    '  ]',
    '}',
    '',
    '当前对话上下文：',
    JSON.stringify(contextObj),
    '',
    '可用 Skill 候选清单：',
    catalogLines.join('\n')
  ].join('\n');
}

function sanitizeJsonControlChars(str) {
  let out = '';
  let inStr = false;
  let escaped = false;
  for (let i = 0; i < str.length; i += 1) {
    const ch = str[i];
    if (inStr) {
      if (escaped) {
        escaped = false;
        out += ch;
      } else if (ch === '\\') {
        escaped = true;
        out += ch;
      } else if (ch === '"') {
        inStr = false;
        out += ch;
      } else if (ch === '\n') {
        out += '\\n';
      } else if (ch === '\r') {
        out += '\\r';
      } else if (ch === '\t') {
        out += '\\t';
      } else if (ch.charCodeAt(0) < 0x20) {
        out += ' ';
      } else {
        out += ch;
      }
      continue;
    }
    if (ch === '"') inStr = true;
    out += ch;
  }
  return out;
}

function tryParseJson(candidate) {
  const attempts = [
    candidate,
    sanitizeJsonControlChars(candidate),
    sanitizeJsonControlChars(candidate).replace(/,\s*([}\]])/g, '$1')
  ];
  for (const text of attempts) {
    try {
      return JSON.parse(text);
    } catch {}
  }
  return null;
}

export function extractJsonObject(rawText) {
  const text = String(rawText || '').trim();
  if (!text) throw new Error('模型返回为空');

  const direct = tryParseJson(text);
  if (direct && typeof direct === 'object') return direct;

  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenced) {
    const parsedFence = tryParseJson(fenced[1]);
    if (parsedFence && typeof parsedFence === 'object') return parsedFence;
  }

  const start = text.indexOf('{');
  if (start !== -1) {
    let depth = 0;
    let inStr = false;
    let escaped = false;
    for (let i = start; i < text.length; i += 1) {
      const ch = text[i];
      if (inStr) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') {
        inStr = true;
      } else if (ch === '{') {
        depth += 1;
      } else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          const slice = text.slice(start, i + 1);
          const parsedSlice = tryParseJson(slice);
          if (parsedSlice && typeof parsedSlice === 'object') return parsedSlice;
        }
      }
    }

    const lastBrace = text.lastIndexOf('}');
    if (lastBrace > start) {
      const fallbackSlice = tryParseJson(text.slice(start, lastBrace + 1));
      if (fallbackSlice && typeof fallbackSlice === 'object') return fallbackSlice;
    }
  }

  throw new Error('模型返回无法解析为 JSON');
}

/**
 * Normalize a skill prompt so any expected `/command` sits at the very start,
 * allowing Antigravity's composer typeahead to commit a real slash mention node.
 */
export const normalizeLeadingSlashPrompt = normalizeAgyLeadingSlashPrompt;

/**
 * Parse and validate LLM JSON output against the active skill catalog.
 */
export function parsePredictionResponse(rawText, mergedItems = []) {
  const parsed = extractJsonObject(rawText);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('预测结果格式无效');
  }

  const byId = new Map();
  const byName = new Map();
  for (const item of mergedItems) {
    if (!isPredictableSkill(item)) continue;
    byId.set(item.id, item);
    if (!byName.has(item.name)) byName.set(item.name, item);
  }

  const rawList = Array.isArray(parsed.predictions) ? parsed.predictions : [];
  const predictions = [];
  const seenIds = new Set();

  for (const rawItem of rawList) {
    if (!rawItem || typeof rawItem !== 'object') continue;
    const rawId = String(rawItem.id || '').trim();
    const rawName = String(rawItem.name || '').trim();
    const matched = byId.get(rawId) || byName.get(rawId) || (rawName ? byName.get(rawName) : null);
    if (!matched || seenIds.has(matched.id)) continue;
    seenIds.add(matched.id);

    const reason = clampSingleLine(rawItem.reason || '')
      || matched.displaySummary
      || '与当前对话上下文高度相关。';
    const fallbackPrompt = matched.slashCommand
      ? `${matched.slashCommand} 结合当前进度继续处理`
      : `帮我用 ${matched.name} 处理当前任务`;
    const rawPrompt = clampSingleLine(rawItem.prompt || '');
    const prompt = rawPrompt
      ? normalizeLeadingSlashPrompt(rawPrompt, matched.slashCommand)
      : fallbackPrompt;
    const confidence = rawItem.confidence === 'high' ? 'high' : 'medium';

    predictions.push({
      id: matched.id,
      name: matched.name,
      displayTitle: matched.displayTitle || matched.name,
      slashCommand: matched.slashCommand || '',
      source: matched.source,
      pluginName: matched.pluginName || '',
      workspaceName: matched.workspaceName || '',
      triggerMode: matched.triggerMode,
      copilotRole: matched.copilotRole || 'action',
      taskWeight: matched.taskWeight || 'standard',
      filePath: matched.filePath || '',
      confidence,
      reason,
      prompt
    });

    if (predictions.length >= 3) break;
  }

  return {
    stage: clampSingleLine(parsed.stage || ''),
    predictions
  };
}

function isReviewOrAuditPrediction(pred) {
  const name = String(pred?.name || '').trim().toLowerCase();
  return Boolean(name && REVIEW_OR_AUDIT_SKILL_RE.test(name));
}

/**
 * Apply deterministic proportionality and anti-spam guardrails to parsed predictions.
 */
export function refinePredictions(predictions = [], { digest = null } = {}) {
  const input = Array.isArray(predictions) ? predictions : [];
  const lastUserMsg = String(digest?.userMessages?.[digest.userMessages.length - 1] || '').toLowerCase();
  const isConfirmedTinyEdit = Boolean(
    digest &&
    digest.hasCodeEditsInCurrentTurn === true &&
    digest.changeScaleInCurrentTurn === 'tiny' &&
    digest.changeScaleInConversation === 'tiny' &&
    !digest.hasSwarmOrWorkflowInTurn &&
    (digest.currentTurnSubagentIds?.length || 0) === 0
  );

  const out = [];
  let reviewCount = 0;
  for (const pred of input) {
    if (!pred || typeof pred !== 'object') continue;

    if (isConfirmedTinyEdit && pred.taskWeight === 'heavy') {
      const nameLower = String(pred.name || '').trim().toLowerCase();
      const cmdLower = String(pred.slashCommand || '').trim().toLowerCase();
      const explicitlyRequested = Boolean(
        (nameLower && lastUserMsg.includes(nameLower)) ||
        (cmdLower && lastUserMsg.includes(cmdLower))
      );
      if (!explicitlyRequested) {
        continue;
      }
    }

    if (isReviewOrAuditPrediction(pred)) {
      if (reviewCount >= 1) continue;
      reviewCount += 1;
    }

    out.push(pred);
    if (out.length >= 3) break;
  }
  return out;
}

/**
 * Build a JSON-only prompt that translates/summarizes pending English skills into plain Chinese cards.
 */
export function buildGuideGenerationPrompt(pendingSkills = []) {
  const batch = pendingSkills.map(it => ({
    id: it.id,
    name: it.name,
    triggerMode: it.triggerMode || 'both',
    cmd: it.slashCommand || '',
    source: it.source || '',
    plugin: it.pluginName || '',
    desc: clampSingleLine(it.description || '', 320),
    headings: Array.isArray(it.headings) ? it.headings.slice(0, 5) : []
  }));

  return [
    '你是 Antigravity Skill 说明书编辑。',
    '严格要求：不要调用任何工具，不要读取或修改任何文件，直接仅输出一个合法的 JSON 对象（不要加任何多余解释）。',
    '',
    '请把下面每个英文或待更新的 Skill 提炼成给人类看的大白话中文说明书卡片：',
    '1. `guides` 的 key 必须严格使用输入中精确的 `id`。',
    '2. `title`: 简短中文标题（4～12字，一眼看出干嘛用）。',
    `3. \`category\`: 只能从这 7 个分类中选一个：${GUIDE_CATEGORIES.join(' | ')}。`,
    '4. `summary`: 一句大白话说明它解决什么问题（20～45字，不要机械直译）。',
    '5. `whenToUse`: 1～2 条具体中文使用场景数组。',
    '6. `whenNotToUse`: 一句话说明什么情况**不要**用它（特别是重型代码审查、影响排查、多仓发布、架构师或群组模式等，需写明日常小修小补无需使用；没有明确禁忌可留空字符串 `""`）。',
    '7. `prompts`: 1～2 句可以直接填入聊天框发给 Agent 的中文示例话术（如果输入的 `cmd` 非空，第一条务必带上该 `/命令`）。',
    '8. `distinction`: 可选，如果容易和同类 Skill 混淆，用一句话点出区别；没有可留空字符串 `""`。',
    '9. `copilotRole`: 只能填 `"action"` 或 `"background"`；`triggerMode === "manual"` 必须填 `"action"`；需要用户主动触发的审查/工作流/任务工具填 `"action"`；仅作为 Agent 默认遵守的背景规范、平台文档、权限协议或底层机制的填 `"background"`。',
    '10. `taskWeight`: 只能填 `"light"`、`"standard"` 或 `"heavy"`；单点文案/样式微调、轻查询或单步骤小工具填 `"light"`；常规开发或中等交互流程填 `"standard"`；对抗性审查、全链影响分析、全面体检、多仓发布门禁、形式化验证、多智能体群组或跨模块架构治理等重型流程填 `"heavy"`。',
    '11. 字符串值内部尽量避免使用英文双引号 `"`（引用优先用「」或反引号），如需使用请正确转义，且不要加尾随逗号。',
    '',
    '输出 JSON 格式：',
    '{',
    '  "guides": {',
    '    "<精确 id>": {',
    '      "title": "...",',
    '      "category": "开发与代码",',
    '      "summary": "...",',
    '      "whenToUse": ["场景1", "场景2"],',
    '      "whenNotToUse": "日常一两行微调或纯讨论阶段无需使用。",',
    '      "prompts": ["话术1", "话术2"],',
    '      "distinction": "",',
    '      "copilotRole": "action",',
    '      "taskWeight": "standard"',
    '    }',
    '  }',
    '}',
    '',
    '待生成清单：',
    JSON.stringify(batch)
  ].join('\n');
}

/**
 * Parse and validate generated Chinese guide cards against the batch of pending skills.
 */
export function parseGeneratedGuidesResponse(rawText, pendingSkills = []) {
  const parsed = extractJsonObject(rawText);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('中文卡片生成结果格式无效');
  }
  const rawMap = parsed.guides && typeof parsed.guides === 'object' && !Array.isArray(parsed.guides)
    ? parsed.guides
    : parsed;

  const byId = new Map();
  const byName = new Map();
  for (const s of pendingSkills) {
    if (!s || !s.id) continue;
    byId.set(s.id, s);
    if (s.name && !byName.has(s.name)) byName.set(s.name, s);
  }

  const out = {};
  const nowIso = new Date().toISOString();
  for (const [rawKey, rawEntry] of Object.entries(rawMap)) {
    if (!rawEntry || typeof rawEntry !== 'object' || Array.isArray(rawEntry)) continue;
    const skill = byId.get(rawKey) || byName.get(rawKey);
    if (!skill) continue;

    const title = clampSingleLine(rawEntry.title || '');
    const summary = clampSingleLine(rawEntry.summary || '');
    if (!title && !summary) continue;

    const rawCat = String(rawEntry.category || '').trim();
    const category = GUIDE_CATEGORIES.includes(rawCat) ? rawCat : (skill.category || '其他');

    const whenToUse = Array.isArray(rawEntry.whenToUse)
      ? rawEntry.whenToUse.map(v => String(v || '').trim()).filter(Boolean).slice(0, 4)
      : [];
    const whenNotToUse = clampSingleLine(rawEntry.whenNotToUse || '');
    const prompts = Array.isArray(rawEntry.prompts)
      ? rawEntry.prompts.map(v => String(v || '').trim()).filter(Boolean).slice(0, 4)
      : [];
    const distinction = clampSingleLine(rawEntry.distinction || '');
    let copilotRole = '';
    if (skill.triggerMode === 'manual') {
      copilotRole = 'action';
    } else if (skill.triggerMode === 'auto') {
      copilotRole = 'background';
    } else {
      const rawRole = String(rawEntry.copilotRole || '').trim().toLowerCase();
      if (rawRole === 'action' || rawRole === 'background') {
        copilotRole = rawRole;
      }
    }
    let taskWeight = '';
    if (skill.explicitTaskWeight === 'light' || skill.explicitTaskWeight === 'standard' || skill.explicitTaskWeight === 'heavy') {
      taskWeight = skill.explicitTaskWeight;
    } else {
      const rawWeight = String(rawEntry.taskWeight || '').trim().toLowerCase();
      if (rawWeight === 'light' || rawWeight === 'standard' || rawWeight === 'heavy') {
        taskWeight = rawWeight;
      }
    }

    out[skill.id] = {
      hash: skill.contentHash,
      title: title || skill.name,
      category,
      summary,
      whenToUse,
      whenNotToUse,
      prompts,
      distinction,
      ...(copilotRole ? { copilotRole } : {}),
      ...(taskWeight ? { taskWeight } : {}),
      updatedAt: nowIso
    };
  }
  return out;
}

/**
 * Create the high-level skill predictor orchestrating settings, transcript digest,
 * prediction caching, in-flight deduplication, and dual-channel LLM invocation.
 */
export function createSkillPredictor({
  dataDir = defaultDataDir(),
  runHistoryStore = null,
  env = process.env,
  home = homedir(),
  appDataDir = getAppDataDir({ home, env }),
  fetchImpl = fetch,
  idleSettleMs = 3000,
  nowImpl = () => Date.now()
} = {}) {
  const settingsStore = createPredictorSettingsStore(dataDir);
  const cacheStore = createPredictionCacheStore(dataDir);
  const historyStore = runHistoryStore || createRunHistoryStore(dataDir);
  const inFlight = new Map();
  let guideGenInFlight = null;

  async function invokeModel(promptText, { task = 'default', timeoutMs = 30000, title, tags } = {}) {
    const channelCfg = resolveChannelConfig(settingsStore.getRaw(), env, { task });
    if (channelCfg.channel === 'none') {
      throw new Error('未检测到可用的模型通道，请在模型设置中配置 API Key。');
    }

    const startedAt = nowImpl();
    let rawUsage = null;
    const onUsage = usageObj => {
      rawUsage = usageObj;
    };

    try {
      let rawResponse = '';
      if (channelCfg.channel === 'gemini') {
        rawResponse = await callGeminiApi(promptText, {
          apiKey: channelCfg.apiKey,
          apiBaseUrl: channelCfg.apiBaseUrl,
          apiModel: channelCfg.model,
          fetchImpl,
          timeoutMs,
          disableThinking: task !== 'handoff',
          onUsage
        });
      } else if (channelCfg.channel === 'openai') {
        rawResponse = await callOpenAiCompatibleApi(promptText, {
          apiKey: channelCfg.apiKey,
          apiBaseUrl: channelCfg.apiBaseUrl,
          apiModel: channelCfg.model,
          fetchImpl,
          timeoutMs,
          onUsage
        });
      } else {
        rawResponse = await callAntigravityModel(promptText, {
          env,
          home,
          appDataDir,
          model: channelCfg.model,
          fetchImpl,
          timeoutMs,
          onUsage,
          ...(title ? { title } : {}),
          ...(Array.isArray(tags) ? { tags } : {})
        });
      }

      const durationMs = Math.max(0, nowImpl() - startedAt);
      const usage = normalizeRunUsage(rawUsage, { promptText, responseText: rawResponse });
      return {
        rawResponse,
        channel: channelCfg.channel,
        model: channelCfg.model,
        durationMs,
        promptChars: promptText.length,
        responseChars: rawResponse.length,
        usage
      };
    } catch (err) {
      if (err && typeof err === 'object') {
        err._invokeMeta = {
          channel: channelCfg.channel,
          model: channelCfg.model,
          durationMs: Math.max(0, nowImpl() - startedAt),
          promptChars: promptText.length,
          usage: normalizeRunUsage(rawUsage, { promptText, responseText: '' })
        };
      }
      throw err;
    }
  }

  const recordRun = ({
    kind,
    trigger = 'manual',
    status = 'ok',
    conversationId = '',
    digest = null,
    meta = {},
    promptText = '',
    error = '',
    summary = '',
    detail = {}
  }) => {
    const usage = meta.usage || normalizeRunUsage(null, { promptText, responseText: '' });
    return historyStore.append({
      kind,
      trigger,
      status,
      at: new Date(nowImpl()).toISOString(),
      ...(conversationId ? { conversationId } : {}),
      ...(digest ? { conversationTitle: digest.firstUserMessage || '' } : {}),
      channel: meta.channel || '',
      model: meta.model || '',
      ...usage,
      durationMs: meta.durationMs || 0,
      promptChars: meta.promptChars ?? promptText.length,
      responseChars: meta.responseChars || 0,
      ...(error ? { error } : {}),
      summary,
      detail
    });
  };

  const buildGuideHistoryEntry = ({
    status,
    channel = '',
    model = '',
    stats = {},
    summary,
    error = '',
    attemptedCount,
    generatedCount
  }) => ({
    kind: 'guides',
    trigger: 'manual',
    status,
    at: new Date(nowImpl()).toISOString(),
    channel,
    model,
    resolvedModelLabel: stats.resolvedModelLabel || '',
    durationMs: stats.durationMs || 0,
    promptChars: stats.promptChars || 0,
    responseChars: stats.responseChars || 0,
    inputTokens: stats.inputTokens || 0,
    outputTokens: stats.outputTokens || 0,
    cachedTokens: stats.cachedTokens || 0,
    thinkingTokens: stats.thinkingTokens || 0,
    totalTokens: stats.totalTokens || 0,
    usageSource: stats.calls > 0 && stats.exactCalls === stats.calls ? 'exact' : 'estimated',
    ...(error ? { error } : {}),
    summary,
    detail: { attemptedCount, generatedCount }
  });

  return {
    invokeModel,
    runHistoryStore: historyStore,
    getSettings() {
      return settingsStore.getPublic(env);
    },
    updateSettings(patch) {
      return settingsStore.update(patch, env);
    },
    async getStatus({ conversationId = '', workspaces = [], mergedItems = null } = {}) {
      const digest = readConversationDigest(conversationId, { home, env, appDataDir, workspaces });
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
      const cachedPrediction = filterCachedPrediction(cacheStore.get(conversationId), mergedItems);
      return {
        settings: settingsStore.getPublic(env),
        conversationId,
        hasTranscript: activity.hasTranscript,
        transcriptSignature: digest.signature,
        runState: activity.runState,
        effectiveRunState: activity.effectiveRunState,
        readyForAutoPredict: activity.readyForAutoPredict,
        busyReason: activity.busyReason,
        isSubagentConversation: activity.isSubagentConversation,
        parentConversationId: activity.parentConversationId,
        turnCompleted: activity.turnCompleted,
        activeSubagentCount: activity.activeSubagentCount,
        activeBackgroundTaskCount: activity.activeBackgroundTaskCount,
        cachedPrediction,
        stale: Boolean(cachedPrediction && digest.signature && cachedPrediction.transcriptSignature !== digest.signature)
      };
    },
    async predict({ conversationId = '', workspaces = [], mergedItems = [], force = false, auto = false } = {}) {
      if (!conversationId) {
        throw new Error('当前未检测到对话 ID，请在 Antigravity 对话中使用此面板。');
      }
      const digest = readConversationDigest(conversationId, { home, env, appDataDir, workspaces });
      if (!digest.exists || (digest.userMessages.length === 0 && digest.assistantReplies.length === 0)) {
        throw new Error('当前对话尚无足够的对话记录，先进行一轮对话后再预测。');
      }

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
            transcriptSignature: digest.signature
          };
        }
      }

      if (!force) {
        const cached = filterCachedPrediction(cacheStore.get(conversationId), mergedItems);
        if (cached && cached.transcriptSignature === digest.signature) {
          return { ...cached, fromCache: true };
        }
      }

      const flightKey = `${conversationId}:${digest.signature}`;
      if (inFlight.has(flightKey)) {
        return inFlight.get(flightKey);
      }

      const task = (async () => {
        const promptText = buildPredictionPrompt(digest, mergedItems);
        const trigger = auto ? 'auto' : 'manual';
        let invokeRes;
        try {
          invokeRes = await invokeModel(promptText, { timeoutMs: 30000 });
        } catch (err) {
          recordRun({
            kind: 'predict',
            trigger,
            status: 'error',
            conversationId,
            digest,
            meta: err?._invokeMeta || {},
            promptText,
            error: err?.message || '预测失败',
            summary: '预测失败'
          });
          throw err;
        }

        const { rawResponse, channel, model } = invokeRes;
        let parsed;
        try {
          parsed = parsePredictionResponse(rawResponse, mergedItems);
        } catch (err) {
          recordRun({
            kind: 'predict',
            trigger,
            status: 'error',
            conversationId,
            digest,
            meta: invokeRes,
            promptText,
            error: err?.message || '预测结果格式无效',
            summary: '预测解析失败'
          });
          throw err;
        }

        const refinedPredictions = refinePredictions(parsed.predictions, { digest });
        const predSummary = refinedPredictions.length
          ? `推荐 ${refinedPredictions.map(p => p.displayTitle || p.name).join('、')}`
          : '暂无需推荐';
        const runRecord = recordRun({
          kind: 'predict',
          trigger,
          status: 'ok',
          conversationId,
          digest,
          meta: invokeRes,
          promptText,
          summary: predSummary,
          detail: {
            stage: parsed.stage,
            predictions: refinedPredictions.map(p => ({
              id: p.id,
              name: p.name,
              displayTitle: p.displayTitle,
              slashCommand: p.slashCommand,
              confidence: p.confidence,
              reason: p.reason,
              prompt: p.prompt
            }))
          }
        });

        const record = {
          conversationId,
          transcriptSignature: digest.signature,
          runId: runRecord.id,
          channel,
          model,
          stage: parsed.stage,
          predictions: refinedPredictions,
          updatedAt: new Date(nowImpl()).toISOString()
        };
        cacheStore.set(conversationId, record);
        return { ...record, fromCache: false };
      })();

      inFlight.set(flightKey, task);
      try {
        return await task;
      } finally {
        inFlight.delete(flightKey);
      }
    },
    async generateGuides({ pendingSkills = [], guideStore, limit = 6 } = {}) {
      if (!guideStore || typeof guideStore.upsertMany !== 'function') {
        throw new Error('Missing guideStore');
      }
      const eligible = (Array.isArray(pendingSkills) ? pendingSkills : []).filter(isPendingGuideSkill);
      if (eligible.length === 0) {
        return { generatedCount: 0, attemptedCount: 0, remainingPending: 0, channel: '', model: '' };
      }

      if (guideGenInFlight) {
        return guideGenInFlight;
      }

      const batchSize = Math.max(1, Math.min(20, Number(limit) || 6));
      const batch = eligible.slice(0, batchSize);

      const runBatch = async items => {
        const stats = {
          channel: '',
          model: '',
          resolvedModelLabel: '',
          durationMs: 0,
          promptChars: 0,
          responseChars: 0,
          inputTokens: 0,
          outputTokens: 0,
          cachedTokens: 0,
          thinkingTokens: 0,
          totalTokens: 0,
          calls: 0,
          exactCalls: 0
        };
        const recordAttemptMeta = (meta, responseLen = 0) => {
          if (!meta) return;
          stats.calls += 1;
          if (meta.channel) stats.channel = meta.channel;
          if (meta.model) stats.model = meta.model;
          stats.durationMs += Number(meta.durationMs || 0) || 0;
          stats.promptChars += Number(meta.promptChars || 0) || 0;
          stats.responseChars += Number(responseLen || 0) || 0;
          const u = meta.usage;
          if (u) {
            if (u.resolvedModelLabel) stats.resolvedModelLabel = u.resolvedModelLabel;
            stats.inputTokens += Number(u.inputTokens || 0) || 0;
            stats.outputTokens += Number(u.outputTokens || 0) || 0;
            stats.cachedTokens += Number(u.cachedTokens || 0) || 0;
            stats.thinkingTokens += Number(u.thinkingTokens || 0) || 0;
            stats.totalTokens += Number(u.totalTokens || 0) || 0;
            if (u.usageSource === 'exact') stats.exactCalls += 1;
          }
        };

        const attemptOnce = async subset => {
          const promptText = buildGuideGenerationPrompt(subset);
          let invokeRes;
          try {
            invokeRes = await invokeModel(promptText, { timeoutMs: 45000 });
          } catch (err) {
            recordAttemptMeta(err?._invokeMeta, 0);
            throw err;
          }
          recordAttemptMeta(invokeRes, invokeRes.responseChars);
          return {
            guidesMap: parseGeneratedGuidesResponse(invokeRes.rawResponse, subset),
            channel: invokeRes.channel,
            model: invokeRes.model
          };
        };

        const runSplit = async subset => {
          try {
            return await attemptOnce(subset);
          } catch (err) {
            if (subset.length > 1) {
              const mid = Math.ceil(subset.length / 2);
              const left = await runSplit(subset.slice(0, mid));
              const right = await runSplit(subset.slice(mid));
              return {
                guidesMap: { ...left.guidesMap, ...right.guidesMap },
                channel: right.channel || left.channel || stats.channel,
                model: right.model || left.model || stats.model
              };
            }
            throw err;
          }
        };

        try {
          const out = await runSplit(items);
          return { ...out, stats };
        } catch (err) {
          if (err && typeof err === 'object') {
            err._batchStats = stats;
          }
          throw err;
        }
      };

      guideGenInFlight = (async () => {
        try {
          const { guidesMap, channel, model, stats } = await runBatch(batch);
          const upsertRes = guideStore.upsertMany(guidesMap);
          historyStore.append(buildGuideHistoryEntry({
            status: 'ok',
            channel,
            model,
            stats,
            summary: `生成 ${upsertRes.updatedCount} 张中文卡片`,
            attemptedCount: batch.length,
            generatedCount: upsertRes.updatedCount
          }));
          return {
            generatedCount: upsertRes.updatedCount,
            attemptedCount: batch.length,
            remainingPending: Math.max(0, eligible.length - upsertRes.updatedCount),
            channel,
            model
          };
        } catch (err) {
          const stats = err?._batchStats || {};
          historyStore.append(buildGuideHistoryEntry({
            status: 'error',
            channel: stats.channel || '',
            model: stats.model || '',
            stats,
            error: err?.message || '卡片生成失败',
            summary: '卡片生成失败',
            attemptedCount: batch.length,
            generatedCount: 0
          }));
          throw err;
        }
      })();

      try {
        return await guideGenInFlight;
      } finally {
        guideGenInFlight = null;
      }
    }
  };
}
