import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { settingsQuery, writeSettings } from '#renderer/settings/index.ts';
import type { FigmaLink, FigmaMockups, InvokeApi } from '#shared/contract';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateFigmaFrame, generateFigmaLink } from '#test-support/generators/figma.ts';
import { generateSettings } from '#test-support/generators/settings.ts';
import { REFRESH_BUTTON_PLACE, cloneWithRefreshButtonPlace, describeMarkup } from '#test-support/markup.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { MockupsView } from '../index.ts';

const MINUTE_MS = 60 * 1000;
// Refresh, with the time of the last read in its name.
const REFRESH = /^Refresh/;
const PROJECT_ID = 'project-1';
const REMINDERS = generateFigmaLink({ fileKey: 'Reminders' });
const EMAILS = generateFigmaLink({ fileKey: 'Emails', nodeId: '4:2' });
const EMAILS_NAME = 'Emails · 4:2';
const [TEAM, SEND, MAIL] = [
  generateFigmaFrame({ id: '1:1', name: 'Team list', pageName: 'Reminder flow' }),
  generateFigmaFrame({ id: '1:2', name: 'Send a reminder', pageName: 'Reminder flow' }),
  generateFigmaFrame({ id: '2:1', name: 'Reminder email', pageName: 'Emails' }),
] as const;
const REMINDERS_FILE: FigmaMockups = { fileName: 'Reminders', frames: [TEAM, SEND, MAIL] };
// Its second frame has the id of one of the other file.
const EMAILS_FILE: FigmaMockups = {
  fileName: 'All the emails',
  frames: [generateFigmaFrame({ id: '7:1', name: 'Welcome' }), generateFigmaFrame({ id: SEND.id, name: 'Goodbye' })],
};

async function openTab({
  links = [REMINDERS, EMAILS],
  calls = {},
  lastShow = {},
}: { links?: FigmaLink[]; calls?: Partial<InvokeApi>; lastShow?: { isFocusKept?: boolean } } = {}) {
  const devaim = createFakeDevaim({
    listFigmaLinks: () => Promise.resolve(links),
    fetchFigmaMockups: ({ fileKey }) => Promise.resolve(fileKey === EMAILS.fileKey ? EMAILS_FILE : REMINDERS_FILE),
    openExternal: () => Promise.resolve(),
    ...calls,
  });
  const app = createScreenApp({ devaim });
  app.data.queryClient.setQueryData(settingsQuery(devaim).queryKey, generateSettings());
  const { host, mounted } = await app.mountScreen(MockupsView, { projectId: PROJECT_ID, isShown: true, lastShow });
  await settle();
  let hasToken = false;
  let shown = lastShow;
  const show = async (options: { isFocusKept?: boolean } = {}) => {
    shown = options;
    mounted.update({ projectId: PROJECT_ID, isShown: true, lastShow: shown });
    await settle();
  };
  const hide = async () => {
    mounted.update({ projectId: PROJECT_ID, isShown: false, lastShow: shown });
    await settle();
  };
  return {
    app,
    host,
    mounted,
    devaim,
    show,
    hide,
    showAgain: async (options?: { isFocusKept?: boolean }) => {
      await hide();
      await show(options);
    },
    // The user saves a Figma token in Settings, or removes it.
    changeAccount: async () => {
      hasToken = !hasToken;
      const settings = generateSettings();
      writeSettings(app.data.queryClient, { ...settings, savedSecrets: { ...settings.savedSecrets, figmaToken: hasToken } });
      await settle();
    },
    // The agent, or a sync, writes in a file that can hold a link.
    changeFile: async () => {
      devaim.emit('devaimFileChanged', { projectId: PROJECT_ID, fileName: 'issue.md', content: 'https://www.figma.com/design/New' });
      await settle();
    },
  };
}

// Lets what was answered reach the screen.
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 20));
  await nextTick();
}

