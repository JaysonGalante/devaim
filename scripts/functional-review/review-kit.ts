import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Locator } from 'playwright';
import { type DevaimSession, launchDevaim } from '#e2e-support/launch-devaim.ts';
import type { Language } from '#shared/i18n/languages.ts';

const ROOT_DIRECTORY = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const AXE_SOURCE = fs.readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const REVIEWS_BRANCH = 'functional-reviews';
const SCREENSHOTS_DIRECTORY = 'screenshots';
const VISIBLE_SCREENSHOT_COUNT = 4;
const END_TO_END_TIMEOUT_MS = 10 * 60 * 1000;

export interface ReviewCase {
  name: string;
  steps: string;
  expected: string;
  isIssueTest?: boolean;
  run(context: ReviewContext): Promise<void>;
}

export interface ReviewContext {
  devaim: DevaimSession;
  capture(name: string, target?: Locator): Promise<void>;
}

export interface ReviewScenario {
  issue: number;
  title: string;
  setup: string[];
  notes: string[];
  launch: Parameters<typeof launchDevaim>[0];
  cases: ReviewCase[];
  accessibility: { label: string; open(devaim: DevaimSession): Promise<void>; selector: string };
}

interface CaseResult {
  name: string;
  steps: string;
  expected: string;
  isIssueTest: boolean;
  error: string | null;
  screenshots: string[];
}

interface AccessibilityViolation {
  id: string;
  impact: string | null;
  help: string;
  nodes: Array<{ target: string[]; failureSummary?: string }>;
}

interface EndToEndResult {
  isPassed: boolean;
  summary: string;
}

export async function runFunctionalReview(scenario: ReviewScenario, outputDirectory: string): Promise<string> {
  fs.rmSync(outputDirectory, { recursive: true, force: true });
  fs.mkdirSync(path.join(outputDirectory, SCREENSHOTS_DIRECTORY), { recursive: true });
  execFileSync('npm', ['run', 'build'], { cwd: ROOT_DIRECTORY, stdio: 'ignore' });
  const commit = describeCommit();
  const results: CaseResult[] = [];
  let violations: AccessibilityViolation[] = [];
  const devaim = await launchDevaim(scenario.launch);
  try {
    for (const reviewCase of scenario.cases) results.push(await runCase(devaim, reviewCase, outputDirectory));
    await scenario.accessibility.open(devaim);
    violations = await runAccessibilityCheck(devaim, scenario.accessibility.selector);
  } finally {
    await devaim.close();
  }
  const report = buildReport({ scenario, results, violations, endToEnd: runEndToEndSuite(outputDirectory), commit });
  fs.writeFileSync(path.join(outputDirectory, 'report.md'), report);
  fs.writeFileSync(path.join(outputDirectory, 'review.json'), JSON.stringify({ commit }));
  return report;
}

export function publishFunctionalReview({ repo, issue, outputDirectory }: { repo: string; issue: number; outputDirectory: string }): void {
  const { commit } = JSON.parse(fs.readFileSync(path.join(outputDirectory, 'review.json'), 'utf8')) as { commit: string };
  if (commit !== describeCommit()) throw new Error(`The report was made on ${commit}, not on ${describeCommit()}. Run the review again.`);
  ensureReviewsBranch(repo);
  const remoteDirectory = `reviews/${issue}/${commit}`;
  for (const fileName of fs.readdirSync(path.join(outputDirectory, SCREENSHOTS_DIRECTORY))) {
    const requestPath = path.join(outputDirectory, `${fileName}.json`);
    const existingSha = runGh(['api', `repos/${repo}/contents/${remoteDirectory}/${fileName}?ref=${REVIEWS_BRANCH}`, '--jq', '.sha'], {
      returnsEmptyOnError: true,
    });
    fs.writeFileSync(
      requestPath,
      JSON.stringify({
        message: `docs: add the functional review screenshot ${fileName} of #${issue}`,
        branch: REVIEWS_BRANCH,
        content: fs.readFileSync(path.join(outputDirectory, SCREENSHOTS_DIRECTORY, fileName)).toString('base64'),
        ...(existingSha && { sha: existingSha }),
      }),
    );
    runGh(['api', '-X', 'PUT', `repos/${repo}/contents/${remoteDirectory}/${fileName}`, '--input', requestPath, '--silent']);
  }
  const report = fs
    .readFileSync(path.join(outputDirectory, 'report.md'), 'utf8')
    .replaceAll(`](${SCREENSHOTS_DIRECTORY}/`, `](https://github.com/${repo}/blob/${REVIEWS_BRANCH}/${remoteDirectory}/`);
  fs.writeFileSync(path.join(outputDirectory, 'report-published.md'), report);
  runGh(['issue', 'comment', String(issue), '--repo', repo, '--body-file', path.join(outputDirectory, 'report-published.md')]);
}

