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

console.log(`[check] ok (${filesToCheck.length} files syntax-checked, injected bundle ${bundleHash} compiled cleanly)`);
