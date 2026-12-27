import fs from 'node:fs';
import path from 'node:path';
import type { DownloadedImage } from '#main/issues/application/ports.ts';
import { type CommandOptions, runCommand } from '#main/shared/infrastructure/run-command.ts';
import { isCommandInstalled } from '#main/shared/infrastructure/system.ts';
import type { DownloadedAsset, LatestReleaseAnswer } from '#main/updates/application/ports.ts';
import type { AssignedItem, Issue, IssueFacts, IssueRelations, PullRequest, RelatedIssue, RelatedIssueList } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';

const GITHUB_REMOTE = /github\.com(?::\d+)?[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i;
const UNKNOWN_JSON_FIELD = /^Unknown JSON field: [^\n]*\nAvailable fields:\n([\s\S]+)$/m;

export function parseGithubRemoteRepo(remoteUrl: string): string | null {
  return remoteUrl.trim().match(GITHUB_REMOTE)?.[1] ?? null;
}

// The fields that a gh too old for one of ours lists when it refuses it; null when the error is about something else.
export function parseKnownJsonFields(errorMessage: string): Set<string> | null {
  const list = UNKNOWN_JSON_FIELD.exec(errorMessage)?.[1];
  if (!list) return null;
  return new Set(
    list
      .split('\n')
      .map((field) => field.trim())
      .filter(Boolean),
  );
}

// The fields devaim asked for before it read the facts and the relations.
const BASIC_ISSUE_FIELDS = ['number', 'title', 'body', 'url', 'labels', 'comments'];
const RELATION_FIELDS = ['parent', 'subIssues', 'blockedBy', 'blocking'];
// gh 2.94 brought issueType and the relations, gh 2.73 the linked pull requests, and gh 2.20 already had
// stateReason: an older gh gets the fields it knows.
const ISSUE_FIELDS = [
  ...BASIC_ISSUE_FIELDS,
  'issueType',
  'state',
  'stateReason',
  'author',
  'assignees',
  'milestone',
  'createdAt',
  'updatedAt',
  'closedByPullRequestsReferences',
  ...RELATION_FIELDS,
];
const MAX_GH_ERROR_LENGTH = 200;
const SEARCH_FIELDS = 'number,title,url,repository,labels,updatedAt';
const PULL_REQUEST_FIELDS = 'number,title,headRefName,baseRefName,url,isDraft,reviewDecision';
const MAX_PULL_REQUESTS = 100;
const EXECUTABLE_MODE = '100755';
const SYMBOLIC_LINK_MODE = '120000';
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_IMAGE_REDIRECTS = 5;
const IMAGE_TIMEOUT_MS = 30_000;
// What gh says while it is signed out, and what GitHub says of a sign-in that expired.
const SIGNED_OUT_ERROR = /gh auth login|\(HTTP 401\)/;
const NOT_FOUND_ERROR = '(HTTP 404)';

interface GithubIssue {
  number: number;
  title: string;
  body: string;
  url: string;
  labels: Array<{ name: string }>;
  comments: Array<{ author: { login: string } | null; createdAt: string; body: string }>;
  issueType?: { name: string } | null;
  state?: 'OPEN' | 'CLOSED';
  stateReason?: string | null;
  author?: { login: string } | null;
  assignees?: Array<{ login: string }>;
  milestone?: { title: string } | null;
  createdAt?: string;
  updatedAt?: string;
  closedByPullRequestsReferences?: Array<{ number: number; url: string; repository: { name: string; owner: { login: string } } }>;
  parent?: GithubLinkedIssue | null;
  subIssues?: GithubLinkedIssues;
  blockedBy?: GithubLinkedIssues;
  blocking?: GithubLinkedIssues;
}

interface GithubLinkedIssue {
  number: number;
  title: string;
  state: 'OPEN' | 'CLOSED';
  url: string;
}

interface GithubLinkedIssues {
  nodes: GithubLinkedIssue[];
  totalCount: number;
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
  labels: Array<{ name: string }>;
  updatedAt: string;
}

export function createGithubCli({ fetchUrl = fetch }: { fetchUrl?: typeof fetch } = {}) {
  return {
    isInstalled: () => isCommandInstalled('gh'),

    // The gh token goes to github.com only, over HTTPS: devaim follows the redirects itself, so that the signed address
    // an image ends on gets no token. Each request has a time limit, as the project waits for its images. Anything but
    // an image is refused, so that a sign-in page never lands in issue-media.
    async downloadImage(url: string): Promise<DownloadedImage> {
      let target = new URL(url);
      let token: string | undefined;
      for (let redirects = 0; ; redirects += 1) {
        const headers: Record<string, string> = {};
        if (target.protocol === 'https:' && target.host === 'github.com') {
          token ??= await readGithubToken();
          headers.Authorization = `Bearer ${token}`;
        }
        const response = await fetchUrl(target, { headers, redirect: 'manual', signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS) });
        const location = REDIRECT_STATUSES.has(response.status) ? response.headers.get('location') : null;
        if (!location) return readImage(url, response);
        await response.body?.cancel();
        if (redirects === MAX_IMAGE_REDIRECTS) throw new Error(`GitHub redirected ${url} too many times.`);
        target = new URL(location, target);
      }
    },

    async fetchRepoName(repoPath: string): Promise<string | null> {
      try {
        const remoteUrl = (await runCommand('git', ['remote', 'get-url', 'origin'], { cwd: repoPath })).trim();
        return parseGithubRemoteRepo(remoteUrl);
      } catch {
        return null;
      }
    },

    // The repositories of every remote. A branch can be on a fork, which gh adds as a remote of its own.
    async listRemoteRepos(repoPath: string): Promise<string[]> {
      const remotes = await runCommand('git', ['remote', '--verbose'], { cwd: repoPath }).catch(() => '');
      const repos = remotes.split('\n').flatMap((line) => parseGithubRemoteRepo(line.split(/\s/)[1] ?? '') ?? []);
      return [...new Set(repos)];
    },

    async fetchIssue(repo: string, number: number): Promise<Issue> {
      const { issue, ...view } = await viewIssue(repo, number);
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
        facts: buildIssueFacts(issue),
        relations: buildIssueRelations(issue, view),
      };
    },

    async searchAssignedIssues(limit: number): Promise<AssignedItem[]> {
      if (!isCommandInstalled('gh')) throw new UserFacingError('errors.github.notConnected');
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
      ]).catch((error: unknown) => {
        throw isSignedOut(error) ? new UserFacingError('errors.github.notConnected') : error;
      });
      return issues.map((issue) => ({
        reference: issue.url,
        title: issue.title,
        context: `${issue.repository.nameWithOwner} #${issue.number}`,
        labels: issue.labels.map((label) => label.name),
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
        if (isSignedOut(error)) return { status: 'signed-out' };
        if (error instanceof Error && error.message.includes(NOT_FOUND_ERROR)) return { status: 'no-access' };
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

async function readGithubToken(): Promise<string> {
  return (await runCommand('gh', ['auth', 'token', '--hostname', 'github.com'])).trim();
}

async function readImage(url: string, response: Response): Promise<DownloadedImage> {
  const mimeType = (response.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
  if (response.ok && mimeType.startsWith('image/')) return { content: Buffer.from(await response.arrayBuffer()), mimeType };
  await response.body?.cancel();
  throw new Error(
    response.ok ? `${url} is not an image (${mimeType || 'no content type'}).` : `GitHub answered ${response.status} for ${url}.`,
  );
}

interface IssueView {
  issue: GithubIssue;
  fields: string[];
  readError: string | null;
}

// gh may also fail on a field it knows, for another reason than its version: a token that cannot see pull requests,
// for one. devaim then reads the issue as it did before the facts and the relations, and says what gh answered. An
// issue gh cannot read at all shows the error of that last call, as before.
async function viewIssue(repo: string, number: number): Promise<IssueView> {
  const view = async (fields: string[]): Promise<IssueView> => ({
    issue: await runGhJson<GithubIssue>(['issue', 'view', String(number), '--repo', repo, '--json', fields.join(',')]),
    fields,
    readError: null,
  });
  try {
    return await viewKnownFields(view);
  } catch (error) {
    return { ...(await view(BASIC_ISSUE_FIELDS)), readError: describeGhError(error) };
  }
}

async function viewKnownFields(view: (fields: string[]) => Promise<IssueView>): Promise<IssueView> {
  try {
    return await view(ISSUE_FIELDS);
  } catch (error) {
    const knownFields = parseKnownJsonFields(error instanceof Error ? error.message : '');
    if (!knownFields) throw error;
    return view(ISSUE_FIELDS.filter((field) => knownFields.has(field)));
  }
}

function describeGhError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const firstLine = message.split('\n').find((line) => line.trim() !== '') ?? 'no answer';
  return firstLine.replaceAll('`', "'").trim().slice(0, MAX_GH_ERROR_LENGTH);
}

function buildIssueRelations(issue: GithubIssue, { fields, readError }: Pick<IssueView, 'fields' | 'readError'>): IssueRelations {
  return {
    needsNewerGh: !readError && RELATION_FIELDS.some((field) => !fields.includes(field)),
    readError,
    parent: issue.parent ? toRelatedIssue(issue.parent) : null,
    subIssues: toRelatedIssueList(issue.subIssues),
    blockedBy: toRelatedIssueList(issue.blockedBy),
    blocking: toRelatedIssueList(issue.blocking),
    pullRequests: (issue.closedByPullRequestsReferences ?? []).map(({ number, url, repository }) => ({
      reference: `${repository.owner.login}/${repository.name}#${number}`,
      url,
    })),
  };
}

function toRelatedIssueList(list: GithubLinkedIssues | undefined): RelatedIssueList {
  const issues = (list?.nodes ?? []).map(toRelatedIssue);
  return { issues, totalCount: list?.totalCount ?? issues.length };
}

function toRelatedIssue({ number, title, state, url }: GithubLinkedIssue): RelatedIssue {
  return { number, title, state: state === 'CLOSED' ? 'closed' : 'open', url };
}

function buildIssueFacts(issue: GithubIssue): IssueFacts {
  const closedReason = issue.state === 'CLOSED' ? (issue.stateReason ?? '').toLowerCase().replaceAll('_', ' ') : '';
  const assignees = (issue.assignees ?? []).map((assignee) => assignee.login);
  return {
    ...(issue.issueType?.name && { type: issue.issueType.name }),
    ...(issue.state && { state: issue.state === 'CLOSED' ? 'closed' : 'open' }),
    ...(closedReason && { closedReason }),
    ...(issue.author?.login && { author: issue.author.login }),
    ...(assignees.length > 0 && { assignees }),
    ...(issue.milestone?.title && { milestone: issue.milestone.title }),
    ...(issue.createdAt && { createdAt: issue.createdAt }),
    ...(issue.updatedAt && { updatedAt: issue.updatedAt }),
  };
}

function encodePath(folder: string): string {
  return folder.split('/').map(encodeURIComponent).join('/');
}

export function isSignedOut(error: unknown): boolean {
  return error instanceof Error && SIGNED_OUT_ERROR.test(error.message);
}

export async function runGhJson<Result>(args: string[], options?: CommandOptions): Promise<Result> {
  return JSON.parse(await runCommand('gh', args, options)) as Result;
}
