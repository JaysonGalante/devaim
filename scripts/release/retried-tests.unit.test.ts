import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { type RerunState, describeRetries, findRetriedTests } from './retried-tests.ts';

describe('findRetriedTests', () => {
  it('gives each test that passed after the first run, with the run where it passed', () => {
    const passedAtOnce = { 'test/e2e/help.e2e.test.ts:12:3': generatePass({ name: 'shows the help' }) };
    const passedNext = { ...passedAtOnce, 'test/e2e/themes.e2e.test.ts:40:3': generatePass({ name: 'draws the cursor', attempt: 1 }) };
    const passedLast = { ...passedNext, 'test/e2e/reviews.e2e.test.ts:90:3': generatePass({ name: 'keeps the list', attempt: 2 }) };

    const tests = findRetriedTests([passedAtOnce, passedNext, passedLast]);

    assert.deepEqual(tests, [
      { name: 'draws the cursor', file: 'test/e2e/themes.e2e.test.ts', run: 2 },
      { name: 'keeps the list', file: 'test/e2e/reviews.e2e.test.ts', run: 3 },
    ]);
  });

  it('leaves out the suite, which passes with the last of its tests', () => {
    const test = generatePass({ name: 'draws the cursor', attempt: 1 });

    const tests = findRetriedTests([
      {},
      {
        'test/e2e/themes.e2e.test.ts:40:3': test,
        'test/e2e/themes.e2e.test.ts:9:1': generatePass({ name: 'themes', attempt: 1, children: [test] }),
      },
    ]);

    assert.deepEqual(
      tests.map(({ name }) => name),
      ['draws the cursor'],
    );
  });

  it('leaves out a test that passed in the first run, before its file crashed', () => {
    const key = 'test/e2e/help.e2e.test.ts:12:3';
    const flakyKey = 'test/e2e/help.e2e.test.ts:30:3';
    const crashedRun = {};

    const tests = findRetriedTests([
      { [key]: generatePass({}) },
      crashedRun,
      { [key]: generatePass({ attempt: 2 }), [flakyKey]: generatePass({ name: 'is flaky', attempt: 2 }) },
    ]);

    assert.deepEqual(
      tests.map(({ name }) => name),
      ['is flaky'],
    );
  });

  it('keeps a test that failed, then passed twice, as its file crashed in between', () => {
    const key = 'test/e2e/help.e2e.test.ts:30:3';

    const tests = findRetriedTests([{}, { [key]: generatePass({ attempt: 1 }) }, {}, { [key]: generatePass({ attempt: 3 }) }]);

    assert.deepEqual(tests, [{ name: 'shows the help', file: 'test/e2e/help.e2e.test.ts', run: 4 }]);
  });

  itParam(
    'finds the test file in the key ${value}',
    [
      'test/e2e/help.e2e.test.ts:31:3',
      'test/e2e/help.e2e.test.ts:31:3:(2)',
      'test/e2e/help.e2e.test.ts::test/support/it-param.ts:11:30',
      'test/e2e/help.e2e.test.ts::test/support/it-param.ts:11:30:(12)',
    ],
    (key) => {
      const tests = findRetriedTests([{}, { [key]: generatePass({ attempt: 1 }) }]);

      assert.deepEqual(
        tests.map(({ file }) => file),
        ['test/e2e/help.e2e.test.ts'],
      );
    },
  );
});

describe('describeRetries', () => {
  it('says nothing when the first run was enough', () => {
    const retries = describeRetries([{ 'test/e2e/help.e2e.test.ts:12:3': generatePass({}) }]);

    assert.equal(retries, null);
  });

  it('lists each test with its file and its run', () => {
    const retries = describeRetries([
      {},
      {
        'test/e2e/themes.e2e.test.ts:40:3': generatePass({ name: 'draws the cursor', attempt: 1 }),
        'test/e2e/help.e2e.test.ts:12:3': generatePass({ name: 'shows the help', attempt: 1 }),
      },
    ]);

    assert.equal(
      retries,
      [
        'These end-to-end tests failed, then passed in a later run. Open an issue for each one: it can hide a real fault of devaim.',
        '- draws the cursor (test/e2e/themes.e2e.test.ts, passed in run 2)',
        '- shows the help (test/e2e/help.e2e.test.ts, passed in run 2)',
      ].join('\n'),
    );
  });

  it('says that the runs failed when no test passed after a failure', () => {
    const passedAtOnce = { 'test/e2e/help.e2e.test.ts:12:3': generatePass({}) };

    const retries = describeRetries([passedAtOnce, passedAtOnce, passedAtOnce]);

    assert.equal(retries, 'The end-to-end tests ran 3 times, but no test failed, then passed. Read in the log why the runs failed.');
  });
});

function generatePass({
  name = 'shows the help',
  attempt = 0,
  children = [],
}: {
  name?: string;
  attempt?: number;
  children?: unknown[];
}): RerunState[number][string] {
  return { name, passed_on_attempt: attempt, children };
}
