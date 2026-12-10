import { createHash, timingSafeEqual } from 'node:crypto';
import { closeSync, fstatSync, openSync, readdirSync, readSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { statOf } from './storage-utils.mjs';

const SHA256_HEX_RE = /^[0-9a-f]{64}$/i;
const PI_TITLE_PREFIX_RE = /^(?:π|pi)\s+-\s+(.+)$/i;
const WRAPPER_TAG_NAMES = ['system-reminder', 'ide_opened_file', 'ide_selection', 'user_info'];
const MAX_CLEAN_INPUT_CHARS = 4000;

function decodeBase64Utf8(raw) {
  if (typeof raw !== 'string' || !raw) return '';
  try {
    return Buffer.from(raw, 'base64').toString('utf8');
  } catch {
    return '';
  }
}

function extractSessionFlagsFromArgv(argv) {
  let sessionRef = '';
  let sessionDir = '';
  let agentDir = '';
  for (let i = 0; i < argv.length; i += 1) {
    const arg = String(argv[i] || '');
    if (arg === '--session' && i + 1 < argv.length) {
      sessionRef = String(argv[i + 1] || '').trim();
      i += 1;
    } else if (arg.startsWith('--session=')) {
      sessionRef = arg.slice('--session='.length).trim();
    } else if (arg === '--session-dir' && i + 1 < argv.length) {
      sessionDir = String(argv[i + 1] || '').trim();
      i += 1;
    } else if (arg.startsWith('--session-dir=')) {
      sessionDir = arg.slice('--session-dir='.length).trim();
    } else if (arg === '--agent-dir' && i + 1 < argv.length) {
      agentDir = String(argv[i + 1] || '').trim();
      i += 1;
    } else if (arg.startsWith('--agent-dir=')) {
      agentDir = arg.slice('--agent-dir='.length).trim();
    }
  }
  return { sessionRef, sessionDir, agentDir };
}

/**
 * Parse and MAC-verify an OSC 7577 program-resume payload emitted by Pi.
 */
export function parseTerminalOscResume(payload, expectedToken) {
  if (typeof payload !== 'string' || !payload.startsWith('7577;')) return null;
  if (typeof expectedToken !== 'string' || !expectedToken) return null;

  const raw = payload.slice(5);
  const macIdx = raw.lastIndexOf(':mac=');
  if (macIdx <= 0) return null;

  const body = raw.slice(0, macIdx);
  const macHex = raw.slice(macIdx + 5).trim();
  if (!SHA256_HEX_RE.test(macHex)) return null;

  let actualMac;
  try {
    actualMac = Buffer.from(macHex, 'hex');
  } catch {
    return null;
  }
  const expectedMac = createHash('sha256')
    .update(`${body}:${expectedToken}`, 'utf8')
    .digest();
  if (actualMac.length !== expectedMac.length || !timingSafeEqual(actualMac, expectedMac)) {
    return null;
  }

  let isClear = false;
  let argv = [];
  let cwd = '';

  for (const part of body.split(':')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = part.slice(0, eq);
    const val = part.slice(eq + 1);
    if (key === 'clear' && val === '1') {
      isClear = true;
    } else if (key === 'argv' && val) {
      argv = val
        .split(',')
        .map(token => decodeBase64Utf8(token))
        .filter(token => token.length > 0);
    } else if (key === 'cwd' && val) {
      cwd = decodeBase64Utf8(val);
    }
  }

  if (isClear) {
    return {
      protocol: 'osc7577',
      clear: true,
      argv: [],
      cwd: '',
      sessionRef: '',
      sessionDir: '',
      agentDir: ''
    };
  }

  const { sessionRef, sessionDir, agentDir } = extractSessionFlagsFromArgv(argv);
  return {
    protocol: 'osc7577',
    clear: false,
    argv,
    cwd,
    sessionRef,
    sessionDir,
    agentDir
  };
}

/**
 * Parse OSC 0 / OSC 2 terminal title updates when they match Pi's title format.
 */
export function parseTerminalOscTitle(payload, { cwdBasename = '' } = {}) {
  if (typeof payload !== 'string') return null;
  if (!payload.startsWith('0;') && !payload.startsWith('2;')) return null;

  const rawTitle = payload
    .slice(2)
    .replace(/[\x00-\x1f\x7f]+/g, ' ')
    .trim();
  if (!rawTitle) return null;

  const match = rawTitle.match(PI_TITLE_PREFIX_RE);
  if (!match) return null;

  const rest = match[1].trim();
  if (!rest) return null;

  const cleanCwdBase = typeof cwdBasename === 'string' ? cwdBasename.trim() : '';
  if (cleanCwdBase) {
    if (rest === cleanCwdBase) {
      return { protocol: 'oscTitle', app: 'pi', sessionName: '' };
    }
    const suffix = ` - ${cleanCwdBase}`;
    if (rest.endsWith(suffix)) {
      return {
        protocol: 'oscTitle',
        app: 'pi',
        sessionName: rest.slice(0, -suffix.length).trim()
      };
    }
  }

  const lastSep = rest.lastIndexOf(' - ');
  if (lastSep > 0) {
    return {
      protocol: 'oscTitle',
      app: 'pi',
      sessionName: rest.slice(0, lastSep).trim()
    };
  }

  return { protocol: 'oscTitle', app: 'pi', sessionName: '' };
}

/**
 * Compute Pi's encoded session storage directory for a given working directory.
 */
export function getPiSessionDir(cwd, { agentDir = '', home = homedir(), env = process.env } = {}) {
  const resolvedCwd = resolve(String(cwd || home || homedir()));
  const resolvedAgentDir = resolve(
    String(agentDir || env?.PI_CODING_AGENT_DIR || join(home, '.pi', 'agent'))
  );
  const safePath = `--${resolvedCwd.replace(/^[/\\]/, '').replace(/[/\\:]/g, '-')}--`;
  return join(resolvedAgentDir, 'sessions', safePath);
}

/**
 * Locate the `.jsonl` session file on disk for a Pi session ID or path reference.
 */
export function resolvePiSessionFile({
  sessionRef = '',
  sessionDir = '',
  agentDir = '',
  cwd = '',
  home = homedir(),
  env = process.env
} = {}) {
  const ref = typeof sessionRef === 'string' ? sessionRef.trim() : '';
  if (!ref) return '';

  if (isAbsolute(ref) && ref.endsWith('.jsonl') && statOf(ref).isFile) {
    return ref;
  }

  const dir = sessionDir
    ? resolve(String(sessionDir))
    : getPiSessionDir(cwd, { agentDir, home, env });

  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return '';
  }

  const exactMatches = [];
  const partialMatches = [];
  const exactSuffix = `_${ref}.jsonl`;
  const exactName = `${ref}.jsonl`;
  const partialNeedle = `_${ref}`;

  for (const name of entries) {
    if (!name.endsWith('.jsonl')) continue;
    if (name === exactName || name.endsWith(exactSuffix)) {
      exactMatches.push(join(dir, name));
    } else if (name.includes(partialNeedle)) {
      partialMatches.push(join(dir, name));
    }
  }

  const candidates = exactMatches.length > 0 ? exactMatches : partialMatches;
  if (candidates.length === 0) return '';
  if (candidates.length === 1) {
    return statOf(candidates[0]).isFile ? candidates[0] : '';
  }

  let bestPath = '';
  let bestMtime = -1;
  for (const candidate of candidates) {
    const st = statOf(candidate);
    if (st.isFile && st.mtimeMs >= bestMtime) {
      bestMtime = st.mtimeMs;
      bestPath = candidate;
    }
  }
  return bestPath;
}

