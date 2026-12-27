import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, nextTick, shallowRef, watch } from 'vue';
import { useText } from '#renderer/shared/i18n/index.ts';
import type { InvokeApi } from '#shared/contract';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { createUnsavedTextStore } from '../infrastructure/unsaved-text-store.ts';
import { deleteProject, devaimFileQuery } from './queries.ts';
import { type DocumentEditor, useDocumentEditor, useHasUnsavedText } from './use-document-editor.ts';

const PROJECT = generateProject({ type: 'bug' });
const FILE = 'investigation.md';
const [NOTES, MINE, MORE, AGENT, AGENT_AGAIN] = ['# Notes', '# Mine', '# Mine, and more', '# Agent', '# Agent again'] as const;
const SAVE_DELAY_S = 0.6;
const RETRY_DELAY_S = 5;

// The saves wait, and Vue Query answers, through timers: the clock is the one of the test.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
});

afterEach(() => {
  localStorage.clear();
});

async function wait(seconds: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(seconds * 1000);
  await nextTick();
}

const settle = () => wait(0.001);

// The editor of a file that holds inFile, on a tab that shows. typed is what the user typed and the editor has not
// reported yet: flush() reports it, as the editor of Milkdown does. loaded is what it was asked to load.
// cached is what the window heard that the file was, before the tab first shows.
async function setUpEditor({
  inFile = NOTES,
  cached,
  calls = {},
}: { inFile?: string | null; cached?: string; calls?: Partial<InvokeApi> } = {}) {
  const file = { content: inFile };
  const devaim = createFakeDevaim({
    readDevaimFile: () => Promise.resolve(file.content),
    writeDevaimFile: (_projectId, _fileName, content) => {
      file.content = content;
      return Promise.resolve();
    },
    deleteProject: () => Promise.resolve(true),
    ...calls,
  });
  const app = createScreenApp({ devaim });
  if (cached !== undefined) app.data.queryClient.setQueryData(devaimFileQuery(devaim, PROJECT.id, FILE).queryKey, cached);
  const isShown = shallowRef(true);
  const typed = shallowRef<string | null>(null);
  const loaded: string[] = [];
  const seen: { editor?: DocumentEditor; render?: ReturnType<typeof useText> } = {};
  const { mounted } = await app.mountScreen(
    defineComponent(() => {
      const editor = useDocumentEditor(PROJECT.id, FILE, {
        isShown: () => isShown.value,
        editor: () => ({
          flush: () => {
            if (typed.value === null) return;
            const reported = typed.value;
            typed.value = null;
            editor.markdown.value = reported;
          },
          load: (markdown) => loaded.push(markdown),
        }),
      });
      Object.assign(seen, { editor, render: useText() });
      return () => null;
    }),
    {},
  );
  const { editor, render } = seen;
  if (!editor || !render) throw new Error('The screen is not mounted.');
  await settle();
  if (editor.markdown.value !== null) editor.markReady();
  return {
    app,
    devaim,
    editor,
    file,
    isShown,
    loaded,
    typed,
    readStatus: () => render(editor.status.value),
    readRefusal: () => editor.refusal.value && render(editor.refusal.value),
    listWrites: () => devaim.writeDevaimFile.mock.calls.map(([, , content]) => content),
    // The agent writes the file, and the window hears of it, or not yet.
    writeAsAgent: async (content: string | null, { isHeard = true }: { isHeard?: boolean } = {}) => {
      file.content = content;
      if (isHeard) devaim.emit('devaimFileChanged', { projectId: PROJECT.id, fileName: FILE, content });
      await settle();
    },
    close: async () => {
      mounted.unmount();
      await settle();
    },
  };
}

// The same, with a text of the user to save and another version in the file: the question waits.
async function setUpQuestion() {
  const setUp = await setUpEditor();
  setUp.editor.markdown.value = MINE;
  await setUp.writeAsAgent(AGENT);
  return setUp;
}

const readKept = () => createUnsavedTextStore().read(PROJECT.id, FILE);

