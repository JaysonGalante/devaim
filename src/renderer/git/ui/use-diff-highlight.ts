import { type Ref, computed } from 'vue';
import { type HighlightedLine, useCodeHighlighter } from '#renderer/shared/widgets/index.ts';
import type { DiffOfFile } from '#shared/contract';
import type { DiffLine } from '../domain/diff-lines.ts';
import { placeTokens, readDiffSides } from '../domain/diff-sides.ts';

export interface DiffHighlight {
  // The language of the file, such as "TypeScript". Null when devaim knows none.
  readonly languageName: Readonly<Ref<string | null>>;
  // The tokens of each line shown, by its index. A line without tokens shows as plain text.
  readonly tokens: Readonly<Ref<ReadonlyArray<HighlightedLine | undefined>>>;
}

// The colors of the diff of a file. The whole file tells them, before and after the change: a hunk does not say what is above it.
export function useDiffHighlight(
  path: () => string | undefined,
  diff: () => DiffOfFile | undefined,
  lines: () => readonly DiffLine[],
): DiffHighlight {
  const { languageName, highlight } = useCodeHighlighter(path);
  const highlighted = computed(() => {
    const wholeFile = diff()?.wholeFile;
    if (!highlight.value || !wholeFile) return null;
    const { before, after } = readDiffSides(wholeFile);
    return { before: highlight.value(before), after: highlight.value(after) };
  });
  return { languageName, tokens: computed(() => (highlighted.value ? placeTokens(lines(), highlighted.value) : [])) };
}
