import { existsSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { clampSingleLine, getAppDataDir, unwrapArgValue } from './storage-utils.mjs';

export const VALID_CONV_ID = /^[A-Za-z0-9._-]+$/;
const IMAGE_FILE_RE = /\.(?:png|jpe?g|webp|gif|bmp|avif)$/i;
const INLINE_IMAGE_RE = /data:image\/[a-z0-9.+-]+;base64,/i;
const LARGE_TOOL_OUTPUT_CHARS = 2500;
const SUBAGENT_CREATED_RE = /^Created the following subagent:\s*\{[\s\S]*?"conversationId"\s*:\s*"([A-Za-z0-9._-]+)"/m;
const BG_TASK_RE = /^Tool is running as a background task with task id:\s*([^\s]+)/m;
const TASK_DESC_RE = /^Task Description:\s*([^\r\n]+)/m;
const SENDER_RE = /\bsender=([^\s\]]+)/;
const STALE_TASK_TTL_MS = 2 * 60 * 60 * 1000;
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

function extractUserRequest(raw) {
  const text = String(raw || '');
  const matched = text.match(/<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/);
  const reqBody = matched ? clampSingleLine(matched[1]) : '';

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
    return clampSingleLine(combined, 500);
  }

  if (reqBody) {
    return reqBody.slice(0, 500);
  }

  return clampSingleLine(outside, 500);
}

function isBrainInternalPath(filePath, appDataDir) {
  const normPath = String(filePath || '').replace(/\\/g, '/');
  if (!normPath) return false;
  const normBrainRoot = `${join(appDataDir || '', 'brain').replace(/\\/g, '/').replace(/\/+$/, '')}/`;
  return normPath.startsWith(normBrainRoot) || normPath.includes('/.gemini/antigravity/brain/');
}

export function summarizeReplyText(text, maxLen = 700) {
  const clean = clampSingleLine(text);
  if (!clean) return '';
  if (clean.length <= maxLen) return clean;
  const half = Math.floor((maxLen - 3) / 2);
  return `${clean.slice(0, half)} … ${clean.slice(-half)}`;
}

function normalizeCmdText(val) {
  return clampSingleLine(val);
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

export function parseCreatedAtMs(val) {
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

function estimateEditToolImpact(toolName, args, appDataDir, precomputedPaths = null) {
  const safeArgs = args && typeof args === 'object' ? args : {};
  let paths = [];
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

  if (Array.isArray(precomputedPaths)) {
    paths = precomputedPaths;
  } else {
    for (const key of ['Path', 'TargetFile', 'AbsolutePath', 'FilePath', 'DirectoryPath']) {
      const p = unwrapArgValue(safeArgs[key]);
      if (typeof p === 'string' && p.trim()) {
        const cleanPath = p.trim();
        if (!isBrainInternalPath(cleanPath, appDataDir)) {
          paths.push(cleanPath);
        }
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
            const editPaths = [];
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
                    editPaths.push(cleanPath);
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
              const impact = estimateEditToolImpact(toolName, args, appDataDir, editPaths);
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
              pushBounded(commands, clampSingleLine(summary, 120), 8);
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
