import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generateNumber } from '#test-support/generators/sequence.ts';
import { itParam } from '#test-support/it-param.ts';
import {
  type BoardApi,
  type BoardIssue,
  NOT_RELEASED,
  type PublishedRelease,
  type ReleaseOption,
  addReleaseOption,
  decideIssueRelease,
  findLastReleasedAt,
  findReleaseDates,
  findReleasedIssues,
  formatWorkflowWarning,
  markReleasedIssues,
  runBoardCommand,
  updateIssueRelease,
} from './board.ts';

const PREVIOUS_RELEASED_AT = '2026-12-17T12:49:00Z';
const RELEASED_AT = '2026-12-21T06:20:00Z';
const OPTIONS: ReleaseOption[] = [
  { id: 'waiting', name: NOT_RELEASED, color: 'YELLOW', description: 'Closed since the last release.' },
  { id: 'six', name: '0.6.0', color: 'GREEN', description: 'Released on 2026-12-17' },
  { id: 'five', name: '0.5.0', color: 'GREEN', description: 'Released on 2026-12-16' },
];
const RELEASES: PublishedRelease[] = [
  { tag: 'v0.5.0', releasedAt: '2026-12-16T16:59:07Z' },
  { tag: 'v0.7.0', releasedAt: RELEASED_AT },
  { tag: 'v0.6.0', releasedAt: PREVIOUS_RELEASED_AT },
];

function generateBoardIssue(overrides: Partial<BoardIssue> = {}): BoardIssue {
  const number = overrides.number ?? generateNumber();
  return {
    itemId: `item-${String(number)}`,
    number,
    state: 'CLOSED',
    stateReason: 'COMPLETED',
    closedAt: '2026-12-20T18:04:06Z',
    release: NOT_RELEASED,
    ...overrides,
  };
}

function generateVersionOptions(count: number): ReleaseOption[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `v${String(index)}`,
    name: `0.${String(index)}.0`,
    color: 'GREEN',
    description: '',
  }));
}

// A board in memory: it records each change, and gives new options an ID as GitHub does.
class FakeBoard implements BoardApi {
  options: ReleaseOption[];
  readonly issues: BoardIssue[];
  readonly releases: PublishedRelease[];
  readonly changes: string[] = [];

  constructor({
    options = OPTIONS,
    issues = [],
    releases = RELEASES,
  }: {
    options?: ReleaseOption[];
    issues?: BoardIssue[];
    releases?: PublishedRelease[];
  }) {
    this.options = options;
    this.issues = issues;
    this.releases = releases;
  }

  fetchReleaseField() {
    return Promise.resolve({ id: 'release-field', options: this.options });
  }

  replaceReleaseOptions(fieldId: string, options: ReleaseOption[]) {
    this.changes.push(`options of ${fieldId}: ${options.map(({ id, name }) => `${name}=${id ?? 'new'}`).join(', ')}`);
    this.options = options.map((option) => ({ ...option, id: option.id ?? `id-${option.name}` }));
    return Promise.resolve(this.options);
  }

  listIssues() {
    return Promise.resolve(this.issues);
  }

  findIssue(number: number) {
    return Promise.resolve(this.issues.find((issue) => issue.number === number) ?? null);
  }

  setRelease(itemId: string, fieldId: string, optionId: string) {
    this.changes.push(`set ${itemId} ${fieldId} ${optionId}`);
    const issue = this.issues.find((candidate) => candidate.itemId === itemId);
    if (issue) issue.release = this.options.find(({ id }) => id === optionId)?.name ?? null;
    return Promise.resolve();
  }

  clearRelease(itemId: string, fieldId: string) {
    this.changes.push(`clear ${itemId} ${fieldId}`);
    return Promise.resolve();
  }

  listReleases() {
    return Promise.resolve(this.releases);
  }
}

