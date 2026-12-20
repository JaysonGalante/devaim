import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { type Ref, computed, inject, shallowRef } from 'vue';
import type { Repository, RepositoryDraft } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';
import type { RepositoryFormState, RepositoryOutcome } from '../domain/repositories.ts';
import { SETTINGS_GATEWAY } from './ports.ts';
import { addRepository, removeRepository, setDefaultRepository, settingsQuery, updateRepository } from './queries.ts';

// How a default set or a removal ended: done, failed (the outcome says why), or ignored, while another one ran.
export type RepositoryChangeEnd = 'done' | 'failed' | 'ignored';

export interface Repositories {
  // The repositories the settings hold, and the id of the default one, live. Undefined until the settings are read.
  readonly repositories: Readonly<Ref<readonly Repository[] | undefined>>;
  readonly defaultRepositoryId: Readonly<Ref<string | undefined>>;
  readonly form: Readonly<Ref<RepositoryFormState>>;
  // How the last change ended, until the user shows or closes a form, or starts another change. outcomeCount counts the
  // changes that ended, so that a screen reader says each outcome, even in the same words.
  readonly outcome: Readonly<Ref<RepositoryOutcome | null>>;
  readonly outcomeCount: Readonly<Ref<number>>;
  // While a repository is set as the default or removed: the buttons of the repositories wait for it.
  readonly isBusy: Readonly<Ref<boolean>>;
  // While the form shown is saved.
  readonly isSaving: Readonly<Ref<boolean>>;
  readonly showAddForm: () => void;
  readonly showEditForm: (repositoryId: string) => void;
  readonly closeForm: () => void;
  // Saves what the form shown holds, unless its save runs. Resolves true when the save closed that form: once saved, or
  // once failed when the settings read again no longer hold the repository it edits. The form stays when the save
  // fails otherwise, and another form the user showed meanwhile stays too.
  readonly save: (draft: RepositoryDraft) => Promise<boolean>;
  readonly setDefault: (repositoryId: string) => Promise<RepositoryChangeEnd>;
  readonly remove: (repositoryId: string) => Promise<RepositoryChangeEnd>;
}

const NO_FORM: RepositoryFormState = { kind: 'none' };

// The repositories of Settings → Repositories: the list the settings hold, the form that adds or edits one, the
// default set and the removals. The main process refuses what it cannot do, such as removing the default repository
// or one a project uses: the outcome says why, and the settings are read again. The changes are called as they are,
// with the state of the screen kept here: one outcome tells how the last change ended, whatever its kind; the saves
// are followed form by form, while useMutation() follows its last call only; and Set as default and Remove are
// ignored while one of them runs from the click on, as the old section did.
export function useRepositories(): Repositories {
  const settings = inject(SETTINGS_GATEWAY);
  if (!settings) throw new Error('The settings gateway is not provided: createRendererApp() provides it.');
  const queryClient = useQueryClient();
  const data = { queryClient, settings };
  const { data: saved } = useQuery(settingsQuery(settings));
  const form = shallowRef<RepositoryFormState>(NO_FORM);
  const outcome = shallowRef<RepositoryOutcome | null>(null);
  const outcomeCount = shallowRef(0);
  const isBusy = shallowRef(false);
  // The forms whose save runs: the user can close one while it saves, and show another.
  const savingForms = shallowRef<ReadonlySet<RepositoryFormState>>(new Set());
  let lastFormId = 0;

  function show(next: RepositoryFormState): void {
    form.value = next;
    outcome.value = null;
  }

  // Runs a change, with the outcome of the last change cleared while it runs, and tells how it ended.
  async function run(change: () => Promise<unknown>, message: Text): Promise<boolean> {
    outcome.value = null;
    try {
      await change();
      outcome.value = { kind: 'done', message };
      return true;
    } catch (error) {
      outcome.value = { kind: 'failed', error };
      return false;
    } finally {
      outcomeCount.value += 1;
    }
  }

  // A change that fails reads the settings again: the Edit form of a repository they no longer hold closes, with the
  // outcome that says why. Tells whether it closed.
  function closeFormOfGoneRepository(): boolean {
    const shown = form.value;
    const isGone = shown.kind === 'edit' && !saved.value?.repositories.some((repository) => repository.id === shown.repositoryId);
    if (isGone) form.value = NO_FORM;
    return isGone;
  }

  function changeSavingForms(change: (forms: Set<RepositoryFormState>) => void): void {
    const forms = new Set(savingForms.value);
    change(forms);
    savingForms.value = forms;
  }

  async function runWhileBusy(change: () => Promise<unknown>, message: Text): Promise<RepositoryChangeEnd> {
    if (isBusy.value) return 'ignored';
    isBusy.value = true;
    try {
      if (await run(change, message)) return 'done';
      closeFormOfGoneRepository();
      return 'failed';
    } finally {
      isBusy.value = false;
    }
  }

  return {
    repositories: computed(() => saved.value?.repositories),
    defaultRepositoryId: computed(() => saved.value?.defaultRepositoryId),
    form,
    outcome,
    outcomeCount,
    isBusy,
    isSaving: computed(() => savingForms.value.has(form.value)),
    showAddForm: () => {
      lastFormId += 1;
      show({ kind: 'add', id: lastFormId });
    },
    showEditForm: (repositoryId) => {
      lastFormId += 1;
      show({ kind: 'edit', id: lastFormId, repositoryId });
    },
    closeForm: () => {
      show(NO_FORM);
    },
    save: async (draft) => {
      const shown = form.value;
      if (shown.kind === 'none' || savingForms.value.has(shown)) return false;
      changeSavingForms((forms) => forms.add(shown));
      const isSaved = await run(
        () => (shown.kind === 'add' ? addRepository(data, draft) : updateRepository(data, shown.repositoryId, draft)),
        text(shown.kind === 'add' ? 'settings.repositories.added' : 'settings.repositories.saved'),
      );
      changeSavingForms((forms) => forms.delete(shown));
      if (form.value !== shown) {
        if (!isSaved) closeFormOfGoneRepository();
        return false;
      }
      if (!isSaved) return closeFormOfGoneRepository();
      form.value = NO_FORM;
      return true;
    },
    setDefault: (repositoryId) =>
      runWhileBusy(() => setDefaultRepository(data, repositoryId), text('settings.repositories.defaultChanged')),
    remove: (repositoryId) => runWhileBusy(() => removeRepository(data, repositoryId), text('settings.repositories.removed')),
  };
}
