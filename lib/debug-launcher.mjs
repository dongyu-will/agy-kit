import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { defaultDataDir } from './settings.mjs';

const DEBUG_FLAG = '--remote-debugging-port=0';

const SCRUB_ENV_EXACT = new Set([
  'ELECTRON_RUN_AS_NODE',
  'NODE_OPTIONS',
  'NODE_USE_ENV_PROXY',
  'ANTIGRAVITY_LS_ADDRESS',
  'ANTIGRAVITY_CSRF_TOKEN',
  'ANTIGRAVITY_AGENTAPI_EXE'
]);

const SCRUB_ENV_PREFIXES = ['ANTIGRAVITY_SIDECAR_'];

/**
 * Strip sidecar/Node runtime env vars before spawning a fresh GUI Antigravity instance.
 */
export function buildCleanGuiEnv(baseEnv = process.env) {
  const out = {};
  if (!baseEnv || typeof baseEnv !== 'object') return out;
  for (const [key, value] of Object.entries(baseEnv)) {
    if (value === undefined) continue;
    const upper = key.toUpperCase();
    if (SCRUB_ENV_EXACT.has(upper) || SCRUB_ENV_PREFIXES.some(prefix => upper.startsWith(prefix))) {
      continue;
    }
    out[key] = value;
  }
  return out;
}

/**
 * Detect whether the sidecar is running inside a remote SSH or remote-host session.
 */
export function isRemoteSshEnvironment(env = process.env) {
  return Boolean(
    env.SSH_CONNECTION ||
    env.SSH_CLIENT ||
    env.SSH_TTY ||
    env.ANTIGRAVITY_REMOTE_HOST === '1' ||
    env.ANTIGRAVITY_REMOTE_HOST === 'true'
  );
}

/**
 * Resolve the macOS Antigravity.app bundle path.
 */
function resolveMacAppPath({ env = process.env, home = homedir(), exists = existsSync } = {}) {
  const candidates = [
    env.ANTIGRAVITY_APP_PATH,
    '/Applications/Antigravity.app',
    join(home, 'Applications', 'Antigravity.app')
  ].filter(Boolean);
  for (const candidate of candidates) {
    try {
      if (exists(candidate)) return candidate;
    } catch {}
  }
  return '/Applications/Antigravity.app';
}

/**
 * Build the manual shell command for launching Antigravity with remote debugging enabled.
 */
export function getManualLaunchCommand({
  platform = process.platform,
  env = process.env,
  home = homedir(),
  exists = existsSync
} = {}) {
  if (platform === 'darwin') {
    const appPath = resolveMacAppPath({ env, home, exists });
    if (appPath === '/Applications/Antigravity.app') {
      return `open -a Antigravity --args ${DEBUG_FLAG}`;
    }
    return `open -a "${appPath}" --args ${DEBUG_FLAG}`;
  }
  if (platform === 'win32') {
    return `"%LOCALAPPDATA%\\Programs\\Antigravity\\Antigravity.exe" ${DEBUG_FLAG}`;
  }
  return `antigravity ${DEBUG_FLAG}`;
}

function escapeXml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

/**
 * Build a one-shot macOS LaunchAgent plist so relaunch runs outside Antigravity's launchd job.
 */
