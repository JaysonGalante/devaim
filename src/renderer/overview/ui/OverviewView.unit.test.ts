import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, nextTick, shallowRef } from 'vue';
import { projectTypesQuery } from '#renderer/projects/index.ts';
import { UserFacingError } from '#shared/errors.ts';
import type { Language } from '#shared/i18n/languages.ts';
import type { Project } from '#shared/contract';
import { generateIssue } from '#test-support/generators/issue.ts';
import { generateProject, generateProjectTypeLabels } from '#test-support/generators/project.ts';
import { generateBranchPullRequest } from '#test-support/generators/pull-request.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import type { ProjectLiveStatus } from '../application/use-live-statuses.ts';
import type { LiveStatus } from '../domain/live-status.ts';
import { OverviewView } from '../index.ts';

const NOW = Date.parse('2026-01-05T10:00:00.000Z');
const minutesAgo = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date', 'setInterval', 'clearInterval'] });
});

afterEach(() => {
  vi.useRealTimers();
});

const describeAs = (title: string, status: LiveStatus, fields: Partial<Project> = {}): ProjectLiveStatus => ({
  project: generateProject({ id: title, issue: generateIssue({ title, number: 101 }), ...fields }),
  status,
});
const PULL_REQUEST = generateBranchPullRequest({
  number: 412,
  url: 'https://github.com/acme/shop/pull/412',
  reviewDecision: 'APPROVED',
  checks: 'passed',
});
const WAITING = describeAs('Export the audit log', { kind: 'waiting-for-user', since: null, reviewId: null });
const FIX = describeAs('CSV invite', { kind: 'fix-to-pick', confidence: 92 }, { type: 'bug' });
const WORKING = describeAs('Login timeout', { kind: 'working', since: minutesAgo(2), task: 'investigation' }, { type: 'bug' });
const APPROVED = describeAs('Bulk unlock', { kind: 'in-review', pullRequest: PULL_REQUEST });
const IDLE = describeAs('Billing specs', { kind: 'idle', idleSince: minutesAgo(60) }, { type: 'dri' });
const QUIET = describeAs('Chart library', { kind: 'idle', idleSince: null }, { type: 'free' });
const FAILED = describeAs('Webhook', { kind: 'checks-failed', pullRequest: PULL_REQUEST, worktreePath: '/worktrees/api' });
const EVERY_GROUP = [WAITING, FIX, WORKING, APPROVED, IDLE];

async function drawOverview(statuses: ProjectLiveStatus[] | undefined = EVERY_GROUP, { language = 'en' }: { language?: Language } = {}) {
  const app = createScreenApp({ language });
  app.data.queryClient.setQueryData(projectTypesQuery(app.devaim).queryKey, generateProjectTypeLabels());
  const live = {
    statuses: shallowRef<ProjectLiveStatus[] | undefined>(statuses),
    error: shallowRef<unknown>(null),
    isReading: shallowRef(false),
    readAt: shallowRef(NOW),
  };
  const asked = { readAgain: vi.fn(), openProject: vi.fn(), createProject: vi.fn() };
  const { error, isReading, readAt } = live;
  const props = {
    liveStatuses: { statuses: live.statuses, github: { error, isReading, readAt }, readAgain: asked.readAgain },
    onOpenProject: asked.openProject,
    onCreateProject: asked.createProject,
  };
  // The shell, which gives what shows without a project.
  const Shell = defineComponent(() => () => h(OverviewView, props, { empty: () => 'Welcome' }));
  const { host } = await app.mountScreen(Shell, {});
  return { host, live, asked };
}

