import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { projectsQuery } from '#renderer/projects/index.ts';
import { settingsQuery } from '#renderer/settings/index.ts';
import type { InvokeApi, Issue, MoveProjectResult, Project, ProjectType, Repository } from '#shared/contract';
import type { Language } from '#shared/i18n/languages.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateIssue } from '#test-support/generators/issue.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { generateRepository, generateSettings } from '#test-support/generators/settings.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { MoveProjectView } from '../index.ts';

const WEB = generateRepository({ id: 'web', path: '/git/web', worktreeDir: '/git/web-worktrees', baseBranch: 'dev' });
const API = generateRepository({ id: 'api', path: '/git/api', worktreeDir: '/git/api-worktrees', baseBranch: 'main' });
const DOCS = generateRepository({ id: 'docs', path: '/git/docs', worktreeDir: '/git/docs-worktrees', baseBranch: 'trunk' });
const { source, key, number, title, url } = generateIssue({ title: 'CSV import', number: 101 });
const PROJECT = generateProject({ id: 'csv', type: 'bug', repositoryId: 'web', issue: { source, key, number, title, url } });

// The branches that the main process suggests: each starts with the base branch of the repository, and names the type.
function suggest(repositories: readonly Repository[], repositoryId: string | undefined): Record<ProjectType, string> {
  const base = repositories.find(({ id }) => id === repositoryId)?.baseBranch ?? 'none';
  return { bug: `${base}-101-bug`, dri: `${base}-101-dri`, feature: `${base}-101-feature`, free: `${base}-101-free` };
}

function moved(project: Project, changes: Partial<Project> = {}): MoveProjectResult {
  return {
    project: { ...project, ...changes },
    cleanup: { status: 'deleted', worktreePath: project.worktreePath, branch: project.branch, reason: null },
  };
}

async function openDialog({
  repositories = [WEB, API, DOCS],
  project = PROJECT,
  language = 'en',
  ...calls
}: { repositories?: Repository[]; project?: Project; language?: Language } & Partial<InvokeApi> = {}) {
  const devaim = createFakeDevaim({
    suggestBranches: (_: Issue, repositoryId?: string) => Promise.resolve(suggest(repositories, repositoryId)),
    ...calls,
  });
  const app = createScreenApp({ devaim, language });
  const { queryClient } = app.data;
  queryClient.setQueryData(settingsQuery(devaim).queryKey, generateSettings({ repositories, defaultRepositoryId: 'web' }));
  queryClient.setQueryData(projectsQuery(devaim).queryKey, [project]);
  const asked = { moved: vi.fn(), close: vi.fn() };
  await app.mountScreen(MoveProjectView, { project, onMoved: asked.moved, onClose: asked.close });
  const settle = async () => {
    await vi.waitFor(() => {
      expect(queryClient.isFetching()).toBe(0);
    });
    await nextTick();
  };
  await settle();
  return { devaim, asked, settle, readProjects: () => queryClient.getQueryData(projectsQuery(devaim).queryKey) };
}

const findRepository = () => screen.getByRole<HTMLSelectElement>('combobox', { name: 'Repository' });
const findBranch = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Branch' });
const findButton = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const listAlerts = () => screen.queryAllByRole('alert').map((alert) => alert.textContent);

function readDescription(control: HTMLElement): string[] {
  return (control.getAttribute('aria-describedby') ?? '').split(' ').map((id) => document.getElementById(id)?.textContent ?? '');
}

async function type(branch: string): Promise<void> {
  await userEvent.clear(findBranch());
  if (branch) await userEvent.type(findBranch(), branch);
}

