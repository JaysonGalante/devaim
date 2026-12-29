import fs from 'node:fs';

// The state file of `node --test --test-rerun-failures`: for each run, in order, the tests that have passed so far. The
// key of a test is its place in the code, and `passed_on_attempt` is the run where it passed, counted from 0.
export type RerunState = Array<Record<string, { name: string; passed_on_attempt: number; children: unknown[] }>>;

export interface RetriedTest {
  name: string;
  file: string;
  run: number;
}

export function readRuns(stateFile: string | undefined): RerunState {
  if (!stateFile) throw new Error('Give the state file of --test-rerun-failures.');
  return JSON.parse(fs.readFileSync(stateFile, 'utf8')) as RerunState;
}

// The tests that failed, then passed in a later run. It leaves out:
// - a suite, which has children, and passes with the last of them
// - a test that passed in the first run, then ran again because its file crashed: Node then loses the results of the file
export function findRetriedTests(runs: RerunState): RetriedTest[] {
  const [firstRun = {}] = runs;
  return Object.entries(runs.at(-1) ?? {})
    .filter(([key, test]) => !(key in firstRun) && test.children.length === 0)
    .map(([key, test]) => ({ name: test.name, file: findTestFile(key), run: test.passed_on_attempt + 1 }));
}

// What to say of the runs, as Markdown that also reads well as plain text, or null when the first run was enough.
export function describeRetries(runs: RerunState): string | null {
  if (runs.length < 2) return null;
  const tests = findRetriedTests(runs);
  if (tests.length === 0) {
    return `The end-to-end tests ran ${String(runs.length)} times, but no test failed, then passed. Read in the log why the runs failed.`;
  }
  return [
    'These end-to-end tests failed, then passed in a later run. Open an issue for each one: it can hide a real fault of devaim.',
    ...tests.map(({ name, file, run }) => `- ${name} (${file}, passed in run ${String(run)})`),
  ].join('\n');
}

// The tests that Node counts as passed, though no run up to then ran and passed them. When Node skips a suite that passed,
// it numbers the tests of its nested suites later than before. With `itParam`, a failed test can then take the key of one
// of them. Every run counts, as a later one can record such a test as if it had just passed. A test whose name changes
// between two runs, and a test file without any test, also end up here.
export function findUnprovenTests(runs: RerunState): Array<Omit<RetriedTest, 'run'>> {
  const unproven = runs.flatMap((run, index) =>
    Object.entries(run).filter(([key, test]) => !hasPassed(runs.slice(0, index + 1), key, test.name)),
  );
  return [...new Map(unproven)].map(([key, { name }]) => ({ name, file: findTestFile(key) }));
}

function hasPassed(runs: RerunState, key: string, name: string): boolean {
  return runs.some((run, attempt) => run[key]?.name === name && run[key].passed_on_attempt === attempt);
}

// A key is `<test file>:<line>:<column>`, or `<test file>::<helper>:<line>:<column>` when a helper such as `itParam`
// defines the test. The next tests of the same place end with `:(1)`, `:(2)`…
function findTestFile(key: string): string {
  return key.replace(/:.*$/, '');
}