const findStage = () => screen.getByRole('region', { name: 'Mockups' });
const findList = () => screen.getByRole('navigation', { name: 'Mockup pages' });
const findButton = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>('button', { name });
const findAlert = () => screen.queryByRole('alert');
const readFile = () => screen.queryByRole<HTMLSelectElement>('combobox', { name: 'Figma file' })?.value;
// Whether an element leaves a key to the browser, as to scroll it.
const isKeyLeft = (element: HTMLElement, key: string) =>
  element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
const describeStage = () => ({
  name: findStage().querySelector('strong')?.textContent,
  position: screen.getByRole('status').textContent,
});

async function click(name: string | RegExp): Promise<void> {
  await userEvent.click(findButton(name));
  await settle();
}

// Waits for what Refresh shows once its arrow made a whole turn.
async function waitForRefresh(shown: string): Promise<void> {
  await vi.waitFor(
    () => {
      expect(findButton(REFRESH).textContent).toBe(shown);
    },
    { timeout: 5000 },
  );
}

async function press(key: string): Promise<void> {
  await userEvent.keyboard(`{${key}}`);
  await settle();
}

async function chooseFile(name: string): Promise<void> {
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Figma file' }), name);
  await settle();
}

function describeHtml(html: string) {
  const template = document.createElement('div');
  template.innerHTML = html;
  return describeMarkup(template);
}

afterEach(() => {
  vi.useRealTimers();
});

