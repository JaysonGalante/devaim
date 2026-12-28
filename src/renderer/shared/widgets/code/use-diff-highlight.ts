import { type Ref, computed } from 'vue';
import type { DiffLine } from '#shared/diff-lines.ts';
import { placeTokens, readDiffSides } from '#shared/diff-sides.ts';
import type { HighlightedLine } from './code-highlighter.ts';
import { useCodeHighlighter } from './use-code-highlighter.ts';

export interface DiffHighlight {
  // The language of the file, such as "TypeScript". Null when devaim knows none.
  readonly languageName: Readonly<Ref<string | null>>;
  // The tokens of each line shown, by its index. A line without tokens shows as plain text.
  readonly tokens: Readonly<Ref<ReadonlyArray<HighlightedLine | undefined>>>;
}

// The colors of the lines shown of a diff. wholeFile is the same diff with every line of the file: only the whole file tells the
// colors, before and after the change, as a hunk does not say what is above it.
export function useDiffHighlight(
  path: () => string | undefined,
  wholeFile: () => string | null | undefined,
  lines: () => readonly DiffLine[],
): DiffHighlight {
  const { languageName, highlight } = useCodeHighlighter(path);
  const highlighted = computed(() => {
    const diff = wholeFile();
    if (!highlight.value || !diff) return null;
    const { before, after } = readDiffSides(diff);
    return { before: highlight.value(before), after: highlight.value(after) };
  });
  return { languageName, tokens: computed(() => (highlighted.value ? placeTokens(lines(), highlighted.value) : [])) };
}