describe('the dialog that moves a project', () => {
  it.each<{ language: Language; title: string; labels: string[]; hint: string; buttons: string[] }>([
    {
      language: 'en',
      title: 'Move project',
      labels: ['Repository', 'Branch'],
      hint: 'Created from origin/main, in a worktree under /git/api-worktrees.',
      buttons: ['Cancel', 'Move project'],
    },
    {
      language: 'fr',
      title: 'Déplacer le projet',
      labels: ['Dépôt', 'Branche'],
      hint: 'Créée depuis origin/main, dans un worktree sous /git/api-worktrees.',
      buttons: ['Annuler', 'Déplacer le projet'],
    },
  ])(
    'offers another repository first, with a branch for the type of the project ($language)',
    async ({ language, title, labels, hint, buttons }) => {
      const { devaim } = await openDialog({ language });

      const dialog = screen.getByRole('dialog', { name: title });
      const [repository, branch] = [
        within(dialog).getByRole<HTMLSelectElement>('combobox', { name: labels[0] }),
        within(dialog).getByRole<HTMLInputElement>('textbox', { name: labels[1] }),
      ];

      expect({
        options: [...repository.options].map((option) => option.textContent),
        repository: repository.value,
        branch: branch.value,
        described: readDescription(branch),
        buttons: within(dialog)
          .getAllByRole('button')
          .map((button) => button.textContent.trim()),
      }).toEqual({
        options: ['web (dev) — /git/web', 'api (main) — /git/api', 'docs (trunk) — /git/docs'],
        repository: 'api',
        branch: 'main-101-bug',
        described: [hint],
        buttons,
      });
      expect(devaim.suggestBranches.mock.calls).toEqual([
        [{ source, key, number, title: 'CSV import', url, labels: [], body: '', comments: [] }, 'api'],
      ]);
      expect(await listAxeViolations(dialog)).toEqual([]);
    },
  );

  it('suggests a branch again for another repository, until the user types one', async () => {
    const { settle } = await openDialog();

    await userEvent.selectOptions(findRepository(), 'docs');
    await settle();
    const suggested = { branch: findBranch().value, described: readDescription(findBranch()) };
    await type('mine');
    await userEvent.selectOptions(findRepository(), 'api');
    await settle();

    expect({ suggested, typed: findBranch().value }).toEqual({
      suggested: { branch: 'trunk-101-bug', described: ['Created from origin/trunk, in a worktree under /git/docs-worktrees.'] },
      typed: 'mine',
    });
  });

  it.each([
    {
      branch: 'main',
      isRefused: true,
      isInvalid: 'true',
      described: ['Pick a branch other than main.', expect.stringMatching(/^Created/)],
    },
    { branch: '', isRefused: true, isInvalid: null, described: [expect.stringMatching(/^Created/)] },
    { branch: '   ', isRefused: true, isInvalid: null, described: [expect.stringMatching(/^Created/)] },
    { branch: 'mine', isRefused: false, isInvalid: null, described: [expect.stringMatching(/^Created/)] },
  ])('refuses the base branch and no branch: "$branch"', async ({ branch, isRefused, isInvalid, described }) => {
    const { devaim } = await openDialog();

    await type(branch);
    const read = {
      isRefused: findButton('Move project').disabled,
      isInvalid: findBranch().getAttribute('aria-invalid'),
      described: readDescription(findBranch()),
    };

    expect(read).toEqual({ isRefused, isInvalid, described });
    // A screen reader says the problem at a pause: an alert would interrupt it at each key.
    expect(listAlerts()).toEqual([]);
    expect(devaim.moveProject).not.toHaveBeenCalled();
  });

  it('does not move the project on the branch of the last repository while it suggests another', async () => {
    const { call, answers } = answerWhenTold<Parameters<InvokeApi['suggestBranches']>, Record<ProjectType, string>>();
    const { devaim, settle } = await openDialog();
    devaim.suggestBranches.mockImplementation(call);

    await userEvent.selectOptions(findRepository(), 'docs');
    const waiting = { branch: findBranch().value, isRefused: findButton('Move project').disabled };
    answers[0]?.resolve(suggest([DOCS], 'docs'));
    await settle();

    expect({ waiting, answered: { branch: findBranch().value, isRefused: findButton('Move project').disabled } }).toEqual({
      waiting: { branch: 'main-101-bug', isRefused: true },
      answered: { branch: 'trunk-101-bug', isRefused: false },
    });
  });

  it('moves the project on a branch typed while it suggests one', async () => {
    const { call } = answerWhenTold<Parameters<InvokeApi['suggestBranches']>, Record<ProjectType, string>>();
    const { devaim } = await openDialog();
    devaim.suggestBranches.mockImplementation(call);

    await userEvent.selectOptions(findRepository(), 'docs');
    await type('mine');

    expect(findButton('Move project').disabled).toBe(false);
  });

  it('says why it cannot suggest a branch, and leaves none from another repository', async () => {
    const { devaim, settle } = await openDialog();
    devaim.suggestBranches.mockRejectedValueOnce(new Error('EACCES'));

    await userEvent.selectOptions(findRepository(), 'docs');
    await settle();
    const failed = { alerts: listAlerts(), branch: findBranch().value, isRefused: findButton('Move project').disabled };
    await type('mine');
    const typed = findButton('Move project').disabled;
    await userEvent.selectOptions(findRepository(), 'api');
    await settle();

    expect({ failed, typed, after: listAlerts() }).toEqual({
      failed: { alerts: [expect.stringContaining('EACCES')], branch: '', isRefused: true },
      typed: false,
      after: [],
    });
  });

  it('moves the project, writes it at its new place, then tells the shell', async () => {
    const result = moved(PROJECT, { repositoryId: 'api', branch: 'mine' });
    const { devaim, asked, readProjects } = await openDialog({ moveProject: () => Promise.resolve(result) });

    await type(' mine ');
    await userEvent.click(findButton('Move project'));

    await vi.waitFor(() => {
      expect(asked.moved.mock.calls).toEqual([[result]]);
    });
    expect({ calls: devaim.moveProject.mock.calls, projects: readProjects(), closes: asked.close.mock.calls }).toEqual({
      calls: [['csv', { repositoryId: 'api', branch: 'mine' }]],
      projects: [result.project],
      closes: [],
    });
  });

  it('holds every control while it moves, then says why it failed, with the focus on the button all along', async () => {
    const { call, answers } = answerWhenTold<Parameters<InvokeApi['moveProject']>, MoveProjectResult>();
    const { asked } = await openDialog({ moveProject: call });
    const dialog = screen.getByRole('dialog');
    const read = () => ({
      fields: [findRepository().disabled, findBranch().disabled],
      buttons: within(dialog)
        .getAllByRole('button')
        .map((button) => [button.textContent.trim(), button.getAttribute('aria-disabled')]),
      focused: document.activeElement?.textContent.trim(),
    });

    await userEvent.type(findBranch(), '{Enter}');
    const moving = read();
    await userEvent.click(findButton('Cancel'));
    await userEvent.click(findButton('Moving…'));
    const escape = new Event('cancel', { cancelable: true });
    dialog.dispatchEvent(escape);
    answers[0]?.reject(new Error('spawn git ENOENT'));
    await vi.waitFor(() => {
      expect(listAlerts()).toEqual([expect.stringContaining('spawn git ENOENT')]);
    });

    expect({
      moving,
      isEscapeHeld: escape.defaultPrevented,
      failed: read(),
      calls: call.mock.calls.length,
      closes: asked.close.mock.calls.length,
    }).toEqual({
      moving: {
        fields: [true, true],
        buttons: [
          ['Cancel', 'true'],
          ['Moving…', 'true'],
        ],
        focused: 'Moving…',
      },
      isEscapeHeld: true,
      failed: {
        fields: [false, false],
        buttons: [
          ['Cancel', null],
          ['Move project', null],
        ],
        focused: 'Move project',
      },
      calls: 1,
      closes: 0,
    });
  });

  it('says again why a move failed when the next one fails the same way', async () => {
    await openDialog({ moveProject: () => Promise.reject(new Error('ENOENT')) });

    await userEvent.click(findButton('Move project'));
    const first = await screen.findByRole('alert');
    const firstWords = first.textContent;
    await userEvent.click(findButton('Move project'));
    const second = await screen.findByRole('alert');

    // An alert drawn afresh: a screen reader says the same words again.
    expect([firstWords, second.textContent]).toEqual(['ENOENT', 'ENOENT']);
    expect(second).not.toBe(first);
  });

  it('forgets why a move failed in another repository, and says why that one has no suggestion', async () => {
    const { devaim, settle } = await openDialog({ moveProject: () => Promise.reject(new Error('ENOENT')) });
    await userEvent.click(findButton('Move project'));
    await screen.findByRole('alert');

    await userEvent.selectOptions(findRepository(), 'docs');
    await settle();
    const elsewhere = listAlerts();
    devaim.suggestBranches.mockRejectedValueOnce(new Error('EACCES'));
    await userEvent.selectOptions(findRepository(), 'api');
    await settle();

    expect({ elsewhere, back: listAlerts() }).toEqual({ elsewhere: [], back: ['EACCES'] });
  });

  it('says nothing of a missing suggestion once the user typed a branch', async () => {
    const { devaim, settle } = await openDialog();
    await type('mine');
    devaim.suggestBranches.mockRejectedValueOnce(new Error('EACCES'));

    await userEvent.selectOptions(findRepository(), 'docs');
    await settle();

    expect({ alerts: listAlerts(), isRefused: findButton('Move project').disabled }).toEqual({ alerts: [], isRefused: false });
  });

  it('forgets why the last move failed as the next one starts', async () => {
    const { call, answers } = answerWhenTold<Parameters<InvokeApi['moveProject']>, MoveProjectResult>();
    await openDialog({ moveProject: call });
    await userEvent.click(findButton('Move project'));
    answers[0]?.reject(new Error('ENOENT'));
    await vi.waitFor(() => {
      expect(listAlerts()).toHaveLength(1);
    });

    await userEvent.click(findButton('Move project'));

    expect({ alerts: listAlerts(), calls: call.mock.calls.length }).toEqual({ alerts: [], calls: 2 });
  });

  it.each([
    { how: 'Cancel', close: () => userEvent.click(findButton('Cancel')) },
    // What the browser does on Escape, as happy-dom has no such key for a dialog.
    {
      how: 'Escape',
      close: async () => {
        screen.getByRole<HTMLDialogElement>('dialog').close();
        await nextTick();
      },
    },
  ])('reports $how', async ({ close }) => {
    const { asked } = await openDialog();

    await close();

    expect({ closes: asked.close.mock.calls.length, moves: asked.moved.mock.calls.length }).toEqual({ closes: 1, moves: 0 });
  });
});
