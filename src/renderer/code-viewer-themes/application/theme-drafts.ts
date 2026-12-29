import { defineStore } from 'pinia';
import { computed, shallowRef } from 'vue';
import type { CodeViewerTheme } from '#shared/contract';
import { isSamePalette } from '#shared/code-viewer-themes/palette.ts';

// The themes that the user changed and did not save, by id. They stay while the user looks at other themes and at other screens, until
// devaim closes.
export const useThemeDrafts = defineStore('codeViewerThemeDrafts', () => {
  const drafts = shallowRef<ReadonlyMap<string, CodeViewerTheme>>(new Map());

  function forget(themeId: string): void {
    drafts.value = new Map([...drafts.value].filter(([id]) => id !== themeId));
  }

  return {
    ids: computed((): ReadonlySet<string> => new Set(drafts.value.keys())),
    find: (themeId: string) => drafts.value.get(themeId),
    // A draft with the colors that are saved is no draft any more. Null while a save runs: what is saved is not known yet.
    keep: (draft: CodeViewerTheme, saved: CodeViewerTheme | null) => {
      if (saved && isSamePalette(draft.palette, saved.palette)) forget(draft.id);
      else drafts.value = new Map([...drafts.value, [draft.id, draft]]);
    },
    forget,
  };
});
