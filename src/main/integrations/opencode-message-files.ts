import fs from 'node:fs/promises';
import path from 'node:path';
import type { MessageFile } from '#main/conversations/domain/agent-message.ts';
import { UserFacingError } from '#shared/errors.ts';
import { MAX_MESSAGE_FILES_BYTES } from '#shared/message-files.ts';

// Refuses the files that would end the agent, as they are too large together, and those that are not in the project.
export async function checkMessageFiles(files: readonly MessageFile[], directory: string): Promise<void> {
  const sizes = await Promise.all(files.map((file) => measureFile(file, directory)));
  const total = sizes.reduce((sum, size) => sum + size, 0);
  if (total > MAX_MESSAGE_FILES_BYTES) throw new UserFacingError('errors.agents.filesTooLarge');
}

async function measureFile(file: MessageFile, directory: string): Promise<number> {
  if (file.kind === 'upload') return Buffer.byteLength(file.content, 'base64');
  const [project, realPath] = await Promise.all([fs.realpath(directory), findRealPath(path.join(directory, file.path))]);
  // A link of the repository can lead anywhere, and the content would go to the model.
  const place = path.relative(project, realPath);
  if (place === '..' || place.startsWith(`..${path.sep}`) || path.isAbsolute(place)) throw new Error(`${file.path} is not in the project.`);
  const stats = await fs.stat(realPath);
  // The agent gets the names in a folder, not the content.
  return stats.isDirectory() ? 0 : stats.size;
}

async function findRealPath(filePath: string): Promise<string> {
  try {
    return await fs.realpath(filePath);
  } catch {
    throw new UserFacingError('errors.agents.fileUnreadable', { file: path.basename(filePath) });
  }
}
