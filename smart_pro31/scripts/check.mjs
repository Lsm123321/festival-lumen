import { readdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const files = ['server.mjs'];
for (const directory of ['src', 'tests', 'scripts']) {
  for (const file of await readdir(path.join(root, directory))) {
    if (/\.m?js$/.test(file)) files.push(`${directory}/${file}`);
  }
}
let failed = false;
for (const file of files) {
  const result = spawnSync(process.execPath, ['--check', path.join(root, file)], { encoding: 'utf8' });
  if (result.status !== 0) { console.error(file, result.stderr || result.error); failed = true; }
}
if (failed) process.exitCode = 1;
else console.log(`Syntax OK: ${files.length} JavaScript modules.`);