describe('the mockups of a file', () => {
  it('are drawn as the old window did, with a place for an error', async () => {
    const { host } = await openTab();

    // The markup of the old window, from devaim 0.8.0. The place of the error, the level of the headings, the element of
    // the position and the role of the box are new.
    const list =
      '<nav class="mockup-thumbnails" aria-label="Mockup pages"><p class="mockup-file">Reminders</p><section class="mockup-page"><h2 class="mockup-page-title">Reminder flow</h2>' +
      '<button class="mockup-thumbnail is-selected" type="button" aria-current="true"><img src="https://figma.example.com/1:1.png" alt="" loading="lazy"><span class="mockup-thumbnail-name">Team list</span></button>' +
      '<button class="mockup-thumbnail" type="button"><img src="https://figma.example.com/1:2.png" alt="" loading="lazy"><span class="mockup-thumbnail-name">Send a reminder</span></button></section>' +
      '<section class="mockup-page"><h2 class="mockup-page-title">Emails</h2><button class="mockup-thumbnail" type="button"><img src="https://figma.example.com/2:1.png" alt="" loading="lazy"><span class="mockup-thumbnail-name">Reminder email</span></button></section></nav>';
    const stage =
      '<div class="mockup-stage" tabindex="0" role="region" aria-label="Mockups"><div class="mockup-stage-header">' +
      '<button class="button button-quiet button-small" type="button" disabled="" title="Previous mockup" aria-label="Previous mockup">←</button>' +
      '<div class="mockup-title"><strong>Team list</strong><span class="muted">Reminder flow</span></div>' +
      '<button class="button button-quiet button-small" type="button" title="Next mockup" aria-label="Next mockup">→</button>' +
      '<button class="button button-quiet button-small" type="button">Actual size</button><button class="button button-quiet button-small" type="button">Open in Figma</button></div>' +
      '<div class="mockup-canvas is-fitted" role="group"><img src="https://figma.example.com/1:1.png" alt="Team list" width="1440" height="900"></div></div>';
    const id = screen.getByRole('combobox').id;
    expect(describeMarkup(cloneWithRefreshButtonPlace(host))).toEqual(
      describeHtml(
        '<div class="mockups-panel"><div class="panel-toolbar"><span class="panel-toolbar-title">Mockups</span><div class="toolbar-actions">' +
          `<select id="${id}" class="select" aria-label="Figma file"><option value="Reminders">Reminders</option><option value="${EMAILS_NAME}">${EMAILS_NAME}</option></select>` +
          `<p class="muted mockup-position" role="status">1 / 3</p>${REFRESH_BUTTON_PLACE}</div></div>` +
          `<p class="form-error" role="alert" hidden></p><div class="mockups-body">${list}${stage}</div></div>`,
      ),
    );
  });

  it.each([
    { state: 'on screen', calls: {} },
    { state: 'in their actual size', calls: {}, action: () => click('Actual size') },
    { state: 'without a link', calls: { listFigmaLinks: () => Promise.resolve([]) } },
    { state: 'that cannot be read', calls: { fetchFigmaMockups: () => Promise.reject(new Error('Figma is down')) } },
  ])('have no accessibility violation: $state', async ({ calls, action }) => {
    const { host } = await openTab({ calls });

    await action?.();

    expect(await listAxeViolations(host)).toEqual([]);
  });

  it.each([
    { with: 'the buttons', next: () => click('Next mockup'), previous: () => click('Previous mockup') },
    { with: 'the right and left arrows', next: () => press('ArrowRight'), previous: () => press('ArrowLeft') },
    { with: 'the down and up arrows', next: () => press('ArrowDown'), previous: () => press('ArrowUp') },
  ])('show one by one with $with, from the first to the last', async ({ next, previous }) => {
    await openTab();
    const seen = [];

    for (const step of [next, next, previous]) {
      await step();
      seen.push(describeStage());
    }

    expect(seen).toEqual([
      { name: 'Send a reminder', position: '2 / 3' },
      { name: 'Reminder email', position: '3 / 3' },
      { name: 'Send a reminder', position: '2 / 3' },
    ]);
  });

  it('stop at the first and at the last one', async () => {
    await openTab();
    const describeEnds = () => ({
      ...describeStage(),
      ends: ['Previous mockup', 'Next mockup'].filter((name) => findButton(name).disabled),
    });

    await press('ArrowLeft');
    const first = describeEnds();
    for (let presses = 0; presses < 3; presses += 1) await press('ArrowRight');

    expect({ first, last: describeEnds() }).toEqual({
      first: { name: 'Team list', position: '1 / 3', ends: ['Previous mockup'] },
      last: { name: 'Reminder email', position: '3 / 3', ends: ['Next mockup'] },
    });
  });

  it('show from the list, which marks the one on screen, keeps it in view, and gives the focus to it', async () => {
    const scrollIntoView = vi.spyOn(HTMLElement.prototype, 'scrollIntoView');
    await openTab();

    await click('Reminder email');

    const current = within(findList())
      .getAllByRole('button')
      .filter((button) => button.getAttribute('aria-current') === 'true');
    expect({
      ...describeStage(),
      current: current.map(({ textContent, className }) => ({ textContent, className })),
      scrolled: [scrollIntoView.mock.contexts.at(-1) === current[0], scrollIntoView.mock.lastCall],
      isFocused: document.activeElement === findStage(),
    }).toEqual({
      name: 'Reminder email',
      position: '3 / 3',
      current: [{ textContent: 'Reminder email', className: 'mockup-thumbnail is-selected' }],
      scrolled: [true, [{ block: 'nearest' }]],
      isFocused: true,
    });
  });

  it('keep their size from one to the next, and from one file to the next', async () => {
    await openTab();
    const isFitted = () => findStage().querySelector('.mockup-canvas')?.classList.contains('is-fitted');

    const before = isFitted();
    await click('Actual size');
    const once = { isFitted: isFitted(), isFocused: document.activeElement === findButton('Fit to screen') };
    await click('Next mockup');
    await chooseFile(EMAILS_NAME);
    const other = isFitted();
    await click('Fit to screen');

    expect({ before, once, other, after: isFitted() }).toEqual({
      before: true,
      once: { isFitted: false, isFocused: true },
      other: false,
      after: true,
    });
  });

  it('scroll with the arrow keys in their actual size, once the box has the focus', async () => {
    await openTab();
    await click('Actual size');
    await userEvent.tab();
    await userEvent.tab();
    const box = screen.getByRole('group', { name: 'Team list' });

    const isLeft = ['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft'].map((key) => isKeyLeft(box, key));
    await settle();

    expect({ isFocused: document.activeElement === box, isLeft, ...describeStage() }).toEqual({
      isFocused: true,
      isLeft: [true, true, true, true],
      name: 'Team list',
      position: '1 / 3',
    });
  });

  it('change with the arrow keys after a click in the one on screen, whatever its size', async () => {
    await openTab();
    await click('Actual size');

    await userEvent.click(screen.getByRole('group', { name: 'Team list' }));
    await press('ArrowDown');

    expect(describeStage()).toEqual({ name: 'Send a reminder', position: '2 / 3' });
  });

  it('start from their top, even after a scroll in the one before', async () => {
    await openTab();
    await click('Actual size');
    screen.getByRole('group', { name: 'Team list' }).scrollTop = 120;

    await click('Next mockup');

    expect(screen.getByRole('group', { name: 'Send a reminder' }).scrollTop).toBe(0);
  });

  it('leave the other keys to the browser, and the box out of the way of Tab while they fit it', async () => {
    await openTab();

    const isLeft = ['PageDown', 'ArrowRight'].map((key) => isKeyLeft(findStage(), key));

    expect({ isLeft, tabindex: findStage().querySelector('.mockup-canvas')?.getAttribute('tabindex') }).toEqual({
      isLeft: [true, false],
      tabindex: null,
    });
  });

  it('say which one Figma did not render, or gives no size for', async () => {
    const frames = [generateFigmaFrame({ name: 'Empty', imageUrl: null }), generateFigmaFrame({ name: 'Flat', width: 0, height: 0 })];
    await openTab({ calls: { fetchFigmaMockups: () => Promise.resolve({ fileName: 'Odd', frames }) } });

    const notRendered = {
      text: within(screen.getByRole('group')).getByText('Figma did not render this frame.').className,
      thumbnail: findList().querySelectorAll('.mockup-missing').length,
    };
    await click('Next mockup');

    const image = screen.getByRole('img', { name: 'Flat' });
    expect({ notRendered, size: [image.getAttribute('width'), image.getAttribute('height')] }).toEqual({
      notRendered: { text: 'muted', thumbnail: 1 },
      size: [null, null],
    });
  });

  it('open in Figma', async () => {
    const { devaim } = await openTab();
    await click('Next mockup');

    await click('Open in Figma');

    expect(devaim.openExternal.mock.calls).toEqual([[SEND.url]]);
  });

  it('say that the file has none, even while it is read again', async () => {
    const { devaim } = await openTab({ calls: { fetchFigmaMockups: () => Promise.resolve({ fileName: 'Empty', frames: [] }) } });
    devaim.fetchFigmaMockups.mockImplementation(answerWhenTold<[FigmaLink], FigmaMockups>().call);

    await click(REFRESH);

    expect({ stage: findStage().textContent, file: findList().textContent, position: screen.getByRole('status').textContent }).toEqual({
      stage: 'This Figma file has no frame to show.',
      file: 'Empty',
      position: '',
    });
  });

  it('say that they load, for the links then for each file', async () => {
    const links = answerWhenTold<[string], FigmaLink[]>();
    const mockups = answerWhenTold<[FigmaLink], FigmaMockups>();
    await openTab({ calls: { listFigmaLinks: links.call, fetchFigmaMockups: mockups.call } });
    const describeText = () => ({ stage: findStage().textContent, list: findList().textContent });

    const beforeLinks = describeText();
    links.answers[0]?.resolve([REMINDERS, EMAILS]);
    await settle();
    const beforeMockups = describeText();
    mockups.answers[0]?.resolve(REMINDERS_FILE);
    await settle();
    await chooseFile(EMAILS_NAME);

    const loading = { stage: 'Loading the mockups…', list: '' };
    expect({ beforeLinks, beforeMockups, otherFile: { ...describeText(), position: screen.getByRole('status').textContent } }).toEqual({
      beforeLinks: loading,
      beforeMockups: loading,
      otherFile: { ...loading, position: '' },
    });
  });
});

