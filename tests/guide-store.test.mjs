import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createGuideStore, defaultDataDir, migrateLegacySkillData, resolveCopilotRole } from '../lib/guide-store.mjs';

test('guide store persists, merges fresh/stale/missing states, removes entries, and reloads external edits', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-skill-guide-store-'));
  try {
    const store = createGuideStore(dir);
    const skills = [
      {
        id: 'global:alpha',
        name: 'alpha',
        description: 'Alpha desc',
        source: 'global',
        pluginName: '',
        enabled: true,
        triggerMode: 'both',
        slashCommand: '/alpha',
        category: '开发与代码',
        contentHash: 'hash_alpha_v1'
      },
      {
        id: 'global:beta',
        name: 'beta',
        description: 'Beta desc',
        source: 'global',
        pluginName: '',
        enabled: true,
        triggerMode: 'manual',
        slashCommand: '/beta',
        category: '界面与设计',
        contentHash: 'hash_beta_v2'
      },
      {
        id: 'plugin:off/gamma',
        name: 'gamma',
        description: 'Gamma desc',
        source: 'plugin',
        pluginName: 'Off Plugin',
        enabled: false,
        triggerMode: 'both',
        slashCommand: '/gamma',
        category: '其他',
        contentHash: 'hash_gamma_v1'
      }
    ];

    const res = store.upsertMany({
      'global:alpha': {
        hash: 'hash_alpha_v1',
        title: 'Alpha 工具',
        category: '开发与代码',
        summary: '用于演示 fresh 状态',
        whenToUse: ['需要测试时'],
        prompts: ['/alpha 运行测试']
      },
      'global:beta': {
        hash: 'hash_beta_v1',
        title: 'Beta 工具',
        category: '界面与设计',
        summary: '用于演示 stale 状态'
      }
    });
    assert.equal(res.updatedCount, 2);
    assert.equal(res.total, 2);

    const merged = store.mergeWithSkills(skills);
    assert.deepEqual(merged.stats, {
      total: 3,
      enabled: 2,
      disabled: 1,
      actionEnabled: 2,
      backgroundEnabled: 0,
      fresh: 1,
      stale: 1,
      missing: 1,
      pendingEnabled: 1
    });
    const alphaItem = merged.items.find(i => i.id === 'global:alpha');
    const betaItem = merged.items.find(i => i.id === 'global:beta');
    const gammaItem = merged.items.find(i => i.id === 'plugin:off/gamma');
    assert.equal(alphaItem.guideStatus, 'fresh');
    assert.equal(alphaItem.displayTitle, 'Alpha 工具');
    assert.equal(betaItem.guideStatus, 'stale');
    assert.equal(gammaItem.guideStatus, 'missing');

    // Simulate external CLI write after a brief tick so mtimeMs advances
    await new Promise(r => setTimeout(r, 20));
    writeFileSync(store.filePath, JSON.stringify({
      version: 1,
      guides: {
        ...store.getAll(),
        'global:beta': {
          hash: 'hash_beta_v2',
          title: 'Beta 新版',
          category: '界面与设计',
          summary: '已同步最新哈希'
        }
      }
    }), 'utf8');

    const reloaded = store.mergeWithSkills(skills);
    assert.equal(reloaded.stats.pendingEnabled, 0);
    assert.equal(reloaded.items.find(i => i.id === 'global:beta')?.displayTitle, 'Beta 新版');

    const removed = store.remove('global:alpha');
    assert.equal(removed.removed, true);
    assert.equal(store.get('global:alpha'), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('migrateLegacySkillData copies agy-skill-guide files into agy-kit/skill-copilot without overwriting or deleting source', () => {
  const appDataDir = mkdtempSync(join(tmpdir(), 'agy-kit-migrate-'));
  try {
    const legacyDir = join(appDataDir, 'plugin_data', 'agy-skill-guide');
    const targetDir = join(appDataDir, 'plugin_data', 'agy-kit', 'skill-copilot');
    mkdirSync(legacyDir, { recursive: true });
    mkdirSync(targetDir, { recursive: true });

    writeFileSync(join(legacyDir, 'guides.json'), '{"version":1,"guides":{"k":{"title":"旧"}}}', 'utf8');
    writeFileSync(join(legacyDir, 'settings.json'), '{"provider":"antigravity"}', 'utf8');
    writeFileSync(join(targetDir, 'settings.json'), '{"provider":"openai"}', 'utf8');

    const resolved = defaultDataDir({ env: { ANTIGRAVITY_APP_DATA_DIR: appDataDir } });
    assert.equal(resolved, targetDir);

    assert.equal(readFileSync(join(targetDir, 'guides.json'), 'utf8'), '{"version":1,"guides":{"k":{"title":"旧"}}}');
    assert.equal(readFileSync(join(targetDir, 'settings.json'), 'utf8'), '{"provider":"openai"}');
    assert.equal(readFileSync(join(legacyDir, 'guides.json'), 'utf8'), '{"version":1,"guides":{"k":{"title":"旧"}}}');

    const secondRun = migrateLegacySkillData({ env: { ANTIGRAVITY_APP_DATA_DIR: appDataDir }, targetDir });
    assert.deepEqual(secondRun, []);
  } finally {
    rmSync(appDataDir, { recursive: true, force: true });
  }
});

test('resolveCopilotRole and mergeWithSkills exclude background/auto skills from pendingEnabled', () => {
  assert.equal(resolveCopilotRole({ triggerMode: 'manual', ruleEnforced: true }, { copilotRole: 'background' }), 'action');
  assert.equal(resolveCopilotRole({ triggerMode: 'auto' }, { copilotRole: 'action' }), 'background');
  assert.equal(resolveCopilotRole({ triggerMode: 'both', explicitCopilotRole: 'action', ruleEnforced: true }, { copilotRole: 'background' }), 'action');
  assert.equal(resolveCopilotRole({ triggerMode: 'both', explicitCopilotRole: 'background', copilotRole: 'background' }, { copilotRole: 'action' }), 'background');
  assert.equal(resolveCopilotRole({ triggerMode: 'both', ruleEnforced: true }, { copilotRole: 'action' }), 'background');
  assert.equal(resolveCopilotRole({ triggerMode: 'both', internalOnly: true }, { copilotRole: 'action' }), 'background');
  assert.equal(resolveCopilotRole({ triggerMode: 'both', copilotRole: 'action' }, { copilotRole: 'background' }), 'background');
  assert.equal(resolveCopilotRole({ triggerMode: 'both', copilotRole: 'background' }, { copilotRole: 'action' }), 'background');

  const dir = mkdtempSync(join(tmpdir(), 'agy-skill-guide-role-store-'));
  try {
    const store = createGuideStore(dir);
    store.upsertMany({
      'global:docs': {
        hash: 'h_docs_old',
        title: '平台文档',
        category: 'Antigravity 管理',
        summary: '背景文档',
        copilotRole: 'background'
      }
    });
    const merged = store.mergeWithSkills([
      {
        id: 'builtin:auto-only',
        name: 'auto-only',
        enabled: true,
        triggerMode: 'auto',
        copilotRole: 'background',
        contentHash: 'h_auto'
      },
      {
        id: 'global:docs',
        name: 'docs',
        enabled: true,
        triggerMode: 'both',
        copilotRole: 'action',
        contentHash: 'h_docs_new'
      },
      {
        id: 'global:action-missing',
        name: 'action-missing',
        enabled: true,
        triggerMode: 'manual',
        copilotRole: 'action',
        contentHash: 'h_act'
      }
    ]);
    assert.equal(merged.stats.actionEnabled, 1);
    assert.equal(merged.stats.backgroundEnabled, 2);
    assert.equal(merged.stats.pendingEnabled, 1);
    assert.equal(merged.items.find(i => i.id === 'global:docs')?.copilotRole, 'background');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('migrateLegacySkillData copies agy-skill-guide files into agy-kit/skill-copilot without overwriting or deleting source', () => {
  const appDataDir = mkdtempSync(join(tmpdir(), 'agy-kit-migrate-'));
  try {
    const legacyDir = join(appDataDir, 'plugin_data', 'agy-skill-guide');
    const targetDir = join(appDataDir, 'plugin_data', 'agy-kit', 'skill-copilot');
    mkdirSync(legacyDir, { recursive: true });
    mkdirSync(targetDir, { recursive: true });

    writeFileSync(join(legacyDir, 'guides.json'), '{"version":1,"guides":{"k":{"title":"旧"}}}', 'utf8');
    writeFileSync(join(legacyDir, 'settings.json'), '{"provider":"antigravity"}', 'utf8');
    writeFileSync(join(targetDir, 'settings.json'), '{"provider":"openai"}', 'utf8');

    const resolved = defaultDataDir({ env: { ANTIGRAVITY_APP_DATA_DIR: appDataDir } });
    assert.equal(resolved, targetDir);

    assert.equal(readFileSync(join(targetDir, 'guides.json'), 'utf8'), '{"version":1,"guides":{"k":{"title":"旧"}}}');
    assert.equal(readFileSync(join(targetDir, 'settings.json'), 'utf8'), '{"provider":"openai"}');
    assert.equal(readFileSync(join(legacyDir, 'guides.json'), 'utf8'), '{"version":1,"guides":{"k":{"title":"旧"}}}');

    const secondRun = migrateLegacySkillData({ env: { ANTIGRAVITY_APP_DATA_DIR: appDataDir }, targetDir });
    assert.deepEqual(secondRun, []);
  } finally {
    rmSync(appDataDir, { recursive: true, force: true });
  }
});
