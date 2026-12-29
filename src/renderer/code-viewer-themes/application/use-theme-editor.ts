import { useMutation, useQueryClient } from '@tanstack/vue-query';
import { type Ref, computed, inject, shallowRef, watch } from 'vue';
import { SETTINGS_GATEWAY } from '#renderer/settings/index.ts';
import type { CodeViewerTheme } from '#shared/contract';
import { type PaletteKey, changeThemeColor } from '#shared/code-viewer-themes/palette.ts';
import { type TranslatableText, text } from '#shared/i18n/text.ts';
import { CODE_VIEWER_THEME_GATEWAY } from './ports.ts';
import { createTheme, deleteTheme, resetTheme, saveTheme } from './queries.ts';
import { useThemeDrafts } from './theme-drafts.ts';
import type { ChosenTheme } from './use-chosen-theme.ts';

export interface ThemeEditor {
  // The theme on show, with the colors that the user changed.
  readonly theme: Readonly<Ref<CodeViewerTheme>>;
  // The themes with a change that is not saved.
  readonly unsavedIds: Readonly<Ref<ReadonlySet<string>>>;
  // While a theme is saved, reset or deleted.
  readonly isChanging: Readonly<Ref<boolean>>;
  // Why the last of these failed, on its own theme, and how many failed. It goes with the next one, with the changes that the user
  // discards, and once the user leaves the theme.
  readonly error: Readonly<Ref<Error | null>>;
  readonly failures: Readonly<Ref<number>>;
  // What the last action did, for a screen reader, and how many there were.
  readonly outcome: Readonly<Ref<{ readonly message: TranslatableText; readonly count: number } | null>>;
  readonly edit: (key: PaletteKey, color: string) => void;
  readonly save: () => void;
  readonly discard: () => void;
  // Gives a theme of devaim its own colors back, and forgets those that are not saved.
  readonly reset: () => void;
  // The main process asks the user first.
  readonly remove: () => void;
  readonly creation: ThemeCreation;
  // Shows a theme that has just been added.
  readonly showAdded: (themeId: string) => void;
}

// The dialog of a new theme, which starts with the colors on show.
export interface ThemeCreation {
  readonly isOpen: Ref<boolean>;
  readonly isCreating: Readonly<Ref<boolean>>;
  readonly error: Readonly<Ref<Error | null>>;
  readonly failures: Readonly<Ref<number>>;
  readonly open: () => void;
  // The new theme becomes the chosen one.
  readonly create: (name: string) => void;
}

type ThemeChange = { readonly kind: 'save' | 'reset' | 'remove'; readonly theme: CodeViewerTheme };

// Changes the theme on show, in Settings. A color waits for save(): until then, only the preview shows it.
export function useThemeEditor({ shown, choose }: Pick<ChosenTheme, 'shown' | 'choose'>): ThemeEditor {
  const codeViewerThemes = inject(CODE_VIEWER_THEME_GATEWAY);
  const settings = inject(SETTINGS_GATEWAY);
  if (!codeViewerThemes || !settings) throw new Error('The gateways of the themes are not provided: createRendererApp() provides them.');
  const data = { queryClient: useQueryClient(), codeViewerThemes, settings };
  const drafts = useThemeDrafts();
  const theme = computed(() => drafts.find(shown.value.theme.id) ?? shown.value.theme);
  const outcome = shallowRef<{ message: TranslatableText; count: number } | null>(null);
  const failures = shallowRef(0);

  function tell(message: TranslatableText): void {
    outcome.value = { message, count: (outcome.value?.count ?? 0) + 1 };
  }

  const changing = useMutation<boolean, Error, ThemeChange>({
    mutationFn: async ({ kind, theme: changed }) => {
      if (kind === 'remove') return deleteTheme(data, changed.id);
      await (kind === 'save' ? saveTheme(data, changed) : resetTheme(data, changed.id));
      return true;
    },
    onSuccess: (isDone, { kind, theme: changed }) => {
      if (!isDone) return;
      const draft = drafts.find(changed.id);
      // The user can go on while devaim saves.
      if (kind === 'save' && draft) drafts.keep(draft, changed);
      else drafts.forget(changed.id);
      tell(text(OUTCOMES[kind], { name: changed.name }));
    },
    onError: (_, { theme: failed }) => {
      failures.value += 1;
      // The user can write the saved colors again while devaim saves.
      if (failed.id === theme.value.id) drafts.keep(theme.value, shown.value.theme);
    },
  });
  const isOfShownTheme = computed(() => changing.variables.value?.theme.id === theme.value.id);
  const forgetError = () => {
    if (!changing.isPending.value) changing.reset();
  };
  watch(
    () => theme.value.id,
    (_, left) => {
      if (changing.variables.value?.theme.id === left) forgetError();
    },
  );
  const showAdded = (themeId: string) => {
    // One that had this id can have left a draft, when its file went outside devaim.
    drafts.forget(themeId);
    choose(themeId);
  };
  const run = (kind: ThemeChange['kind']) => () => {
    changing.mutate({ kind, theme: theme.value });
  };

  return {
    theme,
    unsavedIds: computed(() => drafts.ids),
    isChanging: changing.isPending,
    error: computed(() => (isOfShownTheme.value ? changing.error.value : null)),
    failures,
    outcome,
    edit: (key, color) => {
      const isSaving = changing.isPending.value && isOfShownTheme.value;
      drafts.keep(changeThemeColor(theme.value, key, color), isSaving ? null : shown.value.theme);
    },
    save: run('save'),
    discard: () => {
      const { id, name } = theme.value;
      drafts.forget(id);
      forgetError();
      tell(text('settings.codeThemes.discarded', { name }));
    },
    reset: run('reset'),
    remove: run('remove'),
    creation: useThemeCreation(data, theme, (id, name) => {
      showAdded(id);
      tell(text('settings.codeThemes.created', { name }));
    }),
    showAdded,
  };
}

const OUTCOMES = {
  save: 'settings.codeThemes.saved',
  reset: 'settings.codeThemes.wasReset',
  remove: 'settings.codeThemes.deleted',
} as const;

function useThemeCreation(
  data: Parameters<typeof createTheme>[0],
  theme: Readonly<Ref<CodeViewerTheme>>,
  onCreated: (id: string, name: string) => void,
): ThemeCreation {
  const isOpen = shallowRef(false);
  const failures = shallowRef(0);
  const creating = useMutation<string, Error, string>({
    mutationFn: (name) => createTheme(data, { name, appearance: theme.value.appearance, palette: theme.value.palette }),
    onSuccess: (id, name) => {
      isOpen.value = false;
      onCreated(id, name);
    },
    onError: () => {
      failures.value += 1;
    },
  });
  return {
    isOpen,
    isCreating: creating.isPending,
    error: creating.error,
    failures,
    open: () => {
      creating.reset();
      isOpen.value = true;
    },
    create: (name) => {
      creating.mutate(name);
    },
  };
}