describe('the file of the editor', () => {
  it('opens once it is read, and once the editor is drawn', async () => {
    const reads = answerWhenTold<[string, string], string | null>();
    const { editor, readStatus } = await setUpEditor({ calls: { readDevaimFile: reads.call } });
    const whileRead = { markdown: editor.markdown.value, status: readStatus() };

    reads.answers[0]?.resolve(NOTES);
    await settle();
    const onceRead = { markdown: editor.markdown.value, status: readStatus() };
    editor.markReady();

    expect({ whileRead, onceRead, status: readStatus() }).toEqual({
      whileRead: { markdown: null, status: 'Loading…' },
      onceRead: { markdown: NOTES, status: 'Loading…' },
      status: 'Saved',
    });
  });

  it('opens as it is, not as the window last heard that it was', async () => {
    const { editor, readStatus } = await setUpEditor({ cached: AGENT });

    expect({ markdown: editor.markdown.value, status: readStatus() }).toEqual({ markdown: NOTES, status: 'Saved' });
  });

  it('is read when the tab shows, not before, and again when it shows again', async () => {
    const { devaim, isShown } = await setUpEditor();
    isShown.value = false;
    await settle();
    const onceHidden = devaim.readDevaimFile.mock.calls.length;

    isShown.value = true;
    await settle();

    expect({ onceHidden, onceShown: devaim.readDevaimFile.mock.calls.length }).toEqual({ onceHidden: 1, onceShown: 2 });
  });

  it('opens empty when it does not exist, and is created by the first save', async () => {
    const { editor, listWrites } = await setUpEditor({ inFile: null });
    const opened = editor.markdown.value;
    await wait(10);
    const writesOnceOpen = listWrites();

    editor.markdown.value = MINE;
    await wait(SAVE_DELAY_S + 0.1);

    expect({ opened, writesOnceOpen, writes: listWrites() }).toEqual({ opened: '', writesOnceOpen: [], writes: [MINE] });
  });

  it.each([
    { how: 'once the agent writes it', open: ({ writeAsAgent }: Awaited<ReturnType<typeof setUpEditor>>) => writeAsAgent(AGENT) },
    {
      how: 'when the tab shows again',
      open: async ({ file, isShown }: Awaited<ReturnType<typeof setUpEditor>>) => {
        file.content = AGENT;
        isShown.value = false;
        await settle();
        isShown.value = true;
        await settle();
      },
    },
  ])('says why it cannot be read, and opens $how', async ({ open }) => {
    const setUp = await setUpEditor({
      calls: { readDevaimFile: vi.fn().mockRejectedValueOnce(new Error('EACCES')).mockResolvedValue(AGENT) },
    });
    const onceFailed = { markdown: setUp.editor.markdown.value, status: setUp.readStatus() };

    await open(setUp);
    setUp.editor.markReady();

    expect({ onceFailed, markdown: setUp.editor.markdown.value, status: setUp.readStatus() }).toEqual({
      onceFailed: { markdown: null, status: 'Could not open the file: EACCES' },
      markdown: AGENT,
      status: 'Saved',
    });
  });
});

