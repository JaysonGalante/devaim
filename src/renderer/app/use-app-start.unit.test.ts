import { afterEach, describe, expect, it, vi } from 'vitest';
import { watch } from 'vue';
import type { AppState } from '#shared/contract';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateModelList } from '#test-support/generators/model-list.ts';
import { generateProject, generateProjectTypeLabels } from '#test-support/generators/project.ts';
import { generateSettings } from '#test-support/generators/settings.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { useNavigation } from './navigation.ts';
import { useAppStart } from './use-app-start.ts';

const STATE: AppState = {
  settings: generateSettings(),
  projects: [generateProject({ id: 'latest' }), generateProject({ id: 'older' })],
  folders: [],
  projectTypes: generateProjectTypeLabels(),
  savedCodeViewerThemes: [],
};

afterEach(() => {
  localStorage.clear();
});

async function openWindow() {
  const { call: loadApp, answers } = answerWhenTold<[], AppState>();
  const devaim = createFakeDevaim({ loadApp, listModels: () => Promise.resolve(generateModelList()) });
  const app = createScreenApp({ devaim });
  const { start, navigation } = await app.mountComposable(() => ({ start: useAppStart(), navigation: useNavigation() }));
  const read = () => ({
    isReady: start.isReady.value,
    isStarting: start.isStarting.value,
    error: start.error.value,
    failures: start.failures.value,
    modelReads: devaim.listModels.mock.calls.length,
  });
  return { start, navigation, answers, read };
}

describe('useAppStart', () => {
  it('is ready once it read the projects and chose the first screen, and has OpenCode list its models', async () => {
    localStorage.setItem('selection', 'older');
    const { start, navigation, answers, read } = await openWindow();
    const whileReading = read();

    // The Overview would flash if the window drew its screens before it knew the first one.
    let shown: unknown = 'nothing';
    watch(
      start.isReady,
      () => {
        shown = navigation.current.selection;
      },
      { flush: 'sync' },
    );

    answers[0]?.resolve(STATE);
    await vi.waitUntil(() => start.isReady.value);

    expect({ whileReading, shown }).toEqual({
      whileReading: { isReady: false, isStarting: true, error: null, failures: 0, modelReads: 0 },
      shown: 'older',
    });
    await vi.waitFor(() => {
      expect(read()).toEqual({ isReady: true, isStarting: false, error: null, failures: 0, modelReads: 1 });
    });
  });

  it('says why it failed, also while the user tries again, and each time', async () => {
    const { start, navigation, answers, read } = await openWindow();
    const [first, second] = [new Error('projects.json'), new Error('folders.json')];

    answers[0]?.reject(first);
    await vi.waitUntil(() => !start.isStarting.value);
    const failed = read();
    const again = start.start();
    const whileTrying = read();
    answers[1]?.reject(second);
    await again;
    const failedAgain = read();
    const last = start.start();
    answers[2]?.resolve(STATE);
    await last;

    expect({ failed, whileTrying, failedAgain }).toEqual({
      failed: { isReady: false, isStarting: false, error: first, failures: 1, modelReads: 0 },
      whileTrying: { isReady: false, isStarting: true, error: first, failures: 1, modelReads: 0 },
      failedAgain: { isReady: false, isStarting: false, error: second, failures: 2, modelReads: 0 },
    });
    expect({ isReady: start.isReady.value, shown: navigation.current.selection }).toEqual({ isReady: true, shown: 'overview' });
  });
});
