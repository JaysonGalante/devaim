import { describe, expect, it, vi } from 'vitest';
import type { InvokeApi, RepositoryDraft, Settings } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { text } from '#shared/i18n/text.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateRepository, generateSettings } from '#test-support/generators/settings.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { writeSettings } from './queries.ts';
import { type Repositories, useRepositories } from './use-repositories.ts';

const BLOG = generateRepository({ id: 'blog', path: '/git/blog' });
const SHOP = generateRepository({ id: 'shop', path: '/git/shop' });
const SETTINGS = generateSettings({ repositories: [BLOG, SHOP], defaultRepositoryId: 'blog' });
const DRAFT: RepositoryDraft = { path: '/git/docs', worktreeDir: '/git/docs-worktrees', baseBranch: 'main', setupCommand: '' };
const WITH_DOCS = generateSettings({
  repositories: [BLOG, SHOP, generateRepository({ id: 'docs', path: '/git/docs' })],
  defaultRepositoryId: 'blog',
});

async function setUp(calls: Partial<InvokeApi> = {}) {
  const devaim = createFakeDevaim({ fetchSettings: () => Promise.resolve(SETTINGS), ...calls });
  const app = createScreenApp({ devaim });
  writeSettings(app.data.queryClient, SETTINGS);
  const repositories = await app.mountComposable(() => useRepositories());
  return { app, devaim, repositories };
}

function readShown(repositories: Repositories) {
  return {
    form: repositories.form.value,
    outcome: repositories.outcome.value,
    outcomeCount: repositories.outcomeCount.value,
    isBusy: repositories.isBusy.value,
    isSaving: repositories.isSaving.value,
  };
}

const done = (message: ReturnType<typeof text>) => ({ kind: 'done', message });