describe('addReleaseOption', () => {
  it('adds the version just after "Not released yet", and keeps the other options as they are', () => {
    const options = addReleaseOption(OPTIONS, '0.7.0', RELEASED_AT);

    assert.deepEqual(options, [
      OPTIONS[0],
      { name: '0.7.0', color: 'GREEN', description: 'Released on 2026-12-21' },
      OPTIONS[1],
      OPTIONS[2],
    ]);
  });

  it('adds the version first when "Not released yet" is gone', () => {
    const options = addReleaseOption(OPTIONS.slice(1), '0.7.0', RELEASED_AT);

    assert.deepEqual(
      options?.map(({ name }) => name),
      ['0.7.0', '0.6.0', '0.5.0'],
    );
  });

  it('places a late version among the others by number, as 0.10.0 comes after 0.9.0', () => {
    const options = addReleaseOption(
      [
        OPTIONS[0]!,
        { id: 'ten', name: '0.10.0', color: 'GREEN', description: '' },
        { id: 'eight', name: '0.8.0', color: 'GREEN', description: '' },
      ],
      '0.9.0',
      RELEASED_AT,
    );

    assert.deepEqual(
      options?.map(({ name }) => name),
      [NOT_RELEASED, '0.10.0', '0.9.0', '0.8.0'],
    );
  });

  it('refuses a 51st option, the most GitHub allows being 50, "Not released yet" included', () => {
    const options = [OPTIONS[0]!, ...generateVersionOptions(49)];

    const act = () => addReleaseOption(options, '1.0.0', RELEASED_AT);

    assert.throws(act, {
      message:
        'The Release field has 50 options, the most GitHub allows. Delete the oldest versions in the settings of the board: their issues lose their release.',
    });
  });

  it('reuses the option of the version on a field already full, so a rerun after a failure works', () => {
    const options = [OPTIONS[0]!, ...generateVersionOptions(49)];

    const result = addReleaseOption(options, '0.48.0', RELEASED_AT);

    assert.equal(result, null);
  });

  itParam(
    'adds ${value.label} last',
    [
      { label: 'the lowest version', options: OPTIONS, expected: [NOT_RELEASED, '0.6.0', '0.5.0', '0.1.0'], version: '0.1.0' },
      { label: 'the first version', options: [OPTIONS[0]!], expected: [NOT_RELEASED, '0.1.0'], version: '0.1.0' },
    ],
    ({ options, version, expected }) => {
      const result = addReleaseOption(options, version, RELEASED_AT);

      assert.deepEqual(
        result?.map(({ name }) => name),
        expected,
      );
    },
  );

  it('changes nothing when the version is already an option', () => {
    const options = addReleaseOption(OPTIONS, '0.6.0', RELEASED_AT);

    assert.equal(options, null);
  });
});

describe('findReleasedIssues', () => {
  itParam(
    'ships ${value.label}',
    [
      { label: 'an issue "Not released yet" closed before the release', issue: { closedAt: '2026-12-20T18:04:06Z' } },
      { label: 'an issue closed at the very time of the release', issue: { closedAt: RELEASED_AT } },
      { label: 'an issue the released commit closed, a few seconds after it', issue: { closedAt: '2026-12-21T06:20:30Z' } },
      { label: 'an issue closed just after the commit of the previous release', issue: { closedAt: '2026-12-17T12:49:31Z' } },
      { label: 'an issue closed before the release, written with another time zone', issue: { closedAt: '2026-12-21T07:10:00+01:00' } },
      { label: 'an issue with no release, closed since the previous release', issue: { release: null } },
    ],
    ({ issue }) => {
      const issues = [generateBoardIssue(issue)];

      const released = findReleasedIssues(issues, { releasedAt: RELEASED_AT, previousReleasedAt: PREVIOUS_RELEASED_AT });

      assert.deepEqual(released, issues);
    },
  );

  itParam(
    'does not ship ${value.label}',
    [
      { label: 'an issue closed after the release', issue: { closedAt: '2026-12-21T06:20:31Z' } },
      { label: 'an issue "Not released yet" closed before the previous release', issue: { closedAt: '2026-12-17T12:00:00Z' } },
      { label: 'an issue the commit of the previous release closed', issue: { closedAt: '2026-12-17T12:49:30Z' } },
      { label: 'an issue closed after the release, written with another time zone', issue: { closedAt: '2026-12-21T07:21:00+01:00' } },
      { label: 'an open issue', issue: { state: 'OPEN', stateReason: 'REOPENED', closedAt: null } },
      { label: 'an issue closed as not planned', issue: { stateReason: 'NOT_PLANNED' } },
      { label: 'an issue closed as a duplicate', issue: { stateReason: 'DUPLICATE' } },
      { label: 'an issue an earlier release shipped', issue: { release: '0.6.0', closedAt: '2026-12-17T10:00:00Z' } },
      { label: 'an issue given a version by hand, closed since the previous release', issue: { release: '0.7.0' } },
      { label: 'an issue with no release, closed before the previous release', issue: { release: null, closedAt: '2026-12-17T12:00:00Z' } },
    ] satisfies Array<{ label: string; issue: Partial<BoardIssue> }>,
    ({ issue }) => {
      const issues = [generateBoardIssue(issue)];

      const released = findReleasedIssues(issues, { releasedAt: RELEASED_AT, previousReleasedAt: PREVIOUS_RELEASED_AT });

      assert.deepEqual(released, []);
    },
  );

  it('ships every completed issue with no release when no release came before', () => {
    const issues = [generateBoardIssue({ release: null, closedAt: '2026-01-01T00:00:00Z' })];

    const released = findReleasedIssues(issues, { releasedAt: RELEASED_AT, previousReleasedAt: null });

    assert.deepEqual(released, issues);
  });
});

