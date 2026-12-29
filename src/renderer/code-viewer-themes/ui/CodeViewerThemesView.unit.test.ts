import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isProxy, nextTick } from 'vue';
import { writeSettings } from '#renderer/settings/index.ts';
import type { AddedCodeViewerTheme, CodeViewerTheme, InvokeApi, Settings, SettingsChanges } from '#shared/contract';
import { type Color, formatOpaqueColor, parseColor } from '#shared/color.ts';
import { UserFacingError, encodeErrorMessage } from '#shared/errors.ts';
import { changePaletteColor, readPaletteColor } from '#shared/code-viewer-themes/palette.ts';
import { BUILT_IN_THEMES } from '#shared/code-viewer-themes/built-in-themes.ts';
import type { Language } from '#shared/i18n/languages.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateCodeViewerTheme } from '#test-support/generators/code-viewer-theme.ts';
import { generateSettings } from '#test-support/generators/settings.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { writeSavedThemes } from '../application/queries.ts';
import CodeViewerThemesView from './CodeViewerThemesView.vue';

beforeEach(() => {
  localStorage.clear();
});

// The main process, which keeps the themes that it is given. As Electron, it refuses the proxies of Vue.
function keepThemes(saved: CodeViewerTheme[]): Partial<InvokeApi> {
  let themes = saved;
  const answer = (next: CodeViewerTheme[]) => {
    for (const { palette } of next) if (isProxy(palette) || isProxy(palette.tokens)) throw new Error('An object could not be cloned.');
    themes = next;
    return structuredClone(themes);
  };
  const without = (themeId: string) => themes.filter(({ id }) => id !== themeId);
  return {
    saveCodeViewerTheme: (theme) => Promise.resolve(answer([...without(theme.id), theme])),
    resetCodeViewerTheme: (themeId) => Promise.resolve(answer(without(themeId))),
    deleteCodeViewerTheme: (themeId) => Promise.resolve(answer(without(themeId))),
    createCodeViewerTheme: (theme) =>
      Promise.resolve({ id: 'created', name: theme.name, themes: answer([...themes, { ...theme, id: 'created' }]) }),
  };
}

async function drawThemes({
  settings = {},
  language = 'en',
  saved = [],
  calls = {},
}: { settings?: Partial<Settings>; language?: Language; saved?: CodeViewerTheme[]; calls?: Partial<InvokeApi> } = {}) {
  let current = generateSettings(settings);
  const devaim = createFakeDevaim({
    updateSettings: vi.fn((changes: SettingsChanges) => {
      current = { ...current, ...changes };
      return Promise.resolve(current);
    }),
    fetchSettings: () => Promise.resolve((current = { ...current, codeViewerThemeId: 'auto' })),
    ...keepThemes(saved),
    ...calls,
  });
  const app = createScreenApp({ devaim, language });
  writeSettings(app.data.queryClient, current);
  writeSavedThemes(app.data.queryClient, saved);
  const { host } = await app.mountScreen(CodeViewerThemesView, {});
  return { app, devaim, host };
}

function findBuiltIn(id: string): CodeViewerTheme {
  const theme = BUILT_IN_THEMES.find((builtIn) => builtIn.id === id);
  if (!theme) throw new Error(`devaim ships no theme ${id}.`);
  return theme;
}

const BLACK: Color = { red: 0, green: 0, blue: 0, alpha: 1 };
const NORD = findBuiltIn('nord');
const RED_NORD = { ...NORD, palette: changePaletteColor(NORD.palette, 'keyword', '#ff0000') };
const findCode = () => within(screen.getByRole('region', { name: 'Preview' })).getByRole('group');
const readBackground = () => findCode().style.getPropertyValue('--code-background');
const listThemes = (group = /^Built-in/) =>
  screen.queryAllByRole('group', { name: group }).flatMap((themes) =>
    within(themes)
      .queryAllByRole<HTMLInputElement>('radio')
      .map(({ labels }) => labels?.[0]?.textContent.trim()),
  );
const findColor = (name: string) => screen.getByRole<HTMLInputElement>('textbox', { name });
const findTitle = (host: HTMLElement = document.body) => within(host).getByRole('heading', { level: 4 });
// The words that show: the marks that do not are there too, for their place.
const readTitle = (host?: HTMLElement) => {
  const title = findTitle(host).cloneNode(true) as HTMLElement;
  for (const hidden of title.querySelectorAll('.is-hidden')) hidden.remove();
  return title.textContent;
};
const BUTTONS = ['Discard changes', 'Reset to default', 'Delete theme', 'Save changes'];
const listButtons = () => BUTTONS.filter((name) => screen.queryByRole('button', { name }) !== null);
const listUsableButtons = (host: HTMLElement = document.body) =>
  BUTTONS.filter((name) => within(host).queryByRole('button', { name })?.getAttribute('aria-disabled') === null);
