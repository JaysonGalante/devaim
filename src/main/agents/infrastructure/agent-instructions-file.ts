import { writeFileAtomically } from '../../shared/infrastructure/json-file.ts';
import type { AgentInstructionsFile } from '../application/ports.ts';

export function createAgentInstructionsFile(filePath: () => string): AgentInstructionsFile {
  return {
    write(lines) {
      if (lines.length === 0) return null;
      writeFileAtomically(filePath(), `# Preferences of the devaim user\n\n${lines.join('\n')}\n`);
      return filePath();
    },
  };
}
