import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createUsageStatsStore, extractConversationUsageEvents } from '../lib/usage-stats.mjs';

test('extractConversationUsageEvents counts read_file SKILL.md and slash commands while ignoring writes and file paths', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-usage-extract-'));
  try {
    const transcript = join(dir, 'transcript.jsonl');
    const lines = [
      JSON.stringify({
        type: 'USER_INPUT',
        created_at: '2026-12-04T10:00:00Z',
        content: '<USER_REQUEST>\n/better-interface 请检查一下 /Users/demo/foo/bar.md 和 /plan 计划\n</USER_REQUEST>'
      }),
      JSON.stringify({
        type: 'PLANNER_RESPONSE',
        created_at: '2026-12-04T10:00:05Z',
        tool_calls: [
          { name: 'read_file', args: { Path: '"/Users/u/.gemini/skills/better-interface/SKILL.md"' } },
          { name: 'view_file', args: { TargetFile: '/Users/u/.gemini/skills/ego-browser/SKILL.md' } },
          { name: 'write_file', args: { Path: '/Users/u/.gemini/skills/authored-only/SKILL.md' } },
          { name: 'edit_file', args: { TargetFile: '/Users/u/.gemini/skills/edited-only/SKILL.md' } }
        ]
      })
    ];
    writeFileSync(transcript, `${lines.join('\n')}\n`, 'utf8');

    const events = extractConversationUsageEvents(transcript);
    assert.deepEqual(
      events.map(e => ({ kind: e.kind, slashName: e.slashName, filePath: e.filePath })),
      [
        { kind: 'slash', slashName: 'better-interface', filePath: undefined },
        { kind: 'slash', slashName: 'plan', filePath: undefined },
        { kind: 'read', slashName: undefined, filePath: '/Users/u/.gemini/skills/better-interface/SKILL.md' },
        { kind: 'read', slashName: undefined, filePath: '/Users/u/.gemini/skills/ego-browser/SKILL.md' }
      ]
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('createUsageStatsStore deduplicates 120s window, handles incremental cache, symlinks, filters, and enrichItems', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-usage-store-'));
  try {
    const appDataDir = join(dir, 'appdata');
    const dataDir = join(dir, 'data');
    const skillsDir = join(dir, 'skills');
    const targetDir = join(dir, 'target-guide');
    mkdirSync(join(skillsDir, 'better-interface'), { recursive: true });
    mkdirSync(join(skillsDir, 'unused-skill'), { recursive: true });
    mkdirSync(targetDir, { recursive: true });

    const biMd = join(skillsDir, 'better-interface', 'SKILL.md');
    const unusedMd = join(skillsDir, 'unused-skill', 'SKILL.md');
    const realGuideMd = join(targetDir, 'SKILL.md');
    writeFileSync(biMd, '# Better Interface', 'utf8');
    writeFileSync(unusedMd, '# Unused', 'utf8');
    writeFileSync(realGuideMd, '# Antigravity Guide', 'utf8');

    const symGuideDir = join(skillsDir, 'antigravity_guide');
    symlinkSync(targetDir, symGuideDir);
    const symGuideMd = join(symGuideDir, 'SKILL.md');

    const skills = [
      {
        id: 'global:better-interface',
        name: 'better-interface',
        displayTitle: '界面全面审查',
        slashCommand: '/better-interface',
        source: 'global',
        enabled: true,
        filePath: biMd
      },
      {
        id: 'builtin:antigravity-guide',
        name: 'antigravity-guide',
        displayTitle: 'Antigravity 使用指南',
        slashCommand: '/antigravity-guide',
        source: 'builtin',
        enabled: true,
        filePath: symGuideMd
      },
      {
        id: 'global:unused-skill',
        name: 'unused-skill',
        displayTitle: '未使用技能',
        slashCommand: '/unused-skill',
        source: 'global',
        enabled: true,
        filePath: unusedMd
      }
    ];

    const now = Date.now();
    const recentIso1 = new Date(now - 2 * 3600 * 1000).toISOString();
    const recentIso2 = new Date(now - 2 * 3600 * 1000 + 20 * 1000).toISOString();
    const recentIso3 = new Date(now - 30 * 60 * 1000).toISOString();
    const oldIso = new Date(now - 20 * 86400 * 1000).toISOString();

    const conv1Log = join(appDataDir, 'brain', 'conv-1', '.system_generated', 'logs', 'transcript.jsonl');
    const conv2Log = join(appDataDir, 'brain', 'conv-2', '.system_generated', 'logs', 'transcript.jsonl');
    mkdirSync(join(appDataDir, 'brain', 'conv-1', '.system_generated', 'logs'), { recursive: true });
    mkdirSync(join(appDataDir, 'brain', 'conv-2', '.system_generated', 'logs'), { recursive: true });

    writeFileSync(conv1Log, [
      JSON.stringify({ type: 'USER_INPUT', created_at: recentIso1, content: '<USER_REQUEST>/better-interface 请审查 /plan</USER_REQUEST>' }),
      JSON.stringify({ type: 'PLANNER_RESPONSE', created_at: recentIso2, tool_calls: [{ name: 'read_file', args: { Path: biMd } }] }),
      JSON.stringify({ type: 'PLANNER_RESPONSE', created_at: recentIso3, tool_calls: [{ name: 'read_file', args: { Path: realGuideMd } }] })
    ].join('\n') + '\n', 'utf8');

    writeFileSync(conv2Log, [
      JSON.stringify({ type: 'PLANNER_RESPONSE', created_at: oldIso, tool_calls: [{ name: 'view_file', args: { Path: biMd } }] })
    ].join('\n') + '\n', 'utf8');

    const store = createUsageStatsStore(dataDir, { appDataDir });
    const allStats = store.getStats({ skills, conversationId: 'conv-1', range: 'all', scope: 'all', force: true });
    assert.equal(allStats.summary.totalUses, 3);
    assert.equal(allStats.summary.uniqueSkills, 2);
    assert.equal(allStats.summary.totalConversations, 2);
    assert.equal(allStats.summary.unusedCount, 1);
    assert.equal(allStats.ranking[0].skillId, 'global:better-interface');
    assert.equal(allStats.ranking[0].count, 2);
    assert.equal(allStats.ranking[0].conversationCount, 2);
    assert.equal(allStats.ranking[1].skillId, 'builtin:antigravity-guide');
    assert.equal(allStats.ranking[1].count, 1);
    assert.equal(allStats.unused[0].id, 'global:unused-skill');
    assert.equal(allStats.recent.some(r => r.kind === 'both' && r.isCurrentConversation), true);

    const weekStats = store.getStats({ skills, conversationId: 'conv-1', range: '7d', scope: 'all' });
    assert.equal(weekStats.summary.totalUses, 2);
    assert.equal(weekStats.bySkill['global:better-interface'].count, 1);

    const curStats = store.getStats({ skills, conversationId: 'conv-1', range: 'all', scope: 'current' });
    assert.equal(curStats.summary.totalConversations, 1);
    assert.equal(curStats.bySkill['global:better-interface'].count, 1);

    const enriched = store.enrichItems(skills, { conversationId: 'conv-1' });
    assert.equal(enriched[0].usageCount, 2);
    assert.equal(enriched[0].currentConvUses, 1);
    assert.equal(enriched[2].usageCount, 0);

    const laterIso = new Date(now - 5 * 60 * 1000).toISOString();
    writeFileSync(conv2Log, [
      JSON.stringify({ type: 'PLANNER_RESPONSE', created_at: oldIso, tool_calls: [{ name: 'view_file', args: { Path: biMd } }] }),
      JSON.stringify({ type: 'USER_INPUT', created_at: laterIso, content: '<USER_REQUEST>/unused-skill 用一次</USER_REQUEST>' })
    ].join('\n') + '\n', 'utf8');

    const store2 = createUsageStatsStore(dataDir, { appDataDir });
    const updatedStats = store2.getStats({ skills, conversationId: 'conv-1', force: true });
    assert.equal(updatedStats.summary.totalUses, 4);
    assert.equal(updatedStats.summary.unusedCount, 0);
    assert.equal(updatedStats.bySkill['global:unused-skill'].count, 1);

    rmSync(join(appDataDir, 'brain'), { recursive: true, force: true });
    const store3 = createUsageStatsStore(dataDir, { appDataDir });
    const evicted = store3.getStats({ skills, conversationId: 'conv-1', force: true });
    assert.equal(evicted.summary.totalUses, 0);
    assert.equal(evicted.summary.scannedConversations, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('usage-stats handles slash precedence, external read isolation, backslash paths, and slash regex edge cases', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-usage-edge-'));
  try {
    const appDataDir = join(dir, 'appdata');
    const dataDir = join(dir, 'data');
    const log = join(appDataDir, 'brain', 'c1', '.system_generated', 'logs', 'transcript.jsonl');
    mkdirSync(join(appDataDir, 'brain', 'c1', '.system_generated', 'logs'), { recursive: true });

    writeFileSync(log, [
      JSON.stringify({
        type: 'USER_INPUT',
        created_at: '2026-12-04T10:00:00Z',
        content: '<USER_REQUEST>Please run /better-interface. Also /solid-2.0 and 我发现/better-layout 以及：/uikit 及 /helper</USER_REQUEST>'
      }),
      JSON.stringify({
        type: 'USER_INPUT',
        created_at: '2026-12-04T10:05:00Z',
        content: '<USER_REQUEST>See </USER_REQUEST> then ' + 'a '.repeat(1100) + '/better-colors</USER_REQUEST>'
      }),
      JSON.stringify({
        type: 'USER_INPUT',
        created_at: '2026-12-04T10:10:00Z',
        content: '<USER_REQUEST>GET /conversations?limit=10 and fetch(\'/plugin\') or /artifacts#top /file.md</USER_REQUEST>'
      }),
      JSON.stringify({
        type: 'USER_INPUT',
        created_at: '2026-12-04T10:15:00Z',
        content: '<SYSTEM_MESSAGE>Run /better-colors audit</SYSTEM_MESSAGE>'
      }),
      JSON.stringify({
        type: 'PLANNER_RESPONSE',
        created_at: '2026-12-04T10:20:00Z',
        tool_calls: [
          { name: 'read_file', args: { Path: '/repo/upstream/skills/swarm/SKILL.md' } },
          { name: 'read_file', args: { Path: '/other-ws/.agents/skills/better-interface/SKILL.md' } },
          { name: 'read_file', args: { Path: '/repo-a/.agents/skills/review/SKILL.md' } },
          { name: 'read_file', args: { Path: '/repo-b/.agents/skills/review/SKILL.md' } },
          { name: 'read_file', args: { Path: './SKILL.md' } },
          { name: 'read_file', args: { Path: '../SKILL.md' } },
          { name: 'read_file', args: { Path: '/SKILL.md' } },
          { name: 'read_file', args: { Path: 'C:\\wsA\\skills\\shared\\SKILL.md' } }
        ]
      })
    ].join('\n') + '\n', 'utf8');

    const extracted = extractConversationUsageEvents(log);
    const slashes = extracted.filter(e => e.kind === 'slash').map(e => e.slashName);
    assert.deepEqual(slashes, ['better-interface', 'solid-2.0', 'better-layout', 'uikit', 'helper', 'better-colors']);
    assert.equal(extracted.filter(e => e.kind === 'read').length, 5);

    const skills = [
      { id: 'global:ui-kit', name: 'ui-kit', slashCommand: '/ui-kit', source: 'global', enabled: true, filePath: join(dir, 's1', 'SKILL.md') },
      { id: 'builtin:uikit', name: 'uikit', slashCommand: '/uikit', source: 'builtin', enabled: true, filePath: join(dir, 's2', 'SKILL.md') },
      { id: 'global:auto-only', name: 'auto-only', triggerMode: 'auto', slashCommand: '', source: 'global', enabled: true, filePath: join(dir, 'helper', 'SKILL.md') },
      { id: 'builtin:helper', name: 'helper', slashCommand: '/helper', source: 'builtin', enabled: true, filePath: join(dir, 'b-helper', 'SKILL.md') },
      { id: 'global:better-interface', name: 'better-interface', slashCommand: '/better-interface', source: 'global', enabled: true, filePath: join(dir, 'bi', 'SKILL.md') },
      { id: 'global:solid-2.0', name: 'solid-2.0', slashCommand: '/solid-2.0', source: 'global', enabled: true, filePath: join(dir, 'solid', 'SKILL.md') },
      { id: 'global:better-layout', name: 'better-layout', slashCommand: '/better-layout', source: 'global', enabled: true, filePath: join(dir, 'bl', 'SKILL.md') },
      { id: 'global:better-colors', name: 'better-colors', slashCommand: '/better-colors', source: 'global', enabled: true, filePath: join(dir, 'bc', 'SKILL.md') },
      { id: 'builtin:swarm', name: 'swarm', slashCommand: '/swarm', source: 'builtin', enabled: true, filePath: join(appDataDir, 'builtin', 'skills', 'native_swarm', 'SKILL.md') },
      { id: 'global:shared', name: 'shared', slashCommand: '/shared', source: 'global', enabled: true, filePath: 'C:/global/skills/shared/SKILL.md' },
      { id: 'ws:a/shared', name: 'shared-ws', slashCommand: '/shared-ws', source: 'workspace', enabled: true, filePath: 'C:/wsA/skills/shared/SKILL.md' },
      { id: 'toString', name: 'proto-safe', slashCommand: '/proto-safe', source: 'global', enabled: true, filePath: join(dir, 'proto', 'SKILL.md') }
    ];

    const store = createUsageStatsStore(dataDir, { appDataDir });
    const stats = store.getStats({ skills, force: true });

    assert.equal(stats.bySkill['builtin:uikit']?.count, 1);
    assert.equal(stats.bySkill['global:ui-kit'], undefined);
    assert.equal(stats.bySkill['builtin:helper']?.count, 1);
    assert.equal(stats.bySkill['global:auto-only'], undefined);

    assert.equal(stats.bySkill['ws:a/shared']?.count, 1);
    assert.equal(stats.bySkill['global:shared'], undefined);
    assert.equal(stats.bySkill['global:better-interface']?.count, 2);
    assert.equal(stats.bySkill['builtin:swarm'], undefined);

    const reviewEntries = stats.ranking.filter(r => r.name === 'review');
    assert.equal(reviewEntries.length, 2);

    assert.equal(stats.unused.some(u => u.id === 'toString'), true);
    const enriched = store.enrichItems(skills);
    const protoItem = enriched.find(i => i.id === 'toString');
    assert.equal(protoItem?.usageCount, 0);
    assert.equal(protoItem?.lastUsedAt, '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
