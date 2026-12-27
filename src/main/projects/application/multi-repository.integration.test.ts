import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import { buildProjectConfigContent, fetchProjectConnectors } from '#main/agents/application/agent-config.ts';
import { prepareReviewLaunch } from '#main/agents/application/agent-launch.ts';
import { fetchGitTree } from '#main/git/application/fetch-git-tree.ts';
import { addRepository } from '#main/settings/application/manage-repositories.ts';
import type { Project, ProjectFolder, ScheduledTask } from '#shared/contract';
import {
  createClosedConversations,
  createRecordingTerminals,
  createRecordingWatcher,
  createScriptedConfirmation,
  createTestCollection,
  createTestModelCatalogStore,
  createTestSettings,
  createTestSkillFinder,
  createTestSystem,
} from '#test-support/fakes.ts';
import { generateIssue } from '#test-support/generators/issue.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { createDevaimFileStore } from '../infrastructure/devaim-files.ts';
import { buildTitlePreview, createProject, deleteProject, fetchIssuePreview, suggestBranches } from './manage-projects.ts';

describe('multi-repository projects', () => {
  it('matches a GitHub issue link to the repository with that origin and uses its base branch', async () => {
    const directory = createTemporaryDirectory();
    const { dependencies, secondRepoId } = setUpTwoRepositories(directory);

    const preview = await fetchIssuePreview(dependencies, 'https://github.com/acme/devaim/issues/99');

    assert.equal(preview.matchedRepositoryId, secondRepoId);
    assert.equal(preview.unmatchedGithubRepo, null);
    assert.match(preview.branchSuggestions.feature, /^main-99-/);
  });

  it('resolves a short #95 reference from the selected repository and leaves Trello/title on the chosen repository', async () => {
    const directory = createTemporaryDirectory();
    const { dependencies, secondRepoId, fetchedGithubRepos } = setUpTwoRepositories(directory);

    const shortPreview = await fetchIssuePreview(dependencies, '#95', secondRepoId);
    const trelloPreview = await fetchIssuePreview(dependencies, 'https://trello.com/c/abc123', secondRepoId);
    const titlePreview = buildTitlePreview(dependencies, 'Refactor repo picker', secondRepoId);

    assert.equal(fetchedGithubRepos[0], 'acme/devaim');
    assert.equal(shortPreview.matchedRepositoryId, null);
    assert.equal(shortPreview.unmatchedGithubRepo, null);
    assert.match(shortPreview.branchSuggestions.bug, /^main-95-/);
    assert.equal(trelloPreview.matchedRepositoryId, null);
    assert.equal(trelloPreview.unmatchedGithubRepo, null);
    assert.match(trelloPreview.branchSuggestions.feature, /^main-/);
    assert.equal(titlePreview.matchedRepositoryId, null);
    assert.match(titlePreview.branchSuggestions.free, /^main-refactor-repo-picker/);
  });

  it('keeps the selected repository when two repositories share the same GitHub origin', async () => {
    const directory = createTemporaryDirectory();
    const { dependencies, defaultRepoId } = setUpTwoRepositories(directory);
    const secondClone = addRepository(
      { settings: dependencies.settings },
      {
        path: path.join(directory, 'app-release'),
        worktreeDir: path.join(directory, 'app-release-worktrees'),
        baseBranch: 'release',
        setupCommand: '',
      },
    );
    const releaseRepoId = secondClone.repositories.at(-1)!.id;
    const origFetchRepoName = dependencies.github.fetchRepoName;
    dependencies.github.fetchRepoName = async (repoPath: string) =>
      repoPath === path.join(directory, 'app-release') ? 'acme/app' : origFetchRepoName(repoPath);

    const shortPreview = await fetchIssuePreview(dependencies, '#95', releaseRepoId);
    const urlPreview = await fetchIssuePreview(dependencies, 'https://github.com/acme/app/issues/95', releaseRepoId);

    assert.notEqual(releaseRepoId, defaultRepoId);
    assert.equal(shortPreview.matchedRepositoryId, null);
    assert.match(shortPreview.branchSuggestions.feature, /^release-95-/);
    assert.equal(urlPreview.matchedRepositoryId, releaseRepoId);
    assert.match(urlPreview.branchSuggestions.feature, /^release-95-/);
  });

  it('reports an unmatched GitHub repository while keeping the selected repository base branch', async () => {
    const directory = createTemporaryDirectory();
    const { dependencies, defaultRepoId } = setUpTwoRepositories(directory);

    const preview = await fetchIssuePreview(dependencies, 'https://github.com/other/tool/issues/12', defaultRepoId);

    assert.equal(preview.matchedRepositoryId, null);
    assert.equal(preview.unmatchedGithubRepo, 'other/tool');
    assert.match(preview.branchSuggestions.feature, /^dev-12-/);
  });

  it('creates, runs git tree, agent config, review, and deletes a project using its own repository', async () => {
    const directory = createTemporaryDirectory();
    const { dependencies, secondRepoId, createdWorktrees, deletedWorktrees } = setUpTwoRepositories(directory);
    const issue = generateIssue({ key: 'acme/devaim#99', number: 99, url: 'https://github.com/acme/devaim/issues/99' });
    const suggestions = suggestBranches(dependencies, issue, secondRepoId);

    const project = await createProject(dependencies, {
      issue,
      type: 'feature',
      repositoryId: secondRepoId,
      branch: suggestions.feature,
      model: null,
      variant: null,
    });

    assert.equal(project.repositoryId, secondRepoId);
    assert.equal(project.status, 'ready');
    assert.deepEqual(createdWorktrees[0], {
      repoPath: path.join(directory, 'devaim'),
      worktreePath: path.join(directory, 'devaim-worktrees', suggestions.feature.slice('main-'.length)),
      branch: suggestions.feature,
      baseBranch: 'main',
    });

    const gitTree = await fetchGitTree(
      {
        settings: dependencies.settings,
        git: {
          resolveExistingRefs: async (_wt, branches) => branches,
          fetchCommitGraph: async (_wt, _refs, baseBranch) => `graph:${baseBranch}`,
          fetchDivergence: async () => ({ ahead: 1, behind: 0 }),
        },
        github: {
          fetchRepoName: dependencies.github.fetchRepoName,
          listMyOpenPullRequests: async () => [],
        },
        system: { fileExists: () => true },
      },
      project,
    );
    assert.equal(gitTree.repo, 'acme/devaim');
    assert.equal(gitTree.stack.baseBranch, 'main');
    assert.equal(gitTree.graph, 'graph:main');

    const readMcpPaths: Array<{ repoPath: string; worktreePath: string }> = [];
    const writtenLines: string[][] = [];
    const agentDeps = {
      settings: dependencies.settings,
      opencode: {
        binaryPath: 'opencode',
        environment: () => ({}),
        fetchMcpServers: async () => ({}),
        createSession: async () => 'ses_review',
      } as never,
      claude: {
        readMcpServers(paths: { repoPath: string; worktreePath: string }) {
          readMcpPaths.push(paths);
          return {};
        },
      },
      savedModelCatalog: createTestModelCatalogStore(),
      localModels: { baseUrl: '', isRunning: async () => false, listModels: async () => [] } as never,
      agentInstructions: {
        write(lines: string[]) {
          writtenLines.push(lines);
          return null;
        },
      },
      memoryFiles: { indexPath: () => path.join(directory, 'user-data', 'memories', 'MEMORY.md') },
      system: createTestSystem(),
      agentPluginUrls: ['file:///plugin.js'],
    };
    await fetchProjectConnectors(agentDeps, project);
    await buildProjectConfigContent(agentDeps, project, { pluginUrls: [] });
    assert.equal(readMcpPaths[0]?.repoPath, path.join(directory, 'devaim'));
    assert.equal(writtenLines.length, 1);

    const { launch: reviewLaunch } = await prepareReviewLaunch(
      {
        ...agentDeps,
        ...createTestSkillFinder(directory, { bundledSkillNames: ['fresh-review'] }),
        reviewPluginUrl: 'file:///review-plugin.js',
        devaimFiles: createDevaimFileStore(),
      },
      project,
      'fresh-review',
      null,
    );
    const promptIndex = reviewLaunch.args.indexOf('--prompt');
    assert.match(reviewLaunch.args[promptIndex + 1] ?? '', /origin\/main/);

    const wasDeleted = await deleteProject(dependencies, project.id);
    assert.equal(wasDeleted, true);
    assert.equal(deletedWorktrees[0]?.repoPath, path.join(directory, 'devaim'));
  });
});