function stripWrapperTagsLinear(input) {
  let text = input;
  for (const tag of WRAPPER_TAG_NAMES) {
    const openTag = `<${tag}`;
    const closeTag = `</${tag}>`;
    let out = '';
    let pos = 0;
    while (pos < text.length) {
      const start = text.indexOf(openTag, pos);
      if (start === -1) {
        out += text.slice(pos);
        break;
      }
      const nextCh = text[start + openTag.length];
      if (nextCh !== '>' && nextCh !== ' ' && nextCh !== '\t' && nextCh !== '\n' && nextCh !== '\r') {
        out += text.slice(pos, start + openTag.length);
        pos = start + openTag.length;
        continue;
      }
      const end = text.indexOf(closeTag, start + openTag.length);
      if (end === -1) {
        out += text.slice(pos, start);
        break;
      }
      out += text.slice(pos, start);
      out += ' ';
      pos = end + closeTag.length;
    }
    text = out;
  }
  return text;
}

function stripCodeFencesLinear(input) {
  const lines = input.split(/\r?\n/);
  const outsideLines = [];
  const insideLines = [];
  let inFence = false;

  for (const line of lines) {
    const trimmed = line.trimStart();
    if (trimmed.startsWith('```')) {
      inFence = !inFence;
      continue;
    }
    if (inFence) {
      insideLines.push(line);
    } else {
      outsideLines.push(line);
    }
  }

  const hasOutsideText = outsideLines.some(line => line.trim().length > 0);
  if (hasOutsideText) return outsideLines;

  const firstInside = insideLines.find(line => line.trim().length > 0);
  return firstInside ? [firstInside] : [];
}

