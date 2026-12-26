import type { MoveProjectResult } from '#shared/contract';
import { type Text, joinTexts } from '#shared/i18n/text.ts';

// Why devaim kept the old folder of a project that moved, or the folders of its other branches. Null when it kept none,
// or as the user asked.
export function describeKeptFolders({
  cleanup,
  keptExtraReasons = [],
}: Pick<MoveProjectResult, 'cleanup' | 'keptExtraReasons'>): Text | null {
  const reasons = [cleanup.reason, ...keptExtraReasons].filter((reason) => reason !== null);
  return reasons.length > 0 ? joinTexts(reasons, ' ') : null;
}