async function runCase(devaim: DevaimSession, reviewCase: ReviewCase, outputDirectory: string): Promise<CaseResult> {
  const screenshots: string[] = [];
  const capture = async (name: string, target: Locator = devaim.page.locator('body')) => {
    // The arrow of a refresh button makes a whole turn, 0.8 s, even for a short read.
    await devaim.page.waitForTimeout(1000);
    const fileName = `${name}.png`;
    await target.screenshot({ path: path.join(outputDirectory, SCREENSHOTS_DIRECTORY, fileName) });
    screenshots.push(fileName);
  };
  const caseSlug = reviewCase.name.replace(/\W+/g, '-').toLowerCase();
  let error: string | null = null;
  try {
    await reviewCase.run({ devaim, capture });
  } catch (caseError) {
    error = String(caseError).split('\n')[0] ?? 'Unknown error';
  }
  if (error || screenshots.length === 0) await capture(`${error ? 'failure' : 'case'}-${caseSlug}`).catch(() => {});
  return { ...reviewCase, isIssueTest: reviewCase.isIssueTest ?? false, error, screenshots };
}

export async function runAccessibilityCheck(devaim: DevaimSession, selector: string): Promise<AccessibilityViolation[]> {
  await devaim.page.evaluate(AXE_SOURCE);
  return devaim.page.evaluate(
    async ({ target, tags }) => {
      const axe = (
        window as unknown as { axe: { run(context: string, options: object): Promise<{ violations: AccessibilityViolation[] }> } }
      ).axe;
      return (await axe.run(target, { runOnly: { type: 'tag', values: tags } })).violations;
    },
    { target: selector, tags: WCAG_TAGS },
  );
}

function runEndToEndSuite(outputDirectory: string): EndToEndResult {
  const logPath = path.join(outputDirectory, 'end-to-end.log');
  const logFile = fs.openSync(logPath, 'w');
  try {
    execFileSync('npm', ['run', 'test:e2e'], { cwd: ROOT_DIRECTORY, stdio: ['ignore', logFile, logFile], timeout: END_TO_END_TIMEOUT_MS });
  } catch {
  } finally {
    fs.closeSync(logFile);
  }
  const output = fs.readFileSync(logPath, 'utf8');
  const counts = Object.fromEntries([...output.matchAll(/^ℹ (tests|pass|fail) (\d+)$/gm)].map((match) => [match[1], Number(match[2])]));
  const failedTests = output
    .split('\n')
    .filter((line) => line.startsWith('✖ ') && !line.includes('failing tests'))
    .map((line) => line.slice(2).replace(/ \([\d.]+ms\)$/, ''));
  const isPassed = (counts.tests ?? 0) > 0 && counts.fail === 0;
  return {
    isPassed,
    summary: isPassed
      ? `${counts.pass} of ${counts.tests} end-to-end tests pass.`
      : `${counts.fail ?? '?'} of ${counts.tests ?? 0} end-to-end tests fail: ${[...new Set(failedTests)].join(', ') || 'no test ran'}.`,
  };
}

