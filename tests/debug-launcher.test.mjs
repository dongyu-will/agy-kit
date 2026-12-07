import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { devToolsPortFile, startCdpHost } from '../lib/cdp-host.mjs';
import {
  buildCleanGuiEnv,
  buildMacRelaunchPlist,
  createDebugLauncher,
  getManualLaunchCommand,
  isRemoteSshEnvironment
} from '../lib/debug-launcher.mjs';

test('devToolsPortFile resolves platform paths and ANTIGRAVITY_USER_DATA_DIR override', () => {
  assert.equal(
    devToolsPortFile({ portFile: '/custom/DevToolsActivePort' }),
    '/custom/DevToolsActivePort'
  );
  assert.equal(
    devToolsPortFile({ env: { ANTIGRAVITY_USER_DATA_DIR: '/tmp/agy-data' } }),
    join('/tmp/agy-data', 'DevToolsActivePort')
  );
  assert.equal(
    devToolsPortFile({ platform: 'darwin', env: {}, home: '/Users/alice' }),
    '/Users/alice/Library/Application Support/Antigravity/DevToolsActivePort'
  );
  assert.equal(
    devToolsPortFile({ platform: 'win32', env: { APPDATA: 'C:\\Users\\alice\\AppData\\Roaming' }, home: 'C:\\Users\\alice' }),
    join('C:\\Users\\alice\\AppData\\Roaming', 'Antigravity', 'DevToolsActivePort')
  );
  assert.equal(
    devToolsPortFile({ platform: 'linux', env: { XDG_CONFIG_HOME: '/home/alice/.xdg' }, home: '/home/alice' }),
    '/home/alice/.xdg/Antigravity/DevToolsActivePort'
  );
});

test('isRemoteSshEnvironment and getManualLaunchCommand work across environments', () => {
  assert.equal(isRemoteSshEnvironment({}), false);
  assert.equal(isRemoteSshEnvironment({ SSH_CONNECTION: '1.2.3.4 22 5.6.7.8 22' }), true);
  assert.equal(isRemoteSshEnvironment({ ANTIGRAVITY_REMOTE_HOST: 'true' }), true);

  assert.equal(
    getManualLaunchCommand({
      platform: 'darwin',
      env: {},
      home: '/Users/alice',
      exists: p => p === '/Applications/Antigravity.app'
    }),
    'open -a Antigravity --args --remote-debugging-port=0'
  );
  assert.equal(
    getManualLaunchCommand({
      platform: 'darwin',
      env: {},
      home: '/Users/alice',
      exists: p => p === '/Users/alice/Applications/Antigravity.app'
    }),
    'open -a "/Users/alice/Applications/Antigravity.app" --args --remote-debugging-port=0'
  );
  assert.equal(
    getManualLaunchCommand({ platform: 'win32', env: {} }),
    '"%LOCALAPPDATA%\\Programs\\Antigravity\\Antigravity.exe" --remote-debugging-port=0'
  );
  assert.equal(
    getManualLaunchCommand({ platform: 'linux', env: {} }),
    'antigravity --remote-debugging-port=0'
  );
});

test('buildCleanGuiEnv strips sidecar and Electron node override vars while keeping normal env', () => {
  const cleaned = buildCleanGuiEnv({
    PATH: '/usr/bin:/bin',
    HOME: '/Users/alice',
    ELECTRON_RUN_AS_NODE: '1',
    NODE_OPTIONS: '--max-old-space-size=512',
    NODE_USE_ENV_PROXY: '0',
    ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:5000',
    ANTIGRAVITY_CSRF_TOKEN: 'secret',
    ANTIGRAVITY_AGENTAPI_EXE: '/bin/ls',
    ANTIGRAVITY_SIDECAR_WEB_PORT: '1234',
    ANTIGRAVITY_SIDECAR_UI_TOKEN: 'tok'
  });
  assert.deepEqual(cleaned, {
    PATH: '/usr/bin:/bin',
    HOME: '/Users/alice'
  });
});

