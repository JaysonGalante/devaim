import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { type BranchesDependencies, fetchProjectBranches } from '#main/git/application/fetch-branches.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { generateRepository, generateSettings } from '#test-support/generators/settings.ts';
import { createDemoRepository, createTemporaryDirectory, runGit } from '#test-support/temporary.ts';
import { createGitBranches } from './git-branches.ts';
import { createGitCli } from './git-cli.ts';

// A project on real git. addBranch() starts a branch in its own worktree, as an agent does, and commitTo() adds a commit to it.
function setUpProject() {
  const { repoPath, worktreeDir } = createDemoRepository(createTemporaryDirectory());
  const repository = generateRepository({ path: repoPath, baseBranch: 'dev' });
  const folders = new Map<string, string>();
  const findFolder = (name: string) => folders.get(name) ?? assert.fail(`${name} has no worktree`);
  const dependencies: BranchesDependencies = {
    settings: { fetch: () => generateSettings({ repositories: [repository], defaultRepositoryId: repository.id }) },
    git: createGitCli(),
    gitBranches: createGitBranches(),
    system: { fileExists: (filePath) => fs.existsSync(filePath) },
  };
  return {
    repoPath,
    git: (name: string, ...args: string[]) => runGit(findFolder(name), ...args).trim(),
    addBranch(name: string, start: string) {
      const folder = path.join(worktreeDir, name);
      runGit(repoPath, 'worktree', 'add', '-q', '--no-track', '-b', name, folder, start);
      folders.set(name, folder);
    },
    // The project works on this branch in the folder of the repository.
    trackRepository: (name: string) => folders.set(name, repoPath),
    commitTo(name: string, subject: string) {
      const folder = findFolder(name);
      fs.writeFileSync(path.join(folder, `${subject}.ts`), `${subject}\n`);
      runGit(folder, 'add', '-A');
      runGit(folder, 'commit', '-q', '--no-verify', '-m', subject);
    },
    async describeBranches() {
      const [own, ...others] = [...folders].map(([branch, worktreePath]) => ({
        branch,
        worktreePath,
        repositoryId: repository.id,
        isAgentActive: false,
      }));
      assert.ok(own);
      const project = generateProject({
        branch: own.branch,
        worktreePath: own.worktreePath,
        repositoryId: repository.id,
        branches: others,
      });
      const branches = await fetchProjectBranches(dependencies, project);
      return branches.map(({ name, commits, stackedOn }) => {
        const below = branches.find(({ worktreePath }) => worktreePath === stackedOn)?.name ?? 'the base';
        const subjects = commits.map(({ hash }) => runGit(repoPath, 'log', '-1', '--format=%s', hash).trim());
        return `${name} on ${below}: ${subjects.join(', ')}`;
      });
    },
  };
}

