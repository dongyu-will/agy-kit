import test from 'node:test';
import assert from 'node:assert/strict';
import { createUpdater } from '../lib/updater.mjs';

function createMockGit(state) {
  const calls = [];
  const execGit = async args => {
    calls.push(args);
    const cmd = args.join(' ');
    if (cmd === 'rev-parse --is-inside-work-tree') {
      if (!state.isGit) throw new Error('not a git repository');
      return { stdout: 'true\n', stderr: '' };
    }
    if (cmd === 'rev-parse --abbrev-ref HEAD') {
      return { stdout: `${state.branch || 'main'}\n`, stderr: '' };
    }
    if (cmd === 'rev-parse --short HEAD') {
      return { stdout: `${state.localCommit}\n`, stderr: '' };
    }
    if (cmd === 'status --porcelain') {
      return { stdout: state.dirty ? ' M lib/web-ui.mjs\n' : '', stderr: '' };
    }
    if (cmd === 'rev-parse --abbrev-ref --symbolic-full-name @{u}') {
      if (!state.upstream) throw new Error('no upstream');
      return { stdout: `${state.upstream}\n`, stderr: '' };
    }
    if (args[0] === 'fetch') {
      return { stdout: '', stderr: '' };
    }
    if (args[0] === 'rev-list') {
      return { stdout: `${state.aheadCount || 0}\t${state.behindCount || 0}\n`, stderr: '' };
    }
    if (cmd === `rev-parse --short ${state.upstream}`) {
      return { stdout: `${state.remoteCommit}\n`, stderr: '' };
    }
    if (args[0] === 'log') {
      const lines = (state.commits || []).map(c => `${c.sha}\t${c.subject}`).join('\n');
      return { stdout: lines ? `${lines}\n` : '', stderr: '' };
    }
    if (cmd === `merge --ff-only ${state.upstream}`) {
      state.localCommit = state.remoteCommit;
      state.behindCount = 0;
      return { stdout: 'Updating...\n', stderr: '' };
    }
    throw new Error(`Unexpected git command: ${cmd}`);
  };
  return { execGit, calls };
}

test('createUpdater handles non-git directory and missing upstream cleanly', async () => {
  const nonGit = createUpdater({ execGit: createMockGit({ isGit: false }).execGit });
  const r1 = await nonGit.check();
  assert.equal(r1.ok, false);
  assert.equal(r1.reason, 'not-git');
  assert.equal(r1.canUpdate, false);

  const noUp = createUpdater({
    execGit: createMockGit({ isGit: true, branch: 'main', localCommit: 'abc1234', upstream: '' }).execGit
  });
  const r2 = await noUp.check();
  assert.equal(r2.ok, false);
  assert.equal(r2.reason, 'no-upstream');
  assert.equal(r2.localCommit, 'abc1234');
});

test('createUpdater detects up-to-date and update-available states with commit list', async () => {
  const state = {
    isGit: true,
    branch: 'main',
    upstream: 'origin/main',
    localCommit: '111aaaa',
    remoteCommit: '111aaaa',
    aheadCount: 0,
    behindCount: 0,
    dirty: false
  };
  const { execGit } = createMockGit(state);
  const updater = createUpdater({ execGit });

  const upToDate = await updater.check();
  assert.equal(upToDate.ok, true);
  assert.equal(upToDate.hasUpdate, false);
  assert.equal(upToDate.canUpdate, false);
  assert.equal(upToDate.reason, 'up-to-date');

  state.remoteCommit = '222bbbb';
  state.behindCount = 2;
  state.commits = [
    { sha: '222bbbb', subject: 'feat: polish topbar' },
    { sha: '199cccc', subject: 'fix: rail delay' }
  ];

  const avail = await updater.check();
  assert.equal(avail.ok, true);
  assert.equal(avail.hasUpdate, true);
  assert.equal(avail.canUpdate, true);
  assert.equal(avail.reason, 'update-available');
  assert.equal(avail.behindCount, 2);
  assert.deepEqual(avail.commits, state.commits);
  assert.equal(updater.getStatus()?.remoteCommit, '222bbbb');
});

test('createUpdater blocks apply on dirty or diverged repos and fast-forwards clean updates', async () => {
  const dirtyState = {
    isGit: true,
    branch: 'main',
    upstream: 'origin/main',
    localCommit: '111aaaa',
    remoteCommit: '222bbbb',
    aheadCount: 0,
    behindCount: 1,
    dirty: true
  };
  const dirtyMock = createMockGit(dirtyState);
  const dirtyUpdater = createUpdater({ execGit: dirtyMock.execGit });

  const dirtyCheck = await dirtyUpdater.check();
  assert.equal(dirtyCheck.hasUpdate, true);
  assert.equal(dirtyCheck.canUpdate, false);
  assert.equal(dirtyCheck.reason, 'dirty');

  const dirtyApply = await dirtyUpdater.apply();
  assert.equal(dirtyApply.ok, false);
  assert.equal(dirtyApply.reason, 'dirty');
  assert.equal(dirtyApply.hasUpdate, true);
  assert.equal(dirtyMock.calls.some(c => c[0] === 'merge' || c[0] === 'pull'), false);

  const freshDirtyUpdater = createUpdater({ execGit: createMockGit(dirtyState).execGit });
  const freshDirtyApply = await freshDirtyUpdater.apply();
  assert.equal(freshDirtyApply.ok, false);
  assert.equal(freshDirtyApply.reason, 'dirty');
  assert.equal(freshDirtyApply.hasUpdate, false);

  const divergedState = {
    ...dirtyState,
    dirty: false,
    aheadCount: 2,
    behindCount: 1
  };
  const divergedMock = createMockGit(divergedState);
  const divergedUpdater = createUpdater({ execGit: divergedMock.execGit });

  const divCheck = await divergedUpdater.check();
  assert.equal(divCheck.hasUpdate, true);
  assert.equal(divCheck.canUpdate, false);
  assert.equal(divCheck.reason, 'diverged');

  const divApply = await divergedUpdater.apply();
  assert.equal(divApply.ok, false);
  assert.equal(divApply.reason, 'diverged');
  assert.equal(divergedMock.calls.some(c => c[0] === 'merge' || c[0] === 'pull'), false);

  const cleanState = {
    isGit: true,
    branch: 'main',
    upstream: 'origin/main',
    localCommit: '111aaaa',
    remoteCommit: '222bbbb',
    aheadCount: 0,
    behindCount: 1,
    dirty: false
  };
  const cleanMock = createMockGit(cleanState);
  const cleanUpdater = createUpdater({ execGit: cleanMock.execGit });

  const applied = await cleanUpdater.apply();
  assert.equal(applied.ok, true);
  assert.equal(applied.updated, true);
  assert.equal(applied.fromCommit, '111aaaa');
  assert.equal(applied.localCommit, '222bbbb');
  assert.equal(cleanMock.calls.some(c => c.join(' ') === 'merge --ff-only origin/main'), true);
  assert.equal(cleanMock.calls.filter(c => c[0] === 'fetch').length, 1);
});
