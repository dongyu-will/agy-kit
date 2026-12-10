import { existsSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { defaultDataDir } from './guide-store.mjs';
import { createRunHistoryStore, normalizeRunUsage } from './run-history.mjs';
import { extractConversationSpeedFromDb } from './speed-stats.mjs';
import { atomicWriteJson, createBoundedJsonMapStore, getAppDataDir } from './storage-utils.mjs';

const VALID_CONV_ID = /^[A-Za-z0-9._-]+$/;
const VALID_PROVIDERS = new Set(['auto', 'antigravity', 'gemini', 'openai']);
const VALID_AGY_MODELS = new Set(['flash_lite', 'flash']);
const VALID_AGY_HANDOFF_MODELS = new Set(['flash', 'pro']);
const VALID_ALL_AGY_MODELS = new Set(['flash_lite', 'flash', 'pro']);
const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash-lite';
const DEFAULT_GEMINI_HANDOFF_MODEL = 'gemini-2.5-flash';
const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';
const DEFAULT_OPENAI_HANDOFF_MODEL = 'gpt-4o';
const IMAGE_FILE_RE = /\.(?:png|jpe?g|webp|gif|bmp|avif)$/i;
const INLINE_IMAGE_RE = /data:image\/[a-z0-9.+-]+;base64,/i;
const LARGE_TOOL_OUTPUT_CHARS = 2500;
const SUBAGENT_CREATED_RE = /^Created the following subagent:\s*\{[\s\S]*?"conversationId"\s*:\s*"([A-Za-z0-9._-]+)"/m;
const BG_TASK_RE = /^Tool is running as a background task with task id:\s*([^\s]+)/m;
const TASK_DESC_RE = /^Task Description:\s*([^\r\n]+)/m;
const SENDER_RE = /\bsender=([^\s\]]+)/;
const STALE_TASK_TTL_MS = 2 * 60 * 60 * 1000;
const BUSY_EFFECTIVE_REASONS = new Set([
  'running',
  'subagents_running',
  'background_tasks_running',
  'turn_incomplete',
  'settling',
  'subagent_wakeup_pending'
]);
const FILE_EDIT_TOOLS = new Set([
  'edit_file',
  'write_file',
  'replace_file_content',
  'multi_replace_file_content',
  'write_to_file',
  'create_file',
  'delete_file',
  'apply_patch',
  'notebook_edit',
  'apply_edits',
  'mcp_agy-fast_fast_apply_edits'
]);
const BATCH_APPLY_EDIT_TOOLS = new Set(['apply_edits', 'mcp_agy-fast_fast_apply_edits']);
const CHANGE_SCALE_LABELS = Object.freeze({
  none: '无主会话代码编辑',
  tiny: '极小微调',
  small: '小范围局部改动',
  medium: '中等改动',
  large: '跨模块大改'
});

function extractUserRequest(raw) {
  const text = String(raw || '');
  const matched = text.match(/<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/);
  const reqBody = matched ? matched[1].replace(/\s+/g, ' ').trim() : '';

  const outside = text
    .replace(/<USER_REQUEST>[\s\S]*?<\/USER_REQUEST>/g, '')
    .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/g, '')
    .replace(/<USER_SETTINGS_CHANGE>[\s\S]*?<\/USER_SETTINGS_CHANGE>/g, '');

  const comments = [];
  for (const cm of outside.matchAll(/^Comment:\s*(.+)$/gm)) {
    let c = cm[1].trim();
    if (c.length >= 2 && ((c.startsWith('"') && c.endsWith('"')) || (c.startsWith('“') && c.endsWith('”')))) {
      c = c.slice(1, -1).trim();
    }
    if (c) comments.push(c);
  }

  if (comments.length > 0) {
    const uriMatch = outside.match(/Comments on artifact URI:\s*([^\r\n]+)/i);
    let uriHint = '';
    if (uriMatch) {
      const rawUri = uriMatch[1].replace(/\s*\(page title:.*$/i, '').trim();
      try {
        const u = new URL(rawUri);
        uriHint = u.pathname || rawUri;
      } catch {
        uriHint = rawUri.slice(0, 80);
      }
    }
    const commentPart = uriHint
      ? `页面评论（${uriHint}）：${comments.join('；')}`
      : `页面评论：${comments.join('；')}`;
    const combined = reqBody ? `${commentPart} ${reqBody}` : commentPart;
    return combined.replace(/\s+/g, ' ').trim().slice(0, 500);
  }

  if (reqBody) {
    return reqBody.slice(0, 500);
  }

  return outside.replace(/\s+/g, ' ').trim().slice(0, 500);
}

function isBrainInternalPath(filePath, appDataDir) {
  const normPath = String(filePath || '').replace(/\\/g, '/');
  if (!normPath) return false;
  const normBrainRoot = `${join(appDataDir || '', 'brain').replace(/\\/g, '/').replace(/\/+$/, '')}/`;
  return normPath.startsWith(normBrainRoot) || normPath.includes('/.gemini/antigravity/brain/');
}

function summarizeReplyText(text, maxLen = 700) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (clean.length <= maxLen) return clean;
  const half = Math.floor((maxLen - 3) / 2);
  return `${clean.slice(0, half)} … ${clean.slice(-half)}`;
}

function unwrapArgValue(val) {
  if (typeof val !== 'string') return val;
  const trimmed = val.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (typeof parsed === 'string') return parsed;
    } catch {}
  }
  return val;
}

function normalizeCmdText(val) {
  return String(val || '').replace(/\s+/g, ' ').trim();
}

function parseBoolArg(val) {
  if (val === true) return true;
  if (typeof val !== 'string') return false;
  const unwrapped = unwrapArgValue(val);
  return unwrapped === true || String(unwrapped).trim().toLowerCase() === 'true';
}

