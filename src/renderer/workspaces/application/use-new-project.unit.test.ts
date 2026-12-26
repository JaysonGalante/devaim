import { describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { readIssuePreview } from '#renderer/issues/index.ts';
import { foldersQuery } from '#renderer/projects/index.ts';
import { settingsQuery } from '#renderer/settings/index.ts';
import type { InvokeApi, IssuePreview, ModelList, Project, Settings } from '#shared/contract';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateIssue, generateIssuePreview, generateTitleOnlyIssue } from '#test-support/generators/issue.ts';
import { generateModelInfo, generateModelList } from '#test-support/generators/model-list.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { generateRepository, generateSettings } from '#test-support/generators/settings.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { useNewProject } from './use-new-project.ts';

const WEB = generateRepository({ id: 'web', baseBranch: 'dev' });
const API = generateRepository({ id: 'api', baseBranch: 'main' });
const DOCS = generateRepository({ id: 'docs', baseBranch: 'trunk' });
const GPT = generateModelInfo({ id: 'openai/gpt-5', variants: ['low', 'high'] });
const BUG = generateIssuePreview({ issue: generateIssue({ number: 101, labels: ['bug'] }) });
const FEATURE = generateIssuePreview({ issue: generateIssue({ number: 102, labels: ['feature'] }) });
const UNKNOWN = generateIssuePreview({ issue: generateIssue({ number: 103 }) });
const TITLE = generateIssuePreview({ issue: generateTitleOnlyIssue({ title: 'Spike' }) });

async function openProject({
  settings = {},
  models = generateModelList({ models: [GPT] }),
  folderId = null,
  ...calls
}: { settings?: Partial<Settings>; models?: ModelList; folderId?: string | null } & Partial<InvokeApi> = {}) {
  const kept = generateSettings({ repositories: [WEB, API], defaultRepositoryId: 'web', ...settings });
  const byIssue = new Map([BUG, FEATURE, UNKNOWN, TITLE].map(({ issue, branchSuggestions }) => [issue.title, branchSuggestions]));
  const devaim = createFakeDevaim({
    createProject: () => Promise.resolve(generateProject()),
    fetchSettings: () => Promise.resolve(kept),
    listModels: () => Promise.resolve(models),
    suggestBranches: (issue) => Promise.resolve(byIssue.get(issue.title) ?? BUG.branchSuggestions),
    ...calls,
  });
  const app = createScreenApp({ devaim });
  app.data.queryClient.setQueryData(settingsQuery(devaim).queryKey, kept);
  app.data.queryClient.setQueryData(foldersQuery(devaim).queryKey, []);
  const onCreated = vi.fn<(project: Project) => void>();
  const project = await app.mountComposable(() => useNewProject(folderId, { onCreated }));
  // As the first step does: the branches of the issue are in the cache when the second one starts.
  const start = async (preview: IssuePreview) => {
    devaim.fetchIssuePreview.mockResolvedValueOnce(preview);
    await readIssuePreview(app.data, 'any', project.branchChoice.repositoryId.value);
    project.start(preview);
    await nextTick();
  };
  await vi.waitFor(() => {
    expect(app.data.queryClient.isFetching()).toBe(0);
  });
  return { devaim, project, start, onCreated };
}

const readChoices = ({ type, branchChoice }: ReturnType<typeof useNewProject>) => ({ type: type.value, branch: branchChoice.branch.value });

