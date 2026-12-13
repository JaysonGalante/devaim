import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const prebuildsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'node_modules', 'node-pty', 'prebuilds');

for (const platformDir of fs.existsSync(prebuildsDir) ? fs.readdirSync(prebuildsDir) : []) {
  const helperPath = path.join(prebuildsDir, platformDir, 'spawn-helper');
  if (fs.existsSync(helperPath)) fs.chmodSync(helperPath, 0o755);
}