const canSave = () => screen.getByRole('button', { name: 'Save changes' }).getAttribute('aria-disabled') !== 'true';
const click = async (name: string) => {
  await userEvent.click(screen.getByRole('button', { name }));
  await settle();
};
const changeColor = async (name: string, color: string) => {
  await userEvent.clear(findColor(name));
  await userEvent.type(findColor(name), color);
};
const listSaid = () =>
  screen
    .getAllByRole('status')
    .map((status) => status.textContent)
    .filter(Boolean);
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
      name: readTitle(),
      background: readBackground(),
    }).toEqual({
      first: 'auto',
      count: 32,
      chosen: ['Nord'],
      name: 'NordBuilt-inDark',
      background: 'rgb(46, 52, 64)',
    });
  });

  it('say in the heading whether the chosen one is light', async () => {
    await drawThemes({ settings: { codeViewerThemeId: 'solarized-light' } });

    expect(readTitle()).toBe('Solarized LightBuilt-inLight');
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

  it('come in two groups, with the count of each', async () => {
    await drawThemes({ saved: [generateCodeViewerTheme(), generateCodeViewerTheme(), RED_NORD] });

    const groups = within(screen.getByRole('radiogroup')).getAllByRole('group');

    expect(groups.map((group) => [group.firstElementChild?.textContent, within(group).getAllByRole('radio').length])).toEqual([
      ['Custom (2)', 2],
      ['Built-in (32)', 32],
    ]);
  });

  it.each([{ id: 'auto' }, { id: 'gone' }])('show Auto as chosen when the settings hold $id', async ({ id }) => {
    await drawThemes({ settings: { codeViewerThemeId: id }, language: 'fr' });

    expect({ chosen: listChosen(), name: readTitle() }).toEqual({
      chosen: ['Auto (suit le thème de devaim)'],
      name: 'Devaim LightAutoFourniClair',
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
    await drawThemes({ settings: { codeViewerThemeId: 'nord' }, calls: { updateSettings: () => Promise.reject(new Error('Disk full')) } });

    await userEvent.click(screen.getByRole('radio', { name: 'Dracula' }));
    await settle();

    expect({ chosen: listChosen(), said: listSaid() }).toEqual({
      chosen: ['Nord'],
      said: [expect.stringContaining('Disk full')],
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
      said: listSaid(),
    }).toEqual({
      found: ['Vitesse Dark', 'Vitesse Light'],
      others: true,
      said: ['Nothing matches your search.'],
    });
  });

  it('have no accessibility issue, with the dropdown of the preview open or not', async () => {
    const { host } = await drawThemes({ settings: { codeViewerThemeId: 'nord' } });
    const closed = await listAxeViolations(host);

    await userEvent.click(findPicker());

    expect({ closed, open: await listAxeViolations(host) }).toEqual({ closed: [], open: [] });
  });
});

describe('the colors of a theme', () => {
  it('change in the preview at once, and wait for Save changes, which keeps them', async () => {
    const { app, devaim } = await drawThemes({ settings: { codeViewerThemeId: 'nord' } });

    await changeColor('Background', '#000000');
    const edited = {
      title: readTitle(),
      background: readBackground(),
      buttons: listUsableButtons(),
      saved: devaim.saveCodeViewerTheme.mock.calls.length,
    };
    await click('Save changes');
    const { host } = await app.mountScreen(CodeViewerThemesView, {});

    expect(edited).toEqual({
      title: 'NordBuilt-inDarkUnsaved',
      background: 'rgb(0, 0, 0)',
      buttons: ['Discard changes', 'Save changes'],
      saved: 0,
    });
    expect({
      title: readTitle(host),
      buttons: listUsableButtons(host),
      said: listSaid(),
      saved: devaim.saveCodeViewerTheme.mock.calls,
    }).toEqual({
      title: 'NordBuilt-inDarkModified',
      buttons: ['Reset to default'],
      said: ['The theme Nord is saved.'],
      saved: [[{ ...NORD, palette: { ...NORD.palette, background: '#000000', gutterBackground: '#000000' } }]],
    });
  });

  it('show those that the user saved, which can change and be saved again, or go back to those of devaim', async () => {
    const { devaim } = await drawThemes({ settings: { codeViewerThemeId: 'nord' }, saved: [RED_NORD] });

    const opened = [findColor('Keyword').value, canSave(), listThemes().filter((name) => name?.includes('Modified'))];
    await changeColor('Background', '#111111');
    await click('Save changes');
    const saved = devaim.saveCodeViewerTheme.mock.calls[0]?.[0].palette;
    await click('Reset to default');

    expect(opened).toEqual(['#ff0000', false, ['NordModified']]);
    expect(saved && [saved.background, readPaletteColor(saved, 'keyword')]).toEqual(['#111111', '#ff0000']);
    expect({
      title: readTitle(),
      keyword: findColor('Keyword').value,
      said: listSaid(),
      focus: document.activeElement?.textContent.trim(),
    }).toEqual({
      title: 'NordBuilt-inDark',
      keyword: '#81a1c1',
      said: ['The theme Nord has its own colors again.'],
      focus: 'Reset to default',
    });
  });

  it('stay as a draft while the user looks at another theme or another screen, until they discard it', async () => {
    const { app, host } = await drawThemes({ settings: { codeViewerThemeId: 'nord' } });
    await changeColor('Keyword', '#00ff00');

    await userEvent.click(screen.getByRole('radio', { name: 'Dracula' }));
    await settle();
    const onDracula = {
      title: readTitle(),
      canSave: canSave(),
      drafts: listThemes().filter((name) => name?.includes('Unsaved')),
    };
    host.remove();
    await app.mountScreen(CodeViewerThemesView, {});
    await userEvent.click(screen.getByRole('radio', { name: /^Nord/ }));
    await settle();
    const back = [readTitle(), findColor('Keyword').value];
    await click('Discard changes');

    expect(onDracula).toEqual({ title: 'DraculaBuilt-inDark', canSave: false, drafts: ['NordUnsaved'] });
    expect(back).toEqual(['NordBuilt-inDarkUnsaved', '#00ff00']);
    expect({ title: readTitle(), keyword: findColor('Keyword').value, canSave: canSave() }).toEqual({
      title: 'NordBuilt-inDark',
      keyword: '#81a1c1',
      canSave: false,
    });
  });

  it('are no change once the user writes the ones they had', async () => {
    await drawThemes({ settings: { codeViewerThemeId: 'nord' } });

    await changeColor('Keyword', '#00ff00');
    const changed = canSave();
    await changeColor('Keyword', 'rgb(129, 161, 193)');

    expect([changed, canSave(), readTitle()]).toEqual([true, false, 'NordBuilt-inDark']);
  });

  it('keep what the user changes while devaim saves', async () => {
    const answers: Array<(themes: CodeViewerTheme[]) => void> = [];
    await drawThemes({
      settings: { codeViewerThemeId: 'nord' },
      calls: { saveCodeViewerTheme: () => new Promise((resolve) => answers.push(resolve)) },
    });
    await changeColor('Keyword', '#ff0000');
    await click('Save changes');

    await changeColor('String', '#0000ff');
    answers[0]?.([RED_NORD]);
    await settle();

    expect([readTitle(), findColor('Keyword').value, findColor('String').value, canSave()]).toEqual([
      'NordBuilt-inDarkUnsaved',
      '#ff0000',
      '#0000ff',
      true,
    ]);
  });

  it('make a theme that is as the user saved it the start of a new one', async () => {
    const { devaim } = await drawThemes({ settings: { codeViewerThemeId: 'nord' }, saved: [RED_NORD] });

    await click('New theme');
    await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), 'Mine');
    await click('Create theme');

    expect([devaim.createCodeViewerTheme.mock.calls, listChosen()]).toEqual([
      [[{ name: 'Mine', appearance: 'dark', palette: RED_NORD.palette }]],
      ['Mine'],
    ]);
  });

  it('stay as a draft when the save fails, and say why each time, until the user looks at another theme', async () => {
    await drawThemes({
      settings: { codeViewerThemeId: 'nord' },
      calls: { saveCodeViewerTheme: () => Promise.reject(new Error('Disk full')), listSavedCodeViewerThemes: () => Promise.resolve([]) },
    });
    await changeColor('Keyword', '#ff0000');

    await click('Save changes');
    const alert = screen.getByRole('alert');
    const said = alert.textContent;
    await click('Save changes');
    // A new alert, as a screen reader does not say the same one again.
    const isSaidAgain = screen.getByRole('alert') !== alert;
    const kept = [readTitle(), canSave()];
    await userEvent.click(screen.getByRole('radio', { name: 'Dracula' }));
    await settle();

    expect(said).toContain('Disk full');
    expect({ isSaidAgain, kept, onDracula: screen.queryAllByRole('alert').length }).toEqual({
      isSaidAgain: true,
      kept: ['NordBuilt-inDarkUnsaved', true],
      onDracula: 0,
    });
  });

  it('are changed once at a time, while the buttons say that devaim is busy', async () => {
    const answers: Array<(themes: CodeViewerTheme[]) => void> = [];
    const { devaim } = await drawThemes({
      settings: { codeViewerThemeId: 'nord' },
      saved: [RED_NORD],
      calls: { saveCodeViewerTheme: () => new Promise((resolve) => answers.push(resolve)) },
    });
    await changeColor('String', '#0000ff');

    await click('Save changes');
    await click('Save changes');
    await click('Reset to default');
    const busy = listButtons().map((name) => screen.getByRole('button', { name }).getAttribute('aria-disabled'));
    answers[0]?.([RED_NORD]);
    await settle();

    expect({ busy, saves: devaim.saveCodeViewerTheme.mock.calls.length, resets: devaim.resetCodeViewerTheme.mock.calls.length }).toEqual({
      busy: ['true', 'true', 'true'],
      saves: 1,
      resets: 0,
    });
  });

  it('keep the old color that the user writes again while devaim saves the new one', async () => {
    const answers: Array<(themes: CodeViewerTheme[]) => void> = [];
    await drawThemes({
      settings: { codeViewerThemeId: 'nord' },
      calls: { saveCodeViewerTheme: () => new Promise((resolve) => answers.push(resolve)) },
    });
    await changeColor('Keyword', '#ff0000');
    await click('Save changes');

    await changeColor('Keyword', '#81a1c1');
    answers[0]?.([RED_NORD]);
    await settle();

    expect([readTitle(), findColor('Keyword').value]).toEqual(['NordBuilt-inDarkUnsaved', '#81a1c1']);
  });

  it('are no draft when the user writes the saved color again during a save that fails', async () => {
    const failures: Array<(error: Error) => void> = [];
    await drawThemes({
      settings: { codeViewerThemeId: 'nord' },
      calls: {
        saveCodeViewerTheme: () => new Promise((_, reject) => failures.push(reject)),
        listSavedCodeViewerThemes: () => Promise.resolve([]),
      },
    });
    await changeColor('Keyword', '#ff0000');
    await click('Save changes');

    await changeColor('Keyword', '#81a1c1');
    failures[0]?.(new Error('Disk full'));
    await settle();

    expect([readTitle(), canSave()]).toEqual(['NordBuilt-inDark', false]);
  });

  it('say that their save failed on their own theme only', async () => {
    const failures: Array<(error: Error) => void> = [];
    await drawThemes({
      settings: { codeViewerThemeId: 'nord' },
      calls: {
        saveCodeViewerTheme: () => new Promise((_, reject) => failures.push(reject)),
        listSavedCodeViewerThemes: () => Promise.resolve([]),
      },
    });
    const listAlerts = () => screen.queryAllByRole('alert').map((alert) => alert.textContent.trim());
    await changeColor('Keyword', '#ff0000');
    await click('Save changes');
    await userEvent.click(screen.getByRole('radio', { name: 'Dracula' }));

    failures[0]?.(new Error('Disk full'));
    await settle();
    const onDracula = listAlerts();
    await userEvent.click(screen.getByRole('radio', { name: /^Nord/ }));
    await settle();

    expect({ onDracula, onNord: listAlerts() }).toEqual({ onDracula: [], onNord: [expect.stringContaining('Disk full')] });
  });

  it('lose those that are not saved too with Reset to default', async () => {
    await drawThemes({ settings: { codeViewerThemeId: 'nord' }, saved: [RED_NORD] });
    await changeColor('String', '#0000ff');

    await click('Reset to default');

    expect([readTitle(), findColor('Keyword').value, findColor('String').value]).toEqual(['NordBuilt-inDark', '#81a1c1', '#a3be8c']);
  });

  it('leave the focus on the button that the user pressed, which stays', async () => {
    await drawThemes({ settings: { codeViewerThemeId: 'nord' } });
    await changeColor('Keyword', '#ff0000');
    await click('Save changes');
    const afterSave = document.activeElement?.textContent.trim();
    await changeColor('Keyword', '#00ff00');

    await click('Discard changes');

    expect({ afterSave, afterDiscard: document.activeElement?.textContent.trim(), said: listSaid() }).toEqual({
      afterSave: 'Save changes',
      afterDiscard: 'Discard changes',
      said: ['The changes of Nord are discarded.'],
    });
  });

  it.each([
    { id: 'nord', saved: [] },
    { id: 'nord', saved: [RED_NORD] },
    { id: 'mine', saved: [generateCodeViewerTheme({ id: 'mine' })] },
  ])('keep each button and each mark in its place, whatever the user does: $id', async ({ id, saved }) => {
    await drawThemes({ settings: { codeViewerThemeId: id }, saved });
    const readPlaces = () => [listButtons(), findTitle().querySelectorAll('.pill').length];

    const places = [readPlaces()];
    await changeColor('Keyword', '#00ff00');
    places.push(readPlaces());
    await click('Discard changes');
    places.push(readPlaces());
    await changeColor('Keyword', '#00ff00');
    await click('Save changes');
    places.push(readPlaces());

    expect(new Set(places.map((place) => JSON.stringify(place))).size).toBe(1);
  });

  it('are not changed by a second click on Discard changes', async () => {
    const { devaim } = await drawThemes({ settings: { codeViewerThemeId: 'nord' }, saved: [RED_NORD] });
    await changeColor('String', '#0000ff');

    await userEvent.dblClick(screen.getByRole('button', { name: 'Discard changes' }));
    await settle();

    expect([readTitle(), devaim.resetCodeViewerTheme.mock.calls.length]).toEqual(['NordBuilt-inDarkModified', 0]);
  });

  it('are saved with one click after a code of three digits', async () => {
    const { devaim } = await drawThemes({ settings: { codeViewerThemeId: 'nord' } });
    await changeColor('Keyword', '#f00');

    await click('Save changes');

    expect(devaim.saveCodeViewerTheme.mock.calls).toEqual([[RED_NORD]]);
  });

  it('are no change once the user writes those that they have just saved', async () => {
    await drawThemes({ settings: { codeViewerThemeId: 'nord' } });
    await changeColor('Keyword', '#ff0000');
    await click('Save changes');
    await changeColor('Keyword', '#00ff00');

    await changeColor('Keyword', '#ff0000');

    expect(readTitle()).toBe('NordBuilt-inDarkModified');
  });

  it('are saved while the user changes another theme, and leave each theme as it is', async () => {
    const answers: Array<(themes: CodeViewerTheme[]) => void> = [];
    await drawThemes({
      settings: { codeViewerThemeId: 'nord' },
      calls: { saveCodeViewerTheme: () => new Promise((resolve) => answers.push(resolve)) },
    });
    await changeColor('Keyword', '#ff0000');
    await click('Save changes');
    await userEvent.click(screen.getByRole('radio', { name: 'Dracula' }));
    await settle();
    const color = findColor('Keyword').value;
    await changeColor('Keyword', '#00ff00');
    await changeColor('Keyword', color);
    const onDracula = readTitle();

    answers[0]?.([RED_NORD]);
    await settle();

    expect({ onDracula, marks: listThemes().filter((name) => /Modified|Unsaved/.test(name ?? '')) }).toEqual({
      onDracula: 'DraculaBuilt-inDark',
      marks: ['NordModified'],
    });
  });

  it('forget why their save failed once the user discards them, and once the user leaves the theme', async () => {
    const calls = {
      saveCodeViewerTheme: () => Promise.reject(new Error('Disk full')),
      listSavedCodeViewerThemes: () => Promise.resolve([]),
    };
    const scrollIntoView = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => undefined);
    await drawThemes({ settings: { codeViewerThemeId: 'nord' }, calls });
    const countAlerts = () => screen.queryAllByRole('alert').length;
    await changeColor('Keyword', '#ff0000');
    await click('Save changes');
    const failed = [countAlerts(), scrollIntoView.mock.calls.length > 0];
    await userEvent.click(screen.getByRole('radio', { name: 'Dracula' }));
    await settle();
    await userEvent.click(screen.getByRole('radio', { name: /^Nord/ }));
    await settle();
    const back = countAlerts();
    await click('Save changes');
    const again = countAlerts();

    await click('Discard changes');

    expect({ failed, back, again, discarded: countAlerts() }).toEqual({ failed: [1, true], back: 0, again: 1, discarded: 0 });
  });

  it('say in the field of each one, and there only, which color shows in its place', async () => {
    await drawThemes({ settings: { codeViewerThemeId: 'nord' } });
    await changeColor('Keyword', '#2e3441');
    await changeColor('Type', '#ffffff');
    const readNote = (name: string) => document.getElementById(findColor(name).getAttribute('aria-describedby') ?? '')?.textContent;
    const shown = findCode().style.getPropertyValue('--code-keyword');

    const color = readNote('Keyword')?.replace('Shown as ', '') ?? '';

    expect([formatOpaqueColor(parseColor(color) ?? BLACK), readNote('Type')]).toEqual([shown, undefined]);
  });

  it('say that they are saved each time', async () => {
    await drawThemes({ settings: { codeViewerThemeId: 'nord' } });
    const findWords = () => screen.getByText('The theme Nord is saved.').firstChild;
    await changeColor('Keyword', '#ff0000');
    await click('Save changes');
    const first = findWords();
    await changeColor('Keyword', '#00ff00');

    await click('Save changes');

    // A new text, as a screen reader does not say the same one again.
    expect(findWords()).not.toBe(first);
  });

  it('are those of Devaim Dark or Devaim Light under Auto, and make the theme light with its background', async () => {
    const { devaim } = await drawThemes();

    await changeColor('Background', '#000000');
    const title = readTitle();
    await click('Save changes');

    expect({
      title,
      saved: devaim.saveCodeViewerTheme.mock.calls.map(([{ id, appearance }]) => [id, appearance]),
      chosen: listChosen(),
      background: readBackground(),
    }).toEqual({
      title: 'Devaim LightAutoBuilt-inDarkUnsaved',
      saved: [['devaim-light', 'dark']],
      chosen: ['Auto (follows the theme of devaim)'],
      background: 'rgb(0, 0, 0)',
    });
  });

  it('are 26, 14 of them under More colors, and say in which color a text shows when it would be hard to read', async () => {
    await drawThemes({ settings: { codeViewerThemeId: 'nord' } });
    const countPickers = () => screen.getAllByLabelText(/, color picker$/).length;

    const first = countPickers();
    await userEvent.click(screen.getByText('More colors (14)'));
    await nextTick();
    const describedBy = findColor('Comment').getAttribute('aria-describedby');

    expect([first, countPickers()]).toEqual([12, 26]);
    expect(describedBy && document.getElementById(describedBy)?.textContent).toMatch(/^Shown as #[\da-f]{6}$/);
    expect(findColor('Text').getAttribute('aria-describedby')).toBeNull();
  });
});

