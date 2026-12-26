import { describe, expect, it, vi } from 'vitest';
import { shallowRef } from 'vue';
import { projectsQuery } from '#renderer/projects/index.ts';
import type { Project, ProjectChanges } from '#shared/contract';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { useLastFailure } from './use-last-failure.ts';
import { useProjectSettings } from './use-project-settings.ts';

const PROJECT = generateProject({ model: 'a/one', variant: 'high', isAutoMode: false });

async function setUpSettings() {
  const { call: updateProject, answers } = answerWhenTold<[string, ProjectChanges], Project>();
  const app = createScreenApp({ devaim: createFakeDevaim({ updateProject }) });
  const { queryClient, projects } = app.data;
  queryClient.setQueryData(projectsQuery(projects).queryKey, [PROJECT]);
  const project = shallowRef(PROJECT);
  const onSaved = vi.fn();
  const { failure, settings } = await app.mountComposable(() => {
    const lastFailure = useLastFailure();
    return { failure: lastFailure, settings: useProjectSettings(() => project.value, { attempt: lastFailure.attempt, onSaved }) };
  });
  return {
    settings,
    failure,
    onSaved,
    updateProject,
    // Answers a save as the main process does. The project then comes from the cache.
    answer: async (index: number, saved: Partial<Project> | Error) => {
      await vi.waitUntil(() => answers.length > index);
      if (saved instanceof Error) answers[index]?.reject(saved);
      else {
        answers[index]?.resolve({ ...project.value, ...saved });
        await vi.waitUntil(() => queryClient.getQueryData(projectsQuery(projects).queryKey)?.[0] !== project.value);
        project.value = queryClient.getQueryData(projectsQuery(projects).queryKey)?.[0] ?? PROJECT;
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
    },
  };
}

describe('useProjectSettings', () => {
  it('shows the choice of the user while it is saved, then the project, and tells once it is saved', async () => {
    const { settings, onSaved, updateProject, answer } = await setUpSettings();

    settings.selection.value = { model: 'a/two', variant: null };
    const whileSaving = { shown: settings.selection.value, saved: onSaved.mock.calls.length };
    await answer(0, { model: 'a/two', variant: null });

    expect({ whileSaving, shown: settings.selection.value, saved: onSaved.mock.calls.length, calls: updateProject.mock.calls }).toEqual({
      whileSaving: { shown: { model: 'a/two', variant: null }, saved: 0 },
      shown: { model: 'a/two', variant: null },
      saved: 1,
      calls: [[PROJECT.id, { model: 'a/two', variant: null }]],
    });
  });

  it('goes back to what is saved when the change fails, and says why', async () => {
    const { settings, failure, onSaved, answer } = await setUpSettings();

    settings.isAutoMode.value = true;
    const whileSaving = settings.isAutoMode.value;
    await answer(0, new Error('EACCES'));

    expect({ whileSaving, shown: settings.isAutoMode.value, error: failure.error.value, saved: onSaved.mock.calls.length }).toEqual({
      whileSaving: true,
      shown: false,
      error: new Error('EACCES'),
      saved: 0,
    });
  });

  it('shows the last choice while an earlier one is still saved', async () => {
    const { settings, updateProject, answer } = await setUpSettings();
    const shown: boolean[] = [];

    settings.isAutoMode.value = true;
    settings.isAutoMode.value = false;
    shown.push(settings.isAutoMode.value);
    await answer(0, { isAutoMode: true });
    shown.push(settings.isAutoMode.value);
    await answer(1, { isAutoMode: false });
    shown.push(settings.isAutoMode.value);

    expect({ shown, calls: updateProject.mock.calls.map(([, changes]) => changes) }).toEqual({
      shown: [false, false, false],
      calls: [{ isAutoMode: true }, { isAutoMode: false }],
    });
  });

  it('saves the model and auto mode apart', async () => {
    const { settings, answer } = await setUpSettings();

    settings.isAutoMode.value = true;
    settings.selection.value = { model: 'a/two', variant: 'low' };
    await answer(0, new Error('EACCES'));

    expect({ isAutoMode: settings.isAutoMode.value, selection: settings.selection.value }).toEqual({
      isAutoMode: false,
      selection: { model: 'a/two', variant: 'low' },
    });
  });
});
