import { useMutation, useQueryClient } from '@tanstack/vue-query';
import { type Ref, computed, inject, shallowRef } from 'vue';
import type { CodeViewerTheme } from '#shared/contract';
import { type TranslatableText, text } from '#shared/i18n/text.ts';
import { CODE_VIEWER_THEME_GATEWAY } from './ports.ts';
import { importTheme } from './queries.ts';

export interface ThemeFiles {
  // While a dialog of the system is open, or devaim reads or writes the file.
  readonly isBusy: Readonly<Ref<boolean>>;
  // Why the last import or export failed, until the next one, and how many failed.
  readonly error: Readonly<Ref<Error | null>>;
  readonly failures: Readonly<Ref<number>>;
  // What the last one did, until the next one. It says the name of its theme, as the user can look at another one meanwhile.
  readonly outcome: Readonly<Ref<TranslatableText | null>>;
  // The imported theme becomes the chosen one.
  readonly importTheme: () => void;
  // Exports the theme on show, with the colors that are not saved too.
  readonly exportTheme: () => void;
  // Forgets what the last one said, such as before the imported theme is deleted.
  readonly forget: () => void;
}

// The files of the themes that the user exchanges with others. The main process asks for each file.
export function useThemeFiles(theme: Readonly<Ref<CodeViewerTheme>>, onImported: (id: string) => void): ThemeFiles {
  const codeViewerThemes = inject(CODE_VIEWER_THEME_GATEWAY);
  if (!codeViewerThemes) throw new Error('The gateway of the themes of the code is not provided: createRendererApp() provides it.');
  const data = { queryClient: useQueryClient(), codeViewerThemes };
  const failures = shallowRef(0);

  // Each gives null when the user chooses no file.
  const actions: Record<'import' | 'export', () => Promise<TranslatableText | null>> = {
    import: async () => {
      const added = await importTheme(data);
      if (!added) return null;
      onImported(added.id);
      return text('settings.codeThemes.imported', { name: added.name });
    },
    export: async () => {
      const { name } = theme.value;
      const path = await codeViewerThemes.exportCodeViewerTheme(theme.value);
      if (path === null) return null;
      return text('settings.codeThemes.exported', { name, path });
    },
  };
  const exchange = useMutation<TranslatableText | null, Error, keyof typeof actions>({
    mutationFn: (kind) => actions[kind](),
    onError: () => {
      failures.value += 1;
    },
  });
  const run = (kind: keyof typeof actions) => () => {
    exchange.mutate(kind);
  };

  return {
    isBusy: exchange.isPending,
    error: exchange.error,
    failures,
    outcome: computed(() => exchange.data.value ?? null),
    importTheme: run('import'),
    exportTheme: run('export'),
    forget: () => {
      if (!exchange.isPending.value) exchange.reset();
    },
  };
}
