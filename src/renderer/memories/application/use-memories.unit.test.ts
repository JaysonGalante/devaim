import { describe, expect, it, vi } from 'vitest';
import { defineComponent } from 'vue';
import type { InvokeApi, MemoryList, MemorySummary, NewMemory } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateMemoryList, generateMemorySummary } from '#test-support/generators/memory.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { readMemoriesAgain } from './queries.ts';
import { useMemories } from './use-memories.ts';

const CI = generateMemorySummary({ fileName: 'keep-ci-green.md', name: 'keep-ci-green' });
const PRS = generateMemorySummary({ fileName: 'prefer-small-prs.md', name: 'prefer-small-prs' });
const LIST = generateMemoryList({ memories: [PRS, CI] });
const RELEASE = generateMemorySummary({ fileName: 'release-day.md', name: 'release-day' });
const NEW_MEMORY: NewMemory = { name: 'release-day', type: 'project', description: 'When we release', body: 'On Mondays.' };
const READ_FAILURE = new Error('EACCES: permission denied, scandir');

async function setUp(calls: Partial<InvokeApi>) {
  const app = createScreenApp({ devaim: createFakeDevaim({ listMemories: () => Promise.resolve(LIST), ...calls }) });
  let memories: ReturnType<typeof useMemories> | undefined;
  const { mounted } = await app.mountScreen(
    defineComponent(() => {
      memories = useMemories();
      return () => null;
    }),
    {},
  );
  if (!memories) throw new Error('The screen did not call useMemories().');
  return { app, mounted, memories };
}

async function setUpWithList(calls: Partial<InvokeApi>) {
  const set = await setUp(calls);
  await vi.waitFor(() => {
    expect(set.memories.list.value).toEqual(LIST);
  });
  return set;
}

// What the editor shows, without the time its content was read.
function readEditor({ editor, selectedFileName, content, isSaving, isDeleting, isCreating }: ReturnType<typeof useMemories>) {
  const { readAt, ...shown } = editor.value.kind === 'open' ? editor.value : { ...editor.value, readAt: null };
  return {
    editor: { ...shown, ...(readAt === null ? {} : { isReadAtSet: readAt > 0 }) },
    selectedFileName: selectedFileName.value,
    content: content.value,
    isSaving: isSaving.value,
    isDeleting: isDeleting.value,
    isCreating: isCreating.value,
  };
}

function withoutIds(state: ReturnType<typeof readEditor>) {
  return { ...state, editor: Object.fromEntries(Object.entries(state.editor).filter(([key]) => key !== 'id')) };
}

async function openMemory(memories: ReturnType<typeof useMemories>, memory: MemorySummary) {
  memories.open(memory);
  await vi.waitFor(() => {
    expect(memories.editor.value).toMatchObject({ kind: 'open', memory });
  });
}

