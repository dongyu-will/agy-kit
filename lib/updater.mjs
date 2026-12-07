import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

function defaultExecGit(repoDir) {
  return async args => {
    const res = await execFileAsync('git', args, {
      cwd: repoDir,
      timeout: 15000,
      maxBuffer: 1024 * 1024
    });
    return {
      stdout: String(res?.stdout ?? ''),
      stderr: String(res?.stderr ?? '')
    };
  };
}

/**
 * Create a safe Git-based update checker and fast-forward updater for the plugin panel.
 */
export function createUpdater({
  repoDir = fileURLToPath(new URL('..', import.meta.url)),
  execGit
} = {}) {
  const git = typeof execGit === 'function' ? execGit : defaultExecGit(repoDir);
  let busy = false;
  let lastResult = null;

  const inspectLocal = async () => {
    try {
      const checkRes = await git(['rev-parse', '--is-inside-work-tree']);
      if (checkRes.stdout.trim() !== 'true') {
        return { isGit: false };
      }
    } catch {
      return { isGit: false };
    }

    const [branchRes, commitRes, statusRes] = await Promise.all([
      git(['rev-parse', '--abbrev-ref', 'HEAD']).catch(() => ({ stdout: '' })),
      git(['rev-parse', '--short', 'HEAD']).catch(() => ({ stdout: '' })),
      git(['status', '--porcelain']).catch(() => ({ stdout: '' }))
    ]);

    let upstream = '';
    try {
      const upRes = await git(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']);
      upstream = upRes.stdout.trim();
    } catch {
      upstream = '';
    }

    return {
      isGit: true,
      branch: branchRes.stdout.trim(),
      localCommit: commitRes.stdout.trim(),
      upstream,
      dirty: Boolean(statusRes.stdout.trim())
    };
  };

  const inspectRemoteDiff = async local => {
    const slashIdx = local.upstream.indexOf('/');
    const remote = slashIdx > 0 ? local.upstream.slice(0, slashIdx) : 'origin';
    await git(['fetch', '--quiet', remote]);

    const [countsRes, remoteCommitRes] = await Promise.all([
      git(['rev-list', '--left-right', '--count', `HEAD...${local.upstream}`]),
      git(['rev-parse', '--short', local.upstream])
    ]);

    const parts = countsRes.stdout.trim().split(/\s+/);
    const aheadCount = Number.parseInt(parts[0] || '0', 10) || 0;
    const behindCount = Number.parseInt(parts[1] || '0', 10) || 0;
    const remoteCommit = remoteCommitRes.stdout.trim();

    let commits = [];
    if (behindCount > 0) {
      try {
        const logRes = await git(['log', '--format=%h\t%s', '-n', '5', `HEAD..${local.upstream}`]);
        commits = logRes.stdout
          .split('\n')
          .map(line => line.trimEnd())
          .filter(Boolean)
          .map(line => {
            const tabIdx = line.indexOf('\t');
            if (tabIdx < 0) return { sha: line, subject: '' };
            return { sha: line.slice(0, tabIdx), subject: line.slice(tabIdx + 1) };
          });
      } catch {
        commits = [];
      }
    }

    return { aheadCount, behindCount, remoteCommit, commits };
  };

  const buildCheckState = (local, diff) => {
    const hasUpdate = diff.behindCount > 0;
    const diverged = diff.aheadCount > 0 && diff.behindCount > 0;
    const canUpdate = hasUpdate && !local.dirty && !diverged;

    let reason = 'up-to-date';
    let message = `已是最新版本 (${local.localCommit})`;
    if (hasUpdate) {
      if (local.dirty) {
        reason = 'dirty';
        message = `发现 ${diff.behindCount} 个新提交，但本地有未提交改动，请先处理后再更新`;
      } else if (diverged) {
        reason = 'diverged';
        message = `发现 ${diff.behindCount} 个新提交，但本地分支已分叉 (领先 ${diff.aheadCount} 个)，请手动同步`;
      } else {
        reason = 'update-available';
        message = `发现 ${diff.behindCount} 个新提交 (${local.localCommit} → ${diff.remoteCommit})`;
      }
    }

    return {
      ok: true,
      hasUpdate,
      canUpdate,
      diverged,
      dirty: local.dirty,
      branch: local.branch,
      upstream: local.upstream,
      localCommit: local.localCommit,
      remoteCommit: diff.remoteCommit,
      aheadCount: diff.aheadCount,
      behindCount: diff.behindCount,
      commits: diff.commits,
      reason,
      message,
      checkedAt: Date.now()
    };
  };

  const check = async () => {
    if (busy) {
      return { ok: false, reason: 'busy', message: '正在执行更新操作，请稍候…' };
    }
    busy = true;
    try {
      const local = await inspectLocal();
      if (!local.isGit) {
        lastResult = {
          ok: false,
          hasUpdate: false,
          canUpdate: false,
          reason: 'not-git',
          message: '当前目录不是 Git 仓库，请手动下载最新版本。',
          checkedAt: Date.now()
        };
        return lastResult;
      }
      if (!local.upstream) {
        lastResult = {
          ok: false,
          hasUpdate: false,
          canUpdate: false,
          branch: local.branch,
          localCommit: local.localCommit,
          reason: 'no-upstream',
          message: '当前分支未关联远端上游分支，无法检查更新。',
          checkedAt: Date.now()
        };
        return lastResult;
      }
      const diff = await inspectRemoteDiff(local);
      lastResult = buildCheckState(local, diff);
      return lastResult;
    } catch (err) {
      lastResult = {
        ok: false,
        hasUpdate: false,
        canUpdate: false,
        reason: 'error',
        message: `检查更新失败: ${err?.message || String(err)}`,
        checkedAt: Date.now()
      };
      return lastResult;
    } finally {
      busy = false;
    }
  };

  const apply = async () => {
    if (busy) {
      return { ok: false, reason: 'busy', message: '正在执行更新操作，请稍候…' };
    }
    busy = true;
    try {
      const local = await inspectLocal();
      if (!local.isGit) {
        lastResult = {
          ok: false,
          updated: false,
          hasUpdate: false,
          canUpdate: false,
          reason: 'not-git',
          message: '当前目录不是 Git 仓库，请手动下载最新版本。',
          checkedAt: Date.now()
        };
        return lastResult;
      }
      if (!local.upstream) {
        lastResult = {
          ok: false,
          updated: false,
          hasUpdate: false,
          canUpdate: false,
          branch: local.branch,
          localCommit: local.localCommit,
          reason: 'no-upstream',
          message: '当前分支未关联远端上游分支，无法拉取更新。',
          checkedAt: Date.now()
        };
        return lastResult;
      }
      if (local.dirty) {
        const prevHasUpdate = Boolean(lastResult?.hasUpdate && lastResult?.localCommit === local.localCommit);
        lastResult = {
          ok: false,
          updated: false,
          hasUpdate: prevHasUpdate,
          canUpdate: false,
          dirty: true,
          branch: local.branch,
          localCommit: local.localCommit,
          reason: 'dirty',
          message: '本地存在未提交改动，已取消更新以避免覆盖。',
          checkedAt: Date.now()
        };
        return lastResult;
      }

      const diff = await inspectRemoteDiff(local);
      if (diff.aheadCount > 0 && diff.behindCount > 0) {
        lastResult = {
          ok: false,
          updated: false,
          hasUpdate: true,
          canUpdate: false,
          diverged: true,
          branch: local.branch,
          localCommit: local.localCommit,
          remoteCommit: diff.remoteCommit,
          aheadCount: diff.aheadCount,
          behindCount: diff.behindCount,
          reason: 'diverged',
          message: '本地分支与远端已分叉，请手动执行 git pull 合并。',
          checkedAt: Date.now()
        };
        return lastResult;
      }

      if (diff.behindCount === 0) {
        lastResult = {
          ok: true,
          updated: false,
          hasUpdate: false,
          canUpdate: false,
          branch: local.branch,
          localCommit: local.localCommit,
          remoteCommit: diff.remoteCommit,
          reason: 'up-to-date',
          message: `已是最新版本 (${local.localCommit})`,
          checkedAt: Date.now()
        };
        return lastResult;
      }

      await git(['merge', '--ff-only', local.upstream]);
      const nextCommitRes = await git(['rev-parse', '--short', 'HEAD']).catch(() => ({ stdout: diff.remoteCommit }));
      const nextCommit = nextCommitRes.stdout.trim() || diff.remoteCommit;
      lastResult = {
        ok: true,
        updated: true,
        hasUpdate: false,
        canUpdate: false,
        branch: local.branch,
        upstream: local.upstream,
        fromCommit: local.localCommit,
        localCommit: nextCommit,
        remoteCommit: nextCommit,
        reason: 'updated',
        message: `已更新到 ${nextCommit}（原 ${local.localCommit}），热更新将自动生效`,
        checkedAt: Date.now()
      };
      return lastResult;
    } catch (err) {
      lastResult = {
        ok: false,
        updated: false,
        reason: 'error',
        message: `更新失败: ${err?.message || String(err)}`,
        checkedAt: Date.now()
      };
      return lastResult;
    } finally {
      busy = false;
    }
  };

  return {
    check,
    apply,
    getStatus: () => (lastResult ? { ...lastResult } : null)
  };
}