describe('what the user types', () => {
  it('is saved 0.6 s after the last change', async () => {
    const { editor, readStatus, listWrites } = await setUpEditor();

    editor.markdown.value = MINE;
    await wait(SAVE_DELAY_S - 0.01);
    editor.markdown.value = MORE;
    await wait(SAVE_DELAY_S - 0.01);
    const before = { writes: listWrites(), status: readStatus() };
    await wait(0.02);

    expect({ before, writes: listWrites(), status: readStatus() }).toEqual({
      before: { writes: [], status: 'Unsaved changes' },
      writes: [MORE],
      status: 'Saved',
    });
  });

  it('is saved with what the editor has not reported yet', async () => {
    const { editor, typed, listWrites } = await setUpEditor();
    editor.markdown.value = MINE;
    typed.value = MORE;

    await wait(SAVE_DELAY_S + 0.01);

    expect(listWrites()).toEqual([MORE]);
  });

  it('is not saved when the user takes it back', async () => {
    const { editor, readStatus, listWrites } = await setUpEditor();
    editor.markdown.value = MINE;

    editor.markdown.value = NOTES;
    await wait(10);

    expect({ writes: listWrites(), status: readStatus(), kept: readKept() }).toEqual({ writes: [], status: 'Saved', kept: null });
  });

  it('is saved after the save that runs, with no question about that save', async () => {
    const writes = answerWhenTold<[string, string, string], undefined>();
    const { editor, file, readStatus } = await setUpEditor({ calls: { writeDevaimFile: writes.call } });
    const questions: unknown[] = [];
    watch(editor.agentVersion, (question) => questions.push(question), { flush: 'sync' });
    editor.markdown.value = MINE;
    await wait(SAVE_DELAY_S + 0.01);

    editor.markdown.value = MORE;
    await wait(SAVE_DELAY_S * 2);
    const whileSaved = writes.answers.length;
    file.content = MINE;
    writes.answers[0]?.resolve(undefined);
    await settle();
    const onceSaved = readStatus();
    await wait(SAVE_DELAY_S);
    writes.answers[1]?.resolve(undefined);
    await settle();

    expect({
      questions,
      whileSaved,
      onceSaved,
      writes: writes.call.mock.calls.map(([, , content]) => content),
      status: readStatus(),
    }).toEqual({
      questions: [],
      whileSaved: 1,
      onceSaved: 'Unsaved changes',
      writes: [MINE, MORE],
      status: 'Saved',
    });
  });

  it('is saved after the save that runs, even when the news of that save came first', async () => {
    const writes = answerWhenTold<[string, string, string], undefined>();
    const { editor, writeAsAgent } = await setUpEditor({ calls: { writeDevaimFile: writes.call } });
    editor.markdown.value = MINE;
    await wait(SAVE_DELAY_S + 0.01);
    editor.markdown.value = MORE;
    await writeAsAgent(MINE);
    await wait(SAVE_DELAY_S * 2);

    writes.answers[0]?.resolve(undefined);
    await wait(SAVE_DELAY_S + 0.01);

    expect(writes.call.mock.calls.map(([, , content]) => content)).toEqual([MINE, MORE]);
  });

  it('stays when the user takes it back during its save, which is then saved over', async () => {
    const writes = answerWhenTold<[string, string, string], undefined>();
    const { editor, writeAsAgent } = await setUpEditor({ calls: { writeDevaimFile: writes.call } });
    editor.markdown.value = MINE;
    await wait(SAVE_DELAY_S + 0.01);
    editor.markdown.value = MORE;
    await writeAsAgent(MINE);

    editor.markdown.value = NOTES;
    const onceTakenBack = editor.markdown.value;
    writes.answers[0]?.resolve(undefined);
    await wait(SAVE_DELAY_S + 0.01);

    expect({ onceTakenBack, writes: writes.call.mock.calls.map(([, , content]) => content) }).toEqual({
      onceTakenBack: NOTES,
      writes: [MINE, NOTES],
    });
  });

  it('is saved again every 5 s after a save that failed, whose reason stays', async () => {
    const write = vi
      .fn<InvokeApi['writeDevaimFile']>()
      .mockRejectedValueOnce(new Error('ENOSPC'))
      .mockRejectedValueOnce(new Error('EROFS'))
      .mockResolvedValue();
    const { editor, readStatus } = await setUpEditor({ calls: { writeDevaimFile: write } });
    editor.markdown.value = MINE;

    await wait(SAVE_DELAY_S + 0.01);
    const onceFailed = readStatus();
    await wait(RETRY_DELAY_S - 0.1);
    const beforeRetry = write.mock.calls.length;
    await wait(0.2);
    const onceFailedAgain = readStatus();
    await wait(RETRY_DELAY_S);

    expect({ onceFailed, beforeRetry, onceFailedAgain, status: readStatus(), writes: write.mock.calls.length }).toEqual({
      onceFailed: 'Not saved: ENOSPC',
      beforeRetry: 1,
      onceFailedAgain: 'Not saved: EROFS',
      status: 'Saved',
      writes: 3,
    });
  });

  it('is saved at the usual delay when the user types after a save that failed', async () => {
    const write = vi.fn<InvokeApi['writeDevaimFile']>().mockRejectedValueOnce(new Error('ENOSPC')).mockResolvedValue();
    const { editor, readStatus } = await setUpEditor({ calls: { writeDevaimFile: write } });
    editor.markdown.value = MINE;
    await wait(SAVE_DELAY_S + 0.01);

    editor.markdown.value = MORE;
    const onceTyped = readStatus();
    await wait(SAVE_DELAY_S + 0.01);

    expect({ onceTyped, status: readStatus() }).toEqual({ onceTyped: 'Unsaved changes', status: 'Saved' });
  });

  it('is not saved while the file cannot be read first, and says why', async () => {
    const read = vi
      .fn<InvokeApi['readDevaimFile']>()
      .mockResolvedValueOnce(NOTES)
      .mockRejectedValueOnce(new Error('EACCES'))
      .mockResolvedValue(NOTES);
    const { editor, readStatus, listWrites } = await setUpEditor({ calls: { readDevaimFile: read } });
    editor.markdown.value = MINE;

    await wait(SAVE_DELAY_S + 0.01);
    const onceFailed = { writes: listWrites(), status: readStatus() };
    await wait(RETRY_DELAY_S);

    expect({ onceFailed, writes: listWrites() }).toEqual({ onceFailed: { writes: [], status: 'Not saved: EACCES' }, writes: [MINE] });
  });

  it('creates the file again when the agent deleted it', async () => {
    const { editor, writeAsAgent, listWrites } = await setUpEditor();
    await writeAsAgent(null);
    const onceDeleted = editor.markdown.value;

    editor.markdown.value = MINE;
    await wait(SAVE_DELAY_S + 0.01);

    expect({ onceDeleted, writes: listWrites() }).toEqual({ onceDeleted: NOTES, writes: [MINE] });
  });
});