function parseStringArrayArg(val) {
  let list = val;
  if (typeof list === 'string') {
    const trimmed = list.trim();
    if (!trimmed) return [];
    try {
      list = JSON.parse(trimmed);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(list)) return [];
  return list
    .map(item => String(unwrapArgValue(item) || '').trim())
    .filter(Boolean);
}

function parseCreatedAtMs(val) {
  const ts = Date.parse(String(val || ''));
  return Number.isFinite(ts) ? ts : 0;
}

function removeFromArray(arr, value) {
  for (let i = arr.length - 1; i >= 0; i -= 1) {
    if (arr[i] === value) arr.splice(i, 1);
  }
}

function pushUniqueTail(arr, item, maxLen) {
  if (!item) return;
  const idx = arr.indexOf(item);
  if (idx !== -1) arr.splice(idx, 1);
  arr.push(item);
  if (arr.length > maxLen) arr.shift();
}

function pushBounded(arr, item, maxLen) {
  if (!item) return;
  arr.push(item);
  if (arr.length > maxLen) arr.shift();
}

function parseArrayArg(val) {
  let list = val;
  if (typeof list === 'string') {
    const trimmed = list.trim();
    if (!trimmed) return [];
    try {
      list = JSON.parse(trimmed);
    } catch {
      return [];
    }
  }
  return Array.isArray(list) ? list : [];
}

function classifyChangeScale({ fileCount = 0, editOpCount = 0, editedChars = 0 } = {}) {
  if (fileCount <= 0 && editOpCount <= 0) return 'none';
  if (fileCount <= 1 && editOpCount <= 2 && editedChars <= 600) return 'tiny';
  if (fileCount <= 2 && editOpCount <= 5 && editedChars <= 2500) return 'small';
  if (fileCount <= 5 && editOpCount <= 12 && editedChars <= 8000) return 'medium';
  return 'large';
}

function estimateEditToolImpact(toolName, args, appDataDir) {
  const safeArgs = args && typeof args === 'object' ? args : {};
  const paths = [];
  let opCount = 0;
  let editedChars = 0;

  if (BATCH_APPLY_EDIT_TOOLS.has(toolName)) {
    const rawCwd = unwrapArgValue(safeArgs.cwd);
    const cwd = typeof rawCwd === 'string' ? rawCwd.trim() : '';
    const edits = parseArrayArg(safeArgs.edits);
    for (const entry of edits) {
      if (!entry || typeof entry !== 'object') continue;
      const rawPath = unwrapArgValue(entry.path);
      if (typeof rawPath !== 'string' || !rawPath.trim()) continue;
      const cleanPath = rawPath.trim();
      const fullPath = cwd && !isAbsolute(cleanPath) ? join(cwd, cleanPath) : cleanPath;
      if (isBrainInternalPath(fullPath, appDataDir)) continue;
      paths.push(fullPath);

      const hunks = Array.isArray(entry.hunks) ? entry.hunks : [];
      if (hunks.length > 0) {
        opCount += hunks.length;
        for (const h of hunks) {
          const repLen = typeof h?.replacement === 'string' ? h.replacement.length : 0;
          const tgtLen = typeof h?.target === 'string' ? h.target.length : 0;
          editedChars += Math.max(repLen + tgtLen, 40);
        }
      } else {
        opCount += 1;
        const createLen = typeof entry.create === 'string' ? entry.create.length : 0;
        editedChars += createLen > 0 ? createLen : 80;
      }
    }
    return { paths, opCount, editedChars };
  }

  for (const key of ['Path', 'TargetFile', 'AbsolutePath', 'FilePath', 'DirectoryPath']) {
    const p = unwrapArgValue(safeArgs[key]);
    if (typeof p === 'string' && p.trim()) {
      const cleanPath = p.trim();
      if (!isBrainInternalPath(cleanPath, appDataDir)) {
        paths.push(cleanPath);
      }
    }
  }
  if (paths.length === 0) {
    return { paths, opCount: 0, editedChars: 0 };
  }

  const chunkList = parseArrayArg(safeArgs.Edits ?? safeArgs.ReplacementChunks);
  if (chunkList.length > 0) {
    opCount = chunkList.length;
    for (const chunk of chunkList) {
      if (!chunk || typeof chunk !== 'object') {
        editedChars += 80;
        continue;
      }
      const rep = unwrapArgValue(chunk.Replacement ?? chunk.ReplacementContent);
      const tgt = unwrapArgValue(chunk.Target ?? chunk.TargetContent);
      const len = (typeof rep === 'string' ? rep.length : 0) + (typeof tgt === 'string' ? tgt.length : 0);
      editedChars += len > 0 ? len : 80;
    }
  } else {
    opCount = 1;
    let bodyChars = 0;
    for (const key of ['Replacement', 'ReplacementContent', 'Target', 'TargetContent', 'Content', 'CodeContent']) {
      const val = unwrapArgValue(safeArgs[key]);
      if (typeof val === 'string') bodyChars += val.length;
    }
    editedChars = bodyChars > 0 ? bodyChars : 80;
  }

  return { paths, opCount, editedChars };
}

/**
 * Read and summarize recent user messages, planner replies, touched files, commands,
 * used skills, turn completion state, subagents, and background tasks from transcript.jsonl.
 */
export function readConversationDigest(
  conversationId,
  { home = homedir(), env = process.env, appDataDir = getAppDataDir({ home, env }), workspaces = [] } = {}
) {
  const empty = {
    exists: false,
    signature: '',
    lastStepIndex: -1,
    lineCount: 0,
    mtimeMs: 0,
    lastEntryType: '',
    lastEntryStatus: '',
    lastEntryHasToolCalls: false,
    lastEntryHasText: false,
    turnCompleted: false,
    subagentIds: [],
    currentTurnSubagentIds: [],
    hasSwarmOrWorkflowInTurn: false,
    pendingBackgroundTasks: [],
    userMessages: [],
    assistantReplies: [],
    touchedFiles: [],
    readFiles: [],
    modifiedFiles: [],
    modifiedFilesInCurrentTurn: [],
    hasCodeEdits: false,
    hasCodeEditsInCurrentTurn: false,
    editOpsInCurrentTurn: 0,
    editOpsTotal: 0,
    editedCharsInCurrentTurn: 0,
    editedCharsTotal: 0,
    changeScaleInCurrentTurn: 'none',
    changeScaleInConversation: 'none',
    commands: [],
    usedSkillPaths: [],
    usedSlashCommands: [],
    firstUserMessage: '',
    userTurnCount: 0,
    recentErrorCount: 0,
    hasCompacted: false,
    turnsSinceLastCompact: 0,
    compactCount: 0,
    toolOutputChars: 0,
    signalChars: 0,
    toolNoiseRatio: 0,
    largeToolOutputCount: 0,
    imageCount: 0,
    workspaces
  };

  if (typeof conversationId !== 'string' || !VALID_CONV_ID.test(conversationId)) {
    return empty;
  }

  const transcriptPath = join(appDataDir, 'brain', conversationId, '.system_generated', 'logs', 'transcript.jsonl');
  if (!existsSync(transcriptPath)) {
    return empty;
  }

  let mtimeMs = 0;
  let raw = '';
  try {
    mtimeMs = Math.floor(statSync(transcriptPath).mtimeMs);
    raw = readFileSync(transcriptPath, 'utf8');
  } catch {
    return empty;
  }

  const userMessages = [];
  const finalAssistantReplies = [];
  const progressAssistantReplies = [];
  const touchedFiles = [];
  const readFiles = [];
  const modifiedFiles = [];
  let modifiedFilesInCurrentTurn = [];
  const commands = [];
  const usedSkillPaths = [];
  const usedSlashCommands = [];
  const unrepliedSubagents = [];
  let currentTurnSubagents = [];
  const pendingTaskMap = new Map();

  let lastStepIndex = -1;
  let lineCount = 0;
  let latestEventMs = 0;
  let lastMeaningfulType = '';
  let lastMeaningfulStatus = '';
  let lastMeaningfulHasToolCalls = false;
  let lastMeaningfulHasText = false;
  let pendingSubagentTool = false;
  let hasSwarmOrWorkflowInTurn = false;
  let daemonDescriptions = new Set();
  let hasOnlyDaemonBgCalls = false;
  let firstUserMessage = '';
  let userTurnCount = 0;
  let hasCompacted = false;
  let turnsSinceLastCompact = 0;
  const recentErrorFlags = [];
  let compactCount = 0;
  let toolOutputChars = 0;
  let signalChars = 0;
  let largeToolOutputCount = 0;
  let editOpsInCurrentTurn = 0;
  let editOpsTotal = 0;
  let editedCharsInCurrentTurn = 0;
  let editedCharsTotal = 0;
  let imageCount = 0;

  for (const line of raw.split('\n')) {
    if (!line || !line.trim()) continue;
    let obj;
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }
    lineCount += 1;
    if (typeof obj.step_index === 'number' && obj.step_index > lastStepIndex) {
      lastStepIndex = obj.step_index;
    }
    const createdMs = parseCreatedAtMs(obj.created_at);
    if (createdMs > latestEventMs) latestEventMs = createdMs;

    const entryType = String(obj.type || '');
    const entryStatus = String(obj.status || '');
    const hasToolCalls = Array.isArray(obj.tool_calls) && obj.tool_calls.length > 0;
    const hasText = typeof obj.content === 'string' && obj.content.trim().length > 0;

    if (entryType !== 'CHECKPOINT') {
      lastMeaningfulType = entryType;
      lastMeaningfulStatus = entryStatus;
      lastMeaningfulHasToolCalls = hasToolCalls;
      lastMeaningfulHasText = hasText;
      pushBounded(recentErrorFlags, entryStatus === 'ERROR', 30);
    }

    if (entryType === 'USER_INPUT') {
      const msg = extractUserRequest(obj.content);
      if (msg) {
        if (!firstUserMessage) {
          firstUserMessage = msg.slice(0, 400);
        }
        userTurnCount += 1;
        if (/^\/compact(?:\s|$)/i.test(msg.trim())) {
          compactCount += 1;
          hasCompacted = true;
          turnsSinceLastCompact = 0;
          toolOutputChars = 0;
          signalChars = 0;
          largeToolOutputCount = 0;
          imageCount = 0;
          recentErrorFlags.length = 0;
        } else {
          turnsSinceLastCompact += 1;
          signalChars += msg.length;
          if (INLINE_IMAGE_RE.test(String(obj.content || ''))) {
            imageCount += 1;
          }
        }
        pushBounded(userMessages, msg, 6);
        for (const m of msg.matchAll(/(?:^|\s)\/([a-zA-Z0-9_-]{2,64})\b/g)) {
          pushUniqueTail(usedSlashCommands, m[1], 12);
        }
      }
      currentTurnSubagents = [];
      modifiedFilesInCurrentTurn = [];
      editOpsInCurrentTurn = 0;
      editedCharsInCurrentTurn = 0;
      hasSwarmOrWorkflowInTurn = false;
      pendingSubagentTool = false;
      daemonDescriptions = new Set();
      hasOnlyDaemonBgCalls = false;

      const refMs = createdMs || latestEventMs || mtimeMs;
      if (refMs > 0) {
        for (const [taskId, taskInfo] of pendingTaskMap.entries()) {
          if (taskInfo.createdAtMs > 0 && refMs - taskInfo.createdAtMs > STALE_TASK_TTL_MS) {
            pendingTaskMap.delete(taskId);
          }
        }
      }
    } else if (entryType === 'PLANNER_RESPONSE') {
      if (typeof obj.content === 'string') {
        const cleanReply = summarizeReplyText(obj.content, 700);
        if (cleanReply) {
          if (hasToolCalls) {
            pushBounded(progressAssistantReplies, cleanReply, 2);
          } else {
            pushBounded(finalAssistantReplies, cleanReply, 3);
            signalChars += obj.content.trim().length;
          }
        }
      }

      let stepHasSubagentSpawn = false;
      const stepDaemonDescs = new Set();
      let stepDaemonBgCount = 0;
      let stepNonDaemonBgCount = 0;

      if (hasToolCalls) {
        for (const tc of obj.tool_calls) {
          const toolName = String(tc?.name || '');
          const args = tc?.args && typeof tc.args === 'object' ? tc.args : {};
          const isEditTool = FILE_EDIT_TOOLS.has(toolName);
          if (BATCH_APPLY_EDIT_TOOLS.has(toolName)) {
            const impact = estimateEditToolImpact(toolName, args, appDataDir);
            for (const cleanPath of impact.paths) {
              pushUniqueTail(touchedFiles, cleanPath, 15);
              pushUniqueTail(modifiedFiles, cleanPath, 15);
              pushUniqueTail(modifiedFilesInCurrentTurn, cleanPath, 15);
            }
            editOpsInCurrentTurn += impact.opCount;
            editOpsTotal += impact.opCount;
            editedCharsInCurrentTurn += impact.editedChars;
            editedCharsTotal += impact.editedChars;
          } else {
            for (const key of ['Path', 'TargetFile', 'AbsolutePath', 'FilePath', 'DirectoryPath']) {
              const p = unwrapArgValue(args[key]);
              if (typeof p === 'string' && p.trim()) {
                const cleanPath = p.trim();
                pushUniqueTail(touchedFiles, cleanPath, 15);
                if (cleanPath.endsWith('/SKILL.md')) {
                  pushUniqueTail(usedSkillPaths, cleanPath, 15);
                }
                if (isEditTool) {
                  if (!isBrainInternalPath(cleanPath, appDataDir)) {
                    pushUniqueTail(modifiedFiles, cleanPath, 15);
                    pushUniqueTail(modifiedFilesInCurrentTurn, cleanPath, 15);
                  }
                } else {
                  pushUniqueTail(readFiles, cleanPath, 15);
                  if ((toolName === 'read_file' || toolName === 'view_file') && IMAGE_FILE_RE.test(cleanPath)) {
                    imageCount += 1;
                  }
                }
              }
            }
            if (isEditTool) {
              const impact = estimateEditToolImpact(toolName, args, appDataDir);
              editOpsInCurrentTurn += impact.opCount;
              editOpsTotal += impact.opCount;
              editedCharsInCurrentTurn += impact.editedChars;
              editedCharsTotal += impact.editedChars;
            }
          }
          if (toolName === 'run_command') {
            const cmdLine = unwrapArgValue(args.CommandLine);
            const summary = unwrapArgValue(args.toolSummary) || cmdLine;
            if (typeof summary === 'string' && summary.trim()) {
              pushBounded(commands, summary.replace(/\s+/g, ' ').trim().slice(0, 120), 8);
            }
            if (parseBoolArg(args.IsDaemon)) {
              stepDaemonBgCount += 1;
              const normCmd = normalizeCmdText(cmdLine);
              const normSum = normalizeCmdText(args.toolSummary ? unwrapArgValue(args.toolSummary) : '');
              if (normCmd) stepDaemonDescs.add(normCmd);
              if (normSum) stepDaemonDescs.add(normSum);
            } else {
              stepNonDaemonBgCount += 1;
            }
          } else if (toolName === 'schedule') {
            if (parseBoolArg(args.IsDaemon)) {
              stepDaemonBgCount += 1;
              const normPrompt = normalizeCmdText(unwrapArgValue(args.Prompt));
              if (normPrompt) stepDaemonDescs.add(normPrompt);
            } else {
              stepNonDaemonBgCount += 1;
            }
          } else if (toolName === 'run_workflow') {
            hasSwarmOrWorkflowInTurn = true;
            stepNonDaemonBgCount += 1;
          } else if (toolName === 'invoke_subagent') {
            stepHasSubagentSpawn = true;
          } else if (toolName === 'swarm') {
            stepHasSubagentSpawn = true;
            hasSwarmOrWorkflowInTurn = true;
          } else if (toolName === 'send_message') {
            const recipient = String(unwrapArgValue(args.Recipient) || '').trim();
            if (recipient && !recipient.includes('/') && VALID_CONV_ID.test(recipient) && recipient !== conversationId) {
              pushUniqueTail(unrepliedSubagents, recipient, 16);
              pushUniqueTail(currentTurnSubagents, recipient, 16);
            }
          } else if (toolName === 'manage_subagents') {
            const action = String(unwrapArgValue(args.Action) || '').trim();
            if (action === 'kill_all') {
              unrepliedSubagents.length = 0;
              currentTurnSubagents = [];
            } else if (action === 'kill') {
              for (const id of parseStringArrayArg(args.ConversationIds)) {
                removeFromArray(unrepliedSubagents, id);
                removeFromArray(currentTurnSubagents, id);
              }
            }
          } else if (toolName === 'manage_task') {
            const action = String(unwrapArgValue(args.Action) || '').trim();
            if (action === 'kill') {
              const taskId = String(unwrapArgValue(args.TaskId) || '').trim();
              if (taskId) pendingTaskMap.delete(taskId);
            }
          }
        }
      }

      pendingSubagentTool = stepHasSubagentSpawn;
      daemonDescriptions = stepDaemonDescs;
      hasOnlyDaemonBgCalls = stepDaemonBgCount > 0 && stepNonDaemonBgCount === 0;
    } else if (entryType === 'GENERIC') {
      const content = typeof obj.content === 'string' ? obj.content : '';
      const hasTruncated = Array.isArray(obj.truncated_fields) && obj.truncated_fields.length > 0;
      toolOutputChars += content.length + (hasTruncated ? LARGE_TOOL_OUTPUT_CHARS : 0);
      if (content.length >= LARGE_TOOL_OUTPUT_CHARS || hasTruncated) {
        largeToolOutputCount += 1;
      }
      if (INLINE_IMAGE_RE.test(content)) {
        imageCount += 1;
      }
      if (pendingSubagentTool && entryStatus !== 'ERROR' && content) {
        const subMatch = content.match(SUBAGENT_CREATED_RE);
        const subId = subMatch?.[1] || '';
        if (subId && VALID_CONV_ID.test(subId) && subId !== conversationId) {
          pushUniqueTail(unrepliedSubagents, subId, 16);
          pushUniqueTail(currentTurnSubagents, subId, 16);
        }
      }
      if (entryStatus === 'RUNNING' && content) {
        const taskMatch = content.match(BG_TASK_RE);
        const taskId = taskMatch?.[1] || '';
        if (taskId) {
          const descMatch = content.match(TASK_DESC_RE);
          const desc = descMatch ? normalizeCmdText(descMatch[1]) : '';
          const isDaemonTask = hasOnlyDaemonBgCalls || (desc && daemonDescriptions.has(desc));
          if (!isDaemonTask) {
            pendingTaskMap.set(taskId, {
              taskId,
              createdAtMs: createdMs || latestEventMs || mtimeMs
            });
          }
        }
      }
    } else if (entryType === 'SYSTEM_MESSAGE') {
      const content = typeof obj.content === 'string' ? obj.content : '';
      const senderMatch = content.match(SENDER_RE);
      if (senderMatch) {
        const sender = senderMatch[1];
        if (VALID_CONV_ID.test(sender)) {
          removeFromArray(unrepliedSubagents, sender);
        }
        if (pendingTaskMap.has(sender)) {
          const lower = content.toLowerCase();
          const isFinished =
            lower.includes('finished with result') ||
            lower.includes('exited with') ||
            lower.includes('cancelled') ||
            lower.includes('canceled') ||
            lower.includes('killed') ||
            lower.includes('terminated') ||
            lower.includes('failed');
          const isScheduleWakeup =
            !lower.includes('still running') &&
            (lower.includes('schedule') || lower.includes('cron') || lower.includes('timer fired'));
          if (isFinished || isScheduleWakeup) {
            pendingTaskMap.delete(sender);
          }
        }
      }
    }
  }

  const subagentIds = [];
  for (const id of [...unrepliedSubagents, ...currentTurnSubagents]) {
    pushUniqueTail(subagentIds, id, 16);
  }
  const currentTurnSubagentIds = [];
  for (const id of currentTurnSubagents) {
    pushUniqueTail(currentTurnSubagentIds, id, 16);
  }

  const turnCompleted =
    lastMeaningfulType === 'PLANNER_RESPONSE' &&
    !lastMeaningfulHasToolCalls &&
    lastMeaningfulHasText &&
    (!lastMeaningfulStatus || lastMeaningfulStatus === 'DONE');

  const assistantReplies = finalAssistantReplies.length > 0
    ? finalAssistantReplies
    : progressAssistantReplies;

  const totalSegmentChars = toolOutputChars + signalChars;
  const toolNoiseRatio = toolOutputChars >= 4000 && totalSegmentChars > 0
    ? Math.round((toolOutputChars / totalSegmentChars) * 100)
    : 0;

  const changeScaleInCurrentTurn = classifyChangeScale({
    fileCount: modifiedFilesInCurrentTurn.length,
    editOpCount: editOpsInCurrentTurn,
    editedChars: editedCharsInCurrentTurn
  });
  const changeScaleInConversation = classifyChangeScale({
    fileCount: modifiedFiles.length,
    editOpCount: editOpsTotal,
    editedChars: editedCharsTotal
  });

  return {
    exists: true,
    signature: `${lastStepIndex}:${lineCount}:${mtimeMs}`,
    lastStepIndex,
    lineCount,
    mtimeMs,
    lastEntryType: lastMeaningfulType,
    lastEntryStatus: lastMeaningfulStatus,
    lastEntryHasToolCalls: lastMeaningfulHasToolCalls,
    lastEntryHasText: lastMeaningfulHasText,
    turnCompleted,
    subagentIds,
    currentTurnSubagentIds,
    hasSwarmOrWorkflowInTurn,
    pendingBackgroundTasks: [...pendingTaskMap.keys()],
    userMessages,
    assistantReplies,
    touchedFiles,
    readFiles,
    modifiedFiles,
    modifiedFilesInCurrentTurn,
    hasCodeEdits: modifiedFiles.length > 0,
    hasCodeEditsInCurrentTurn: modifiedFilesInCurrentTurn.length > 0,
    editOpsInCurrentTurn,
    editOpsTotal,
    editedCharsInCurrentTurn,
    editedCharsTotal,
    changeScaleInCurrentTurn,
    changeScaleInConversation,
    commands,
    usedSkillPaths,
    usedSlashCommands,
    firstUserMessage,
    userTurnCount,
    recentErrorCount: recentErrorFlags.filter(Boolean).length,
    hasCompacted,
    turnsSinceLastCompact,
    compactCount,
    toolOutputChars,
    signalChars,
    toolNoiseRatio,
    largeToolOutputCount,
    imageCount,
    workspaces
  };
}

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
  const isContextEval = task === 'context_eval';
  const antigravityModel = isHandoff
    ? s.handoffAntigravityModel
    : (isContextEval ? 'flash_lite' : s.antigravityModel);
  const geminiModel = isHandoff
    ? (s.handoffApiModel || s.apiModel || DEFAULT_GEMINI_HANDOFF_MODEL)
    : (s.apiModel || DEFAULT_GEMINI_MODEL);
  const openaiModel = isHandoff
    ? (s.handoffApiModel || s.apiModel || DEFAULT_OPENAI_HANDOFF_MODEL)
    : (s.apiModel || DEFAULT_OPENAI_MODEL);
  const agyReady = Boolean(env.ANTIGRAVITY_LS_ADDRESS && env.ANTIGRAVITY_CSRF_TOKEN);

  if (s.provider === 'antigravity') {
    return agyReady
      ? { channel: 'antigravity', model: antigravityModel, apiKey: '', apiBaseUrl: '' }
      : { channel: 'none', model: '', apiKey: '', apiBaseUrl: '' };
  }

  if (s.provider === 'gemini') {
    return {
      channel: 'gemini',
      apiKey: s.apiKey || String(env.GEMINI_API_KEY || '').trim(),
      apiBaseUrl: s.apiBaseUrl || 'https://generativelanguage.googleapis.com',
      model: geminiModel
    };
  }

  if (s.provider === 'openai') {
    return {
      channel: 'openai',
      apiKey: s.apiKey || String(env.OPENAI_API_KEY || '').trim(),
      apiBaseUrl: s.apiBaseUrl || 'https://api.openai.com/v1',
      model: openaiModel
    };
  }

  if (s.apiKey) {
    const looksOpenAi =
      (s.apiBaseUrl && !s.apiBaseUrl.includes('generativelanguage.googleapis.com')) ||
      s.apiKey.startsWith('sk-');
    if (looksOpenAi) {
      return {
        channel: 'openai',
        apiKey: s.apiKey,
        apiBaseUrl: s.apiBaseUrl || 'https://api.openai.com/v1',
        model: openaiModel
      };
    }
    return {
      channel: 'gemini',
      apiKey: s.apiKey,
      apiBaseUrl: s.apiBaseUrl || 'https://generativelanguage.googleapis.com',
      model: geminiModel
    };
  }

  if (env.GEMINI_API_KEY) {
    return {
      channel: 'gemini',
      apiKey: String(env.GEMINI_API_KEY).trim(),
      apiBaseUrl: s.apiBaseUrl || 'https://generativelanguage.googleapis.com',
      model: geminiModel
    };
  }

  if (env.OPENAI_API_KEY) {
    return {
      channel: 'openai',
      apiKey: String(env.OPENAI_API_KEY).trim(),
      apiBaseUrl: s.apiBaseUrl || 'https://api.openai.com/v1',
      model: openaiModel
    };
  }

  if (agyReady) {
    return {
      channel: 'antigravity',
      model: antigravityModel,
      apiKey: '',
      apiBaseUrl: ''
    };
  }

  return { channel: 'none', model: '', apiKey: '', apiBaseUrl: '' };
}

