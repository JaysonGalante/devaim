import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { GithubPublisher } from '#main/reviews/application/ports.ts';
import { runCommand } from '#main/shared/infrastructure/run-command.ts';
import { isCommandInstalled } from '#main/shared/infrastructure/system.ts';
import { UserFacingError } from '#shared/errors.ts';

const SIGNED_OUT_HINT = 'gh auth login';
const NOT_FOUND_ERROR = '(HTTP 404)';
const NO_ACCESS_ERROR = /\(HTTP 40[34]\)/;
const COMMENT_URL = /^https:\/\/github\.com\/\S+#issuecomment-(\d+)$/m;

export function createGithubPublisher(): GithubPublisher {
  return {
    isInstalled: () => isCommandInstalled('gh'),

    async ensureBranch({ repo, branch }) {
      if (await isFound(['api', `repos/${repo}/branches/${branch}`, '--jq', '.name'], repo)) return;
      const defaultBranch = (await runGh(['api', `repos/${repo}`, '--jq', '.default_branch'], repo)).trim();
      const commit = (await runGh(['api', `repos/${repo}/git/ref/heads/${defaultBranch}`, '--jq', '.object.sha'], repo)).trim();
      await runGh(
        ['api', '-X', 'POST', `repos/${repo}/git/refs`, '-f', `ref=refs/heads/${branch}`, '-f', `sha=${commit}`, '--silent'],
        repo,
      );
    },

    hasFile: ({ repo, branch, path: filePath }) =>
      isFound(['api', `repos/${repo}/contents/${filePath}?ref=${branch}`, '--jq', '.sha'], repo),

    async uploadFile({ repo, branch, path: filePath, content, message }) {
      const request = JSON.stringify({ message, branch, content: content.toString('base64') });
      await runGhWithFile(['api', '-X', 'PUT', `repos/${repo}/contents/${filePath}`, '--silent', '--input'], request, repo);
    },

    async createIssueComment({ repo, issueNumber, body }) {
      const output = await runGhWithFile(['issue', 'comment', String(issueNumber), '--repo', repo, '--body-file'], body, repo);
      const commentMatch = output.match(COMMENT_URL);
      if (!commentMatch?.[1]) throw new Error(`gh did not give the link of the comment: ${output.trim()}`);
      return { id: Number(commentMatch[1]), url: commentMatch[0] };
    },

    async updateIssueComment({ repo, commentId, body }) {
      const args = ['api', '-X', 'PATCH', `repos/${repo}/issues/comments/${commentId}`, '--silent', '--input'];
      try {
        await runWithInputFile(JSON.stringify({ body }), (filePath) => runCommand('gh', [...args, filePath]));
        return 'updated';
      } catch (error) {
        if (isNotFoundError(error)) return 'not-found';
        throw explainGhError(error, repo);
      }
    },
  };
}

async function isFound(args: string[], repo: string): Promise<boolean> {
  try {
    await runCommand('gh', args);
    return true;
  } catch (error) {
    if (isNotFoundError(error)) return false;
    throw explainGhError(error, repo);
  }
}

function runGhWithFile(args: string[], fileContent: string, repo: string): Promise<string> {
  return runWithInputFile(fileContent, (filePath) => runGh([...args, filePath], repo));
}

async function runWithInputFile<Result>(fileContent: string, run: (filePath: string) => Promise<Result>): Promise<Result> {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'devaim-gh-'));
  try {
    const filePath = path.join(directory, 'input');
    fs.writeFileSync(filePath, fileContent);
    return await run(filePath);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

async function runGh(args: string[], repo: string): Promise<string> {
  try {
    return await runCommand('gh', args);
  } catch (error) {
    throw explainGhError(error, repo);
  }
}

function isNotFoundError(error: unknown): boolean {
  return error instanceof Error && error.message.includes(NOT_FOUND_ERROR);
}

function explainGhError(error: unknown, repo: string): unknown {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes(SIGNED_OUT_HINT)) return new UserFacingError('Publishing needs the GitHub CLI, signed in. See Settings → Accounts.');
  if (NO_ACCESS_ERROR.test(message)) return new UserFacingError('Your GitHub account cannot write to {repo}.', { repo });
  return error;
}
