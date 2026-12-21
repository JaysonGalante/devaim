import { UnreachableCaseError } from '#shared/errors.ts';

// The Release field of the board: the version each issue shipped in. The Board and Publish release workflows keep it up
// to date: an issue closed as completed waits in "Not released yet", then moves to the version that ships it.

export const NOT_RELEASED = 'Not released yet';
const RELEASED_COLOR = 'GREEN';
const VERSION = /^(\d+)\.(\d+)\.(\d+)$/;
// GitHub allows at most 50 options in a single-select field.
const MAX_OPTIONS = 50;
// GitHub closes an issue 1 to 3 seconds after the commit that closes it (17 of the 18 issues closed by a pull request,
// measured on 2026-12-21). An issue closed by the released commit itself ships with it.
const CLOSING_DELAY_MS = 30_000;

export type IssueState = 'OPEN' | 'CLOSED';
export type IssueStateReason = 'COMPLETED' | 'NOT_PLANNED' | 'DUPLICATE' | 'REOPENED' | null;

export interface ReleaseOption {
  id?: string;
  name: string;
  color: string;
  description: string;
}

export interface ReleaseField {
  id: string;
  options: ReleaseOption[];
}

export interface BoardIssue {
  itemId: string;
  number: number;
  state: IssueState;
  stateReason: IssueStateReason;
  closedAt: string | null;
  release: string | null;
}

// A published release: the version of its tag, and the date of the commit it ships.
export interface PublishedRelease {
  tag: string;
  releasedAt: string;
}

export interface ReleaseDates {
  releasedAt: string;
  previousReleasedAt: string | null;
}

export interface BoardApi {
  fetchReleaseField(): Promise<ReleaseField>;
  replaceReleaseOptions(fieldId: string, options: ReleaseOption[]): Promise<ReleaseOption[]>;
  listIssues(): Promise<BoardIssue[]>;
  // The issue as the board holds it, or null when it is not on the board.
  findIssue(number: number): Promise<BoardIssue | null>;
  setRelease(itemId: string, fieldId: string, optionId: string): Promise<void>;
  clearRelease(itemId: string, fieldId: string): Promise<void>;
  listReleases(): Promise<PublishedRelease[]>;
}

export type IssueReleaseChange = 'set' | 'cleared' | 'unchanged' | 'not-on-board';

export interface BoardReport {
  text: string;
  isWarning: boolean;
}

// The options with the version added before the first lower version, so newest first after "Not released yet", or null
// when the version is already there. The other options keep their ID, so the issues keep their release.
export function addReleaseOption(options: ReleaseOption[], version: string, releasedAt: string): ReleaseOption[] | null {
  if (options.some(({ name }) => name === version)) return null;
  if (options.length >= MAX_OPTIONS) {
    throw new Error(
      `The Release field has ${String(MAX_OPTIONS)} options, the most GitHub allows. Delete the oldest versions in the settings of the board: their issues lose their release.`,
    );
  }
  const option: ReleaseOption = { name: version, color: RELEASED_COLOR, description: `Released on ${releasedAt.slice(0, 10)}` };
  const newVersion = parseVersion(version);
  const lower = options.findIndex(({ name }) => {
    const parts = parseVersion(name);
    return parts !== null && newVersion !== null && compareVersions(parts, newVersion) < 0;
  });
  const position = lower === -1 ? options.length : lower;
  return [...options.slice(0, position), option, ...options.slice(position)];
}

// The issues a release ships: closed as completed since the previous release and before its commit, either waiting in
// "Not released yet" or with no release, as when the Board workflow missed the closing. One left behind by a failed run
// stays as it is, for a manual run of its own version.
export function findReleasedIssues(issues: BoardIssue[], { releasedAt, previousReleasedAt }: ReleaseDates): BoardIssue[] {
  return issues.filter(
    (issue) =>
      isCompleted(issue) &&
      (issue.release === NOT_RELEASED || issue.release === null) &&
      shipsWith(issue.closedAt, releasedAt) &&
      (previousReleasedAt === null || !shipsWith(issue.closedAt, previousReleasedAt)),
  );
}

// What the release of an issue becomes after it closes or reopens. An issue closed as completed before the last release
// keeps its release: that release run gave it one, or will on a manual run.
export function decideIssueRelease(issue: BoardIssue, lastReleasedAt: string | null): 'set' | 'clear' | 'keep' {
  if (!isCompleted(issue)) return issue.release === null ? 'keep' : 'clear';
  if (lastReleasedAt !== null && shipsWith(issue.closedAt, lastReleasedAt)) return 'keep';
  return issue.release === NOT_RELEASED ? 'keep' : 'set';
}

// The date of the release of a version, and of the release before it, from the published releases.
export function findReleaseDates(releases: PublishedRelease[], version: string): ReleaseDates {
  const sorted = sortByVersion(releases);
  const index = sorted.findIndex(({ tag }) => tag === `v${version}`);
  if (index === -1) throw new Error(`GitHub has no published release v${version}.`);
  return { releasedAt: sorted[index]!.releasedAt, previousReleasedAt: sorted[index - 1]?.releasedAt ?? null };
}

export function findLastReleasedAt(releases: PublishedRelease[]): string | null {
  return sortByVersion(releases).at(-1)?.releasedAt ?? null;
}

