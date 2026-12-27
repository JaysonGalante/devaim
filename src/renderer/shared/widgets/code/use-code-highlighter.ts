import { type Ref, computed, shallowRef, watch } from 'vue';
import { type CodeHighlighter, createCodeHighlighter } from './code-highlighter.ts';
import { findCodeLanguage } from './code-language.ts';

export interface CodeHighlighting {
  // The name of the language of the file, such as "TypeScript". Null when devaim knows none.
  readonly languageName: Readonly<Ref<string | null>>;
  // Null until the grammar of the language is loaded, and for a file whose language devaim does not know.
  readonly highlight: Readonly<Ref<CodeHighlighter | null>>;
}

// What highlights the code of a file, whose language its path tells. The grammar of a language is loaded once, with the first
// file in it: from then on, a file has its colors from its first drawing.
export function useCodeHighlighter(path: () => string | undefined): CodeHighlighting {
  const language = computed(() => {
    const filePath = path();
    return filePath === undefined ? null : findCodeLanguage(filePath);
  });
  const highlight = shallowRef<CodeHighlighter | null>(null);

  watch(
    language,
    async (current) => {
      highlight.value = current?.support ? createCodeHighlighter(current.support) : null;
      if (!current || current.support) return;
      const support = await current.load();
      if (language.value === current) highlight.value = createCodeHighlighter(support);
    },
    { immediate: true },
  );

  return { languageName: computed(() => language.value?.name ?? null), highlight };
}
