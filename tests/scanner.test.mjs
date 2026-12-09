import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inferDefaultCopilotRole, inferDefaultTaskWeight, inferTriggerMode, normalizeWorkspaceDirs, parseSkillFrontmatter, scanSkills } from '../lib/scanner.mjs';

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
    mkdirSync(join(configDir, 'skills', 'better-ui'), { recursive: true });
    writeFileSync(join(configDir, 'skills', 'better-ui', 'SKILL.md'), `---
name: better-ui
description: Polish UI details.
---
## Overview
`, 'utf8');

    // Global symlinked skill
    mkdirSync(externalDir, { recursive: true });
    writeFileSync(join(externalDir, 'SKILL.md'), `---
name: ego-browser
description: Browser automation skill.
---
## Steps
`, 'utf8');
    symlinkSync(externalDir, join(configDir, 'skills', 'ego-browser'));

    // Enabled plugin skill
    mkdirSync(join(configDir, 'plugins', 'p-on', 'skills', 'foo-skill'), { recursive: true });
    writeFileSync(join(configDir, 'plugins', 'p-on', 'plugin.json'), JSON.stringify({ name: 'p-on', displayName: 'Plugin On' }), 'utf8');
    writeFileSync(join(configDir, 'plugins', 'p-on', 'skills', 'foo-skill', 'SKILL.md'), `---
name: foo-skill
description: Enabled plugin skill.
disable-model-invocation: true
---
`, 'utf8');

    // Disabled plugin skill
    mkdirSync(join(configDir, 'plugins', 'p-off', 'skills', 'bar-skill'), { recursive: true });
    writeFileSync(join(configDir, 'plugins', 'p-off', 'skills', 'bar-skill', 'SKILL.md'), `---
name: bar-skill
description: Disabled plugin skill.
---
`, 'utf8');

    writeFileSync(join(configDir, 'config.json'), JSON.stringify({
      plugins: {
        'p-on': { enabled: true },
        'p-off': { enabled: false }
      }
    }), 'utf8');

    // Built-in skill
    mkdirSync(join(appDataDir, 'builtin', 'skills', 'automation'), { recursive: true });
    writeFileSync(join(appDataDir, 'builtin', 'skills', 'automation', 'SKILL.md'), `---
name: automation
description: Schedule tasks.
disable-slash-command: true
---
`, 'utf8');

    // Workspace skill
    mkdirSync(join(wsDir, '.agents', 'skills', 'local-flow'), { recursive: true });
    writeFileSync(join(wsDir, '.agents', 'skills', 'local-flow', 'SKILL.md'), `---
name: local-flow
description: Local workspace workflow.
---
`, 'utf8');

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
    mkdirSync(join(subWs, '.agents', 'skills', 'shared-tool'), { recursive: true });
    writeFileSync(join(subWs, '.agents', 'skills', 'shared-tool', 'SKILL.md'), `---
name: shared-tool
description: Workspace closer subdir wins.
---
`, 'utf8');

    mkdirSync(join(repoRoot, '.agents', 'skills', 'shared-tool'), { recursive: true });
    writeFileSync(join(repoRoot, '.agents', 'skills', 'shared-tool', 'SKILL.md'), `---
name: shared-tool
description: Repo root overridden by subWs.
---
`, 'utf8');

    mkdirSync(join(repoRoot, '.agents', 'skills', 'repo-only'), { recursive: true });
    writeFileSync(join(repoRoot, '.agents', 'skills', 'repo-only', 'SKILL.md'), `---
name: repo-only
description: Discovered via .git ancestor.
---
`, 'utf8');

    // Global skill (both overrides plugin/builtin and loses to workspace)
    mkdirSync(join(configDir, 'skills', 'shared-tool'), { recursive: true });
    writeFileSync(join(configDir, 'skills', 'shared-tool', 'SKILL.md'), `---
name: shared-tool
description: Global overridden by workspace.
---
`, 'utf8');
    mkdirSync(join(configDir, 'skills', 'global-beats-plugin'), { recursive: true });
    writeFileSync(join(configDir, 'skills', 'global-beats-plugin', 'SKILL.md'), `---
name: global-beats-plugin
description: Global wins over plugin.
---
`, 'utf8');

    // Symlinked duplicate pointing to same SKILL.md should be deduped without overriddenSources
    mkdirSync(externalShared, { recursive: true });
    writeFileSync(join(externalShared, 'SKILL.md'), `---
name: symlink-dup
description: Same real file.
---
`, 'utf8');
    symlinkSync(externalShared, join(configDir, 'skills', 'symlink-dup-a'));
    symlinkSync(externalShared, join(configDir, 'skills', 'symlink-dup-b'));

    // Plugins:
    // 1. manifest disabled: true, no config override -> disabled
    mkdirSync(join(configDir, 'plugins', 'manifest-off', 'skills', 'off-skill'), { recursive: true });
    writeFileSync(join(configDir, 'plugins', 'manifest-off', 'plugin.json'), JSON.stringify({ disabled: true }), 'utf8');
    writeFileSync(join(configDir, 'plugins', 'manifest-off', 'skills', 'off-skill', 'SKILL.md'), `---
name: off-skill
description: Off by default.
---
`, 'utf8');

    // 2. manifest disabled: true, config.json enabled: true -> enabled
    mkdirSync(join(configDir, 'plugins', 'manifest-re-enabled', 'skills', 're-on-skill'), { recursive: true });
    writeFileSync(join(configDir, 'plugins', 'manifest-re-enabled', 'plugin.json'), JSON.stringify({ disabled: true }), 'utf8');
    writeFileSync(join(configDir, 'plugins', 'manifest-re-enabled', 'skills', 're-on-skill', 'SKILL.md'), `---
name: re-on-skill
description: Re-enabled by config.json.
---
`, 'utf8');

    // 3. plugin without explicit `enabled` in config.json (installedFrom only) -> stays enabled
    mkdirSync(join(configDir, 'plugins', 'installed-default-on', 'skills', 'global-beats-plugin'), { recursive: true });
    writeFileSync(join(configDir, 'plugins', 'installed-default-on', 'skills', 'global-beats-plugin', 'SKILL.md'), `---
name: global-beats-plugin
description: Plugin overridden by global.
---
`, 'utf8');
    mkdirSync(join(configDir, 'plugins', 'installed-default-on', 'skills', 'plugin-beats-builtin'), { recursive: true });
    writeFileSync(join(configDir, 'plugins', 'installed-default-on', 'skills', 'plugin-beats-builtin', 'SKILL.md'), `---
name: plugin-beats-builtin
description: Plugin wins over builtin.
---
`, 'utf8');

    writeFileSync(join(configDir, 'config.json'), JSON.stringify({
      plugins: {
        'manifest-re-enabled': { enabled: true },
        'installed-default-on': { installedFrom: { id: 'example/plugin' } }
      }
    }), 'utf8');

    // Built-in skill overridden by plugin
    mkdirSync(join(appDataDir, 'builtin', 'skills', 'plugin-beats-builtin'), { recursive: true });
    writeFileSync(join(appDataDir, 'builtin', 'skills', 'plugin-beats-builtin', 'SKILL.md'), `---
name: plugin-beats-builtin
description: Builtin overridden by plugin.
---
`, 'utf8');

    // Declared skills.json with inherits + include_only + exclude
    mkdirSync(join(sharedSkills, 'keep-me'), { recursive: true });
    writeFileSync(join(sharedSkills, 'keep-me', 'SKILL.md'), `---
name: keep-me
description: Kept via skills.json.
---
`, 'utf8');
    mkdirSync(join(sharedSkills, 'exp-skip'), { recursive: true });
    writeFileSync(join(sharedSkills, 'exp-skip', 'SKILL.md'), `---
name: exp-skip
description: Excluded via regex.
---
`, 'utf8');
    mkdirSync(join(root, 'inh-dir', 'inh-ok'), { recursive: true });
    writeFileSync(join(root, 'inh-dir', 'inh-ok', 'SKILL.md'), `---
name: inh-ok
description: Inherited skill.
---
`, 'utf8');
    mkdirSync(join(root, 'inh-dir', 'inh-drop'), { recursive: true });
    writeFileSync(join(root, 'inh-dir', 'inh-drop', 'SKILL.md'), `---
name: inh-drop
description: Dropped by include_only.
---
`, 'utf8');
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
    mkdirSync(join(nonGitParent, '.agents', 'skills', 'parent-leak'), { recursive: true });
    writeFileSync(join(nonGitParent, '.agents', 'skills', 'parent-leak', 'SKILL.md'), `---
name: parent-leak
description: Should not leak into non-git child workspace.
---
`, 'utf8');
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
    mkdirSync(join(configDir, 'skills', 'ego-browser'), { recursive: true });
    writeFileSync(join(configDir, 'skills', 'ego-browser', 'SKILL.md'), `---
name: ego-browser
description: Browser tool.
---
`, 'utf8');
    mkdirSync(join(configDir, 'skills', 'better-ui'), { recursive: true });
    writeFileSync(join(configDir, 'skills', 'better-ui', 'SKILL.md'), `---
name: better-ui
description: Polish UI details.
---
`, 'utf8');
    mkdirSync(join(configDir, 'skills', 'mdc-guided'), { recursive: true });
    writeFileSync(join(configDir, 'skills', 'mdc-guided', 'SKILL.md'), `---
name: mdc-guided
description: Guided by mdc rule.
---
`, 'utf8');
    mkdirSync(join(configDir, 'skills', 'retrieval-doc'), { recursive: true });
    writeFileSync(join(configDir, 'skills', 'retrieval-doc', 'SKILL.md'), `---
name: retrieval-doc
description: Some service integration.
---

# Service

Prefer retrieval over pre-training for API calls.
`, 'utf8');
    mkdirSync(join(configDir, 'skills', 'swarm_narrator'), { recursive: true });
    writeFileSync(join(configDir, 'skills', 'swarm_narrator', 'SKILL.md'), `---
name: swarm_narrator
description: ONLY for the native-swarm worker whose brief says it is the narrator.
---
`, 'utf8');
    mkdirSync(join(configDir, 'skills', 'swarm_pane_like'), { recursive: true });
    writeFileSync(join(configDir, 'skills', 'swarm_pane_like', 'SKILL.md'), `---
name: swarm_pane_like
description: Coordinator view. Outside /swarm, do not load this.
---
`, 'utf8');

    // MCP plugin with references/ -> platform doc bundle (except manual skills)
    mkdirSync(join(configDir, 'plugins', 'mcp-platform', 'skills', 'sdk-doc', 'references'), { recursive: true });
    writeFileSync(join(configDir, 'plugins', 'mcp-platform', 'mcp.json'), '{}', 'utf8');
    writeFileSync(join(configDir, 'plugins', 'mcp-platform', 'skills', 'sdk-doc', 'SKILL.md'), `---
name: sdk-doc
description: Build and debug SDK apps.
---
`, 'utf8');
    mkdirSync(join(configDir, 'plugins', 'mcp-platform', 'skills', 'manual-tool', 'references'), { recursive: true });
    writeFileSync(join(configDir, 'plugins', 'mcp-platform', 'skills', 'manual-tool', 'SKILL.md'), `---
name: manual-tool
disable-model-invocation: true
description: Manual action inside MCP plugin.
---
`, 'utf8');

    // Single-skill non-MCP plugin with references/ stays action
    mkdirSync(join(configDir, 'plugins', 'single-ref', 'skills', 'chrome-ext', 'references'), { recursive: true });
    writeFileSync(join(configDir, 'plugins', 'single-ref', 'skills', 'chrome-ext', 'SKILL.md'), `---
name: chrome-ext
description: Build and publish Chrome Extensions.
---
`, 'utf8');

    // Non-MCP plugin with >= 4 both skills having references/ -> platform doc bundle
    for (let i = 1; i <= 4; i += 1) {
      mkdirSync(join(configDir, 'plugins', 'large-doc-bundle', 'skills', `doc-${i}`, 'references'), { recursive: true });
      writeFileSync(join(configDir, 'plugins', 'large-doc-bundle', 'skills', `doc-${i}`, 'SKILL.md'), `---
name: doc-${i}
description: Platform guide ${i}.
---
`, 'utf8');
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
    mkdirSync(join(configDir, 'skills', 'heavy-custom'), { recursive: true });
    writeFileSync(join(configDir, 'skills', 'heavy-custom', 'SKILL.md'), `---
name: heavy-custom
description: Deep cross-module audit.
task-weight: heavy
---
`, 'utf8');
    mkdirSync(join(configDir, 'skills', 'better-writing'), { recursive: true });
    writeFileSync(join(configDir, 'skills', 'better-writing', 'SKILL.md'), `---
name: better-writing
description: Copy polish.
---
`, 'utf8');

    const skills = scanSkills({ configDir, appDataDir });
    const byName = new Map(skills.map(s => [s.name, s]));
    assert.equal(byName.get('heavy-custom')?.explicitTaskWeight, 'heavy');
    assert.equal(byName.get('heavy-custom')?.taskWeight, 'heavy');
    assert.equal(byName.get('better-writing')?.taskWeight, 'light');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