describe('decideIssueRelease', () => {
  itParam(
    '${value.expected}s the release of ${value.label}',
    [
      { label: 'an issue closed as completed since the last release', issue: { release: null }, expected: 'set' },
      { label: 'an issue closed again after a release shipped it', issue: { release: '0.6.0' }, expected: 'set' },
      { label: 'an issue already "Not released yet"', issue: {}, expected: 'keep' },
      { label: 'an issue closed before the last release', issue: { release: '0.6.0', closedAt: '2026-12-17T10:00:00Z' }, expected: 'keep' },
      {
        label: 'an issue the last released commit closed',
        issue: { release: '0.6.0', closedAt: '2026-12-17T12:49:30Z' },
        expected: 'keep',
      },
      { label: 'an issue closed just after the last release', issue: { release: null, closedAt: '2026-12-17T12:49:31Z' }, expected: 'set' },
      { label: 'a reopened issue', issue: { state: 'OPEN', stateReason: 'REOPENED', closedAt: null, release: '0.6.0' }, expected: 'clear' },
      { label: 'an issue closed as not planned', issue: { stateReason: 'NOT_PLANNED' }, expected: 'clear' },
      { label: 'an issue closed as a duplicate', issue: { stateReason: 'DUPLICATE', release: '0.6.0' }, expected: 'clear' },
      {
        label: 'an open issue with no release',
        issue: { state: 'OPEN', stateReason: null, closedAt: null, release: null },
        expected: 'keep',
      },
    ] satisfies Array<{ label: string; issue: Partial<BoardIssue>; expected: string }>,
    ({ issue, expected }) => {
      const boardIssue = generateBoardIssue(issue);

      const decision = decideIssueRelease(boardIssue, PREVIOUS_RELEASED_AT);

      assert.equal(decision, expected);
    },
  );

  it('sets "Not released yet" when nothing was released yet', () => {
    const issue = generateBoardIssue({ release: null, closedAt: '2026-01-01T00:00:00Z' });

    const decision = decideIssueRelease(issue, null);

    assert.equal(decision, 'set');
  });
});

