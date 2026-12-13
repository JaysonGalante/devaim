import type { PullRequest } from '../../shared/contract/git.ts';
import type { AssignedItem, Issue } from '../../shared/contract/issues.ts';
import { runCommand } from '../shared/infrastructure/run-command.ts';
import { isCommandInstalled } from '../shared/infrastructure/system.ts';

const GITHUB_REMOTE = /github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?$/;
const ISSUE_FIELDS = 'number,title,body,url,labels,comments';
const SEARCH_FIELDS = 'number,title,url,repository,updatedAt';
const PULL_REQUEST_FIELDS = 'number,title,headRefName,baseRefName,url,isDraft,reviewDecision';
const MAX_PULL_REQUESTS = 100;

interface GithubIssue {
  number: number;
  title: string;
  body: string;
  url: string;
  labels: Array<{ name: string }>;
  comments: Array<{ author: { login: string } | null; createdAt: string; body: string }>;
}

interface GithubSearchResult {
  number: number;
  title: string;
  url: string;
  repository: { nameWithOwner: string };
  updatedAt: string;
}

export function createGithubCli() {
  return {
    isInstalled: () => isCommandInstalled('gh'),

    async fetchRepoName(repoPath: string): Promise<string | null> {
      try {
        const remoteUrl = (await runCommand('git', ['remote', 'get-url', 'origin'], { cwd: repoPath })).trim();
        return remoteUrl.match(GITHUB_REMOTE)?.[1] ?? null;
      } catch {
        return null;
      }
    },

    async fetchIssue(repo: string, number: number): Promise<Issue> {
      const issue = await runGhJson<GithubIssue>(['issue', 'view', String(number), '--repo', repo, '--json', ISSUE_FIELDS]);
      return {
        source: 'github',
        key: `${repo}#${issue.number}`,
        number: issue.number,
        title: issue.title,
        url: issue.url,
        labels: issue.labels.map((label) => label.name),
        body: issue.body,
        comments: issue.comments.map((comment) => ({
          author: comment.author?.login ?? 'unknown',
          createdAt: comment.createdAt,
          body: comment.body,
        })),
      };
    },

    async searchAssignedIssues(limit: number): Promise<AssignedItem[]> {
      const issues = await runGhJson<GithubSearchResult[]>([
        'search',
        'issues',
        '--assignee=@me',
        '--state=open',
        '--sort=updated',
        '--limit',
        String(limit),
        '--json',
        SEARCH_FIELDS,
      ]);
      return issues.map((issue) => ({
        reference: issue.url,
        title: issue.title,
        context: `${issue.repository.nameWithOwner} #${issue.number}`,
        updatedAt: issue.updatedAt,
      }));
    },

    listMyOpenPullRequests(repo: string): Promise<PullRequest[]> {
      return runGhJson<PullRequest[]>([
        'pr',
        'list',
        '--repo',
        repo,
        '--author',
        '@me',
        '--state',
        'open',
        '--limit',
        String(MAX_PULL_REQUESTS),
        '--json',
        PULL_REQUEST_FIELDS,
      ]);
    },

    async fetchLogin(): Promise<string | null> {
      try {
        return (await runCommand('gh', ['api', 'user', '--jq', '.login'])).trim();
      } catch {
        return null;
      }
    },
  };
}

async function runGhJson<Result>(args: string[]): Promise<Result> {
  return JSON.parse(await runCommand('gh', args)) as Result;
}