export function buildMacRelaunchPlist({
  label,
  script,
  appPath,
  userDataDir,
  plistPath,
  serviceTarget,
  logPath = ''
}) {
  const programArgs = [
    '/bin/sh',
    '-c',
    script,
    'agy-relaunch',
    appPath,
    userDataDir,
    plistPath,
    serviceTarget
  ];
  const argLines = programArgs.map(arg => `    <string>${escapeXml(arg)}</string>`).join('\n');
  const logKeys = logPath
    ? `  <key>StandardOutPath</key>\n  <string>${escapeXml(logPath)}</string>\n  <key>StandardErrorPath</key>\n  <string>${escapeXml(logPath)}</string>\n`
    : '';
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${escapeXml(label)}</string>
  <key>ProgramArguments</key>
  <array>
${argLines}
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <false/>
  <key>AbandonProcessGroup</key>
  <true/>
${logKeys}</dict>
</plist>
`;
}

/**
 * Build the POSIX shell relaunch script executed by the macOS LaunchAgent or detached fallback.
 */
export function buildMacRelaunchScript() {
  return [
    "trap '' HUP TERM",
    'export PATH="/usr/bin:/bin:/usr/sbin:/sbin:$PATH"',
    'APP_PATH="$1"',
    'USER_DATA_DIR="$2"',
    'PLIST_PATH="$3"',
    'SERVICE_TARGET="$4"',
    'SHOULD_BOOTOUT=1',
    'cleanup() {',
    '  [ -n "$PLIST_PATH" ] && rm -f "$PLIST_PATH" >/dev/null 2>&1 || true',
    '  if [ "$SHOULD_BOOTOUT" = "1" ] && [ -n "$SERVICE_TARGET" ]; then',
    '    launchctl bootout "$SERVICE_TARGET" >/dev/null 2>&1 || true',
    '  fi',
    '}',
    'trap cleanup EXIT',
    'bundle_pids() {',
    '  /bin/ps -axo pid=,args= | /usr/bin/awk -v self="$$" -v p="$1" \'{ pid=$1; sub(/^ *[0-9]+ +/, ""); if (pid != self && index($0, p) == 1) print pid }\'',
    '}',
    'bundle_alive() {',
    '  /bin/ps -axo pid=,args= | /usr/bin/awk -v self="$$" -v p="$APP_PATH/Contents/" \'{ pid=$1; sub(/^ *[0-9]+ +/, ""); if (pid != self && index($0, p) == 1) found=1 } END { exit !found }\'',
    '}',
    'echo "[agy-relaunch] $(date) starting relaunch for $APP_PATH"',
    'sleep 0.45',
    'main_pids=$(bundle_pids "$APP_PATH/Contents/MacOS/")',
    'if [ -n "$main_pids" ]; then',
    '  echo "[agy-relaunch] sending SIGTERM to main pids: $main_pids"',
    '  kill -TERM $main_pids >/dev/null 2>&1 || true',
    'fi',
    'i=0',
    'while [ "$i" -lt 40 ] && bundle_alive; do',
    '  sleep 0.25',
    '  i=$((i + 1))',
    'done',
    'if bundle_alive; then',
    '  pids=$(bundle_pids "$APP_PATH/Contents/")',
    '  if [ -n "$pids" ]; then',
    '    echo "[agy-relaunch] escalating SIGTERM to bundle pids: $pids"',
    '    kill -TERM $pids >/dev/null 2>&1 || true',
    '    i=0',
    '    while [ "$i" -lt 12 ] && bundle_alive; do',
    '      sleep 0.25',
    '      i=$((i + 1))',
    '    done',
    '  fi',
    'fi',
    'if bundle_alive; then',
    '  pids=$(bundle_pids "$APP_PATH/Contents/")',
    '  if [ -n "$pids" ]; then',
    '    echo "[agy-relaunch] escalating SIGKILL to bundle pids: $pids"',
    '    kill -KILL $pids >/dev/null 2>&1 || true',
    '    i=0',
    '    while [ "$i" -lt 15 ] && bundle_alive; do',
    '      sleep 0.2',
    '      i=$((i + 1))',
    '    done',
    '  fi',
    'fi',
    'rm -f "$USER_DATA_DIR/DevToolsActivePort" >/dev/null 2>&1 || true',
    'sleep 1.0',
    `if /usr/bin/open -a "$APP_PATH" --args ${DEBUG_FLAG}; then`,
    '  echo "[agy-relaunch] open succeeded"',
    'else',
    '  echo "[agy-relaunch] open failed ($?), falling back to direct launch"',
    '  SHOULD_BOOTOUT=0',
    `  env -u ELECTRON_RUN_AS_NODE nohup "$APP_PATH/Contents/MacOS/Antigravity" ${DEBUG_FLAG} </dev/null >/dev/null 2>&1 &`,
    'fi',
    'sleep 2',
    '/bin/ps -axww -o pid=,command= | grep -F "$APP_PATH/Contents/MacOS/Antigravity" | grep -v grep || true'
  ].join('\n');
}

/**
 * Create a standalone Antigravity debug-port relaunch coordinator.
 */
export function createDebugLauncher({
  platform = process.platform,
  env = process.env,
  home = homedir(),
  exists = existsSync,
  spawnImpl = spawn,
  spawnSyncImpl = spawnSync,
  writeFileImpl = writeFileSync,
  mkdirImpl = mkdirSync,
  rmImpl = rmSync,
  tempDir = tmpdir(),
  logPath = join(defaultDataDir({ home, env }), 'relaunch.log'),
  uid = typeof process.getuid === 'function' ? process.getuid() : null,
  now = () => Date.now(),
  cooldownMs = 15000
} = {}) {
  let lastRelaunchAt = 0;

  const isRelaunchInProgress = () => lastRelaunchAt > 0 && (now() - lastRelaunchAt) < cooldownMs;

  const getLaunchInfo = () => {
    const remoteSsh = isRemoteSshEnvironment(env);
    return {
      platform,
      remoteSsh,
      canRelaunch: !remoteSsh && (platform === 'darwin' || platform === 'linux' || platform === 'win32'),
      relaunchInProgress: isRelaunchInProgress(),
      manualCommand: getManualLaunchCommand({ platform, env, home, exists })
    };
  };

  const relaunchWithDebugPort = () => {
    if (isRemoteSshEnvironment(env)) {
      return {
        ok: false,
        reason: 'remote-ssh',
        message: '远程 SSH 环境下不支持本地重启，请在本机以调试模式启动 Antigravity。'
      };
    }
    if (isRelaunchInProgress()) {
      return {
        ok: false,
        reason: 'cooldown',
        message: '重启指令已在执行中，请稍候。'
      };
    }

    let command = '';
    let args = [];
    let spawnEnv;
    if (platform === 'darwin') {
      const appPath = resolveMacAppPath({ env, home, exists });
      const userDataDir = env.ANTIGRAVITY_USER_DATA_DIR || join(home, 'Library', 'Application Support', 'Antigravity');
      const script = buildMacRelaunchScript();
      const cleanEnv = buildCleanGuiEnv(env);

      if (Number.isInteger(uid) && uid >= 0) {
        const ts = now();
        const label = `com.agy-kit.relaunch.${process.pid}.${ts}`;
        const plistPath = join(tempDir, `${label}.plist`);
        const domain = `gui/${uid}`;
        const serviceTarget = `${domain}/${label}`;
        const plistXml = buildMacRelaunchPlist({
          label,
          script,
          appPath,
          userDataDir,
          plistPath,
          serviceTarget,
          logPath
        });

        try {
          if (logPath) {
            mkdirImpl(dirname(logPath), { recursive: true });
          }
          writeFileImpl(plistPath, plistXml, { encoding: 'utf8', mode: 0o600 });
          const bootRes = spawnSyncImpl('launchctl', ['bootstrap', domain, plistPath], {
            stdio: 'ignore',
            timeout: 3000,
            env: cleanEnv
          });
          if (bootRes && bootRes.status === 0 && !bootRes.error) {
            lastRelaunchAt = ts;
            return {
              ok: true,
              reason: 'scheduled',
              message: '正在以调试模式重启 Antigravity…'
            };
          }
        } catch {}

        try {
          rmImpl(plistPath, { force: true });
        } catch {}
      }

      command = '/bin/sh';
      args = ['-c', script, 'agy-relaunch', appPath, userDataDir, '', ''];
      spawnEnv = cleanEnv;
    } else if (platform === 'linux') {
      const script = [
        'sleep 0.4',
        'pkill -TERM -x antigravity >/dev/null 2>&1 || pkill -TERM -x Antigravity >/dev/null 2>&1 || true',
        'i=0',
        'while [ "$i" -lt 40 ]; do',
        '  pgrep -x antigravity >/dev/null 2>&1 || pgrep -x Antigravity >/dev/null 2>&1 || break',
        '  sleep 0.25',
        '  i=$((i + 1))',
        'done',
        `nohup antigravity ${DEBUG_FLAG} >/dev/null 2>&1 &`
      ].join('\n');
      command = '/bin/sh';
      args = ['-c', script];
    } else if (platform === 'win32') {
      const psScript = [
        'Start-Sleep -Milliseconds 400;',
        'Get-Process Antigravity -ErrorAction SilentlyContinue | Stop-Process -ErrorAction SilentlyContinue;',
        '$i = 0;',
        'while ($i -lt 40 -and (Get-Process Antigravity -ErrorAction SilentlyContinue)) { Start-Sleep -Milliseconds 250; $i++ };',
        '$exe = Join-Path $env:LOCALAPPDATA "Programs\\Antigravity\\Antigravity.exe";',
        `if (Test-Path $exe) { Start-Process -FilePath $exe -ArgumentList '${DEBUG_FLAG}' }`
      ].join(' ');
      command = 'powershell.exe';
      args = ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', psScript];
    } else {
      return {
        ok: false,
        reason: 'unsupported-platform',
        message: `当前平台 (${platform}) 暂不支持自动重启，请使用手动命令启动。`
      };
    }

    lastRelaunchAt = now();
    try {
      const spawnOpts = spawnEnv
        ? { detached: true, stdio: 'ignore', env: spawnEnv }
        : { detached: true, stdio: 'ignore' };
      const child = spawnImpl(command, args, spawnOpts);
      child?.unref?.();
      return {
        ok: true,
        reason: 'scheduled',
        message: '正在以调试模式重启 Antigravity…'
      };
    } catch (err) {
      lastRelaunchAt = 0;
      return {
        ok: false,
        reason: 'spawn-failed',
        message: `启动重启进程失败: ${err?.message || String(err)}`
      };
    }
  };

  return {
    isRelaunchInProgress,
    getLaunchInfo,
    relaunchWithDebugPort
  };
}