describe('useNewProject', () => {
  it('has nothing to create until the user picks an issue', async () => {
    const { devaim, project } = await openProject();

    await project.create();

    expect({ ...readChoices(project), isReady: project.isReady.value }).toEqual({ type: null, branch: '', isReady: false });
    expect(devaim.createProject).not.toHaveBeenCalled();
    expect(devaim.suggestBranches).not.toHaveBeenCalled();
  });

  it('starts each issue with its own type and branch, whatever the user changed for the one before', async () => {
    const { project, start } = await openProject();
    await start(BUG);
    const bug = readChoices(project);
    project.type.value = 'dri';
    project.branchChoice.branch.value = 'mine';
    project.confluencePageUrl.value = 'https://acme.atlassian.net/wiki/1';
    const changed = readChoices(project);

    await start(FEATURE);
    const feature = { ...readChoices(project), page: project.confluencePageUrl.value };
    project.type.value = 'free';
    await start(BUG);

    expect({ bug, changed, feature, back: { ...readChoices(project), page: project.confluencePageUrl.value } }).toEqual({
      bug: { type: 'bug', branch: 'dev-101-bug' },
      changed: { type: 'dri', branch: 'mine' },
      feature: { type: 'feature', branch: 'dev-102-feature', page: '' },
      back: { type: 'dri', branch: 'mine', page: 'https://acme.atlassian.net/wiki/1' },
    });
  });

  it('waits for the user to pick a type when the issue suggests none', async () => {
    const { project, start } = await openProject();
    await start(UNKNOWN);
    const before = { ...readChoices(project), isReady: project.isReady.value };

    project.type.value = 'free';

    expect({ before, after: { ...readChoices(project), isReady: project.isReady.value } }).toEqual({
      before: { type: null, branch: '', isReady: false },
      after: { type: 'free', branch: 'dev-103-free', isReady: true },
    });
  });

  it('takes the repository of the issue, or else the last one that the user picked, or else the default one', async () => {
    const { project, start } = await openProject({ settings: { repositories: [WEB, API, DOCS], defaultRepositoryId: 'api' } });
    const read = () => [project.branchChoice.repositoryId.value, project.usualRepository.value?.id];
    const matched = { ...BUG, matchedRepositoryId: 'web' };

    await start(matched);
    const first = read();
    await start(FEATURE);
    const second = read();
    project.branchChoice.repositoryId.value = 'docs';
    await start(TITLE);
    const third = read();
    await start(matched);

    // The repository of an issue says nothing of the next one.
    expect({ first, second, third, back: read() }).toEqual({
      first: ['web', 'api'],
      second: ['api', 'api'],
      third: ['docs', 'docs'],
      back: ['web', 'docs'],
    });
  });

  it('keeps the repository that the user picked for an issue when they come back to it', async () => {
    const { project, start } = await openProject();
    await start({ ...BUG, matchedRepositoryId: 'api' });
    project.branchChoice.repositoryId.value = 'web';

    await start({ ...BUG, matchedRepositoryId: 'api' });

    expect(project.branchChoice.repositoryId.value).toBe('web');
  });

  it('creates the project with what the user sees, without an effort that the model does not offer', async () => {
    const created = generateProject();
    const { devaim, project, start, onCreated } = await openProject({
      settings: { defaultModel: 'openai/gpt-5', defaultVariant: 'max' },
      folderId: 'bugs',
      createProject: () => Promise.resolve(created),
    });
    await start(BUG);
    project.type.value = 'dri';
    project.branchChoice.branch.value = ' mine ';
    project.confluencePageUrl.value = 'https://acme.atlassian.net/wiki/1';

    await project.create();

    expect(devaim.createProject.mock.calls).toEqual([
      [
        {
          issue: BUG.issue,
          type: 'dri',
          repositoryId: 'web',
          branch: 'mine',
          model: 'openai/gpt-5',
          // The model does not offer the effort "max".
          variant: null,
          confluencePageUrl: 'https://acme.atlassian.net/wiki/1',
          folderId: 'bugs',
        },
      ],
    ]);
    expect(onCreated.mock.calls).toEqual([[created]]);
  });

  it('gives the model that the user picks, and no folder when they choose none', async () => {
    const { devaim, project, start } = await openProject({ folderId: 'bugs' });
    await start(BUG);
    const picked = { model: 'openai/gpt-5', variant: 'high' };

    project.agent.value = picked;
    project.folderId.value = '';
    await project.create();

    // The model picker tells its own pick by its identity.
    expect(project.agent.value).toBe(picked);
    expect(devaim.createProject.mock.calls[0]?.[0]).toMatchObject({ ...picked, folderId: null });
  });

  it('forgets why a project was not created for another repository or another issue', async () => {
    const { project, start } = await openProject({ createProject: () => Promise.reject(new Error('ENOENT')) });
    await start(BUG);

    await project.create();
    const failed = project.error.value;
    project.branchChoice.repositoryId.value = 'api';
    const elsewhere = project.error.value;
    project.branchChoice.repositoryId.value = 'web';
    await start(FEATURE);

    expect({ failed, failures: project.failures.value, elsewhere, other: project.error.value }).toEqual({
      failed: new Error('ENOENT'),
      failures: 1,
      elsewhere: null,
      other: null,
    });
  });

  it('creates one project at a time', async () => {
    const { call, answers } = answerWhenTold<Parameters<InvokeApi['createProject']>, Project>();
    const { project, start, onCreated } = await openProject({ createProject: call });
    await start(BUG);

    const creations = [project.create(), project.create()];
    const isCreating = project.isCreating.value;
    answers[0]?.resolve(generateProject());
    await Promise.all(creations);

    expect({ isCreating, calls: call.mock.calls.length, created: onCreated.mock.calls.length }).toEqual({
      isCreating: true,
      calls: 1,
      created: 1,
    });
  });
});