describe('findReleaseDates', () => {
  it('gives the date of the release, and of the release before it by version', () => {
    const dates = findReleaseDates(RELEASES, '0.7.0');

    assert.deepEqual(dates, { releasedAt: RELEASED_AT, previousReleasedAt: PREVIOUS_RELEASED_AT });
  });

  it('compares the versions as numbers, and skips the tags that are not versions', () => {
    const releases = [
      { tag: 'v0.10.0', releasedAt: RELEASED_AT },
      { tag: 'nightly', releasedAt: '2026-12-20T00:00:00Z' },
      { tag: 'v0.10.0-rc.1', releasedAt: '2026-12-20T00:00:00Z' },
      { tag: '0.9.5', releasedAt: '2026-12-19T00:00:00Z' },
      { tag: 'v0.9.0', releasedAt: PREVIOUS_RELEASED_AT },
      { tag: 'v0.2.0', releasedAt: '2026-12-14T06:02:37Z' },
    ];

    const dates = findReleaseDates(releases, '0.10.0');

    assert.deepEqual(dates, { releasedAt: RELEASED_AT, previousReleasedAt: PREVIOUS_RELEASED_AT });
  });

  it('orders the patch versions too', () => {
    const releases = [
      { tag: 'v0.7.1', releasedAt: RELEASED_AT },
      { tag: 'v0.7.0', releasedAt: PREVIOUS_RELEASED_AT },
    ];

    const dates = findReleaseDates(releases, '0.7.1');

    assert.deepEqual(dates, { releasedAt: RELEASED_AT, previousReleasedAt: PREVIOUS_RELEASED_AT });
  });

  it('has no previous release for the first one', () => {
    const dates = findReleaseDates(RELEASES, '0.5.0');

    assert.deepEqual(dates, { releasedAt: '2026-12-16T16:59:07Z', previousReleasedAt: null });
  });

  it('refuses a version GitHub has not published', () => {
    const act = () => findReleaseDates(RELEASES, '0.8.0');

    assert.throws(act, { message: 'GitHub has no published release v0.8.0.' });
  });
});

describe('findLastReleasedAt', () => {
  it('gives the date of the highest version', () => {
    const lastReleasedAt = findLastReleasedAt(RELEASES);

    assert.equal(lastReleasedAt, RELEASED_AT);
  });

  it('gives nothing before the first release', () => {
    const lastReleasedAt = findLastReleasedAt([]);

    assert.equal(lastReleasedAt, null);
  });
});

describe('markReleasedIssues', () => {
  it('adds the option of the version, then moves the issues the release ships to it', async () => {
    const shipped = generateBoardIssue({ number: 210 });
    const later = generateBoardIssue({ number: 221, closedAt: '2026-12-21T09:00:00Z' });
    const board = new FakeBoard({ issues: [shipped, later] });

    const result = await markReleasedIssues(board, '0.7.0');

    assert.deepEqual(result, { isOptionAdded: true, moved: [210] });
    assert.deepEqual(board.changes, [
      `options of release-field: ${NOT_RELEASED}=waiting, 0.7.0=new, 0.6.0=six, 0.5.0=five`,
      'set item-210 release-field id-0.7.0',
    ]);
  });

  it('reuses the option when a manual run already added it', async () => {
    const shipped = generateBoardIssue({ number: 210 });
    const board = new FakeBoard({
      options: [OPTIONS[0]!, { id: 'seven', name: '0.7.0', color: 'GREEN', description: '' }],
      issues: [shipped],
    });

    const result = await markReleasedIssues(board, '0.7.0');

    assert.deepEqual(result, { isOptionAdded: false, moved: [210] });
    assert.deepEqual(board.changes, ['set item-210 release-field seven']);
  });

  it('catches up a version after the next one, each issue in its own version, and each option in its place', async () => {
    const before = generateBoardIssue({ number: 299, release: null, closedAt: '2026-12-16T10:00:00Z' });
    const inSeven = generateBoardIssue({ number: 300, closedAt: '2026-12-20T10:00:00Z' });
    const inEight = generateBoardIssue({ number: 301, closedAt: '2026-12-22T10:00:00Z' });
    const releases = [...RELEASES, { tag: 'v0.8.0', releasedAt: '2026-12-23T06:20:00Z' }];
    const board = new FakeBoard({ options: OPTIONS.slice(0, 2), issues: [before, inSeven, inEight], releases });

    const eight = await markReleasedIssues(board, '0.8.0');
    const seven = await markReleasedIssues(board, '0.7.0');

    assert.deepEqual([eight.moved, seven.moved], [[301], [300]]);
    assert.deepEqual(
      board.options.map(({ name }) => name),
      [NOT_RELEASED, '0.8.0', '0.7.0', '0.6.0'],
    );
    assert.equal(before.release, null);
  });

  it('catches up an old version first, after two failed jobs, without taking the issues of the next one', async () => {
    const inSeven = generateBoardIssue({ number: 300, closedAt: '2026-12-20T10:00:00Z' });
    const inEight = generateBoardIssue({ number: 301, closedAt: '2026-12-22T10:00:00Z' });
    const releases = [...RELEASES, { tag: 'v0.8.0', releasedAt: '2026-12-23T06:20:00Z' }];
    const board = new FakeBoard({ options: OPTIONS.slice(0, 2), issues: [inSeven, inEight], releases });

    const seven = await markReleasedIssues(board, '0.7.0');
    const eight = await markReleasedIssues(board, '0.8.0');

    assert.deepEqual([seven.moved, eight.moved], [[300], [301]]);
    assert.deepEqual(
      board.options.map(({ name }) => name),
      [NOT_RELEASED, '0.8.0', '0.7.0', '0.6.0'],
    );
  });

  it('changes nothing when GitHub has not published the version', async () => {
    const board = new FakeBoard({ issues: [generateBoardIssue()] });

    const act = markReleasedIssues(board, '0.8.0');

    await assert.rejects(act, { message: 'GitHub has no published release v0.8.0.' });
    assert.deepEqual(board.changes, []);
  });
});

