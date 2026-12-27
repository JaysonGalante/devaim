import { userEvent } from '@testing-library/user-event';
import { fireEvent, screen, within } from '@testing-library/vue';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { nextTick } from 'vue';
import { foldersQuery, projectTypesQuery, projectsQuery } from '#renderer/projects/index.ts';
import { settingsQuery } from '#renderer/settings/index.ts';
import type { AssignedIssues, InvokeApi, IssuePreview, ModelList, Project, ProjectFolder, Settings } from '#shared/contract';
import type { Language } from '#shared/i18n/languages.ts';
import { text } from '#shared/i18n/text.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateAssignedIssues, generateAssignedItem } from '#test-support/generators/assigned-issues.ts';
import { generateIssue, generateIssuePreview, generateTitleOnlyIssue } from '#test-support/generators/issue.ts';
import { generateModelInfo, generateModelList } from '#test-support/generators/model-list.ts';
import { generateProjectFolder } from '#test-support/generators/project-folder.ts';
import { generateProject, generateProjectTypeLabels } from '#test-support/generators/project.ts';
import { generateRepository, generateSettings } from '#test-support/generators/settings.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { NewProjectView } from '../../index.ts';

const WEB = generateRepository({ id: 'web', path: '/git/web', worktreeDir: '/git/web-worktrees', baseBranch: 'dev' });
const API = generateRepository({ id: 'api', path: '/git/api', worktreeDir: '/git/api-worktrees', baseBranch: 'main' });
const DEFAULT_MODEL_NOTE = /^With “OpenCode default”, OpenCode picks the model/;
const GPT = generateModelInfo({ id: 'openai/gpt-5', name: 'GPT-5', variants: ['low', 'high'] });
const SQUAD = generateProjectFolder({ id: 'squad', name: 'Squad', parentId: null });
const ASSIGNED = generateAssignedIssues({
  github: {
    items: [
      generateAssignedItem({
        reference: 'https://github.com/acme/web/issues/101',
        title: 'CSV import',
        context: 'acme/web #101',
        labels: ['bug'],
        updatedAt: '2026-12-12',
      }),
      generateAssignedItem({
        reference: 'https://github.com/acme/web/issues/102',
        title: 'Reminders',
        context: 'acme/web #102',
        updatedAt: '2026-12-10',
      }),
    ],
  },
  trello: {
    items: [
      generateAssignedItem({
        reference: 'https://trello.com/c/Rem1',
        title: 'Dark theme',
        context: 'Squad',
        labels: ['feature'],
        updatedAt: '2026-12-11',
      }),
    ],
  },
});

// The issue of each reference, as the main process reads it: #101 is a bug, and #102 suggests nothing.
function readIssue(reference: string): IssuePreview {
  const number = Number(/\d+$/.exec(reference)?.[0] ?? 1);
  return generateIssuePreview({
    issue: generateIssue({ number, title: number === 101 ? 'CSV import' : 'Reminders', labels: number === 101 ? ['bug', 'urgent'] : [] }),
  });
}

afterEach(() => {
  localStorage.clear();
});

async function openDialog({
  language = 'en',
  platform = 'linux',
  settings = {},
  folders = [],
  folderId = null,
  assigned = ASSIGNED,
  ...calls
}: {
  language?: Language;
  platform?: string;
  settings?: Partial<Settings>;
  folders?: ProjectFolder[];
  folderId?: string | null;
  assigned?: AssignedIssues;
} & Partial<InvokeApi> = {}) {
  const kept = generateSettings({ repositories: [WEB, API], defaultRepositoryId: 'web', ...settings });
  const devaim = createFakeDevaim({
    fetchAssignedIssues: () => Promise.resolve(assigned),
    fetchIssuePreview: (reference) => Promise.resolve(readIssue(reference)),
    buildTitlePreview: (title) =>
      title
        ? Promise.resolve(generateIssuePreview({ issue: generateTitleOnlyIssue({ title }) }))
        : Promise.reject(new Error('Enter a title')),
    suggestBranches: (issue, repositoryId) => {
      const base = repositoryId === 'api' ? 'main' : 'dev';
      const name = `${base}-${String(issue.number ?? 'title')}`;
      return Promise.resolve({ bug: `${name}-bug`, dri: `${name}-dri`, feature: `${name}-feature`, free: `${name}-free` });
    },
    listModels: () => Promise.resolve(generateModelList({ models: [GPT] })),
    fetchSettings: () => Promise.resolve(kept),
    createProject: () => Promise.resolve(generateProject({ id: 'created' })),
    ...calls,
  });
  devaim.platform = platform;
  const app = createScreenApp({ devaim, language });
  const { queryClient } = app.data;
  queryClient.setQueryData(settingsQuery(devaim).queryKey, kept);
  queryClient.setQueryData(projectTypesQuery(devaim).queryKey, generateProjectTypeLabels());
  queryClient.setQueryData(foldersQuery(devaim).queryKey, folders);
  queryClient.setQueryData(projectsQuery(devaim).queryKey, []);
  const closed = vi.fn();
  await app.mountScreen(NewProjectView, { folderId, onClosed: closed });
  const settle = async () => {
    await vi.waitFor(() => {
      expect(queryClient.isFetching()).toBe(0);
    });
    await nextTick();
  };
  await nextTick();
  return { devaim, closed, settle, queryClient };
}

