import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { writeSettings } from '#renderer/settings/index.ts';
import type { Settings, SettingsChanges } from '#shared/contract';
import type { Language } from '#shared/i18n/languages.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateSettings } from '#test-support/generators/settings.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import CodeViewerThemesView from './CodeViewerThemesView.vue';

beforeEach(() => {
  localStorage.clear();
});

async function drawThemes({
  settings = {},
  language = 'en',
  updateSettings = (changes: SettingsChanges) => Promise.resolve({ ...generateSettings(settings), ...changes } as Settings),
}: { settings?: Partial<Settings>; language?: Language; updateSettings?: (changes: SettingsChanges) => Promise<Settings> } = {}) {
  const devaim = createFakeDevaim({ updateSettings: vi.fn(updateSettings) });
  const app = createScreenApp({ devaim, language });
  writeSettings(app.data.queryClient, generateSettings(settings));
  const { host } = await app.mountScreen(CodeViewerThemesView, {});
  return { app, devaim, host };
}

const findCode = () => within(screen.getByRole('region', { name: 'Preview' })).getByRole('group');
const readBackground = () => findCode().style.getPropertyValue('--code-background');
const listThemes = () =>
  within(screen.getByRole('group', { name: /^Built-in/ }))
    .queryAllByRole<HTMLInputElement>('radio')
    .map(({ labels }) => labels?.[0]?.textContent.trim());
const listChosen = () =>
  screen
    .getAllByRole<HTMLInputElement>('radio')
    .filter(({ checked }) => checked)
    .map(({ labels }) => labels?.[0]?.textContent.trim());
const findPicker = () => screen.getByRole('button', { name: /^Language of the preview/ });
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

describe('the themes of the code', () => {
  it('are listed with the chosen one, whose name and preview show beside', async () => {
    await drawThemes({ settings: { codeViewerThemeId: 'nord' } });

    expect({
      first: screen.getByRole('radiogroup', { name: 'Code viewer themes' }).querySelector('input')?.value,
      count: listThemes().length,
      chosen: listChosen(),
      name: screen.getByRole('heading', { name: /^Nord/ }).textContent,
      background: readBackground(),
    }).toEqual({
      first: 'auto',
      count: 32,
      chosen: ['Nord'],
      name: 'NordDark',
      background: 'rgb(46, 52, 64)',
    });
  });

  it('say in the heading whether the chosen one is light', async () => {
    await drawThemes({ settings: { codeViewerThemeId: 'solarized-light' } });

    expect(screen.getByRole('heading', { name: /^Solarized/ }).textContent).toBe('Solarized LightLight');
  });

  it('show a few of their colors on their background, and Auto none', async () => {
    await drawThemes();

    const readColors = (name: string) => {
      const colors = screen.getByRole<HTMLInputElement>('radio', { name }).labels?.[0]?.querySelector<HTMLElement>('[aria-hidden]');
      return colors && [colors, ...colors.querySelectorAll('span')].map(({ style }) => style.backgroundColor);
    };

    expect({ nord: readColors('Nord'), auto: readColors('Auto (follows the theme of devaim)') }).toEqual({
      nord: ['#2e3440', '#81a1c1', '#a3be8c', '#88c0d0', '#b48ead'],
      auto: null,
    });
  });

  it('apply with the arrow keys too', async () => {
    const { devaim } = await drawThemes({ settings: { codeViewerThemeId: 'nord' } });

    screen.getByRole('radio', { name: 'Nord' }).focus();
    await userEvent.keyboard('{ArrowDown}');
    await settle();

    expect({ chosen: listChosen(), saved: devaim.updateSettings.mock.calls }).toEqual({
      chosen: ['Tokyo Night'],
      saved: [[{ codeViewerThemeId: 'tokyo-night' }]],
    });
  });

  it.each([{ id: 'auto' }, { id: 'gone' }])('show Auto as chosen when the settings hold $id', async ({ id }) => {
    await drawThemes({ settings: { codeViewerThemeId: id }, language: 'fr' });

    expect({ chosen: listChosen(), name: screen.getByRole('heading', { name: 'Auto' }).textContent }).toEqual({
      chosen: ['Auto (suit le thème de devaim)'],
      name: 'Auto',
    });
  });

  it('apply at once when the user picks one, and Auto too', async () => {
    const { devaim } = await drawThemes();

    await userEvent.click(screen.getByRole('radio', { name: 'Dracula' }));
    await settle();
    const inDracula = { chosen: listChosen(), background: readBackground() };
    await userEvent.click(screen.getByRole('radio', { name: /^Auto/ }));
    await settle();

    expect({ inDracula, chosen: listChosen(), saved: devaim.updateSettings.mock.calls }).toEqual({
      inDracula: { chosen: ['Dracula'], background: 'rgb(40, 42, 54)' },
      chosen: ['Auto (follows the theme of devaim)'],
      saved: [[{ codeViewerThemeId: 'dracula' }], [{ codeViewerThemeId: 'auto' }]],
    });
  });

  it('go back to the saved one when the choice is not saved, and say why', async () => {
    await drawThemes({ settings: { codeViewerThemeId: 'nord' }, updateSettings: () => Promise.reject(new Error('Disk full')) });

    await userEvent.click(screen.getByRole('radio', { name: 'Dracula' }));
    await settle();

    expect({ chosen: listChosen(), said: screen.getAllByRole('status').map((status) => status.textContent) }).toEqual({
      chosen: ['Nord'],
      said: ['', expect.stringContaining('Disk full')],
    });
  });

  it('are searched by name, while Auto stays', async () => {
    await drawThemes();
    const search = screen.getByRole('searchbox', { name: 'Search a theme' });

    await userEvent.type(search, 'vitesse');
    const found = listThemes();
    await userEvent.type(search, ' none');

    expect({
      found,
      others: screen.queryByRole('radio', { name: /^Auto/ }) !== null,
      said: screen.getAllByRole('status')[0]?.textContent,
    }).toEqual({
      found: ['Vitesse Dark', 'Vitesse Light'],
      others: true,
      said: 'Nothing matches your search.',
    });
  });

  it('have no accessibility issue, with the dropdown of the preview open or not', async () => {
    const { host } = await drawThemes({ settings: { codeViewerThemeId: 'nord' } });
    const closed = await listAxeViolations(host);

    await userEvent.click(findPicker());

    expect({ closed, open: await listAxeViolations(host) }).toEqual({ closed: [], open: [] });
  });
});

