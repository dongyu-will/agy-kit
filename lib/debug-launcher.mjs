import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const DEBUG_FLAG = '--remote-debugging-port=0';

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
export function resolveMacAppPath({ env = process.env, home = homedir(), exists = existsSync } = {}) {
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

/**
 * Create a standalone Antigravity debug-port relaunch coordinator.
 */
export function createDebugLauncher({
  platform = process.platform,
  env = process.env,
  home = homedir(),
  exists = existsSync,
  spawnImpl = spawn,
  cooldownMs = 15000
} = {}) {
  let lastRelaunchAt = 0;

  const isRelaunchInProgress = () => lastRelaunchAt > 0 && (Date.now() - lastRelaunchAt) < cooldownMs;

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
    if (platform === 'darwin') {
      const appPath = resolveMacAppPath({ env, home, exists });
      const script = [
        'sleep 0.4',
        `osascript -e 'tell application "Antigravity" to quit' >/dev/null 2>&1 || true`,
        'i=0',
        'while [ "$i" -lt 40 ]; do',
        '  pgrep -x Antigravity >/dev/null 2>&1 || break',
        '  sleep 0.25',
        '  i=$((i + 1))',
        'done',
        `open -a "$1" --args ${DEBUG_FLAG} >/dev/null 2>&1`
      ].join('\n');
      command = '/bin/sh';
      args = ['-c', script, 'agy-relaunch', appPath];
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

    lastRelaunchAt = Date.now();
    try {
      const child = spawnImpl(command, args, { detached: true, stdio: 'ignore' });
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
