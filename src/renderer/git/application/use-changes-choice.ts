import { type Ref, type WritableComputedRef, computed, inject, shallowRef, watch } from 'vue';
import type { BranchChanges, BranchCommit } from '#shared/contract';
import type { FileLayout } from '../domain/changed-file-tree.ts';
import {
  type ChangesViewId,
  type FileChoice,
  type FileGroup,
  findChosenCommit,
  findChosenFile,
  findDefaultView,
  findLatestChange,
  listFileGroups,
  matchesFileChoice,
} from '../domain/changes-views.ts';
import { type ReviewComment, findPlace, followCommit, isOnCommit } from '../domain/review-comments.ts';
import { CHANGES_CHOICE_STORE } from './ports.ts';

export interface ChangesChoice {
  // The view the user chose for the project, or else the one that the branch calls for. Null until its changes are read.
  readonly view: WritableComputedRef<ChangesViewId | null>;
  readonly layout: WritableComputedRef<FileLayout>;
  // The commit the user chose, while the branch has it, or while it has comments: a squash does not close their editors.
  readonly commit: Readonly<Ref<BranchCommit | undefined>>;
  readonly chooseCommit: (commit: BranchCommit) => void;
  // The files that the view lists.
  readonly groups: Readonly<Ref<readonly FileGroup[]>>;
  // The file the user chose, while it is listed. A commit shows its first file until then.
  readonly file: Readonly<Ref<FileChoice | undefined>>;
  readonly chooseFile: (file: FileChoice) => void;
  // Shows a file by its path, in the view of the user when it lists the latest changes. False when nothing changes in the file.
  readonly openFile: (path: string) => boolean;
  // Shows no file.
  readonly closeFile: () => void;
  // Tells the file that shows from the one before, in the same place. It stays when the agent renames the file. Null while no
  // file shows.
  readonly fileKey: Readonly<Ref<string | null>>;
  // Another number each time the user goes elsewhere: to a branch, a view, a commit or a file. It stays when a read changes
  // what is there, such as when the agent stages or commits the file.
  readonly place: Readonly<Ref<number>>;
}

// What the user looks at in the changes of a branch. The view is kept for the project, on this computer. comments are
// those of the user on this branch: what they are on stays, even once nothing changes there.
export function useChangesChoice(
  projectId: string,
  changes: Readonly<Ref<BranchChanges | undefined>>,
  branchKey: Readonly<Ref<string>>,
  comments: Readonly<Ref<readonly ReviewComment[]>>,
): ChangesChoice {
  const choices = inject(CHANGES_CHOICE_STORE);
  if (!choices) throw new Error('The store of the choices is not provided: createRendererApp() provides it.');
  const chosenView = shallowRef(choices.readView(projectId));
  const chosenLayout = shallowRef(choices.readLayout(projectId));
  const defaultView = shallowRef<ChangesViewId | null>(null);
  const chosenCommit = shallowRef<BranchCommit | null>(null);
  const chosenFile = shallowRef<FileChoice | null>(null);
  const place = shallowRef(0);

  // The view stays while another branch is read.
  watch(
    changes,
    (nextChanges) => {
      if (nextChanges) defaultView.value = findDefaultView(nextChanges);
    },
    { immediate: true, flush: 'sync' },
  );
  watch(branchKey, () => {
    chosenCommit.value = null;
    chosenFile.value = null;
    place.value += 1;
  });

  const view = computed({
    get: () => chosenView.value ?? defaultView.value,
    set: (nextView) => {
      if (nextView === null) return;
      chosenView.value = nextView;
      choices.writeView(projectId, nextView);
      place.value += 1;
    },
  });
  const layout = computed({
    get: () => chosenLayout.value,
    set: (next: FileLayout) => {
      chosenLayout.value = next;
      choices.writeLayout(projectId, next);
    },
  });
  const listedCommit = computed(() =>
    chosenCommit.value ? findChosenCommit(changes.value?.committed?.commits ?? [], chosenCommit.value) : undefined,
  );
  const commit = computed(() => {
    const chosen = chosenCommit.value;
    if (!changes.value || !chosen) return undefined;
    return listedCommit.value ?? (comments.value.some((comment) => isOnCommit(findPlace(comment), chosen)) ? chosen : undefined);
  });
  // An amend or a rebase writes it again: the next search starts from what it is now, as for the comments on it.
  watch(listedCommit, (listed) => {
    if (listed && chosenCommit.value) chosenCommit.value = followCommit(chosenCommit.value, listed);
  });
  const groups = computed(() =>
    changes.value && view.value ? listFileGroups(view.value, changes.value, commit.value, comments.value) : [],
  );
  const listedFile = computed(() => (chosenFile.value ? findChosenFile(groups.value, chosenFile.value) : undefined));
  const file = computed(() => listedFile.value ?? (view.value === 'commits' ? findFirstFile(groups.value) : undefined));
  const fileKey = computed(() => {
    if (!file.value) return null;
    return `${String(place.value)} ${listedFile.value ? 'chosen' : file.value.file.path}`;
  });

  function chooseFile(nextFile: FileChoice): void {
    // The first file of a commit shows before it is chosen: a click on it moves nothing, but the next view keeps it.
    const isShown = matchesFileChoice(file.value, nextFile.file, nextFile.scope);
    chosenFile.value = nextFile;
    if (!isShown) place.value += 1;
  }

  return {
    view,
    layout,
    commit,
    groups,
    file,
    fileKey,
    place,
    chooseCommit: (nextCommit) => {
      if (nextCommit === commit.value) return;
      chosenCommit.value = nextCommit;
      place.value += 1;
    },
    chooseFile,
    openFile: (path) => {
      const found = changes.value && view.value ? findLatestChange(changes.value, view.value, path) : null;
      if (!found) return false;
      if (found.view !== view.value) view.value = found.view;
      chooseFile(found.choice);
      return true;
    },
    closeFile: () => {
      if (view.value === 'commits') view.value = 'branch';
      chosenFile.value = null;
      place.value += 1;
    },
  };
}

function findFirstFile([group]: readonly FileGroup[]): FileChoice | undefined {
  const file = group?.files[0];
  return group && file ? { file, scope: group.scope } : undefined;
}
