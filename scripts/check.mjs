import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { buildInjectedSource } from '../lib/cdp-host.mjs';

const ROOT_DIR = dirname(dirname(fileURLToPath(import.meta.url)));

function collectMatchingFiles(relDir, extensions) {
  const absDir = join(ROOT_DIR, relDir);
  return readdirSync(absDir, { withFileTypes: true })
    .filter(entry => entry.isFile() && extensions.some(ext => entry.name.endsWith(ext)))
    .map(entry => join(absDir, entry.name))
    .sort();
}

const filesToCheck = [
  ...collectMatchingFiles('sidecars/kit', ['.mjs']),
  ...collectMatchingFiles('scripts', ['.mjs']),
  ...collectMatchingFiles('lib', ['.mjs', '.js']),
  ...collectMatchingFiles('tests', ['.mjs'])
];

for (const filePath of filesToCheck) {
  const res = spawnSync(process.execPath, ['--check', filePath], { encoding: 'utf8' });
  if (res.status !== 0) {
    console.error(`[check] syntax error in ${relative(ROOT_DIR, filePath)}:\n${res.stderr || res.stdout}`);
    process.exit(res.status || 1);
  }
}

const { source, bundleHash } = buildInjectedSource();
new vm.Script(source, { filename: 'agy-kit-injected-bundle.js' });

const leftoverEsm = source.match(/^[ \t]*(?:import|export)\s+.*/gm);
if (leftoverEsm) {
  console.error(`[check] leftover ESM import/export in injected bundle (${bundleHash}):\n${leftoverEsm.join('\n')}`);
  process.exit(1);
}

const ptyHelperPath = join(ROOT_DIR, 'scripts', 'pty-helper.py');
let pyCheckSummary = 'python3 unavailable (skipped syntax check)';
const pyRes = spawnSync(
  'python3',
  ['-c', 'import sys; compile(open(sys.argv[1], "rb").read(), sys.argv[1], "exec")', ptyHelperPath],
  { encoding: 'utf8' }
);
if (pyRes.error?.code === 'ENOENT') {
  console.warn(`[check] warning: python3 not found; skipped syntax check for ${relative(ROOT_DIR, ptyHelperPath)}`);
} else if (pyRes.error) {
  console.error(`[check] failed to run python3 syntax check for ${relative(ROOT_DIR, ptyHelperPath)}:\n${pyRes.error.message}`);
  process.exit(1);
} else if (pyRes.status !== 0) {
  console.error(`[check] syntax error in ${relative(ROOT_DIR, ptyHelperPath)}:\n${pyRes.stderr || pyRes.stdout}`);
  process.exit(pyRes.status || 1);
} else {
  pyCheckSummary = 'pty-helper.py syntax ok';
}

console.log(`[check] ok (${filesToCheck.length} files syntax-checked, ${pyCheckSummary}, injected bundle ${bundleHash} compiled cleanly)`);
