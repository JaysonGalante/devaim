import { describe, expect, it } from 'vitest';
import type { AssignedSource } from '#shared/contract';
import { joinTexts, rawText, text } from '#shared/i18n/text.ts';
import { generateAssignedIssues, generateAssignedItem } from '#test-support/generators/assigned-issues.ts';
import { generateIssue, generateTitleOnlyIssue } from '#test-support/generators/issue.ts';
import { type WorkRow, describeAssigned, describeWork, identifyIssue, listAssignedWork, listWorkRows } from './work-choice.ts';

const CSV = generateAssignedItem({
  reference: 'https://github.com/acme/demo/issues/101',
  title: 'CSV import ignores the row limit',
  context: 'acme/demo #101',
  labels: ['bug'],
  updatedAt: '2026-12-12T10:00:00Z',
});
const OTHER = generateAssignedItem({
  reference: 'https://github.com/acme/api/issues/101',
  title: 'Rate limit of the API',
  context: 'acme/api #101',
  updatedAt: '2026-12-09T10:00:00Z',
});
const CARD = generateAssignedItem({
  reference: 'https://trello.com/c/Rem1',
  title: 'Weekly reminders',
  context: 'Boards squad',
  labels: ['enhancement'],
  updatedAt: '2026-12-11T10:00:00.000Z',
});
const ASSIGNED = listAssignedWork(generateAssignedIssues({ github: { items: [OTHER, CSV] }, trello: { items: [CARD] } }));

const describeRow = (row: WorkRow) =>
  row.kind === 'assigned' ? row.origin : row.kind === 'title' ? `title:${row.title}` : `reference:${row.value}`;

describe('listAssignedWork', () => {
  it('puts the issues and the cards in one list, the latest change first, with where each comes from', () => {
    expect(ASSIGNED.map(({ item, origin, suggestedType }) => [item.title, origin, suggestedType])).toEqual([
      ['CSV import ignores the row limit', 'acme/demo #101', 'bug'],
      ['Weekly reminders', 'Trello · Boards squad', 'feature'],
      ['Rate limit of the API', 'acme/api #101', null],
    ]);
  });

  it('says Trello once for a card whose board devaim does not know', () => {
    const work = listAssignedWork(generateAssignedIssues({ trello: { items: [generateAssignedItem({ context: 'Trello' })] } }));

    expect(work.map(({ origin }) => origin)).toEqual(['Trello']);
  });
});

describe('listWorkRows', () => {
  it.each([
    {
      reason: 'every issue, then the title, for nothing',
      typed: '  ',
      expected: ['acme/demo #101', 'Trello · Boards squad', 'acme/api #101', 'title:'],
    },
    { reason: 'the issues that hold the words', typed: ' LIMIT ', expected: ['acme/demo #101', 'acme/api #101', 'title:LIMIT'] },
    { reason: 'the cards of a board', typed: 'boards squad', expected: ['Trello · Boards squad', 'title:boards squad'] },
    { reason: 'the title alone when nothing holds the words', typed: 'Upgrade Node', expected: ['title:Upgrade Node'] },
    {
      reason: 'every issue with a number, then the number itself',
      typed: '#101',
      expected: ['acme/demo #101', 'acme/api #101', 'reference:#101', 'title:#101'],
    },
    {
      reason: 'a number half typed before the issues that hold it',
      typed: '#10',
      expected: ['reference:#10', 'acme/demo #101', 'acme/api #101', 'title:#10'],
    },
    {
      reason: 'the issue of an address, once',
      typed: 'https://github.com/Acme/Demo/issues/101#issuecomment-7',
      expected: ['acme/demo #101', 'title:https://github.com/Acme/Demo/issues/101#issuecomment-7'],
    },
    { reason: 'the issue of a repository and a number', typed: 'acme/api#101', expected: ['acme/api #101', 'title:acme/api#101'] },
    {
      reason: 'an address that is not in the list',
      typed: 'https://github.com/acme/demo/issues/7',
      expected: ['reference:https://github.com/acme/demo/issues/7', 'title:https://github.com/acme/demo/issues/7'],
    },
    {
      reason: 'the address of something else, for the main process to explain',
      typed: 'https://github.com/acme/demo/pull/7',
      expected: ['reference:https://github.com/acme/demo/pull/7', 'title:https://github.com/acme/demo/pull/7'],
    },
    { reason: 'a title that holds an address', typed: 'Read https://x.io', expected: ['title:Read https://x.io'] },
    {
      reason: 'the card of an address',
      typed: 'https://trello.com/c/Rem1/12-weekly',
      expected: ['Trello · Boards squad', 'title:https://trello.com/c/Rem1/12-weekly'],
    },
    {
      reason: 'a card that is not in the list',
      typed: 'https://trello.com/c/Other',
      expected: ['reference:https://trello.com/c/Other', 'title:https://trello.com/c/Other'],
    },
  ])('gives $reason', ({ typed, expected }) => {
    expect(listWorkRows(typed, ASSIGNED).map(describeRow)).toEqual(expected);
  });

  it('gives each row an id of its own', () => {
    expect(listWorkRows('#101', ASSIGNED).map(({ id }) => id)).toEqual([CSV.reference, OTHER.reference, 'reference', 'title']);
  });
});

