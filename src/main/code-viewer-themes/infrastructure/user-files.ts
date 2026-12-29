import fs from 'node:fs';
import { writeFileAtomically } from '#main/shared/infrastructure/json-file.ts';
import { UserFacingError } from '#shared/errors.ts';
import type { UserFiles } from '../application/ports.ts';

// A theme takes about 1 KB. The user can choose any file, such as a video: devaim would stop while it reads it.
const MAX_BYTES = 1024 * 1024;

export function createUserFiles(): UserFiles {
  return {
    read(filePath) {
      const content = tryOn(() => readSmallFile(filePath), 'errors.codeThemes.cannotRead');
      if (content === null) throw new UserFacingError('errors.codeThemes.notATheme');
      try {
        return new TextDecoder('utf-8', { fatal: true }).decode(content);
      } catch {
        throw new UserFacingError('errors.codeThemes.notUtf8');
      }
    },
    write(filePath, content) {
      tryOn(() => writeFileAtomically(filePath, content), 'errors.codeThemes.cannotWrite');
    },
  };
}

// Null for what cannot be a theme, such as a folder, or a pipe, which can give nothing for ever.
function readSmallFile(filePath: string): Buffer | null {
  const file = fs.statSync(filePath);
  return file.isFile() && file.size <= MAX_BYTES ? fs.readFileSync(filePath) : null;
}

// An error of the system is in English, and holds the path, which the log must not have. Its code says what happened, such as EACCES.
function tryOn<Result>(action: () => Result, key: 'errors.codeThemes.cannotRead' | 'errors.codeThemes.cannotWrite'): Result {
  try {
    return action();
  } catch (error) {
    throw new UserFacingError(key, { code: (error as NodeJS.ErrnoException).code ?? '' });
  }
}
