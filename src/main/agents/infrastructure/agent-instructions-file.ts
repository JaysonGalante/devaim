import crypto from 'node:crypto';
import path from 'node:path';
import { writeFileAtomically } from '#main/shared/infrastructure/json-file.ts';
import type { AgentInstructionsFile } from '../application/ports.ts';

export function createAgentInstructionsFile(filePath: () => string): AgentInstructionsFile {
  return {
    write(lines, scope) {
      if (lines.length === 0) return null;
      const targetPath = resolveScopedPath(filePath(), scope);
      writeFileAtomically(targetPath, `# Preferences of the devaim user\n\n${lines.join('\n')}\n`);
      return targetPath;
    },
  };
}

function resolveScopedPath(basePath: string, scope?: string): string {
  if (!scope) return basePath;
  const parsed = path.parse(basePath);
  const suffix = crypto.createHash('sha256').update(scope).digest('hex').slice(0, 12);
  return path.join(parsed.dir, `${parsed.name}-${suffix}${parsed.ext}`);
}
