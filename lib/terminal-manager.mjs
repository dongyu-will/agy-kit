import { execFile, spawn, spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { accessSync, constants as fsConstants, existsSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCleanGuiEnv } from './debug-launcher.mjs';
import {
  formatPiSessionDisplay,
  parseTerminalOscResume,
  parseTerminalOscTitle,
  readPiSessionMetadata,
  resolvePiSessionFile
} from './pi-session-title.mjs';
import { resolveProjectWorkspaceDirs } from './scanner.mjs';
import { defaultDataDir } from './settings.mjs';
import { atomicWriteJson, statOf } from './storage-utils.mjs';

const DEFAULT_HELPER_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'pty-helper.py');

export const DEFAULT_TERMINAL_CONFIG = Object.freeze({
  defaultPreset: 'pi',
  customCommand: '',
  fontSize: 13
});

const VALID_PRESETS = new Set(['pi', 'shell', 'custom']);

/**
 * Clamp terminal grid dimensions to safe bounds matching pty-helper.py.
 */
export function clampTerminalSize(cols = 120, rows = 36) {
  const rawCols = Number(cols);
  const rawRows = Number(rows);
  const c = Number.isFinite(rawCols) ? Math.max(20, Math.min(500, Math.round(rawCols))) : 120;
  const r = Number.isFinite(rawRows) ? Math.max(5, Math.min(200, Math.round(rawRows))) : 36;
  return { cols: c, rows: r };
}

/**
 * Sanitize terminal configuration values against defaults.
 */
export function sanitizeTerminalConfig(raw, fallback = DEFAULT_TERMINAL_CONFIG) {
  const base = fallback && typeof fallback === 'object' ? fallback : DEFAULT_TERMINAL_CONFIG;
  const input = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};

  const presetCandidate = typeof input.defaultPreset === 'string' ? input.defaultPreset.trim().toLowerCase() : '';
  const basePreset = VALID_PRESETS.has(base.defaultPreset) ? base.defaultPreset : DEFAULT_TERMINAL_CONFIG.defaultPreset;
  const defaultPreset = VALID_PRESETS.has(presetCandidate) ? presetCandidate : basePreset;

  const customCommand = typeof input.customCommand === 'string'
    ? input.customCommand.trim().slice(0, 300)
    : (typeof base.customCommand === 'string' ? base.customCommand.trim().slice(0, 300) : '');

  const parsedFont = Number(input.fontSize);
  const baseFont = Number.isFinite(Number(base.fontSize)) ? Number(base.fontSize) : DEFAULT_TERMINAL_CONFIG.fontSize;
  const fontSize = Number.isFinite(parsedFont)
    ? Math.max(11, Math.min(20, Math.round(parsedFont)))
    : Math.max(11, Math.min(20, Math.round(baseFont)));

  return {
    defaultPreset,
    customCommand,
    fontSize
  };
}

/**
 * Create a persistent JSON store for terminal configuration.
 */
export function createTerminalConfigStore(dataDir = defaultDataDir()) {
  const filePath = join(dataDir, 'terminal-config.json');

  const readFromDisk = () => {
    if (!existsSync(filePath)) return { ...DEFAULT_TERMINAL_CONFIG };
    try {
      const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
      return sanitizeTerminalConfig(parsed, DEFAULT_TERMINAL_CONFIG);
    } catch {
      return { ...DEFAULT_TERMINAL_CONFIG };
    }
  };

  let current = readFromDisk();

  return {
    filePath,
    get() {
      return { ...current };
    },
    set(patch) {
      if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
        return { ...current };
      }
      const next = sanitizeTerminalConfig({ ...current, ...patch }, current);
      current = next;
      atomicWriteJson(filePath, next);
      return { ...next };
    }
  };
}

const DEFAULT_VOLATILE_SHELL_KEYS = new Set(['PWD', 'OLDPWD', 'SHLVL', '_', 'TERM', 'COLORTERM']);

