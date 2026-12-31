import path from 'node:path';
import { buildFeaturePlanInstructions } from '#main/projects/domain/project-brief.ts';
import { writeFileAtomically } from '#main/shared/infrastructure/json-file.ts';
import type { Project } from '#shared/contract';
import type { AgentInstructionsFile, FeaturePlanInstructionsFile } from '../application/ports.ts';

export function createAgentInstructionsFile(filePath: () => string): AgentInstructionsFile {
  return { write };

  function write(lines: string[]): string | null {
    return lines.length === 0 ? null : writeInstructions(filePath(), 'Preferences of the devaim user', lines);
  }
}

// Keep generated instructions in app data so opening a conversation never has to write into its worktree.
export function createFeaturePlanInstructionsFile(directory: () => string): FeaturePlanInstructionsFile {
  return { write };

  function write(project: Project): string {
    const targetPath = path.join(directory(), `${encodeURIComponent(project.id)}.md`);
    return writeInstructions(targetPath, 'Feature plan approval in devaim', [
      'Use this approval workflow even if an older project brief asks for approval in chat.',
      ...buildFeaturePlanInstructions(project),
    ]);
  }
}

function writeInstructions(targetPath: string, title: string, lines: string[]): string {
  writeFileAtomically(targetPath, [`# ${title}`, '', ...lines, ''].join('\n'));
  return targetPath;
}
