import os from 'node:os';
import path from 'node:path';
import { type BrowserWindow, app, clipboard, dialog, powerMonitor, safeStorage, shell } from 'electron';
import type { AppNotification, DevaimEvents, Project, ProjectFolder, ScheduledTask, SkillSync } from '#shared/contract';
import { resolveOpencodeConfigDirectory } from './agents/domain/opencode-config-directory.ts';
import { createAgentInstructionsFile, createFeaturePlanInstructionsFile } from './agents/infrastructure/agent-instructions-file.ts';
import { createModelCatalogStore } from './agents/infrastructure/model-catalog-store.ts';
import { createOpenConversations } from './conversations/application/open-conversations.ts';
import { createConversationListener } from './conversations/application/tell-conversations.ts';
import { createProjectMediaFiles } from './conversations/infrastructure/project-media-files.ts';
import { createConfluenceMirror } from './confluence/infrastructure/confluence-mirror.ts';
import { createLog } from './diagnostics/application/log.ts';
import { type SecretRemover, createSecretRemover, listSecretVariables } from './diagnostics/domain/remove-secrets.ts';
import { createLogFile } from './diagnostics/infrastructure/log-file.ts';
import { CLAUDE_INSTALLER_URL, createClaudeCli, createClaudeExecutableFinder } from './integrations/claude-cli.ts';
import { createConfluenceClient } from './integrations/confluence-client.ts';
import { FIGMA_API_URL, createFigmaClient } from './integrations/figma-client.ts';
import { buildModelListConfigContent } from './agents/application/agent-config.ts';
import { createClaudeConnectionState } from './agents/application/claude-subscription.ts';
import { fetchProviderEnvironment } from './agents/application/provider-accounts.ts';
import { createProviderSignInSessions } from './agents/application/provider-sign-in.ts';
import { createGoogleCloudCli } from './integrations/google-cloud-cli.ts';
import { OPENROUTER_URL, createOpenRouterSignIn } from './integrations/openrouter-sign-in.ts';
import { createGitBranches } from './integrations/git-branches.ts';
import { createGitChanges } from './integrations/git-changes.ts';
import { createGitCli } from './integrations/git-cli.ts';
import { createGitPromptFiles } from './integrations/git-prompt-files.ts';
import projectPullRequestsQuery from './integrations/project-pull-requests.graphql?raw';
import { createGithubCli } from './integrations/github-cli.ts';
import { createGithubPublisher } from './integrations/github-publisher.ts';
import { createGithubPullRequests } from './integrations/github-pull-requests.ts';
import { OLLAMA_URL, createOllamaClient } from './integrations/ollama-client.ts';
import { logOpencodeCalls } from './integrations/opencode-call-log.ts';
import { createOpencodeCli } from './integrations/opencode-cli.ts';
import { createOpencodeDatabaseGate } from './integrations/opencode-database-gate.ts';
import { createOpencodeHarness } from './integrations/opencode-harness.ts';
import { createOpencodeQuickPrompts } from './integrations/opencode-quick-prompts.ts';
import { TRELLO_API_URL, createTrelloClient } from './integrations/trello-client.ts';
import { createThemeFileStore } from './code-viewer-themes/infrastructure/theme-file-store.ts';
import { createUserFiles } from './code-viewer-themes/infrastructure/user-files.ts';
import { createMemoryFileStore } from './memories/infrastructure/memory-file-store.ts';
import { createClaudeCodeSource } from './migration/infrastructure/claude-code-source.ts';
import { createOpencodeConfigTarget } from './migration/infrastructure/opencode-config-target.ts';
import { handleDevaimFileTrackedBranches } from './projects/application/tracked-branches.ts';
import { createDevaimFileWatcher } from './projects/infrastructure/devaim-file-watcher.ts';
import { createDevaimFileStore } from './projects/infrastructure/devaim-files.ts';
import { buildGateway as buildConfluenceGateway } from './confluence/application/confluence-pages.ts';
import { createQuickPrompts } from './quick-prompts/application/quick-prompts.ts';
import { servePromptTools } from './quick-prompts/infrastructure/prompt-broker.ts';
import promptInstructions from './quick-prompts/infrastructure/prompt-instructions.md?raw';
import promptPlugin from './quick-prompts/infrastructure/prompt-plugin.ts?raw';
import { createReportImageFiles } from './reviews/infrastructure/report-image-files.ts';
import { createTaskProcessRunner } from './scheduling/infrastructure/task-process-runner.ts';
import type { SettingsStore } from './settings/application/ports.ts';
import { createSettingsStore } from './settings/infrastructure/settings-store.ts';
import { createWindowTheme } from './settings/infrastructure/window-theme.ts';
import { createConfirmationDialog } from './shared/infrastructure/confirmation-dialog.ts';
import { createFileDialogs } from './shared/infrastructure/file-dialogs.ts';
import { openExternalUrl } from './shared/infrastructure/external-url.ts';
import { createJsonCollection } from './shared/infrastructure/json-collection.ts';
import { createSystemGateway } from './shared/infrastructure/system.ts';
import { tellActivityOfFileChange } from './terminals/application/project-activities.ts';
import { createPtySessions } from './terminals/infrastructure/pty-sessions.ts';
import { writeOpencodePlugin, writeOpencodeTool } from './agents/infrastructure/opencode-plugin.ts';
import activityPlugin from './agents/infrastructure/plugins/activity-plugin.ts?raw';
import todoInstructions from './agents/infrastructure/plugins/todo-instructions.md?raw';
import todoPlugin from './agents/infrastructure/plugins/todo-plugin.ts?raw';
import { notifyUserOfFileChange } from './notifications/application/notify-user.ts';
import { createDesktopNotifier } from './notifications/infrastructure/desktop-notifier.ts';
import { createBundledSkills } from './skills/infrastructure/bundled-skills.ts';
import { createCoreSkillStore } from './skills/infrastructure/core-skill-store.ts';
import { createSyncedSkillFolders } from './skills/infrastructure/synced-skill-folders.ts';
import { createInstallerFiles } from './updates/infrastructure/installer-files.ts';
import { createUpdateCheckStore } from './updates/infrastructure/update-check-store.ts';