describe('useRepositories', () => {
  it('gives nothing until the settings are read, then their repositories and the default one, live', async () => {
    const { call, answers } = answerWhenTold<[], Settings>();
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchSettings: call }) });
    const repositories = await app.mountComposable(() => useRepositories());
    const before = { list: repositories.repositories.value, defaultId: repositories.defaultRepositoryId.value };

    answers[0]?.resolve(SETTINGS);
    await vi.waitFor(() => {
      expect(repositories.repositories.value).toEqual([BLOG, SHOP]);
    });
    const read = { list: repositories.repositories.value, defaultId: repositories.defaultRepositoryId.value };
    writeSettings(app.data.queryClient, { ...SETTINGS, repositories: [SHOP], defaultRepositoryId: 'shop' });

    expect({
      before,
      read,
      written: { list: repositories.repositories.value, defaultId: repositories.defaultRepositoryId.value },
      shown: readShown(repositories),
    }).toEqual({
      before: { list: undefined, defaultId: undefined },
      read: { list: [BLOG, SHOP], defaultId: 'blog' },
      written: { list: [SHOP], defaultId: 'shop' },
      shown: { form: { kind: 'none' }, outcome: null, outcomeCount: 0, isBusy: false, isSaving: false },
    });
  });

  it('shows the form that adds a repository, then the one that edits a repository, each with an id of its own, and closes it', async () => {
    const { repositories } = await setUp();

    repositories.showAddForm();
    const adding = repositories.form.value;
    repositories.showEditForm('shop');
    const editing = repositories.form.value;
    repositories.showAddForm();
    const addingAgain = repositories.form.value;
    repositories.closeForm();

    expect({ adding, editing, addingAgain, closed: repositories.form.value }).toEqual({
      adding: { kind: 'add', id: 1 },
      editing: { kind: 'edit', id: 2, repositoryId: 'shop' },
      addingAgain: { kind: 'add', id: 3 },
      closed: { kind: 'none' },
    });
  });

  it('adds the repository of the Add form, says so, closes the form, and shows the settings the main process returns', async () => {
    const addRepository = vi.fn(() => Promise.resolve(WITH_DOCS));
    const { devaim, repositories } = await setUp({ addRepository });
    repositories.showAddForm();

    const isClosed = await repositories.save(DRAFT);

    expect({ isClosed, calls: addRepository.mock.calls, list: repositories.repositories.value, shown: readShown(repositories) }).toEqual({
      isClosed: true,
      calls: [[DRAFT]],
      list: WITH_DOCS.repositories,
      shown: {
        form: { kind: 'none' },
        outcome: done(text('settings.repositories.added')),
        outcomeCount: 1,
        isBusy: false,
        isSaving: false,
      },
    });
    expect(devaim.updateRepository).not.toHaveBeenCalled();
  });

  it('saves the repository of its Edit form, says so, and closes the form', async () => {
    const updateRepository = vi.fn(() => Promise.resolve(SETTINGS));
    const { devaim, repositories } = await setUp({ updateRepository });
    repositories.showEditForm('shop');

    const isClosed = await repositories.save(DRAFT);

    expect({ isClosed, calls: updateRepository.mock.calls, shown: readShown(repositories) }).toEqual({
      isClosed: true,
      calls: [['shop', DRAFT]],
      shown: {
        form: { kind: 'none' },
        outcome: done(text('settings.repositories.saved')),
        outcomeCount: 1,
        isBusy: false,
        isSaving: false,
      },
    });
    expect(devaim.addRepository).not.toHaveBeenCalled();
  });

  it('keeps the form and says why when a save fails, and reads the settings again', async () => {
    const failure = new UserFacingError('errors.repositories.duplicatePath', { path: '/git/blog' });
    const { devaim, repositories } = await setUp({ addRepository: () => Promise.reject(failure) });
    repositories.showAddForm();
    const shown = repositories.form.value;

    const isClosed = await repositories.save(DRAFT);

    expect({ isClosed, reads: devaim.fetchSettings.mock.calls.length, shown: readShown(repositories) }).toEqual({
      isClosed: false,
      reads: 1,
      shown: { form: shown, outcome: { kind: 'failed', error: failure }, outcomeCount: 1, isBusy: false, isSaving: false },
    });
  });

  it('saves the form shown once while its save runs, and clears the last outcome as the save starts', async () => {
    const { call, answers } = answerWhenTold<[RepositoryDraft], Settings>();
    const { repositories } = await setUp({ addRepository: call, removeRepository: () => Promise.reject(new Error('in use')) });
    await repositories.remove('shop');
    repositories.showAddForm();
    const failedBefore = repositories.outcome.value;
    await repositories.remove('shop');

    const saved = repositories.save(DRAFT);
    const whileSaving = readShown(repositories);
    const second = await repositories.save({ ...DRAFT, path: '/git/other' });
    answers[0]?.resolve(WITH_DOCS);
    const isClosed = await saved;

    expect({ failedBefore, whileSaving, second, isClosed, calls: call.mock.calls, outcomeCount: repositories.outcomeCount.value }).toEqual({
      failedBefore: null,
      whileSaving: { form: { kind: 'add', id: 1 }, outcome: null, outcomeCount: 2, isBusy: false, isSaving: true },
      second: false,
      isClosed: true,
      calls: [[DRAFT]],
      outcomeCount: 3,
    });
  });

  it('leaves a form the user showed while another was saved, and tells the outcome of the save', async () => {
    const { call, answers } = answerWhenTold<[RepositoryDraft], Settings>();
    const { repositories } = await setUp({ addRepository: call });
    repositories.showAddForm();
    const saved = repositories.save(DRAFT);
    repositories.showEditForm('shop');
    const editing = repositories.form.value;
    const isEditSaving = repositories.isSaving.value;

    answers[0]?.resolve(WITH_DOCS);
    const isClosed = await saved;

    expect({ isEditSaving, isClosed, shown: readShown(repositories) }).toEqual({
      isEditSaving: false,
      isClosed: false,
      shown: { form: editing, outcome: done(text('settings.repositories.added')), outcomeCount: 1, isBusy: false, isSaving: false },
    });
  });

  it('closes the Edit form of a repository that the settings read again after a failed save no longer hold, and keeps why', async () => {
    const failure = new Error('Unknown repository shop.');
    const { devaim, repositories } = await setUp({
      updateRepository: () => Promise.reject(failure),
      fetchSettings: () => Promise.resolve({ ...SETTINGS, repositories: [BLOG] }),
    });
    repositories.showEditForm('shop');

    const isClosed = await repositories.save(DRAFT);

    expect({ isClosed, reads: devaim.fetchSettings.mock.calls.length, shown: readShown(repositories) }).toEqual({
      isClosed: true,
      reads: 1,
      shown: { form: { kind: 'none' }, outcome: { kind: 'failed', error: failure }, outcomeCount: 1, isBusy: false, isSaving: false },
    });
  });

  it('keeps the Edit form of a repository the settings read again still hold, and the Add form, when a change fails', async () => {
    const { repositories } = await setUp({
      updateRepository: () => Promise.reject(new Error('disk full')),
      removeRepository: () => Promise.reject(new Error('disk full')),
      fetchSettings: () => Promise.resolve({ ...SETTINGS, repositories: [SHOP] }),
    });
    repositories.showEditForm('shop');
    const editing = repositories.form.value;
    const isClosed = await repositories.save(DRAFT);
    const afterSave = repositories.form.value;
    repositories.showAddForm();
    const adding = repositories.form.value;
    await repositories.remove('blog');

    expect({ isClosed, isEditKept: afterSave === editing, isAddKept: repositories.form.value === adding }).toEqual({
      isClosed: false,
      isEditKept: true,
      isAddKept: true,
    });
  });

  it('closes the Edit form of a repository that the settings read again after a refused removal no longer hold', async () => {
    const { repositories } = await setUp({
      removeRepository: () => Promise.reject(new UserFacingError('errors.repositories.inUseOne')),
      fetchSettings: () => Promise.resolve({ ...SETTINGS, repositories: [BLOG] }),
    });
    repositories.showEditForm('shop');

    const end = await repositories.remove('blog');

    expect({ end, form: repositories.form.value }).toEqual({ end: 'failed', form: { kind: 'none' } });
  });

  it('saves a form while a default is set, and sets a default or removes a repository while a form is saved, as the old section did', async () => {
    const setting = answerWhenTold<[string], Settings>();
    const adding = answerWhenTold<[RepositoryDraft], Settings>();
    const { repositories } = await setUp({
      setDefaultRepository: setting.call,
      addRepository: adding.call,
      removeRepository: () => Promise.resolve(SETTINGS),
    });
    const settingDefault = repositories.setDefault('shop');
    repositories.showAddForm();

    const saving = repositories.save(DRAFT);
    const isSaving = repositories.isSaving.value;
    setting.answers[0]?.resolve(SETTINGS);
    const ends = [await settingDefault, await repositories.remove('shop')];
    adding.answers[0]?.resolve(WITH_DOCS);

    expect({ isSaving, ends, isClosed: await saving, calls: [setting.call.mock.calls, adding.call.mock.calls] }).toEqual({
      isSaving: true,
      ends: ['done', 'done'],
      isClosed: true,
      calls: [[['shop']], [[DRAFT]]],
    });
  });

  it('closes no form when there is none to save', async () => {
    const { devaim, repositories } = await setUp();

    expect({ isClosed: await repositories.save(DRAFT), shown: readShown(repositories) }).toEqual({
      isClosed: false,
      shown: { form: { kind: 'none' }, outcome: null, outcomeCount: 0, isBusy: false, isSaving: false },
    });
    expect(devaim.addRepository).not.toHaveBeenCalled();
  });

  it('sets a repository as the default, busy until it ends, and ignores another default or a removal meanwhile', async () => {
    const { call, answers } = answerWhenTold<[string], Settings>();
    const { devaim, repositories } = await setUp({ setDefaultRepository: call });

    const setting = repositories.setDefault('shop');
    const whileBusy = readShown(repositories);
    const ignored = [await repositories.setDefault('blog'), await repositories.remove('blog')];
    answers[0]?.resolve({ ...SETTINGS, defaultRepositoryId: 'shop' });
    const end = await setting;

    expect({
      whileBusy,
      ignored,
      end,
      calls: call.mock.calls,
      defaultId: repositories.defaultRepositoryId.value,
      shown: readShown(repositories),
    }).toEqual({
      whileBusy: { form: { kind: 'none' }, outcome: null, outcomeCount: 0, isBusy: true, isSaving: false },
      ignored: ['ignored', 'ignored'],
      end: 'done',
      calls: [['shop']],
      defaultId: 'shop',
      shown: {
        form: { kind: 'none' },
        outcome: done(text('settings.repositories.defaultChanged')),
        outcomeCount: 1,
        isBusy: false,
        isSaving: false,
      },
    });
    expect(devaim.removeRepository).not.toHaveBeenCalled();
  });

  it('says why a default could not be set, and waits no more', async () => {
    const failure = new Error('Unknown repository shop.');
    const { repositories } = await setUp({ setDefaultRepository: () => Promise.reject(failure) });

    const end = await repositories.setDefault('shop');

    expect({ end, shown: readShown(repositories) }).toEqual({
      end: 'failed',
      shown: { form: { kind: 'none' }, outcome: { kind: 'failed', error: failure }, outcomeCount: 1, isBusy: false, isSaving: false },
    });
  });

  it('removes a repository, busy until it ends, says so, and keeps the form shown', async () => {
    const { call, answers } = answerWhenTold<[string], Settings>();
    const { repositories } = await setUp({ removeRepository: call });
    repositories.showAddForm();
    const adding = repositories.form.value;

    const removing = repositories.remove('shop');
    const isBusy = repositories.isBusy.value;
    answers[0]?.resolve({ ...SETTINGS, repositories: [BLOG] });

    expect({
      end: await removing,
      isBusy,
      calls: call.mock.calls,
      list: repositories.repositories.value,
      shown: readShown(repositories),
    }).toEqual({
      end: 'done',
      isBusy: true,
      calls: [['shop']],
      list: [BLOG],
      shown: { form: adding, outcome: done(text('settings.repositories.removed')), outcomeCount: 1, isBusy: false, isSaving: false },
    });
  });

  it('says why the main process refused a removal, each time, even in the same words', async () => {
    const failure = new UserFacingError('errors.repositories.inUseOne');
    const { repositories } = await setUp({ removeRepository: () => Promise.reject(failure) });

    const ends = [await repositories.remove('shop'), await repositories.remove('shop')];

    expect({ ends, shown: readShown(repositories) }).toEqual({
      ends: ['failed', 'failed'],
      shown: { form: { kind: 'none' }, outcome: { kind: 'failed', error: failure }, outcomeCount: 2, isBusy: false, isSaving: false },
    });
  });

  it('clears the outcome of the last change as the next change starts, done or failed', async () => {
    const { call, answers } = answerWhenTold<[string], Settings>();
    const { repositories } = await setUp({ removeRepository: () => Promise.resolve(SETTINGS), setDefaultRepository: call });
    await repositories.remove('shop');
    const done = repositories.outcome.value;

    const setting = repositories.setDefault('shop');
    const whileRunning = repositories.outcome.value;
    answers[0]?.resolve(SETTINGS);
    await setting;

    expect({ done, whileRunning }).toEqual({ done: { kind: 'done', message: text('settings.repositories.removed') }, whileRunning: null });
  });

  it('clears the outcome of the last change as a form shows or closes', async () => {
    const { repositories } = await setUp({ removeRepository: () => Promise.resolve(SETTINGS) });
    const cleared: unknown[] = [];

    const actions = [
      () => {
        repositories.showAddForm();
      },
      () => {
        repositories.showEditForm('blog');
      },
      () => {
        repositories.closeForm();
      },
    ];
    for (const action of actions) {
      await repositories.remove('shop');
      action();
      cleared.push(repositories.outcome.value);
    }

    expect(cleared).toEqual([null, null, null]);
  });
});