const findDialog = () => screen.getByRole('dialog', { name: 'New project' });
const findField = () => screen.getByRole<HTMLInputElement>('combobox', { name: 'GitHub issue, Trello card or title' });
const findButton = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>('button', { name });
const findType = (name: string) => screen.getByRole<HTMLInputElement>('radio', { name });
const listOptions = () => screen.getAllByRole('option').map((option) => option.textContent.trim().replace(/\s+/g, ' '));
// What a screen reader says of the steps, then of the issues assigned to the user.
const listStatuses = () => screen.getAllByRole('status').map((status) => status.textContent.trim());
const listAlerts = () => screen.queryAllByRole('alert').map((alert) => alert.textContent.trim());
const readActive = () => screen.getByRole('option', { selected: true }).textContent.trim().replace(/\s+/g, ' ');

async function name(value: string): Promise<void> {
  await userEvent.clear(findField());
  if (value) await userEvent.type(findField(), value);
  await userEvent.click(findButton(/^(?:Continue|Loading…)$/));
}

// Goes to the second step on an issue or a title.
async function confirm(value: string): Promise<void> {
  await name(value);
  await screen.findByRole('heading', { level: 3 });
}

describe('the first step of a new project', () => {
  it.each<{ language: Language; title: string; groups: string[]; options: string[]; buttons: string[]; keys: string[] }>([
    {
      language: 'en',
      title: 'New project',
      groups: ['Assigned to you', 'Or start from scratch'],
      options: [
        'CSV import acme/web #101 Bug',
        'Dark theme Trello · Squad Feature',
        'Reminders acme/web #102',
        'Create a project from a title…',
      ],
      buttons: ['Close', 'Cancel', 'Continue'],
      keys: ['↑↓ Navigate', 'Ctrl+↵ Quick start'],
    },
    {
      language: 'fr',
      title: 'Nouveau projet',
      groups: ['Qui vous sont assignés', 'Ou partir de zéro'],
      options: [
        'CSV import acme/web #101 Bug',
        'Dark theme Trello · Squad Fonctionnalité',
        'Reminders acme/web #102',
        "Créer un projet à partir d'un titre…",
      ],
      buttons: ['Fermer', 'Annuler', 'Continuer'],
      keys: ['↑↓ Naviguer', 'Ctrl+↵ Démarrage rapide'],
    },
  ])(
    'lists what is assigned to the user, then a title, with the focus in its field ($language)',
    async ({ language, title, groups, options, buttons, keys }) => {
      const { settle } = await openDialog({ language });
      await settle();

      const dialog = screen.getByRole('dialog', { name: title });

      expect({
        groups: within(dialog)
          .getAllByRole('group')
          .map((group) => document.getElementById(group.getAttribute('aria-labelledby') ?? '')?.textContent),
        options: listOptions(),
        buttons: within(dialog)
          .getAllByRole('button')
          .map((button) => button.getAttribute('aria-label') ?? button.textContent.trim()),
        keys: [...dialog.querySelectorAll('kbd')].map((key) => key.parentElement?.textContent.trim()),
        focused: document.activeElement?.getAttribute('role'),
      }).toEqual({ groups, options, buttons, keys, focused: 'combobox' });
      expect(await listAxeViolations(dialog)).toEqual([]);
    },
  );

  it('names the key of macOS for the quick start', async () => {
    await openDialog({ platform: 'darwin' });

    expect(findDialog().textContent).toContain('⌘↵');
  });

  it('filters the rows as the user types, and names a number by its repository', async () => {
    const { settle } = await openDialog();
    await settle();

    await userEvent.type(findField(), 'remind');
    const words = listOptions();
    await userEvent.clear(findField());
    await userEvent.type(findField(), '#7');

    expect({ words, number: listOptions() }).toEqual({
      words: ['Reminders acme/web #102', 'Create a project from this title remind'],
      number: ['Open the issue #7 From the repository web', 'Create a project from this title #7'],
    });
    expect(screen.getByRole('group', { name: 'Issues and cards' })).toBeDefined();
  });

  it.each([
    { typed: 'acme/api#7', row: 'Open the issue acme/api#7' },
    { typed: 'https://github.com/acme/api/issues/7', row: 'Open the issue acme/api#7' },
    { typed: 'https://trello.com/c/Other', row: 'Open this Trello card' },
    { typed: 'https://github.com/acme/api/pull/7', row: 'Open this link' },
  ])('offers to open $typed', async ({ typed, row }) => {
    await openDialog();

    await userEvent.type(findField(), typed);

    expect(readActive()).toBe(row);
  });

  it('says that it reads the issues, then what to do when nothing is assigned', async () => {
    const { call, answers } = answerWhenTold<[], AssignedIssues>();
    const { settle } = await openDialog({ fetchAssignedIssues: call });
    const reading = listStatuses();

    answers[0]?.resolve(generateAssignedIssues());
    await settle();

    expect({
      reading,
      empty: listStatuses(),
      link: screen.queryByRole('button', { name: 'Open Settings' }),
    }).toEqual({
      reading: ['', 'Loading what is assigned to you…'],
      empty: ['', 'Nothing is assigned to you. Type a title to start right away.'],
      link: null,
    });
  });

  it('leads to the accounts of Settings when none is connected, once the dialog is closed', async () => {
    const assigned = generateAssignedIssues({
      github: { error: text('errors.github.notConnected') },
      trello: { error: text('errors.trello.notConfigured') },
    });
    const { settle, closed } = await openDialog({ assigned });
    await settle();

    await userEvent.click(findButton('Open Settings'));

    expect(closed.mock.calls).toEqual([[{ kind: 'settings', sectionId: 'accounts' }]]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('says which source fails, and still lists the other one', async () => {
    const assigned = generateAssignedIssues({
      github: ASSIGNED.github,
      trello: { error: text('errors.unexpected', { message: 'HTTP 502' }) },
    });
    const { settle } = await openDialog({ assigned });
    await settle();

    expect({ alerts: listAlerts(), rows: listOptions().length }).toEqual({ alerts: ['Trello: HTTP 502'], rows: 3 });
  });

  it('says why devaim cannot read the issues at all, and still starts from a title', async () => {
    const { settle } = await openDialog({ fetchAssignedIssues: () => Promise.reject(new Error('EPIPE')) });
    await settle();

    expect({ alerts: listAlerts(), status: listStatuses(), rows: listOptions() }).toEqual({
      alerts: ['EPIPE'],
      status: ['', ''],
      rows: ['Create a project from a title…'],
    });
  });

  it('reads the issue of the row clicked once, and says so on it, whatever the user clicks again', async () => {
    const { call, answers } = answerWhenTold<Parameters<InvokeApi['fetchIssuePreview']>, IssuePreview>();
    const { settle } = await openDialog({ fetchIssuePreview: call });
    await settle();

    await userEvent.click(screen.getByRole('option', { name: /^Reminders/ }));
    const reading = {
      row: readActive(),
      focused: document.activeElement === findField(),
      said: listStatuses()[0],
      isUnavailable: findButton('Loading…').getAttribute('aria-disabled'),
    };
    await userEvent.click(findButton('Loading…'));
    await userEvent.click(screen.getByRole('option', { name: /^Reminders/ }));
    answers[0]?.resolve(readIssue('#102'));
    await screen.findByRole('heading', { name: 'Reminders' });

    expect({ reading, calls: call.mock.calls, opened: listStatuses() }).toEqual({
      opened: ['GitHub #102 · Reminders'],
      reading: { row: 'Reminders acme/web #102 Loading…', focused: true, said: 'Loading…', isUnavailable: 'true' },
      calls: [['https://github.com/acme/web/issues/102', 'web']],
    });
  });

  it.each([
    {
      how: 'with the keyboard',
      take: async () => {
        await userEvent.keyboard('{ArrowDown}');
        await userEvent.click(findButton('Continue'));
      },
      number: 'https://trello.com/c/Rem1',
    },
    {
      how: 'with a click',
      take: () => userEvent.click(screen.getByRole('option', { name: /^Reminders/ })),
      number: 'https://github.com/acme/web/issues/102',
    },
  ])('opens the last row taken $how while devaim still reads another one', async ({ take, number }) => {
    const { call, answers } = answerWhenTold<Parameters<InvokeApi['fetchIssuePreview']>, IssuePreview>();
    const { settle } = await openDialog({ fetchIssuePreview: call });
    await settle();
    await userEvent.click(screen.getByRole('option', { name: /^CSV import/ }));

    await take();
    answers[1]?.resolve(readIssue('#102'));
    answers[0]?.resolve(readIssue('#101'));
    await screen.findByRole('heading', { level: 3 });

    expect({
      calls: call.mock.calls.map(([reference]) => reference),
      title: screen.getByRole('heading', { level: 3 }).textContent,
    }).toEqual({
      calls: ['https://github.com/acme/web/issues/101', number],
      title: 'Reminders',
    });
  });

  it('starts with the repository of the settings, where it reads a number, and then with the one the user picked', async () => {
    const { devaim, settle } = await openDialog({ settings: { defaultRepositoryId: 'api' } });
    await userEvent.type(findField(), '#7');
    const first = readActive();
    await confirm('#7');
    await userEvent.click(findType('Free project'));
    const pill = findButton(/^Repository/).textContent.trim();
    await userEvent.click(findButton(/^Repository/));
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Repository' }), 'web');
    await settle();
    await userEvent.click(findButton('Back'));
    await userEvent.clear(findField());
    await userEvent.type(findField(), '#8');

    const second = readActive();
    await confirm('#8');

    expect({ first, pill, second, calls: devaim.fetchIssuePreview.mock.calls }).toEqual({
      first: 'Open the issue #7 From the repository api',
      pill: 'api',
      second: 'Open the issue #8 From the repository web',
      calls: [
        ['#7', 'api'],
        ['#8', 'web'],
      ],
    });
  });

  it('reads a number from the default repository after an issue of another one', async () => {
    const { devaim } = await openDialog({
      fetchIssuePreview: (reference) => Promise.resolve({ ...readIssue(reference), matchedRepositoryId: 'api' }),
    });
    await confirm('https://github.com/acme/api/issues/7');
    const pill = findButton(/^Repository/).textContent.trim();
    await userEvent.click(findButton('Back'));

    await userEvent.clear(findField());
    await userEvent.type(findField(), '#8');
    const row = readActive();
    await confirm('#8');

    expect({ pill, row, asked: devaim.fetchIssuePreview.mock.calls.at(-1) }).toEqual({
      pill: 'api',
      row: 'Open the issue #8 From the repository web',
      asked: ['#8', 'web'],
    });
  });

  it('stays on the first step when the user types while devaim reads an issue', async () => {
    const { call, answers } = answerWhenTold<Parameters<InvokeApi['fetchIssuePreview']>, IssuePreview>();
    const { settle } = await openDialog({ fetchIssuePreview: call });
    await settle();
    await name('#7');

    await userEvent.type(findField(), '8');
    answers[0]?.resolve(readIssue('#7'));
    await settle();
    await Promise.resolve();

    expect({
      typed: findField().value,
      button: findButton('Continue').getAttribute('aria-disabled'),
      heading: screen.queryByRole('heading', { level: 3 }),
    }).toEqual({
      typed: '#78',
      button: null,
      heading: null,
    });
  });

  it('says why an issue cannot be read, on the field, until the user types', async () => {
    await openDialog({ fetchIssuePreview: () => Promise.reject(new Error('HTTP 404')) });

    await name('#7');
    await vi.waitFor(() => {
      expect(listAlerts()).toEqual(['HTTP 404']);
    });
    const failed = { typed: findField().value, isInvalid: findField().getAttribute('aria-invalid') };
    await userEvent.type(findField(), '8');

    expect({ failed, after: listAlerts() }).toEqual({ failed: { typed: '#7', isInvalid: 'true' }, after: [] });
  });

  it('says again why an issue cannot be read when it fails the same way', async () => {
    await openDialog({ fetchIssuePreview: () => Promise.reject(new Error('HTTP 404')) });
    await name('#7');
    const first = await screen.findByRole('alert');

    await userEvent.click(findButton('Continue'));

    // An alert drawn afresh: a screen reader says the same words again.
    expect(await screen.findByRole('alert')).not.toBe(first);
  });

  it('asks for a title when there is none', async () => {
    const { settle } = await openDialog({ assigned: generateAssignedIssues() });
    await settle();

    await name('');

    await vi.waitFor(() => {
      expect(listAlerts()).toEqual(['Enter a title']);
    });
  });

  it('goes to the first issue once they come, after a title asked for too early', async () => {
    const { call, answers } = answerWhenTold<[], AssignedIssues>();
    const { settle } = await openDialog({ fetchAssignedIssues: call });
    await name('');

    answers[0]?.resolve(ASSIGNED);
    await settle();

    expect(readActive()).toMatch(/^CSV import/);
    expect(screen.getByRole('option', { selected: true }).querySelector('.type-marker')?.className).toBe('type-marker type-bug');
  });
});

describe('the second step of a new project', () => {
  it('shows the issue, chooses the type that it suggests, and says why, with the focus on it', async () => {
    const { settle } = await openDialog();
    await confirm('#101');
    await settle();

    const heading = screen.getByRole('heading', { name: 'CSV import' });

    expect({
      summary: heading.parentElement?.textContent.trim().replace(/\s+/g, ' '),
      checked: screen.getAllByRole<HTMLInputElement>('radio').map(({ checked }) => checked),
      focused: document.activeElement === findType('Bug investigation'),
      pills: ['Repository: web', 'Branch: dev-101-bug', 'Agent: OpenCode default'].map((pill) => findButton(pill).textContent.trim()),
      isReady: !findButton('Create project').disabled,
      more: screen.queryByRole('button', { name: /^More/ }),
    }).toEqual({
      more: null,
      summary: 'GitHub #101 ·CSV importbugurgent',
      checked: [true, false, false, false],
      focused: true,
      pills: ['web', 'dev-101-bug', 'OpenCode default'],
      isReady: true,
    });
    expect(heading.parentElement?.firstElementChild?.className).toBe('type-marker type-bug');
    expect(screen.getByRole('radio', { name: 'Bug investigation', description: /^Suggested / })).toBeDefined();
    expect(screen.getByRole('group', { name: 'Kind of project', description: 'Suggested from the label bug.' })).toBeDefined();
    expect(await listAxeViolations(findDialog())).toEqual([]);
  });

  it('still says why it suggests a type once the user picks another one', async () => {
    await openDialog();
    await confirm('#101');

    await userEvent.click(findType('Free project'));

    expect(screen.getByRole('group', { name: 'Kind of project', description: 'Suggested from the label bug.' })).toBeDefined();
  });

  it('says that a card comes from Trello', async () => {
    const card = generateIssuePreview({ issue: generateIssue({ source: 'trello', number: null, title: 'Dark theme' }) });
    await openDialog({ fetchIssuePreview: () => Promise.resolve(card) });

    await confirm('https://trello.com/c/Rem1');

    expect(screen.getByRole('heading', { name: 'Dark theme' }).parentElement?.textContent.trim()).toBe('Trello card ·Dark theme');
  });

  it('waits for a type when the issue suggests none', async () => {
    await openDialog();
    await confirm('#102');
    const before = { isReady: !findButton('Create project').disabled, branch: findButton('Branch').getAttribute('aria-expanded') };

    await userEvent.keyboard('3');

    expect(before).toEqual({ isReady: false, branch: 'false' });
    expect({ isReady: !findButton('Create project').disabled, checked: findType('Feature implementation').checked }).toEqual({
      isReady: true,
      checked: true,
    });
    expect(findButton('Branch: dev-102-feature')).toBeDefined();
  });

  it('allows a free project only for a title', async () => {
    await openDialog();

    await confirm('Spike');

    expect(screen.getAllByRole<HTMLInputElement>('radio').map(({ disabled, checked }) => ({ disabled, checked }))).toEqual([
      { disabled: true, checked: false },
      { disabled: true, checked: false },
      { disabled: true, checked: false },
      { disabled: false, checked: true },
    ]);
    expect(screen.getByRole('group', { description: 'The other kinds need an issue or a card.' })).toBeDefined();
    expect(findDialog().textContent).not.toContain('Suggested');
    expect(screen.getByRole('heading', { name: 'Spike' }).parentElement?.textContent.trim()).toBe('Spike');
  });

  it('asks for the Confluence page of a DRI project, and sends it', async () => {
    const { devaim } = await openDialog();
    await confirm('#101');
    const before = screen.queryByRole('textbox');

    await userEvent.click(findType('DRI project'));
    await userEvent.type(screen.getByRole('textbox', { name: 'Confluence root page (optional)' }), 'https://acme.atlassian.net/wiki/1');
    await userEvent.click(findButton('Create project'));

    expect(before).toBeNull();
    expect(devaim.createProject.mock.calls[0]?.[0]).toMatchObject({
      type: 'dri',
      branch: 'dev-101-dri',
      confluencePageUrl: 'https://acme.atlassian.net/wiki/1',
    });
  });

  it('opens one panel at a time under the pills, with the focus in its field', async () => {
    const { settle } = await openDialog({ folders: [SQUAD] });
    await confirm('#101');
    await settle();
    const seen: unknown[] = [];

    for (const [pill, field] of [
      [/^Repository/, 'Repository'],
      [/^Branch/, 'Branch'],
      [/^Agent/, 'Model'],
      ['More', 'Folder'],
    ] as const) {
      await userEvent.click(findButton(pill));
      await nextTick();
      const panels = screen.getAllByRole('button', { expanded: true });
      seen.push([panels.length, panels[0] === findButton(pill), document.activeElement === screen.getByLabelText(field)]);
    }
    await userEvent.click(findButton('More'));

    expect(seen).toEqual(Array.from({ length: 4 }, () => [1, true, true]));
    expect(screen.queryAllByRole('button', { expanded: true })).toEqual([]);
  });

  it('explains the branch and the default model in their panels, the model only while OpenCode picks it', async () => {
    await openDialog();
    await confirm('#101');

    await userEvent.click(findButton(/^Branch/));
    const branch = screen.queryByRole('textbox', { description: 'Created from origin/dev, in a worktree under /git/web-worktrees.' });
    await userEvent.click(findButton(/^Agent/));

    const whileDefault = screen.queryByText(DEFAULT_MODEL_NOTE);
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Model' }), 'openai/gpt-5');

    expect(branch).not.toBeNull();
    expect(whileDefault).not.toBeNull();
    expect(screen.queryByText(DEFAULT_MODEL_NOTE)).toBeNull();
  });

  it('offers the model and the effort of the settings', async () => {
    const { devaim, settle } = await openDialog({ settings: { defaultModel: 'openai/gpt-5', defaultVariant: 'high' } });
    await confirm('#101');
    await settle();
    const agent = findButton(/^Agent/).textContent.trim();

    await userEvent.click(findButton('Create project'));

    expect(agent).toBe('GPT-5 · High');
    expect(devaim.createProject.mock.calls[0]?.[0]).toMatchObject({ model: 'openai/gpt-5', variant: 'high' });
  });

  it('opens the panel of the branch, with the reason, when devaim cannot suggest one', async () => {
    const { devaim, settle } = await openDialog();
    await confirm('#101');
    await settle();
    devaim.suggestBranches.mockRejectedValue(new Error('EACCES'));
    await userEvent.click(findButton(/^Repository/));

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Repository' }), 'api');
    await settle();

    expect(screen.getByRole('button', { name: 'Branch', description: 'EACCES', expanded: true })).toBeDefined();
    expect(findButton('Create project').disabled).toBe(true);
  });

  it('creates the project with what the user changes in the panels', async () => {
    const { devaim, settle } = await openDialog({ folders: [SQUAD] });
    await confirm('#101');
    await settle();

    await userEvent.click(findButton(/^Repository/));
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Repository' }), 'api');
    await settle();
    const branch = findButton(/^Branch/).textContent.trim();
    await userEvent.click(findButton(/^Agent/));
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Model' }), 'openai/gpt-5');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Effort' }), 'high');
    const agent = findButton(/^Agent/).textContent.trim();
    await userEvent.click(findButton('More'));
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Folder' }), 'squad');
    const more = findButton(/^More/).textContent.trim();
    await userEvent.click(findButton('Create project'));

    expect({ branch, agent, more }).toEqual({
      branch: 'main-101-bug',
      agent: 'GPT-5 · High',
      more: 'More: Squad',
    });
    expect(devaim.createProject.mock.calls[0]?.[0]).toMatchObject({
      repositoryId: 'api',
      branch: 'main-101-bug',
      model: 'openai/gpt-5',
      variant: 'high',
      folderId: 'squad',
    });
  });

  it('starts at the branch when it is the base branch, and keeps its panel open next to another one', async () => {
    const preview = generateIssuePreview({ issue: generateTitleOnlyIssue({ title: '!!!' }) });
    const suggestBranches = () => Promise.resolve({ bug: 'dev', dri: 'dev', feature: 'dev', free: 'dev' });
    const { settle } = await openDialog({
      buildTitlePreview: () => Promise.resolve({ ...preview, branchSuggestions: { bug: 'dev', dri: 'dev', feature: 'dev', free: 'dev' } }),
      suggestBranches,
    });
    await confirm('!!!');
    await settle();
    const branch = screen.getByRole('textbox', { name: 'Branch' });
    const start = {
      focused: document.activeElement === branch,
      isInvalid: branch.getAttribute('aria-invalid'),
      isReady: !findButton('Create project').disabled,
    };
    await userEvent.click(findButton(/^Repository/));
    const open = screen.getAllByRole('button', { expanded: true }).length;
    const alerts = listAlerts();
    await userEvent.type(branch, '-1');

    expect({ start, open }).toEqual({ start: { focused: true, isInvalid: 'true', isReady: false }, open: 2 });
    // A screen reader says it at a pause: an alert would interrupt it at each key.
    expect(alerts).toEqual([]);
    expect({ isReady: !findButton('Create project').disabled, isStillOpen: branch.isConnected }).toEqual({
      isReady: true,
      isStillOpen: true,
    });
    expect(screen.queryByRole('button', { name: /^Branch/, description: /./ })).toBeNull();
  });

  it('opens the panel of the branch once the user leaves it empty, and says so on its pill', async () => {
    const { settle } = await openDialog();
    await confirm('#101');
    await settle();
    await userEvent.click(findButton(/^Branch/));

    await userEvent.clear(screen.getByRole('textbox', { name: 'Branch' }));

    expect(screen.getByRole('button', { name: 'Branch', description: 'Give the branch a name.' })).toBeDefined();
    expect(findButton('Create project').disabled).toBe(true);
  });

  it('says that the repository of the issue is not in the settings, and leads there', async () => {
    const { closed } = await openDialog({
      fetchIssuePreview: (reference) => Promise.resolve({ ...readIssue(reference), unmatchedGithubRepo: 'acme/elsewhere' }),
    });
    await confirm('https://github.com/acme/elsewhere/issues/101');
    const explanation = 'This issue comes from acme/elsewhere, which is not in your repositories.';

    expect(screen.getByRole('button', { name: 'Repository: web', description: explanation, expanded: true })).toBeDefined();
    expect(screen.getByRole('combobox', { name: 'Repository', description: `${explanation} Add it in Settings` })).toBeDefined();
    expect(document.activeElement).toBe(findType('Bug investigation'));
    await userEvent.click(findButton('Add it in Settings'));

    expect(closed.mock.calls).toEqual([[{ kind: 'settings', sectionId: 'repository' }]]);
  });

  it('opens the panel of the agent once devaim knows that the default model cannot run, and leaves the focus alone', async () => {
    const { call, answers } = answerWhenTold<Parameters<InvokeApi['listModels']>, ModelList>();
    const { settle } = await openDialog({ settings: { defaultModel: 'openai/gone' }, listModels: call });
    await confirm('#101');
    const before = screen.queryAllByRole('button', { expanded: true }).length;

    answers[0]?.resolve(generateModelList({ models: [GPT] }));
    await settle();

    const description = 'openai/gone is not available. Pick another model.';
    expect(before).toBe(0);
    expect(screen.getByRole('button', { name: /^Agent/, description, expanded: true })).toBeDefined();
    expect(document.activeElement).toBe(findType('Bug investigation'));
  });

  it('goes back to what the user typed, with the focus in the field and on the row they took', async () => {
    const { settle } = await openDialog();
    await settle();
    await userEvent.click(screen.getByRole('option', { name: /^Reminders/ }));
    await screen.findByRole('heading', { name: 'Reminders' });

    await userEvent.keyboard('{Backspace}');

    expect({ active: readActive(), focused: document.activeElement === findField() }).toEqual({
      active: 'Reminders acme/web #102',
      focused: true,
    });
  });

  it('starts from the folder that the user asked for, and unfolds it once the project is created', async () => {
    localStorage.setItem('collapsedFolders', '["squad"]');
    const { devaim, closed } = await openDialog({
      folders: [SQUAD],
      folderId: 'squad',
      createProject: () => Promise.resolve(generateProject({ id: 'created', folderId: 'squad' })),
    });
    await confirm('#101');
    const more = findButton(/^More/).textContent.trim();

    await userEvent.click(findButton('Create project'));
    await vi.waitFor(() => {
      expect(closed.mock.calls).toEqual([[{ kind: 'project', projectId: 'created' }]]);
    });

    expect({
      more,
      folderId: devaim.createProject.mock.calls[0]?.[0].folderId,
      collapsed: localStorage.getItem('collapsedFolders'),
    }).toEqual({
      more: 'More: Squad',
      folderId: 'squad',
      collapsed: '[]',
    });
  });

  it('brings into view why a project was not created, and says it again when it fails the same way', async () => {
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => {});
    onTestFinished(() => {
      scroll.mockRestore();
    });
    await openDialog({ createProject: () => Promise.reject(new Error('ENOENT')) });
    await confirm('#101');
    scroll.mockClear();

    await userEvent.click(findButton('Create project'));
    const first = await screen.findByRole('alert');
    const scrolled = [...scroll.mock.contexts];
    await userEvent.click(findButton('Create project'));

    expect(scrolled).toEqual([first]);
    expect(await screen.findByRole('alert')).not.toBe(first);
  });

  it('holds everything while the project is created, then says why it failed, with the focus on the button', async () => {
    const { call, answers } = answerWhenTold<Parameters<InvokeApi['createProject']>, Project>();
    const { closed, settle } = await openDialog({ createProject: call });
    await confirm('#101');
    await settle();

    await userEvent.click(findButton('Create project'));
    await nextTick();
    const creating = {
      focused: document.activeElement?.textContent.trim(),
      isContentOutOfReach: findType('Bug investigation').closest('[inert]') !== null,
      buttons: ['Back', 'Close'].map((label) => findButton(label).disabled),
    };
    await userEvent.click(findButton('Cancel'));
    await userEvent.click(findButton('Creating the worktree…'));
    answers[0]?.reject(new Error('ENOENT'));
    await vi.waitFor(() => {
      expect(listAlerts()).toEqual(['ENOENT']);
    });

    expect({
      creating,
      focused: document.activeElement?.textContent.trim(),
      calls: call.mock.calls.length,
      closed: closed.mock.calls,
    }).toEqual({
      creating: { focused: 'Creating the worktree…', isContentOutOfReach: true, buttons: [true, true] },
      focused: 'Create project',
      calls: 1,
      closed: [],
    });
  });
});