test('buildMacRelaunchPlist generates escaped LaunchAgent XML', () => {
  const xml = buildMacRelaunchPlist({
    label: 'com.agy-kit.relaunch.test',
    script: 'echo "hi" && [ 1 -lt 2 ]',
    appPath: "/Applications/Bob's Antigravity.app",
    userDataDir: '/Users/alice/Library/Application Support/Antigravity',
    plistPath: '/tmp/test.plist',
    serviceTarget: 'gui/501/com.agy-kit.relaunch.test',
    logPath: '/Users/alice/.gemini/antigravity/plugin_data/agy-kit/relaunch.log'
  });
  assert.match(xml, /<key>Label<\/key>\s*<string>com\.agy-kit\.relaunch\.test<\/string>/);
  assert.match(xml, /<key>RunAtLoad<\/key>\s*<true\/>/);
  assert.match(xml, /<key>KeepAlive<\/key>\s*<false\/>/);
  assert.match(xml, /<key>AbandonProcessGroup<\/key>\s*<true\/>/);
  assert.match(xml, /<key>StandardOutPath<\/key>\s*<string>\/Users\/alice\/\.gemini\/antigravity\/plugin_data\/agy-kit\/relaunch\.log<\/string>/);
  assert.match(xml, /<key>StandardErrorPath<\/key>\s*<string>\/Users\/alice\/\.gemini\/antigravity\/plugin_data\/agy-kit\/relaunch\.log<\/string>/);
  assert.match(xml, /echo &quot;hi&quot; &amp;&amp; \[ 1 -lt 2 \]/);
  assert.match(xml, /Bob&apos;s Antigravity\.app/);
});

test('createDebugLauncher guards SSH, uses launchctl bootstrap on macOS with fallback, and enforces cooldown', () => {
  const sshLauncher = createDebugLauncher({
    platform: 'darwin',
    env: { SSH_CLIENT: '10.0.0.1 50000 22' }
  });
  assert.equal(sshLauncher.getLaunchInfo().canRelaunch, false);
  assert.equal(sshLauncher.relaunchWithDebugPort().reason, 'remote-ssh');

  const syncCalls = [];
  const written = new Map();
  const removed = [];
  const createdDirs = [];
  const spawned = [];
  const launcher = createDebugLauncher({
    platform: 'darwin',
    env: {},
    home: '/Users/alice',
    exists: p => p === '/Applications/Antigravity.app',
    tempDir: '/tmp',
    uid: 501,
    now: () => 1700000000000,
    cooldownMs: 15000,
    mkdirImpl(dir, opts) {
      createdDirs.push({ dir, opts });
    },
    writeFileImpl(path, content, opts) {
      written.set(path, { content, opts });
    },
    rmImpl(path, opts) {
      removed.push({ path, opts });
      written.delete(path);
    },
    spawnSyncImpl(cmd, args, opts) {
      syncCalls.push({ cmd, args, opts });
      return { status: 0 };
    },
    spawnImpl(cmd, args, opts) {
      spawned.push({ cmd, args, opts });
      return { unref() {} };
    }
  });

  assert.equal(launcher.getLaunchInfo().canRelaunch, true);
  const first = launcher.relaunchWithDebugPort();
  assert.equal(first.ok, true);
  assert.equal(first.reason, 'scheduled');
  assert.equal(spawned.length, 0);
  assert.equal(createdDirs.length, 1);
  assert.equal(createdDirs[0].dir, '/Users/alice/.gemini/antigravity/plugin_data/agy-kit');
  assert.equal(syncCalls.length, 1);
  assert.equal(syncCalls[0].cmd, 'launchctl');
  assert.equal(syncCalls[0].args[0], 'bootstrap');
  assert.equal(syncCalls[0].args[1], 'gui/501');
  const plistPath = syncCalls[0].args[2];
  assert.match(plistPath, /^\/tmp\/com\.agy-kit\.relaunch\.\d+\.1700000000000\.plist$/);
  const plistEntry = written.get(plistPath);
  assert.ok(plistEntry);
  assert.match(plistEntry.content, /<key>AbandonProcessGroup<\/key>\s*<true\/>/);
  assert.match(plistEntry.content, /trap &apos;&apos; HUP TERM/);
  assert.match(plistEntry.content, /bundle_pids/);
  assert.match(plistEntry.content, /bundle_alive/);
  assert.match(plistEntry.content, /DevToolsActivePort/);
  assert.match(plistEntry.content, /if \/usr\/bin\/open -a &quot;\$APP_PATH&quot; --args --remote-debugging-port=0; then/);
  assert.doesNotMatch(plistEntry.content, /open -n -a .* \|\| .* &amp;/);
  assert.match(plistEntry.content, /env -u ELECTRON_RUN_AS_NODE/);
  assert.match(plistEntry.content, /launchctl bootout/);
  assert.equal(removed.length, 0);
  assert.equal(launcher.isRelaunchInProgress(), true);

  const second = launcher.relaunchWithDebugPort();
  assert.equal(second.ok, false);
  assert.equal(second.reason, 'cooldown');
  assert.equal(syncCalls.length, 1);

  // Fallback path when launchctl bootstrap returns non-zero
  const fallbackSpawned = [];
  const fallbackRemoved = [];
  let fallbackUnref = 0;
  const fallbackLauncher = createDebugLauncher({
    platform: 'darwin',
    env: { PATH: '/usr/bin', ELECTRON_RUN_AS_NODE: '1', ANTIGRAVITY_SIDECAR_UI_TOKEN: 'tok' },
    home: '/Users/alice',
    exists: p => p === '/Applications/Antigravity.app',
    tempDir: '/tmp',
    uid: 501,
    now: () => 1700000000123,
    mkdirImpl() {},
    writeFileImpl() {},
    rmImpl(path, opts) { fallbackRemoved.push({ path, opts }); },
    spawnSyncImpl() { return { status: 1 }; },
    spawnImpl(cmd, args, opts) {
      fallbackSpawned.push({ cmd, args, opts });
      return { unref() { fallbackUnref++; } };
    }
  });
  const fbRes = fallbackLauncher.relaunchWithDebugPort();
  assert.equal(fbRes.ok, true);
  assert.equal(fbRes.reason, 'scheduled');
  assert.equal(fallbackRemoved.length, 1);
  assert.equal(fallbackSpawned.length, 1);
  assert.equal(fallbackSpawned[0].cmd, '/bin/sh');
  assert.equal(fallbackSpawned[0].args[3], '/Applications/Antigravity.app');
  assert.equal(fallbackSpawned[0].args[4], '/Users/alice/Library/Application Support/Antigravity');
  assert.equal(fallbackSpawned[0].opts.detached, true);
  assert.equal(fallbackSpawned[0].opts.stdio, 'ignore');
  assert.deepEqual(fallbackSpawned[0].opts.env, { PATH: '/usr/bin' });
  assert.equal(fallbackUnref, 1);
});

