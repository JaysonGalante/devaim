import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const HOOK_NAMES = ['pre-push'];
const DEVAIM_HOOK_MARKER = 'devaim:';

let gitDirectory;
try {
  gitDirectory = execFileSync('git', ['rev-parse', '--git-common-dir'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
} catch {
  process.exit(0);
}

const hooksDirectory = path.resolve(gitDirectory, 'hooks');
fs.mkdirSync(hooksDirectory, { recursive: true });
for (const hookName of HOOK_NAMES) {
  const target = path.join(hooksDirectory, hookName);
  if (fs.existsSync(target) && !fs.readFileSync(target, 'utf8').includes(DEVAIM_HOOK_MARKER)) {
    console.warn(`devaim: ${target} already exists, so the devaim ${hookName} hook is not installed.`);
    continue;
  }
  fs.copyFileSync(path.join('.githooks', hookName), target);
  fs.chmodSync(target, 0o755);
}