function setUpTwoRepositories(directory: string) {
  const appPath = path.join(directory, 'app');
  const devaimPath = path.join(directory, 'devaim');
  const settings = createTestSettings(directory, {
    repoPath: appPath,
    worktreeDir: path.join(directory, 'app-worktrees'),
    baseBranch: 'dev',
    setupCommand: './setup.sh',
  });
  const updated = addRepository(
    { settings },
    { path: devaimPath, worktreeDir: path.join(directory, 'devaim-worktrees'), baseBranch: 'main', setupCommand: '' },
  );
  const defaultRepoId = updated.defaultRepositoryId;
  const secondRepoId = updated.repositories[1]!.id;
  const projects = createTestCollection<Project>(directory, 'project');
  const folders = createTestCollection<ProjectFolder>(directory, 'folder');
  const tasks = createTestCollection<ScheduledTask>(directory, 'task');
  const fetchedGithubRepos: string[] = [];
  const createdWorktrees: Array<{ repoPath: string; worktreePath: string; branch: string; baseBranch: string }> = [];
  const deletedWorktrees: Array<{ repoPath: string; worktreePath: string; isForced: boolean }> = [];

  const dependencies = {
    settings,
    projects,
    folders,
    tasks,
    devaimFiles: createDevaimFileStore(),
    devaimWatcher: createRecordingWatcher(),
    system: createTestSystem(),
    confirmation: createScriptedConfirmation([true]),
    terminals: createRecordingTerminals(),
    openConversations: createClosedConversations(),
    taskProcesses: { stop: async () => {} },
    ...createTestSkillFinder(directory),
    worktrees: {
      async createWorktree(input: { repoPath: string; worktreePath: string; branch: string; baseBranch: string }) {
        createdWorktrees.push(input);
      },
      async excludeDevaimDirectory() {},
      async fetchUncommittedFiles() {
        return [];
      },
      async fetchWorktreeState() {
        return { kind: 'worktree' as const, uncommittedFiles: [] };
      },
      async deleteWorktree(input: { repoPath: string; worktreePath: string; isForced: boolean }) {
        deletedWorktrees.push(input);
      },
      async fetchWorktreeLock() {
        return null;
      },
    },
    github: {
      async fetchRepoName(repoPath: string) {
        if (repoPath === appPath) return 'acme/app';
        if (repoPath === devaimPath) return 'acme/devaim';
        return null;
      },
      async fetchIssue(repo: string, number: number) {
        fetchedGithubRepos.push(repo);
        return generateIssue({ key: `${repo}#${number}`, number, url: `https://github.com/${repo}/issues/${number}` });
      },
      async searchAssignedIssues() {
        return [];
      },
    },
    trello: {
      async fetchCard(cardId: string) {
        return generateIssue({ source: 'trello', key: cardId, number: null, url: `https://trello.com/c/${cardId}` });
      },
      async fetchAssignedCards() {
        return [];
      },
    },
  };
  return { dependencies, defaultRepoId, secondRepoId, fetchedGithubRepos, createdWorktrees, deletedWorktrees };
}