describe('the preview of a theme', () => {
  it('shows a change in color, with what is added and removed', async () => {
    await drawThemes({ settings: { codeViewerThemeId: 'nord' } });

    await vi.waitFor(() => {
      expect(findCode().querySelectorAll('.code-keyword').length).toBeGreaterThan(0);
    });

    const signs = [...findCode().children].map((line) => line.firstElementChild?.textContent).filter(Boolean);
    expect({ signs, language: findPicker().textContent.trim(), takesFocus: findCode().tabIndex }).toEqual({
      signs: ['−', '−', '+', '+', '+'],
      language: 'TypeScript',
      // A long line scrolls with the arrow keys.
      takesFocus: 0,
    });
  });

  it('changes of language with the dropdown, whose search finds the frameworks of a language, and remembers the choice', async () => {
    const { app } = await drawThemes();
    await userEvent.click(findPicker());
    await userEvent.keyboard('python');
    const found = screen.getAllByRole('option').map((option) => option.textContent.trim());

    await userEvent.keyboard('{ArrowDown}{Enter}');
    await nextTick();
    const shown = { language: findPicker().textContent.trim(), code: findCode().textContent.includes('FastAPI(title="Themes")') };
    const { host } = await app.mountScreen(CodeViewerThemesView, {});

    expect({ found, shown, next: within(host).queryAllByRole('button', { name: 'Language of the preview, FastAPI' }).length }).toEqual({
      found: ['Python', 'FastAPI', 'Django', 'Flask'],
      shown: { language: 'FastAPI', code: true },
      next: 1,
    });
  });

  it('opens its dropdown on the chosen language, whose dot a framework shares', async () => {
    localStorage.setItem('codeThemeSample', 'fastapi');
    await drawThemes();
    await userEvent.click(findPicker());

    const chosen = screen.getAllByRole('option', { selected: true });
    const readDot = (name: string) =>
      screen.getByRole('option', { name }).querySelector<HTMLElement>('.language-dot')?.getAttribute('style');

    expect({
      chosen: chosen.map((option) => [option.textContent.trim(), option.querySelector('.is-chosen') !== null]),
      others: document.querySelectorAll('.is-chosen').length,
      isDotShared: readDot('FastAPI') === readDot('Python') && readDot('FastAPI') !== readDot('TypeScript'),
    }).toEqual({ chosen: [['FastAPI', true]], others: 1, isDotShared: true });
  });

  it('says that nothing matches, and starts a new search the next time', async () => {
    await drawThemes();
    await userEvent.click(findPicker());
    await userEvent.keyboard('cobol');
    const isEmpty = screen.queryAllByRole('option').length === 0 && screen.queryByText('Nothing matches your search.') !== null;

    await userEvent.keyboard('{Escape}');
    await userEvent.click(findPicker());

    expect({ isEmpty, count: screen.getAllByRole('option').length }).toEqual({ isEmpty: true, count: 40 });
  });
});