/**
 * Persistent settings store for predictor model channel and auto-predict preferences.
 */
export function createPredictorSettingsStore(dataDir = defaultDataDir()) {
  const filePath = join(dataDir, 'settings.json');
  let state = sanitizeSettings({});
  let lastMtimeMs = -1;

  const reloadIfChanged = () => {
    if (!existsSync(filePath)) {
      state = sanitizeSettings({});
      lastMtimeMs = -1;
      return;
    }
    try {
      const mtimeMs = statSync(filePath).mtimeMs;
      if (mtimeMs === lastMtimeMs) return;
      const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
      state = sanitizeSettings(parsed);
      lastMtimeMs = mtimeMs;
    } catch (err) {
      if (err?.code === 'ENOENT') {
        state = sanitizeSettings({});
        lastMtimeMs = -1;
      } else {
        console.warn('[agy-skill-guide] failed to reload settings.json:', err?.message || err);
      }
    }
  };

  reloadIfChanged();

  const persist = () => {
    atomicWriteJson(filePath, { version: 1, ...state });
    try {
      lastMtimeMs = statSync(filePath).mtimeMs;
    } catch {
      lastMtimeMs = -1;
    }
  };

  return {
    filePath,
    getRaw() {
      reloadIfChanged();
      return { ...state };
    },
    getPublic(env = process.env) {
      reloadIfChanged();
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
    },
    update(patch = {}, env = process.env) {
      reloadIfChanged();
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
      state = sanitizeSettings(next);
      persist();
      return this.getPublic(env);
    }
  };
}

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
  const clean = String(value || '')
    .replace(/\|/g, '/')
    .replace(/\s+/g, ' ')
    .trim();
  if (maxLen > 0 && clean.length > maxLen) {
    return clean.slice(0, maxLen).trim();
  }
  return clean;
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

