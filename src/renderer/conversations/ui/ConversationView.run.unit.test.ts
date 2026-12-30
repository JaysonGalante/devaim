import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { findButton, openTab, readStatus, settle } from '#test-support/agent-tab.ts';
import { generateBranchChanges } from '#test-support/generators/branch-changes.ts';
import { generateChangedFile } from '#test-support/generators/changed-file.ts';
import {
  generateAgentRun,
  generateAgentStep,
  generatePermissionRequest,
  generateTodoItem,
  generateUserMessage,
  generateWorkChange,
} from '#test-support/generators/conversation.ts';
import { listAxeViolations } from '#test-support/render-component.ts';

const STARTED_AT = '2026-12-27T10:00:00.000Z';
const TODO_LIST = [
  generateTodoItem({ title: 'Read the limit', status: 'done' }),
  generateTodoItem({ title: 'Add a test', status: 'active' }),
  generateTodoItem({ title: 'Run the tests', status: 'pending' }),
];
const USAGE = { contextTokens: 76_000, contextLimit: 200_000, cost: 0.42 };
const CHANGES = generateBranchChanges({
  committed: { files: [generateChangedFile({ path: 'a.ts', lines: { added: 30, removed: 1 } })], commits: [], hasOlderCommits: false },
  uncommitted: [
    generateChangedFile({ path: 'a.ts', lines: { added: 10, removed: 0 } }),
    generateChangedFile({ path: 'b.ts', isUntracked: true, status: 'U' }),
  ],
});
// A run at work in each part of the header.
const FULL = {
  conversation: { isWorking: true, lastRun: generateAgentRun({ startedAt: STARTED_AT }), todoList: TODO_LIST, usage: USAGE },
  calls: { fetchChanges: () => Promise.resolve(CHANGES) },
};

const findHeader = () => screen.getByRole('region', { name: 'Work of the agent' });
const readHeader = () => findHeader().textContent.replaceAll(/\s+/g, ' ').trim();
const readTime = () => within(findHeader()).getByText(/^\d+ min \d+ sec$/).textContent;
// Without what is for screen readers only.
const readOwnText = ({ childNodes }: Node) => [...childNodes].flatMap((node) => (node instanceof Text ? [node.data] : [])).join('');
const listSteps = () => within(findHeader()).queryAllByRole('listitem');

afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