test('startCdpHost reports port-missing and port-stale connection states and preserves lastError', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-shell-cdp-'));
  const portFile = join(dir, 'DevToolsActivePort');

  let hostMissing = null;
  let hostStale = null;
  try {
    hostMissing = startCdpHost({
      portFile,
      pollIntervalMs: 60000
    });
    await hostMissing.poll();
    const h1 = hostMissing.getHealth();
    assert.equal(h1.connected, false);
    assert.equal(h1.connectionState, 'port-missing');
    assert.ok(h1.lastError.length > 0);

    // Port 1 on loopback is guaranteed unreachable (or refused immediately)
    writeFileSync(portFile, '1\n/devtools/browser/fake\n', 'utf8');
    hostStale = startCdpHost({
      portFile,
      pollIntervalMs: 60000
    });
    await hostStale.poll();
    const h2 = hostStale.getHealth();
    assert.equal(h2.connected, false);
    assert.equal(h2.connectionState, 'port-stale');
    assert.equal(h2.debugPort, 1);
    assert.ok(h2.lastError.length > 0);
  } finally {
    if (hostMissing) await hostMissing.stop();
    if (hostStale) await hostStale.stop();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('scripts/launch-antigravity.sh Darwin block uses ps+awk instead of pgrep -x Antigravity', () => {
  const src = readFileSync(new URL('../scripts/launch-antigravity.sh', import.meta.url), 'utf8');
  const darwinBlock = src.slice(src.indexOf('if [ "$OS_NAME" = "Darwin" ]'), src.indexOf('if ! command -v antigravity'));
  assert.doesNotMatch(darwinBlock, /pgrep -x Antigravity/);
  assert.match(darwinBlock, /\/bin\/ps -axo pid=,args=/);
});