describe('what the agent writes', () => {
  it('is news until the user types and saves', async () => {
    const { editor, readStatus, writeAsAgent } = await setUpEditor();
    await writeAsAgent(AGENT);

    editor.markdown.value = MINE;
    await wait(SAVE_DELAY_S + 0.01);

    expect(readStatus()).toBe('Saved');
  });

  it('shows at once while the user has nothing to save', async () => {
    const { editor, readStatus, writeAsAgent, listWrites } = await setUpEditor();

    await writeAsAgent(AGENT);
    await wait(10);

    expect({ markdown: editor.markdown.value, status: readStatus(), question: editor.agentVersion.value, writes: listWrites() }).toEqual({
      markdown: AGENT,
      status: 'Updated by the agent',
      question: null,
      writes: [],
    });
  });

  it('shows even when it is the text that was last saved', async () => {
    const { editor, writeAsAgent } = await setUpEditor();
    editor.markdown.value = MINE;
    await wait(SAVE_DELAY_S + 0.01);
    await writeAsAgent(AGENT);

    await writeAsAgent(MINE);

    expect(editor.markdown.value).toBe(MINE);
  });

  it('waits for the choice of the user, whose text is not saved meanwhile', async () => {
    const { editor, readStatus, listWrites } = await setUpQuestion();

    editor.markdown.value = MORE;
    await wait(10);

    expect({ markdown: editor.markdown.value, status: readStatus(), question: editor.agentVersion.value, writes: listWrites() }).toEqual({
      markdown: MORE,
      status: 'Unsaved changes',
      question: AGENT,
      writes: [],
    });
  });

  it('is asked about when the user typed what the editor has not reported yet', async () => {
    const { editor, typed, writeAsAgent } = await setUpEditor();
    typed.value = MINE;

    await writeAsAgent(AGENT);

    expect({ markdown: editor.markdown.value, question: editor.agentVersion.value }).toEqual({ markdown: MINE, question: AGENT });
  });

  it('is asked about rather than replaced when the window has not heard of it yet', async () => {
    const { editor, file, writeAsAgent, listWrites } = await setUpEditor();
    editor.markdown.value = MINE;

    await writeAsAgent(AGENT, { isHeard: false });
    await wait(SAVE_DELAY_S + 0.01);

    expect({ question: editor.agentVersion.value, inFile: file.content, writes: listWrites() }).toEqual({
      question: AGENT,
      inFile: AGENT,
      writes: [],
    });
  });

  it('is asked about still when the file cannot be read as the tab shows again', async () => {
    const read = vi.fn<InvokeApi['readDevaimFile']>().mockResolvedValueOnce(NOTES).mockRejectedValue(new Error('EACCES'));
    const { editor, isShown, writeAsAgent } = await setUpEditor({ calls: { readDevaimFile: read } });
    editor.markdown.value = MINE;
    await writeAsAgent(AGENT);
    isShown.value = false;
    await settle();

    isShown.value = true;
    await settle();

    expect({ question: editor.agentVersion.value, reads: read.mock.calls.length }).toEqual({ question: AGENT, reads: 2 });
  });

  it('is asked about as it is now when the agent goes on writing', async () => {
    const { editor, writeAsAgent } = await setUpQuestion();

    await writeAsAgent(AGENT_AGAIN);

    expect(editor.agentVersion.value).toBe(AGENT_AGAIN);
  });

  it('is asked about no more once the file is back as it was, and the text of the user is saved', async () => {
    const { editor, writeAsAgent, listWrites } = await setUpQuestion();

    await writeAsAgent(NOTES);
    const question = editor.agentVersion.value;
    await wait(SAVE_DELAY_S + 0.01);

    expect({ question, writes: listWrites() }).toEqual({ question: null, writes: [MINE] });
  });

  it('shows once the user takes the text back, as there is nothing left to choose', async () => {
    const { editor, readStatus, listWrites } = await setUpQuestion();

    editor.markdown.value = NOTES;
    await wait(10);

    expect({
      markdown: editor.markdown.value,
      status: readStatus(),
      question: editor.agentVersion.value,
      writes: listWrites(),
      kept: readKept(),
    }).toEqual({ markdown: AGENT, status: 'Updated by the agent', question: null, writes: [], kept: null });
  });

  it('is asked about no more once it is the text of the user, which needs no save', async () => {
    const { editor, readStatus, writeAsAgent, listWrites } = await setUpQuestion();

    await writeAsAgent(MINE);
    await wait(10);

    expect({ question: editor.agentVersion.value, status: readStatus(), writes: listWrites(), kept: readKept() }).toEqual({
      question: null,
      status: 'Saved',
      writes: [],
      kept: null,
    });
  });
});

