import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inferDefaultCopilotRole, inferDefaultTaskWeight, inferTriggerMode, normalizeWorkspaceDirs, parseSkillFrontmatter, scanSkills } from '../lib/scanner.mjs';

function writeSkill(skillDir, name, description, { extra = [], body = '', hasRefs = false } = {}) {
  mkdirSync(hasRefs ? join(skillDir, 'references') : skillDir, { recursive: true });
  const fm = [`name: ${name}`, `description: ${description}`, ...extra].join('\n');
  writeFileSync(join(skillDir, 'SKILL.md'), `---\n${fm}\n---\n${body ? `${body}\n` : ''}`, 'utf8');
}

test('parseSkillFrontmatter handles single-line, multiline blocks, quotes, and flags', () => {
  const raw = `---
name: sample-skill
description: >-
  Line one
  line two
disable-model-invocation: true
metadata:
  version: "1.2.3"
---

# Sample Skill

## Usage
Run it.
`;
  const { frontmatter, body } = parseSkillFrontmatter(raw);
  assert.equal(frontmatter.name, 'sample-skill');
  assert.equal(frontmatter.description, 'Line one line two');
  assert.equal(frontmatter['disable-model-invocation'], true);
  assert.deepEqual(frontmatter.metadata, { version: '1.2.3' });
  assert.equal(inferTriggerMode(frontmatter), 'manual');
  assert.match(body, /# Sample Skill/);

  const literalRaw = `---
name: "auto-only"
description: |
  First line
  Second line
disable-slash-command: true
---
Body here
`;
  const parsed2 = parseSkillFrontmatter(literalRaw);
  assert.equal(parsed2.frontmatter.name, 'auto-only');
  assert.equal(parsed2.frontmatter.description, 'First line\nSecond line');
  assert.equal(inferTriggerMode(parsed2.frontmatter), 'auto');
  assert.equal(inferTriggerMode({ 'disable-slash-command': true }), 'auto');
  assert.equal(inferTriggerMode({ 'user-invocable': false }), 'auto');
  assert.equal(inferTriggerMode({}), 'both');
});

test('scanSkills discovers global (including symlinks), plugin enabled/disabled, builtin, and workspace skills', () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-skill-guide-scan-'));
  try {
    const configDir = join(root, 'config');
    const appDataDir = join(root, 'appdata');
    const wsDir = join(root, 'workspace');
    const externalDir = join(root, 'external-ego');

    // Global direct skill
    writeSkill(join(configDir, 'skills', 'better-ui'), 'better-ui', 'Polish UI details.', { body: '## Overview' });

    // Global symlinked skill
    writeSkill(externalDir, 'ego-browser', 'Browser automation skill.', { body: '## Steps' });
    symlinkSync(externalDir, join(configDir, 'skills', 'ego-browser'));

    // Enabled plugin skill
    writeSkill(join(configDir, 'plugins', 'p-on', 'skills', 'foo-skill'), 'foo-skill', 'Enabled plugin skill.', {
      extra: ['disable-model-invocation: true']
    });
    writeFileSync(join(configDir, 'plugins', 'p-on', 'plugin.json'), JSON.stringify({ name: 'p-on', displayName: 'Plugin On' }), 'utf8');

    // Disabled plugin skill
    writeSkill(join(configDir, 'plugins', 'p-off', 'skills', 'bar-skill'), 'bar-skill', 'Disabled plugin skill.');

    writeFileSync(join(configDir, 'config.json'), JSON.stringify({
      plugins: {
        'p-on': { enabled: true },
        'p-off': { enabled: false }
      }
    }), 'utf8');

    // Built-in skill
    writeSkill(join(appDataDir, 'builtin', 'skills', 'automation'), 'automation', 'Schedule tasks.', {
      extra: ['disable-slash-command: true']
    });

    // Workspace skill
    writeSkill(join(wsDir, '.agents', 'skills', 'local-flow'), 'local-flow', 'Local workspace workflow.');

    const skills = scanSkills({ configDir, appDataDir, workspaceDir: wsDir });
    const byId = new Map(skills.map(s => [s.id, s]));

    // Disabled plugin is excluded by default
    assert.equal(skills.length, 5);
    assert.equal([...byId.values()].some(s => s.name === 'bar-skill'), false);

    const wsLocal = [...byId.values()].find(s => s.name === 'local-flow');
    assert.equal(wsLocal?.source, 'workspace');
    assert.equal(wsLocal?.enabled, true);
    assert.equal(byId.get('global:better-ui')?.headings[0], 'Overview');
    assert.equal(byId.get('global:ego-browser')?.category, '前端与浏览器');
    assert.equal(byId.get('plugin:p-on/foo-skill')?.enabled, true);
    assert.equal(byId.get('plugin:p-on/foo-skill')?.pluginName, 'Plugin On');
    assert.equal(byId.get('plugin:p-on/foo-skill')?.triggerMode, 'manual');
    assert.equal(byId.get('builtin:automation')?.triggerMode, 'auto');
    assert.equal(byId.get('builtin:automation')?.slashCommand, '');

    // includeDisabled: true exposes disabled plugin skills
    const withDisabled = scanSkills({ configDir, appDataDir, workspaceDir: wsDir, includeDisabled: true });
    assert.equal(withDisabled.length, 6);
    assert.equal(withDisabled.find(s => s.id === 'plugin:p-off/bar-skill')?.enabled, false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('scanSkills handles plugin.json disabled flag, config.json override, file:// URIs, hierarchy, skills.json, and priority deduplication', () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-skill-guide-prio-'));
  try {
    const configDir = join(root, 'config');
    const appDataDir = join(root, 'appdata');
    const repoRoot = join(root, 'repo');
    const subWs = join(repoRoot, 'packages', 'app');
    const extraWs = join(root, 'extra-ws');
    const sharedSkills = join(root, 'shared-skills');
    const inheritedFile = join(root, 'inherited-skills.json');
    const externalShared = join(root, 'external-dup');

    mkdirSync(join(repoRoot, '.git'), { recursive: true });
    mkdirSync(subWs, { recursive: true });
    mkdirSync(extraWs, { recursive: true });

    // Normalize file:// URI + deduplicate symlinked workspace paths
    const normalized = normalizeWorkspaceDirs(pathToFileURL(subWs).href, [extraWs, subWs]);
    assert.equal(normalized.length, 2);

    // Same-name skill across workspace > global > plugin > builtin
    writeSkill(join(subWs, '.agents', 'skills', 'shared-tool'), 'shared-tool', 'Workspace closer subdir wins.');
    writeSkill(join(repoRoot, '.agents', 'skills', 'shared-tool'), 'shared-tool', 'Repo root overridden by subWs.');
    writeSkill(join(repoRoot, '.agents', 'skills', 'repo-only'), 'repo-only', 'Discovered via .git ancestor.');

    // Global skill (both overrides plugin/builtin and loses to workspace)
    writeSkill(join(configDir, 'skills', 'shared-tool'), 'shared-tool', 'Global overridden by workspace.');
    writeSkill(join(configDir, 'skills', 'global-beats-plugin'), 'global-beats-plugin', 'Global wins over plugin.');

    // Symlinked duplicate pointing to same SKILL.md should be deduped without overriddenSources
    writeSkill(externalShared, 'symlink-dup', 'Same real file.');
    symlinkSync(externalShared, join(configDir, 'skills', 'symlink-dup-a'));
    symlinkSync(externalShared, join(configDir, 'skills', 'symlink-dup-b'));

    // Plugins:
    // 1. manifest disabled: true, no config override -> disabled
    writeSkill(join(configDir, 'plugins', 'manifest-off', 'skills', 'off-skill'), 'off-skill', 'Off by default.');
    writeFileSync(join(configDir, 'plugins', 'manifest-off', 'plugin.json'), JSON.stringify({ disabled: true }), 'utf8');

    // 2. manifest disabled: true, config.json enabled: true -> enabled
    writeSkill(join(configDir, 'plugins', 'manifest-re-enabled', 'skills', 're-on-skill'), 're-on-skill', 'Re-enabled by config.json.');
    writeFileSync(join(configDir, 'plugins', 'manifest-re-enabled', 'plugin.json'), JSON.stringify({ disabled: true }), 'utf8');

    // 3. plugin without explicit `enabled` in config.json (installedFrom only) -> stays enabled
    writeSkill(join(configDir, 'plugins', 'installed-default-on', 'skills', 'global-beats-plugin'), 'global-beats-plugin', 'Plugin overridden by global.');
    writeSkill(join(configDir, 'plugins', 'installed-default-on', 'skills', 'plugin-beats-builtin'), 'plugin-beats-builtin', 'Plugin wins over builtin.');

    writeFileSync(join(configDir, 'config.json'), JSON.stringify({
      plugins: {
        'manifest-re-enabled': { enabled: true },
        'installed-default-on': { installedFrom: { id: 'example/plugin' } }
      }
    }), 'utf8');

    // Built-in skill overridden by plugin
    writeSkill(join(appDataDir, 'builtin', 'skills', 'plugin-beats-builtin'), 'plugin-beats-builtin', 'Builtin overridden by plugin.');

    // Declared skills.json with inherits + include_only + exclude
    writeSkill(join(sharedSkills, 'keep-me'), 'keep-me', 'Kept via skills.json.');
    writeSkill(join(sharedSkills, 'exp-skip'), 'exp-skip', 'Excluded via regex.');
    writeSkill(join(root, 'inh-dir', 'inh-ok'), 'inh-ok', 'Inherited skill.');
    writeSkill(join(root, 'inh-dir', 'inh-drop'), 'inh-drop', 'Dropped by include_only.');
    writeFileSync(inheritedFile, JSON.stringify({
      entries: [{ path: join(root, 'inh-dir') }]
    }), 'utf8');
    mkdirSync(join(extraWs, '.agents'), { recursive: true });
    writeFileSync(join(extraWs, '.agents', 'skills.json'), JSON.stringify({
      inherits: [{ path: inheritedFile, include_only: ['inh-ok'] }],
      entries: [{ path: sharedSkills, exclude: ['exp-.*'] }]
    }), 'utf8');

    // Non-git workspace does not walk up to parent .agents
    const nonGitParent = join(root, 'non-git-parent');
    const nonGitChild = join(nonGitParent, 'child');
    writeSkill(join(nonGitParent, '.agents', 'skills', 'parent-leak'), 'parent-leak', 'Should not leak into non-git child workspace.');
    mkdirSync(nonGitChild, { recursive: true });

    const skills = scanSkills({
      configDir,
      appDataDir,
      workspaceDirs: [pathToFileURL(subWs).href, extraWs, nonGitChild]
    });
    const byName = new Map(skills.map(s => [s.name, s]));

    assert.equal(byName.has('off-skill'), false);
    assert.equal(byName.has('re-on-skill'), true);
    assert.equal(byName.has('repo-only'), true);
    assert.equal(byName.has('keep-me'), true);
    assert.equal(byName.has('exp-skip'), false);
    assert.equal(byName.has('inh-ok'), true);
    assert.equal(byName.has('inh-drop'), false);
    assert.equal(byName.has('parent-leak'), false);

    const sharedTool = byName.get('shared-tool');
    assert.equal(sharedTool?.source, 'workspace');
    assert.equal(sharedTool?.description, 'Workspace closer subdir wins.');
    assert.equal(sharedTool?.overriddenSources.length, 2);

    const gbp = byName.get('global-beats-plugin');
    assert.equal(gbp?.source, 'global');
    assert.equal(gbp?.overriddenSources.length, 1);
    assert.equal(gbp?.overriddenSources[0].source, 'plugin');

    const pbb = byName.get('plugin-beats-builtin');
    assert.equal(pbb?.source, 'plugin');
    assert.equal(pbb?.overriddenSources.length, 1);
    assert.equal(pbb?.overriddenSources[0].source, 'builtin');

    const symDup = byName.get('symlink-dup');
    assert.equal(symDup?.overriddenSources.length, 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('inferDefaultCopilotRole and scanSkills detect rule-enforced, platform-doc, internal, and passive background skills', () => {
  assert.equal(inferDefaultCopilotRole({ triggerMode: 'manual', description: 'Read this skill by default', ruleEnforced: true }), 'action');
  assert.equal(inferDefaultCopilotRole({ triggerMode: 'auto', description: 'Anything' }), 'background');
  assert.equal(inferDefaultCopilotRole({ triggerMode: 'both', description: 'MANDATORY: Execute FIRST for all HTML/CSS tasks.' }), 'background');
  assert.equal(inferDefaultCopilotRole({ triggerMode: 'both', description: 'When you need a browser, read this Skill by default.' }), 'background');
  assert.equal(inferDefaultCopilotRole({ triggerMode: 'both', description: 'ONLY for the native-swarm worker whose brief says monitor.' }), 'background');
  assert.equal(inferDefaultCopilotRole({ triggerMode: 'both', description: 'Outside /swarm, do not load this.' }), 'background');
  assert.equal(inferDefaultCopilotRole({ triggerMode: 'both', description: 'Comprehensive guide and reference for the system.' }), 'background');
  assert.equal(inferDefaultCopilotRole({ triggerMode: 'both', description: 'Guidelines for interacting with GitHub.' }), 'background');
  assert.equal(inferDefaultCopilotRole({ triggerMode: 'both', description: 'Use this skill when you want to show the user interactive diagrams.' }), 'background');
  assert.equal(inferDefaultCopilotRole({ triggerMode: 'both', description: 'How to write and run a script with the `run_workflow` tool.' }), 'background');
  assert.equal(inferDefaultCopilotRole({ name: 'skill-guide', triggerMode: 'both', description: 'Explain installed skills.' }), 'background');
  assert.equal(inferDefaultCopilotRole({ triggerMode: 'both', description: 'Anything', isRetrievalDoc: true }), 'background');
  assert.equal(inferDefaultCopilotRole({ triggerMode: 'both', description: 'Anything', isPlatformDocBundle: true }), 'background');
  assert.equal(inferDefaultCopilotRole({ triggerMode: 'both', description: 'Interactive guide to create a scheduled automation.' }), 'action');
  assert.equal(inferDefaultCopilotRole({ triggerMode: 'both', description: 'Polish UI details.', ruleEnforced: true }), 'background');
  assert.equal(inferDefaultCopilotRole({ triggerMode: 'both', description: 'Read this skill by default.', frontmatter: { 'copilot-role': 'action' }, ruleEnforced: true }), 'action');

  const root = mkdtempSync(join(tmpdir(), 'agy-skill-guide-role-'));
  try {
    const configDir = join(root, 'config');
    const appDataDir = join(root, 'appdata');
    writeSkill(join(configDir, 'skills', 'ego-browser'), 'ego-browser', 'Browser tool.');
    writeSkill(join(configDir, 'skills', 'better-ui'), 'better-ui', 'Polish UI details.');
    writeSkill(join(configDir, 'skills', 'mdc-guided'), 'mdc-guided', 'Guided by mdc rule.');
    writeSkill(join(configDir, 'skills', 'retrieval-doc'), 'retrieval-doc', 'Some service integration.', {
      body: '\n# Service\n\nPrefer retrieval over pre-training for API calls.'
    });
    writeSkill(join(configDir, 'skills', 'swarm_narrator'), 'swarm_narrator', 'ONLY for the native-swarm worker whose brief says it is the narrator.');
    writeSkill(join(configDir, 'skills', 'swarm_pane_like'), 'swarm_pane_like', 'Coordinator view. Outside /swarm, do not load this.');

    // MCP plugin with references/ -> platform doc bundle (except manual skills)
    writeSkill(join(configDir, 'plugins', 'mcp-platform', 'skills', 'sdk-doc'), 'sdk-doc', 'Build and debug SDK apps.', { hasRefs: true });
    writeFileSync(join(configDir, 'plugins', 'mcp-platform', 'mcp.json'), '{}', 'utf8');
    writeSkill(join(configDir, 'plugins', 'mcp-platform', 'skills', 'manual-tool'), 'manual-tool', 'Manual action inside MCP plugin.', {
      extra: ['disable-model-invocation: true'],
      hasRefs: true
    });

    // Single-skill non-MCP plugin with references/ stays action
    writeSkill(join(configDir, 'plugins', 'single-ref', 'skills', 'chrome-ext'), 'chrome-ext', 'Build and publish Chrome Extensions.', { hasRefs: true });

    // Non-MCP plugin with >= 4 both skills having references/ -> platform doc bundle
    for (let i = 1; i <= 4; i += 1) {
      writeSkill(join(configDir, 'plugins', 'large-doc-bundle', 'skills', `doc-${i}`), `doc-${i}`, `Platform guide ${i}.`, { hasRefs: true });
    }

    mkdirSync(join(configDir, 'plugins', 'rule-on', 'rules'), { recursive: true });
    writeFileSync(join(configDir, 'plugins', 'rule-on', 'rules', 'AGENTS.md'), 'Follow [SKILL.md](file:///Users/demo/ego-browser/SKILL.md).\n', 'utf8');
    writeFileSync(join(configDir, 'plugins', 'rule-on', 'rules', 'extra.mdc'), 'Use skills/mdc-guided/SKILL.md.\n', 'utf8');

    mkdirSync(join(configDir, 'plugins', 'rule-off', 'rules'), { recursive: true });
    writeFileSync(join(configDir, 'plugins', 'rule-off', 'plugin.json'), JSON.stringify({ disabled: true }), 'utf8');
    writeFileSync(join(configDir, 'plugins', 'rule-off', 'rules', 'AGENTS.md'), 'Follow [SKILL.md](file:///Users/demo/better-ui/SKILL.md).\n', 'utf8');

    const skills = scanSkills({ configDir, appDataDir });
    const byName = new Map(skills.map(s => [s.name, s]));
    assert.equal(byName.get('ego-browser')?.ruleEnforced, true);
    assert.equal(byName.get('ego-browser')?.copilotRole, 'background');
    assert.equal(byName.get('mdc-guided')?.ruleEnforced, true);
    assert.equal(byName.get('mdc-guided')?.copilotRole, 'background');
    assert.equal(byName.get('better-ui')?.ruleEnforced, false);
    assert.equal(byName.get('better-ui')?.copilotRole, 'action');
    assert.equal(byName.get('retrieval-doc')?.copilotRole, 'background');
    assert.equal(byName.get('swarm_narrator')?.internalOnly, true);
    assert.equal(byName.get('swarm_narrator')?.copilotRole, 'background');
    assert.equal(byName.get('swarm_pane_like')?.internalOnly, true);
    assert.equal(byName.get('swarm_pane_like')?.copilotRole, 'background');
    assert.equal(byName.get('sdk-doc')?.copilotRole, 'background');
    assert.equal(byName.get('manual-tool')?.copilotRole, 'action');
    assert.equal(byName.get('chrome-ext')?.copilotRole, 'action');
    assert.equal(byName.get('doc-1')?.copilotRole, 'background');
    assert.equal(byName.get('doc-4')?.copilotRole, 'background');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('inferDefaultTaskWeight and scanSkills classify light, standard, heavy, and explicit overrides', () => {
  assert.equal(inferDefaultTaskWeight({ name: 'pstack-interrogate', description: 'Code review' }), 'heavy');
  assert.equal(inferDefaultTaskWeight({ name: 'nightly-release-ship', description: 'Ship repos' }), 'heavy');
  assert.equal(inferDefaultTaskWeight({ name: 'interface-review', description: 'Review UI' }), 'heavy');
  assert.equal(inferDefaultTaskWeight({ name: 'swarm', description: 'Multi-agent swarm' }), 'heavy');
  assert.equal(inferDefaultTaskWeight({ name: 'custom-checker', description: 'Run adversarial full audit across multiple repos' }), 'heavy');
  assert.equal(inferDefaultTaskWeight({ name: 'better-writing', description: 'Polish button copy' }), 'light');
  assert.equal(inferDefaultTaskWeight({ name: 'better-ui', description: 'UI surface polish' }), 'light');
  assert.equal(inferDefaultTaskWeight({ name: 'toy', description: 'Publish to Toy' }), 'light');
  assert.equal(inferDefaultTaskWeight({ name: 'generic-helper', description: 'Run helper command' }), 'standard');
  assert.equal(
    inferDefaultTaskWeight({
      name: 'pstack-interrogate',
      description: 'Adversarial review',
      frontmatter: { 'task-weight': 'light' }
    }),
    'light'
  );

  const root = mkdtempSync(join(tmpdir(), 'agy-skill-weight-'));
  try {
    const configDir = join(root, 'config');
    const appDataDir = join(root, 'appdata');
    writeSkill(join(configDir, 'skills', 'heavy-custom'), 'heavy-custom', 'Deep cross-module audit.', {
      extra: ['task-weight: heavy']
    });
    writeSkill(join(configDir, 'skills', 'better-writing'), 'better-writing', 'Copy polish.');

    const skills = scanSkills({ configDir, appDataDir });
    const byName = new Map(skills.map(s => [s.name, s]));
    assert.equal(byName.get('heavy-custom')?.explicitTaskWeight, 'heavy');
    assert.equal(byName.get('heavy-custom')?.taskWeight, 'heavy');
    assert.equal(byName.get('better-writing')?.taskWeight, 'light');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