describe('a theme of the user', () => {
  it('starts with the colors on show, under the name that the user gives, and becomes the chosen one', async () => {
    const { devaim } = await drawThemes({ settings: { codeViewerThemeId: 'nord' }, saved: [RED_NORD] });
    await changeColor('String', '#00ff00');

    await click('New theme');
    await userEvent.type(screen.getByRole('textbox', { name: 'Name', description: 'It starts with the colors of Nord.' }), 'My Midnight');
    await click('Create theme');

    const { palette } = devaim.createCodeViewerTheme.mock.calls[0]?.[0] ?? {};
    expect(palette).toEqual(changePaletteColor(RED_NORD.palette, 'string', '#00ff00'));
    expect({
      isOpen: screen.queryByRole('dialog') !== null,
      customs: listThemes(/^Custom/),
      chosen: listChosen(),
      title: readTitle(),
      buttons: listUsableButtons(),
      drafts: listThemes().filter((name) => name?.includes('Unsaved')),
    }).toEqual({
      isOpen: false,
      customs: ['My Midnight'],
      chosen: ['My Midnight'],
      title: 'My MidnightCustomDark',
      buttons: ['Delete theme'],
      drafts: ['NordUnsaved'],
    });
  });

  it('says that it is created, once, however often the user asks, under a name of 60 characters at most', async () => {
    const answers: Array<(created: AddedCodeViewerTheme) => void> = [];
    const { devaim } = await drawThemes({ calls: { createCodeViewerTheme: () => new Promise((resolve) => answers.push(resolve)) } });
    await click('New theme');
    const field = screen.getByRole<HTMLInputElement>('textbox', { name: 'Name' });
    await userEvent.type(field, 'Mine');

    await click('Create theme');
    await click('Create theme');
    await userEvent.type(field, '{Enter}');
    const dialog = screen.getByRole('dialog');
    const isBusy = [
      within(dialog).getByRole('button', { name: 'Create theme' }).getAttribute('aria-disabled'),
      dialog.querySelector('[aria-busy=true]') !== null || dialog.getAttribute('aria-busy') === 'true',
    ];
    answers[0]?.({ id: 'mine', name: 'Mine', themes: [generateCodeViewerTheme({ id: 'mine', name: 'Mine' })] });
    await settle();

    expect({ isBusy, maxLength: field.maxLength, count: devaim.createCodeViewerTheme.mock.calls.length, said: listSaid() }).toEqual({
      isBusy: ['true', true],
      maxLength: 60,
      count: 1,
      said: ['The theme Mine is created.'],
    });
  });

  it('has no colors of an old theme that had its id', async () => {
    const gone = generateCodeViewerTheme({ id: 'created', name: 'Gone' });
    const { app } = await drawThemes({
      settings: { codeViewerThemeId: 'created' },
      saved: [gone],
      calls: {
        createCodeViewerTheme: (theme) => Promise.resolve({ id: 'created', name: theme.name, themes: [{ ...theme, id: 'created' }] }),
      },
    });
    await changeColor('Keyword', '#ff0000');
    writeSavedThemes(app.data.queryClient, []);
    await nextTick();

    await click('New theme');
    await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), 'Mine');
    await click('Create theme');

    expect([readTitle(), findColor('Keyword').value === '#ff0000']).toEqual(['MineCustomLight', false]);
  });

  it('is not made when devaim refuses, which the dialog says until it opens again', async () => {
    await drawThemes({ calls: { createCodeViewerTheme: () => Promise.reject(new Error('Name taken')) } });
    await click('New theme');
    await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), 'Nord');

    await click('Create theme');
    const alert = screen.getByRole('alert');
    const said = alert.textContent;
    await click('Create theme');
    const isSaidAgain = screen.getByRole('alert') !== alert;
    await click('Cancel');
    await click('New theme');

    expect(said).toContain('Name taken');
    expect(isSaidAgain).toBe(true);
    expect([
      screen.getByRole<HTMLInputElement>('textbox', { name: 'Name' }).value,
      screen
        .queryAllByRole('alert')
        .map((alert) => alert.textContent)
        .join(''),
    ]).toEqual(['', '']);
  });

  it('is deleted, and the code goes back to Auto', async () => {
    const mine = generateCodeViewerTheme({ id: 'mine', name: 'Mine' });
    await drawThemes({ settings: { codeViewerThemeId: 'mine' }, saved: [mine] });
    await changeColor('Keyword', '#ff0000');

    await click('Delete theme');

    expect({
      customs: listThemes(/^Custom/),
      chosen: listChosen(),
      title: readTitle(),
      said: listSaid(),
      hasFocus: document.activeElement === findTitle(),
    }).toEqual({
      customs: [],
      chosen: ['Auto (follows the theme of devaim)'],
      title: 'Devaim LightAutoBuilt-inLight',
      said: ['The theme Mine is deleted.'],
      hasFocus: true,
    });
  });

  it('stays, with its changes, when the user does not confirm', async () => {
    await drawThemes({
      settings: { codeViewerThemeId: 'mine' },
      saved: [generateCodeViewerTheme({ id: 'mine', name: 'Mine' })],
      calls: { deleteCodeViewerTheme: () => Promise.resolve(null) },
    });
    await changeColor('Keyword', '#ff0000');

    await click('Delete theme');

    expect([readTitle(), findColor('Keyword').value, listSaid()]).toEqual(['MineCustomDarkUnsaved', '#ff0000', []]);
  });
});