describe('the choice of the user', () => {
  it('loads what the file holds now, not what it held when the question came', async () => {
    const { editor, loaded, readStatus, writeAsAgent } = await setUpQuestion();
    await writeAsAgent(NOTES, { isHeard: false });

    await editor.loadAgentVersion();

    expect({ loaded, markdown: editor.markdown.value, status: readStatus() }).toEqual({
      loaded: [NOTES],
      markdown: NOTES,
      status: 'Loaded the agent version',
    });
  });

  it.each([
    { meanwhile: 'types', act: (editor: DocumentEditor) => (editor.markdown.value = MORE), markdown: MORE, question: AGENT },
    {
      meanwhile: 'chooses to keep the text',
      act: (editor: DocumentEditor) => {
        editor.keepMine();
      },
      markdown: MINE,
      question: null,
    },
  ])('loads nothing when the user $meanwhile while the file is read', async ({ act, markdown, question }) => {
    const { editor, loaded } = await setUpQuestion();

    const loading = editor.loadAgentVersion();
    act(editor);
    await loading;
    await settle();

    expect({ loaded, markdown: editor.markdown.value, question: editor.agentVersion.value }).toEqual({ loaded: [], markdown, question });
  });

  it('loads nothing over what the editor has not reported yet, typed while the file is read', async () => {
    const { editor, loaded, typed } = await setUpQuestion();

    const loading = editor.loadAgentVersion();
    typed.value = MORE;
    await loading;

    expect({ loaded, markdown: editor.markdown.value }).toEqual({ loaded: [], markdown: MORE });
  });

  it('loads nothing once the tab closed, which keeps the text and the question', async () => {
    const { editor, loaded, close } = await setUpQuestion();

    const loading = editor.loadAgentVersion();
    await close();
    await loading;

    expect({ loaded, kept: readKept() }).toEqual({ loaded: [], kept: { markdown: MINE, base: NOTES } });
  });

  it('loads the last version known of a file that is gone since', async () => {
    const { editor, loaded, writeAsAgent } = await setUpQuestion();
    await writeAsAgent(null, { isHeard: false });

    await editor.loadAgentVersion();

    expect(loaded).toEqual([AGENT]);
  });

  it('keeps the question when the file cannot be read, and says why', async () => {
    const read = vi.fn<InvokeApi['readDevaimFile']>().mockResolvedValueOnce(NOTES).mockRejectedValue(new Error('EACCES'));
    const { editor, loaded, readStatus, writeAsAgent } = await setUpEditor({ calls: { readDevaimFile: read } });
    editor.markdown.value = MINE;
    await writeAsAgent(AGENT);

    await editor.loadAgentVersion();

    expect({ loaded, question: editor.agentVersion.value, markdown: editor.markdown.value, status: readStatus() }).toEqual({
      loaded: [],
      question: AGENT,
      markdown: MINE,
      status: 'Not saved: EACCES',
    });
  });

  it('takes the version of the agent in place of the text', async () => {
    const { editor, loaded, readStatus, listWrites } = await setUpQuestion();

    await editor.loadAgentVersion();
    await wait(10);

    expect({
      loaded,
      markdown: editor.markdown.value,
      status: readStatus(),
      question: editor.agentVersion.value,
      writes: listWrites(),
      kept: readKept(),
    }).toEqual({
      loaded: [AGENT],
      markdown: AGENT,
      status: 'Loaded the agent version',
      question: null,
      writes: [],
      kept: null,
    });
  });

  it('saves the text at once over the version of the agent, with what was just typed', async () => {
    const { editor, typed, readStatus, listWrites } = await setUpQuestion();
    typed.value = MORE;

    editor.keepMine();
    const question = editor.agentVersion.value;
    await settle();

    expect({ question, writes: listWrites(), status: readStatus() }).toEqual({ question: null, writes: [MORE], status: 'Saved' });
  });

  it('is asked again when the agent wrote since the question, unheard', async () => {
    const { editor, writeAsAgent, listWrites } = await setUpQuestion();
    await writeAsAgent(AGENT_AGAIN, { isHeard: false });

    editor.keepMine();
    await settle();

    expect({ question: editor.agentVersion.value, writes: listWrites() }).toEqual({ question: AGENT_AGAIN, writes: [] });
  });

  it('changes nothing once the question is gone', async () => {
    const { editor, loaded, listWrites } = await setUpEditor();

    await editor.loadAgentVersion();
    editor.keepMine();
    await wait(10);

    expect({ loaded, markdown: editor.markdown.value, writes: listWrites() }).toEqual({ loaded: [], markdown: NOTES, writes: [] });
  });
});

