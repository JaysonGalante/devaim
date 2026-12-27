import { userEvent } from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Language } from '#shared/i18n/languages.ts';
import { findBranchPicker } from '#test-support/branch-picker.ts';
import { generateBranchEntry } from '#test-support/generators/branch-entry.ts';
import { generateBranchPullRequest } from '#test-support/generators/pull-request.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import type { BranchEntry } from '../domain/project-branches.ts';
import BranchPicker from './BranchPicker.vue';

const API = generateBranchEntry({
  name: 'dev-103-api',
  pullRequest: generateBranchPullRequest({ number: 201, title: 'The API', reviewDecision: 'REVIEW_REQUIRED' }),
});
const SCREEN = generateBranchEntry({
  name: 'dev-103-screen',
  pullRequest: generateBranchPullRequest({ number: 204, title: 'The screen' }),
});
const DONE = generateBranchEntry({
  name: 'dev-103-rules',
  pullRequest: generateBranchPullRequest({ number: 188, title: 'The rules', state: 'merged' }),
});
const HELP = generateBranchEntry({ name: 'dev-103-help', commitCount: 2 });
const SPIKE = generateBranchEntry({ name: 'dev-103-spike' });
const ENTRIES = [API, SCREEN, HELP, SPIKE, DONE];
const FAILED: BranchEntry = { ...SCREEN, pullRequest: generateBranchPullRequest({ number: 204, title: 'The screen', checks: 'failed' }) };
const NO_FAILURE = { error: null as unknown, count: 0 };

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockReturnValue(undefined);
});

function drawPicker(props: Partial<InstanceType<typeof BranchPicker>['$props']> = {}, language: Language = 'en') {
  return renderComponent(
    BranchPicker,
    {
      props: {
        entries: ENTRIES,
        chosen: API,
        hasPullRequests: true,
        commentCounts: new Map(),
        uncommittedCounts: {},
        top: SCREEN,
        isAsked: false,
        askingFailure: NO_FAILURE,
        ...props,
      },
    },
    { language },
  );
}

const open = () => userEvent.click(findBranchPicker());
const readTabs = () =>
  screen.queryAllByRole('tab').map((tab) => `${tab.textContent.trim()}${tab.getAttribute('aria-selected') === 'true' ? ' *' : ''}`);
const listOptions = () => screen.queryAllByRole('option').map((option) => option.textContent.replaceAll(/\s+/g, ' ').trim());
const readList = () => ({ tabs: readTabs(), options: listOptions() });
const selectTab = (name: RegExp) => userEvent.click(screen.getByRole('tab', { name }));

