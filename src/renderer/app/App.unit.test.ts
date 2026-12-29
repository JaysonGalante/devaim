import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { createMemoryHistory } from 'vue-router';
import { createGateways, mountRendererApp } from '#renderer/main.ts';
import type { AppState } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import type { Language } from '#shared/i18n/languages.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateModelList } from '#test-support/generators/model-list.ts';
import { generateProjectTypeLabels } from '#test-support/generators/project.ts';
import { generateSettings } from '#test-support/generators/settings.ts';
import { listAxeViolations } from '#test-support/render-component.ts';

const STATE: AppState = {
  settings: generateSettings(),
  projects: [],
  folders: [],
  projectTypes: generateProjectTypeLabels(),
  savedCodeViewerThemes: [],
};

afterEach(() => {
  localStorage.clear();
});

function openWindow({ language = 'en' }: { language?: Language } = {}) {
  const { call: loadApp, answers } = answerWhenTold<[], AppState>();
  const devaim = createFakeDevaim({
    loadApp,
    listModels: () => Promise.resolve(generateModelList()),
    listNotifications: () => Promise.resolve([]),
    logWindowError: () => {},
  });
  devaim.appLanguage = language;
  const target = document.createElement('div');
  document.body.append(target);
  const { app, router } = mountRendererApp(target, { history: createMemoryHistory(), gateways: createGateways(devaim) });
  onTestFinished(() => {
    app.unmount();
    target.remove();
  });
  const failOutsideVue = (message: string) => {
    window.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason: new Error(message) }));
  };
  return { target, answers, router, failOutsideVue };
}

const listAlerts = () =>
  screen
    .queryAllByRole('alert')
    .map((alert) => alert.textContent.trim())
    .filter(Boolean);

describe('the window', () => {
  it('is empty while devaim starts, then shows the sidebar and the first screen', async () => {
    const { target, answers } = openWindow();
    const whileStarting = target.textContent;

    answers[0]?.resolve(STATE);
    await screen.findByRole('navigation', { name: 'Projects' });

    expect(whileStarting).toBe('');
    expect(within(screen.getByRole('region', { name: 'devaim' })).getByRole('heading', { level: 1 }).textContent).toBe('devaim');
    expect(await listAxeViolations(target)).toEqual([]);
  });

  it.each<{ language: Language; title: string; reason: string; hint: string; button: string }>([
    {
      language: 'en',
      title: 'devaim could not start',
      reason: 'devaim cannot read /data/projects.json: line 3',
      hint: 'Fix the problem, then try again. devaim never overwrites a file that it cannot read.',
      button: 'Try again',
    },
    {
      language: 'fr',
      title: "devaim n'a pas pu démarrer",
      reason: 'devaim ne peut pas lire /data/projects.json\u00a0: line 3',
      hint: "Corrigez le problème, puis réessayez. devaim n'écrase jamais un fichier qu'il ne peut pas lire.",
      button: 'Réessayer',
    },
  ])('says why devaim could not start, and lets the user try again ($language)', async ({ language, title, reason, hint, button }) => {
    const { target, answers } = openWindow({ language });

    answers[0]?.reject(new UserFacingError('errors.files.unreadable', { path: '/data/projects.json', reason: 'line 3' }));
    await screen.findByRole('heading', { level: 1, name: title });
    const shown = { text: screen.getByRole('main').textContent, alerts: listAlerts(), violations: await listAxeViolations(target) };
    const tryAgain = screen.getByRole('button', { name: button });
    await userEvent.click(tryAgain);
    const whileTrying = { isBusy: tryAgain.getAttribute('aria-disabled'), alerts: listAlerts(), reads: answers.length };
    answers[1]?.resolve(STATE);
    await vi.waitFor(() => {
      expect(screen.queryByRole('heading', { level: 1, name: title })).toBeNull();
    });

    expect({ shown, whileTrying, afterwards: listAlerts() }).toEqual({
      shown: { text: [title, reason, hint, button].join(''), alerts: [reason], violations: [] },
      whileTrying: { isBusy: 'true', alerts: [reason], reads: 2 },
      afterwards: [],
    });
  });

  it.each<{ language: Language; prefix: string; button: string }>([
    { language: 'en', prefix: 'Something went wrong: ', button: 'Dismiss' },
    { language: 'fr', prefix: 'Un problème est survenu\u00a0: ', button: 'Fermer' },
  ])('says the last error that no screen shows, until the user dismisses it ($language)', async ({ language, prefix, button }) => {
    const { target, answers, router, failOutsideVue } = openWindow({ language });
    answers[0]?.resolve(STATE);
    await screen.findByRole('heading', { level: 1, name: 'devaim' });

    failOutsideVue('No browser');
    await vi.waitUntil(() => listAlerts().length > 0);
    const first = screen.getAllByRole('alert').find((alert) => alert.textContent !== '');
    const [firstText] = listAlerts();
    failOutsideVue('No browser');
    await vi.waitUntil(() => first && !first.isConnected);
    const again = listAlerts();
    failOutsideVue('No mail');
    await vi.waitUntil(() => listAlerts()[0] !== firstText);
    const [next] = listAlerts();
    const violations = await listAxeViolations(target);
    const shownBefore = router.currentRoute.value;
    await userEvent.click(within(screen.getAllByRole('alert')[0] ?? target).getByRole('button', { name: button }));
    await vi.waitUntil(() => router.currentRoute.value !== shownBefore);

    expect({
      first: firstText?.startsWith(`${prefix}No browser`),
      again,
      next: next?.startsWith(`${prefix}No mail`),
      violations,
      afterwards: listAlerts(),
    }).toEqual({
      first: true,
      again: [firstText],
      next: true,
      violations: [],
      afterwards: [],
    });
  });

  it('says again that devaim could not start, in the same words', async () => {
    const { answers } = openWindow();
    answers[0]?.reject(new Error('projects.json'));
    const first = await screen.findByText('projects.json');

    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    answers[1]?.reject(new Error('projects.json'));
    await vi.waitUntil(() => !first.isConnected);

    expect(listAlerts()).toEqual(['projects.json']);
  });

  it('dismisses an error even when devaim could not start, and forgets nothing of the last time', async () => {
    localStorage.setItem('selection', 'help');
    const { answers, failOutsideVue } = openWindow();
    answers[0]?.reject(new Error('projects.json'));
    await screen.findByRole('heading', { level: 1, name: 'devaim could not start' });
    failOutsideVue('No browser');

    await userEvent.click(await screen.findByRole('button', { name: 'Dismiss' }));

    expect({ alerts: listAlerts(), last: localStorage.getItem('selection') }).toEqual({ alerts: ['projects.json'], last: 'help' });
  });
});
