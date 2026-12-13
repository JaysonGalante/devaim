import type { ProjectFolder } from '#shared/contract';
import { generateNumber } from './sequence.ts';

export function generateProjectFolder(overrides: Partial<ProjectFolder> = {}): ProjectFolder {
  const number = generateNumber();
  return {
    id: `folder-${number}`,
    name: `Folder ${number}`,
    parentId: null,
    createdAt: '2026-12-13T10:00:00.000Z',
    ...overrides,
  };
}
