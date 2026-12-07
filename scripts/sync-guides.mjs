#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { createGuideStore } from '../lib/guide-store.mjs';
import { createSkillPredictor } from '../lib/predictor.mjs';
import { normalizeWorkspaceDirs, scanSkills } from '../lib/scanner.mjs';

function parseArgs(argv) {
  const args = argv.slice(2);
  const cmd = args[0] || 'status';
  const flags = {
    includeDisabled: false,
    includeBackground: false,
    limit: 6,
    maxBatches: 20,
    workspaceDirs: [],
    file: ''
  };
  for (let i = 1; i < args.length; i += 1) {
    const a = args[i];
    if (a === '--include-disabled') {
      flags.includeDisabled = true;
    } else if (a === '--include-background') {
      flags.includeBackground = true;
    } else if (a === '--limit' && args[i + 1]) {
      const n = Number(args[i + 1]);
      if (Number.isFinite(n) && n > 0) flags.limit = Math.floor(n);
      i += 1;
    } else if (a === '--max-batches' && args[i + 1]) {
      const n = Number(args[i + 1]);
      if (Number.isFinite(n) && n > 0) flags.maxBatches = Math.floor(n);
      i += 1;
    } else if (a === '--workspace' && args[i + 1]) {
      flags.workspaceDirs.push(args[i + 1]);
      i += 1;
    } else if (!a.startsWith('--') && !flags.file) {
      flags.file = a;
    }
  }
  return { cmd, flags };
}

function readAllStdin() {
  return readFileSync(0, 'utf8');
}

const { cmd, flags } = parseArgs(process.argv);
const store = createGuideStore();
const normalizedWorkspaces = normalizeWorkspaceDirs('', flags.workspaceDirs);

if (cmd === 'status') {
  const skills = scanSkills({
    workspaceDirs: flags.workspaceDirs,
    includeDisabled: flags.includeDisabled
  });
  const merged = store.mergeWithSkills(skills);
  const items = flags.includeDisabled ? merged.items : merged.items.filter(it => it.enabled);
  const summary = items.map(it => ({
    id: it.id,
    name: it.name,
    title: it.displayTitle,
    category: it.displayCategory,
    source: it.source,
    pluginName: it.pluginName,
    workspaceName: it.workspaceName || '',
    enabled: it.enabled,
    triggerMode: it.triggerMode,
    copilotRole: it.copilotRole,
    slashCommand: it.slashCommand,
    guideStatus: it.guideStatus,
    overriddenCount: it.overriddenSources?.length || 0,
    summary: it.displaySummary,
    whenToUse: it.displayWhenToUse,
    prompts: it.displayPrompts,
    distinction: it.displayDistinction,
    filePath: it.filePath
  }));
  process.stdout.write(`${JSON.stringify({
    ok: true,
    guideFilePath: store.filePath,
    workspaces: normalizedWorkspaces,
    stats: merged.stats,
    categories: merged.categories,
    items: summary
  }, null, 2)}\n`);
} else if (cmd === 'list-pending') {
  const skills = scanSkills({
    workspaceDirs: flags.workspaceDirs,
    includeDisabled: flags.includeDisabled
  });
  const merged = store.mergeWithSkills(skills);
  const pendingAll = merged.items.filter(it => {
    if (!flags.includeDisabled && !it.enabled) return false;
    if (!flags.includeBackground && (it.triggerMode === 'auto' || it.copilotRole === 'background')) return false;
    return it.guideStatus !== 'fresh';
  });
  const pending = pendingAll.slice(0, flags.limit).map(it => ({
    id: it.id,
    name: it.name,
    source: it.source,
    pluginName: it.pluginName,
    enabled: it.enabled,
    triggerMode: it.triggerMode,
    copilotRole: it.copilotRole,
    slashCommand: it.slashCommand,
    hash: it.contentHash,
    filePath: it.filePath,
    description: it.description,
    headings: it.headings,
    guideStatus: it.guideStatus
  }));
  process.stdout.write(`${JSON.stringify({
    ok: true,
    totalPending: pendingAll.length,
    returned: pending.length,
    items: pending
  }, null, 2)}\n`);
} else if (cmd === 'apply') {
  const rawInput = flags.file ? readFileSync(flags.file, 'utf8') : readAllStdin();
  let parsed;
  try {
    parsed = JSON.parse(rawInput);
  } catch (err) {
    console.error(`Invalid JSON input: ${err.message}`);
    process.exit(1);
  }
  const payload = parsed?.guides && typeof parsed.guides === 'object' && !Array.isArray(parsed.guides)
    ? parsed.guides
    : parsed;
  const res = store.upsertMany(payload);
  process.stdout.write(`${JSON.stringify({
    ok: true,
    guideFilePath: store.filePath,
    ...res
  }, null, 2)}\n`);
} else if (cmd === 'translate') {
  const predictor = createSkillPredictor();
  const skills = scanSkills({
    workspaceDirs: flags.workspaceDirs,
    includeDisabled: flags.includeDisabled
  });
  let totalGenerated = 0;
  let batches = 0;
  let lastResult = { generatedCount: 0, remainingPending: 0, channel: '', model: '' };

  for (let i = 0; i < flags.maxBatches; i += 1) {
    const merged = store.mergeWithSkills(skills);
    const pendingSkills = merged.items.filter(it => {
      if (!it.enabled) return false;
      if (!flags.includeBackground && (it.triggerMode === 'auto' || it.copilotRole === 'background')) return false;
      return it.guideStatus !== 'fresh';
    });
    if (pendingSkills.length === 0) {
      lastResult = { ...lastResult, remainingPending: 0 };
      break;
    }
    batches += 1;
    const res = await predictor.generateGuides({
      pendingSkills,
      guideStore: store,
      limit: flags.limit
    });
    totalGenerated += res.generatedCount;
    lastResult = res;
    process.stderr.write(`[batch ${batches}] +${res.generatedCount}, remaining ${res.remainingPending}\n`);
    if (res.remainingPending === 0 || res.generatedCount === 0) {
      break;
    }
  }

  const finalMerged = store.mergeWithSkills(skills);
  process.stdout.write(`${JSON.stringify({
    ok: true,
    guideFilePath: store.filePath,
    batches,
    totalGenerated,
    channel: lastResult.channel,
    model: lastResult.model,
    stats: finalMerged.stats
  }, null, 2)}\n`);
} else {
  console.error(`Unknown command: ${cmd}. Use: status | list-pending | apply | translate`);
  process.exit(1);
}