export async function markReleasedIssues(api: BoardApi, version: string): Promise<{ isOptionAdded: boolean; moved: number[] }> {
  const dates = findReleaseDates(await api.listReleases(), version);
  const field = await api.fetchReleaseField();
  const options = addReleaseOption(field.options, version, dates.releasedAt);
  const savedOptions = options ? await api.replaceReleaseOptions(field.id, options) : field.options;
  const optionId = savedOptions.find(({ name }) => name === version)?.id;
  if (!optionId) throw new Error(`The Release field has no option ${version} after the update.`);
  const released = findReleasedIssues(await api.listIssues(), dates);
  for (const issue of released) await api.setRelease(issue.itemId, field.id, optionId);
  return { isOptionAdded: options !== null, moved: released.map(({ number }) => number) };
}

export async function updateIssueRelease(api: BoardApi, number: number): Promise<IssueReleaseChange> {
  const issue = await api.findIssue(number);
  if (!issue) return 'not-on-board';
  const decision = decideIssueRelease(issue, findLastReleasedAt(await api.listReleases()));
  if (decision === 'keep') return 'unchanged';
  const field = await api.fetchReleaseField();
  if (decision === 'clear') {
    await api.clearRelease(issue.itemId, field.id);
    return 'cleared';
  }
  const optionId = field.options.find(({ name }) => name === NOT_RELEASED)?.id;
  if (!optionId) throw new Error(`The Release field has no option "${NOT_RELEASED}".`);
  await api.setRelease(issue.itemId, field.id, optionId);
  return 'set';
}

// Runs `release <version>` or `issue <number>`. It never throws: a failure becomes a warning, so the run stays green.
export async function runBoardCommand(
  [command, value]: string[],
  { token, createApi }: { token: string | undefined; createApi: (token: string) => BoardApi },
): Promise<BoardReport> {
  const isRelease = command === 'release' && value !== undefined && parseVersion(value) !== null;
  const isIssue = command === 'issue' && value !== undefined && /^[1-9]\d*$/.test(value);
  if (!isRelease && !isIssue) {
    return {
      text: `Unknown command "${[command, value].join(' ').trim()}". Use "release <version>" or "issue <number>".`,
      isWarning: true,
    };
  }
  const rerun = `Run the Board workflow by hand with the ${isRelease ? 'version' : 'issue'} ${value}.`;
  if (!token) return { text: `BOARD_TOKEN is not set, so the board was not updated. Add the secret, then: ${rerun}`, isWarning: true };
  try {
    const api = createApi(token);
    if (isRelease) return { text: describeRelease(value, await markReleasedIssues(api, value)), isWarning: false };
    const number = Number(value);
    return { text: describeIssueChange(number, await updateIssueRelease(api, number)), isWarning: false };
  } catch (error) {
    const message = (error instanceof Error ? error.message : String(error)).replace(/\s+/g, ' ').trim();
    return { text: `The board was not updated: ${message.replace(/\.?$/, '.')} ${rerun}`, isWarning: true };
  }
}

// The report as a warning command of GitHub Actions, which needs %, CR and LF escaped.
export function formatWorkflowWarning(text: string): string {
  return `::warning title=Board not updated::${text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')}`;
}

function describeRelease(version: string, { isOptionAdded, moved }: { isOptionAdded: boolean; moved: number[] }): string {
  const option = isOptionAdded
    ? `Added the option ${version} to the Release field.`
    : `The Release field already had the option ${version}.`;
  const issues =
    moved.length === 0
      ? 'No issue to move.'
      : `Moved ${String(moved.length)} issues to ${version}: ${moved.map((number) => `#${String(number)}`).join(', ')}.`;
  return `${option} ${issues}`;
}

function describeIssueChange(number: number, change: IssueReleaseChange): string {
  const issue = `#${String(number)}`;
  switch (change) {
    case 'set':
      return `${issue}: its release is now "${NOT_RELEASED}".`;
    case 'cleared':
      return `${issue}: its release is cleared.`;
    case 'unchanged':
      return `${issue}: its release stays as it is.`;
    case 'not-on-board':
      return `${issue} is not on the board: nothing to do.`;
    default:
      throw new UnreachableCaseError(change);
  }
}

function isCompleted({ state, stateReason }: BoardIssue): boolean {
  return state === 'CLOSED' && stateReason === 'COMPLETED';
}

// Whether an issue closed at that time ships with the commit of that time: before it, or closed by it.
function shipsWith(closedAt: string | null, releasedAt: string): boolean {
  return closedAt !== null && Date.parse(closedAt) <= Date.parse(releasedAt) + CLOSING_DELAY_MS;
}

function parseVersion(text: string): number[] | null {
  return VERSION.exec(text)?.slice(1).map(Number) ?? null;
}

function compareVersions(a: number[], b: number[]): number {
  return a[0]! - b[0]! || a[1]! - b[1]! || a[2]! - b[2]!;
}

function sortByVersion(releases: PublishedRelease[]): PublishedRelease[] {
  return releases
    .flatMap((release) => {
      const parts = release.tag.startsWith('v') ? parseVersion(release.tag.slice(1)) : null;
      return parts ? [{ release, parts }] : [];
    })
    .sort((a, b) => compareVersions(a.parts, b.parts))
    .map(({ release }) => release);
}