describe('describeAssigned', () => {
  const notConnected = { error: text('errors.github.notConnected') };
  const noToken = { error: text('errors.trello.notConfigured') };
  const failure = { error: text('errors.unexpected', { message: 'HTTP 502' }) };
  const failed = (source: string) => text('projects.newProject.assignedFailed', { source: rawText(source), error: failure.error });
  const NOTHING = text('projects.newProject.nothingAssigned');
  const CONNECT = text('projects.newProject.notConnected');
  const missing = (account: string) => text('projects.newProject.accountMissing', { account: rawText(account) });

  it.each<{
    reason: string;
    github?: Partial<AssignedSource>;
    trello?: Partial<AssignedSource>;
    expected: ReturnType<typeof describeAssigned>;
  }>([
    { reason: 'nothing is assigned', expected: { hint: NOTHING, isConnectable: false, failures: [] } },
    {
      reason: 'nothing is connected',
      github: notConnected,
      trello: noToken,
      expected: { hint: CONNECT, isConnectable: true, failures: [] },
    },
    {
      reason: 'GitHub alone is not connected',
      github: notConnected,
      expected: { hint: missing('GitHub'), isConnectable: true, failures: [] },
    },
    { reason: 'Trello alone is not connected', trello: noToken, expected: { hint: missing('Trello'), isConnectable: true, failures: [] } },
    {
      reason: 'Trello gives cards while GitHub is not connected',
      github: notConnected,
      trello: { items: [CARD] },
      expected: { hint: text('projects.newProject.githubMissing'), isConnectable: true, failures: [] },
    },
    {
      reason: 'GitHub gives issues while Trello is not connected',
      github: { items: [CSV] },
      trello: noToken,
      expected: { hint: null, isConnectable: false, failures: [] },
    },
    {
      reason: 'a source fails',
      github: { items: [CSV] },
      trello: failure,
      expected: { hint: null, isConnectable: false, failures: [failed('Trello')] },
    },
    {
      reason: 'both sources fail',
      github: failure,
      trello: failure,
      expected: { hint: null, isConnectable: false, failures: [failed('GitHub'), failed('Trello')] },
    },
    {
      reason: 'one fails and the other is not connected',
      github: failure,
      trello: noToken,
      expected: { hint: null, isConnectable: false, failures: [failed('GitHub')] },
    },
  ])('tells the user when $reason', ({ github = {}, trello = {}, expected }) => {
    expect(describeAssigned(generateAssignedIssues({ github, trello }))).toEqual(expected);
  });
});

describe('describeWork', () => {
  it.each([
    { issue: generateIssue({ number: 7, title: 'Login' }), expected: joinTexts([rawText('GitHub #7'), 'Login'], ' · ') },
    {
      issue: generateIssue({ source: 'trello', number: null, title: 'Login' }),
      expected: joinTexts([text('shared.format.trelloCard'), 'Login'], ' · '),
    },
    { issue: generateTitleOnlyIssue({ title: 'Spike' }), expected: rawText('Spike') },
  ])('says where an issue comes from, and its title: $issue.source', ({ issue, expected }) => {
    expect(describeWork(issue)).toEqual(expected);
  });
});

describe('identifyIssue', () => {
  it('goes by the key of an issue, even once renamed, and by the title when there is no issue', () => {
    const issue = generateIssue({ key: 'acme/demo#7', title: 'Login' });

    const same = identifyIssue(issue) === identifyIssue({ ...issue, title: 'Sign in' });
    const titles = ['Spike', 'Other spike'].map((title) => identifyIssue(generateTitleOnlyIssue({ title })));

    expect({ same, titles }).toEqual({ same: true, titles: ['title:Spike', 'title:Other spike'] });
  });
});