describe('the Figma files of a project', () => {
  it('give no choice when there is only one', async () => {
    await openTab({ links: [REMINDERS] });

    expect({ file: readFile(), ...describeStage() }).toEqual({ file: undefined, name: 'Team list', position: '1 / 3' });
  });

  it('show the first mockup of the one chosen, even when both files have a frame of the same id', async () => {
    await openTab();
    await click('Next mockup');

    await chooseFile(EMAILS_NAME);

    expect({ file: readFile(), list: findList().querySelector('p')?.textContent, ...describeStage() }).toEqual({
      file: EMAILS_NAME,
      list: 'All the emails',
      name: 'Welcome',
      position: '1 / 2',
    });
  });

  it('show from the top of its mockup when the user goes back to one, whose list keeps it in view', async () => {
    const scrollIntoView = vi.spyOn(HTMLElement.prototype, 'scrollIntoView');
    const sameId = generateFigmaFrame({ id: TEAM.id, name: 'Other team' });
    await openTab({
      calls: {
        fetchFigmaMockups: ({ fileKey }) => Promise.resolve({ fileName: fileKey, frames: [fileKey === EMAILS.fileKey ? sameId : TEAM] }),
      },
    });
    await chooseFile(EMAILS_NAME);
    await click('Actual size');
    screen.getByRole('group', { name: 'Other team' }).scrollTop = 120;
    scrollIntoView.mockClear();

    await chooseFile('Reminders');

    expect({ scrollTop: screen.getByRole('group', { name: 'Team list' }).scrollTop, scrolls: scrollIntoView.mock.calls.length }).toEqual({
      scrollTop: 0,
      scrolls: 1,
    });
  });

  it('show the mockups of the last one chosen, whatever Figma answers last', async () => {
    const { call, answers } = answerWhenTold<[FigmaLink], FigmaMockups>();
    await openTab({ calls: { fetchFigmaMockups: call } });
    await chooseFile(EMAILS_NAME);
    await chooseFile('Reminders');

    answers[0]?.resolve(REMINDERS_FILE);
    await settle();
    answers[1]?.resolve(EMAILS_FILE);
    await settle();

    expect({ file: readFile(), ...describeStage() }).toEqual({ file: 'Reminders', name: 'Team list', position: '1 / 3' });
  });

  it('say how to add one when there is none, and keep the focus in the tab', async () => {
    await openTab({ links: [] });

    expect({
      stage: [...findStage().querySelectorAll('p')].map(({ textContent }) => textContent),
      list: screen.queryByRole('navigation'),
      isFocused: document.activeElement === findStage(),
    }).toEqual({
      stage: [
        'No Figma link in the issue or the Confluence pages.',
        'Add a Figma link to the issue or to a Confluence page, then refresh the issue or sync the pages.',
      ],
      list: null,
      isFocused: true,
    });
  });

  it('follow the files of the project, and leave the file on screen in place', async () => {
    const added = generateFigmaLink({ fileKey: 'Added' });
    const listFigmaLinks = vi
      .fn<InvokeApi['listFigmaLinks']>()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([EMAILS])
      .mockResolvedValueOnce([added, REMINDERS, { ...EMAILS, url: 'https://www.figma.com/file/Emails' }])
      .mockResolvedValue([added, REMINDERS]);
    const { changeFile, showAgain } = await openTab({ calls: { listFigmaLinks } });
    const seen = [];

    await changeFile();
    await click('Next mockup');
    for (const change of [showAgain, showAgain]) {
      seen.push({ file: readFile(), name: describeStage().name });
      await change();
    }

    expect([...seen, { file: readFile(), name: describeStage().name }]).toEqual([
      { file: undefined, name: 'Goodbye' },
      { file: EMAILS_NAME, name: 'Goodbye' },
      { file: 'Added', name: 'Team list' },
    ]);
  });
});

