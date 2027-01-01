import { shell } from 'electron';
import { addMcpServer, deleteMcpServer, updateMcpServer } from '#main/agents/application/manage-mcp-servers.ts';
import { fetchProjectConnectors } from '#main/agents/application/agent-config.ts';
import { listReviews } from '#main/agents/application/agent-launch.ts';
import {
  deleteLocalModel,
  deleteSession,
  fetchLocalModelStatus,
  listMcpServers,
  listSessionHistory,
  pullLocalModel,
} from '#main/agents/application/agent-services.ts';
import {
  connectClaudeSubscription,
  disconnectClaudeSubscription,
  fetchClaudeSubscription,
} from '#main/agents/application/claude-subscription.ts';
import { listModels } from '#main/agents/application/model-catalog.ts';
import {
  fetchVertexStatus,
  listModelProviders,
  logOutOfProvider,
  saveProviderKey,
  saveProviderKeyFromClipboard,
  setProviderEnabled,
  signInToOpenRouter,
} from '#main/agents/application/provider-accounts.ts';
import {
  cancelProviderOAuthSignIn,
  completeProviderOAuthSignIn,
  connectProviderWithApiKey,
  fetchProviderSignInMethods,
  pollProviderOAuthSignIn,
  startProviderOAuthSignIn,
} from '#main/agents/application/provider-sign-in.ts';
import { addRecommendedConnector, listRecommendedConnectors } from '#main/agents/application/recommended-connectors.ts';
import { clearQuickPromptDefaultVariant, clearStaleVariantsFromCatalog } from '#main/agents/application/stale-variants.ts';
import { buildConnectorSummary } from '#main/agents/domain/connectors.ts';
import type { Dependencies } from '#main/composition-root.ts';
import { discardConfluenceChanges, pushConfluencePage, readConfluenceTree } from '#main/confluence/application/confluence-pages.ts';
import { createPageImage } from '#main/confluence/application/create-page-image.ts';
import { syncConfluence } from '#main/confluence/application/sync-confluence.ts';
import {
  answerPermission,
  answerQuestions,
  findProjectFiles,
  readSubAgent,
  sendMessage,
  sendToAgent,
  startOnBrief,
  switchAgent,
  stopAgent,
  takeBackMessage,
} from '#main/conversations/application/act-on-conversation.ts';
import { applyAgentSettings } from '#main/conversations/application/apply-settings.ts';
import { approveFeaturePlan as approveReviewedPlan } from '#main/conversations/application/approve-feature-plan.ts';
import { findProjectMedia } from '#main/conversations/application/conversation-media.ts';
import {
  openConversation,
  restartAgent,
  sendQuickPromptHandoffs,
  startNewConversation,
} from '#main/conversations/application/open-conversation.ts';
import { fetchGitTree } from '#main/git/application/fetch-git-tree.ts';
import { countUncommittedFiles, fetchProjectBranches } from '#main/git/application/fetch-branches.ts';
import { fetchPullRequests } from '#main/git/application/fetch-pull-requests.ts';
import { fetchRepositoryPullRequests } from '#main/git/application/fetch-repository-pull-requests.ts';
import { fetchProjectChanges, fetchProjectDiff } from '#main/git/application/project-changes.ts';
import { fetchAssignedIssues } from '#main/issues/application/fetch-issue.ts';
import {
  createTheme,
  deleteTheme,
  exportTheme,
  importTheme,
  listSavedThemes,
  resetTheme,
  saveTheme,
} from '#main/code-viewer-themes/application/manage-themes.ts';
import { createMemory, deleteMemory, listMemories, readMemory, writeMemory } from '#main/memories/application/manage-memories.ts';
import { applyImport, scanImport } from '#main/migration/application/import-settings.ts';
import { fetchFigmaMockups, listFigmaLinks } from '#main/mockups/application/figma-mockups.ts';
import { deleteNotifications, listNotifications, markNotificationsRead } from '#main/notifications/application/manage-notifications.ts';
import { createInvestigationImage } from '#main/projects/application/create-document-image.ts';
import { createFolder, deleteFolder, listFolders, updateFolder } from '#main/projects/application/manage-folders.ts';
import {
  buildTitlePreview,
  createProject,
  deleteProject,
  fetchIssuePreview,
  listProjects,
  refreshIssueContext,
  suggestBranches,
  updateProject,
} from '#main/projects/application/manage-projects.ts';
import { moveProject as moveProjectWorktree } from '#main/projects/application/move-project.ts';
import { openProjectFolder } from '#main/projects/application/open-project-folder.ts';
import { writeProjectBrief } from '#main/projects/application/project-context.ts';
import { removeTrackedBranch, syncTrackedBranchesFromFile } from '#main/projects/application/tracked-branches.ts';
import { assertEditableByUser, assertReadableByUser } from '#main/projects/domain/devaim-files.ts';
import { BRANCHES_FILE } from '#main/projects/domain/tracked-branches.ts';
import { runCommand } from '#main/shared/infrastructure/run-command.ts';
import { PROJECT_TYPES } from '#main/projects/domain/project-types.ts';
import { createReportImage } from '#main/reviews/application/create-report-image.ts';
import { fetchFunctionalReviewPublication, publishFunctionalReview } from '#main/reviews/application/publish-functional-review.ts';
import {
  createTask,
  deleteTask,
  listTasks,
  readTaskLog,
  runTask,
  stopRunningTasksForProject,
  updateTask,
} from '#main/scheduling/application/scheduled-tasks.ts';
import { buildTaskView } from '#main/scheduling/domain/scheduled-task.ts';
import { fetchAccounts, logOutOfClaudeCode } from '#main/settings/application/accounts.ts';
import { addRepository, removeRepository, setDefaultRepository, updateRepository } from '#main/settings/application/manage-repositories.ts';
import { fetchSettings } from '#main/settings/application/fetch-settings.ts';
import { updateSettings } from '#main/settings/application/update-settings.ts';
import { openExternalUrl } from '#main/shared/infrastructure/external-url.ts';
import { openFolder } from '#main/shared/infrastructure/open-folder.ts';
import { openThirdPartyLicenses } from '#main/shared/infrastructure/open-third-party-licenses.ts';
import {
  addCoreSkill,
  listCoreSkills,
  removeCoreSkill,
  setCoreSkillEnabled,
  syncCoreSkills,
} from '#main/skills/application/manage-core-skills.ts';
import { fetchProjectActivities } from '#main/terminals/application/project-activities.ts';
import { startTerminal } from '#main/terminals/application/project-terminals.ts';
import { checkForUpdate, fetchUpdateState } from '#main/updates/application/check-for-update.ts';
import { downloadUpdate } from '#main/updates/application/download-update.ts';
import { projectHandoff } from '#main/quick-prompts/domain/prompt-handoff.ts';
import { resolveProjectRepositoryId } from '#main/settings/domain/repositories.ts';
import type { InvokeHandlers, MoveProjectDraft, Project, ProjectPromptHandoff, QuickPromptHandoffReference } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';

