import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import type { InvokeApi } from '#shared/contract';
import type { Language } from '#shared/i18n/languages.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { describeMarkup } from '#test-support/markup.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import DriStatusView from './DriStatusView.vue';

const RIGHTS = { title: 'Who can send a reminder', status: 'filled', source: 'Rights' };
const EMAIL = { title: 'Reminder email', status: 'partial', source: '' };
const RATE = { title: 'Rate limit', status: 'missing', source: 'Product brief' };
const HOW_MANY = { question: 'How many reminders a week?', owner: 'Product', status: 'open', answer: '' };
const WHEN = { question: 'When do they leave?', owner: '', status: 'open', answer: '' };
const DEPUTY = { question: 'Can a deputy send one?', owner: 'Legal', status: 'answered', answer: 'Yes, as a team lead.' };
const STATUS = { summary: 'Remind the late members.', specs: [RIGHTS, EMAIL, RATE], questions: [HOW_MANY, DEPUTY, WHEN] };

afterEach(() => {
  vi.useRealTimers();
});

async function openDashboard({
  status = STATUS,
  calls = {},
  language = 'en',
}: { status?: object | null; calls?: Partial<InvokeApi>; language?: Language } = {}) {
  const devaim = createFakeDevaim({ readDevaimFile: () => Promise.resolve(status && JSON.stringify(status)), ...calls });
  const { host, mounted } = await createScreenApp({ devaim, language }).mountScreen(DriStatusView, {
    projectId: 'project-1',
    isShown: true,
  });
  await settle();
  const writeFile = async (content: string | null) => {
    devaim.emit('devaimFileChanged', { projectId: 'project-1', fileName: 'dri-status.json', content });
    await settle();
  };
  return {
    host,
    devaim,
    writeFile,
    write: (changes: object) => writeFile(JSON.stringify({ ...STATUS, ...changes })),
    // The user goes to another tab, then comes back.
    showAgain: async () => {
      for (const isShown of [false, true]) {
        mounted.update({ projectId: 'project-1', isShown });
        await settle();
      }
    },
  };
}

// Lets what was answered reach the screen.
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 20));
  await nextTick();
}

const findBox = (title: string) => within(screen.getByRole('region', { name: new RegExp(`^${title}`) }));
const listTitles = () => screen.queryAllByRole('heading', { level: 2 }).map((title) => title.textContent);
const listLines = (title: string) =>
  findBox(title)
    .queryAllByRole('listitem')
    .map((line) => line.textContent);
const findAnswered = () => screen.getByText(/^Answered/);
const isAnsweredOpen = () => findAnswered().closest('details')?.open;
const readAlerts = () => screen.queryAllByRole('alert').map((alert) => alert.textContent);