describe('BranchPicker', () => {
  it.each<{ what: string; props: Parameters<typeof drawPicker>[0]; language?: Language; name: string; words: string }>([
    {
      what: 'a pull request',
      props: {},
      name: 'Pull request or branch, #201 The API, Review required',
      words: '#201 The API Review required',
    },
    { what: 'a branch', props: { chosen: HELP }, name: 'Pull request or branch, dev-103-help', words: 'dev-103-help' },
    {
      what: 'another one that needs the user',
      props: { entries: [API, FAILED] },
      name: 'Pull request or branch, #201 The API, Review required, 1 other needs your attention',
      words: '#201 The API Review required',
    },
    {
      what: 'others that need the user, in French',
      props: { entries: [API, FAILED, HELP], commentCounts: new Map([[HELP.key, 1]]) },
      language: 'fr',
      name: 'Pull request ou branche, #201 The API, Revue requise, 2 autres demandent votre attention',
      words: '#201 The API Revue requise',
    },
  ])('shows $what on its button', ({ props, language, name, words }) => {
    drawPicker(props, language);
    const button = screen.getByRole('button');

    expect({
      name: button.getAttribute('aria-label'),
      words: button.textContent.replaceAll(/\s+/g, ' ').trim(),
      isMarked: button.querySelector('.search-picker-mark') !== null,
    }).toEqual({ name, words, isMarked: /attention/.test(name) });
  });

  it('lists the pull requests in one tab, and the branches without one in the other, with what is there to review', async () => {
    drawPicker({ commentCounts: new Map([[API.key, 2]]), uncommittedCounts: { [SPIKE.key]: 3, [HELP.key]: 1 } });
    await open();
    const pullRequests = readList();
    const merged = screen.getByRole('group', { name: 'Merged or closed' }).textContent;
    const current = screen.getAllByRole('option', { current: true }).map((option) => option.textContent.slice(0, 4));

    await selectTab(/^Branches/);

    expect({ pullRequests, merged, current, branches: readList() }).toEqual({
      pullRequests: {
        tabs: ['Pull requests 3 *', 'Branches without a pull request 2'],
        options: ['#201 The API 2 comments Review required', '#204 The screen', '#188 The rules Merged'],
      },
      merged: expect.stringContaining('The rules') as string,
      current: ['#201'],
      branches: {
        tabs: ['Pull requests 3', 'Branches without a pull request 2 *'],
        options: ['dev-103-help 2 commits', 'dev-103-spike 3 files not committed'],
      },
    });
  });

  it('opens on the tab of the branch that shows', async () => {
    drawPicker({ chosen: HELP });

    await open();

    expect(readTabs()).toEqual(['Pull requests 3', 'Branches without a pull request 2 *']);
  });

  it.each([
    { typed: 'help', expected: { tabs: ['Pull requests 0', 'Branches without a pull request 1 *'], options: ['dev-103-help 2 commits'] } },
    { typed: '204', expected: { tabs: ['Pull requests 1 *', 'Branches without a pull request 0'], options: ['#204 The screen'] } },
    {
      typed: 'dev-103-s',
      expected: { tabs: ['Pull requests 1 *', 'Branches without a pull request 1'], options: ['#204 The screen'] },
    },
    { typed: 'zzz', expected: { tabs: ['Pull requests 0 *', 'Branches without a pull request 0'], options: [] } },
  ])('searches both tabs, and goes to the one that has a match: $typed', async ({ typed, expected }) => {
    drawPicker();
    await open();

    await userEvent.keyboard(typed);

    expect({ ...readList(), hasMessage: screen.queryByText('Nothing matches your search.') !== null }).toEqual({
      ...expected,
      hasMessage: typed === 'zzz',
    });
  });

  it.each([
    { what: 'pull request', entries: [HELP, SPIKE], chosen: HELP, tab: /^Pull requests/, message: 'No pull request yet' },
    { what: 'branch without one', entries: [API, SCREEN], chosen: API, tab: /^Branches/, message: 'Every branch has a pull request.' },
  ])('says that there is no $what', async ({ entries, chosen, tab, message }) => {
    drawPicker({ entries, chosen });
    await open();

    await selectTab(tab);

    expect(screen.getByText(message)).toBeDefined();
  });

  it('reports the one chosen, also outside the project, and starts a new search the next time', async () => {
    const outside = generateBranchEntry({ name: 'mobile', worktreePath: null, pullRequest: generateBranchPullRequest({ number: 209 }) });
    const view = drawPicker({ entries: [...ENTRIES, outside] });
    await open();
    await userEvent.keyboard('209{Enter}');
    await open();

    await userEvent.click(screen.getByRole('option', { name: /The screen/ }));

    expect({ chosen: view.emitted().choose, opened: view.emitted().opened?.length, closed: view.emitted().closed?.length }).toEqual({
      chosen: [[outside.key], [SCREEN.key]],
      opened: 2,
      closed: 2,
    });
  });

  it('lists the branches together until GitHub tells which ones have a pull request, and moves none while it is open', async () => {
    const bare = ENTRIES.map((entry) => ({ ...entry, pullRequest: null }));
    const view = drawPicker({ entries: bare, chosen: bare[0], hasPullRequests: false });
    await open();
    const before = readList();

    await view.rerender({ entries: ENTRIES, chosen: API, hasPullRequests: true });
    const onceRead = readList();
    await userEvent.keyboard('{Escape}');
    await open();

    const names = ['dev-103-api', 'dev-103-screen', 'dev-103-help 2 commits', 'dev-103-spike', 'dev-103-rules'];
    expect({ before, onceRead, nextTime: readTabs() }).toEqual({
      before: { tabs: [], options: names },
      // Each line stays in its place, with what is known by now.
      onceRead: {
        tabs: [],
        options: ['#201 The API Review required', '#204 The screen', 'dev-103-help 2 commits', 'dev-103-spike', '#188 The rules Merged'],
      },
      nextTime: ['Pull requests 3 *', 'Branches without a pull request 2'],
    });
  });

  it('asks the agent for another pull request on top of the stack, and says so without closing', async () => {
    const view = drawPicker();
    await open();

    await userEvent.click(screen.getByRole('button', { name: '+ Ask the agent for another pull request on top of #204' }));
    const asked = view.emitted().ask?.length;
    await view.rerender({ isAsked: true });

    expect({
      asked,
      said: screen.getAllByRole('status').map((status) => status.textContent),
      again: screen.getByRole('button', { name: 'Ask again' }).textContent.trim(),
      hasFocus: document.activeElement === screen.getByRole('button', { name: 'Ask again' }),
    }).toEqual({ asked: 1, said: ['', 'You asked the agent for another pull request.'], again: 'Ask again', hasFocus: true });
  });

  it('says why the agent did not take the request, and asks for none when there is nothing to build on', async () => {
    const view = drawPicker({ askingFailure: { error: new Error('The agent is busy'), count: 1 } });
    await open();
    const reason = screen.getByText('The agent is busy').tagName;

    await view.rerender({ top: null });

    expect({ reason, hasButton: screen.queryByRole('button', { name: /another/ }) !== null }).toEqual({ reason: 'P', hasButton: false });
  });

  it('has no accessibility issue, closed or open', async () => {
    const { container } = drawPicker({ entries: [API, FAILED, HELP, DONE] });
    const closed = await listAxeViolations(container);

    await open();

    expect({ closed, open: await listAxeViolations(container) }).toEqual({ closed: [], open: [] });
  });
});