describe('the quick start of a new project', () => {
  it.each([{ ctrlKey: true }, { metaKey: true }])('creates the project of the active row at once with %j and Enter', async (keys) => {
    const { devaim, closed, settle } = await openDialog();
    await settle();

    await fireEvent.keyDown(findField(), { key: 'Enter', ...keys });
    await vi.waitFor(() => {
      expect(closed.mock.calls).toEqual([[{ kind: 'project', projectId: 'created' }]]);
    });

    expect(devaim.createProject.mock.calls.map(([{ type, branch }]) => ({ type, branch }))).toEqual([
      { type: 'bug', branch: 'dev-101-bug' },
    ]);
  });

  it('shows what it creates, with the focus on the button, and stays there when it fails', async () => {
    const { call, answers } = answerWhenTold<Parameters<InvokeApi['createProject']>, Project>();
    const { closed, settle } = await openDialog({ createProject: call });
    await settle();

    await fireEvent.keyDown(findField(), { key: 'Enter', ctrlKey: true });
    await screen.findByRole('button', { name: 'Creating the worktree…' });
    const creating = { title: screen.getByRole('heading', { level: 3 }).textContent, focused: document.activeElement?.textContent.trim() };
    answers[0]?.reject(new Error('ENOENT'));
    await vi.waitFor(() => {
      expect(listAlerts()).toEqual(['ENOENT']);
    });

    expect({ creating, focused: document.activeElement?.textContent.trim(), closed: closed.mock.calls }).toEqual({
      creating: { title: 'CSV import', focused: 'Creating the worktree…' },
      focused: 'Create project',
      closed: [],
    });
  });

  it('stops at the second step when the issue suggests another type than its row', async () => {
    const bug = generateIssuePreview({ issue: generateIssue({ title: 'Dark theme', labels: ['feature'], facts: { type: 'Bug' } }) });
    const { devaim, settle } = await openDialog({ fetchIssuePreview: () => Promise.resolve(bug) });
    await settle();
    await userEvent.type(findField(), 'dark');

    await fireEvent.keyDown(findField(), { key: 'Enter', ctrlKey: true });
    await screen.findByRole('heading', { name: 'Dark theme' });
    await settle();
    await nextTick();

    expect(devaim.createProject).not.toHaveBeenCalled();
    expect(findType('Bug investigation').checked).toBe(true);
  });

  it('stops at the second step when the user has something to decide', async () => {
    const { devaim } = await openDialog();
    await userEvent.type(findField(), '#102');

    await fireEvent.keyDown(findField(), { key: 'Enter', ctrlKey: true });
    await screen.findByRole('heading', { name: 'Reminders' });
    await nextTick();
    await nextTick();

    expect(devaim.createProject).not.toHaveBeenCalled();
    expect(screen.getByRole('group', { description: 'Pick a kind of project to continue.' })).toBeDefined();
  });

  it.each([
    { key: 'Enter' },
    { key: 'a', ctrlKey: true },
    { key: 'Enter', ctrlKey: true, isComposing: true },
    { key: 'Enter', ctrlKey: true, repeat: true },
  ])('does nothing for %j', async (keys) => {
    const { devaim, settle } = await openDialog();
    await settle();

    await fireEvent.keyDown(findField(), keys);
    await settle();

    expect(devaim.fetchIssuePreview).not.toHaveBeenCalled();
  });
});

describe('the dialog of a new project', () => {
  it.each([
    { how: 'Cancel', close: () => userEvent.click(findButton('Cancel')) },
    { how: 'its cross', close: () => userEvent.click(findButton('Close')) },
    // What the browser does on Escape, as happy-dom has no such key for a dialog.
    {
      how: 'Escape',
      close: async () => {
        screen.getByRole<HTMLDialogElement>('dialog').close();
        await nextTick();
      },
    },
  ])('closes with $how, and asks for nothing', async ({ close }) => {
    const { closed } = await openDialog();

    await close();

    expect(closed.mock.calls).toEqual([[null]]);
  });
});