describe('updateIssueRelease', () => {
  itParam(
    'gives "${value.expected}" for ${value.label}',
    [
      {
        label: 'an issue closed as completed',
        issue: { release: null, closedAt: '2026-12-21T09:00:00Z' },
        expected: 'set',
        change: 'set item-1 release-field waiting',
      },
      {
        label: 'a reopened issue',
        issue: { state: 'OPEN', stateReason: 'REOPENED', closedAt: null },
        expected: 'cleared',
        change: 'clear item-1 release-field',
      },
      { label: 'an issue already "Not released yet"', issue: { closedAt: '2026-12-21T09:00:00Z' }, expected: 'unchanged', change: null },
    ] satisfies Array<{ label: string; issue: Partial<BoardIssue>; expected: string; change: string | null }>,
    async ({ issue, expected, change }) => {
      const board = new FakeBoard({ issues: [generateBoardIssue({ number: 1, ...issue })] });

      const result = await updateIssueRelease(board, 1);

      assert.equal(result, expected);
      assert.deepEqual(board.changes, change ? [change] : []);
    },
  );

  it('leaves the release of an issue that a release shipped', async () => {
    const board = new FakeBoard({ issues: [generateBoardIssue({ number: 185, release: '0.6.0', closedAt: '2026-12-17T10:00:00Z' })] });

    const result = await updateIssueRelease(board, 185);

    assert.equal(result, 'unchanged');
    assert.deepEqual(board.changes, []);
  });

  it('leaves an issue that is not on the board', async () => {
    const board = new FakeBoard({ issues: [] });

    const result = await updateIssueRelease(board, 35);

    assert.equal(result, 'not-on-board');
  });

  it('refuses to guess when the field lost "Not released yet"', async () => {
    const board = new FakeBoard({
      options: OPTIONS.slice(1),
      issues: [generateBoardIssue({ number: 1, release: null, closedAt: '2026-12-21T09:00:00Z' })],
    });

    const act = updateIssueRelease(board, 1);

    await assert.rejects(act, { message: `The Release field has no option "${NOT_RELEASED}".` });
  });
});