const ZH_LEADIN_BEFORE_SLASH_RE = /(?:(?:请|帮我|麻烦|可以先|先|直接|再|顺便|可以|建议|不妨|尝试)\s*)*(?:使用|采用|利用|选用|调用|运行|执行|启动|开启|通过|借助|配合|试试|跑一下|跑个|(?<=^|[\s，,。：:；;！？!?、]|请|帮我|先|再|直接|可以|建议|顺便|不妨|并|后|前)用)$/;
const EN_LEADIN_BEFORE_SLASH_RE = /(?:^|(?<=[\s,;:]))(?:(?:please|let's|try\s+to)\s+)*(?:use|run|invoke|call|try)$/i;

/**
 * Normalize a skill prompt so any expected `/command` sits at the very start,
 * allowing Antigravity's composer typeahead to commit a real slash mention node.
 */
export function normalizeLeadingSlashPrompt(text, slashCommand) {
  const rawText = String(text || '').trim();
  const cmd = String(slashCommand || '').trim();
  if (!cmd || !/^\/[A-Za-z0-9_:-]+$/.test(cmd)) return rawText;
  if (!rawText) return cmd;

  const escapedCmd = cmd.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const leadingRe = new RegExp(`^${escapedCmd}(?![A-Za-z0-9_./\\\\:-])([\\s\\S]*)$`, 'i');
  const leadingMatch = leadingRe.exec(rawText);
  if (leadingMatch) {
    const tail = leadingMatch[1] || '';
    if (!tail) return cmd;
    if (tail.startsWith('\n')) return `${cmd}${tail}`;
    if (/^[ \t]+/.test(tail)) {
      const rest = tail.replace(/^[ \t]+/, '');
      return rest ? `${cmd} ${rest}` : cmd;
    }
    const rest = tail.replace(/^[：:，,、;；]\s*/, '');
    return rest ? `${cmd} ${rest}` : cmd;
  }

  const inlineRe = new RegExp(
    `(?<![A-Za-z0-9_./\\\\:-])(?:\`(${escapedCmd})\`|'(${escapedCmd})'|"(${escapedCmd})"|「(${escapedCmd})」|(${escapedCmd}))(?![A-Za-z0-9_./\\\\:-])`,
    'i'
  );
  const inlineMatch = inlineRe.exec(rawText);
  if (inlineMatch) {
    let before = rawText.slice(0, inlineMatch.index).replace(/[ \t]+$/, '');
    let after = rawText.slice(inlineMatch.index + inlineMatch[0].length).replace(/^[ \t]+/, '');

    const zhStripped = before.replace(ZH_LEADIN_BEFORE_SLASH_RE, '');
    if (zhStripped !== before) {
      before = zhStripped.replace(/[ \t]+$/, '');
    } else {
      const enStripped = before.replace(EN_LEADIN_BEFORE_SLASH_RE, '');
      if (enStripped !== before) {
        before = enStripped.replace(/[ \t]+$/, '');
        after = after.replace(/^to\s+/i, '');
      }
    }

    if (!before) {
      after = after.replace(/^[：:，,、;；]\s*/, '');
      const dupMatch = leadingRe.exec(after);
      if (dupMatch) {
        after = (dupMatch[1] || '').replace(/^[ \t：:，,、;；]+/, '');
      }
    }

    let rest = '';
    if (before && after) {
      const noGap = /[，,。：:；;！？!?、（(\[【「『]$/.test(before) || /^[，,。：:；;！？!?、）)\]】」』]/.test(after);
      rest = noGap ? `${before}${after}` : `${before} ${after}`;
    } else {
      rest = before || after;
    }
    return rest ? `${cmd} ${rest}` : cmd;
  }

  return `${cmd} ${rawText}`;
}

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

    const reason = String(rawItem.reason || '').replace(/\s+/g, ' ').trim()
      || matched.displaySummary
      || '与当前对话上下文高度相关。';
    const fallbackPrompt = matched.slashCommand
      ? `${matched.slashCommand} 结合当前进度继续处理`
      : `帮我用 ${matched.name} 处理当前任务`;
    const rawPrompt = String(rawItem.prompt || '').replace(/\s+/g, ' ').trim();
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
    stage: String(parsed.stage || '').replace(/\s+/g, ' ').trim(),
    predictions
  };
}

