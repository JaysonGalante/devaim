import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { type Ref, type WritableComputedRef, computed, inject, onBeforeUnmount, shallowRef, watch } from 'vue';
import { describeError } from '#shared/errors.ts';
import { type Text, text } from '#shared/i18n/text.ts';
import {
  type DocumentNews,
  type UnsavedText,
  describeDocumentStatus,
  findAgentVersion,
  hasUnsavedText,
} from '../domain/project-document.ts';
import { PROJECT_GATEWAY, type ProjectGateway, UNSAVED_TEXT_STORE, type UnsavedTextStore } from './ports.ts';
import { devaimFileQuery, readDevaimFile, wasProjectDeleted, writeDevaimFile } from './queries.ts';

// How long after the last change it is saved, and how long after a save that failed it is tried again.
const SAVE_DELAY_MS = 600;
const RETRY_DELAY_MS = 5000;

// How a save ends: the file holds the text, the user must choose a version first, or saveError tells why it failed.
type SaveOutcome = 'saved' | 'must-choose' | 'failed';

// What the editor of the screen does when asked.
export interface TextEditor {
  // Reports at once what the user just typed.
  flush(): void;
  // Replaces the text as an edit that the user can undo.
  load(markdown: string): void;
}

export interface DocumentEditor {
  // The text of the document, bound to the editor. Null until its file was read once.
  readonly markdown: WritableComputedRef<string | null, string>;
  readonly status: Readonly<Ref<Text>>;
  // What the agent wrote in the file while the user has a text to save there. Nothing is saved until the user chooses.
  readonly agentVersion: Readonly<Ref<string | null>>;
  readonly loadAgentVersion: () => Promise<void>;
  readonly keepMine: () => void;
  // Saves without the usual pause. Gives whether the file holds the text: it does not when the user must choose first, or
  // when the save fails.
  readonly saveNow: () => Promise<boolean>;
  // Why saveNow() last gave false, until the text or its file changes, and how many times it did so far.
  readonly refusal: Readonly<Ref<Text | null>>;
  readonly refusals: Readonly<Ref<number>>;
  // The editor is drawn, with its text.
  readonly markReady: () => void;
}

