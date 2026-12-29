import { findUnprovenTests, readRuns } from './retried-tests.ts';

// node scripts/release/check-retried-tests.ts <state file of --test-rerun-failures>: fails when Node counts an end-to-end
// test as passed, but no run passed it. The release must not go out then.
const tests = findUnprovenTests(readRuns(process.argv[2]));
if (tests.length > 0) {
  console.error('Node counts these end-to-end tests as passed, but no run passed them:');
  for (const { name, file } of tests) console.error(`- ${name} (${file})`);
  console.error('Node can mix up the tests of a file that has a suite inside a suite. Take the nested suites out of that file.');
  process.exitCode = 1;
}