describe('the text that is not in the file yet', () => {
  it('is kept on this computer until it is saved', async () => {
    const { editor } = await setUpEditor();

    editor.markdown.value = MINE;
    const beforeSave = readKept();
    await wait(SAVE_DELAY_S + 0.01);

    expect({ beforeSave, onceSaved: readKept() }).toEqual({ beforeSave: { markdown: MINE, base: NOTES }, onceSaved: null });
  });

  it('is kept as the window goes, with what the editor has not reported yet', async () => {
    const { typed } = await setUpEditor();
    typed.value = MINE;

    window.dispatchEvent(new Event('pagehide'));

    expect(readKept()).toEqual({ markdown: MINE, base: NOTES });
  });

  it('is there when the file opens again, and is saved', async () => {
    createUnsavedTextStore().write(PROJECT.id, FILE, { markdown: MINE, base: NOTES });

    const { editor, readStatus, listWrites } = await setUpEditor();
    const opened = { markdown: editor.markdown.value, status: readStatus(), question: editor.agentVersion.value };
    await wait(SAVE_DELAY_S + 0.01);

    expect({ opened, writes: listWrites() }).toEqual({
      opened: { markdown: MINE, status: 'Unsaved changes', question: null },
      writes: [MINE],
    });
  });

  it('is asked about when the file opens again with another version', async () => {
    createUnsavedTextStore().write(PROJECT.id, FILE, { markdown: MINE, base: NOTES });

    const { editor, listWrites } = await setUpEditor({ inFile: AGENT });
    await wait(10);

    expect({ markdown: editor.markdown.value, question: editor.agentVersion.value, writes: listWrites() }).toEqual({
      markdown: MINE,
      question: AGENT,
      writes: [],
    });
  });

  it('is forgotten when the file that opens holds it already', async () => {
    createUnsavedTextStore().write(PROJECT.id, FILE, { markdown: MINE, base: NOTES });

    const { readStatus } = await setUpEditor({ inFile: MINE });

    expect({ status: readStatus(), kept: readKept() }).toEqual({ status: 'Saved', kept: null });
  });
});