describe('the status of a DRI project', () => {
  it('is drawn as the old window did, with a place for each message and the state of each spec', async () => {
    const { host } = await openDashboard();

    const template = document.createElement('div');
    const line = (mark: string, title: string, detail = '') =>
      `<li class="check-item">${mark}<span class="check-text"><span>${title}</span>${detail && `<span class="muted">${detail}</span>`}</span></li>`;
    const state = (symbol: string, tone: string, meaning: string) =>
      `<span class="check-marker tone-${tone}" role="img" aria-label="${meaning}" title="${meaning}">${symbol}</span>`;
    const mark = (symbol: string, tone: string) => `<span class="check-marker tone-${tone}" aria-hidden="true">${symbol}</span>`;
    const card = (id: string, title: string, count: string, content: string) =>
      `<section class="card"><div class="card-header"><h2 class="card-title" id="${id}">${title}<span class="card-count">${count}</span></h2></div>` +
      `<div class="card-scroll" tabindex="0" role="region" aria-labelledby="${id}">${content}</div></section>`;
    template.innerHTML =
      '<div class="dashboard-stack"><p class="form-error" role="alert" hidden></p><p class="visually-hidden dashboard-note" role="status"></p>' +
      '<section class="card"><div class="card-header"><h2 class="card-title">Feature summary</h2></div><p>Remind the late members.</p></section>' +
      `<div class="dashboard-row">${card(
        'specs',
        'Specs',
        '1/3 filled',
        `<ul class="check-list">${line(state('✓', 'success', 'Filled'), RIGHTS.title, 'Rights')}` +
          `${line(state('◐', 'warning', 'Partial'), EMAIL.title)}${line(state('○', 'danger', 'Missing'), RATE.title, 'Product brief')}</ul>`,
      )}${card(
        'questions',
        'Questions left to answer',
        '2',
        `<ul class="check-list">${line(mark('?', 'warning'), HOW_MANY.question, 'Ask Product')}${line(mark('?', 'warning'), WHEN.question)}</ul>` +
          `<details class="answered-questions"><summary>Answered (1)</summary><ul class="check-list">` +
          `${line(mark('✓', 'success'), DEPUTY.question, DEPUTY.answer)}</ul></details>`,
      )}</div></div>`;
    const ids = screen.getAllByRole('region').map((box) => box.getAttribute('aria-labelledby'));
    const nameIds = (_name: string, value: string) => (ids.includes(value) ? (['specs', 'questions'][ids.indexOf(value)] ?? '') : value);
    expect(describeMarkup(host, nameIds)).toEqual(describeMarkup(template));
  });

  it.each([
    { state: 'filled', options: {} },
    { state: 'empty', options: { status: null } },
    { state: 'that cannot be read', options: { calls: { readDevaimFile: () => Promise.reject(new Error('EACCES')) } } },
  ])('has no accessibility violation: $state', async ({ options }) => {
    const { host } = await openDashboard(options);

    expect(await listAxeViolations(host)).toEqual([]);
  });

  it.each([
    {
      language: 'en',
      expected: ['The agent has not written the summary yet.', 'No spec item listed yet.', 'No question listed yet.'],
      titles: ['Feature summary', 'Specs', 'Questions left to answer0'],
    },
    {
      language: 'fr',
      expected: [
        "L'agent n'a pas encore rédigé le résumé.",
        "Aucune spécification listée pour l'instant.",
        "Aucune question listée pour l'instant.",
      ],
      titles: ['Résumé de la fonctionnalité', 'Spécifications', 'Questions en attente de réponse0'],
    },
  ] as const)('says what the agent has not written yet, in the window language: $language', async ({ language, expected, titles }) => {
    await openDashboard({ status: null, language });

    expect({
      texts: expected.map((words) => screen.queryAllByText(words).length),
      titles: listTitles(),
      answered: screen.queryAllByRole('group').length,
    }).toEqual({ texts: [1, 1, 1], titles, answered: 0 });
  });

  it('says that every question has an answer, over the answered ones, which are folded', async () => {
    await openDashboard({ status: { questions: [DEPUTY] } });

    expect({
      titles: listTitles(),
      isSaid: findBox('Questions').queryByText('Every question has an answer.') !== null,
      isAnsweredOpen: isAnsweredOpen(),
    }).toEqual({ titles: ['Feature summary', 'Specs', 'Questions left to answer0'], isSaid: true, isAnsweredOpen: false });
  });

  it('names a spec that has no title', async () => {
    await openDashboard({ status: { specs: [{ status: 'filled' }] } });

    expect(listLines('Specs')).toEqual(['✓Untitled spec']);
  });

  it('says when the agent last wrote, as time goes by, until it writes again', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    const { write } = await openDashboard({ status: { ...STATUS, updatedAt: new Date().toISOString() } });
    const readTime = () => screen.getByText(/^Updated/).textContent;
    const first = readTime();

    vi.advanceTimersByTime(3 * 60 * 1000);
    await nextTick();
    const later = readTime();
    await write({ updatedAt: new Date().toISOString() });

    expect([first, later, readTime()]).toEqual(['Updated just now', 'Updated 3 minutes ago', 'Updated just now']);
  });

  it('is read each time the tab shows, and not while it is hidden', async () => {
    const { devaim, showAgain } = await openDashboard();
    const first = devaim.readDevaimFile.mock.calls.length;

    await showAgain();

    expect([first, devaim.readDevaimFile.mock.calls]).toEqual([
      1,
      [
        ['project-1', 'dri-status.json'],
        ['project-1', 'dri-status.json'],
      ],
    ]);
  });

  it('says that the agent writes it, above the last one, until it is written', async () => {
    const { write, writeFile } = await openDashboard();
    const read = () => ({ note: screen.getByRole('status').textContent, specs: listLines('Specs').length });

    await writeFile('{ "summary": ');
    const whileWritten = read();
    await write({ specs: [RATE] });

    expect([whileWritten, read()]).toEqual([
      { note: 'The agent is writing the status file. The dashboard shows the last valid version.', specs: 3 },
      { note: '', specs: 1 },
    ]);
  });

  it('says why it cannot be read, above the last one', async () => {
    const readDevaimFile = vi
      .fn<InvokeApi['readDevaimFile']>()
      .mockResolvedValueOnce(JSON.stringify(STATUS))
      .mockRejectedValue(new Error('EACCES'));
    const { showAgain } = await openDashboard({ calls: { readDevaimFile } });

    await showAgain();

    expect({ alerts: readAlerts(), specs: listLines('Specs').length }).toEqual({ alerts: ['EACCES'], specs: 3 });
  });

  it('says nothing of the feature while it was never read', async () => {
    await openDashboard({ calls: { readDevaimFile: () => Promise.reject(new Error('EACCES')) } });

    expect({ alerts: readAlerts(), titles: listTitles() }).toEqual({ alerts: ['EACCES'], titles: [] });
  });

  it('keeps the answered questions open, and the focus on them, when the agent answers another one', async () => {
    const { write } = await openDashboard();
    await userEvent.click(findAnswered());
    findAnswered().focus();

    await write({ questions: [{ ...HOW_MANY, status: 'answered', answer: 'One.' }, DEPUTY, WHEN] });

    expect({
      lines: listLines('Questions'),
      isAnsweredOpen: isAnsweredOpen(),
      isFocused: document.activeElement === findAnswered(),
    }).toEqual({
      lines: ['?When do they leave?', '✓How many reminders a week?One.', '✓Can a deputy send one?Yes, as a team lead.'],
      isAnsweredOpen: true,
      isFocused: true,
    });
  });

  it('keeps the texts of a spec and of a question, so that a selection in them stays, when the agent adds others before', async () => {
    const { write } = await openDashboard();
    const findTexts = () => [RATE.title, 'Product brief', WHEN.question].map((words) => screen.getByText(words).firstChild);
    const before = findTexts();

    await write({ specs: [{ title: 'Late members' }, RATE, RIGHTS], questions: [{ question: 'Who is late?' }, WHEN] });

    const after = findTexts();
    expect({ specs: listLines('Specs'), isKept: before.map((node, index) => node !== null && node === after[index]) }).toEqual({
      specs: ['○Late members', '○Rate limitProduct brief', '✓Who can send a reminderRights'],
      isKept: [true, true, true],
    });
  });

  it('keeps apart two specs, and two questions, that have the same words', async () => {
    await openDashboard({ status: { specs: [RATE, { ...RATE, source: 'Rights' }], questions: [WHEN, { ...WHEN, owner: 'Bea' }] } });

    expect([listLines('Specs'), listLines('Questions')]).toEqual([
      ['○Rate limitProduct brief', '○Rate limitRights'],
      ['?When do they leave?', '?When do they leave?Ask Bea'],
    ]);
  });
});