describe('useMemories', () => {
  it('reads the memories, has none until the main process answers, and shows nothing open', async () => {
    const { call: listMemories, answers } = answerWhenTold<[], MemoryList>();
    const { memories } = await setUp({ listMemories });
    const beforeAnswer = { list: memories.list.value, readError: memories.readError.value, ...readEditor(memories) };

    answers[0]?.resolve(LIST);

    await vi.waitFor(() => {
      expect(memories.list.value).toEqual(LIST);
    });
    expect({ beforeAnswer, reads: listMemories.mock.calls.length }).toEqual({
      beforeAnswer: {
        list: undefined,
        readError: null,
        editor: { kind: 'empty', isDeleted: false },
        selectedFileName: null,
        content: '',
        isSaving: false,
        isDeleting: false,
        isCreating: false,
      },
      reads: 1,
    });
  });

  it('says why the memories could not be read, keeps the last ones read, until a read succeeds', async () => {
    const listMemories = vi
      .fn<() => Promise<MemoryList>>()
      .mockResolvedValueOnce(LIST)
      .mockRejectedValueOnce(READ_FAILURE)
      .mockResolvedValueOnce({ ...LIST, memories: [CI] });
    const { app, memories } = await setUpWithList({ listMemories });

    await readMemoriesAgain(app.data.queryClient);
    await vi.waitFor(() => {
      expect(memories.readError.value).toBe(READ_FAILURE);
    });
    const failed = memories.list.value;
    await readMemoriesAgain(app.data.queryClient);

    await vi.waitFor(() => {
      expect({ list: memories.list.value?.memories, readError: memories.readError.value }).toEqual({ list: [CI], readError: null });
    });
    expect(failed).toEqual(LIST);
  });

  it('selects a memory at once, and opens it once its content is read, which it reads each time', async () => {
    const { call: readMemory, answers } = answerWhenTold<[string], string>();
    const { memories } = await setUpWithList({ readMemory });

    memories.open(CI);
    const beforeAnswer = readEditor(memories);
    answers[0]?.resolve('Run npm test.');
    await vi.waitFor(() => {
      expect(memories.editor.value.kind).toBe('open');
    });
    const opened = withoutIds(readEditor(memories));
    memories.content.value = 'Edited, not saved';
    memories.open(CI);
    answers[1]?.resolve('Run npm test, again.');
    await vi.waitFor(() => {
      expect(memories.content.value).toBe('Run npm test, again.');
    });

    expect({ beforeAnswer, opened, reads: readMemory.mock.calls }).toEqual({
      beforeAnswer: {
        editor: { kind: 'empty', isDeleted: false },
        selectedFileName: 'keep-ci-green.md',
        content: '',
        isSaving: false,
        isDeleting: false,
        isCreating: false,
      },
      opened: {
        editor: { kind: 'open', memory: CI, isReadAtSet: true, outcome: null, outcomes: 0 },
        selectedFileName: 'keep-ci-green.md',
        content: 'Run npm test.',
        isSaving: false,
        isDeleting: false,
        isCreating: false,
      },
      reads: [['keep-ci-green.md'], ['keep-ci-green.md']],
    });
  });

  it.each([
    { order: 'the last first', answered: [1, 0] },
    { order: 'the first first', answered: [0, 1] },
  ])('opens the memory the user opened last, whichever answers first: $order', async ({ answered }) => {
    const { call: readMemory, answers } = answerWhenTold<[string], string>();
    const { memories } = await setUpWithList({ readMemory });
    memories.open(CI);
    memories.open(PRS);

    for (const index of answered) {
      answers[index]?.resolve(index === 0 ? 'CI content' : 'PR content');
      await vi.waitFor(() => {
        expect(readMemory).toHaveBeenCalledTimes(2);
      });
    }

    await vi.waitFor(() => {
      expect(memories.editor.value).toMatchObject({ kind: 'open', memory: PRS });
    });
    expect({ selectedFileName: memories.selectedFileName.value, content: memories.content.value }).toEqual({
      selectedFileName: 'prefer-small-prs.md',
      content: 'PR content',
    });
  });

  it('says why a memory could not be opened, under its name, unless the user opened another meanwhile', async () => {
    const failure = new Error('EACCES: permission denied, open');
    const { call: readMemory, answers } = answerWhenTold<[string], string>();
    const { memories } = await setUpWithList({ readMemory });

    memories.open(CI);
    answers[0]?.reject(failure);
    await vi.waitFor(() => {
      expect(memories.editor.value.kind).toBe('unreadable');
    });
    const unreadable = withoutIds(readEditor(memories));
    memories.open(PRS);
    memories.open(CI);
    answers[1]?.reject(failure);
    answers[2]?.resolve('CI content');

    await vi.waitFor(() => {
      expect(memories.editor.value.kind).toBe('open');
    });
    expect(unreadable.editor).toEqual({ kind: 'unreadable', memory: CI, error: failure });
  });

  it('shows the form of a new memory afresh each time, with no memory selected, and keeps it when a memory opened before answers', async () => {
    const { call: readMemory, answers } = answerWhenTold<[string], string>();
    const { memories } = await setUpWithList({ readMemory });
    memories.open(CI);

    memories.showNewMemoryForm();
    const first = memories.editor.value;
    answers[0]?.resolve('CI content');
    await new Promise((resolve) => setTimeout(resolve, 0));
    const afterAnswer = memories.editor.value;
    memories.showNewMemoryForm();
    const second = memories.editor.value;

    expect({
      first: withoutIds(readEditor(memories)).editor,
      isFirstKept: afterAnswer === first,
      isSecondAfresh: first.kind === 'new' && second.kind === 'new' && second.id !== first.id,
      selectedFileName: memories.selectedFileName.value,
      content: memories.content.value,
    }).toEqual({
      first: { kind: 'new', createError: null, failures: 0 },
      isFirstKept: true,
      isSecondAfresh: true,
      selectedFileName: null,
      content: '',
    });
  });
});

