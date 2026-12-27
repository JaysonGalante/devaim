import type {
  BranchesOnGithub,
  FoundPullRequests,
  LastPullRequestGateway,
  ProjectPullRequestGateway,
} from '#main/git/application/fetch-pull-requests.ts';
import { CommandTooSlowError } from '#main/shared/infrastructure/run-command.ts';
import type { BranchPullRequest, CheckState, PullRequest } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { isSignedOut, runGhJson } from './github-cli.ts';

// What a read asks GitHub for: how many pull requests of each branch, and whether those that the user has open come too. GitHub
// counts what it could answer: 7 points of the 5,000 an hour for the first one, and 1 for the second one, for 10 branches. The
// second one misses an open pull request behind 5 newer ones of the same branch name, those of the forks included.
const EVERY_PULL_REQUEST = { limit: 30, hasMine: true };
const LAST_PULL_REQUESTS = { limit: 5, hasMine: false };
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

interface Extent {
  limit: number;
  hasMine: boolean;
}

interface GithubAnswer {
  data: {
    repository: GithubRepository & { parent: GithubRepository | null };
    // Missing when it was not asked for.
    viewer?: { pullRequests: PullRequestList<GithubPullRequest & { repository: { nameWithOwner: string } }> };
  };
}

// Reads the pull requests of the branches of a project with the GitHub CLI. query is project-pull-requests.graphql.
export function createGithubPullRequests({
  query,
  timeoutMs = ANSWER_TIMEOUT_MS,
}: {
  query: string;
  timeoutMs?: number;
}): ProjectPullRequestGateway & LastPullRequestGateway {
  async function ask(
    { repo, headRepos, branches }: BranchesOnGithub,
    { limit, hasMine, hasChecks }: Extent & { hasChecks: boolean },
  ): Promise<FoundPullRequests> {
    const [owner = '', name = ''] = repo.split('/');
    const named = Object.fromEntries(branches.map((branch, index) => [`branch${index}`, branch]));
    const texts = Object.entries({ query, owner, name, ...named }).flatMap(([field, value]) => ['-f', `${field}=${value}`]);
    const values = Object.entries({ limit, hasMine, hasChecks }).flatMap(([field, value]) => ['-F', `${field}=${value}`]);
    const args = ['api', 'graphql', ...texts, ...values];
    return findPullRequests(await runGhJson<GithubAnswer>(args, { timeoutMs }), { headRepos, count: branches.length });
  }

  async function askForChecks(branches: BranchesOnGithub, extent: Extent): Promise<FoundPullRequests> {
    try {
      return await ask(branches, { ...extent, hasChecks: true });
    } catch (error) {
      if (isSignedOut(error)) throw new UserFacingError('errors.github.signedOut');
      if (error instanceof CommandTooSlowError) throw new UserFacingError('errors.github.tooSlow', { seconds: timeoutMs / 1000 });
      // A token can read the pull requests and not their checks.
      if (error instanceof Error && error.message.includes(REFUSED_FIELD_ERROR)) return ask(branches, { ...extent, hasChecks: false });
      throw error;
    }
  }

  function askInParts({ branches, ...repos }: BranchesOnGithub, extent: Extent): Promise<FoundPullRequests[]> {
    return Promise.all(splitBranches(branches).map((part) => askForChecks({ ...repos, branches: part }, extent)));
  }

  return {
    async findPullRequests(branches) {
      const answers = await askInParts(branches, EVERY_PULL_REQUEST);
      return { ofBranches: answers.flatMap(({ ofBranches }) => ofBranches), mine: answers[0]?.mine ?? [] };
    },
    async findLastPullRequests(branches) {
      return (await askInParts(branches, LAST_PULL_REQUESTS)).flatMap(({ ofBranches }) => ofBranches);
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
    mine: toNewestFirst((viewer?.pullRequests.nodes ?? []).filter((pullRequest) => bases.has(pullRequest.repository.nameWithOwner))),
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
