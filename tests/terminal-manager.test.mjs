import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startCdpHost } from '../lib/cdp-host.mjs';
import { getPiSessionDir } from '../lib/pi-session-title.mjs';
import {
  buildTerminalEnv,
  createTerminalConfigStore,
  createTerminalManager,
  createTerminalOscParser,
  DEFAULT_TERMINAL_CONFIG,
  findExecutableInPath,
  parseTerminalOscStatus,
  resolvePresetCommand,
  resolveTerminalCwd,
  sanitizeTerminalConfig
} from '../lib/terminal-manager.mjs';
import { createTerminalBridge } from '../lib/terminal-bridge.mjs';

test('terminal config store persists, sanitizes, and reloads settings', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-term-cfg-'));
  try {
    const store = createTerminalConfigStore(dir);
    assert.deepEqual(store.get(), DEFAULT_TERMINAL_CONFIG);

    const updated = store.set({
      defaultPreset: 'custom',
      customCommand: '  pi --resume  ',
      fontSize: 99
    });
    assert.deepEqual(updated, {
      defaultPreset: 'custom',
      customCommand: 'pi --resume',
      fontSize: 20
    });

    const sanitized = sanitizeTerminalConfig({
      defaultPreset: 'invalid',
      fontSize: 5,
      customCommand: 123
    }, updated);
    assert.deepEqual(sanitized, {
      defaultPreset: 'custom',
      customCommand: 'pi --resume',
      fontSize: 11
    });

    const reloaded = createTerminalConfigStore(dir);
    assert.deepEqual(reloaded.get(), updated);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('buildTerminalEnv strips sidecar vars and ensures terminal/PATH defaults', () => {
  const home = mkdtempSync(join(tmpdir(), 'agy-term-env-'));
  try {
    const localBin = join(home, '.local', 'bin');
    mkdirSync(localBin, { recursive: true });
    const env = buildTerminalEnv({
      home,
      baseEnv: {
        PATH: '/usr/bin:/bin',
        ELECTRON_RUN_AS_NODE: '1',
        NODE_OPTIONS: '--inspect',
        ANTIGRAVITY_SIDECAR_WEB_PORT: '9999',
        ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:5000',
        KEEP_ME: 'yes'
      }
    });
    assert.equal(env.ELECTRON_RUN_AS_NODE, undefined);
    assert.equal(env.NODE_OPTIONS, undefined);
    assert.equal(env.ANTIGRAVITY_SIDECAR_WEB_PORT, undefined);
    assert.equal(env.ANTIGRAVITY_LS_ADDRESS, undefined);
    assert.equal(env.KEEP_ME, 'yes');
    assert.equal(env.TERM, 'xterm-256color');
    assert.equal(env.COLORTERM, 'truecolor');
    assert.equal(env.PI_PROGRAM_STATUS, '1');
    assert.ok(env.PATH.startsWith(`${localBin}:`));

    const optedOutEnv = buildTerminalEnv({
      home,
      baseEnv: { PATH: '/usr/bin:/bin', PI_PROGRAM_STATUS: '0' }
    });
    assert.equal(optedOutEnv.PI_PROGRAM_STATUS, '0');
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('resolvePresetCommand resolves pi, shell, custom, and empty-custom fallback', () => {
  const piCmd = resolvePresetCommand({ preset: 'pi', env: { SHELL: '/bin/zsh' } });
  assert.equal(piCmd.preset, 'pi');
  assert.deepEqual(piCmd.argv, ['/bin/zsh', '-lic', 'exec pi']);

  const shellCmd = resolvePresetCommand({ preset: 'shell', env: { SHELL: '/bin/zsh' } });
  assert.equal(shellCmd.preset, 'shell');
  assert.deepEqual(shellCmd.argv, ['/bin/zsh', '-l']);

  const customCmd = resolvePresetCommand({ preset: 'custom', customCommand: 'echo hi', env: { SHELL: '/bin/zsh' } });
  assert.equal(customCmd.preset, 'custom');
  assert.deepEqual(customCmd.argv, ['/bin/zsh', '-lic', 'echo hi']);

  const emptyCustom = resolvePresetCommand({ preset: 'custom', customCommand: '   ', env: { SHELL: '/bin/zsh' } });
  assert.equal(emptyCustom.preset, 'shell');
  assert.deepEqual(emptyCustom.argv, ['/bin/zsh', '-l']);
});

test('createTerminalManager runs real PTY session, streams batched I/O, replays attach, renames, restarts, and closes', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'agy-term-mgr-'));
  const workDir = mkdtempSync(join(tmpdir(), 'agy-term-cwd-'));
  const events = [];
  let manager = null;

  try {
    manager = createTerminalManager({
      dataDir,
      batchMs: 5,
      baseEnv: { ...process.env, SHELL: '/bin/sh' },
      onEvent(evt, targets) {
        events.push({ evt, targets });
      }
    });

    const created = manager.create({
      projectId: 'proj-1',
      projectName: 'demo-ws',
      cwd: workDir,
      preset: 'custom',
      customCommand: "printf 'hello-pty\\n'; IFS= read -r line; printf 'got:%s\\n' \"$line\"",
      cols: 90,
      rows: 30,
      clientId: 'client-1'
    });
    assert.equal(created.ok, true);
    assert.equal(created.session.cwd, workDir);
    assert.equal(created.session.status, 'running');
    const id = created.session.id;

    const waitFor = async (predicate, timeoutMs = 4000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (predicate()) return true;
        await new Promise(r => setTimeout(r, 20));
      }
      return false;
    };

    const decodedForClient = cid =>
      events
        .filter(e => e.evt.type === 'data' && e.evt.id === id && (!e.targets || e.targets.some(t => t.clientId === cid)))
        .map(e => Buffer.from(e.evt.dataBase64, 'base64').toString('utf8'))
        .join('');

    assert.equal(await waitFor(() => decodedForClient('client-1').includes('hello-pty')), true);

    const resized = manager.resize({ id, cols: 100, rows: 35 });
    assert.equal(resized.ok, true);
    assert.equal(resized.cols, 100);
    assert.equal(resized.rows, 35);

    const sent = manager.input({ id, data: 'world\n' });
    assert.equal(sent.ok, true);

    assert.equal(await waitFor(() => decodedForClient('client-1').includes('got:world')), true);
    assert.equal(
      await waitFor(() => events.some(e => e.evt.type === 'exit' && e.evt.id === id && e.evt.exitCode === 0)),
      true
    );

    const attached = manager.attach({ id, clientId: 'client-2' });
    assert.equal(attached.ok, true);
    const replayText = Buffer.from(attached.replayBase64, 'base64').toString('utf8');
    assert.match(replayText, /hello-pty/);
    assert.match(replayText, /got:world/);

    const renamed = manager.rename({ id, title: 'Renamed Pi' });
    assert.equal(renamed.ok, true);
    assert.equal(renamed.session.title, 'Renamed Pi');

    const restarted = manager.restart({ id, clientId: 'client-1' });
    assert.equal(restarted.ok, true);
    assert.equal(restarted.session.status, 'running');

    const closed = manager.close({ id });
    assert.equal(closed.ok, true);
    assert.equal(manager.list().sessions.length, 0);
  } finally {
    await manager?.dispose?.();
    rmSync(dataDir, { recursive: true, force: true });
    rmSync(workDir, { recursive: true, force: true });
  }
});

test('createTerminalManager reports unavailable when python3 pty is missing and tolerates stdin EPIPE', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-term-unavail-'));
  try {
    const missingMgr = createTerminalManager({
      dataDir: dir,
      checkPythonAvailable: () => false
    });
    assert.equal(missingMgr.list().available, false);
    const failCreate = missingMgr.create({ cwd: dir });
    assert.equal(failCreate.ok, false);
    assert.match(failCreate.error, /Python 3/);
    await missingMgr.dispose();

    const { EventEmitter } = await import('node:events');
    const fakeStdin = new EventEmitter();
    fakeStdin.writable = true;
    fakeStdin.destroyed = false;
    fakeStdin.write = () => {
      fakeStdin.emit('error', Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }));
    };
    fakeStdin.end = () => {};
    const fakeChild = new EventEmitter();
    fakeChild.stdin = fakeStdin;
    fakeChild.stdout = new EventEmitter();
    fakeChild.stderr = new EventEmitter();
    fakeChild.exitCode = null;
    fakeChild.signalCode = null;
    fakeChild.killed = false;
    fakeChild.kill = () => {};

    const epipeMgr = createTerminalManager({
      dataDir: dir,
      checkPythonAvailable: () => true,
      spawnImpl: () => fakeChild
    });
    const res = epipeMgr.create({ cwd: dir, clientId: 'c1', executionContextId: 7 });
    assert.equal(res.ok, true);
    assert.doesNotThrow(() => epipeMgr.input({ id: res.session.id, data: 'hi\n' }));
    fakeChild.emit('close', 0, null);
    await epipeMgr.dispose();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('createTerminalBridge enforces verifiedHub/trustedHub and loads xterm runtime on client', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-term-bridge-'));
  const manager = createTerminalManager({ dataDir: dir });
  const evalCalls = [];
  let hasGlobals = false;

  try {
    const bridge = createTerminalBridge({
      terminalManager: manager,
      evaluateOnClient: async (clientId, expr, opts) => {
        evalCalls.push({ clientId, expr, opts });
        if (expr.includes('var module = undefined')) {
          hasGlobals = true;
          return true;
        }
        return hasGlobals;
      }
    });

    assert.equal(bridge.handlesAction('terminal.list'), true);
    assert.equal(bridge.handlesAction('kit.state'), false);

    const untrusted = await bridge.handleBridgeAction('terminal.list', {}, { trustedHub: false });
    assert.equal(untrusted.ok, false);

    const unverified = await bridge.handleBridgeAction('terminal.list', {}, { trustedHub: true, verifiedHub: false });
    assert.equal(unverified.ok, false);

    const failedDynamicVerify = await bridge.handleBridgeAction('terminal.create', {}, {
      trustedHub: true,
      verifyHub: async () => false
    });
    assert.equal(failedDynamicVerify.ok, false);

    const badOrigin = await bridge.handleBridgeAction('terminal.list', {}, {
      trustedHub: true,
      verifiedHub: true,
      clientOrigin: 'https://evil.example.com'
    });
    assert.equal(badOrigin.ok, false);

    const ensured1 = await bridge.handleBridgeAction('terminal.ensureRuntime', {}, {
      clientId: 'c1',
      executionContextId: 42,
      clientOrigin: 'https://127.0.0.1:55300',
      trustedHub: true,
      verifyHub: async () => true
    });
    assert.equal(ensured1.ok, true);
    assert.match(ensured1.css, /\.xterm/);
    assert.equal(evalCalls.length, 2);
    assert.equal(evalCalls[0].opts.contextId, 42);
    assert.ok(evalCalls[1].expr.includes('var module = undefined'));

    // Second ensureRuntime finds globals present and skips re-injection
    const ensured2 = await bridge.handleBridgeAction('terminal.ensureRuntime', {}, {
      clientId: 'c1',
      executionContextId: 42,
      trustedHub: true,
      verifiedHub: true
    });
    assert.equal(ensured2.ok, true);
    assert.equal(evalCalls.length, 3);

    // expectMissing skips the initial probe and evaluates loader directly in 1 call
    const ensuredFast = await bridge.handleBridgeAction('terminal.ensureRuntime', { expectMissing: true }, {
      clientId: 'c2',
      executionContextId: 43,
      clientOrigin: 'https://127.0.0.1:55300',
      trustedHub: true,
      verifyHub: async () => true
    });
    assert.equal(ensuredFast.ok, true);
    assert.equal(evalCalls.length, 4);
    assert.ok(evalCalls[3].expr.includes('var module = undefined'));
  } finally {
    await manager.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('resolvePresetCommand launches pi directly when executable, uses -lc for preloaded custom commands, and buildTerminalEnv merges shellEnv', async () => {
  const found = findExecutableInPath('pi', '/no/such:/opt/bin', p => p === '/opt/bin/pi');
  assert.equal(found, '/opt/bin/pi');

  const directPi = resolvePresetCommand({
    preset: 'pi',
    extraArgs: ['--resume'],
    env: { SHELL: '/bin/zsh', PATH: '/opt/bin:/usr/bin' },
    isExecutable: p => p === '/opt/bin/pi'
  });
  assert.deepEqual(directPi.argv, ['/opt/bin/pi', '--resume']);

  const fastCustom = resolvePresetCommand({
    preset: 'custom',
    customCommand: 'pi --continue',
    env: { SHELL: '/bin/zsh', PATH: '/opt/bin:/usr/bin' },
    isExecutable: p => p === '/opt/bin/pi',
    shellEnvReady: true
  });
  assert.deepEqual(fastCustom.argv, ['/bin/zsh', '-lc', 'pi --continue']);

  const slowCustom = resolvePresetCommand({
    preset: 'custom',
    customCommand: 'pi --continue',
    env: { SHELL: '/bin/zsh', PATH: '/opt/bin:/usr/bin' },
    isExecutable: p => p === '/opt/bin/pi',
    shellEnvReady: false
  });
  assert.deepEqual(slowCustom.argv, ['/bin/zsh', '-lic', 'pi --continue']);

  const mergedEnv = buildTerminalEnv({
    baseEnv: { PATH: '/usr/bin:/bin', SHELL: '/bin/zsh' },
    shellEnv: {
      PATH: '/opt/homebrew/bin:/usr/bin',
      PNPM_HOME: '/Users/test/Library/pnpm',
      PWD: '/wrong/dir',
      TERM: 'dumb'
    },
    exists: () => false
  });
  assert.equal(mergedEnv.PNPM_HOME, '/Users/test/Library/pnpm');
  assert.equal(mergedEnv.PWD, undefined);
  assert.equal(mergedEnv.TERM, 'xterm-256color');
  assert.ok(mergedEnv.PATH.startsWith('/opt/homebrew/bin:/usr/bin:/bin'));

  const dir = mkdtempSync(join(tmpdir(), 'agy-term-inc-'));
  const { EventEmitter } = await import('node:events');
  const fakeChild = new EventEmitter();
  fakeChild.stdin = { writable: true, destroyed: false, write() {}, end() {}, on() {} };
  fakeChild.stdout = new EventEmitter();
  fakeChild.stderr = new EventEmitter();
  fakeChild.exitCode = null;
  fakeChild.signalCode = null;
  fakeChild.killed = false;
  fakeChild.kill = () => {};

  let spawnedEnv = null;
  const mgr = createTerminalManager({
    dataDir: dir,
    baseEnv: { PATH: '/usr/bin:/bin', SHELL: '/bin/zsh' },
    checkPythonAvailable: () => true,
    maxScrollbackBytes: 12,
    loadShellEnv: async () => ({ PNPM_HOME: '/custom/pnpm', PATH: '/custom/bin' }),
    spawnImpl: (_cmd, _args, opts) => {
      spawnedEnv = opts.env;
      return fakeChild;
    }
  });

  try {
    await new Promise(r => setTimeout(r, 15));
    const created = mgr.create({ cwd: dir, preset: 'shell', clientId: 'c1', executionContextId: 1 });
    assert.equal(created.ok, true);
    assert.equal(created.attached, true);
    assert.equal(created.seq, 0);
    assert.equal(created.replayBase64, '');
    assert.equal(spawnedEnv.PNPM_HOME, '/custom/pnpm');

    fakeChild.stdout.emit('data', Buffer.from('chunk-1|'));
    const seq1 = created.session.seq + 1;
    const attachCaughtUp = mgr.attach({ id: created.session.id, sinceSeq: seq1 });
    assert.equal(attachCaughtUp.incremental, true);
    assert.equal(attachCaughtUp.replayBase64, '');
    assert.equal(attachCaughtUp.seq, seq1);

    fakeChild.stdout.emit('data', Buffer.from('delta'));
    const attachDelta = mgr.attach({ id: created.session.id, sinceSeq: seq1 });
    assert.equal(attachDelta.incremental, true);
    assert.equal(Buffer.from(attachDelta.replayBase64, 'base64').toString('utf8'), 'delta');

    // Overflow maxScrollbackBytes (12B) so sinceSeq=1 falls behind truncatedUpToSeq
    fakeChild.stdout.emit('data', Buffer.from('overflow-bytes-12345'));
    const attachFull = mgr.attach({ id: created.session.id, sinceSeq: seq1 });
    assert.equal(attachFull.incremental, false);
    assert.equal(Buffer.from(attachFull.replayBase64, 'base64').toString('utf8'), '-bytes-12345');

    fakeChild.exitCode = 0;
    fakeChild.emit('close', 0, null);
  } finally {
    await mgr.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('createTerminalOscParser and parseTerminalOscStatus handle OSC 7501, OSC 9;4, chunk boundaries, and oversized payloads', () => {
  const seen = [];
  const parser = createTerminalOscParser(payload => seen.push(payload));

  // Chunk-split BEL-terminated OSC 7501 + ST-terminated OSC 9;4
  const msgB64 = Buffer.from('Allow bash\ncommand?').toString('base64');
  const stream = `\x1b]7501;state=blocked:app=pi:kind=permission:msg=${msgB64}\x07plain text\x1b]9;4;3\x1b\\`;
  for (let i = 0; i < stream.length; i += 5) {
    parser.feed(Buffer.from(stream.slice(i, i + 5)));
  }

  // Oversized OSC payload (> 4096B) is discarded, followed by valid OSC
  parser.feed(Buffer.from(`\x1b]52;c;${'A'.repeat(5000)}\x07\x1b]7501;state=done\x07`));
  // Query sequence is ignored by parseTerminalOscStatus
  parser.feed(Buffer.from('\x1b]7501;?\x1b\\'));

  assert.equal(seen.length, 4);
  assert.deepEqual(parseTerminalOscStatus(seen[0]), {
    protocol: 'osc7501',
    state: 'blocked',
    kind: 'permission',
    message: 'Allow bash command?'
  });
  assert.deepEqual(parseTerminalOscStatus(seen[1]), {
    protocol: 'osc94',
    state: 'working',
    kind: '',
    message: ''
  });
  assert.deepEqual(parseTerminalOscStatus(seen[2]), {
    protocol: 'osc7501',
    state: 'done',
    kind: '',
    message: ''
  });
  assert.equal(parseTerminalOscStatus(seen[3]), null);

  assert.deepEqual(parseTerminalOscStatus('9;4;0'), { protocol: 'osc94', state: 'clear', kind: '', message: '' });
  assert.deepEqual(parseTerminalOscStatus('9;4;1;50'), { protocol: 'osc94', state: 'working', kind: '', message: '' });
  assert.deepEqual(parseTerminalOscStatus('9;4;2'), { protocol: 'osc94', state: 'error', kind: '', message: '' });
  assert.deepEqual(parseTerminalOscStatus('9;4;4'), { protocol: 'osc94', state: 'blocked', kind: '', message: '' });
});

test('createTerminalManager tracks session activity via OSC 7501 and OSC 9;4 without keepalive noise', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-term-act-'));
  const { EventEmitter } = await import('node:events');
  const children = [];
  const makeChild = () => {
    const child = new EventEmitter();
    child.stdin = { writable: true, destroyed: false, write() {}, end() {}, on() {} };
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.exitCode = null;
    child.signalCode = null;
    child.killed = false;
    child.kill = () => {};
    children.push(child);
    return child;
  };

  const events = [];
  const runningCounts = [];
  const mgr = createTerminalManager({
    dataDir: dir,
    baseEnv: { PATH: '/usr/bin:/bin', SHELL: '/bin/zsh' },
    checkPythonAvailable: () => true,
    spawnImpl: () => makeChild(),
    onEvent: evt => events.push(evt),
    onRunningCountChange: count => runningCounts.push(count)
  });

  try {
    assert.equal(mgr.getRunningCount(), 0);
    const created = mgr.create({ cwd: dir, preset: 'pi' });
    assert.equal(created.ok, true);
    assert.equal(mgr.getRunningCount(), 1);
    assert.deepEqual(runningCounts, [1]);
    assert.equal(created.session.activity, 'idle');
    const id = created.session.id;
    const child1 = children[0];

    const sessionEvents = () => events.filter(e => e.type === 'sessions');
    const initialCount = sessionEvents().length;

    // OSC 9;4 fallback before any OSC 7501
    child1.stdout.emit('data', Buffer.from('\x1b]9;4;3\x07'));
    assert.equal(mgr.list().sessions[0].activity, 'working');
    assert.equal(sessionEvents().length, initialCount + 1);

    // Repeated 1s OSC 9;4 keepalive should NOT emit redundant sessions events
    child1.stdout.emit('data', Buffer.from('\x1b]9;4;3\x07'));
    assert.equal(sessionEvents().length, initialCount + 1);

    // Clearing OSC 9;4 transitions working -> done
    child1.stdout.emit('data', Buffer.from('\x1b]9;4;0\x07'));
    assert.equal(mgr.list().sessions[0].activity, 'done');
    assert.equal(sessionEvents().length, initialCount + 2);

    // Once OSC 7501 arrives, it takes precedence over OSC 9;4
    const blockedMsg = Buffer.from('Approve tool').toString('base64');
    child1.stdout.emit('data', Buffer.from(`\x1b]7501;state=working:app=pi\x1b\\`));
    assert.equal(mgr.list().sessions[0].activity, 'working');

    // OSC 9;4;0 must be ignored while OSC 7501 is active
    child1.stdout.emit('data', Buffer.from('\x1b]9;4;0\x07'));
    assert.equal(mgr.list().sessions[0].activity, 'working');

    child1.stdout.emit('data', Buffer.from(`\x1b]7501;state=blocked:kind=confirm:msg=${blockedMsg}\x07`));
    assert.equal(mgr.list().sessions[0].activity, 'blocked');
    assert.equal(mgr.list().sessions[0].activityKind, 'confirm');
    assert.equal(mgr.list().sessions[0].activityMessage, 'Approve tool');

    // state=clear releases OSC 7501 precedence and returns to idle
    child1.stdout.emit('data', Buffer.from('\x1b]7501;state=clear\x07'));
    assert.equal(mgr.list().sessions[0].activity, 'idle');
    assert.equal(mgr.list().sessions[0].activityKind, '');
    assert.equal(mgr.list().sessions[0].activityMessage, '');

    // Exit resets activity back to idle
    child1.stdout.emit('data', Buffer.from('\x1b]7501;state=working\x07'));
    assert.equal(mgr.list().sessions[0].activity, 'working');
    child1.exitCode = 0;
    child1.emit('close', 0, null);
    assert.equal(mgr.list().sessions[0].status, 'exited');
    assert.equal(mgr.list().sessions[0].activity, 'idle');
    assert.equal(mgr.getRunningCount(), 0);
    assert.deepEqual(runningCounts, [1, 0]);

    // Restart also resets activity to idle and updates running count
    const restarted = mgr.restart({ id });
    assert.equal(restarted.ok, true);
    assert.equal(restarted.session.activity, 'idle');
    assert.equal(mgr.getRunningCount(), 1);
    mgr.close({ id });
    assert.equal(mgr.getRunningCount(), 0);
    assert.deepEqual(runningCounts, [1, 0, 1, 0]);
  } finally {
    await mgr.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('createTerminalManager auto-updates Pi session title and summary via OSC 7577, JSONL, OSC 0/2, and preserves manual rename', async () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-term-pi-title-'));
  const workDir = join(root, 'repo-alpha');
  const agentDir = join(root, 'pi-agent');
  mkdirSync(workDir, { recursive: true });
  const sessionDir = getPiSessionDir(workDir, { agentDir });
  mkdirSync(sessionDir, { recursive: true });

  const sessionId = '01a25e26-title-test';
  const sessionFile = join(sessionDir, `2026-12-10T05-00-00-000Z_${sessionId}.jsonl`);
  writeFileSync(
    sessionFile,
    [
      JSON.stringify({ type: 'session', version: 1, id: sessionId, cwd: workDir }),
      JSON.stringify({ type: 'message', message: { role: 'user', content: [{ type: 'text', text: '排查 Pi 终端加载慢的原因' }] } })
    ].join('\n') + '\n',
    'utf8'
  );

  const { EventEmitter } = await import('node:events');
  const children = [];
  const spawnedEnvs = [];
  const makeChild = () => {
    const child = new EventEmitter();
    child.stdin = { writable: true, destroyed: false, write() {}, end() {}, on() {} };
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.exitCode = null;
    child.signalCode = null;
    child.killed = false;
    child.kill = () => {};
    children.push(child);
    return child;
  };

  const makeOsc7577 = ({ token, argv, cwd, clear = false }) => {
    const b64 = s => Buffer.from(s, 'utf8').toString('base64');
    const pairs = ['pid=42', 'time=1700000000'];
    if (clear) pairs.push('clear=1');
    else {
      pairs.push(`argv=${argv.map(b64).join(',')}`);
      if (cwd) pairs.push(`cwd=${b64(cwd)}`);
    }
    const body = pairs.join(':');
    const mac = createHash('sha256').update(`${body}:${token}`, 'utf8').digest('hex');
    return `\x1b]7577;${body}:mac=${mac}\x1b\\`;
  };

  const events = [];
  const mgr = createTerminalManager({
    dataDir: root,
    baseEnv: { PATH: '/usr/bin:/bin', SHELL: '/bin/zsh', PI_CODING_AGENT_DIR: agentDir },
    checkPythonAvailable: () => true,
    spawnImpl: (_cmd, _args, opts) => {
      spawnedEnvs.push(opts.env);
      return makeChild();
    },
    onEvent: evt => events.push(evt)
  });

  try {
    const created = mgr.create({ projectId: 'p1', projectName: 'repo-alpha', cwd: workDir, preset: 'pi' });
    assert.equal(created.ok, true);
    assert.equal(created.session.title, 'Pi · repo-alpha');
    assert.equal(created.session.titleSource, 'default');
    assert.equal(created.session.summary, '');

    const id = created.session.id;
    const child1 = children[0];
    const token1 = spawnedEnvs[0].OSC7577_TOKEN;
    assert.ok(token1 && token1.length >= 16);

    // 1. OSC 7577 binds JSONL -> auto-sets title (pi-prompt) and summary, emits sessions event
    const countBefore = events.filter(e => e.type === 'sessions').length;
    child1.stdout.emit('data', Buffer.from(makeOsc7577({
      token: token1,
      argv: ['pi', '--session', sessionId],
      cwd: workDir
    })));
    let s1 = mgr.list().sessions[0];
    assert.equal(s1.title, '排查 Pi 终端加载慢的原因');
    assert.equal(s1.titleSource, 'pi-prompt');
    assert.equal(s1.summary, '排查 Pi 终端加载慢的原因');
    assert.ok(events.filter(e => e.type === 'sessions').length > countBefore);

    // 2. OSC 0/2 Pi session name overrides to pi-name while preserving summary; clearing reverts to pi-prompt
    const cwdBase = basename(workDir);
    child1.stdout.emit('data', Buffer.from(`\x1b]0;π - 终端性能优化 - ${cwdBase}\x07`));
    s1 = mgr.list().sessions[0];
    assert.equal(s1.title, '终端性能优化');
    assert.equal(s1.titleSource, 'pi-name');
    assert.equal(s1.summary, '排查 Pi 终端加载慢的原因');

    child1.stdout.emit('data', Buffer.from(`\x1b]2;π - ${cwdBase}\x07`));
    s1 = mgr.list().sessions[0];
    assert.equal(s1.title, '排查 Pi 终端加载慢的原因');
    assert.equal(s1.titleSource, 'pi-prompt');

    // 3. New turn in JSONL updates multi-turn summary while keeping first prompt as title
    writeFileSync(
      sessionFile,
      [
        JSON.stringify({ type: 'session', version: 1, id: sessionId, cwd: workDir }),
        JSON.stringify({ type: 'message', message: { role: 'user', content: [{ type: 'text', text: '排查 Pi 终端加载慢的原因' }] } }),
        JSON.stringify({ type: 'message', message: { role: 'user', content: '补充对比 preload 耗时' } })
      ].join('\n') + '\n',
      'utf8'
    );
    child1.stdout.emit('data', Buffer.from('\x1b]7501;state=done:app=pi\x07'));
    s1 = mgr.list().sessions[0];
    assert.equal(s1.title, '排查 Pi 终端加载慢的原因');
    assert.match(s1.summary, /^首问：排查 Pi 终端加载慢的原因 · 最近：补充对比 preload 耗时$/);

    // 4. OSC 7577 clear=1 followed immediately by process exit preserves conversation title on exited tab
    child1.stdout.emit('data', Buffer.from(makeOsc7577({ token: token1, clear: true })));
    child1.exitCode = 0;
    child1.emit('close', 0, null);
    await new Promise(r => setTimeout(r, 400));
    s1 = mgr.list().sessions[0];
    assert.equal(s1.status, 'exited');
    assert.equal(s1.title, '排查 Pi 终端加载慢的原因');
    assert.equal(s1.titleSource, 'pi-prompt');

    // 5. Restart resets non-user-renamed title back to baseTitle and clears summary
    const restarted = mgr.restart({ id });
    assert.equal(restarted.ok, true);
    assert.equal(restarted.session.title, 'Pi · repo-alpha');
    assert.equal(restarted.session.titleSource, 'default');
    assert.equal(restarted.session.summary, '');

    const child2 = children[1];
    const token2 = spawnedEnvs[1].OSC7577_TOKEN;
    child2.stdout.emit('data', Buffer.from(makeOsc7577({
      token: token2,
      argv: ['pi', '--session', sessionId],
      cwd: workDir
    })));
    assert.equal(mgr.list().sessions[0].title, '排查 Pi 终端加载慢的原因');

    // 6. OSC 7577 clear=1 while still running (/new) resets back to baseTitle after 350ms
    child2.stdout.emit('data', Buffer.from(makeOsc7577({ token: token2, clear: true })));
    await new Promise(r => setTimeout(r, 420));
    s1 = mgr.list().sessions[0];
    assert.equal(s1.status, 'running');
    assert.equal(s1.title, 'Pi · repo-alpha');
    assert.equal(s1.titleSource, 'default');
    assert.equal(s1.summary, '');

    // 7. Manual rename locks titleSource='user' against later OSC/JSONL overwrites while summary still updates
    mgr.rename({ id, title: '我的固定终端' });
    child2.stdout.emit('data', Buffer.from(makeOsc7577({
      token: token2,
      argv: ['pi', '--session', sessionId],
      cwd: workDir
    })));
    child2.stdout.emit('data', Buffer.from(`\x1b]0;π - 不应覆盖 - ${cwdBase}\x07`));
    s1 = mgr.list().sessions[0];
    assert.equal(s1.title, '我的固定终端');
    assert.equal(s1.titleSource, 'user');
    assert.match(s1.summary, /首问：排查 Pi 终端加载慢的原因/);

    // Restart preserves user-renamed title
    const restarted2 = mgr.restart({ id });
    assert.equal(restarted2.session.title, '我的固定终端');
    assert.equal(restarted2.session.titleSource, 'user');
  } finally {
    await mgr.dispose();
    rmSync(root, { recursive: true, force: true });
  }
});

test('terminal manager defers shell warmup, rejects unresolved workspace cwd, and increments generation on restart', async () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-term-hardening-'));
  const homeDir = join(root, 'home');
  mkdirSync(homeDir, { recursive: true });

  // 1. Unresolved explicit cwd or projectId returns '' / error instead of falling back to home
  assert.equal(resolveTerminalCwd({ cwd: join(root, 'missing-dir'), home: homeDir }), '');
  assert.equal(resolveTerminalCwd({ projectId: 'remote-proj', resolveProjectWorkspaceDirsImpl: () => [], home: homeDir }), '');
  assert.equal(resolveTerminalCwd({ cwd: '', projectId: '', home: homeDir }), homeDir);

  const { EventEmitter } = await import('node:events');
  const children = [];
  const makeChild = () => {
    const child = new EventEmitter();
    child.stdin = { writable: true, destroyed: false, write() {}, end() {}, on() {} };
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.exitCode = null;
    child.signalCode = null;
    child.killed = false;
    child.kill = () => {};
    children.push(child);
    return child;
  };

  // 2. preloadShellEnv with nonexistent SHELL does not spawn on construction; only when warmShellEnv/create runs
  const events = [];
  const mgr = createTerminalManager({
    dataDir: root,
    home: homeDir,
    preloadShellEnv: true,
    baseEnv: { PATH: '/usr/bin:/bin', SHELL: '/bin/sh' },
    checkPythonAvailable: () => true,
    spawnImpl: () => makeChild(),
    onEvent: evt => events.push(evt)
  });

  try {
    const badProj = mgr.create({ projectId: 'remote-proj', projectName: 'Remote', cwd: 'vscode-remote://ssh/foo' });
    assert.equal(badProj.ok, false);
    assert.match(badProj.error, /无法定位该工作区的本地目录/);

    const created = mgr.create({ cwd: '', projectId: '', preset: 'shell', clientId: 'c1', executionContextId: 1 });
    assert.equal(created.ok, true);
    assert.equal(created.session.cwd, homeDir);
    assert.equal(created.generation, 1);
    assert.equal(created.session.generation, 1);
    const id = created.session.id;

    children[0].stdout.emit('data', Buffer.from('gen1-out'));
    const dataEvt1 = events.find(e => e.type === 'data' && e.id === id);
    assert.equal(dataEvt1.generation, 1);
    assert.equal(dataEvt1.seq, 1);

    // Restart bumps generation to 2 and resets seq to 0; attach with old generation + seq=1 forces full replay (incremental=false)
    const restarted = mgr.restart({ id, clientId: 'c1', executionContextId: 1 });
    assert.equal(restarted.ok, true);
    assert.equal(restarted.session.generation, 2);

    children[1].stdout.emit('data', Buffer.from('gen2-out'));
    const staleAttach = mgr.attach({ id, sinceSeq: 1, sinceGeneration: 1 });
    assert.equal(staleAttach.ok, true);
    assert.equal(staleAttach.generation, 2);
    assert.equal(staleAttach.incremental, false);
    assert.equal(Buffer.from(staleAttach.replayBase64, 'base64').toString('utf8'), 'gen2-out');

    const freshAttach = mgr.attach({ id, sinceSeq: 1, sinceGeneration: 2 });
    assert.equal(freshAttach.incremental, true);
    assert.equal(freshAttach.replayBase64, '');
  } finally {
    await mgr.dispose();
    rmSync(root, { recursive: true, force: true });
  }
});

test('startCdpHost pins Hub origin via plugin iframe token and rejects unauthenticated loopback pages for verifyHub', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-cdp-pin-'));
  let server = null;
  let host = null;
  const sockets = new Set();

  const encodeWsFrame = text => {
    const payload = Buffer.from(text, 'utf8');
    const len = payload.length;
    const header = len < 126
      ? Buffer.from([0x81, len])
      : Buffer.from([0x81, 126, (len >> 8) & 0xff, len & 0xff]);
    return Buffer.concat([header, payload]);
  };
  const decodeWs = (buffer, onFrame) => {
    let offset = 0;
    while (offset + 2 <= buffer.length) {
      const first = buffer[offset];
      const second = buffer[offset + 1];
      const opcode = first & 0x0f;
      const masked = Boolean(second & 0x80);
      let len = second & 0x7f;
      let headerLen = 2;
      if (len === 126) {
        if (offset + 4 > buffer.length) break;
        len = buffer.readUInt16BE(offset + 2);
        headerLen = 4;
      } else if (len === 127) {
        if (offset + 10 > buffer.length) break;
        len = Number(buffer.readBigUInt64BE(offset + 2));
        headerLen = 10;
      }
      const maskBytes = masked ? 4 : 0;
      if (offset + headerLen + maskBytes + len > buffer.length) break;
      const start = offset + headerLen + maskBytes;
      const out = Buffer.alloc(len);
      if (masked) {
        const mask = buffer.subarray(offset + headerLen, start);
        for (let i = 0; i < len; i += 1) out[i] = buffer[start + i] ^ mask[i % 4];
      } else {
        buffer.copy(out, 0, start, start + len);
      }
      offset = start + len;
      onFrame({ opcode, text: out.toString('utf8') });
    }
    return buffer.subarray(offset);
  };

  try {
    const uiToken = 'sidecar-ui-secret-xyz';
    let currentTargets = [];

    server = createServer((req, res) => {
      if (req.url === '/json/list') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(currentTargets));
        return;
      }
      res.writeHead(404);
      res.end();
    });

    server.on('upgrade', (req, socket) => {
      sockets.add(socket);
      socket.on('close', () => sockets.delete(socket));
      const key = req.headers['sec-websocket-key'];
      const accept = createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
      socket.write([
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${accept}`,
        '',
        ''
      ].join('\r\n'));

      const pageId = req.url?.includes('page-fake') ? 'page-fake' : 'page-hub';
      let buf = Buffer.alloc(0);
      socket.on('data', chunk => {
        buf = decodeWs(Buffer.concat([buf, chunk]), frame => {
          if (frame.opcode === 0x8) {
            socket.end();
            return;
          }
          if (frame.opcode !== 0x1) return;
          const msg = JSON.parse(frame.text);
          let result = {};
          if (msg.method === 'Page.addScriptToEvaluateOnNewDocument') {
            result = { identifier: `script-${pageId}` };
          } else if (msg.method === 'Page.getFrameTree') {
            result = { frameTree: { frame: { id: `frame-${pageId}` } } };
          } else if (msg.method === 'Runtime.evaluate') {
            const expr = String(msg.params?.expression || '');
            if (expr.includes('__agyKit?.status?.()')) {
              result = { result: { value: { healthy: true, bundleHash: 'none' } } };
            } else if (expr.includes('sidebar-split')) {
              result = { result: { value: true } };
            }
          }
          socket.write(encodeWsFrame(JSON.stringify({ id: msg.id, result })));

          if (msg.method === 'Runtime.evaluate' && String(msg.params?.expression || '').includes('__agyKit?.status?.()')) {
            const origin = pageId === 'page-fake' ? 'https://127.0.0.1:9999' : 'https://127.0.0.1:55217';
            socket.write(encodeWsFrame(JSON.stringify({
              method: 'Runtime.executionContextCreated',
              params: { context: { id: 1, origin, auxData: { isDefault: true, frameId: `frame-${pageId}` } } }
            })));
            socket.write(encodeWsFrame(JSON.stringify({
              method: 'Runtime.bindingCalled',
              params: {
                name: '__agyKitBridge',
                executionContextId: 1,
                payload: JSON.stringify({ id: `req-${pageId}`, action: 'terminal.list', params: {} })
              }
            })));
          }
        });
      });
    });

    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const portFile = join(dir, 'DevToolsActivePort');
    writeFileSync(portFile, `${port}\n/devtools/browser/mock\n`, 'utf8');

    // Phase 1: Unauthenticated loopback page matching /settings path (with no plugin:// iframe) must fail verifyHub
    currentTargets = [
      {
        id: 'page-fake',
        type: 'page',
        title: 'Local Dev App',
        url: 'https://127.0.0.1:9999/settings',
        webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/page/page-fake`
      }
    ];

    const verifyResults = [];
    host = startCdpHost({
      version: '0.2.1',
      portFile,
      pollIntervalMs: 60000,
      env: { ANTIGRAVITY_SIDECAR_UI_TOKEN: uiToken },
      onBridgeRequest: async (_action, _params, meta) => {
        const ok = await meta.verifyHub();
        verifyResults.push({ clientId: meta.clientId, ok });
        return { ok };
      }
    });

    for (let i = 0; i < 40 && verifyResults.length === 0; i += 1) {
      await new Promise(r => setTimeout(r, 20));
    }
    assert.deepEqual(verifyResults, [{ clientId: 'page-fake', ok: false }]);

    // Phase 2: Real Hub target with plugin:// sidecar iframe carrying matching token is pinned and verified;
    // fake page is excluded from attached hub windows
    currentTargets = [
      {
        id: 'page-fake',
        type: 'page',
        title: 'Local Dev App',
        url: 'https://127.0.0.1:9999/settings',
        webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/page/page-fake`
      },
      {
        id: 'page-hub',
        type: 'page',
        title: 'Antigravity',
        url: 'https://127.0.0.1:55217/c/conv-1',
        webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/page/page-hub`
      },
      {
        id: 'iframe-kit',
        type: 'iframe',
        parentId: 'page-hub',
        url: `plugin://agy-kit--kit-60495/?token=${uiToken}`
      }
    ];
    await host.poll();
    for (let i = 0; i < 40 && verifyResults.length < 2; i += 1) {
      await new Promise(r => setTimeout(r, 20));
    }
    assert.equal(verifyResults[1].clientId, 'page-hub');
    assert.equal(verifyResults[1].ok, true);
    assert.deepEqual(host.getHealth().windows.map(w => w.id), ['page-hub']);
  } finally {
    if (host) await host.stop();
    for (const s of sockets) s.destroy();
    if (server) await new Promise(resolve => server.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  }
});

const PTY_HELPER_PATH = fileURLToPath(new URL('../scripts/pty-helper.py', import.meta.url));

function hasPython3() {
  const probe = spawnSync('python3', ['--version'], { encoding: 'utf8', timeout: 3000 });
  return !probe.error && probe.status === 0;
}

test('pty-helper.py smoke test spawns a real shell command and exits cleanly', async t => {
  if (!hasPython3()) {
    t.skip('python3 unavailable');
    return;
  }
  const dir = mkdtempSync(join(tmpdir(), 'agy-pty-smoke-'));
  try {
    const result = await new Promise((resolve, reject) => {
      const child = spawn(
        'python3',
        [PTY_HELPER_PATH, '--cwd', dir, '--cols', '80', '--rows', '24', '--', '/bin/sh', '-c', "printf 'pty-smoke-ok\\n'"],
        { stdio: ['pipe', 'pipe', 'pipe'] }
      );
      let stdout = '';
      let stderr = '';
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        reject(new Error('pty-helper.py smoke test timed out'));
      }, 5000);
      timer.unref?.();
      child.stdout.on('data', chunk => { stdout += chunk.toString('utf8'); });
      child.stderr.on('data', chunk => { stderr += chunk.toString('utf8'); });
      child.on('error', err => {
        clearTimeout(timer);
        reject(err);
      });
      child.on('close', (code, signal) => {
        clearTimeout(timer);
        resolve({ code, signal, stdout, stderr });
      });
    });

    assert.equal(result.signal, null);
    assert.equal(result.code, 0, `unexpected stderr: ${result.stderr}`);
    assert.match(result.stdout, /pty-smoke-ok/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('pty-helper.py escalates to SIGKILL on BrokenPipeError when child ignores SIGTERM', async t => {
  if (!hasPython3()) {
    t.skip('python3 unavailable');
    return;
  }
  const dir = mkdtempSync(join(tmpdir(), 'agy-pty-bpipe-'));
  try {
    const startedAt = Date.now();
    const result = await new Promise((resolve, reject) => {
      const child = spawn(
        'python3',
        [
          PTY_HELPER_PATH,
          '--cwd', dir,
          '--cols', '80',
          '--rows', '24',
          '--',
          '/bin/sh', '-c', "trap '' TERM HUP; while true; do printf 'pipe-spam\\n'; sleep 0.02; done"
        ],
        { stdio: ['pipe', 'pipe', 'pipe'] }
      );
      let broken = false;
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        reject(new Error('pty-helper.py hung after BrokenPipeError'));
      }, 4000);
      timer.unref?.();
      child.stdout.on('data', () => {
        if (broken) return;
        broken = true;
        child.stdout.destroy();
      });
      child.on('error', err => {
        clearTimeout(timer);
        reject(err);
      });
      child.on('close', (code, signal) => {
        clearTimeout(timer);
        resolve({ code, signal, elapsedMs: Date.now() - startedAt });
      });
    });

    assert.equal(result.signal, null);
    assert.ok(result.elapsedMs < 3500, `expected prompt SIGKILL escalation, took ${result.elapsedMs}ms`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