describe('the header of the Agent tab', () => {
  it('tells the steps of the work: those that are done, and the one of now', async () => {
    await openTab(FULL);

    expect({
      steps: listSteps().map((step) => [step.textContent.trim().replaceAll(/\s+/g, ' '), step.getAttribute('aria-current')]),
      list: within(findHeader()).getByRole('list').getAttribute('aria-label'),
      progress: within(findHeader()).queryByText('step 2 of 3') !== null,
    }).toEqual({
      steps: [
        ['Done: Read the limit', null],
        ['Add a test', 'step'],
        ['Run the tests', null],
      ],
      list: 'Steps of the work',
      progress: true,
    });
  });

  it('follows the steps as the agent goes on, and drops them with the next message once all are done', async () => {
    const message = generateUserMessage();
    const { tell } = await openTab(FULL);

    await tell({ kind: 'todo-list-changed', todoList: TODO_LIST.map((step) => ({ ...step, status: 'done' })) });
    const whenDone = within(findHeader()).queryByText('3 of 3 steps done') !== null;
    await tell({ kind: 'message-sent', message }, { kind: 'message-read', messageId: message.id });

    expect({ whenDone, steps: listSteps() }).toEqual({ whenDone: true, steps: [] });
  });

  it('is on no step while the agent rests, even when it left some', async () => {
    await openTab({ ...FULL, conversation: { ...FULL.conversation, isWorking: false } });

    expect({
      current: listSteps().filter((step) => step.getAttribute('aria-current') !== null),
      progress: within(findHeader()).queryByText('1 of 3 steps done') !== null,
    }).toEqual({ current: [], progress: true });
  });

  it('counts the time of the work each second, and keeps it once the agent rests', async () => {
    vi.useFakeTimers({ now: Date.parse(STARTED_AT) + 71_000, toFake: ['Date', 'setInterval', 'clearInterval'] });
    const { tell } = await openTab(FULL);
    const times = [readTime()];

    vi.advanceTimersByTime(1000);
    await settle();
    times.push(readTime());
    await tell({ kind: 'entry-added', entry: generateAgentStep() }, generateWorkChange(false, '2026-12-27T10:02:05.000Z'));
    vi.advanceTimersByTime(10_000);
    await settle();
    times.push(readTime());

    expect(times).toEqual(['1 min 11 sec', '1 min 12 sec', '2 min 5 sec']);
  });

  it('stops counting as the agent ends by itself, and works no more', async () => {
    vi.useFakeTimers({ now: Date.parse(STARTED_AT) + 71_000, toFake: ['Date', 'setInterval', 'clearInterval'] });
    const { tell, end } = await openTab(FULL);
    await tell({ kind: 'entry-added', entry: generateAgentStep() });

    await end();
    vi.advanceTimersByTime(5000);
    await settle();

    expect({ time: readTime(), stop: screen.queryByRole('button', { name: 'Stop' }) }).toEqual({ time: '1 min 11 sec', stop: null });
  });

  it('tells how many files the branch changes, and opens Changes', async () => {
    const { onOpenChanges } = await openTab(FULL);

    await userEvent.click(findButton('2 files changed, open Changes'));

    expect({
      lines: within(findHeader()).getByRole('img').getAttribute('aria-label'),
      opened: onOpenChanges.mock.calls.length,
    }).toEqual({ lines: '40 lines added, 1 line removed', opened: 1 });
  });

  it.each([
    { title: 'the context and the cost', usage: USAGE, expected: ['38% of context', '$0.42'] },
    { title: 'no cost for a plan', usage: { ...USAGE, cost: 0 }, expected: ['38% of context'] },
    {
      title: 'the tokens alone past the limit',
      usage: { ...USAGE, contextTokens: 854_000, cost: 0 },
      expected: ['854K tokens of context'],
    },
  ])('tells $title', async ({ usage, expected }) => {
    await openTab({ conversation: { usage } });

    const facts = within(findHeader()).queryAllByText(/of context$|\$/);
    expect(facts.map(readOwnText)).toEqual(expected);
  });

  it.each([
    { contextTokens: 158_000, isNearlyFull: false },
    { contextTokens: 160_000, isNearlyFull: true },
  ])(
    'warns once the context is nearly full, for $contextTokens tokens of 200,000: $isNearlyFull',
    async ({ contextTokens, isNearlyFull }) => {
      await openTab({ conversation: { usage: { ...USAGE, contextTokens } } });

      expect(findHeader().querySelector('.is-nearly-full') !== null).toBe(isNearlyFull);
    },
  );

  it('tells the tokens of the context to those who cannot point at it', async () => {
    await openTab({ conversation: { usage: USAGE } });

    expect(
      within(findHeader())
        .queryByText(/^The model holds 76K of 200K tokens\./)
        ?.classList.contains('visually-hidden'),
    ).toBe(true);
  });

  it('is a line with the state alone while there is nothing else to tell', async () => {
    await openTab();

    expect({ words: readHeader(), buttons: within(findHeader()).queryAllByRole('button') }).toEqual({ words: 'Ready', buttons: [] });
  });

  it('folds to one line that keeps what counts, keeps the keyboard, and opens the same the next time', async () => {
    const { project, unmount } = await openTab(FULL);

    await userEvent.click(findButton('Minimize the work of the agent'));
    const folded = {
      words: ['Working…', 'step 2 of 3', '2 files', '38%', '$0.42'].filter((words) => readHeader().includes(words)).length,
      steps: listSteps().length,
      isFocusKept: document.activeElement === findButton('Expand the work of the agent'),
    };
    await unmount();
    await openTab({ ...FULL, project: { id: project.id } });
    const nextTime = listSteps().length;
    await userEvent.click(findButton('Expand the work of the agent'));

    expect({ folded, nextTime, expanded: listSteps().length }).toEqual({
      folded: { words: 5, steps: 0, isFocusKept: true },
      nextTime: 0,
      expanded: 3,
    });
  });

  it('is minimized for its own project only', async () => {
    const { unmount } = await openTab(FULL);
    await userEvent.click(findButton('Minimize the work of the agent'));
    await unmount();

    await openTab(FULL);

    expect(listSteps()).toHaveLength(3);
  });

  it('says that the agent waits, and where it is in its steps', async () => {
    await openTab({ ...FULL, conversation: { ...FULL.conversation, requests: [generatePermissionRequest()] } });

    expect({ status: readStatus(), progress: readHeader().includes('step 2 of 3') }).toEqual({ status: 'Waiting for you', progress: true });
  });

  it.each([false, true])('has no accessibility fault, minimized: %s', async (isMinimized) => {
    const { host } = await openTab(FULL);
    if (isMinimized) await userEvent.click(findButton('Minimize the work of the agent'));

    expect(await listAxeViolations(host)).toEqual([]);
  });
});