describe('the files of the themes', () => {
  const MINE = generateCodeViewerTheme({ id: 'mine', name: 'Mine' });

  it('give the theme that the user imports, which becomes the chosen one, without the colors of an old draft', async () => {
    const { app } = await drawThemes({
      settings: { codeViewerThemeId: 'mine' },
      saved: [MINE],
      calls: { importCodeViewerTheme: () => Promise.resolve({ id: 'mine', name: 'Mine', themes: [MINE] }) },
    });
    await changeColor('Keyword', '#ff0000');
    writeSavedThemes(app.data.queryClient, []);
    await nextTick();

    await click('Import…');

    expect({ customs: listThemes(/^Custom/), chosen: listChosen(), title: readTitle(), said: listSaid() }).toEqual({
      customs: ['Mine'],
      chosen: ['Mine'],
      title: 'MineCustomDark',
      said: ['The theme Mine is imported.'],
    });
  });

  it('get the theme on show, with the colors that are not saved, and say where it went, also once the user looks at another theme', async () => {
    const { devaim } = await drawThemes({
      settings: { codeViewerThemeId: 'nord' },
      saved: [RED_NORD],
      calls: { exportCodeViewerTheme: () => Promise.resolve('/home/me/{name} nord.devaim-codeviewer-theme') },
    });
    await changeColor('Background', '#000000');

    await click('Export…');
    const said = listSaid();
    await userEvent.click(screen.getByRole('radio', { name: 'Dracula' }));
    await settle();

    const palette = { ...RED_NORD.palette, background: '#000000', gutterBackground: '#000000' };
    expect(devaim.exportCodeViewerTheme.mock.calls).toEqual([[{ ...NORD, palette }]]);
    // The line stays: the list would move under the pointer if it went.
    const words = 'The theme Nord is exported to /home/me/{name} nord.devaim-codeviewer-theme';
    expect({ said, onDracula: listSaid() }).toEqual({ said: [words], onDracula: [words] });
  });

  it('say again where the theme went when the user exports it again', async () => {
    await drawThemes({ calls: { exportCodeViewerTheme: () => Promise.resolve('/home/me/theme') } });
    const findWords = () => screen.getByText('The theme Devaim Light is exported to /home/me/theme').firstChild;
    await click('Export…');
    const first = findWords();

    await click('Export…');

    // A new text, as a screen reader does not say the same one again.
    expect(findWords()).not.toBe(first);
  });

  it('get a theme as the user saved it, which Electron can copy', async () => {
    const { devaim } = await drawThemes({
      settings: { codeViewerThemeId: 'nord' },
      saved: [RED_NORD],
      calls: { exportCodeViewerTheme: () => Promise.resolve(null) },
    });

    await click('Export…');

    const [theme] = devaim.exportCodeViewerTheme.mock.calls[0] ?? [];
    expect([theme, isProxy(theme), isProxy(theme?.palette.tokens)]).toEqual([RED_NORD, false, false]);
  });

  it('say the name of the theme that was exported, although the user chose another one meanwhile', async () => {
    const answers: Array<(path: string) => void> = [];
    await drawThemes({
      settings: { codeViewerThemeId: 'nord' },
      calls: { exportCodeViewerTheme: () => new Promise((resolve) => answers.push(resolve)) },
    });
    await click('Export…');
    await userEvent.click(screen.getByRole('radio', { name: 'Dracula' }));

    answers[0]?.('/home/me/nord');
    await settle();

    const line = screen.getByText('The theme Nord is exported to /home/me/nord');
    expect(line.classList.contains('visually-hidden')).toBe(false);
  });

  it.each(['Import…', 'Export…'])('change nothing and say nothing when the user closes the dialog of %s', async (name) => {
    await drawThemes({
      settings: { codeViewerThemeId: 'nord' },
      calls: { importCodeViewerTheme: () => Promise.resolve(null), exportCodeViewerTheme: () => Promise.resolve(null) },
    });

    await click(name);

    expect([listChosen(), listSaid(), screen.queryAllByRole('alert')]).toEqual([['Nord'], [], []]);
  });

  it('say no more that a theme is imported once the user deletes it', async () => {
    await drawThemes({ calls: { importCodeViewerTheme: () => Promise.resolve({ id: 'mine', name: 'Mine', themes: [MINE] }) } });
    await click('Import…');

    await click('Delete theme');

    expect(listSaid()).toEqual(['The theme Mine is deleted.']);
  });

  it('ask for one file at a time', async () => {
    const { devaim } = await drawThemes({
      calls: { importCodeViewerTheme: () => new Promise(() => undefined), exportCodeViewerTheme: () => new Promise(() => undefined) },
    });

    await click('Import…');
    await click('Import…');
    await click('Export…');

    expect([devaim.importCodeViewerTheme.mock.calls.length, devaim.exportCodeViewerTheme.mock.calls.length]).toEqual([1, 0]);
  });

  it('say why a file is refused, each time, in view, and no more once the next one is taken', async () => {
    const refusal = new Error(encodeErrorMessage(new UserFacingError('errors.codeThemes.notAColor', { place: 'palette.background' })));
    const answers = [
      () => Promise.reject(refusal),
      () => Promise.reject(refusal),
      () => Promise.resolve({ id: 'mine', name: 'Mine', themes: [MINE] }),
    ];
    const scrollIntoView = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => undefined);
    await drawThemes({
      calls: {
        importCodeViewerTheme: () => answers.shift()?.() ?? Promise.resolve(null),
        listSavedCodeViewerThemes: () => Promise.resolve([]),
      },
    });

    await click('Import…');
    const alert = screen.getByRole('alert');
    const said = [alert.textContent.trim(), scrollIntoView.mock.calls.length > 0];
    await click('Import…');
    const isSaidAgain = screen.getByRole('alert') !== alert;
    await click('Import…');

    expect({ said, isSaidAgain, after: screen.queryAllByRole('alert').length, chosen: listChosen() }).toEqual({
      said: ['devaim cannot use this theme: palette.background is not a color, such as #1a1b26, in its file.', true],
      isSaidAgain: true,
      after: 0,
      chosen: ['Mine'],
    });
  });
});

describe('the preview of a theme', () => {
  it('shows a change in color, with what is added and removed', async () => {
    await drawThemes({ settings: { codeViewerThemeId: 'nord' } });

    await vi.waitFor(() => {
      expect(findCode().querySelectorAll('.code-keyword').length).toBeGreaterThan(0);
    });

    const readColumn = (index: number) =>
      [...(findCode().firstElementChild?.children ?? [])].map((line) => line.children[index]?.textContent ?? '');
    const signs = readColumn(2).filter(Boolean);
    const pointed = [...findCode().querySelectorAll('.is-pointed')].map((line) => line.textContent);
    expect({
      pointed,
      before: readColumn(0),
      after: readColumn(1),
      signs,
      language: findPicker().textContent.trim(),
      takesFocus: findCode().tabIndex,
    }).toEqual({
      pointed: ['11// The theme of the diff, by its id'],
      before: ['', '1', '2', '3', '4', '', '', '', '5'],
      after: ['', '1', '2', '', '', '3', '4', '5', '6'],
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