describe('what the Mockups tab reads', () => {
  it('is the links each time it shows, the mockups once, and nothing while it is hidden', async () => {
    const { devaim, hide, show, changeFile, changeAccount } = await openTab();
    const count = () => ({ links: devaim.listFigmaLinks.mock.calls.length, mockups: devaim.fetchFigmaMockups.mock.calls.length });

    const first = count();
    await hide();
    await changeFile();
    await changeAccount();
    const hidden = count();
    await show();
    const shown = count();
    await show();

    // Figma can give other mockups to the new account.
    expect({ first, hidden, shown, clicked: count() }).toEqual({
      first: { links: 1, mockups: 1 },
      hidden: { links: 1, mockups: 1 },
      shown: { links: 2, mockups: 2 },
      clicked: { links: 2, mockups: 2 },
    });
  });

  it('is not read again from Figma as the tab shows, nor as the user goes back to a file', async () => {
    const { devaim, showAgain } = await openTab();

    await showAgain();
    await chooseFile(EMAILS_NAME);
    await chooseFile('Reminders');

    expect(devaim.fetchFigmaMockups.mock.calls).toEqual([[REMINDERS], [EMAILS]]);
  });

  it('is read again on Refresh, which keeps the file and the mockup, and says when it was read', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { devaim } = await openTab();
    await chooseFile(EMAILS_NAME);
    await click('Next mockup');
    const { call, answers } = answerWhenTold<[FigmaLink], FigmaMockups>();
    devaim.fetchFigmaMockups.mockImplementation(call);

    const describeRefresh = () => [findButton(REFRESH).getAttribute('aria-label'), findButton(REFRESH).getAttribute('aria-disabled')];

    await click(REFRESH);
    await click(REFRESH);
    const during = { ...describeStage(), refresh: describeRefresh() };
    vi.advanceTimersByTime(MINUTE_MS);
    answers[0]?.resolve({ fileName: 'Emails, version 2', frames: [generateFigmaFrame({ id: '9:9', name: 'New' }), ...EMAILS_FILE.frames] });
    await settle();

    expect({
      during,
      after: { ...describeStage(), refresh: describeRefresh() },
      file: [readFile(), findList().querySelector('p')?.textContent],
      isFocused: document.activeElement === findButton(REFRESH),
      reads: [devaim.listFigmaLinks.mock.calls.length, answers.length],
    }).toEqual({
      during: { name: 'Goodbye', position: '2 / 2', refresh: ['Refresh, Reading…', 'true'] },
      after: { name: 'Goodbye', position: '3 / 3', refresh: ['Refresh, just now', null] },
      file: [EMAILS_NAME, 'Emails, version 2'],
      isFocused: true,
      reads: [2, 1],
    });
  });

  it('keeps the first mockup on screen when a refresh gives another one before it', async () => {
    const { devaim } = await openTab();
    devaim.fetchFigmaMockups.mockResolvedValue({ fileName: 'Reminders', frames: [generateFigmaFrame({ id: '9:9' }), TEAM] });

    await click(REFRESH);

    expect(describeStage()).toEqual({ name: 'Team list', position: '2 / 2' });
  });

  it('starts again from the first mockup when a refresh no longer gives the one on screen', async () => {
    const { devaim } = await openTab();
    await click('Next mockup');
    devaim.fetchFigmaMockups.mockResolvedValue({ fileName: 'Reminders', frames: [TEAM, MAIL] });

    await click(REFRESH);

    expect(describeStage()).toEqual({ name: 'Team list', position: '1 / 2' });
  });

  it('asks Figma for nothing on Refresh while there is no link, and tells no time', async () => {
    const { devaim } = await openTab({ links: [] });

    await click(REFRESH);

    await waitForRefresh('Refresh');
    expect([devaim.listFigmaLinks.mock.calls.length, devaim.fetchFigmaMockups.mock.calls.length]).toEqual([2, 0]);
  });

  it.each([
    { read: 'the links', calls: { listFigmaLinks: answerWhenTold<[string], FigmaLink[]>().call } },
    { read: 'the mockups', calls: { fetchFigmaMockups: answerWhenTold<[FigmaLink], FigmaMockups>().call } },
  ])('is said to be read the first time, while devaim reads $read', async ({ calls }) => {
    await openTab({ calls });

    expect([findButton(REFRESH).textContent, findButton(REFRESH).getAttribute('aria-disabled')]).toEqual(['Reading…', 'true']);
  });

  it('is asked for once while Refresh looks for a first link', async () => {
    const { devaim } = await openTab({ links: [] });
    devaim.listFigmaLinks.mockImplementation(answerWhenTold<[string], FigmaLink[]>().call);

    await click(REFRESH);
    await click(REFRESH);

    expect({
      reads: devaim.listFigmaLinks.mock.calls.length,
      refresh: [findButton(REFRESH).textContent, findButton(REFRESH).getAttribute('aria-disabled')],
    }).toEqual({ reads: 2, refresh: ['Reading…', 'true'] });
  });

  it('says when the file on screen was read, although the links are read each time the tab shows', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { showAgain, devaim } = await openTab();
    await waitForRefresh('just now');
    devaim.listFigmaLinks.mockImplementation(answerWhenTold<[string], FigmaLink[]>().call);

    vi.advanceTimersByTime(120 * MINUTE_MS);
    await showAgain();
    const whileLinksRead = findButton(REFRESH).getAttribute('aria-disabled');
    await chooseFile(EMAILS_NAME);
    await waitForRefresh('just now');
    await chooseFile('Reminders');

    expect({ whileLinksRead, shown: findButton(REFRESH).textContent }).toEqual({ whileLinksRead: null, shown: '2 hr. ago' });
  });

  it.each([
    { read: 'links', method: 'listFigmaLinks' },
    { read: 'mockups', method: 'fetchFigmaMockups' },
  ] as const)('stays with the reason above it when the $read cannot be read again, said again each time', async ({ method }) => {
    const { devaim } = await openTab();
    await click('Next mockup');
    devaim[method].mockRejectedValue(new Error('No network'));

    await click(REFRESH);
    const alert = findAlert();
    await click(REFRESH);

    expect({
      reason: findAlert()?.textContent,
      isSaidAgain: findAlert() !== alert,
      reads: devaim.fetchFigmaMockups.mock.calls.length,
      ...describeStage(),
    }).toEqual({
      reason: 'No network',
      isSaidAgain: true,
      reads: 3,
      name: 'Send a reminder',
      position: '2 / 3',
    });
  });

  it('is the links again as the tab shows, when they could not be read', async () => {
    const listFigmaLinks = vi.fn<InvokeApi['listFigmaLinks']>().mockRejectedValueOnce(new Error('No disk')).mockResolvedValue([REMINDERS]);
    const { showAgain } = await openTab({ calls: { listFigmaLinks } });
    const failed = { reason: findAlert()?.textContent, stage: findStage().textContent, position: screen.getByRole('status').textContent };

    await showAgain();

    expect({ failed, alert: findAlert(), ...describeStage() }).toEqual({
      failed: { reason: 'No disk', stage: '', position: '' },
      alert: null,
      name: 'Team list',
      position: '1 / 3',
    });
  });

  it('is asked to Figma only once, even when that fails, until the user refreshes', async () => {
    const fetchFigmaMockups = vi
      .fn<InvokeApi['fetchFigmaMockups']>()
      .mockRejectedValueOnce(new Error('Too many requests'))
      .mockResolvedValue(REMINDERS_FILE);
    const { showAgain } = await openTab({ calls: { fetchFigmaMockups } });

    await showAgain();
    await chooseFile(EMAILS_NAME);
    await chooseFile('Reminders');
    const before = { reason: findAlert()?.textContent, asked: fetchFigmaMockups.mock.calls.map(([{ fileKey }]) => fileKey) };
    await click(REFRESH);

    expect({ before, alert: findAlert(), ...describeStage() }).toEqual({
      before: { reason: 'Too many requests', asked: ['Reminders', 'Emails'] },
      alert: null,
      name: 'Team list',
      position: '1 / 3',
    });
  });

  it.each([
    { when: 'on screen', isHidden: false },
    { when: 'hidden', isHidden: true },
  ])('is asked again for a new Figma account after a failure, while the tab is $when', async ({ isHidden }) => {
    const fetchFigmaMockups = vi
      .fn<InvokeApi['fetchFigmaMockups']>()
      .mockRejectedValueOnce(new Error('No token'))
      .mockResolvedValue(REMINDERS_FILE);
    const { hide, show, changeAccount } = await openTab({ calls: { fetchFigmaMockups } });

    if (isHidden) await hide();
    await changeAccount();
    if (isHidden) await show();

    expect({ alert: findAlert(), reads: fetchFigmaMockups.mock.calls.length, ...describeStage() }).toEqual({
      alert: null,
      reads: 2,
      name: 'Team list',
      position: '1 / 3',
    });
  });

  it('is not the mockups of a link that Refresh finds gone', async () => {
    const { devaim } = await openTab({ links: [REMINDERS] });
    devaim.listFigmaLinks.mockResolvedValue([EMAILS]);

    await click(REFRESH);

    expect({ asked: devaim.fetchFigmaMockups.mock.calls, ...describeStage() }).toEqual({
      asked: [[REMINDERS], [EMAILS]],
      name: 'Welcome',
      position: '1 / 2',
    });
  });

  it('can be refreshed for a file while the refresh of another one runs', async () => {
    const { devaim } = await openTab();
    await chooseFile(EMAILS_NAME);
    await chooseFile('Reminders');
    const { call, answers } = answerWhenTold<[FigmaLink], FigmaMockups>();
    devaim.fetchFigmaMockups.mockImplementation(call);
    const isBusy = () => findButton(REFRESH).getAttribute('aria-disabled') === 'true';

    await click(REFRESH);
    const seen = [isBusy()];
    await chooseFile(EMAILS_NAME);
    seen.push(isBusy());
    await click(REFRESH);
    seen.push(isBusy());
    answers[0]?.resolve(REMINDERS_FILE);
    await settle();
    seen.push(isBusy());

    expect({ seen, asked: call.mock.calls }).toEqual({ seen: [true, false, true, true], asked: [[REMINDERS], [EMAILS]] });
  });

  it('starts afresh for a tab opened again, which shows no link of before', async () => {
    const { app, mounted, devaim } = await openTab();
    devaim.listFigmaLinks.mockImplementation(answerWhenTold<[string], FigmaLink[]>().call);
    mounted.unmount();
    await settle();

    await app.mountScreen(MockupsView, { projectId: PROJECT_ID, isShown: true, lastShow: {} });
    await settle();

    expect(findStage().textContent).toBe('Loading the mockups…');
  });

  it('is not what another file held when Figma cannot give the one chosen', async () => {
    const fetchFigmaMockups = vi
      .fn<InvokeApi['fetchFigmaMockups']>()
      .mockResolvedValueOnce(REMINDERS_FILE)
      .mockRejectedValue(new Error('No network'));
    await openTab({ calls: { fetchFigmaMockups } });
    await chooseFile(EMAILS_NAME);

    findStage().focus();
    await press('ArrowRight');

    expect({ stage: findStage().textContent, list: findList().textContent, position: screen.getByRole('status').textContent }).toEqual({
      stage: '',
      list: '',
      position: '',
    });
  });
});

describe('the focus of the Mockups tab', () => {
  it('goes to the mockup as the tab opens, shows again or is clicked', async () => {
    const { show, showAgain } = await openTab();
    const isStageFocused = () => document.activeElement === findStage();

    const opened = isStageFocused();
    findButton(REFRESH).focus();
    await showAgain();
    const shown = isStageFocused();
    findButton(REFRESH).focus();
    await show();

    expect({ opened, shown, clicked: isStageFocused() }).toEqual({ opened: true, shown: true, clicked: true });
  });

  it('stays where it is when the user reaches the tab with an arrow key, and while it is hidden', async () => {
    const { hide, show } = await openTab({ lastShow: { isFocusKept: true } });

    const opened = document.activeElement;
    findButton(REFRESH).focus();
    await show({ isFocusKept: true });
    const shown = document.activeElement;
    await show();
    findButton(REFRESH).focus();
    await hide();

    expect([opened, shown, document.activeElement]).toEqual([document.body, findButton(REFRESH), findButton(REFRESH)]);
  });
});
