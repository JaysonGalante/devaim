import fs from 'node:fs';
import path from 'node:path';
import { runCommand } from '#main/shared/infrastructure/run-command.ts';
import { isCommandInstalled } from '#main/shared/infrastructure/system.ts';
import type { DownloadedAsset, LatestReleaseAnswer } from '#main/updates/application/ports.ts';
import type { AssignedItem, Issue, PullRequest } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';

const GITHUB_REMOTE = /github\.com(?::\d+)?[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i;

export function parseGithubRemoteRepo(remoteUrl: string): string | null {
  return remoteUrl.trim().match(GITHUB_REMOTE)?.[1] ?? null;
}
const ISSUE_FIELDS = 'number,title,body,url,labels,comments';
const SEARCH_FIELDS = 'number,title,url,repository,updatedAt';
const PULL_REQUEST_FIELDS = 'number,title,headRefName,baseRefName,url,isDraft,reviewDecision';
const MAX_PULL_REQUESTS = 100;
const EXECUTABLE_MODE = '100755';
const SYMBOLIC_LINK_MODE = '120000';
const SIGNED_OUT_HINT = 'gh auth login';
const NOT_FOUND_ERROR = '(HTTP 404)';

interface GithubIssue {
  number: number;
  title: string;
  body: string;
  url: string;
  labels: Array<{ name: string }>;
  comments: Array<{ author: { login: string } | null; createdAt: string; body: string }>;
}

interface GithubTree {
  tree: Array<{ path: string; mode: string; type: 'blob' | 'tree' | 'commit'; sha: string }>;
  truncated: boolean;
}

interface GithubBlob {
  content: string;
}

interface GithubRelease {
  tag_name: string;
  body: string | null;
  html_url: string;
  assets: Array<{ name: string; size: number }>;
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
        return parseGithubRemoteRepo(remoteUrl);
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

    async fetchFolderCommit({ repo, ref, folder }: { repo: string; ref: string; folder: string }): Promise<string> {
      const query = new URLSearchParams({ ...(ref && { sha: ref }), path: folder, per_page: '1' });
      const commit = (await runCommand('gh', ['api', `repos/${repo}/commits?${query}`, '--jq', '.[0].sha // ""'])).trim();
      if (!commit) throw new UserFacingError('errors.github.folderMissing', { folder, repo });
      return commit;
    },

    downloadFolder: downloadGithubFolder,

    async fetchLatestRelease(repo: string): Promise<LatestReleaseAnswer> {
      try {
        const release = await runGhJson<GithubRelease>(['api', `repos/${repo}/releases/latest`]);
        return {
          status: 'found',
          release: {
            tag: release.tag_name,
            version: release.tag_name.replace(/^v/, ''),
            notes: release.body ?? '',
            url: release.html_url,
            assets: release.assets.map(({ name, size }) => ({ name, size })),
          },
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : '';
        if (message.includes(SIGNED_OUT_HINT)) return { status: 'signed-out' };
        if (message.includes(NOT_FOUND_ERROR)) return { status: 'no-access' };
        throw error;
      }
    },

    async downloadReleaseAsset({
      repo,
      tag,
      assetName,
      directory,
    }: {
      repo: string;
      tag: string;
      assetName: string;
      directory: string;
    }): Promise<DownloadedAsset> {
      await runCommand('gh', ['release', 'download', tag, '--repo', repo, '--pattern', assetName, '--dir', directory, '--clobber']);
      const filePath = path.join(directory, assetName);
      return { filePath, size: fs.statSync(filePath).size };
    },
  };
}

async function downloadGithubFolder({
  repo,
  commit,
  folder,
  directory,
}: {
  repo: string;
  commit: string;
  folder: string;
  directory: string;
}): Promise<void> {
  const tree = await runGhJson<GithubTree>(['api', `repos/${repo}/git/trees/${commit}:${encodePath(folder)}?recursive=1`]);
  if (tree.truncated) throw new UserFacingError('errors.github.tooManyFiles', { folder, repo });
  for (const entry of tree.tree) {
    const target = path.resolve(directory, entry.path);
    if (!target.startsWith(`${path.resolve(directory)}${path.sep}`)) throw new Error(`${entry.path} is outside the skill folder.`);
    if (entry.type === 'tree') {
      fs.mkdirSync(target, { recursive: true });
    } else if (entry.type === 'blob' && entry.mode !== SYMBOLIC_LINK_MODE) {
      const blob = await runGhJson<GithubBlob>(['api', `repos/${repo}/git/blobs/${entry.sha}`]);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, Buffer.from(blob.content, 'base64'), { mode: entry.mode === EXECUTABLE_MODE ? 0o755 : 0o644 });
    } else {
      throw new UserFacingError('errors.github.unsupportedEntry', {
        path: entry.path,
      });
    }
  }
}

function encodePath(folder: string): string {
  return folder.split('/').map(encodeURIComponent).join('/');
}

async function runGhJson<Result>(args: string[]): Promise<Result> {
  return JSON.parse(await runCommand('gh', args)) as Result;
}