describe('the branches of a project, on real git', () => {
  it('are stacked as the agent started them, with their commits, the last one first', async () => {
    const project = setUpProject();
    project.addBranch('a', 'origin/dev');
    project.commitTo('a', 'a1');
    project.addBranch('b', 'a');
    project.commitTo('b', 'b1');
    project.addBranch('side', 'origin/dev');
    project.commitTo('side', 's1');

    const branches = await project.describeBranches();

    assert.deepEqual(branches, ['a on the base: a1', 'b on a: b1, a1', 'side on the base: s1']);
  });

  it('stay stacked while the agent works on them: a new commit below, an amend, an update, a rename', async () => {
    const project = setUpProject();
    project.addBranch('a', 'origin/dev');
    project.commitTo('a', 'a1');
    project.addBranch('b', 'a');
    project.commitTo('b', 'b1');
    project.commitTo('a', 'a2');
    const afterCommit = await project.describeBranches();
    project.git('b', 'merge', '-q', '--no-edit', 'a');
    const afterUpdate = await project.describeBranches();
    project.git('a', 'commit', '-q', '--amend', '--no-verify', '-m', 'a2 again');
    project.git('a', 'branch', '-m', 'renamed');

    const afterAmend = await project.describeBranches();

    assert.deepEqual(
      { afterCommit, afterUpdate, afterAmend },
      {
        afterCommit: ['a on the base: a2, a1', 'b on a: b1, a1'],
        afterUpdate: ['a on the base: a2, a1', 'b on a: a2, b1, a1'],
        afterAmend: ['renamed on the base: a2 again, a1', 'b on renamed: a2, b1, a1'],
      },
    );
  });

  it('stay stacked when the agent writes the commits of one in the middle again, or moves it with a rebase', async () => {
    const project = setUpProject();
    project.addBranch('a', 'origin/dev');
    project.commitTo('a', 'a1');
    project.addBranch('b', project.git('a', 'rev-parse', 'HEAD'));
    project.commitTo('b', 'b1');
    project.commitTo('b', 'b2');
    project.addBranch('c', project.git('b', 'rev-parse', 'HEAD'));
    project.commitTo('c', 'c1');
    project.git('b', 'reset', '-q', '--soft', 'HEAD~2');
    project.git('b', 'commit', '-q', '--no-verify', '-m', 'b in one');
    const afterSquash = await project.describeBranches();
    project.addBranch('other', 'origin/dev');
    project.commitTo('other', 'o1');
    project.git('b', 'rebase', '-q', '--onto', 'other', 'HEAD~1');
    project.commitTo('other', 'o2');

    const afterRebase = await project.describeBranches();

    assert.deepEqual(
      { afterSquash, afterRebase },
      {
        afterSquash: ['a on the base: a1', 'b on a: b in one, a1', 'c on b: c1, b2, b1, a1'],
        afterRebase: ['a on the base: a1', 'b on other: b in one, o1', 'c on b: c1, b2, b1, a1', 'other on the base: o2, o1'],
      },
    );
  });

  it('are not stacked when both went to the last commit of the base branch, each in its own way', async () => {
    const project = setUpProject();
    const names = ['pulled', 'merged', 'rebased'];
    for (const name of names) project.addBranch(name, 'origin/dev');
    runGit(project.repoPath, 'commit', '-q', '--allow-empty', '--no-verify', '-m', 'later');
    runGit(project.repoPath, 'push', '-q', 'origin', 'dev');
    project.git('pulled', 'pull', '-q', '--ff-only', 'origin', 'dev');
    project.git('merged', 'merge', '-q', '--ff-only', 'origin/dev');
    project.git('rebased', 'rebase', '-q', 'origin/dev');
    project.addBranch('new', 'origin/dev');
    for (const name of [...names, 'new']) project.commitTo(name, `${name}1`);

    const branches = await project.describeBranches();

    assert.deepEqual(branches, [
      'pulled on the base: pulled1',
      'merged on the base: merged1',
      'rebased on the base: rebased1',
      'new on the base: new1',
    ]);
  });

  it('stay stacked when a rebase starts from a commit of their own, or from one that a reviewer pushed', async () => {
    const project = setUpProject();
    project.addBranch('a', 'origin/dev');
    project.commitTo('a', 'a1');
    project.addBranch('b', project.git('a', 'rev-parse', 'HEAD'));
    for (const subject of ['b1', 'b2', 'b3']) project.commitTo('b', subject);
    project.git('b', '-c', "sequence.editor=sed -i '2s/pick/fixup/'", 'rebase', '-q', '-i', 'HEAD~2');
    const afterSquash = await project.describeBranches();
    const reviewed = project.git('b', 'commit-tree', 'HEAD^{tree}', '-p', 'HEAD', '-m', 'reviewed');
    project.git('b', 'push', '-q', 'origin', `${reviewed}:refs/heads/b`);
    project.commitTo('b', 'b4');
    project.git('b', 'pull', '-q', '--rebase', 'origin', 'b');
    project.commitTo('a', 'a2');

    const afterPull = await project.describeBranches();

    assert.deepEqual(
      { afterSquash, afterPull },
      {
        afterSquash: ['a on the base: a1', 'b on a: b2, b1, a1'],
        afterPull: ['a on the base: a2, a1', 'b on a: b4, reviewed, b2, b1, a1'],
      },
    );
  });

  it('are on another one once a reset puts them there', async () => {
    const project = setUpProject();
    project.addBranch('a', 'origin/dev');
    project.commitTo('a', 'a1');
    project.addBranch('b', 'origin/dev');
    project.git('b', 'reset', '-q', '--hard', 'a');
    project.commitTo('b', 'b1');
    project.commitTo('a', 'a2');

    const branches = await project.describeBranches();

    assert.deepEqual(branches, ['a on the base: a2, a1', 'b on a: b1, a1']);
  });

  it('are on the base branch, and never the other way round, when the project works on it too', async () => {
    const project = setUpProject();
    project.addBranch('a', 'origin/dev');
    project.commitTo('a', 'a1');
    project.trackRepository('dev');
    project.git('dev', 'merge', '-q', '--no-edit', '--no-ff', 'a');
    project.addBranch('b', 'dev');
    project.commitTo('b', 'b1');

    const branches = await project.describeBranches();

    assert.deepEqual(branches, ['a on the base: a1', 'dev on the base: a1', 'b on the base: b1, a1']);
  });

  it('are not stacked on each other when they only started from the same one, which is gone', async () => {
    const project = setUpProject();
    runGit(project.repoPath, 'checkout', '-q', '-b', 'merged');
    fs.writeFileSync(path.join(project.repoPath, 'm1.ts'), 'm1\n');
    runGit(project.repoPath, 'add', '-A');
    runGit(project.repoPath, 'commit', '-q', '--no-verify', '-m', 'm1');
    project.addBranch('b', 'merged');
    project.addBranch('c', 'merged');
    project.commitTo('b', 'b1');
    project.commitTo('c', 'c1');

    const branches = await project.describeBranches();

    assert.deepEqual(branches, ['b on the base: b1, m1', 'c on the base: c1, m1']);
  });

  it('have no commit when git does not know their base branch, nor in the middle of nothing', async () => {
    const project = setUpProject();
    project.addBranch('a', 'origin/dev');
    project.commitTo('a', 'a1');
    project.git('a', 'checkout', '-q', '--detach');
    const detached = await project.describeBranches();
    project.git('a', 'checkout', '-q', '--orphan', 'alone');

    const orphan = await project.describeBranches();

    assert.deepEqual({ detached, orphan }, { detached: ['a on the base: a1'], orphan: ['alone on the base: '] });
  });

  it('count each file that is not committed yet', async () => {
    const project = setUpProject();
    project.addBranch('a', 'origin/dev');
    const folder = project.git('a', 'rev-parse', '--show-toplevel');
    fs.mkdirSync(path.join(folder, 'new'));
    for (const name of ['new/one.ts', 'new/two.ts', 'src/invite.ts']) fs.writeFileSync(path.join(folder, name), 'x\n');

    assert.equal(await createGitBranches().countUncommittedFiles(folder), 3);
  });
});
