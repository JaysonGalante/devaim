import type { BranchOnGithub, BranchPullRequestGateway } from '#main/git/application/fetch-pull-requests.ts';
import { CommandTooSlowError } from '#main/shared/infrastructure/run-command.ts';
import type { BranchPullRequest, CheckState, PullRequest } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { isSignedOut, runGhJson } from './github-cli.ts';

const MAX_PULL_REQUESTS = 30;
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

interface GithubPullRequests {
  pullRequests: { nodes: GithubPullRequest[] };
}

interface GithubAnswer {
  data: { repository: GithubPullRequests & { nameWithOwner: string; parent: GithubPullRequests | null } };
}

// Reads the pull requests of a branch with the GitHub CLI. query is branch-pull-requests.graphql.
export function createGithubPullRequests({
  query,
  timeoutMs = ANSWER_TIMEOUT_MS,
}: {
  query: string;
  timeoutMs?: number;
}): BranchPullRequestGateway {
  async function ask({ repo, headRepos, branch }: BranchOnGithub, { hasChecks }: { hasChecks: boolean }): Promise<BranchPullRequest[]> {
    const [owner = '', name = ''] = repo.split('/');
    const texts = Object.entries({ query, owner, name, branch }).flatMap(([field, value]) => ['-f', `${field}=${value}`]);
    const args = ['api', 'graphql', ...texts, '-F', `limit=${MAX_PULL_REQUESTS}`, '-F', `hasChecks=${hasChecks}`];
    return listPullRequests(await runGhJson<GithubAnswer>(args, { timeoutMs }), headRepos);
  }

  return {
    async listBranchPullRequests(branch) {
      try {
        return await ask(branch, { hasChecks: true });
      } catch (error) {
        if (isSignedOut(error)) throw new UserFacingError('errors.github.signedOut');
        if (error instanceof CommandTooSlowError) throw new UserFacingError('errors.github.tooSlow', { seconds: timeoutMs / 1000 });
        // A token can read the pull requests and not their checks.
        if (error instanceof Error && error.message.includes(REFUSED_FIELD_ERROR)) return ask(branch, { hasChecks: false });
        throw error;
      }
    },
  };
}

// Those whose branch is on one of these repositories. GitHub gives the name that the repository has now, which can differ from
// the one of its remote.
function listPullRequests({ data: { repository } }: GithubAnswer, headRepos: readonly string[]): BranchPullRequest[] {
  const heads = new Set([repository.nameWithOwner, ...headRepos].map((name) => name.toLowerCase()));
  return [...repository.pullRequests.nodes, ...(repository.parent?.pullRequests.nodes ?? [])]
    .filter(({ headRepository }) => headRepository && heads.has(headRepository.nameWithOwner.toLowerCase()))
    .sort((one, other) => Date.parse(other.createdAt) - Date.parse(one.createdAt))
    .map(toBranchPullRequest);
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
