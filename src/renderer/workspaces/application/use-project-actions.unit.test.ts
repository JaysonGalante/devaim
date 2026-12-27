import { describe, expect, it, vi } from 'vitest';
import { projectsQuery } from '#renderer/projects/index.ts';
import type { InvokeApi, Project, ProjectChanges } from '#shared/contract';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { useLastFailure } from './use-last-failure.ts';
import { useProjectActions } from './use-project-actions.ts';

const PROJECT = generateProject({ status: 'setup-failed' });

async function setUpActions(calls: Partial<InvokeApi>) {
  const devaim = createFakeDevaim(calls);
  const app = createScreenApp({ devaim });
  const { queryClient, projects } = app.data;
  queryClient.setQueryData(projectsQuery(projects).queryKey, [PROJECT]);
  const { failure, actions } = await app.mountComposable(() => {
    const lastFailure = useLastFailure();
    return { failure: lastFailure, actions: useProjectActions(() => PROJECT, lastFailure.attempt) };
  });
  return { devaim, failure, actions, listProjects: () => queryClient.getQueryData(projectsQuery(projects).queryKey) };
}

describe('useProjectActions', () => {
  it('opens the issue in the browser and the folder of the project', async () => {
    const { devaim, actions } = await setUpActions({ openExternal: () => Promise.resolve(), revealProject: () => Promise.resolve() });

    actions.openIssue();
    actions.openFolder();

    expect({ urls: devaim.openExternal.mock.calls, projects: devaim.revealProject.mock.calls }).toEqual({
      urls: [[PROJECT.issue.url]],
      projects: [[PROJECT.id]],
    });
  });

  it.each(['openIssue', 'openFolder'] as const)('says why it could not %s', async (action) => {
    const refuse = () => Promise.reject(new Error('Nothing opens it'));
    const { failure, actions } = await setUpActions({ openExternal: refuse, revealProject: refuse });

    actions[action]();
    await vi.waitUntil(() => failure.failures.value === 1);

    expect(failure.error.value).toEqual(new Error('Nothing opens it'));
  });

  it('asks once to delete the project, which then leaves the list', async () => {
    const { call: deleteProject, answers } = answerWhenTold<[string], boolean>();
    const { actions, listProjects } = await setUpActions({ deleteProject });

    const removing = actions.remove();
    await actions.remove();
    const whileAsked = { isDeleting: actions.isDeleting.value, questions: answers.length, left: listProjects() };
    answers[0]?.resolve(true);
    await removing;

    expect({ whileAsked, isDeleting: actions.isDeleting.value, left: listProjects() }).toEqual({
      whileAsked: { isDeleting: true, questions: 1, left: [PROJECT] },
      isDeleting: false,
      left: [],
    });
  });

  it.each([
    { reason: 'the user cancels', deleteProject: () => Promise.resolve(false), error: null },
    { reason: 'devaim cannot delete it', deleteProject: () => Promise.reject(new Error('EBUSY')), error: new Error('EBUSY') },
  ])('keeps the project when $reason, and can ask again', async ({ deleteProject, error }) => {
    const { actions, failure, listProjects, devaim } = await setUpActions({ deleteProject });

    await actions.remove();
    await actions.remove();

    expect({
      error: failure.error.value,
      left: listProjects(),
      asked: devaim.deleteProject.mock.calls,
    }).toEqual({
      error,
      left: [PROJECT],
      asked: [[PROJECT.id], [PROJECT.id]],
    });
  });

  it('skips the setup, and tells whether the project is saved as ready', async () => {
    const { call: updateProject, answers } = answerWhenTold<[string, ProjectChanges], Project>();
    const { actions, failure, listProjects } = await setUpActions({ updateProject });

    const first = actions.skipSetup();
    const whileSaving = actions.isSkippingSetup.value;
    answers[0]?.reject(new Error('EACCES'));
    const refused = { isSaved: await first, isSkipping: actions.isSkippingSetup.value, error: failure.error.value };
    const second = actions.skipSetup();
    answers[1]?.resolve({ ...PROJECT, status: 'ready' });

    expect({ whileSaving, refused, isSaved: await second, project: listProjects(), calls: updateProject.mock.calls }).toEqual({
      whileSaving: true,
      refused: { isSaved: false, isSkipping: false, error: new Error('EACCES') },
      isSaved: true,
      project: [{ ...PROJECT, status: 'ready' }],
      calls: [
        [PROJECT.id, { status: 'ready' }],
        [PROJECT.id, { status: 'ready' }],
      ],
    });
  });
});
