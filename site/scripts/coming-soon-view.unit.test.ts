import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '../../test/support/it-param.ts';
import type { ComingSoonPhase, ComingSoonRow } from './coming-soon-data.ts';
import { describeStatus, filterPhases, hasImages, listLabels } from './coming-soon-view.ts';
import type { ComingSoonIssue } from './github.ts';

function generateIssue(overrides: Partial<ComingSoonIssue> = {}): ComingSoonIssue {
  const number = overrides.number ?? 100;
  return {
    number,
    title: `Issue ${String(number)}`,
    url: `https://github.com/JaysonGalante/devaim/issues/${String(number)}`,
    state: 'OPEN',
    stateReason: null,
    labels: ['enhancement', 'P2'],
    status: 'Inbox',
    images: [],
    ...overrides,
  };
}

const IMAGE = { src: 'https://github.com/user-attachments/assets/a1', alt: 'A mockup' };
const WITH_MOCKUP_IN_SECOND_ISSUE: ComingSoonRow = {
  what: 'Sign in with OAuth',
  idea: '',
  issues: [generateIssue({ number: 112 }), generateIssue({ number: 113, labels: ['accessibility', 'P3'], images: [IMAGE] })],
};
const WITHOUT_MOCKUP: ComingSoonRow = {
  what: 'A faster start',
  idea: 'Yes',
  issues: [generateIssue({ number: 80, labels: ['performance', 'P1'] })],
};
const PHASES: ComingSoonPhase[] = [
  { id: 'next', name: 'Next', title: 'Smarter loop', intro: '', rows: [WITHOUT_MOCKUP] },
  { id: 'later', name: 'Later', title: 'More agents', intro: '', rows: [WITH_MOCKUP_IN_SECOND_ISSUE] },
];

describe('listLabels', () => {
  it('lists the labels of every issue of a feature, without the priorities', () => {
    const labels = listLabels(WITH_MOCKUP_IN_SECOND_ISSUE);

    assert.deepEqual(labels, ['enhancement', 'accessibility']);
  });
});

describe('hasImages', () => {
  it('looks at every issue of a feature, not only the first', () => {
    const results = [hasImages(WITH_MOCKUP_IN_SECOND_ISSUE), hasImages(WITHOUT_MOCKUP)];

    assert.deepEqual(results, [true, false]);
  });
});

describe('describeStatus', () => {
  itParam(
    'shows ${value.expected.text} for ${value.label}',
    [
      {
        label: 'a completed issue, whatever its status',
        issue: { state: 'CLOSED', stateReason: 'COMPLETED', status: 'On hold' },
        expected: { text: 'Done', tone: 'tip' },
      },
      {
        label: 'an issue closed as not planned',
        issue: { state: 'CLOSED', stateReason: 'NOT_PLANNED', status: 'Completed' },
        expected: { text: 'Not planned', tone: 'neutral' },
      },
      {
        label: 'an issue closed as a duplicate',
        issue: { state: 'CLOSED', stateReason: 'DUPLICATE', status: 'Completed' },
        expected: { text: 'Not planned', tone: 'neutral' },
      },
      {
        label: 'an issue on hold',
        issue: { state: 'OPEN', stateReason: null, status: 'On hold' },
        expected: { text: 'On hold', tone: 'warning' },
      },
      {
        label: 'an issue in progress',
        issue: { state: 'OPEN', stateReason: null, status: 'In progress' },
        expected: { text: 'In progress', tone: 'tip' },
      },
      {
        label: 'an issue in review',
        issue: { state: 'OPEN', stateReason: null, status: 'In review' },
        expected: { text: 'In review', tone: 'info' },
      },
      {
        label: 'an unknown status',
        issue: { state: 'OPEN', stateReason: null, status: 'Blocked' },
        expected: { text: 'Blocked', tone: 'neutral' },
      },
      {
        label: 'a build without the board',
        issue: { state: 'OPEN', stateReason: null, status: undefined },
        expected: { text: 'Open', tone: 'neutral' },
      },
    ] as const,
    ({ issue, expected }) => {
      const status = describeStatus(issue);

      assert.deepEqual(status, expected);
    },
  );
});

describe('filterPhases', () => {
  itParam(
    'keeps ${value.expected} with ${value.label}',
    [
      {
        label: 'no filter',
        filters: { phase: 'all', label: 'all', isOnlyWithMockups: false },
        expected: ['A faster start', 'Sign in with OAuth'],
      },
      { label: 'the phase Later', filters: { phase: 'later', label: 'all', isOnlyWithMockups: false }, expected: ['Sign in with OAuth'] },
      {
        label: 'the label of a second issue',
        filters: { phase: 'all', label: 'accessibility', isOnlyWithMockups: false },
        expected: ['Sign in with OAuth'],
      },
      {
        label: 'only the features with mockups',
        filters: { phase: 'all', label: 'all', isOnlyWithMockups: true },
        expected: ['Sign in with OAuth'],
      },
      { label: 'filters that keep nothing', filters: { phase: 'next', label: 'accessibility', isOnlyWithMockups: false }, expected: [] },
    ],
    ({ filters, expected }) => {
      const phases = filterPhases(PHASES, filters);

      assert.deepEqual(
        phases.flatMap((phase) => phase.rows.map((row) => row.what)),
        expected,
      );
    },
  );

  it('drops a phase that has no feature left', () => {
    const phases = filterPhases(PHASES, { phase: 'all', label: 'performance', isOnlyWithMockups: false });

    assert.deepEqual(
      phases.map((phase) => phase.id),
      ['next'],
    );
  });
});