/**
 * Normalize raw Pi prompt text into a clean single-line topic string in O(N) time.
 */
export function cleanPiPromptText(raw) {
  if (typeof raw !== 'string' || !raw) return '';
  const sliced = raw.slice(0, MAX_CLEAN_INPUT_CHARS);
  const unwrapped = stripWrapperTagsLinear(sliced);
  const lines = stripCodeFencesLinear(unwrapped);

  const cleanedParts = [];
  for (const rawLine of lines) {
    let line = rawLine.trim();
    if (!line) continue;
    if (/^(?:-{3,}|\*{3,}|={3,})$/.test(line)) continue;
    line = line
      .replace(/^#{1,6}\s+/, '')
      .replace(/^>+\s*/, '')
      .replace(/^(?:[-*•⏺]|\d+\.)\s+/, '')
      .trim();
    if (line) cleanedParts.push(line);
  }

  return cleanedParts
    .join(' ')
    .replace(/[\x00-\x1f\x7f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Truncate text to a visual width budget (CJK/fullwidth = 2 units, ASCII = 1 unit).
 */
export function truncateDisplayUnits(text, maxUnits = 44) {
  const clean = typeof text === 'string' ? text.trim() : '';
  if (!clean || maxUnits <= 1) return clean;

  let totalUnits = 0;
  for (const ch of clean) {
    const cp = ch.codePointAt(0) || 0;
    totalUnits += cp > 0x2e7f ? 2 : 1;
  }
  if (totalUnits <= maxUnits) return clean;

  const budget = maxUnits - 1;
  let units = 0;
  let cutIndex = 0;
  let idx = 0;
  for (const ch of clean) {
    const cp = ch.codePointAt(0) || 0;
    const w = cp > 0x2e7f ? 2 : 1;
    if (units + w > budget) break;
    units += w;
    idx += ch.length;
    cutIndex = idx;
  }

  let head = clean.slice(0, cutIndex);
  if (head.length > 10) {
    const lastSpace = head.lastIndexOf(' ');
    if (lastSpace > 0 && head.length - lastSpace <= 8) {
      const candidate = head.slice(0, lastSpace);
      if (candidate.trim().length > 0) head = candidate;
    }
  }
  head = head.replace(/[\s,.;:!?，。、：；！？\-—]+$/u, '');
  return head ? `${head}…` : `${clean.slice(0, Math.max(1, cutIndex))}…`;
}

/**
 * Format display title candidates and hover summary from Pi session name and user prompts.
 */
export function formatPiSessionDisplay({
  sessionName = '',
  firstUserMessage = '',
  latestUserMessage = ''
} = {}) {
  const cleanName = cleanPiPromptText(sessionName);
  const explicitTitle = cleanName ? truncateDisplayUnits(cleanName, 44) : '';
  const firstClean = cleanPiPromptText(firstUserMessage);
  const latestClean = cleanPiPromptText(latestUserMessage);
  const promptTitle = firstClean ? truncateDisplayUnits(firstClean, 44) : '';

  let summary = '';
  if (firstClean) {
    if (latestClean && latestClean !== firstClean) {
      summary = `首问：${truncateDisplayUnits(firstClean, 90)} · 最近：${truncateDisplayUnits(latestClean, 90)}`;
    } else {
      summary = truncateDisplayUnits(firstClean, 180);
    }
  }

  return { explicitTitle, promptTitle, summary };
}

function extractUserMessageText(entry) {
  const msg = entry?.message;
  if (!msg || msg.role !== 'user') return '';
  if (typeof msg.content === 'string') return msg.content.trim();
  if (Array.isArray(msg.content)) {
    const parts = [];
    for (const block of msg.content) {
      if (block && block.type === 'text' && typeof block.text === 'string' && block.text.trim()) {
        parts.push(block.text.trim());
      }
    }
    return parts.join('\n').trim();
  }
  return '';
}

function scanJsonlChunk(chunkText, state, skipFirstPartialLine) {
  let start = 0;
  if (skipFirstPartialLine) {
    const nl = chunkText.indexOf('\n');
    if (nl === -1) return;
    start = nl + 1;
  }

  while (start < chunkText.length) {
    const nl = chunkText.indexOf('\n', start);
    const end = nl === -1 ? chunkText.length : nl;
    const line = chunkText.slice(start, end).trim();
    start = end + 1;

    if (!line) continue;
    const isSessionInfo = line.includes('"session_info"');
    const isUserMsg = line.includes('"message"') && line.includes('"user"');
    if (!isSessionInfo && !isUserMsg) continue;

    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (!entry || typeof entry !== 'object') continue;

    if (entry.type === 'session_info') {
      state.sessionName = typeof entry.name === 'string' ? entry.name.trim() : '';
    } else if (entry.type === 'message' && entry.message?.role === 'user') {
      const text = extractUserMessageText(entry);
      if (text) {
        if (!state.firstUserMessage) state.firstUserMessage = text;
        state.latestUserMessage = text;
      }
    }
  }
}

/**
 * Read bounded head+tail slices from a Pi `.jsonl` session file to extract name and prompts.
 */
export function readPiSessionMetadata(
  filePath,
  { maxHeadBytes = 256 * 1024, maxTailBytes = 128 * 1024 } = {}
) {
  if (typeof filePath !== 'string' || !filePath.endsWith('.jsonl')) {
    return { ok: false, mtimeMs: 0, size: 0, sessionName: '', firstUserMessage: '', latestUserMessage: '' };
  }

  let fd = null;
  try {
    fd = openSync(filePath, 'r');
    const st = fstatSync(fd);
    if (!st.isFile()) {
      return { ok: false, mtimeMs: 0, size: 0, sessionName: '', firstUserMessage: '', latestUserMessage: '' };
    }
    const size = Number(st.size || 0);
    const mtimeMs = Number(st.mtimeMs || 0);
    const state = {
      sessionName: '',
      firstUserMessage: '',
      latestUserMessage: ''
    };

    if (size === 0) {
      return { ok: true, mtimeMs, size, ...state };
    }

    if (size <= maxHeadBytes + maxTailBytes) {
      const buf = Buffer.allocUnsafe(size);
      const bytesRead = readSync(fd, buf, 0, size, 0);
      scanJsonlChunk(buf.subarray(0, bytesRead).toString('utf8'), state, false);
      return { ok: true, mtimeMs, size, ...state };
    }

    const headLen = Math.min(size, maxHeadBytes);
    const headBuf = Buffer.allocUnsafe(headLen);
    const headRead = readSync(fd, headBuf, 0, headLen, 0);
    scanJsonlChunk(headBuf.subarray(0, headRead).toString('utf8'), state, false);

    const tailLen = Math.min(size - headLen, maxTailBytes);
    if (tailLen > 0) {
      const tailOffset = size - tailLen;
      const tailBuf = Buffer.allocUnsafe(tailLen);
      const tailRead = readSync(fd, tailBuf, 0, tailLen, tailOffset);
      scanJsonlChunk(tailBuf.subarray(0, tailRead).toString('utf8'), state, true);
    }

    return { ok: true, mtimeMs, size, ...state };
  } catch {
    return { ok: false, mtimeMs: 0, size: 0, sessionName: '', firstUserMessage: '', latestUserMessage: '' };
  } finally {
    if (fd !== null) {
      try { closeSync(fd); } catch {}
    }
  }
}