describe('runBoardCommand', () => {
  it('reports the release it marked', async () => {
    const board = new FakeBoard({ issues: [generateBoardIssue({ number: 210 }), generateBoardIssue({ number: 211 })] });

    const report = await runBoardCommand(['release', '0.7.0'], { token: 'token', createApi: () => board });

    assert.deepEqual(report, {
      text: 'Added the option 0.7.0 to the Release field. Moved 2 issues to 0.7.0: #210, #211.',
      isWarning: false,
    });
  });

  it('reports an issue it updated', async () => {
    const board = new FakeBoard({ issues: [generateBoardIssue({ number: 221, release: null, closedAt: '2026-12-21T09:00:00Z' })] });

    const report = await runBoardCommand(['issue', '221'], { token: 'token', createApi: () => board });

    assert.deepEqual(report, { text: `#221: its release is now "${NOT_RELEASED}".`, isWarning: false });
  });

  itParam(
    'reports ${value.label}',
    [
      {
        label: 'a version already added, with nothing to move',
        argv: ['release', '0.7.0'],
        board: () => new FakeBoard({ options: [OPTIONS[0]!, { id: 'seven', name: '0.7.0', color: 'GREEN', description: '' }] }),
        text: 'The Release field already had the option 0.7.0. No issue to move.',
      },
      {
        label: 'a cleared release',
        argv: ['issue', '221'],
        board: () =>
          new FakeBoard({ issues: [generateBoardIssue({ number: 221, state: 'OPEN', stateReason: 'REOPENED', closedAt: null })] }),
        text: '#221: its release is cleared.',
      },
      {
        label: 'a release left as it is',
        argv: ['issue', '221'],
        board: () => new FakeBoard({ issues: [generateBoardIssue({ number: 221, closedAt: '2026-12-21T09:00:00Z' })] }),
        text: '#221: its release stays as it is.',
      },
      {
        label: 'an issue off the board',
        argv: ['issue', '35'],
        board: () => new FakeBoard({}),
        text: '#35 is not on the board: nothing to do.',
      },
    ],
    async ({ argv, board, text }) => {
      const report = await runBoardCommand(argv, { token: 'token', createApi: board });

      assert.deepEqual(report, { text, isWarning: false });
    },
  );

  itParam(
    'warns when the token is ${value.label}, and says how to run it again',
    [
      { label: 'missing', token: undefined },
      { label: 'empty, as Actions gives a secret that does not exist', token: '' },
    ],
    async ({ token }) => {
      const report = await runBoardCommand(['release', '0.7.0'], { token, createApi: () => new FakeBoard({}) });

      assert.deepEqual(report, {
        text: 'BOARD_TOKEN is not set, so the board was not updated. Add the secret, then: Run the Board workflow by hand with the version 0.7.0.',
        isWarning: true,
      });
    },
  );

  it('turns a failure into a warning that says how to run it again', async () => {
    const board = new FakeBoard({ issues: [] });
    board.findIssue = () => Promise.reject(new Error('GitHub answered 401: Bad credentials'));

    const report = await runBoardCommand(['issue', '221'], { token: 'expired', createApi: () => board });

    assert.deepEqual(report, {
      text: 'The board was not updated: GitHub answered 401: Bad credentials. Run the Board workflow by hand with the issue 221.',
      isWarning: true,
    });
  });

  it('warns when a move fails in the middle of a release', async () => {
    const board = new FakeBoard({ issues: [generateBoardIssue({ number: 210 }), generateBoardIssue({ number: 211 })] });
    board.setRelease = () => Promise.reject(new Error('GitHub answered 502: Bad gateway'));

    const report = await runBoardCommand(['release', '0.7.0'], { token: 'token', createApi: () => board });

    assert.deepEqual(report, {
      text: 'The board was not updated: GitHub answered 502: Bad gateway. Run the Board workflow by hand with the version 0.7.0.',
      isWarning: true,
    });
  });

  it('keeps a message of several lines on one line', async () => {
    const board = new FakeBoard({});
    board.listReleases = () => Promise.reject(new Error('Bad\n  credentials'));

    const report = await runBoardCommand(['release', '0.7.0'], { token: 'token', createApi: () => board });

    assert.equal(report.text, 'The board was not updated: Bad credentials. Run the Board workflow by hand with the version 0.7.0.');
  });

  itParam(
    'warns on the unknown command "${value}"',
    [
      ['publish', '0.7.0'],
      ['issue', 'abc'],
      ['issue', '0'],
      ['issue', '1.5'],
      ['release'],
      ['release', 'v0.7.0'],
      ['release', '0.7.0-rc.1'],
      [],
    ],
    async (argv) => {
      const report = await runBoardCommand(argv, { token: 'token', createApi: () => new FakeBoard({}) });

      assert.equal(report.isWarning, true);
      assert.match(report.text, /^Unknown command ".*"\. Use "release <version>" or "issue <number>"\.$/);
    },
  );
});

describe('formatWorkflowWarning', () => {
  it('escapes what GitHub Actions reads as the end of a command', () => {
    const warning = formatWorkflowWarning('100% refused\r\nby GitHub');

    assert.equal(warning, '::warning title=Board not updated::100%25 refused%0D%0Aby GitHub');
  });
});