const readText = (element: Element) => element.textContent.replace(/\s+/g, ' ').trim();
// The words of each part of a row, apart.
function readParts(row: Element): string {
  const texts = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
  const parts: string[] = [];
  while (texts.nextNode()) parts.push(texts.currentNode.textContent?.trim() ?? '');
  return parts.filter(Boolean).join(' | ');
}
// Each group, with the text of its rows.
const readGroups = () =>
  within(screen.getByRole('region', { name: /^(Overview|Vue d'ensemble)$/ }))
    .queryAllByRole('region')
    .map((group) => [readText(within(group).getByRole('heading')), ...within(group).getAllByRole('listitem').map(readParts)]);

describe('OverviewView', () => {
  it.each<{ language: Language; groups: string[][] }>([
    {
      language: 'en',
      groups: [
        [
          'Needs your attention 2',
          'Export the audit log | Feature implementation · #101 | Waits for you | Respond',
          'CSV invite | Bug investigation · #101 | Investigation done · 92% confidence | Pick a fix',
        ],
        ['Agent working 1', 'Login timeout | Bug investigation · #101 | Investigating · 2 min | Open'],
        [
          'Ready / In review 2',
          'Bulk unlock | Feature implementation · #101 · PR\u00a0#412 | Approved | CI passed | Open PR ↗',
          'Billing specs | DRI project · #101 | Idle | 1 hr. ago',
        ],
      ],
    },
    {
      language: 'fr',
      groups: [
        [
          'Demande votre attention 2',
          'Export the audit log | Développement de fonctionnalité · #101 | Vous attend | Répondre',
          'CSV invite | Investigation de bug · #101 | Investigation terminée · confiance 92\u00a0% | Choisir un correctif',
        ],
        ["L'agent travaille 1", 'Login timeout | Investigation de bug · #101 | Investigation en cours · 2\u00a0min | Ouvrir'],
        [
          'Prêt / En revue 2',
          'Bulk unlock | Développement de fonctionnalité · #101 · PR\u00a0#412 | Approuvée | CI réussie | Ouvrir la PR ↗',
          'Billing specs | Projet DRI · #101 | Au repos | il y a 1\u00a0h',
        ],
      ],
    },
  ])('shows each project in its group, with where it stands and what to do ($language)', async ({ language, groups }) => {
    const { host } = await drawOverview(EVERY_GROUP, { language });

    expect(readGroups()).toEqual(groups);
    expect(await listAxeViolations(host)).toEqual([]);
  });

  it('says how many projects it follows, whatever the filter', async () => {
    const { live } = await drawOverview();
    await userEvent.click(screen.getByRole('radio', { name: 'Bugs' }));
    const several = screen.getByText(/^Live status/).textContent;

    live.statuses.value = [WAITING];
    await nextTick();

    expect([several, screen.getByText(/^Live status/).textContent]).toEqual([
      'Live status of your 5 projects, updated by itself.',
      'Live status of your project, updated by itself.',
    ]);
  });

  it('opens a project as the user left it from its row, and where the user acts from its action', async () => {
    const { asked } = await drawOverview();

    await userEvent.click(screen.getByRole('button', { name: /^Export the audit log/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Respond: Export the audit log' }));
    await userEvent.click(screen.getByRole('button', { name: 'Pick a fix: CSV invite' }));
    await userEvent.click(screen.getByRole('button', { name: 'Open: Login timeout' }));

    expect(asked.openProject.mock.calls).toEqual([
      ['Export the audit log', null],
      ['Export the audit log', { tab: 'agent', item: null }],
      ['CSV invite', { tab: 'dashboard', item: null }],
      ['Login timeout', null],
    ]);
  });

  it('links to the pull request of a project that asks for nothing', async () => {
    await drawOverview();

    const links = screen.getAllByRole('link').map((link) => [link.getAttribute('aria-label'), link.getAttribute('href')]);

    expect(links).toEqual([['Open PR: Bulk unlock', PULL_REQUEST.url]]);
  });

  it('describes a project by where it stands, for who does not see its row', async () => {
    await drawOverview();

    const button = screen.getByRole('button', { name: /^Bulk unlock/ });
    const description = document.getElementById(button.getAttribute('aria-describedby') ?? '');

    expect(description && [...description.children].map(readText)).toEqual(['Approved', 'CI passed']);
  });

  it('names the pull request that failed, and gives the full title of a project to the pointer', async () => {
    const title = 'A webhook that no longer answers after the third retry of the queue';
    await drawOverview([describeAs(title, { kind: 'checks-failed', pullRequest: PULL_REQUEST, worktreePath: null })]);

    const button = screen.getByRole('button', { name: new RegExp(`^${title}`) });

    expect({ title: button.title, about: button.querySelector('.note')?.textContent }).toEqual({
      title,
      about: 'Feature implementation · #101 · PR\u00a0#412',
    });
  });

  it('tints the rows that need the user only, in the tone of their pill', async () => {
    await drawOverview([WAITING, FAILED, WORKING, APPROVED]);

    const looks = screen.getAllByRole('listitem').map((row) => row.className.replace('status-row ', ''));

    expect(looks).toEqual(['tone-warning is-tinted', 'tone-danger is-tinted', 'tone-success', 'tone-success']);
  });

  it.each([
    { filter: 'All', titles: ['Export the audit log', 'CSV invite', 'Login timeout', 'Bulk unlock', 'Billing specs'] },
    { filter: 'Bugs', titles: ['CSV invite', 'Login timeout'] },
    { filter: 'DRI', titles: ['Billing specs'] },
    { filter: 'Features', titles: ['Export the audit log', 'Bulk unlock'] },
    { filter: 'Free', titles: [] },
  ])('keeps the projects of one type: $filter', async ({ filter, titles }) => {
    await drawOverview();
    await userEvent.click(screen.getByRole('radio', { name: 'DRI' }));

    await userEvent.click(screen.getByRole('radio', { name: filter }));

    expect([...document.querySelectorAll('.project-title')].map(readText)).toEqual(titles);
    expect(screen.queryByText('No project of this type.') !== null).toBe(titles.length === 0);
  });

  it('counts the time as it goes by, and at once when a status changes', async () => {
    const { live } = await drawOverview([WORKING]);
    const readPill = () => document.querySelector('.pill')?.textContent;
    const seen = [readPill()];

    vi.advanceTimersByTime(3 * 60_000);
    await nextTick();
    seen.push(readPill());
    vi.advanceTimersByTime(20_000);
    live.statuses.value = [describeAs('Login timeout', { kind: 'agent-finished', endedAt: new Date(Date.now()).toISOString() })];
    await nextTick();
    seen.push(readPill());

    expect(seen).toEqual(['Investigating · 2 min', 'Investigating · 5 min', 'Agent finished · just now']);
  });

  it('reads again when the user asks, with the time of the last read', async () => {
    const { asked, live } = await drawOverview();
    live.readAt.value = NOW - 2 * 60_000;
    await nextTick();

    await userEvent.click(screen.getByRole('button', { name: 'Refresh, 2 min. ago' }));
    live.isReading.value = true;
    await nextTick();

    expect(asked.readAgain).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Refresh, Reading…' }).getAttribute('aria-disabled')).toBe('true');
  });

  it('asks for a new project', async () => {
    const { asked } = await drawOverview();

    await userEvent.click(screen.getByRole('button', { name: 'New project' }));

    expect(asked.createProject).toHaveBeenCalledOnce();
  });

  it('says why GitHub could not be read, and keeps the projects', async () => {
    const { live } = await drawOverview();
    const before = screen.getByRole('status').textContent;

    live.error.value = new UserFacingError('errors.github.signedOut');
    await nextTick();

    expect([before, readText(screen.getByRole('status'))]).toEqual([
      '',
      'What GitHub says of your projects may be out of date. Sign in to GitHub in Settings → Accounts to see the pull request.',
    ]);
    expect(readGroups()).toHaveLength(3);
  });

  it('says that it loads until the first read', async () => {
    const { host, live } = await drawOverview();

    live.statuses.value = undefined;
    await nextTick();

    expect({ isBusy: host.querySelector('[aria-busy="true"]') !== null, text: readText(host.querySelector('.content') ?? host) }).toEqual({
      isBusy: true,
      text: 'Loading…',
    });
  });

  it('gives its place to what the shell shows a user who has no project', async () => {
    const { host, live } = await drawOverview([]);
    const without = readText(host);

    live.statuses.value = [WAITING];
    await nextTick();

    expect([without, readGroups()]).toEqual([
      'Welcome',
      [['Needs your attention 1', 'Export the audit log | Feature implementation · #101 | Waits for you | Respond']],
    ]);
  });

  describe('keyboard', () => {
    it('reaches each project, then its action or its link', async () => {
      await drawOverview([WAITING, APPROVED, IDLE]);
      screen.getByRole('button', { name: 'New project' }).focus();
      const stops: Array<string | undefined> = [];

      for (let stop = 0; stop < 5; stop += 1) {
        await userEvent.tab();
        stops.push(document.activeElement?.getAttribute('data-item') ?? undefined);
      }

      expect(stops).toEqual([
        ...['Export the audit log project', 'Export the audit log action'],
        ...['Bulk unlock project', 'Bulk unlock action', 'Billing specs project'],
      ]);
    });

    it.each(['project', 'action'])('stays on the %s of a row that goes to another group', async (control) => {
      const { live } = await drawOverview([WAITING, WORKING, IDLE]);
      const find = () => document.querySelector<HTMLElement>(`[data-item="Login timeout ${control}"]`);
      find()?.focus();
      const before = find();

      live.statuses.value = [WAITING, describeAs('Login timeout', { kind: 'agent-finished', endedAt: minutesAgo(0) }), IDLE];
      await nextTick();

      expect({ isMoved: find() !== before, focused: document.activeElement === find() }).toEqual({ isMoved: true, focused: true });
    });

    it('stays on its project when the rows of a group change places', async () => {
      const { live } = await drawOverview([WAITING, FIX, FAILED]);
      const find = () => screen.getByRole('button', { name: 'Respond: Export the audit log' });
      find().focus();

      live.statuses.value = [FIX, FAILED, WAITING];
      await nextTick();

      expect(document.activeElement).toBe(find());
    });

    it.each([
      { what: 'its action goes', before: WORKING, status: { kind: 'idle', idleSince: null }, control: 'project' },
      { what: 'its link goes', before: APPROVED, status: { kind: 'idle', idleSince: null }, control: 'project' },
      { what: 'its link becomes a button', before: APPROVED, status: FAILED.status, control: 'action' },
    ] as const)('stays on the row of a project when $what', async ({ before, status, control }) => {
      const { live } = await drawOverview([IDLE, before, QUIET]);
      const { project } = before;
      document.querySelector<HTMLElement>(`[data-item="${project.id} action"]`)?.focus();

      live.statuses.value = [IDLE, { project, status }, QUIET];
      await nextTick();

      expect(document.activeElement?.getAttribute('data-item')).toBe(`${project.id} ${control}`);
    });

    it('goes to the list once it shows no project of the type chosen', async () => {
      const { host, live } = await drawOverview([WAITING, FIX]);
      await userEvent.click(screen.getByRole('radio', { name: 'Bugs' }));
      screen.getByRole('button', { name: 'Pick a fix: CSV invite' }).focus();

      live.statuses.value = [WAITING];
      await nextTick();

      // happy-dom gives the focus to any element, and a browser only to one with a tabindex.
      expect(document.activeElement).toBe(host.querySelector('.content[tabindex="-1"]'));
    });

    it('stays on the link of a pull request whose row goes after the others once it is merged', async () => {
      const { live } = await drawOverview([APPROVED, IDLE, QUIET]);
      const link = screen.getByRole('link', { name: 'Open PR: Bulk unlock' });
      link.focus();

      const pullRequest = { ...PULL_REQUEST, state: 'merged' as const };
      live.statuses.value = [IDLE, QUIET, describeAs('Bulk unlock', { kind: 'merged', pullRequest, idleSince: null })];
      await nextTick();

      expect([...document.querySelectorAll('.project-title')].map(readText)).toEqual(['Billing specs', 'Chart library', 'Bulk unlock']);
      expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Open PR: Bulk unlock' }));
    });
  });
});
