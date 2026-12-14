import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after } from 'node:test';

export function createTemporaryDirectory(prefix = 'devaim-test-'): string {
  const directory = createUnmanagedTemporaryDirectory(prefix);
  after(() => removeTemporaryDirectory(directory));
  return directory;
}

export function createUnmanagedTemporaryDirectory(prefix: string): string {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
}

export function removeTemporaryDirectory(directory: string): void {
  fs.rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

const DEMO_REPOSITORY_SKILLS = ['investigate-bug', 'functional-review', 'accessibility-check', 'ui-regression-hunt'];

export function createDemoRepository(root: string): { repoPath: string; originPath: string; worktreeDir: string } {
  const originPath = path.join(root, 'github.com', 'acme', 'demo.git');
  const repoPath = path.join(root, 'repo');
  const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, stdio: 'pipe' });
  fs.mkdirSync(repoPath);
  fs.mkdirSync(path.dirname(originPath), { recursive: true });
  git(root, 'init', '-q', '--bare', originPath);
  git(repoPath, 'init', '-q', '-b', 'dev');
  git(repoPath, 'config', 'user.email', 'test@example.com');
  git(repoPath, 'config', 'user.name', 'devaim test');
  git(repoPath, 'remote', 'add', 'origin', originPath);
  fs.mkdirSync(path.join(repoPath, 'src'));
  fs.writeFileSync(path.join(repoPath, 'src', 'invite.ts'), 'export function inviteUsers(rows: string[]) {\n  return rows;\n}\n');
  for (const skillName of DEMO_REPOSITORY_SKILLS) {
    fs.mkdirSync(path.join(repoPath, '.claude', 'skills', skillName), { recursive: true });
    fs.writeFileSync(path.join(repoPath, '.claude', 'skills', skillName, 'SKILL.md'), `---\nname: ${skillName}\n---\n\n# ${skillName}\n`);
  }
  git(repoPath, 'add', '-A');
  git(repoPath, 'commit', '-qm', 'Initial commit');
  git(repoPath, 'push', '-q', 'origin', 'dev');
  return { repoPath, originPath, worktreeDir: path.join(root, 'worktrees') };
}

export function runGit(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' });
}