export function buildInvokeHandlers(dependencies: Dependencies): InvokeHandlers {
  const { settings, secrets, projects, folders, devaimFiles, devaimWatcher, git, terminals, localModels, notify } = dependencies;
  const prompts = dependencies.quickPrompts;
  const fetchProject = (projectId: string) => projects.fetch(projectId);
  const folderOpener = { system: dependencies.system, openPath: (folder: string) => shell.openPath(folder) };
  // The queued request contains the current primary path. A move and approval cannot overlap.
  const moving = new Set<string>();
  const approvals = new Map<string, number>();

  function reviewHandoff({ promptId, handoffId }: QuickPromptHandoffReference) {
    const preview = prompts.handoff(promptId);
    if (preview.id !== handoffId) throw new UserFacingError('errors.quickPrompts.handoffChanged');
    return { preview, handoff: projectHandoff(promptId, preview) };
  }

  async function shareWithExisting(projectId: string, handoff: ProjectPromptHandoff): Promise<Project> {
    if (moving.has(projectId)) throw new UserFacingError('errors.projects.moveInProgress');
    await sendQuickPromptHandoffs(dependencies, projectId, handoff);
    return fetchProject(projectId);
  }

  return {
    loadApp() {
      const currentSettings = settings.fetch();
      const allProjects = projects.fetchAll().map((project) => {
        const synced =
          project.repositoryId === undefined
            ? projects.update(project.id, { repositoryId: resolveProjectRepositoryId(project, currentSettings) })
            : project;
        devaimWatcher.watch(synced);
        const existingBranchesFile = devaimFiles.read(synced, BRANCHES_FILE);
        if (existingBranchesFile) {
          void syncTrackedBranchesFromFile(dependencies, synced.id, existingBranchesFile).catch(() => {});
        }
        return synced;
      });
      return {
        settings: currentSettings,
        projects: allProjects,
        folders: folders.fetchAll(),
        projectTypes: PROJECT_TYPES,
        savedCodeViewerThemes: listSavedThemes(dependencies),
      };
    },
    fetchSettings: () => fetchSettings(dependencies),
    listProjects: () => listProjects(dependencies),
    listFolders: () => listFolders(dependencies),
    fetchProjectTypes: () => PROJECT_TYPES,
    listQuickPrompts: () => prompts.list(),
    readQuickPrompt: (id) => prompts.read(id),
    createQuickPrompt: (originProjectId) => prompts.create(originProjectId),
    chooseQuickPromptContext: (id, choice) => prompts.choose(id, choice),
    updateQuickPromptSettings: (id, changes) => prompts.settings(id, changes),
    retryQuickPromptSave: (id) => prompts.retrySave(id),
    sendQuickPrompt: prompts.send,
    stopQuickPrompt: (id) => prompts.stop(id),
    answerQuickPromptPermission: (id, requestId, answer) => prompts.answer(id, requestId, answer),
    readQuickPromptFile: (id, citation) => prompts.file(id, citation),
    deleteQuickPrompt: (id) => prompts.remove(id),
    previewQuickPromptHandoff: (id) => prompts.handoff(id),
    async addQuickPromptToProject(reference) {
      const { preview, handoff } = reviewHandoff(reference);
      const projectId = preview.projectId;
      if (!projectId || !projects.has(projectId)) throw new UserFacingError('errors.quickPrompts.contextUnavailable');
      await shareWithExisting(projectId, handoff);
      return projectId;
    },
    async retryQuickPromptHandoff(projectId, deliveryId) {
      const failed = fetchProject(projectId).quickPromptHandoffs?.find(
        (item) => item.failed && (item.deliveryId ?? item.id) === deliveryId,
      );
      if (failed) await shareWithExisting(projectId, failed);
    },
    updateSettings: (changes) => updateSettings(dependencies, changes),
    addRepository: (draft) => addRepository(dependencies, draft),
    updateRepository: (repositoryId, draft) => updateRepository(dependencies, repositoryId, draft),
    removeRepository: (repositoryId) => removeRepository(dependencies, repositoryId),
    setDefaultRepository: (repositoryId) => setDefaultRepository(dependencies, repositoryId),
    listModels: async (refresh) => {
      const modelList = await listModels(dependencies, { refresh });
      if (modelList.areModelsListed) {
        const cleared = clearStaleVariantsFromCatalog(dependencies, modelList.models);
        if (cleared.settings) notify('settingsUpdated', cleared.settings);
        for (const project of cleared.projects) notify('projectUpdated', project);
        for (const task of cleared.tasks) notify('taskUpdated', buildTaskView(task, new Date()));
      }
      return modelList;
    },
    async listQuickPromptModels() {
      const modelList = await prompts.listModels();
      if (!modelList.areModelsListed) return modelList;
      try {
        prompts.clearStaleVariants(modelList.models);
        const cleared = clearQuickPromptDefaultVariant(dependencies.settings, modelList.models);
        if (cleared) notify('settingsUpdated', cleared);
      } catch (error) {
        console.warn('Could not check the efforts of Quick prompts against the models of OpenCode:', error);
      }
      return modelList;
    },

    fetchIssuePreview: (reference, repositoryId) => fetchIssuePreview(dependencies, reference, repositoryId),
    buildTitlePreview: (title, repositoryId) => buildTitlePreview(dependencies, title, repositoryId),
    suggestBranches: (issue, repositoryId) => suggestBranches(dependencies, issue, repositoryId),
    fetchAssignedIssues: () => fetchAssignedIssues(dependencies),
    createProject(draft) {
      if (!draft.quickPrompt) return createProject(dependencies, draft);
      if (draft.type !== 'free' || draft.issue.source !== 'none') throw new UserFacingError('errors.quickPrompts.handoffChanged');
      const { preview, handoff } = reviewHandoff(draft.quickPrompt);
      return createProject(dependencies, draft, {
        previewId: preview.id,
        handoff,
        isAutoMode: preview.settings.isAutoMode,
        shareWithExisting,
      });
    },
    moveProject,
    async updateProject(projectId, changes) {
      const before = fetchProject(projectId);
      const project = updateProject(dependencies, projectId, changes);
      await applyAgentSettings(dependencies, before, project);
      return project;
    },
    refreshIssue: (projectId) => refreshIssueContext(dependencies, projectId),
    deleteProject: (projectId) => deleteProject(dependencies, projectId),
    fetchProjectActivities: () => fetchProjectActivities(dependencies),
    removeTrackedBranch: (projectId, worktreePath) => removeTrackedBranch(dependencies, projectId, worktreePath),
    listNotifications: () => listNotifications(dependencies),
    markNotificationsRead: () => markNotificationsRead(dependencies),
    deleteNotifications: () => deleteNotifications(dependencies),
    listCoreSkills: () => listCoreSkills(dependencies),
    addCoreSkill: (draft) => addCoreSkill(dependencies, draft),
    removeCoreSkill: (skillId) => removeCoreSkill(dependencies, skillId),
    setCoreSkillEnabled: (skillId, isEnabled) => setCoreSkillEnabled(dependencies, skillId, isEnabled),
    syncCoreSkills: () => syncCoreSkills(dependencies),
    fetchUpdateState: () => fetchUpdateState(dependencies),
    checkForUpdate: () => checkForUpdate(dependencies),
    downloadUpdate: () => downloadUpdate(dependencies),
    createFolder: (draft) => createFolder(dependencies, draft),
    updateFolder: (folderId, changes) => updateFolder(dependencies, folderId, changes),
    deleteFolder: (folderId) => deleteFolder(dependencies, folderId),
    revealProject: (projectId) => openProjectFolder({ projects, ...folderOpener }, projectId),
    listConnectors: async (projectId) => (await fetchProjectConnectors(dependencies, fetchProject(projectId))).map(buildConnectorSummary),
    listReviews: (projectId) => listReviews(dependencies, fetchProject(projectId)),
    fetchFunctionalReviewPublication: (projectId) => fetchFunctionalReviewPublication(dependencies, fetchProject(projectId)),
    publishFunctionalReview: (projectId) => publishFunctionalReview(dependencies, projectId),
    createFunctionalReviewImage: (projectId, image) => createReportImage(dependencies, projectId, image),

    readDevaimFile(projectId, fileName) {
      assertReadableByUser(fileName);
      return devaimFiles.read(fetchProject(projectId), fileName);
    },
    writeDevaimFile(projectId, fileName, content) {
      assertEditableByUser(fileName);
      devaimFiles.write(fetchProject(projectId), fileName, content);
    },
    createInvestigationImage: (projectId, image) => createInvestigationImage(dependencies, projectId, image),

    fetchBranches: (projectId) => fetchProjectBranches(dependencies, fetchProject(projectId)),
    countUncommittedFiles: (projectId) => countUncommittedFiles(dependencies, fetchProject(projectId)),
    fetchChanges: (projectId, place) => fetchProjectChanges(dependencies, fetchProject(projectId), place),
    fetchDiff: (projectId, file, scope, place) => fetchProjectDiff(dependencies, fetchProject(projectId), { file, scope, place }),
    fetchPullRequests: (projectId) => fetchPullRequests(dependencies, fetchProject(projectId)),
    fetchRepositoryPullRequests: (repositoryId) => fetchRepositoryPullRequests(dependencies, repositoryId),
    fetchGitTree: (projectId) => fetchGitTree(dependencies, fetchProject(projectId)),

    syncConfluence: (projectId) => syncConfluence(dependencies, projectId),
    readConfluenceTree: (projectId) => readConfluenceTree(dependencies, fetchProject(projectId)),
    pushConfluencePage: (projectId, pageId) => pushConfluencePage(dependencies, projectId, pageId),
    discardConfluenceChanges: (projectId, pageId) => discardConfluenceChanges(dependencies, projectId, pageId),
    createConfluencePageImage: (projectId, pageId, image) => createPageImage(dependencies, { projectId, pageId }, image),

    listFigmaLinks: (projectId) => listFigmaLinks(dependencies, projectId),
    fetchFigmaMockups: (link) => fetchFigmaMockups(dependencies, link),

    startTerminal: (request) => startTerminal(dependencies, request),
    stopTerminal: (sessionId) => terminals.stop(sessionId),
    sendToAgent: (projectId, message, request) => sendToAgent(dependencies, projectId, { text: message, request }),

    openConversation: (projectId) => openConversation(dependencies, projectId),
    restartAgent: (projectId) => restartAgent(dependencies, projectId),
    startNewConversation: (projectId) => startNewConversation(dependencies, projectId),
    startOnBrief: (projectId) => startOnBrief(dependencies, projectId),
    sendMessage: (projectId, draft) => sendMessage(dependencies, projectId, draft),
    approveFeaturePlan,
    switchAgent: (projectId, agentId) => switchAgent(dependencies, projectId, agentId),
    findProjectFiles: (projectId, query) => findProjectFiles(dependencies, projectId, query),
    findProjectMedia: (projectId, names) => findProjectMedia(dependencies, projectId, names),
    readSubAgent: (projectId, subAgentId) => readSubAgent(dependencies, projectId, subAgentId),
    takeBackMessage: (projectId, messageId) => takeBackMessage(dependencies, projectId, messageId),
    stopAgent: (projectId) => stopAgent(dependencies, projectId),
    answerPermission: (projectId, requestId, answer) => answerPermission(dependencies, projectId, { requestId, answer }),
    answerQuestions: (projectId, requestId, answers) => answerQuestions(dependencies, projectId, { requestId, answers }),

    listTasks: () => listTasks(dependencies),
    createTask: (fields) => createTask(dependencies, fields),
    updateTask: (taskId, changes) => updateTask(dependencies, taskId, changes),
    deleteTask: (taskId) => deleteTask(dependencies, taskId),
    runTask: (taskId) => runTask(dependencies, taskId),
    readTaskLog: (taskId) => readTaskLog(dependencies, taskId),

    fetchAccounts: () => fetchAccounts(dependencies),
    logOutOfClaudeCode: () => logOutOfClaudeCode(dependencies),
    listModelProviders: () => listModelProviders(dependencies),
    logOutOfProvider: (providerId) => logOutOfProvider(dependencies, providerId),
    setProviderEnabled: (providerId, isEnabled) => setProviderEnabled(dependencies, providerId, isEnabled),
    fetchVertexStatus: () => fetchVertexStatus(dependencies),
    fetchClaudeSubscription: () => fetchClaudeSubscription(dependencies),
    connectClaudeSubscription: () => connectClaudeSubscription(dependencies),
    disconnectClaudeSubscription: () => disconnectClaudeSubscription(dependencies),
    saveProviderKey: (providerId, key) => saveProviderKey(dependencies, providerId, key),
    saveProviderKeyFromClipboard: (providerId) => saveProviderKeyFromClipboard(dependencies, providerId),
    fetchProviderSignInMethods: (providerId) => fetchProviderSignInMethods(dependencies, providerId),
    // OpenCode keeps this key and this code, so they never go through the encryption of the settings.
    connectProviderWithApiKey: (providerId, key, answers) =>
      connectProviderWithApiKey(dependencies, { providerId, key: secrets.remember(key), answers }),
    startProviderOAuthSignIn: (providerId, methodId, answers) => startProviderOAuthSignIn(dependencies, { providerId, methodId, answers }),
    pollProviderOAuthSignIn: (attemptId) => pollProviderOAuthSignIn(dependencies, attemptId),
    completeProviderOAuthSignIn: (attemptId, code) =>
      completeProviderOAuthSignIn(dependencies, { attemptId, code: secrets.remember(code) }),
    cancelProviderOAuthSignIn: (attemptId) => cancelProviderOAuthSignIn(dependencies, attemptId),
    signInToOpenRouter: () => signInToOpenRouter(dependencies),
    fetchOllamaStatus: () => fetchLocalModelStatus(dependencies),
    pullOllamaModel: (name) => pullLocalModel(dependencies, name, (progress) => notify('ollamaPullProgress', progress)),
    cancelOllamaPull: (name) => localModels.cancelPull(name),
    deleteOllamaModel: (name) => deleteLocalModel(dependencies, name),
    listMcpServers: () => listMcpServers(dependencies),
    addMcpServer: (draft) => addMcpServer(dependencies, draft),
    updateMcpServer: (currentName, draft) => updateMcpServer(dependencies, currentName, draft),
    deleteMcpServer: (name) => deleteMcpServer(dependencies, name),
    listRecommendedConnectors: () => listRecommendedConnectors(dependencies),
    addRecommendedConnector: (connectorId) => addRecommendedConnector(dependencies, connectorId),
    listSavedCodeViewerThemes: () => listSavedThemes(dependencies),
    saveCodeViewerTheme: (theme) => saveTheme(dependencies, theme),
    resetCodeViewerTheme: (themeId) => resetTheme(dependencies, themeId),
    createCodeViewerTheme: (theme) => createTheme(dependencies, theme),
    importCodeViewerTheme: () => importTheme(dependencies),
    exportCodeViewerTheme: (theme) => exportTheme(dependencies, theme),
    deleteCodeViewerTheme: (themeId) => deleteTheme(dependencies, themeId),
    listMemories: () => listMemories(dependencies),
    readMemory: (fileName) => readMemory(dependencies, fileName),
    writeMemory: (fileName, content) => writeMemory(dependencies, fileName, content),
    createMemory: (memory) => createMemory(dependencies, memory),
    deleteMemory: (fileName) => deleteMemory(dependencies, fileName),
    listSessionHistory: () => listSessionHistory(dependencies),
    deleteSession: (sessionId, title) => deleteSession(dependencies, sessionId, title),
    scanImport: () => scanImport(dependencies),
    applyImport: (itemIds) => applyImport(dependencies, itemIds),

    openExternal: (url) => openExternalUrl(url),
    openLogFolder: () => openFolder(folderOpener, dependencies.logFolder, 'errors.log.folderGone'),
    openThirdPartyLicenses: () => openThirdPartyLicenses(folderOpener, dependencies.thirdPartyLicensesPaths),
  };

  async function moveProject(projectId: string, draft: MoveProjectDraft) {
    if (approvals.has(projectId)) throw new UserFacingError('errors.agents.planApprovalSending');
    if (moving.has(projectId)) throw new UserFacingError('errors.projects.moveInProgress');
    moving.add(projectId);
    try {
      return await moveProjectWorktree(
        {
          ...dependencies,
          runSetupCommand: async ({ command, cwd }) => {
            await runCommand(dependencies.system.userShell, ['-l', '-c', command], { cwd });
          },
          writeBrief: (project) => writeProjectBrief(dependencies, project),
          stopRunningTasks: (id) => stopRunningTasksForProject(dependencies, id),
          restartTasks: (taskIds) => {
            for (const taskId of taskIds) void runTask(dependencies, taskId).catch(() => {});
          },
        },
        projectId,
        draft,
      );
    } finally {
      moving.delete(projectId);
    }
  }

  async function approveFeaturePlan(projectId: string, sessionId: string, reviewedPlan: string): Promise<void> {
    if (moving.has(projectId)) throw new UserFacingError('errors.projects.moveInProgress');
    approvals.set(projectId, (approvals.get(projectId) ?? 0) + 1);
    try {
      await approveReviewedPlan(dependencies, projectId, sessionId, reviewedPlan);
    } finally {
      const remaining = approvals.get(projectId)! - 1;
      if (remaining === 0) approvals.delete(projectId);
      else approvals.set(projectId, remaining);
    }
  }
}