// A Markdown file of the .devaim folder of a project that the user and the agent both write. What the user types is saved
// a moment later. What the agent writes shows at once, unless the user has a text to save: the user then chooses. A text
// that is not in the file yet is kept on this computer until it is: the project can move, and devaim can quit.
// editor() gives the editor of the screen, or null while there is none.
export function useDocumentEditor(
  projectId: string,
  fileName: string,
  { isShown, editor }: { isShown: () => boolean; editor: () => TextEditor | null },
): DocumentEditor {
  const { projects, unsavedTexts } = injectPorts();
  const data = { queryClient: useQueryClient(), projects };
  const file = useQuery(computed(() => ({ ...devaimFileQuery(projects, projectId, fileName), enabled: isShown(), gcTime: 0 })));
  // Undefined while the file cannot be read, and until a read of this tab ends: the cache may hold what the file was.
  const inFile = computed(() => (file.isSuccess.value && file.isFetchedAfterMount.value ? file.data.value : undefined));

  // The text of the editor, with what the file held when it was last the same. Null until the file was read once.
  const held = shallowRef<UnsavedText | null>(null);
  const isUnsaved = computed(() => held.value !== null && hasUnsavedText(held.value));
  // The text that a save writes: the window can hear that the file holds it before the save ends, while the user types on.
  const sent = shallowRef<string | null>(null);
  // From what was last read: the question stays while the file cannot be read again.
  const agentVersion = computed(() =>
    held.value && file.data.value !== sent.value ? findAgentVersion(file.data.value, held.value) : null,
  );
  const news = shallowRef<DocumentNews>('saved');
  const saveError = shallowRef<unknown>(null);
  const refusal = shallowRef<Text | null>(null);
  const refusals = shallowRef(0);
  const isReady = shallowRef(false);
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let runningSave: Promise<SaveOutcome> | null = null;
  let isClosed = false;

  const flushEditor = () => editor()?.flush();
  const wasDeleted = () => wasProjectDeleted(data.queryClient, projectId);

  function hold(next: UnsavedText): void {
    held.value = next;
    refusal.value = null;
    // Once this tab closed, the project can have opened another one, which keeps a later text.
    if (isClosed && unsavedTexts.read(projectId, fileName)?.markdown !== next.markdown) return;
    if (hasUnsavedText(next) && !wasDeleted()) unsavedTexts.write(projectId, fileName, next);
    else unsavedTexts.forget(projectId, fileName);
  }

  function holdSaved(markdown: string, nextNews: DocumentNews): void {
    hold({ markdown, base: markdown });
    news.value = nextNews;
    saveError.value = null;
  }

  // The first time that the file is read, takes the text that this computer keeps, or else what the file holds. A save can
  // have failed before that, as the file could not be read.
  function open(content: string | null): UnsavedText {
    if (held.value) return held.value;
    const first = unsavedTexts.read(projectId, fileName) ?? { markdown: content ?? '', base: content };
    hold(first);
    saveError.value = null;
    return first;
  }

  // Takes what the file holds, unless the user has a text to save: the user then chooses. A text that waits for no choice
  // is saved.
  function follow(content: string | null | undefined): void {
    const isNew = content !== held.value?.base && content !== sent.value;
    if (held.value && typeof content === 'string' && isNew) {
      if (content === held.value.markdown) holdSaved(content, 'saved');
      else if (!isUnsaved.value) holdSaved(content, 'updated-by-agent');
    }
    saveIn(SAVE_DELAY_MS);
  }

  function saveIn(delay: number): void {
    clearTimeout(saveTimer);
    if (!isClosed && isUnsaved.value && agentVersion.value === null) saveTimer = setTimeout(() => void save(), delay);
  }

  // A save that runs already is not doubled.
  function save(): Promise<SaveOutcome> {
    clearTimeout(saveTimer);
    runningSave ??= writeText().then((outcome) => {
      runningSave = null;
      return goOnAfter(outcome);
    });
    return runningSave;
  }

  async function writeText(): Promise<SaveOutcome> {
    try {
      flushEditor();
      // The window hears of what the agent writes a moment later. The file tells it now, right before the save replaces it.
      const current = await readDevaimFile(data, projectId, fileName);
      const saved = open(current);
      if (!hasUnsavedText(saved)) return 'saved';
      if (findAgentVersion(current, saved) !== null) return 'must-choose';
      sent.value = saved.markdown;
      await writeDevaimFile(data, projectId, fileName, saved.markdown);
      hold({ markdown: held.value?.markdown ?? saved.markdown, base: saved.markdown });
      news.value = 'saved';
      saveError.value = null;
      return 'saved';
    } catch (error) {
      saveError.value = error;
      return 'failed';
    } finally {
      sent.value = null;
    }
  }

  // What the user typed during the save is saved next. A tab that closed does not wait, and does not try again.
  async function goOnAfter(outcome: SaveOutcome): Promise<SaveOutcome> {
    if (!isClosed) saveIn(outcome === 'failed' ? RETRY_DELAY_MS : SAVE_DELAY_MS);
    else if (outcome === 'saved' && isUnsaved.value && !wasDeleted()) return save();
    return outcome;
  }

  // Until the file is read, the text to save is the one that this computer keeps.
  const hasTextToSave = () => (held.value ? isUnsaved.value : unsavedTexts.read(projectId, fileName) !== null);

  async function saveNow(): Promise<boolean> {
    await runningSave;
    flushEditor();
    if (!hasTextToSave()) return true;
    const outcome = await save();
    if (outcome === 'saved') return true;
    refusal.value =
      outcome === 'must-choose'
        ? text('shared.markdown.agentChangedHint')
        : text('shared.markdown.saveFailed', { error: describeError(saveError.value) });
    refusals.value += 1;
    return false;
  }

  watch(
    inFile,
    (content) => {
      if (content === undefined) return;
      open(content);
      flushEditor();
      follow(content);
    },
    { immediate: true },
  );

  // The window goes at once as devaim quits, or as it loads again in another language.
  window.addEventListener('pagehide', flushEditor);
  onBeforeUnmount(() => {
    flushEditor();
    isClosed = true;
    clearTimeout(saveTimer);
    window.removeEventListener('pagehide', flushEditor);
    if (isUnsaved.value && !wasDeleted()) void save();
  });

  return {
    markdown: computed({
      get: () => held.value?.markdown ?? null,
      set: (markdown) => {
        hold({ markdown, base: held.value?.base ?? null });
        news.value = 'saved';
        saveError.value = null;
        // The user can take the text back while the agent wrote: there is nothing left to choose then.
        follow(inFile.value);
      },
    }),
    status: computed(() =>
      describeDocumentStatus({
        isReady: isReady.value,
        readError: file.error.value,
        saveError: saveError.value,
        isUnsaved: isUnsaved.value,
        news: news.value,
      }),
    ),
    agentVersion,
    loadAgentVersion: async () => {
      flushEditor();
      const offered = agentVersion.value;
      const replaced = held.value;
      if (offered === null) return;
      try {
        // The agent can have written again since, or put the file back: the user gets what the file holds now.
        const version = (await readDevaimFile(data, projectId, fileName)) ?? offered;
        flushEditor();
        // What the user did meanwhile comes last, such as typing or the other choice.
        if (isClosed || held.value !== replaced) return;
        editor()?.load(version);
        holdSaved(version, 'agent-version-loaded');
      } catch (error) {
        saveError.value = error;
      }
    },
    keepMine: () => {
      // The user saw this version of the agent: the text replaces it.
      if (held.value && agentVersion.value !== null) hold({ markdown: held.value.markdown, base: agentVersion.value });
      void save();
    },
    saveNow,
    refusal,
    refusals,
    markReady: () => {
      isReady.value = true;
    },
  };
}

// Tells whether this computer keeps a text that the user typed in a file of the project, as the file does not hold it yet.
export function useHasUnsavedText(projectId: string): (fileName: string) => boolean {
  const { unsavedTexts } = injectPorts();
  return (fileName) => unsavedTexts.read(projectId, fileName) !== null;
}

function injectPorts(): { projects: ProjectGateway; unsavedTexts: UnsavedTextStore } {
  const projects = inject(PROJECT_GATEWAY);
  const unsavedTexts = inject(UNSAVED_TEXT_STORE);
  if (!projects || !unsavedTexts) throw new Error('The ports of the projects are not provided: createRendererApp() provides them.');
  return { projects, unsavedTexts };
}
