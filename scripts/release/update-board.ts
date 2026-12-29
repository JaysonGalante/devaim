import fs from 'node:fs';
import { runBoardCommand } from './board.ts';
import { createGithubBoard } from './github-board.ts';
import { formatSummaryWarning, formatWorkflowWarning } from './workflow-warning.ts';

// node scripts/release/update-board.ts release 0.7.0 | issue 221, with BOARD_TOKEN, BOARD_OWNER, BOARD_NUMBER and
// GITHUB_REPOSITORY set. It always exits with 0: a failure is a warning in the log and the summary of the run.
const { BOARD_TOKEN, BOARD_OWNER, BOARD_NUMBER, GITHUB_REPOSITORY, GITHUB_STEP_SUMMARY } = process.env;

const report = await runBoardCommand(process.argv.slice(2), {
  token: BOARD_TOKEN,
  createApi: (token) =>
    createGithubBoard({
      token,
      repository: GITHUB_REPOSITORY ?? 'JaysonGalante/devaim',
      owner: BOARD_OWNER ?? 'JaysonGalante',
      projectNumber: Number(BOARD_NUMBER ?? '3'),
    }),
});

console.log(report.isWarning ? formatWorkflowWarning('Board not updated', report.text) : report.text);
if (GITHUB_STEP_SUMMARY) fs.appendFileSync(GITHUB_STEP_SUMMARY, report.isWarning ? formatSummaryWarning(report.text) : `${report.text}\n`);