function defaultIsExecutable(filePath) {
  try {
    if (!statSync(filePath).isFile()) return false;
    accessSync(filePath, fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Locate the first executable file matching `cmdName` inside a colon-delimited PATH string.
 */
export function findExecutableInPath(cmdName, pathStr = '', isExecutable = null) {
  const name = typeof cmdName === 'string' ? cmdName.trim() : '';
  if (!name || typeof pathStr !== 'string' || !pathStr) return '';
  const checkExec = typeof isExecutable === 'function' ? isExecutable : defaultIsExecutable;
  for (const rawDir of pathStr.split(':')) {
    const dir = rawDir.trim();
    if (!dir) continue;
    const candidate = join(dir, name);
    try {
      if (checkExec(candidate)) return candidate;
    } catch {}
  }
  return '';
}

/**
 * Build a clean PTY environment with proper terminal capabilities and user CLI bin paths.
 */
export function buildTerminalEnv({
  baseEnv = process.env,
  shellEnv = null,
  home = homedir(),
  exists = existsSync,
  osc7577Token = ''
} = {}) {
  const filteredShellEnv = {};
  if (shellEnv && typeof shellEnv === 'object' && !Array.isArray(shellEnv)) {
    for (const [k, v] of Object.entries(shellEnv)) {
      if (DEFAULT_VOLATILE_SHELL_KEYS.has(k) || v === undefined || v === null) continue;
      filteredShellEnv[k] = v;
    }
  }
  const env = buildCleanGuiEnv({ ...filteredShellEnv, ...(baseEnv || {}) });
  env.TERM = 'xterm-256color';
  env.COLORTERM = 'truecolor';
  if (!env.LANG || !String(env.LANG).trim()) {
    env.LANG = 'en_US.UTF-8';
  }
  if (env.PI_PROGRAM_STATUS === undefined || String(env.PI_PROGRAM_STATUS).trim() === '') {
    env.PI_PROGRAM_STATUS = '1';
  }
  if (
    typeof osc7577Token === 'string' &&
    osc7577Token &&
    (env.OSC7577_TOKEN === undefined || String(env.OSC7577_TOKEN).trim() === '')
  ) {
    env.OSC7577_TOKEN = osc7577Token;
  }

  const candidateBins = [
    join(home, '.local', 'bin'),
    join(home, '.pi', 'agent', 'bin'),
    join(home, '.proto', 'shims'),
    '/opt/homebrew/bin',
    '/usr/local/bin'
  ];

  const basePathParts = String(baseEnv?.PATH || '')
    .split(':')
    .map(p => p.trim())
    .filter(Boolean);
  const shellPathParts = typeof shellEnv?.PATH === 'string'
    ? shellEnv.PATH.split(':').map(p => p.trim()).filter(Boolean)
    : [];

  const existingCandidateBins = [];
  for (const dir of candidateBins) {
    try {
      if (exists(dir)) {
        existingCandidateBins.push(dir);
      }
    } catch {}
  }

  if (shellPathParts.length > 0) {
    const deduped = [];
    const seen = new Set();
    for (const part of [...existingCandidateBins, ...shellPathParts, ...basePathParts]) {
      if (!part || seen.has(part)) continue;
      seen.add(part);
      deduped.push(part);
    }
    env.PATH = deduped.join(':');
  } else {
    const existingSet = new Set(basePathParts);
    const prepended = [];
    for (const dir of existingCandidateBins) {
      if (existingSet.has(dir)) continue;
      prepended.push(dir);
      existingSet.add(dir);
    }
    env.PATH = [...prepended, ...basePathParts].join(':');
  }

  return env;
}

/**
 * Resolve the shell/CLI argv for a terminal preset (`pi`, `shell`, or `custom`).
 */
export function resolvePresetCommand({
  preset = 'pi',
  customCommand = '',
  extraArgs = [],
  env = process.env,
  exists = existsSync,
  isExecutable = null,
  shellEnvReady = false
} = {}) {
  let shell = typeof env?.SHELL === 'string' && env.SHELL.trim() ? env.SHELL.trim() : '';
  if (!shell) {
    shell = exists('/bin/zsh') ? '/bin/zsh' : '/bin/sh';
  }
  const normalizedPreset = VALID_PRESETS.has(String(preset || '').trim().toLowerCase())
    ? String(preset).trim().toLowerCase()
    : 'pi';
  const cleanCustom = typeof customCommand === 'string' ? customCommand.trim() : '';
  const args = Array.isArray(extraArgs) ? extraArgs.map(a => String(a)) : [];

  if (normalizedPreset === 'custom') {
    if (cleanCustom) {
      const firstToken = cleanCustom.match(/^([A-Za-z0-9._-]+)(?:\s|$)/)?.[1] || '';
      const canUseNonInteractive = Boolean(
        shellEnvReady && firstToken && findExecutableInPath(firstToken, env?.PATH || '', isExecutable)
      );
      return {
        preset: 'custom',
        commandLabel: cleanCustom,
        argv: [shell, canUseNonInteractive ? '-lc' : '-lic', cleanCustom]
      };
    }
    return {
      preset: 'shell',
      commandLabel: basename(shell) || 'shell',
      argv: [shell, '-l']
    };
  }

  if (normalizedPreset === 'shell') {
    return {
      preset: 'shell',
      commandLabel: basename(shell) || 'shell',
      argv: [shell, '-l']
    };
  }

  const piPath = findExecutableInPath('pi', env?.PATH || '', isExecutable);
  if (piPath) {
    return {
      preset: 'pi',
      commandLabel: args.length > 0 ? `pi ${args.join(' ')}`.trim() : 'pi',
      argv: [piPath, ...args]
    };
  }

  if (args.length > 0) {
    return {
      preset: 'pi',
      commandLabel: `pi ${args.join(' ')}`.trim(),
      argv: [shell, '-lic', 'exec pi "$@"', 'pi', ...args]
    };
  }

  return {
    preset: 'pi',
    commandLabel: 'pi',
    argv: [shell, '-lic', 'exec pi']
  };
}

function normalizeFolderCandidate(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('file://')) {
    try {
      return fileURLToPath(trimmed);
    } catch {
      return '';
    }
  }
  return trimmed;
}

/**
 * Resolve an existing working directory from explicit cwd, projectId, or home fallback.
 */
export function resolveTerminalCwd({
  cwd = '',
  projectId = '',
  resolveProjectWorkspaceDirsImpl = resolveProjectWorkspaceDirs,
  home = homedir()
} = {}) {
  const hasExplicitCwd = typeof cwd === 'string' && cwd.trim().length > 0;
  const hasProjectId = typeof projectId === 'string' && projectId.trim().length > 0;
  const direct = normalizeFolderCandidate(cwd);
  if (direct && statOf(direct).isDir) {
    return direct;
  }
  if (hasProjectId) {
    try {
      const dirs = resolveProjectWorkspaceDirsImpl(projectId.trim());
      if (Array.isArray(dirs)) {
        for (const candidate of dirs) {
          const clean = normalizeFolderCandidate(candidate);
          if (clean && statOf(clean).isDir) return clean;
        }
      }
    } catch {}
  }
  if (hasExplicitCwd || hasProjectId) {
    return '';
  }
  if (home && statOf(home).isDir) return home;
  return process.cwd();
}

function presetDisplayName(preset) {
  if (preset === 'pi') return 'Pi';
  if (preset === 'shell') return 'Shell';
  return '终端';
}

const MAX_OSC_BYTES = 4096;
const VALID_OSC_7501_STATES = new Set(['idle', 'working', 'blocked', 'done', 'error', 'clear']);

/**
 * Create a streaming Buffer-based OSC escape sequence parser handling chunk boundaries.
 */
export function createTerminalOscParser(onOsc) {
  let state = 'normal';
  let chunks = [];
  let totalBytes = 0;
  let overflow = false;

  const resetOsc = () => {
    chunks = [];
    totalBytes = 0;
    overflow = false;
  };

  const emitOsc = () => {
    if (!overflow && totalBytes > 0 && typeof onOsc === 'function') {
      const buf = chunks.length === 1 ? chunks[0] : Buffer.concat(chunks, totalBytes);
      try {
        onOsc(buf.toString('utf8'));
      } catch {}
    }
    resetOsc();
    state = 'normal';
  };

  return {
    feed(input) {
      const buf = Buffer.isBuffer(input) ? input : Buffer.from(input || '');
      let i = 0;
      const len = buf.length;
      while (i < len) {
        if (state === 'normal') {
          const escIdx = buf.indexOf(0x1b, i);
          if (escIdx === -1) break;
          state = 'esc';
          i = escIdx + 1;
          continue;
        }

        const byte = buf[i];
        if (state === 'esc') {
          if (byte === 0x5d) {
            resetOsc();
            state = 'osc';
          } else if (byte === 0x1b) {
            state = 'esc';
          } else {
            state = 'normal';
          }
          i += 1;
          continue;
        }

        if (state === 'osc_esc') {
          if (byte === 0x5c) {
            emitOsc();
            i += 1;
            continue;
          }
          if (byte === 0x5d) {
            resetOsc();
            state = 'osc';
            i += 1;
            continue;
          }
          if (byte === 0x1b) {
            state = 'osc_esc';
            i += 1;
            continue;
          }
          resetOsc();
          state = 'normal';
          i += 1;
          continue;
        }

        // state === 'osc': scan quickly for BEL (0x07) or ESC (0x1b)
        let end = i;
        let termByte = -1;
        while (end < len) {
          const b = buf[end];
          if (b === 0x07 || b === 0x1b) {
            termByte = b;
            break;
          }
          end += 1;
        }
        if (!overflow && end > i) {
          const sliceLen = end - i;
          if (totalBytes + sliceLen > MAX_OSC_BYTES) {
            overflow = true;
            chunks = [];
            totalBytes = 0;
          } else {
            chunks.push(buf.subarray(i, end));
            totalBytes += sliceLen;
          }
        }
        if (termByte === 0x07) {
          emitOsc();
          i = end + 1;
        } else if (termByte === 0x1b) {
          state = 'osc_esc';
          i = end + 1;
        } else {
          break;
        }
      }
    },
    reset() {
      resetOsc();
      state = 'normal';
    }
  };
}

/**
 * Parse OSC 7501 (program status) or OSC 9;4 (terminal progress) payloads into normalized status.
 */
export function parseTerminalOscStatus(payload) {
  if (typeof payload !== 'string' || !payload) return null;

  if (payload.startsWith('7501;')) {
    const body = payload.slice(5);
    if (!body || body === '?' || body.startsWith('?:')) return null;
    let state = '';
    let kind = '';
    let message = '';
    for (const part of body.split(':')) {
      const eq = part.indexOf('=');
      if (eq <= 0) continue;
      const key = part.slice(0, eq);
      const val = part.slice(eq + 1);
      if (key === 'state') {
        if (VALID_OSC_7501_STATES.has(val)) state = val;
      } else if (key === 'kind') {
        kind = val.replace(/[\x00-\x1f\x7f]+/g, ' ').trim().slice(0, 40);
      } else if (key === 'msg' && val) {
        try {
          const decoded = Buffer.from(val, 'base64').toString('utf8');
          message = decoded.replace(/[\x00-\x1f\x7f]+/g, ' ').trim().slice(0, 120);
        } catch {}
      }
    }
    if (!state) return null;
    return {
      protocol: 'osc7501',
      state,
      kind: state === 'blocked' ? kind : '',
      message: state === 'clear' ? '' : message
    };
  }

  if (payload.startsWith('9;4;')) {
    const match = payload.match(/^9;4;([0-4])(?:;|$)/);
    if (!match) return null;
    const code = match[1];
    if (code === '3' || code === '1') {
      return { protocol: 'osc94', state: 'working', kind: '', message: '' };
    }
    if (code === '0') {
      return { protocol: 'osc94', state: 'clear', kind: '', message: '' };
    }
    if (code === '2') {
      return { protocol: 'osc94', state: 'error', kind: '', message: '' };
    }
    if (code === '4') {
      return { protocol: 'osc94', state: 'blocked', kind: '', message: '' };
    }
  }

  return null;
}

function makeSessionTitle({ explicitTitle, preset, projectName, cwd, sessions }) {
  const custom = typeof explicitTitle === 'string' ? explicitTitle.trim().slice(0, 80) : '';
  if (custom) return custom;
  const baseLabel = presetDisplayName(preset);
  const scopeName = (typeof projectName === 'string' && projectName.trim())
    ? projectName.trim()
    : (basename(cwd) || '');
  const baseTitle = scopeName ? `${baseLabel} · ${scopeName}` : baseLabel;
  const existingTitles = new Set([...sessions.values()].map(s => s.title));
  if (!existingTitles.has(baseTitle)) return baseTitle;
  for (let i = 2; i < 100; i += 1) {
    const candidate = `${baseLabel} #${i}${scopeName ? ` · ${scopeName}` : ''}`;
    if (!existingTitles.has(candidate)) return candidate;
  }
  return `${baseTitle} (${Date.now().toString(36).slice(-4)})`;
}

/**
 * Create the sidecar PTY terminal session manager.
 */
export function createTerminalManager({
  dataDir = defaultDataDir(),
  configStore = null,
  pythonPath = 'python3',
  helperPath = DEFAULT_HELPER_PATH,
  resolveProjectWorkspaceDirsImpl = resolveProjectWorkspaceDirs,
  spawnImpl = spawn,
  checkPythonAvailable = null,
  preloadShellEnv = false,
  loadShellEnv = null,
  baseEnv = process.env,
  home = homedir(),
  onEvent = () => {},
  onRunningCountChange = null,
  maxSessions = 16,
  maxScrollbackBytes = 256 * 1024,
  batchMs = 12
} = {}) {
  const store = configStore || createTerminalConfigStore(dataDir);
  const sessions = new Map();
  const clientAttachments = new Map();
  let disposed = false;
  let cachedPythonAvailable = null;
  let cachedShellEnv = null;
  let shellEnvReady = false;
  let shellEnvStarted = false;
  let shellEnvChild = null;
  let lastRunningCount = 0;

  const getRunningCount = () => {
    let count = 0;
    for (const s of sessions.values()) {
      if (s.status === 'running') count += 1;
    }
    return count;
  };

  const notifyRunningCount = () => {
    const count = getRunningCount();
    if (count === lastRunningCount) return;
    lastRunningCount = count;
    if (typeof onRunningCountChange === 'function') {
      try {
        onRunningCountChange(count);
      } catch {}
    }
  };

  const warmShellEnv = () => {
    if (disposed || shellEnvStarted || typeof loadShellEnv === 'function') return;
    if (preloadShellEnv !== true || spawnImpl !== spawn) return;
    shellEnvStarted = true;
    const shell = typeof baseEnv?.SHELL === 'string' && baseEnv.SHELL.trim()
      ? baseEnv.SHELL.trim()
      : (existsSync('/bin/zsh') ? '/bin/zsh' : '/bin/sh');
    try {
      const quotedPy = `'${String(pythonPath).replace(/'/g, "'\\''")}'`;
      const envCmd = `${quotedPy} -c "import json,os,sys; sys.stdout.write('__AGY_ENV__' + json.dumps(dict(os.environ)) + '__AGY_ENV__')"`;
      shellEnvChild = execFile(
        shell,
        ['-lic', envCmd],
        {
          timeout: 4000,
          maxBuffer: 2 * 1024 * 1024,
          env: buildTerminalEnv({ baseEnv, home })
        },
        (err, stdout) => {
          shellEnvChild = null;
          if (disposed || err || typeof stdout !== 'string') return;
          const match = stdout.match(/__AGY_ENV__([\s\S]*?)__AGY_ENV__/);
          if (!match) return;
          try {
            const parsed = JSON.parse(match[1]);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              cachedShellEnv = parsed;
              shellEnvReady = true;
            }
          } catch {}
        }
      );
      shellEnvChild?.unref?.();
    } catch {}
  };

  if (typeof loadShellEnv === 'function') {
    shellEnvStarted = true;
    Promise.resolve()
      .then(() => loadShellEnv())
      .then(res => {
        if (disposed || !res || typeof res !== 'object' || Array.isArray(res)) return;
        cachedShellEnv = res;
        shellEnvReady = true;
      })
      .catch(() => {});
  }

  const getAvailability = () => {
    if (cachedPythonAvailable === null) {
      if (typeof checkPythonAvailable === 'function') {
        try {
          cachedPythonAvailable = Boolean(checkPythonAvailable());
        } catch {
          cachedPythonAvailable = false;
        }
      } else {
        try {
          const res = spawnSync(pythonPath, ['-c', 'import pty'], {
            timeout: 2000,
            stdio: 'ignore'
          });
          cachedPythonAvailable = res.status === 0;
        } catch {
          cachedPythonAvailable = false;
        }
      }
    }
    return cachedPythonAvailable
      ? { available: true, unavailableReason: '' }
      : { available: false, unavailableReason: '未检测到 Python 3 (pty 模块)，暂无法启动终端' };
  };

  const publicSession = s => ({
    id: s.id,
    projectId: s.projectId,
    projectName: s.projectName,
    cwd: s.cwd,
    title: s.title,
    summary: s.summary || '',
    titleSource: s.titleSource || 'default',
    preset: s.preset,
    command: s.command,
    status: s.status,
    activity: s.activity || 'idle',
    activityKind: s.activityKind || '',
    activityMessage: s.activityMessage || '',
    exitCode: s.exitCode,
    createdAt: s.createdAt,
    lastActivityAt: s.lastActivityAt,
    cols: s.cols,
    rows: s.rows,
    seq: s.seq,
    generation: s.generation || 1
  });

  const list = () =>
    [...sessions.values()]
      .sort((a, b) => a.createdAt - b.createdAt)
      .map(publicSession);

  const emitEvent = (evt, targetClientIds = null) => {
    if (disposed) return;
    try {
      onEvent(evt, targetClientIds);
    } catch {}
  };

  const attachClientToSession = (clientId, executionContextId, sessionId) => {
    if (!clientId || !sessionId) return;
    const key = `${clientId}::${executionContextId ?? ''}`;
    let entry = clientAttachments.get(key);
    if (!entry) {
      entry = {
        clientId,
        executionContextId: executionContextId ?? null,
        sessionIds: new Set()
      };
      clientAttachments.set(key, entry);
    }
    entry.sessionIds.add(sessionId);
  };

  const getAttachedTargets = sessionId => {
    const targets = [];
    for (const entry of clientAttachments.values()) {
      if (entry.sessionIds.has(sessionId)) {
        targets.push({
          clientId: entry.clientId,
          executionContextId: entry.executionContextId
        });
      }
    }
    return targets;
  };

  const appendScrollback = (session, chunk, seq = 0) => {
    if (!chunk || chunk.length === 0) return;
    if (chunk.length >= maxScrollbackBytes) {
      session.scrollbackChunks = [{ seq, buf: chunk.subarray(chunk.length - maxScrollbackBytes) }];
      session.scrollbackBytes = maxScrollbackBytes;
      session.truncatedUpToSeq = Math.max(session.truncatedUpToSeq || 0, seq);
      return;
    }
    session.scrollbackChunks.push({ seq, buf: chunk });
    session.scrollbackBytes += chunk.length;
    while (session.scrollbackBytes > maxScrollbackBytes && session.scrollbackChunks.length > 0) {
      const head = session.scrollbackChunks[0];
      const overflow = session.scrollbackBytes - maxScrollbackBytes;
      if (head.buf.length <= overflow) {
        session.scrollbackChunks.shift();
        session.scrollbackBytes -= head.buf.length;
        session.truncatedUpToSeq = Math.max(session.truncatedUpToSeq || 0, head.seq);
      } else {
        head.buf = head.buf.subarray(overflow);
        session.scrollbackBytes -= overflow;
        session.truncatedUpToSeq = Math.max(session.truncatedUpToSeq || 0, head.seq);
        break;
      }
    }
  };

  const flushSessionOutput = session => {
    if (session.flushTimer) {
      clearTimeout(session.flushTimer);
      session.flushTimer = null;
    }
    if (session.pendingChunks.length === 0) return;
    const combined = session.pendingChunks.length === 1
      ? session.pendingChunks[0]
      : Buffer.concat(session.pendingChunks, session.pendingBytes);
    session.pendingChunks = [];
    session.pendingBytes = 0;

    session.seq += 1;
    appendScrollback(session, combined, session.seq);

    const targets = getAttachedTargets(session.id);
    if (targets.length > 0) {
      emitEvent({
        type: 'data',
        id: session.id,
        seq: session.seq,
        generation: session.generation || 1,
        dataBase64: combined.toString('base64')
      }, targets);
    }
  };

  const writeControl = (session, payload) => {
    const stdin = session?.child?.stdin;
    if (!stdin || stdin.destroyed || !stdin.writable) return false;
    try {
      stdin.write(`${JSON.stringify(payload)}\n`);
      return true;
    } catch {
      return false;
    }
  };

  const terminateChild = child => {
    if (!child) return Promise.resolve();
    if (child.exitCode !== null || child.signalCode !== null) {
      return Promise.resolve();
    }
    return new Promise(resolve => {
      let settled = false;
      let killTimer = null;
      let maxTimer = null;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(killTimer);
        clearTimeout(maxTimer);
        resolve();
      };
      child.once?.('close', done);
      child.once?.('exit', done);
      try {
        if (child.stdin && !child.stdin.destroyed && child.stdin.writable) {
          child.stdin.write(`${JSON.stringify({ t: 'k', s: 'SIGTERM' })}\n`);
          child.stdin.end();
        }
      } catch {}
      killTimer = setTimeout(() => {
        try {
          if (child.exitCode === null && !child.killed) {
            child.kill('SIGKILL');
          }
        } catch {}
      }, 1000);
      killTimer.unref?.();
      maxTimer = setTimeout(done, 1250);
      maxTimer.unref?.();
    });
  };

  const clearPiTimers = session => {
    if (!session) return;
    if (session.piClearTimer) {
      clearTimeout(session.piClearTimer);
      session.piClearTimer = null;
    }
    if (session.piRefreshTimer) {
      clearTimeout(session.piRefreshTimer);
      session.piRefreshTimer = null;
    }
  };

  const recomputeSessionTitle = session => {
    if (!session) return false;
    const prevTitle = session.title;
    const prevSummary = session.summary || '';
    const prevSource = session.titleSource || 'default';

    const effectiveName = session.piOscName !== null ? session.piOscName : session.piFileName;
    const display = formatPiSessionDisplay({
      sessionName: effectiveName,
      firstUserMessage: session.piFirstPrompt,
      latestUserMessage: session.piLatestPrompt
    });
    session.piPromptTitle = display.promptTitle;
    session.summary = display.summary;

    if (!session.userRenamed) {
      if (display.explicitTitle) {
        session.title = display.explicitTitle;
        session.titleSource = 'pi-name';
      } else if (display.promptTitle) {
        session.title = display.promptTitle;
        session.titleSource = 'pi-prompt';
      } else {
        session.title = session.baseTitle;
        session.titleSource = 'default';
      }
    }

    return (
      session.title !== prevTitle ||
      session.summary !== prevSummary ||
      session.titleSource !== prevSource
    );
  };

  const refreshPiSessionFile = (session, { retryCount = 0 } = {}) => {
    if (!session) return false;
    if (!session.piSessionFile && session.piSessionRef) {
      session.piSessionFile = resolvePiSessionFile({
        sessionRef: session.piSessionRef,
        sessionDir: session.piSessionDir,
        agentDir: session.piAgentDir,
        cwd: session.piSessionCwd || session.cwd,
        home,
        env: session.spawnEnv || baseEnv
      });
    }

    let changed = false;
    if (session.piSessionFile) {
      const st = statOf(session.piSessionFile);
      if (st.isFile && (st.mtimeMs !== session.piSessionMtimeMs || st.size !== session.piSessionSize)) {
        const meta = readPiSessionMetadata(session.piSessionFile);
        if (meta.ok) {
          session.piSessionMtimeMs = meta.mtimeMs;
          session.piSessionSize = meta.size;
          session.piFileName = meta.sessionName || '';
          session.piFirstPrompt = meta.firstUserMessage || '';
          session.piLatestPrompt = meta.latestUserMessage || '';
          changed = recomputeSessionTitle(session);
        }
      }
    }

    if (
      !session.piFirstPrompt &&
      retryCount < 2 &&
      session.status === 'running' &&
      !disposed &&
      sessions.has(session.id)
    ) {
      if (session.piRefreshTimer) {
        clearTimeout(session.piRefreshTimer);
        session.piRefreshTimer = null;
      }
      const delayMs = retryCount === 0 ? 250 : 1000;
      session.piRefreshTimer = setTimeout(() => {
        session.piRefreshTimer = null;
        if (disposed || !sessions.has(session.id) || session.status !== 'running') return;
        if (refreshPiSessionFile(session, { retryCount: retryCount + 1 })) {
          emitEvent({ type: 'sessions', sessions: list() }, null);
        }
      }, delayMs);
      session.piRefreshTimer.unref?.();
    }

    return changed;
  };

  const spawnForSession = (session, prebuiltEnv = null) => {
    const token = randomBytes(16).toString('hex');
    const env = prebuiltEnv
      ? { ...prebuiltEnv }
      : buildTerminalEnv({ baseEnv, shellEnv: cachedShellEnv, home, osc7577Token: token });
    if (!env.OSC7577_TOKEN) {
      env.OSC7577_TOKEN = token;
    }
    session.osc7577Token = String(env.OSC7577_TOKEN);
    session.spawnEnv = env;
    const args = [
      helperPath,
      '--cwd',
      session.cwd,
      '--cols',
      String(session.cols),
      '--rows',
      String(session.rows),
      '--',
      ...session.argv
    ];
    const child = spawnImpl(pythonPath, args, {
      cwd: session.cwd,
      env,
      stdio: ['pipe', 'pipe', 'pipe']
    });
    child.stdin?.on('error', () => {});
    session.child = child;
    session.status = 'running';
    session.activity = 'idle';
    session.activityKind = '';
    session.activityMessage = '';
    session.hasProgramStatus = false;
    session.exitCode = null;

    const applyOscPayload = payload => {
      const parsed = parseTerminalOscStatus(payload);
      if (parsed) {
        if (parsed.protocol === 'osc7501') {
          if (
            typeof payload === 'string' &&
            (payload.includes(':app=pi:') || payload.endsWith(':app=pi') || payload.includes(';app=pi'))
          ) {
            session.hasPiProtocol = true;
          }
          const prevAct = session.activity;
          if (parsed.state === 'clear') {
            session.hasProgramStatus = false;
            session.activity = 'idle';
            session.activityKind = '';
            session.activityMessage = '';
          } else {
            session.hasProgramStatus = true;
            session.activity = parsed.state;
            session.activityKind = parsed.state === 'blocked' ? parsed.kind : '';
            session.activityMessage = parsed.message;
          }
          if (
            (session.piSessionFile || session.piSessionRef) &&
            (session.activity !== prevAct || !session.piFirstPrompt)
          ) {
            refreshPiSessionFile(session);
          }
          return;
        }
        if (parsed.protocol === 'osc94' && !session.hasProgramStatus) {
          const prevAct = session.activity;
          if (parsed.state === 'clear') {
            session.activity = session.activity === 'working' ? 'done' : 'idle';
            session.activityKind = '';
            session.activityMessage = '';
          } else {
            session.activity = parsed.state;
            session.activityKind = '';
            session.activityMessage = '';
          }
          if (
            (session.piSessionFile || session.piSessionRef) &&
            (session.activity !== prevAct || !session.piFirstPrompt)
          ) {
            refreshPiSessionFile(session);
          }
        }
        return;
      }

      const resume = parseTerminalOscResume(payload, session.osc7577Token);
      if (resume) {
        session.hasPiProtocol = true;
        clearPiTimers(session);
        if (resume.clear) {
          session.piSessionFile = '';
          session.piSessionRef = '';
          session.piSessionDir = '';
          session.piAgentDir = '';
          session.piSessionMtimeMs = 0;
          session.piSessionSize = 0;
          session.piClearTimer = setTimeout(() => {
            session.piClearTimer = null;
            if (disposed || !sessions.has(session.id)) return;
            if (session.status !== 'running' || session.piSessionFile || session.piSessionRef) return;
            session.piOscName = null;
            session.piFileName = '';
            session.piFirstPrompt = '';
            session.piLatestPrompt = '';
            if (recomputeSessionTitle(session)) {
              emitEvent({ type: 'sessions', sessions: list() }, null);
            }
          }, 350);
          session.piClearTimer.unref?.();
          return;
        }

        session.piSessionRef = resume.sessionRef || '';
        session.piSessionDir = resume.sessionDir || '';
        session.piAgentDir = resume.agentDir || '';
        session.piSessionCwd = resume.cwd || session.cwd;
        const nextFile = resolvePiSessionFile({
          sessionRef: session.piSessionRef,
          sessionDir: session.piSessionDir,
          agentDir: session.piAgentDir,
          cwd: session.piSessionCwd,
          home,
          env
        });
        if (nextFile !== session.piSessionFile) {
          session.piSessionFile = nextFile;
          session.piSessionMtimeMs = 0;
          session.piSessionSize = 0;
          session.piFileName = '';
          session.piFirstPrompt = '';
          session.piLatestPrompt = '';
          recomputeSessionTitle(session);
        }
        refreshPiSessionFile(session, { retryCount: 0 });
        return;
      }

      const titleInfo = parseTerminalOscTitle(payload, {
        cwdBasename: basename(session.piSessionCwd || session.cwd)
      });
      if (titleInfo) {
        session.hasPiProtocol = true;
        session.piOscName = titleInfo.sessionName;
        recomputeSessionTitle(session);
      }
    };
    session.oscParser = createTerminalOscParser(applyOscPayload);

    const handleChunk = chunk => {
      if (disposed || session.child !== child) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      if (buf.length === 0) return;
      session.lastActivityAt = Date.now();
      const prevActivity = session.activity;
      const prevKind = session.activityKind;
      const prevMessage = session.activityMessage;
      const prevTitle = session.title;
      const prevSummary = session.summary || '';
      const prevTitleSource = session.titleSource || 'default';
      session.oscParser?.feed(buf);
      const sessionMetaChanged = (
        session.activity !== prevActivity ||
        session.activityKind !== prevKind ||
        session.activityMessage !== prevMessage ||
        session.title !== prevTitle ||
        (session.summary || '') !== prevSummary ||
        (session.titleSource || 'default') !== prevTitleSource
      );
      session.pendingChunks.push(buf);
      session.pendingBytes += buf.length;
      if (session.seq === 0 || session.pendingBytes >= 32768) {
        flushSessionOutput(session);
      } else if (!session.flushTimer) {
        session.flushTimer = setTimeout(() => {
          flushSessionOutput(session);
        }, batchMs);
        session.flushTimer.unref?.();
      }
      if (sessionMetaChanged && !disposed && sessions.has(session.id)) {
        emitEvent({ type: 'sessions', sessions: list() }, null);
      }
    };

    child.stdout?.on('data', handleChunk);
    child.stderr?.on('data', handleChunk);

    let finished = false;
    const handleFinish = code => {
      if (finished || session.child !== child) return;
      finished = true;
      clearPiTimers(session);
      session.child = null;
      session.oscParser = null;
      session.hasProgramStatus = false;
      session.activity = 'idle';
      session.activityKind = '';
      session.activityMessage = '';
      flushSessionOutput(session);
      session.status = 'exited';
      session.exitCode = typeof code === 'number' ? code : 0;
      session.lastActivityAt = Date.now();
      notifyRunningCount();
      if (!disposed && sessions.has(session.id)) {
        emitEvent({
          type: 'exit',
          id: session.id,
          exitCode: session.exitCode,
          status: 'exited',
          sessions: list()
        }, null);
      }
    };

    child.on('error', err => {
      handleChunk(Buffer.from(`\r\n[pty error] ${err?.message || err}\r\n`));
      handleFinish(1);
    });
    child.on('close', (code, sig) => {
      const normalized = typeof code === 'number' ? code : (sig ? 1 : 0);
      handleFinish(normalized);
    });
  };

  const create = ({
    projectId = '',
    projectName = '',
    cwd = '',
    title = '',
    preset,
    customCommand,
    extraArgs = [],
    cols = 120,
    rows = 36,
    clientId = null,
    executionContextId = null
  } = {}) => {
    if (disposed) return { ok: false, error: 'Terminal manager disposed' };
    const avail = getAvailability();
    if (!avail.available) {
      return { ok: false, error: avail.unavailableReason };
    }
    if (sessions.size >= maxSessions) {
      let oldestExited = null;
      for (const s of sessions.values()) {
        if (s.status === 'exited' && (!oldestExited || s.createdAt < oldestExited.createdAt)) {
          oldestExited = s;
        }
      }
      if (oldestExited) {
        sessions.delete(oldestExited.id);
        for (const entry of clientAttachments.values()) entry.sessionIds.delete(oldestExited.id);
      } else {
        return { ok: false, error: `终端会话数量已达上限 (${maxSessions})` };
      }
    }

    const cfg = store.get();
    warmShellEnv();
    const resolvedCwd = resolveTerminalCwd({
      cwd,
      projectId,
      resolveProjectWorkspaceDirsImpl,
      home
    });
    if (!resolvedCwd) {
      return { ok: false, error: '无法定位该工作区的本地目录（可能为远程工作区或目录不存在）' };
    }
    const resolvedEnv = buildTerminalEnv({ baseEnv, shellEnv: cachedShellEnv, home });
    const resolvedCmd = resolvePresetCommand({
      preset: preset || cfg.defaultPreset,
      customCommand: customCommand !== undefined ? customCommand : cfg.customCommand,
      extraArgs,
      env: resolvedEnv,
      shellEnvReady
    });
    const size = clampTerminalSize(cols, rows);
    const id = `term_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    const now = Date.now();
    const initialTitle = makeSessionTitle({
      explicitTitle: title,
      preset: resolvedCmd.preset,
      projectName,
      cwd: resolvedCwd,
      sessions
    });
    const hasExplicitTitle = typeof title === 'string' && title.trim().length > 0;
    const session = {
      id,
      projectId: typeof projectId === 'string' ? projectId.trim() : '',
      projectName: typeof projectName === 'string' ? projectName.trim() : '',
      cwd: resolvedCwd,
      baseTitle: initialTitle,
      title: initialTitle,
      userRenamed: hasExplicitTitle,
      titleSource: hasExplicitTitle ? 'user' : 'default',
      summary: '',
      osc7577Token: '',
      spawnEnv: null,
      hasPiProtocol: resolvedCmd.preset === 'pi',
      piSessionFile: '',
      piSessionRef: '',
      piSessionDir: '',
      piAgentDir: '',
      piSessionCwd: '',
      piSessionMtimeMs: 0,
      piSessionSize: 0,
      piOscName: null,
      piFileName: '',
      piPromptTitle: '',
      piFirstPrompt: '',
      piLatestPrompt: '',
      piClearTimer: null,
      piRefreshTimer: null,
      preset: resolvedCmd.preset,
      command: resolvedCmd.commandLabel,
      argv: resolvedCmd.argv,
      status: 'running',
      activity: 'idle',
      activityKind: '',
      activityMessage: '',
      hasProgramStatus: false,
      oscParser: null,
      exitCode: null,
      createdAt: now,
      lastActivityAt: now,
      cols: size.cols,
      rows: size.rows,
      seq: 0,
      generation: 1,
      truncatedUpToSeq: 0,
      scrollbackChunks: [],
      scrollbackBytes: 0,
      pendingChunks: [],
      pendingBytes: 0,
      flushTimer: null,
      child: null
    };

    sessions.set(id, session);
    if (clientId) {
      attachClientToSession(clientId, executionContextId, id);
    }
    spawnForSession(session, resolvedEnv);
    notifyRunningCount();

    const allSessions = list();
    emitEvent({ type: 'sessions', sessions: allSessions }, null);
    return {
      ok: true,
      ...avail,
      attached: Boolean(clientId),
      seq: session.seq,
      generation: session.generation,
      replayBase64: '',
      session: publicSession(session),
      sessions: allSessions,
      config: cfg
    };
  };

  const attach = ({ id, clientId = null, executionContextId = null, cols, rows, sinceSeq, sinceGeneration } = {}) => {
    const session = sessions.get(String(id || ''));
    if (!session) return { ok: false, error: '终端会话不存在' };
    if (clientId) {
      attachClientToSession(clientId, executionContextId, session.id);
    }
    flushSessionOutput(session);
    if (cols !== undefined && rows !== undefined && session.status === 'running') {
      const size = clampTerminalSize(cols, rows);
      if (size.cols !== session.cols || size.rows !== session.rows) {
        session.cols = size.cols;
        session.rows = size.rows;
        writeControl(session, { t: 'r', c: size.cols, r: size.rows });
      }
    }
    const parsedSince = sinceSeq !== undefined && sinceSeq !== null && sinceSeq !== ''
      ? Number(sinceSeq)
      : NaN;
    const parsedGen = sinceGeneration !== undefined && sinceGeneration !== null && sinceGeneration !== ''
      ? Number(sinceGeneration)
      : NaN;
    const generationMatches = Number.isInteger(parsedGen)
      ? parsedGen === session.generation
      : session.generation === 1;
    const canIncremental = generationMatches
      && Number.isInteger(parsedSince)
      && parsedSince >= 0
      && parsedSince >= (session.truncatedUpToSeq || 0)
      && parsedSince <= session.seq;
    let replay = '';
    if (canIncremental) {
      const delta = session.scrollbackChunks
        .filter(entry => entry.seq > parsedSince)
        .map(entry => entry.buf);
      if (delta.length > 0) {
        replay = Buffer.concat(delta).toString('base64');
      }
    } else if (session.scrollbackChunks.length > 0) {
      replay = Buffer.concat(session.scrollbackChunks.map(entry => entry.buf), session.scrollbackBytes).toString('base64');
    }
    return {
      ok: true,
      session: publicSession(session),
      replayBase64: replay,
      incremental: canIncremental,
      seq: session.seq,
      generation: session.generation,
      sessions: list(),
      config: store.get()
    };
  };

  const detach = ({ id = null, clientId, executionContextId = null } = {}) => {
    if (!clientId) return { ok: true };
    const key = `${clientId}::${executionContextId ?? ''}`;
    const entry = clientAttachments.get(key);
    if (!entry) return { ok: true };
    if (id) {
      entry.sessionIds.delete(String(id));
      if (entry.sessionIds.size === 0) clientAttachments.delete(key);
    } else {
      clientAttachments.delete(key);
    }
    return { ok: true };
  };

  const detachClient = clientId => {
    if (!clientId) return;
    for (const [key, entry] of clientAttachments.entries()) {
      if (entry.clientId === clientId) {
        clientAttachments.delete(key);
      }
    }
  };

  const input = ({ id, data, dataBase64 } = {}) => {
    const session = sessions.get(String(id || ''));
    if (!session) return { ok: false, error: '终端会话不存在' };
    if (session.status !== 'running' || !session.child) {
      return { ok: false, error: '终端进程已退出' };
    }
    let b64 = typeof dataBase64 === 'string' ? dataBase64 : '';
    if (!b64 && typeof data === 'string' && data.length > 0) {
      b64 = Buffer.from(data, 'utf8').toString('base64');
    }
    if (!b64) return { ok: true };
    session.lastActivityAt = Date.now();
    const ok = writeControl(session, { t: 'i', d: b64 });
    return ok ? { ok: true } : { ok: false, error: '无法写入终端进程' };
  };

  const resize = ({ id, cols, rows } = {}) => {
    const session = sessions.get(String(id || ''));
    if (!session) return { ok: false, error: '终端会话不存在' };
    const size = clampTerminalSize(cols, rows);
    session.cols = size.cols;
    session.rows = size.rows;
    if (session.status === 'running' && session.child) {
      writeControl(session, { t: 'r', c: size.cols, r: size.rows });
    }
    return { ok: true, cols: size.cols, rows: size.rows };
  };

  const rename = ({ id, title } = {}) => {
    const session = sessions.get(String(id || ''));
    if (!session) return { ok: false, error: '终端会话不存在' };
    const clean = typeof title === 'string' ? title.trim().slice(0, 80) : '';
    if (!clean) return { ok: false, error: '标题不能为空' };
    session.title = clean;
    session.userRenamed = true;
    session.titleSource = 'user';
    const allSessions = list();
    emitEvent({ type: 'sessions', sessions: allSessions }, null);
    return { ok: true, session: publicSession(session), sessions: allSessions };
  };

  const restart = ({ id, cols, rows, clientId = null, executionContextId = null } = {}) => {
    const session = sessions.get(String(id || ''));
    if (!session) return { ok: false, error: '终端会话不存在' };
    const avail = getAvailability();
    if (!avail.available) {
      return { ok: false, error: avail.unavailableReason };
    }
    clearPiTimers(session);
    if (session.flushTimer) {
      clearTimeout(session.flushTimer);
      session.flushTimer = null;
    }
    const oldChild = session.child;
    session.child = null;
    if (oldChild) void terminateChild(oldChild);

    if (cols !== undefined && rows !== undefined) {
      const size = clampTerminalSize(cols, rows);
      session.cols = size.cols;
      session.rows = size.rows;
    }
    session.scrollbackChunks = [];
    session.scrollbackBytes = 0;
    session.pendingChunks = [];
    session.pendingBytes = 0;
    session.seq = 0;
    session.generation = (session.generation || 1) + 1;
    session.truncatedUpToSeq = 0;
    session.oscParser = null;
    session.hasProgramStatus = false;
    session.activity = 'idle';
    session.activityKind = '';
    session.activityMessage = '';
    session.piSessionFile = '';
    session.piSessionRef = '';
    session.piSessionDir = '';
    session.piAgentDir = '';
    session.piSessionCwd = '';
    session.piSessionMtimeMs = 0;
    session.piSessionSize = 0;
    session.piOscName = null;
    session.piFileName = '';
    session.piPromptTitle = '';
    session.piFirstPrompt = '';
    session.piLatestPrompt = '';
    session.summary = '';
    if (!session.userRenamed) {
      session.title = session.baseTitle;
      session.titleSource = 'default';
    }
    session.exitCode = null;
    session.lastActivityAt = Date.now();

    if (clientId) {
      attachClientToSession(clientId, executionContextId, session.id);
    }
    warmShellEnv();
    spawnForSession(session);
    notifyRunningCount();
    const allSessions = list();
    emitEvent({ type: 'sessions', sessions: allSessions }, null);
    return { ok: true, session: publicSession(session), sessions: allSessions };
  };

  const close = ({ id } = {}) => {
    const key = String(id || '');
    const session = sessions.get(key);
    if (!session) return { ok: false, error: '终端会话不存在', sessions: list() };
    clearPiTimers(session);
    if (session.flushTimer) {
      clearTimeout(session.flushTimer);
      session.flushTimer = null;
    }
    const child = session.child;
    session.child = null;
    sessions.delete(key);
    for (const entry of clientAttachments.values()) {
      entry.sessionIds.delete(key);
    }
    if (child) void terminateChild(child);
    notifyRunningCount();
    const allSessions = list();
    emitEvent({ type: 'sessions', sessions: allSessions }, null);
    return { ok: true, sessions: allSessions };
  };

  const dispose = () => {
    if (disposed) return Promise.resolve();
    disposed = true;
    if (shellEnvChild && shellEnvChild.exitCode === null && !shellEnvChild.killed) {
      try { shellEnvChild.kill('SIGKILL'); } catch {}
    }
    shellEnvChild = null;
    const waits = [];
    for (const session of sessions.values()) {
      clearPiTimers(session);
      if (session.flushTimer) {
        clearTimeout(session.flushTimer);
        session.flushTimer = null;
      }
      const child = session.child;
      session.child = null;
      if (child) waits.push(terminateChild(child));
    }
    sessions.clear();
    clientAttachments.clear();
    notifyRunningCount();
    if (waits.length === 0) return Promise.resolve();
    return Promise.race([
      Promise.allSettled(waits),
      new Promise(resolve => {
        const t = setTimeout(resolve, 1500);
        t.unref?.();
      })
    ]);
  };

  return {
    list: () => ({ ok: true, ...getAvailability(), sessions: list(), config: store.get() }),
    create,
    attach,
    detach,
    detachClient,
    input,
    resize,
    rename,
    restart,
    close,
    getConfig: () => ({ ok: true, ...getAvailability(), config: store.get() }),
    setConfig: patch => ({ ok: true, ...getAvailability(), config: store.set(patch) }),
    warmShellEnv,
    getRunningCount,
    dispose
  };
}