export type Dependencies = ReturnType<typeof createDependencies>;

export function createDiagnostics() {
  const secrets = createSecretRemover({ homedir: os.homedir() });
  for (const value of listSecretVariables(process.env)) secrets.remember(value);
  const logFolder = path.join(app.getPath('userData'), 'logs');
  const file = createLogFile({ directory: logFolder });
  return { secrets, logFolder, log: createLog({ file, secrets, now: () => new Date() }) };
}

// Each secret that devaim saves or reads goes through the encryption, where the log learns what it must never hold.
export function createAppSettings(secrets: Pick<SecretRemover, 'remember'>) {
  return createSettingsStore({
    platform: process.platform,
    filePath: () => path.join(app.getPath('userData'), 'settings.json'),
    environment: { homedir: os.homedir(), locale: app.getLocale(), variables: process.env },
    encryption: {
      isAvailable: () => safeStorage.isEncryptionAvailable(),
      encrypt: (value) => safeStorage.encryptString(secrets.remember(value)).toString('base64'),
      decrypt: (encrypted) => secrets.remember(safeStorage.decryptString(Buffer.from(encrypted, 'base64'))),
    },
  });
}

export function createDependencies({
  window,
  settings,
  secrets,
  logFolder,
  opencodeBinaryPath,
}: {
  window: BrowserWindow;
  settings: SettingsStore;
  secrets: Pick<SecretRemover, 'remember'>;
  logFolder: string;
  opencodeBinaryPath: string;
}) {
  const userDataPath = (...segments: string[]) => path.join(app.getPath('userData'), ...segments);
  const system = createSystemGateway();
  const fetchLanguage = () => settings.fetchAppLanguage();
  const confirmation = createConfirmationDialog(window, fetchLanguage);
  const notify = <Event extends keyof DevaimEvents>(event: Event, payload: DevaimEvents[Event]) => {
    // Electron writes an error for each event sent to a page that ended, which would push the reason out of the log.
    if (!window.isDestroyed() && !window.webContents.isCrashed()) window.webContents.send(event, payload);
  };
  const devaimFiles = createDevaimFileStore();
  const terminals = createPtySessions();
  const notifications = createJsonCollection<AppNotification>({
    filePath: () => userDataPath('notifications.json'),
    itemLabel: 'notification',
    insertPosition: 'first',
  });
  const desktopNotifier = createDesktopNotifier({
    window,
    fetchLanguage,
    onOpen: (notification) => notify('notificationOpened', notification),
  });
  const notificationDependencies = { settings, notifications, desktopNotifier, notify };
  const projects = createJsonCollection<Project>({
    filePath: () => userDataPath('projects.json'),
    itemLabel: 'project',
    insertPosition: 'first',
  });
  const git = createGitCli();
  const openConversations = createOpenConversations({ onEnd: (projectId) => conversationListener.onEnd(projectId) });
  const activityDependencies = { projects, terminals, devaimFiles, openConversations, notify };
  const conversationListener = createConversationListener({
    ...notificationDependencies,
    ...activityDependencies,
    worktrees: git,
    system,
  });
  const github = createGithubCli();
  const trello = createTrelloClient(
    () => ({ apiKey: secrets.remember(settings.fetch().trelloApiKey), token: settings.fetchSecret('trelloToken') }),
    process.env.DEVAIM_TRELLO_API_URL || TRELLO_API_URL,
  );
  const figma = createFigmaClient(() => settings.fetchSecret('figmaToken'), process.env.DEVAIM_FIGMA_API_URL || FIGMA_API_URL);
  const claude = createClaudeCli({
    homedir: system.homedir,
    installerUrl: process.env.DEVAIM_CLAUDE_INSTALLER_URL || CLAUDE_INSTALLER_URL,
    findExecutable: createClaudeExecutableFinder({ homedir: system.homedir, overridePath: process.env.DEVAIM_CLAUDE_BIN || undefined }),
  });
  const providerEnvironment = () => fetchProviderEnvironment({ settings, claude });
  const localModels = createOllamaClient({ baseUrl: process.env.DEVAIM_OLLAMA_URL || OLLAMA_URL });
  const databaseGate = createOpencodeDatabaseGate();
  const opencode = logOpencodeCalls(
    createOpencodeCli({
      databaseGate,
      binaryPath: opencodeBinaryPath,
      homedir: system.homedir,
      environment: providerEnvironment,
      fetchInitialConfigContent: () => buildModelListConfigContent({ settings, localModels }),
    }),
  );
  const googleCloud = createGoogleCloudCli({ homedir: system.homedir });
  const savedModelCatalog = createModelCatalogStore({ filePath: () => userDataPath('model-catalog.json'), appVersion: app.getVersion() });
  const agentInstructions = createAgentInstructionsFile(() => userDataPath('agent-instructions.md'));
  const memoryFiles = createMemoryFileStore({ directory: () => userDataPath('memories') });
  const confluenceMirror = createConfluenceMirror(devaimFiles);
  const quickPrompts = createQuickPrompts({
    settings,
    projects,
    system,
    github,
    trello,
    confirmation,
    confluence: () => buildConfluenceGateway({ settings, createConfluenceGateway: createConfluenceClient }),
    files: createGitPromptFiles(),
    records: createJsonCollection({
      filePath: () => userDataPath('quick-prompts.json'),
      itemLabel: 'quick prompt',
      insertPosition: 'first',
    }),
    runner: createOpencodeQuickPrompts({
      dependencies: { settings, opencode, localModels, claude, system },
      root: userDataPath('quick-prompt-runtime'),
      plugin: writeOpencodeTool(userDataPath('opencode-plugins', 'devaim-quick-prompt'), {
        source: promptPlugin,
        instructions: promptInstructions,
      }),
      databaseGate,
      serve: servePromptTools,
    }),
    changed: (id, view) => notify('quickPromptChanged', { id, view }),
  });

  return {
    system,
    settings,
    secrets,
    logFolder,
    thirdPartyLicensesPaths: { resourcesPath: process.resourcesPath, appPath: app.getAppPath() },
    windowTheme: createWindowTheme(window, process.platform),
    notify,
    git,
    gitBranches: createGitBranches(),
    gitChanges: createGitChanges(),
    worktrees: git,
    github,
    githubPullRequests: createGithubPullRequests({ query: projectPullRequestsQuery }),
    githubPublisher: createGithubPublisher(),
    trello,
    figma,
    claude,
    opencode,
    harness: createOpencodeHarness({ binaryPath: opencodeBinaryPath, environment: providerEnvironment, databaseGate }),
    openConversations,
    quickPrompts,
    projectMediaFiles: createProjectMediaFiles(),
    conversationListener,
    devaimFiles,
    reportImages: createReportImageFiles(devaimFiles),
    devaimWatcher: createDevaimFileWatcher(
      devaimFiles,
      (change, { previousContent }) => {
        notify('devaimFileChanged', change);
        tellActivityOfFileChange(activityDependencies, change);
        notifyUserOfFileChange({ ...notificationDependencies, projects }, { change, previousContent });
        void handleDevaimFileTrackedBranches({ settings, projects, devaimFiles, worktrees: git, system, notify }, change).catch(() => {});
      },
      (projectId) => notify('confluenceImagesChanged', { projectId }),
    ),
    notifications,
    desktopNotifier,
    coreSkills: createCoreSkillStore({ filePath: () => userDataPath('core-skills.json') }),
    skillSyncs: createJsonCollection<SkillSync>({
      filePath: () => userDataPath('skill-syncs.json'),
      itemLabel: 'skill sync',
      insertPosition: 'last',
    }),
    syncedSkillFolders: createSyncedSkillFolders({ directory: () => userDataPath('skills') }),
    githubFolders: github,
    bundledSkills: createBundledSkills({ appPath: () => app.getAppPath(), copyDirectory: () => userDataPath('shipped-skills') }),
    pluginSkills: claude,
    releases: github,
    updateChecks: createUpdateCheckStore({ filePath: () => userDataPath('update-check.json') }),
    currentVersion: app.getVersion(),
    now: () => new Date(),
    power: { onResume: (listener: () => void) => powerMonitor.on('resume', listener) },
    installerFiles: createInstallerFiles({
      directory: () => userDataPath('updates'),
      shell,
      runningAppImagePath: process.env.APPIMAGE ?? null,
    }),
    installTarget: { platform: process.platform, isAppImage: process.platform === 'linux' && Boolean(process.env.APPIMAGE) },
    reviewPluginUrl: writeOpencodePlugin(userDataPath('opencode-plugins', 'devaim-activity'), activityPlugin),
    todoTool: writeOpencodeTool(userDataPath('opencode-plugins', 'devaim-todo'), { source: todoPlugin, instructions: todoInstructions }),
    projects,
    folders: createJsonCollection<ProjectFolder>({
      filePath: () => userDataPath('folders.json'),
      itemLabel: 'folder',
      insertPosition: 'last',
    }),
    tasks: createJsonCollection<ScheduledTask>({
      filePath: () => userDataPath('scheduled-tasks.json'),
      itemLabel: 'scheduled task',
      insertPosition: 'last',
    }),
    localModels,
    savedModelCatalog,
    terminals,
    agentInstructions,
    featurePlanInstructions: createFeaturePlanInstructionsFile(() => userDataPath('feature-plan-instructions')),
    confluenceMirror,
    createConfluenceGateway: createConfluenceClient,
    userFiles: createUserFiles(),
    fileDialogs: createFileDialogs({ dialog, window, confirmation, platform: process.platform, fetchLanguage }),
    themeFiles: createThemeFileStore({ directory: () => userDataPath('code-viewer-themes') }),
    memoryFiles,
    taskProcesses: createTaskProcessRunner({
      binaryPath: opencodeBinaryPath,
      logDirectory: () => userDataPath('task-runs'),
      environment: providerEnvironment,
      fetchLanguage,
    }),
    googleCloud,
    clipboard: { readText: () => clipboard.readText() },
    openRouter: createOpenRouterSignIn({
      baseUrl: process.env.DEVAIM_OPENROUTER_URL || OPENROUTER_URL,
      openBrowser: (url) => shell.openExternal(url),
    }),
    confirmation,
    accounts: { claude, github, trello, figma, fetchGoogleCloudAccounts: googleCloud.fetchAccounts },
    variables: process.env,
    claudeConnection: createClaudeConnectionState(),
    providerSignInSessions: createProviderSignInSessions(),
    openBrowser: openExternalUrl,
    importSource: createClaudeCodeSource({ homedir: system.homedir, readMcpServers: claude.readMcpServers }),
    opencodeConfig: createOpencodeConfigTarget(resolveOpencodeConfigDirectory(system.homedir, process.env)),
  };
}