const REVIEW_OR_AUDIT_SKILL_RE = /^(?:interface-review|better-interface|pstack-interrogate|pstack-blast-radius)$|(?:-review|-audit|-interrogate|-blast-radius)$/i;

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

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey
      },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: promptText }] }],
        generationConfig
      })
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Gemini API 请求失败 (${res.status}): ${errText.slice(0, 180)}`);
    }
    const data = await res.json();
    const parts = data?.candidates?.[0]?.content?.parts;
    const text = Array.isArray(parts) ? parts.map(p => p?.text || '').join('') : '';
    if (!text.trim()) throw new Error('Gemini API 返回内容为空');
    const um = data?.usageMetadata;
    if (um && typeof um === 'object' && typeof onUsage === 'function') {
      const inputTokens = Number(um.promptTokenCount || 0) || 0;
      const outputTokens = Number(um.candidatesTokenCount || 0) || 0;
      const cachedTokens = Number(um.cachedContentTokenCount || 0) || 0;
      const thinkingTokens = Number(um.thoughtsTokenCount || 0) || 0;
      const totalTokens = Number(um.totalTokenCount || 0) || 0;
      if (inputTokens > 0 || outputTokens > 0 || totalTokens > 0) {
        onUsage({ inputTokens, outputTokens, cachedTokens, thinkingTokens, totalTokens });
      }
    }
    return text;
  } finally {
    clearTimeout(timer);
  }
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

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: 'You are a concise assistant that outputs strictly valid JSON.' },
          { role: 'user', content: promptText }
        ]
      })
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`OpenAI API 请求失败 (${res.status}): ${errText.slice(0, 180)}`);
    }
    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content;
    const text = typeof content === 'string'
      ? content
      : (Array.isArray(content) ? content.map(c => c?.text || '').join('') : '');
    if (!text.trim()) throw new Error('OpenAI API 返回内容为空');
    const u = data?.usage;
    if (u && typeof u === 'object' && typeof onUsage === 'function') {
      const inputTokens = Number(u.prompt_tokens || 0) || 0;
      const outputTokens = Number(u.completion_tokens || 0) || 0;
      const cachedTokens = Number(u.prompt_tokens_details?.cached_tokens || 0) || 0;
      const thinkingTokens = Number(u.completion_tokens_details?.reasoning_tokens || 0) || 0;
      const totalTokens = Number(u.total_tokens || 0) || 0;
      if (inputTokens > 0 || outputTokens > 0 || totalTokens > 0) {
        onUsage({ inputTokens, outputTokens, cachedTokens, thinkingTokens, totalTokens });
      }
    }
    return text;
  } finally {
    clearTimeout(timer);
  }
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
 * Query current conversation's runState, projectId, parentConversationId, rootConversationId,
 * and state updateTime via ConversationService.GetConversation.
 */
export async function getConversationInfo(conversationId, { env = process.env, fetchImpl = fetch } = {}) {
  if (!conversationId || !env.ANTIGRAVITY_LS_ADDRESS || !env.ANTIGRAVITY_CSRF_TOKEN) {
    return {
      ok: false,
      runState: '',
      projectId: '',
      environmentId: '',
      parentConversationId: '',
      rootConversationId: '',
      updateTime: ''
    };
  }
  try {
    const data = await callConversationService('GetConversation', { conversationId }, { env, fetchImpl });
    return {
      ok: true,
      runState: String(data?.state?.runState || ''),
      projectId: String(data?.metadata?.projectId || ''),
      environmentId: String(data?.metadata?.environmentId || ''),
      parentConversationId: String(data?.metadata?.parentConversationId || ''),
      rootConversationId: String(data?.metadata?.rootConversationId || ''),
      updateTime: String(data?.state?.updateTime || '')
    };
  } catch {
    return {
      ok: false,
      runState: '',
      projectId: '',
      environmentId: '',
      parentConversationId: '',
      rootConversationId: '',
      updateTime: ''
    };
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
    : { runState: '', projectId: '', parentConversationId: '', rootConversationId: '', updateTime: '' };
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

const GUIDE_CATEGORIES = Object.freeze([
  '界面与设计',
  '前端与浏览器',
  '开发与代码',
  'AI 与媒体',
  '自动化与工作流',
  'Antigravity 管理',
  '其他'
]);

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
    desc: String(it.description || '').replace(/\s+/g, ' ').trim().slice(0, 320),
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

    const title = String(rawEntry.title || '').replace(/\s+/g, ' ').trim();
    const summary = String(rawEntry.summary || '').replace(/\s+/g, ' ').trim();
    if (!title && !summary) continue;

    const rawCat = String(rawEntry.category || '').trim();
    const category = GUIDE_CATEGORIES.includes(rawCat) ? rawCat : (skill.category || '其他');

    const whenToUse = Array.isArray(rawEntry.whenToUse)
      ? rawEntry.whenToUse.map(v => String(v || '').trim()).filter(Boolean).slice(0, 4)
      : [];
    const whenNotToUse = String(rawEntry.whenNotToUse || '').replace(/\s+/g, ' ').trim();
    const prompts = Array.isArray(rawEntry.prompts)
      ? rawEntry.prompts.map(v => String(v || '').trim()).filter(Boolean).slice(0, 4)
      : [];
    const distinction = String(rawEntry.distinction || '').replace(/\s+/g, ' ').trim();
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
        let invokeRes;
        try {
          invokeRes = await invokeModel(promptText, { timeoutMs: 30000 });
        } catch (err) {
          const meta = err?._invokeMeta || {};
          const usage = meta.usage || normalizeRunUsage(null, { promptText, responseText: '' });
          historyStore.append({
            kind: 'predict',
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
            error: err?.message || '预测失败',
            summary: '预测失败',
            detail: {}
          });
          throw err;
        }

        const { rawResponse, channel, model, durationMs, promptChars, responseChars, usage } = invokeRes;
        let parsed;
        try {
          parsed = parsePredictionResponse(rawResponse, mergedItems);
        } catch (err) {
          historyStore.append({
            kind: 'predict',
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
            error: err?.message || '预测结果格式无效',
            summary: '预测解析失败',
            detail: {}
          });
          throw err;
        }

        const refinedPredictions = refinePredictions(parsed.predictions, { digest });
        const predSummary = refinedPredictions.length
          ? `推荐 ${refinedPredictions.map(p => p.displayTitle || p.name).join('、')}`
          : '暂无需推荐';
        const runRecord = historyStore.append({
          kind: 'predict',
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
      const eligible = (Array.isArray(pendingSkills) ? pendingSkills : []).filter(
        it => it && it.enabled !== false && it.triggerMode !== 'auto' && it.copilotRole !== 'background' && it.guideStatus !== 'fresh'
      );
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
            return attemptOnce(subset);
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
          historyStore.append({
            kind: 'guides',
            trigger: 'manual',
            status: 'ok',
            at: new Date(nowImpl()).toISOString(),
            channel,
            model,
            resolvedModelLabel: stats.resolvedModelLabel,
            durationMs: stats.durationMs,
            promptChars: stats.promptChars,
            responseChars: stats.responseChars,
            inputTokens: stats.inputTokens,
            outputTokens: stats.outputTokens,
            cachedTokens: stats.cachedTokens,
            thinkingTokens: stats.thinkingTokens,
            totalTokens: stats.totalTokens,
            usageSource: stats.calls > 0 && stats.exactCalls === stats.calls ? 'exact' : 'estimated',
            summary: `生成 ${upsertRes.updatedCount} 张中文卡片`,
            detail: {
              attemptedCount: batch.length,
              generatedCount: upsertRes.updatedCount
            }
          });
          return {
            generatedCount: upsertRes.updatedCount,
            attemptedCount: batch.length,
            remainingPending: Math.max(0, eligible.length - upsertRes.updatedCount),
            channel,
            model
          };
        } catch (err) {
          const stats = err?._batchStats || {};
          historyStore.append({
            kind: 'guides',
            trigger: 'manual',
            status: 'error',
            at: new Date(nowImpl()).toISOString(),
            channel: stats.channel || '',
            model: stats.model || '',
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
            error: err?.message || '卡片生成失败',
            summary: '卡片生成失败',
            detail: { attemptedCount: batch.length, generatedCount: 0 }
          });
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
