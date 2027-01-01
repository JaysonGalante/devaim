import type { ConversationEntry } from '#shared/contract';

// OpenCode can omit the text it was streaming when the app closed. Restore just that answer
// after its question. Later messages can be newer in OpenCode than in the last local snapshot.
export function restoreInterruptedAnswers(saved: ConversationEntry[], recovered: ConversationEntry[]): ConversationEntry[] {
  if (!saved.some(({ kind }) => kind === 'stopped-run')) return recovered;
  if (recovered.length === 0) return saved;
  const interrupted = interruptedAnswers(saved);
  const recoveredIds = new Set(recovered.map(({ id }) => id));
  const entries: ConversationEntry[] = [];
  let answer: ConversationEntry[] = [];
  for (const entry of recovered) {
    if (entry.kind === 'user-message') {
      entries.push(...answer);
      const partial = interrupted.get(entry.id) ?? [];
      answer = partial.filter(({ kind, id }) => kind === 'stopped-run' || !recoveredIds.has(id));
    } else if (entry.kind === 'stopped-run' || entry.kind === 'failed-run') {
      entries.push(...answer.slice(0, -1));
      answer = [];
    }
    entries.push(entry);
  }
  return [...entries, ...answer];
}

function interruptedAnswers(saved: ConversationEntry[]): Map<string, ConversationEntry[]> {
  const interrupted = new Map<string, ConversationEntry[]>();
  let question = -1;
  for (const [index, entry] of saved.entries()) {
    if (entry.kind === 'user-message') question = index;
    if (entry.kind !== 'stopped-run' || question < 0) continue;
    interrupted.set(saved[question]!.id, saved.slice(question + 1, index + 1));
  }
  return interrupted;
}