describe('a save that the screen asks for', () => {
  it('writes the text at once, with what the editor has not reported yet', async () => {
    const { editor, typed, readRefusal, listWrites } = await setUpEditor();
    editor.markdown.value = MINE;
    typed.value = MORE;

    const isSaved = await editor.saveNow();
    await wait(SAVE_DELAY_S);

    expect({ isSaved, writes: listWrites(), refusal: readRefusal() }).toEqual({ isSaved: true, writes: [MORE], refusal: null });
  });

  it.each([
    { state: 'nothing to save', inFile: NOTES },
    { state: 'an empty text and no file', inFile: null },
  ])('writes nothing with $state', async ({ inFile }) => {
    const { editor, listWrites } = await setUpEditor({ inFile });

    const isSaved = await editor.saveNow();

    expect({ isSaved, writes: listWrites() }).toEqual({ isSaved: true, writes: [] });
  });

  it('waits for nothing before the file is read, when this computer keeps no text', async () => {
    const reads = answerWhenTold<[string, string], string | null>();
    const { editor, listWrites } = await setUpEditor({ calls: { readDevaimFile: reads.call } });

    const isSaved = await editor.saveNow();

    expect({ isSaved, reads: reads.answers.length, writes: listWrites() }).toEqual({ isSaved: true, reads: 1, writes: [] });
  });

  it.each([
    { state: 'as it was', inFile: NOTES, isSaved: true, writes: [MINE], refusal: null },
    {
      state: 'with another version',
      inFile: AGENT,
      isSaved: false,
      writes: [],
      refusal: 'The agent changed this file while you were editing it. Load the agent version or keep yours first.',
    },
  ])('writes the text kept on this computer before the file is read, which comes $state', async ({ inFile, isSaved, writes, refusal }) => {
    createUnsavedTextStore().write(PROJECT.id, FILE, { markdown: MINE, base: NOTES });
    const reads = answerWhenTold<[string, string], string | null>();
    const { editor, listWrites, readRefusal } = await setUpEditor({ calls: { readDevaimFile: reads.call } });

    const saving = editor.saveNow();
    await settle();
    for (const read of reads.answers) read.resolve(inFile);

    expect({ isSaved: await saving, writes: listWrites(), refusal: readRefusal(), markdown: editor.markdown.value }).toEqual({
      isSaved,
      writes,
      refusal,
      markdown: MINE,
    });
  });

  it('is refused with a text kept on this computer while the file cannot be read, until it is', async () => {
    createUnsavedTextStore().write(PROJECT.id, FILE, { markdown: MINE, base: NOTES });
    const { editor, readRefusal, readStatus, writeAsAgent } = await setUpEditor({
      calls: { readDevaimFile: () => Promise.reject(new Error('EACCES')) },
    });

    const isSaved = await editor.saveNow();
    const onceRefused = { refusal: readRefusal(), kept: readKept() };
    await writeAsAgent(AGENT);
    editor.markReady();

    expect({ isSaved, onceRefused, refusal: readRefusal(), status: readStatus() }).toEqual({
      isSaved: false,
      onceRefused: { refusal: 'Not saved: EACCES', kept: { markdown: MINE, base: NOTES } },
      refusal: null,
      status: 'Unsaved changes',
    });
  });

  it('is done when the agent wrote the text of the user already, unheard', async () => {
    const { editor, listWrites, writeAsAgent } = await setUpEditor();
    editor.markdown.value = MINE;
    await writeAsAgent(MINE, { isHeard: false });

    const isSaved = await editor.saveNow();

    expect(isSaved).toBe(true);
    expect(listWrites()).toEqual([]);
  });

  it('is done when it writes what the user typed while it read the file', async () => {
    const reads = answerWhenTold<[string, string], string | null>();
    const readDevaimFile = vi.fn<InvokeApi['readDevaimFile']>(reads.call).mockResolvedValueOnce(NOTES);
    const { editor, listWrites, readRefusal } = await setUpEditor({ calls: { readDevaimFile } });
    editor.markdown.value = MINE;
    const saving = editor.saveNow();
    await settle();
    editor.markdown.value = MORE;

    reads.answers[0]?.resolve(NOTES);

    expect({ isSaved: await saving, writes: listWrites(), refusal: readRefusal() }).toEqual({
      isSaved: true,
      writes: [MORE],
      refusal: null,
    });
  });

  it('comes after the save that runs, with what was typed since', async () => {
    const writes = answerWhenTold<[string, string, string], undefined>();
    const { editor, file } = await setUpEditor({ calls: { writeDevaimFile: writes.call } });
    editor.markdown.value = MINE;
    await wait(SAVE_DELAY_S);
    editor.markdown.value = MORE;
    const saving = editor.saveNow();
    await settle();
    const whileFirstRuns = writes.answers.length;

    file.content = MINE;
    writes.answers[0]?.resolve(undefined);
    await settle();
    writes.answers[1]?.resolve(undefined);

    expect({ whileFirstRuns, isSaved: await saving, writes: writes.call.mock.calls.map(([, , content]) => content) }).toEqual({
      whileFirstRuns: 1,
      isSaved: true,
      writes: [MINE, MORE],
    });
  });

  it('is done once the text of that moment is saved, not what the user types meanwhile', async () => {
    const writes = answerWhenTold<[string, string, string], undefined>();
    const { editor, readRefusal } = await setUpEditor({ calls: { writeDevaimFile: writes.call } });
    editor.markdown.value = MINE;
    const saving = editor.saveNow();
    await settle();
    editor.markdown.value = MORE;

    writes.answers[0]?.resolve(undefined);

    expect({ isSaved: await saving, refusal: readRefusal(), markdown: editor.markdown.value }).toEqual({
      isSaved: true,
      refusal: null,
      markdown: MORE,
    });
  });

  it('is refused while the user must choose a version, heard of or not, until the choice is made', async () => {
    const { editor, listWrites, readRefusal, writeAsAgent } = await setUpEditor();
    editor.markdown.value = MINE;
    await writeAsAgent(AGENT, { isHeard: false });

    const isSaved = await editor.saveNow();
    const isSavedAgain = await editor.saveNow();
    const onceRefused = { refusal: readRefusal(), refusals: editor.refusals.value, writes: listWrites() };
    editor.keepMine();
    await settle();

    expect({ isSaved, isSavedAgain, onceRefused, refusal: readRefusal(), writes: listWrites() }).toEqual({
      isSaved: false,
      isSavedAgain: false,
      onceRefused: {
        refusal: 'The agent changed this file while you were editing it. Load the agent version or keep yours first.',
        refusals: 2,
        writes: [],
      },
      refusal: null,
      writes: [MINE],
    });
  });

  it('is refused when it fails, with the reason, until a save works', async () => {
    const write = vi.fn<InvokeApi['writeDevaimFile']>().mockRejectedValueOnce(new Error('ENOSPC')).mockResolvedValue();
    const { editor, readRefusal } = await setUpEditor({ calls: { writeDevaimFile: write } });
    editor.markdown.value = MINE;

    const isSaved = await editor.saveNow();
    const refusal = readRefusal();
    await wait(RETRY_DELAY_S);

    expect({ isSaved, refusal, refusalOnceSaved: readRefusal() }).toEqual({
      isSaved: false,
      refusal: 'Not saved: ENOSPC',
      refusalOnceSaved: null,
    });
  });
});