describe('the quick start', () => {
  const FREE_MODEL = generateModelInfo({ id: 'opencode/big-pickle' });

  it.each<{ reason: string; preview: IssuePreview; type: string }>([
    { reason: 'an issue that suggests a type', preview: BUG, type: 'bug' },
    { reason: 'a title', preview: TITLE, type: 'free' },
  ])('creates the project of $reason at once', async ({ preview, type }) => {
    const { devaim, project, start, onCreated } = await openProject();
    await start(preview);

    await project.createIfDecided(null);

    expect(devaim.createProject.mock.calls.map(([draft]) => [draft.issue, draft.type])).toEqual([[preview.issue, type]]);
    expect(onCreated).toHaveBeenCalledTimes(1);
  });

  it('creates the project with the type that the user picked before for an issue that suggests none', async () => {
    const { devaim, project, start } = await openProject();
    await start(UNKNOWN);
    project.type.value = 'free';
    await start(UNKNOWN);

    await project.createIfDecided(null);

    expect(devaim.createProject.mock.calls.map(([{ type }]) => type)).toEqual(['free']);
  });

  it('lets OpenCode pick the model before it lists them', async () => {
    const { devaim, project, start } = await openProject({ models: generateModelList({ areModelsListed: false }) });
    await start(BUG);

    await project.createIfDecided('bug');

    expect(devaim.createProject).toHaveBeenCalledTimes(1);
  });

  // The rows go by the labels: the issue type comes with the issue.
  it('leaves the user to decide when the issue suggests another type than its row', async () => {
    const { devaim, project, start } = await openProject();
    await start(BUG);

    await project.createIfDecided('feature');

    expect(devaim.createProject).not.toHaveBeenCalled();
  });

  it.each<{ reason: string; preview: IssuePreview; settings?: Partial<Settings>; models?: ModelList }>([
    { reason: 'the issue suggests no type', preview: UNKNOWN },
    { reason: 'the repository of the issue is not in the settings', preview: { ...BUG, unmatchedGithubRepo: 'acme/elsewhere' } },
    {
      reason: 'the branch is the base branch',
      preview: { ...TITLE, branchSuggestions: { ...TITLE.branchSuggestions, free: 'dev' } },
      settings: { repositories: [generateRepository({ id: 'web', baseBranch: 'dev-title-free' })] },
    },
    {
      reason: 'the default model cannot run',
      preview: BUG,
      settings: { defaultModel: 'openai/gone' },
      models: generateModelList({ models: [GPT, FREE_MODEL] }),
    },
    {
      reason: 'OpenCode has not listed its models yet',
      preview: BUG,
      settings: { defaultModel: 'openai/gpt-5' },
      models: generateModelList({ areModelsListed: false }),
    },
  ])('leaves the user to decide when $reason', async ({ preview, settings = {}, models }) => {
    const { devaim, project, start } = await openProject({ settings, ...(models && { models }) });
    await start(preview);

    await project.createIfDecided(null);

    expect(devaim.createProject).not.toHaveBeenCalled();
    expect(project.work.value).toBe(preview);
  });
});