function buildReport({
  scenario,
  results,
  violations,
  endToEnd,
  commit,
}: {
  scenario: ReviewScenario;
  results: CaseResult[];
  violations: AccessibilityViolation[];
  endToEnd: EndToEndResult;
  commit: string;
}): string {
  const failedCases = results.filter((result) => result.error);
  const isPassed = failedCases.length === 0 && violations.length === 0 && endToEnd.isPassed;
  const verdict = [
    failedCases.length === 0 ? `all ${results.length} cases pass` : `${failedCases.length} of ${results.length} cases fail`,
    violations.length === 0 ? 'no accessibility violation' : countViolations(violations.length, 'accessibility violation'),
    endToEnd.isPassed ? 'the end-to-end suite passes' : 'the end-to-end suite fails',
  ].join(', ');
  const firstScreenshots = results
    .flatMap((result) => result.screenshots.map((fileName) => ({ fileName, caseName: result.name })))
    .slice(0, VISIBLE_SCREENSHOT_COUNT);
  const accessibilityVerdict =
    violations.length === 0
      ? `✅ axe-core finds no WCAG 2.2 AA violation in ${scenario.accessibility.label}.`
      : `❌ axe-core finds ${countViolations(violations.length, 'WCAG 2.2 AA violation')} in ${scenario.accessibility.label}.`;
  const language: Language = scenario.launch?.language ?? 'en';
  return [
    `## Functional review: ${scenario.title}`,
    '',
    `${isPassed ? '✅' : '❌'} ${capitalize(verdict)}.`,
    '',
    ...firstScreenshots.map(({ fileName, caseName }) => `![${caseName}](${SCREENSHOTS_DIRECTORY}/${fileName}?raw=true)`),
    '',
    '### Functional tests of the issue',
    '',
    '| Case | Result |',
    '| --- | --- |',
    ...results.filter((result) => result.isIssueTest || result.error).map((result) => `| ${result.name} | ${formatResult(result)} |`),
    '',
    '### Accessibility',
    '',
    accessibilityVerdict,
    '',
    '### End-to-end suite',
    '',
    `${endToEnd.isPassed ? '✅' : '❌'} ${endToEnd.summary}`,
    '',
    '### Found while looking',
    '',
    ...(scenario.notes.length > 0 ? scenario.notes.map((note) => `- ${note}`) : ['- Nothing.']),
    '',
    '<details>',
    '<summary><h3>Environment and setup</h3></summary>',
    '',
    '| | |',
    '| --- | --- |',
    `| devaim commit | \`${commit}\` |`,
    `| macOS | ${execFileSync('sw_vers', ['-productVersion'], { encoding: 'utf8' }).trim()} (${os.arch()}) |`,
    `| App language | ${language === 'fr' ? 'French' : 'English'} |`,
    '| Data | Demo repository, fake `gh`, `gcloud` and `opencode`, local fakes of Trello, Confluence, Figma and OpenRouter |',
    '| Home folder | Temporary, so no real account or config is read |',
    '',
    ...scenario.setup.map((line) => `- ${line}`),
    '- The cases run in order in the same app, so a case can depend on the ones before it.',
    '',
    '</details>',
    '',
    '<details>',
    '<summary><h3>All test cases</h3></summary>',
    '',
    '| # | Case | Steps | Expected | Result | Screenshots |',
    '| --- | --- | --- | --- | --- | --- |',
    ...results.map(
      (result, index) =>
        `| ${index + 1} | ${result.name} | ${result.steps} | ${result.expected} | ${formatResult(result)} | ${result.screenshots
          .map((fileName) => `[${fileName}](${SCREENSHOTS_DIRECTORY}/${fileName}?raw=true)`)
          .join('<br>')} |`,
    ),
    '',
    '</details>',
    '',
    '<details>',
    '<summary><h3>Accessibility report</h3></summary>',
    '',
    accessibilityVerdict,
    '',
    ...violations.flatMap((violation) => [
      `- **${violation.id}** (${violation.impact ?? 'unknown impact'}): ${violation.help}, ${violation.nodes.length} elements.`,
      ...violation.nodes.map(
        (node) => `  - \`${node.target.join(' ')}\`: ${(node.failureSummary ?? '').split('\n').slice(1).join(' ').trim()}`,
      ),
    ]),
    '',
    '</details>',
    '',
  ].join('\n');
}

function formatResult(result: CaseResult): string {
  return result.error ? `❌ ${result.error.replaceAll('|', '\\|')}` : '✅';
}

function countViolations(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

function capitalize(sentence: string): string {
  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
}

function describeCommit(): string {
  const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT_DIRECTORY, encoding: 'utf8' }).trim();
  const hasChanges =
    execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], { cwd: ROOT_DIRECTORY, encoding: 'utf8' }).trim() !== '';
  return hasChanges ? `${commit}-with-uncommitted-changes` : commit;
}

function ensureReviewsBranch(repo: string): void {
  if (runGh(['api', `repos/${repo}/branches/${REVIEWS_BRANCH}`, '--jq', '.name'], { returnsEmptyOnError: true })) return;
  const mainSha = runGh(['api', `repos/${repo}/git/ref/heads/main`, '--jq', '.object.sha']);
  runGh(['api', '-X', 'POST', `repos/${repo}/git/refs`, '-f', `ref=refs/heads/${REVIEWS_BRANCH}`, '-f', `sha=${mainSha}`, '--silent']);
}

function runGh(args: string[], { returnsEmptyOnError = false }: { returnsEmptyOnError?: boolean } = {}): string {
  try {
    return execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch (error) {
    if (returnsEmptyOnError) return '';
    throw error;
  }
}