describe('the changes of useMemories', () => {
  it('saves what the user typed in the memory open, busy until the list is read again, then says it is saved', async () => {
    const { call: writeMemory, answers } = answerWhenTold<[string, string], undefined>();
    const listMemories = vi.fn<() => Promise<MemoryList>>().mockResolvedValue(LIST);
    const { memories } = await setUpWithList({ listMemories, readMemory: () => Promise.resolve('CI content'), writeMemory });
    await openMemory(memories, CI);

    memories.content.value = 'CI content, edited';
    memories.save();
    await vi.waitFor(() => {
      expect(writeMemory).toHaveBeenCalledTimes(1);
    });
    const whileSaving = withoutIds(readEditor(memories));
    answers[0]?.resolve(undefined);

    await vi.waitFor(() => {
      expect(memories.editor.value).toMatchObject({ outcome: 'saved' });
    });
    expect({
      whileSaving,
      isSaving: memories.isSaving.value,
      calls: writeMemory.mock.calls,
      reads: listMemories.mock.calls.length,
    }).toEqual({
      whileSaving: {
        editor: { kind: 'open', memory: CI, isReadAtSet: true, outcome: null, outcomes: 0 },
        selectedFileName: 'keep-ci-green.md',
        content: 'CI content, edited',
        isSaving: true,
        isDeleting: false,
        isCreating: false,
      },
      isSaving: false,
      calls: [['keep-ci-green.md', 'CI content, edited']],
      reads: 2,
    });
  });

  it('says why a save failed, keeps what the user typed, and says it is saved after the next save', async () => {
    const failure = new Error('The memory keep-ci-green.md does not exist.');
    const writeMemory = vi.fn<InvokeApi['writeMemory']>().mockRejectedValueOnce(failure).mockResolvedValueOnce(undefined);
    const { memories } = await setUpWithList({ readMemory: () => Promise.resolve('CI content'), writeMemory });
    await openMemory(memories, CI);
    memories.content.value = 'Edited';

    memories.save();
    await vi.waitFor(() => {
      expect(memories.editor.value).toMatchObject({ outcome: failure });
    });
    const failed = { content: memories.content.value, isSaving: memories.isSaving.value };
    memories.save();

    await vi.waitFor(() => {
      expect(memories.editor.value).toMatchObject({ outcome: 'saved' });
    });
    expect({ failed, outcomes: memories.editor.value.kind === 'open' && memories.editor.value.outcomes }).toEqual({
      failed: { content: 'Edited', isSaving: false },
      outcomes: 2,
    });
  });

  it('ends a save or a deletion in the memory it was made from: another memory opened meanwhile shows nothing of it', async () => {
    const { call: writeMemory, answers: saves } = answerWhenTold<[string, string], undefined>();
    const { call: deleteMemory, answers: deletions } = answerWhenTold<[string], boolean>();
    const { memories } = await setUpWithList({ readMemory: (fileName) => Promise.resolve(`# ${fileName}`), writeMemory, deleteMemory });
    await openMemory(memories, CI);
    memories.save();
    await openMemory(memories, PRS);
    memories.deleteOpenMemory();
    await openMemory(memories, CI);
    const whileRunning = { isSaving: memories.isSaving.value, isDeleting: memories.isDeleting.value };

    saves[0]?.reject(new Error('Disk full'));
    deletions[0]?.resolve(true);
    await vi.waitFor(() => {
      expect(memories.list.value).toEqual(LIST);
    });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect({ whileRunning, ...withoutIds(readEditor(memories)) }).toEqual({
      whileRunning: { isSaving: false, isDeleting: false },
      editor: { kind: 'open', memory: CI, isReadAtSet: true, outcome: null, outcomes: 0 },
      selectedFileName: 'keep-ci-green.md',
      content: '# keep-ci-green.md',
      isSaving: false,
      isDeleting: false,
      isCreating: false,
    });
  });

  it.each([
    {
      change: 'save',
      run: (memories: ReturnType<typeof useMemories>) => {
        memories.save();
      },
      method: 'writeMemory',
      args: ['keep-ci-green.md', '# keep-ci-green.md'],
    },
    {
      change: 'deletion',
      run: (memories: ReturnType<typeof useMemories>) => {
        memories.deleteOpenMemory();
      },
      method: 'deleteMemory',
      args: ['keep-ci-green.md'],
    },
  ] as const)('makes the $change of the memory open, not of the one selected while its read runs', async ({ run, method, args }) => {
    const { call: readMemory, answers } = answerWhenTold<[string], string>();
    const writeMemory = vi.fn<InvokeApi['writeMemory']>(() => Promise.resolve());
    const deleteMemory = vi.fn<InvokeApi['deleteMemory']>(() => Promise.resolve(false));
    const { app, memories } = await setUpWithList({ readMemory, writeMemory, deleteMemory });
    memories.open(CI);
    answers[0]?.resolve('# keep-ci-green.md');
    await vi.waitFor(() => {
      expect(memories.editor.value.kind).toBe('open');
    });
    memories.open(PRS);

    run(memories);

    await vi.waitFor(() => {
      expect(app.devaim[method]).toHaveBeenCalledWith(...args);
    });
    expect({ selected: memories.selectedFileName.value, shown: memories.editor.value }).toMatchObject({
      selected: 'prefer-small-prs.md',
      shown: { kind: 'open', memory: CI },
    });
  });

  it.each([
    {
      answer: 'confirmed',
      deleteMemory: () => Promise.resolve(true),
      shown: { editor: { kind: 'empty', isDeleted: true }, selectedFileName: null },
    },
    {
      answer: 'not confirmed',
      deleteMemory: () => Promise.resolve(false),
      shown: { editor: { kind: 'open', memory: CI, isReadAtSet: true, outcome: null, outcomes: 0 }, selectedFileName: 'keep-ci-green.md' },
    },
    {
      answer: 'failed',
      deleteMemory: () => Promise.reject(new Error('EACCES: permission denied, rm')),
      shown: {
        editor: { kind: 'open', memory: CI, isReadAtSet: true, outcome: new Error('EACCES: permission denied, rm'), outcomes: 1 },
        selectedFileName: 'keep-ci-green.md',
      },
    },
  ])('deletes the memory open once the main process confirms it, $answer', async ({ deleteMemory, shown }) => {
    const { memories } = await setUpWithList({ readMemory: () => Promise.resolve('CI content'), deleteMemory });
    await openMemory(memories, CI);

    memories.deleteOpenMemory();
    await vi.waitFor(() => {
      expect(memories.isDeleting.value).toBe(false);
    });
    await new Promise((resolve) => setTimeout(resolve, 0));

    const { editor, selectedFileName } = withoutIds(readEditor(memories));
    expect({ editor, selectedFileName }).toEqual(shown);
  });

  it('is busy while the memory open is deleted, the confirmation of the main process included', async () => {
    const { call: deleteMemory, answers } = answerWhenTold<[string], boolean>();
    const { memories } = await setUpWithList({ readMemory: () => Promise.resolve('CI content'), deleteMemory });
    await openMemory(memories, CI);

    memories.deleteOpenMemory();
    await vi.waitFor(() => {
      expect(deleteMemory).toHaveBeenCalledWith('keep-ci-green.md');
    });
    const whileDeleting = memories.isDeleting.value;
    answers[0]?.resolve(false);

    await vi.waitFor(() => {
      expect(memories.isDeleting.value).toBe(false);
    });
    expect(whileDeleting).toBe(true);
  });

  it('creates the memory of the form, busy until the list is read again, then opens it from the list', async () => {
    const { call: createMemory, answers } = answerWhenTold<[NewMemory], string>();
    const listMemories = vi
      .fn<() => Promise<MemoryList>>()
      .mockResolvedValueOnce(LIST)
      .mockResolvedValue({ ...LIST, memories: [RELEASE, ...LIST.memories] });
    const readMemory = vi.fn<InvokeApi['readMemory']>(() => Promise.resolve('On Mondays.'));
    const { memories } = await setUpWithList({ listMemories, createMemory, readMemory });
    memories.showNewMemoryForm();

    memories.create(NEW_MEMORY);
    await vi.waitFor(() => {
      expect(createMemory).toHaveBeenCalledWith(NEW_MEMORY);
    });
    const whileCreating = memories.isCreating.value;
    answers[0]?.resolve('release-day.md');

    await vi.waitFor(() => {
      expect(memories.editor.value).toMatchObject({ kind: 'open', memory: RELEASE });
    });
    expect({ whileCreating, ...withoutIds(readEditor(memories)), reads: readMemory.mock.calls }).toEqual({
      whileCreating: true,
      editor: { kind: 'open', memory: RELEASE, isReadAtSet: true, outcome: null, outcomes: 0 },
      selectedFileName: 'release-day.md',
      content: 'On Mondays.',
      isSaving: false,
      isDeleting: false,
      isCreating: false,
      reads: [['release-day.md']],
    });
  });

  it('shows a form asked for afresh while a create runs neither busy nor with the error of that create', async () => {
    const { call: createMemory, answers } = answerWhenTold<[NewMemory], string>();
    const listMemories = vi.fn<() => Promise<MemoryList>>().mockResolvedValue(LIST);
    const { memories } = await setUpWithList({ createMemory, listMemories });
    memories.showNewMemoryForm();
    memories.create(NEW_MEMORY);
    await vi.waitFor(() => {
      expect(memories.isCreating.value).toBe(true);
    });

    memories.showNewMemoryForm();
    const whileCreating = memories.isCreating.value;
    answers[0]?.reject(new UserFacingError('errors.memories.nameTaken', { name: 'release-day' }));
    // A create that fails reads the list again before it fails.
    await vi.waitFor(() => {
      expect(listMemories).toHaveBeenCalledTimes(2);
    });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect({ whileCreating, shown: memories.editor.value }).toEqual({
      whileCreating: false,
      shown: { kind: 'new', id: expect.any(Number) as number, createError: null, failures: 0 },
    });
  });

  it('says why a memory could not be created, counting the failures, and keeps the form, until it is shown afresh', async () => {
    const taken = new UserFacingError('errors.memories.nameTaken', { name: 'release-day' });
    const { memories } = await setUpWithList({ createMemory: () => Promise.reject(taken) });
    memories.showNewMemoryForm();
    const form = memories.editor.value;

    memories.create(NEW_MEMORY);
    await vi.waitFor(() => {
      expect(memories.editor.value).toMatchObject({ failures: 1 });
    });
    memories.create(NEW_MEMORY);
    await vi.waitFor(() => {
      expect(memories.editor.value).toMatchObject({ failures: 2 });
    });
    const failedTwice = memories.editor.value;
    memories.showNewMemoryForm();

    expect({ failedTwice, afresh: memories.editor.value }).toEqual({
      failedTwice: { ...form, createError: taken, failures: 2 },
      afresh: { kind: 'new', id: expect.any(Number) as number, createError: null, failures: 0 },
    });
  });

  it.each([
    {
      elsewhere: 'opened another memory',
      goElsewhere: (memories: ReturnType<typeof useMemories>) => {
        memories.open(CI);
      },
      kind: 'open',
    },
    {
      elsewhere: 'asked for the form afresh',
      goElsewhere: (memories: ReturnType<typeof useMemories>) => {
        memories.showNewMemoryForm();
      },
      kind: 'new',
    },
  ])('leaves the memory created closed when the user $elsewhere while it was created', async ({ goElsewhere, kind }) => {
    const { call: createMemory, answers } = answerWhenTold<[NewMemory], string>();
    const listMemories = vi
      .fn<() => Promise<MemoryList>>()
      .mockResolvedValueOnce(LIST)
      .mockResolvedValue({ ...LIST, memories: [RELEASE, ...LIST.memories] });
    const readMemory = vi.fn<InvokeApi['readMemory']>((fileName) => Promise.resolve(`# ${fileName}`));
    const { memories } = await setUpWithList({ listMemories, createMemory, readMemory });
    memories.showNewMemoryForm();
    memories.create(NEW_MEMORY);
    await vi.waitFor(() => {
      expect(createMemory).toHaveBeenCalled();
    });

    goElsewhere(memories);
    answers[0]?.resolve('release-day.md');
    await vi.waitFor(() => {
      expect(memories.list.value?.memories).toHaveLength(3);
    });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect({ kind: memories.editor.value.kind, reads: readMemory.mock.calls.flat() }).toEqual({
      kind,
      reads: kind === 'open' ? ['keep-ci-green.md'] : [],
    });
  });
});
