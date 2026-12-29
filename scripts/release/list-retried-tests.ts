import fs from 'node:fs';
import { describeRetries, readRuns } from './retried-tests.ts';
import { formatSummaryWarning, formatWorkflowWarning } from './workflow-warning.ts';

// node scripts/release/list-retried-tests.ts <state file of --test-rerun-failures>: the end-to-end tests that passed only
// after a retry, as a warning in the log and the summary of the run.
const { GITHUB_STEP_SUMMARY } = process.env;

const retries = describeRetries(readRuns(process.argv[2]));
if (retries === null) {
  console.log('No end-to-end test passed only after a retry.');
} else {
  console.log(formatWorkflowWarning('End-to-end tests ran again', retries));
  if (GITHUB_STEP_SUMMARY) fs.appendFileSync(GITHUB_STEP_SUMMARY, formatSummaryWarning(retries));
}
