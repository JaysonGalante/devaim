import { UserFacingError } from '#shared/errors.ts';

export type PromptFileSource = { directory: string; kind: 'worktree' } | { directory: string; kind: 'commit'; commit: string };

// Only repository-relative paths can reach the filesystem or the Git object reader.
export function checkPromptPath(file: string): string {
  const parts = file.split('/');
  if (
    file.includes('\0') ||
    file.includes('\\') ||
    file.includes(':') ||
    parts.some((part) => part === '' || part === '.' || part === '..' || ['.git', '.devaim'].includes(part.toLowerCase()))
  ) {
    throw new UserFacingError('errors.quickPrompts.fileOutsideContext');
  }
  return file;
}

export function isPromptPath(file: string): boolean {
  try {
    checkPromptPath(file);
    return true;
  } catch {
    return false;
  }
}
