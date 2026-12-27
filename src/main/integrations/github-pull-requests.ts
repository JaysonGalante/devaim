import type { BranchesOnGithub, FoundPullRequests, ProjectPullRequestGateway } from '#main/git/application/fetch-pull-requests.ts';
import { CommandTooSlowError } from '#main/shared/infrastructure/run-command.ts';
import type { BranchPullRequest, CheckState, PullRequest } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { isSignedOut, runGhJson } from './github-cli.ts';

const MAX_PULL_REQUESTS = 30;
// How many branches the query takes.
const MAX_BRANCHES = 10;
// A read that hangs, such as after the computer slept, must not hold the next ones.
const ANSWER_TIMEOUT_MS = 30_000;
const REFUSED_FIELD_ERROR = 'Resource not accessible by';
const STATES = { OPEN: 'open', MERGED: 'merged', CLOSED: 'closed' } as const;
const CHECK_STATES: Record<GithubCheckState, CheckState> = {
  SUCCESS: 'passed',
  FAILURE: 'failed',
  ERROR: 'failed',
  PENDING: 'running',
  EXPECTED: 'running',
};

type GithubCheckState = 'SUCCESS' | 'FAILURE' | 'ERROR' | 'PENDING' | 'EXPECTED';

interface GithubPullRequest extends PullRequest {
  state: keyof typeof STATES;
  headRefOid: string;
  createdAt: string;
  closedAt: string | null;
  // Null once the fork is deleted.
  headRepository: { nameWithOwner: string } | null;
  latestOpinionatedReviews: { nodes: Array<{ state: string }> };
  // Null without any check, and missing when it was not asked for.
  statusCheckRollup?: { state: GithubCheckState } | null;
}

interface PullRequestList<PullRequest> {
  nodes: PullRequest[];
}

// A repository, with the pull requests of each branch under branch0, branch1 and so on.
type GithubRepository = { nameWithOwner: string } & Record<`branch${number}`, PullRequestList<GithubPullRequest>>;

interface GithubAnswer {
  data: {
    repository: GithubRepository & { parent: GithubRepository | null };
    viewer: { pullRequests: PullRequestList<GithubPullRequest & { repository: { nameWithOwner: string } }> };
  };
}

// Reads the pull requests of the branches of a project with the GitHub CLI. query is project-pull-requests.graphql.
export function createGithubPullRequests({
  query,
  timeoutMs = ANSWER_TIMEOUT_MS,
}: {
  query: string;
  timeoutMs?: number;
}): ProjectPullRequestGateway {
  async function ask({ repo, headRepos, branches }: BranchesOnGithub, { hasChecks }: { hasChecks: boolean }): Promise<FoundPullRequests> {
    const [owner = '', name = ''] = repo.split('/');
    const named = Object.fromEntries(branches.map((branch, index) => [`branch${index}`, branch]));
    const texts = Object.entries({ query, owner, name, ...named }).flatMap(([field, value]) => ['-f', `${field}=${value}`]);
    const args = ['api', 'graphql', ...texts, '-F', `limit=${MAX_PULL_REQUESTS}`, '-F', `hasChecks=${hasChecks}`];
    return findPullRequests(await runGhJson<GithubAnswer>(args, { timeoutMs }), { headRepos, count: branches.length });
  }

  async function askForChecks(branches: BranchesOnGithub): Promise<FoundPullRequests> {
    try {
      return await ask(branches, { hasChecks: true });
    } catch (error) {
      if (isSignedOut(error)) throw new UserFacingError('errors.github.signedOut');
      if (error instanceof CommandTooSlowError) throw new UserFacingError('errors.github.tooSlow', { seconds: timeoutMs / 1000 });
      // A token can read the pull requests and not their checks.
      if (error instanceof Error && error.message.includes(REFUSED_FIELD_ERROR)) return ask(branches, { hasChecks: false });
      throw error;
    }
  }

  return {
    async findPullRequests({ branches, ...repos }) {
      const answers = await Promise.all(splitBranches(branches).map((part) => askForChecks({ ...repos, branches: part })));
      return { ofBranches: answers.flatMap(({ ofBranches }) => ofBranches), mine: answers[0]?.mine ?? [] };
    },
  };
}

function splitBranches(branches: readonly string[]): string[][] {
  const partCount = Math.ceil(branches.length / MAX_BRANCHES);
  return Array.from({ length: partCount }, (_, index) => branches.slice(index * MAX_BRANCHES, (index + 1) * MAX_BRANCHES));
}

// Those of the repository, or of the one it is a fork of, whose branch is on one of headRepos. GitHub gives the name that a
// repository has now, which can differ from the one of its remote.
function findPullRequests(
  { data: { repository, viewer } }: GithubAnswer,
  { headRepos, count }: { headRepos: readonly string[]; count: number },
): FoundPullRequests {
  const repositories = [repository, ...(repository.parent ? [repository.parent] : [])];
  const bases = new Set(repositories.map(({ nameWithOwner }) => nameWithOwner));
  const heads = new Set([repository.nameWithOwner, ...headRepos].map((name) => name.toLowerCase()));
  const isOnHead = ({ headRepository }: GithubPullRequest) => headRepository && heads.has(headRepository.nameWithOwner.toLowerCase());
  const ofBranch = (index: number) => repositories.flatMap((candidate) => candidate[`branch${index}`]?.nodes ?? []);
  const toNewestFirst = (pullRequests: GithubPullRequest[]) =>
    pullRequests
      .filter(isOnHead)
      .sort((one, other) => Date.parse(other.createdAt) - Date.parse(one.createdAt))
      .map(toBranchPullRequest);
  return {
    ofBranches: toNewestFirst(Array.from({ length: count }, (_, index) => ofBranch(index)).flat()),
    mine: toNewestFirst(viewer.pullRequests.nodes.filter((pullRequest) => bases.has(pullRequest.repository.nameWithOwner))),
  };
}

function toBranchPullRequest(answer: GithubPullRequest): BranchPullRequest {
  const { number, title, headRefName, baseRefName, url, isDraft } = answer;
  return {
    ...{ number, title, headRefName, baseRefName, url, isDraft },
    reviewDecision: answer.reviewDecision || findReviewDecision(answer.latestOpinionatedReviews.nodes),
    state: STATES[answer.state],
    checks: answer.statusCheckRollup ? CHECK_STATES[answer.statusCheckRollup.state] : null,
    headHash: answer.headRefOid,
    closedAt: answer.closedAt,
  };
}

function findReviewDecision(reviews: ReadonlyArray<{ state: string }>): PullRequest['reviewDecision'] {
  const hasReview = (state: string) => reviews.some((review) => review.state === state);
  if (hasReview('CHANGES_REQUESTED')) return 'CHANGES_REQUESTED';
  return hasReview('APPROVED') ? 'APPROVED' : null;
}
