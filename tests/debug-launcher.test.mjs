import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { devToolsPortFile, startCdpHost } from '../lib/cdp-host.mjs';
import {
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

test('createDebugLauncher guards SSH, spawns detached relaunch, and enforces cooldown', () => {
  const sshLauncher = createDebugLauncher({
    platform: 'darwin',
    env: { SSH_CLIENT: '10.0.0.1 50000 22' }
  });
  assert.equal(sshLauncher.getLaunchInfo().canRelaunch, false);
  assert.equal(sshLauncher.relaunchWithDebugPort().reason, 'remote-ssh');

  const spawned = [];
  let unrefCount = 0;
  const launcher = createDebugLauncher({
    platform: 'darwin',
    env: {},
    home: '/Users/alice',
    exists: p => p === '/Applications/Antigravity.app',
    cooldownMs: 15000,
    spawnImpl(cmd, args, opts) {
      spawned.push({ cmd, args, opts });
      return {
        unref() { unrefCount++; }
      };
    }
  });

  assert.equal(launcher.getLaunchInfo().canRelaunch, true);
  const first = launcher.relaunchWithDebugPort();
  assert.equal(first.ok, true);
  assert.equal(first.reason, 'scheduled');
  assert.equal(spawned.length, 1);
  assert.equal(spawned[0].cmd, '/bin/sh');
  assert.deepEqual(spawned[0].opts, { detached: true, stdio: 'ignore' });
  assert.equal(unrefCount, 1);
  assert.equal(launcher.isRelaunchInProgress(), true);

  const second = launcher.relaunchWithDebugPort();
  assert.equal(second.ok, false);
  assert.equal(second.reason, 'cooldown');
  assert.equal(spawned.length, 1);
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