describe('useHasUnsavedText', () => {
  it.each([
    { kept: FILE, expected: true },
    { kept: 'issue.md', expected: false },
  ])('is $expected for the investigation when this computer keeps a text of $kept', async ({ kept, expected }) => {
    createUnsavedTextStore().write(PROJECT.id, kept, { markdown: MINE, base: NOTES });

    const hasUnsavedText = await createScreenApp().mountComposable(() => useHasUnsavedText(PROJECT.id));

    expect(hasUnsavedText(FILE)).toBe(expected);
  });
});

describe('the editor of a project that closes', () => {
  it('saves what was just typed', async () => {
    const { typed, listWrites, close } = await setUpEditor();
    typed.value = MINE;

    await close();

    expect({ writes: listWrites(), kept: readKept() }).toEqual({ writes: [MINE], kept: null });
  });

  it('keeps the text that waits for the choice of the user, and replaces nothing', async () => {
    const { listWrites, close } = await setUpQuestion();

    await close();
    await wait(10);

    expect({ writes: listWrites(), kept: readKept() }).toEqual({ writes: [], kept: { markdown: MINE, base: NOTES } });
  });

  it('keeps the text that cannot be saved, and tries no more', async () => {
    const write = vi.fn<InvokeApi['writeDevaimFile']>().mockRejectedValue(new Error('ENOSPC'));
    const { editor, close } = await setUpEditor({ calls: { writeDevaimFile: write } });
    editor.markdown.value = MINE;

    await close();
    await wait(30);

    expect({ writes: write.mock.calls.length, kept: readKept() }).toEqual({ writes: 1, kept: { markdown: MINE, base: NOTES } });
  });

  it('forgets the text of a project that was deleted, and writes nothing, even what was just typed', async () => {
    const { app, editor, typed, listWrites, close } = await setUpEditor();
    editor.markdown.value = MINE;
    typed.value = MORE;
    await deleteProject(app.data, PROJECT.id);

    await close();

    expect({ writes: listWrites(), kept: readKept() }).toEqual({ writes: [], kept: null });
  });

  it('leaves alone a later text, which the tab opened again keeps', async () => {
    const writes = answerWhenTold<[string, string, string], undefined>();
    const { editor, close } = await setUpEditor({ calls: { writeDevaimFile: writes.call } });
    editor.markdown.value = MINE;
    await wait(SAVE_DELAY_S + 0.01);
    await close();
    const later = { markdown: MORE, base: NOTES };
    createUnsavedTextStore().write(PROJECT.id, FILE, later);

    writes.answers[0]?.resolve(undefined);
    await settle();

    expect(readKept()).toEqual(later);
  });

  it('keeps nothing of a project deleted during a save', async () => {
    const writes = answerWhenTold<[string, string, string], undefined>();
    const { app, editor, file, close } = await setUpEditor({ calls: { writeDevaimFile: writes.call } });
    editor.markdown.value = MINE;
    await wait(SAVE_DELAY_S + 0.01);
    editor.markdown.value = MORE;
    await deleteProject(app.data, PROJECT.id);
    await close();

    file.content = MINE;
    writes.answers[0]?.resolve(undefined);
    await wait(10);

    expect({ writes: writes.call.mock.calls.length, kept: readKept() }).toEqual({ writes: 1, kept: null });
  });

  it('saves what was typed during the save that runs, once it ends', async () => {
    const writes = answerWhenTold<[string, string, string], undefined>();
    const { editor, file, close } = await setUpEditor({ calls: { writeDevaimFile: writes.call } });
    editor.markdown.value = MINE;
    await wait(SAVE_DELAY_S + 0.01);
    editor.markdown.value = MORE;
    await close();

    file.content = MINE;
    writes.answers[0]?.resolve(undefined);
    await settle();
    writes.answers[1]?.resolve(undefined);
    await settle();

    expect({ writes: writes.call.mock.calls.map(([, , content]) => content), kept: readKept() }).toEqual({
      writes: [MINE, MORE],
      kept: null,
    });
  });

  it('listens to the window no more', async () => {
    const { typed, close } = await setUpEditor();
    await close();
    typed.value = MINE;

    window.dispatchEvent(new Event('pagehide'));

    // Asked to report, the editor would have emptied it.
    expect(typed.value).toBe(MINE);
  });
});
