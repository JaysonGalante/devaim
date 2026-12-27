import { describeForLog } from '#shared/describe-for-log.ts';
import { type LogLevel, buildLogLines, removeControlCharacters } from '../domain/log-lines.ts';
import type { SecretRemover } from '../domain/remove-secrets.ts';
import type { LogFile } from './ports.ts';

// An error can hold all that a command said, which can be megabytes.
const MAX_ENTRY_LENGTH = 8_000;
// A secret cut in two has no shape any more: more is read than what is kept.
const MAX_READ_LENGTH = 8 * MAX_ENTRY_LENGTH;

export interface Log {
  write(level: LogLevel, ...parts: unknown[]): void;
}

// Writes at once, so that the reason of a crash is in the file before devaim stops.
export function createLog({ file, secrets, now }: { file: LogFile; secrets: Pick<SecretRemover, 'remove'>; now: () => Date }): Log {
  return {
    write(level, ...parts) {
      try {
        file.append(buildLogLines({ time: now(), level, text: describeEntry(secrets, parts) }));
      } catch {
        // A log that cannot be written never stops devaim, and there is no other place to say so.
      }
    },
  };
}

function describeEntry(secrets: Pick<SecretRemover, 'remove'>, parts: unknown[]): string {
  const text = secrets.remove(removeControlCharacters(parts.map(describeForLog).join(' ').slice(0, MAX_READ_LENGTH)));
  return text.length > MAX_ENTRY_LENGTH ? `${text.slice(0, MAX_ENTRY_LENGTH)}…` : text;
}
