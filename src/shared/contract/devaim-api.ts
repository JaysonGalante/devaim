import type { AppNotification } from './notifications.ts';
import type { CoreSkillDraft, CoreSkillView } from './skills.ts';
import type {
  AccountsSummary,
  ClaudeSubscriptionSetup,
  ConnectorSummary,
  McpServerDraft,
  McpServerDraftProblem,
  McpServerSummary,
  ModelList,
  ModelProviderList,
  OllamaStatus,
  ProviderOAuthAttempt,
  ProviderOAuthStatus,
  ProviderSignInMethod,
  PullProgress,
  PullResult,
  RecommendedConnectorSummary,
  ReviewSummary,
  SessionSummary,
  VertexStatus,
} from './agents.ts';
import type { AddedCodeViewerTheme, CodeViewerTheme, NewCodeViewerTheme } from './code-viewer-themes.ts';
import type {
  ConversationEntry,
  DevaimRequest,
  FoundFile,
  MessageDraft,
  NumberedChange,
  OpenedConversation,
  PermissionAnswer,
  ProjectMedia,
  QuestionAnswers,
} from './conversations.ts';
import type {
  BranchChanges,
  ChangedFile,
  ChangesPlace,
  DiffOfFile,
  DiffScope,
  GitTree,
  ProjectBranch,
  RepositoryPullRequests,
} from './git.ts';
import type { ImportItemId, ImportResult, ImportScan } from './imports.ts';
import type { AssignedIssues, Issue, IssuePreview } from './issues.ts';
import type { ConfluenceTree, FigmaLink, FigmaMockups, MemoryList, NewMemory } from './knowledge.ts';
import type {
  DevaimFileChange,
  FolderChanges,
  FolderDeletion,
  FolderDraft,
  MoveProjectDraft,
  MoveProjectResult,
  Project,
  ProjectActivity,
  ProjectChanges,
  ProjectDraft,
  ProjectFolder,
  ProjectType,
  ProjectTypeLabels,
} from './projects.ts';
import type { PublishedComment, ReportImageUpload, ReviewPublication } from './reviews.ts';
import type {
  QuickPromptContextChoice,
  QuickPromptFile,
  QuickPromptHandoff,
  QuickPromptHandoffReference,
  QuickPromptSettings,
  QuickPromptSummary,
  QuickPromptView,
} from './quick-prompts.ts';
import type { TaskFields, TaskView } from './scheduling.ts';
import type { RepositoryDraft, Settings, SettingsChanges } from './settings.ts';
import type { TerminalDataEvent, TerminalExitEvent, TerminalStartRequest, TerminalStartResult } from './terminals.ts';
import type { UpdateNextStep, UpdateState } from './updates.ts';
import type { Language } from '../i18n/languages.ts';
import type { Text } from '../i18n/text.ts';

export interface AppState {
  settings: Settings;
  projects: Project[];
  folders: ProjectFolder[];
  projectTypes: ProjectTypeLabels;
  savedCodeViewerThemes: CodeViewerTheme[];
}

export interface InvokeApi {
  loadApp(): Promise<AppState>;
  fetchSettings(): Promise<Settings>;
  listProjects(): Promise<Project[]>;
  listFolders(): Promise<ProjectFolder[]>;
  fetchProjectTypes(): Promise<ProjectTypeLabels>;
  updateSettings(changes: SettingsChanges): Promise<Settings>;
  addRepository(draft: RepositoryDraft): Promise<Settings>;
  updateRepository(repositoryId: string, draft: RepositoryDraft): Promise<Settings>;
  removeRepository(repositoryId: string): Promise<Settings>;
  setDefaultRepository(repositoryId: string): Promise<Settings>;
  listModels(refresh: boolean): Promise<ModelList>;
  listQuickPromptModels(): Promise<ModelList>;

  fetchIssuePreview(reference: string, repositoryId?: string): Promise<IssuePreview>;
  buildTitlePreview(title: string, repositoryId?: string): Promise<IssuePreview>;
  suggestBranches(issue: Issue, repositoryId?: string): Promise<Record<ProjectType, string>>;
  fetchAssignedIssues(): Promise<AssignedIssues>;
  createProject(draft: ProjectDraft): Promise<Project>;
  moveProject(projectId: string, draft: MoveProjectDraft): Promise<MoveProjectResult>;
  updateProject(projectId: string, changes: ProjectChanges): Promise<Project>;
  refreshIssue(projectId: string): Promise<void>;
  deleteProject(projectId: string): Promise<boolean>;
  removeTrackedBranch(projectId: string, worktreePath: string): Promise<Project>;
  createFolder(draft: FolderDraft): Promise<ProjectFolder>;
  updateFolder(folderId: string, changes: FolderChanges): Promise<ProjectFolder>;
  deleteFolder(folderId: string): Promise<FolderDeletion | null>;
  revealProject(projectId: string): Promise<void>;
  // What the agents of each project do, by the id of the project.
  fetchProjectActivities(): Promise<Record<string, ProjectActivity>>;
  listConnectors(projectId: string): Promise<ConnectorSummary[]>;
  listReviews(projectId: string): Promise<ReviewSummary[]>;
  fetchFunctionalReviewPublication(projectId: string): Promise<ReviewPublication | null>;
  publishFunctionalReview(projectId: string): Promise<PublishedComment>;
  createFunctionalReviewImage(projectId: string, image: ReportImageUpload): Promise<string>;

  readDevaimFile(projectId: string, fileName: string): Promise<string | null>;
  writeDevaimFile(projectId: string, fileName: string, content: string): Promise<void>;
  createInvestigationImage(projectId: string, image: ReportImageUpload): Promise<string>;

  // Those of the project itself first.
  fetchBranches(projectId: string): Promise<ProjectBranch[]>;
  // How many files are not committed yet in each worktree of the project, by its path.
  countUncommittedFiles(projectId: string): Promise<Record<string, number>>;
  fetchChanges(projectId: string, place?: ChangesPlace): Promise<BranchChanges>;
  fetchDiff(projectId: string, file: ChangedFile, scope: DiffScope, place?: ChangesPlace): Promise<DiffOfFile>;
  // Without the repositories that are not on GitHub. None when this computer has no GitHub CLI.
  fetchPullRequests(projectId: string): Promise<RepositoryPullRequests[]>;
  // The last ones only, of the branches that every project has in the repository. Null when it is not on GitHub, or when this
  // computer has no GitHub CLI.
  fetchRepositoryPullRequests(repositoryId: string): Promise<RepositoryPullRequests | null>;
  fetchGitTree(projectId: string): Promise<GitTree>;

  syncConfluence(projectId: string): Promise<ConfluenceTree | null>;
  readConfluenceTree(projectId: string): Promise<ConfluenceTree | null>;
  pushConfluencePage(projectId: string, pageId: string): Promise<ConfluenceTree | null>;
  discardConfluenceChanges(projectId: string, pageId: string): Promise<ConfluenceTree | null>;
  createConfluencePageImage(projectId: string, pageId: string, image: ReportImageUpload): Promise<string>;

  listFigmaLinks(projectId: string): Promise<FigmaLink[]>;
  fetchFigmaMockups(link: FigmaLink): Promise<FigmaMockups>;

  startTerminal(request: TerminalStartRequest): Promise<TerminalStartResult>;
  stopTerminal(sessionId: string): Promise<void>;
  // A message that devaim wrote for the user, such as a fix to implement. The agent reads it as one of the user.
  sendToAgent(projectId: string, message: string, request: DevaimRequest): Promise<void>;

  // Starts the agent of the project, unless it runs. The changes then come with conversationChanged.
  openConversation(projectId: string): Promise<OpenedConversation>;
  // Ends the agent, whatever it does, and starts it again on the same conversation.
  restartAgent(projectId: string): Promise<OpenedConversation>;
  // Leaves the conversation of the project for a new one, which is empty until the user starts it. OpenCode keeps the last one.
  startNewConversation(projectId: string): Promise<OpenedConversation>;
  // Starts an empty conversation: the agent reads the brief, and follows it.
  startOnBrief(projectId: string): Promise<void>;
  retryQuickPromptHandoff(projectId: string, deliveryId: string): Promise<void>;
  // The first message of a conversation also tells the agent where the brief is.
  sendMessage(projectId: string, draft: MessageDraft): Promise<void>;
  approveFeaturePlan(projectId: string, sessionId: string, reviewedPlan: string): Promise<void>;
  // The agent of the config that reads the next message.
  switchAgent(projectId: string, agentId: string): Promise<void>;
  findProjectFiles(projectId: string, query: string): Promise<FoundFile[]>;
  // The pictures, the videos and the sounds of the folder of the project, among the files that the agent names.
  findProjectMedia(projectId: string, names: string[]): Promise<ProjectMedia[]>;
  // What a sub-agent of the project was asked, said and did so far.
  readSubAgent(projectId: string, subAgentId: string): Promise<ConversationEntry[]>;
  takeBackMessage(projectId: string, messageId: string): Promise<void>;
  stopAgent(projectId: string): Promise<void>;
  answerPermission(projectId: string, requestId: string, answer: PermissionAnswer): Promise<void>;
  // Null when the user dismisses the questions.
  answerQuestions(projectId: string, requestId: string, answers: QuestionAnswers | null): Promise<void>;

  listQuickPrompts(): Promise<QuickPromptSummary[]>;
  readQuickPrompt(id: string): Promise<QuickPromptView>;
  createQuickPrompt(originProjectId: string | null): Promise<QuickPromptView>;
  chooseQuickPromptContext(id: string, choice: QuickPromptContextChoice): Promise<QuickPromptView>;
  updateQuickPromptSettings(id: string, settings: QuickPromptSettings): Promise<QuickPromptView>;
  retryQuickPromptSave(id: string): Promise<QuickPromptView>;
  sendQuickPrompt(id: string, message: string, submissionId: string): Promise<QuickPromptView | null>;
  stopQuickPrompt(id: string): Promise<void>;
  answerQuickPromptPermission(id: string, requestId: string, answer: PermissionAnswer): Promise<void>;
  readQuickPromptFile(id: string, citation: string): Promise<QuickPromptFile | null>;
  deleteQuickPrompt(id: string): Promise<boolean>;
  previewQuickPromptHandoff(id: string): Promise<QuickPromptHandoff>;
  addQuickPromptToProject(reference: QuickPromptHandoffReference): Promise<string>;

  listTasks(): Promise<TaskView[]>;
  createTask(fields: TaskFields): Promise<TaskView>;
  updateTask(taskId: string, changes: Partial<TaskFields>): Promise<TaskView>;
  deleteTask(taskId: string): Promise<boolean>;
  runTask(taskId: string): Promise<void>;
  readTaskLog(taskId: string): Promise<string | null>;

  fetchAccounts(): Promise<AccountsSummary>;
  logOutOfClaudeCode(): Promise<AccountsSummary>;
  listModelProviders(): Promise<ModelProviderList>;
  logOutOfProvider(providerId: string): Promise<ModelProviderList>;
  setProviderEnabled(providerId: string, isEnabled: boolean): Promise<Settings>;
  fetchVertexStatus(): Promise<VertexStatus>;
  fetchClaudeSubscription(): Promise<ClaudeSubscriptionSetup>;
  connectClaudeSubscription(): Promise<ClaudeSubscriptionSetup>;
  disconnectClaudeSubscription(): Promise<ClaudeSubscriptionSetup>;
  saveProviderKey(providerId: string, key: string): Promise<ModelProviderList>;
  saveProviderKeyFromClipboard(providerId: string): Promise<ModelProviderList>;
  fetchProviderSignInMethods(providerId: string): Promise<ProviderSignInMethod[]>;
  connectProviderWithApiKey(providerId: string, key: string, answers?: Record<string, string>): Promise<ModelProviderList>;
  startProviderOAuthSignIn(providerId: string, methodId: string, answers?: Record<string, string>): Promise<ProviderOAuthAttempt>;
  pollProviderOAuthSignIn(attemptId: string): Promise<ProviderOAuthStatus>;
  completeProviderOAuthSignIn(attemptId: string, code: string): Promise<ModelProviderList>;
  cancelProviderOAuthSignIn(attemptId: string): Promise<void>;
  signInToOpenRouter(): Promise<ModelProviderList>;
  fetchOllamaStatus(): Promise<OllamaStatus>;
  pullOllamaModel(name: string): Promise<PullResult>;
  cancelOllamaPull(name: string): Promise<void>;
  deleteOllamaModel(name: string): Promise<boolean>;
  listMcpServers(): Promise<McpServerSummary[]>;
  addMcpServer(draft: McpServerDraft): Promise<McpServerDraftProblem | null>;
  updateMcpServer(currentName: string, draft: McpServerDraft): Promise<McpServerDraftProblem | null>;
  deleteMcpServer(name: string): Promise<boolean>;
  listRecommendedConnectors(): Promise<RecommendedConnectorSummary[]>;
  addRecommendedConnector(connectorId: string): Promise<RecommendedConnectorSummary[]>;
  listMemories(): Promise<MemoryList>;
  readMemory(fileName: string): Promise<string>;
  writeMemory(fileName: string, content: string): Promise<void>;
  createMemory(memory: NewMemory): Promise<string>;
  deleteMemory(fileName: string): Promise<boolean>;
  // The themes of the code that the user made, and those of devaim that the user changed. The window has the others. Each change
  // gives them all again.
  listSavedCodeViewerThemes(): Promise<CodeViewerTheme[]>;
  saveCodeViewerTheme(theme: CodeViewerTheme): Promise<CodeViewerTheme[]>;
  // Gives its own colors back to a theme of devaim.
  resetCodeViewerTheme(themeId: string): Promise<CodeViewerTheme[]>;
  createCodeViewerTheme(theme: NewCodeViewerTheme): Promise<AddedCodeViewerTheme>;
  // Both ask for the file with a dialog of the system, and answer null when the user closes it, or keeps the
  // file that the export would replace. The export gives the path of the file.
  importCodeViewerTheme(): Promise<AddedCodeViewerTheme | null>;
  exportCodeViewerTheme(theme: CodeViewerTheme): Promise<string | null>;
  // Null when the user does not confirm. The settings go back to Auto when they had this theme.
  deleteCodeViewerTheme(themeId: string): Promise<CodeViewerTheme[] | null>;
  listSessionHistory(): Promise<SessionSummary[]>;
  deleteSession(sessionId: string, title: Text): Promise<boolean>;
  scanImport(): Promise<ImportScan>;
  applyImport(itemIds: ImportItemId[]): Promise<ImportResult[] | null>;

  openExternal(url: string): Promise<void>;
  openLogFolder(): Promise<void>;
  openThirdPartyLicenses(): Promise<void>;
  listNotifications(): Promise<AppNotification[]>;
  markNotificationsRead(): Promise<AppNotification[]>;
  deleteNotifications(): Promise<void>;
  listCoreSkills(): Promise<CoreSkillView[]>;
  addCoreSkill(draft: CoreSkillDraft): Promise<CoreSkillView[]>;
  removeCoreSkill(skillId: string): Promise<CoreSkillView[]>;
  setCoreSkillEnabled(skillId: string, isEnabled: boolean): Promise<CoreSkillView[]>;
  syncCoreSkills(): Promise<CoreSkillView[]>;
  fetchUpdateState(): Promise<UpdateState>;
  checkForUpdate(): Promise<UpdateState>;
  downloadUpdate(): Promise<UpdateNextStep>;
}

export interface SendApi {
  writeTerminal(sessionId: string, data: string): void;
  resizeTerminal(sessionId: string, cols: number, rows: number): void;
  // An error that no screen caught. info says what the window did, such as a render function.
  logWindowError(info: string, description: string): void;
}

export interface DevaimEvents {
  terminalData: TerminalDataEvent;
  terminalExit: TerminalExitEvent;
  // In the order of their numbers.
  conversationChanged: { projectId: string; changes: NumberedChange[] };
  // The conversation closed: its agent ended by itself, or devaim ended it. Opening it again starts the agent.
  conversationEnded: { projectId: string };
  quickPromptChanged: { id: string; view: QuickPromptView | null };
  projectUpdated: Project;
  projectActivityChanged: { projectId: string; activity: ProjectActivity };
  devaimFileChanged: DevaimFileChange;
  // The agent, the user or a sync wrote or deleted images of the copied pages.
  confluenceImagesChanged: { projectId: string };
  taskUpdated: TaskView;
  settingsUpdated: Settings;
  ollamaPullProgress: PullProgress;
  notificationAdded: AppNotification;
  notificationOpened: AppNotification;
  coreSkillsSynced: { checkedAt: string };
  updateChecked: UpdateState;
}

export type EventApi = {
  [Event in keyof DevaimEvents as `on${Capitalize<Event>}`]: (listener: (payload: DevaimEvents[Event]) => void) => () => void;
};

export type DevaimApi = InvokeApi & SendApi & EventApi & { appLanguage: Language; platform: string };

// What the main process answers to a call. A failure is an answer too: Electron prints each handler that rejects, with all
// that its error holds, such as the key in an MCP server.
export type InvokeAnswer = { value: unknown } | { error: string };

export type InvokeHandlers = {
  [Method in keyof InvokeApi]: (
    ...args: Parameters<InvokeApi[Method]>
  ) => ReturnType<InvokeApi[Method]> | Awaited<ReturnType<InvokeApi[Method]>>;
};

export type SendHandlers = { [Method in keyof SendApi]: (...args: Parameters<SendApi[Method]>) => void };

const INVOKE_METHOD_SET: Record<keyof InvokeApi, true> = {
  loadApp: true,
  fetchSettings: true,
  listProjects: true,
  listFolders: true,
  fetchProjectTypes: true,
  updateSettings: true,
  addRepository: true,
  updateRepository: true,
  removeRepository: true,
  setDefaultRepository: true,
  listModels: true,
  listQuickPromptModels: true,
  fetchIssuePreview: true,
  buildTitlePreview: true,
  suggestBranches: true,
  fetchAssignedIssues: true,
  createProject: true,
  moveProject: true,
  updateProject: true,
  refreshIssue: true,
  deleteProject: true,
  removeTrackedBranch: true,
  createFolder: true,
  updateFolder: true,
  deleteFolder: true,
  revealProject: true,
  fetchProjectActivities: true,
  listConnectors: true,
  listReviews: true,
  fetchFunctionalReviewPublication: true,
  publishFunctionalReview: true,
  createFunctionalReviewImage: true,
  readDevaimFile: true,
  writeDevaimFile: true,
  createInvestigationImage: true,
  fetchBranches: true,
  countUncommittedFiles: true,
  fetchChanges: true,
  fetchDiff: true,
  fetchPullRequests: true,
  fetchRepositoryPullRequests: true,
  fetchGitTree: true,
  syncConfluence: true,
  readConfluenceTree: true,
  pushConfluencePage: true,
  discardConfluenceChanges: true,
  createConfluencePageImage: true,
  listFigmaLinks: true,
  fetchFigmaMockups: true,
  startTerminal: true,
  stopTerminal: true,
  sendToAgent: true,
  openConversation: true,
  restartAgent: true,
  startNewConversation: true,
  startOnBrief: true,
  retryQuickPromptHandoff: true,
  sendMessage: true,
  approveFeaturePlan: true,
  switchAgent: true,
  findProjectFiles: true,
  findProjectMedia: true,
  readSubAgent: true,
  takeBackMessage: true,
  stopAgent: true,
  answerPermission: true,
  answerQuestions: true,
  listQuickPrompts: true,
  readQuickPrompt: true,
  createQuickPrompt: true,
  chooseQuickPromptContext: true,
  updateQuickPromptSettings: true,
  retryQuickPromptSave: true,
  sendQuickPrompt: true,
  stopQuickPrompt: true,
  answerQuickPromptPermission: true,
  readQuickPromptFile: true,
  deleteQuickPrompt: true,
  previewQuickPromptHandoff: true,
  addQuickPromptToProject: true,
  listTasks: true,
  createTask: true,
  updateTask: true,
  deleteTask: true,
  runTask: true,
  readTaskLog: true,
  fetchAccounts: true,
  logOutOfClaudeCode: true,
  listModelProviders: true,
  logOutOfProvider: true,
  setProviderEnabled: true,
  fetchVertexStatus: true,
  fetchClaudeSubscription: true,
  connectClaudeSubscription: true,
  disconnectClaudeSubscription: true,
  saveProviderKey: true,
  saveProviderKeyFromClipboard: true,
  fetchProviderSignInMethods: true,
  connectProviderWithApiKey: true,
  startProviderOAuthSignIn: true,
  pollProviderOAuthSignIn: true,
  completeProviderOAuthSignIn: true,
  cancelProviderOAuthSignIn: true,
  signInToOpenRouter: true,
  fetchOllamaStatus: true,
  pullOllamaModel: true,
  cancelOllamaPull: true,
  deleteOllamaModel: true,
  listMcpServers: true,
  addMcpServer: true,
  updateMcpServer: true,
  deleteMcpServer: true,
  listRecommendedConnectors: true,
  addRecommendedConnector: true,
  listMemories: true,
  readMemory: true,
  writeMemory: true,
  createMemory: true,
  deleteMemory: true,
  listSavedCodeViewerThemes: true,
  saveCodeViewerTheme: true,
  resetCodeViewerTheme: true,
  createCodeViewerTheme: true,
  importCodeViewerTheme: true,
  exportCodeViewerTheme: true,
  deleteCodeViewerTheme: true,
  listSessionHistory: true,
  deleteSession: true,
  scanImport: true,
  applyImport: true,
  openExternal: true,
  openLogFolder: true,
  openThirdPartyLicenses: true,
  listNotifications: true,
  markNotificationsRead: true,
  deleteNotifications: true,
  listCoreSkills: true,
  addCoreSkill: true,
  removeCoreSkill: true,
  setCoreSkillEnabled: true,
  syncCoreSkills: true,
  fetchUpdateState: true,
  checkForUpdate: true,
  downloadUpdate: true,
};
const SEND_METHOD_SET: Record<keyof SendApi, true> = { writeTerminal: true, resizeTerminal: true, logWindowError: true };
const EVENT_SET: Record<keyof DevaimEvents, true> = {
  terminalData: true,
  terminalExit: true,
  conversationChanged: true,
  quickPromptChanged: true,
  conversationEnded: true,
  projectUpdated: true,
  projectActivityChanged: true,
  devaimFileChanged: true,
  confluenceImagesChanged: true,
  taskUpdated: true,
  settingsUpdated: true,
  ollamaPullProgress: true,
  notificationAdded: true,
  notificationOpened: true,
  coreSkillsSynced: true,
  updateChecked: true,
};

export const INVOKE_METHODS = Object.keys(INVOKE_METHOD_SET) as Array<keyof InvokeApi>;
export const SEND_METHODS = Object.keys(SEND_METHOD_SET) as Array<keyof SendApi>;
export const EVENT_NAMES = Object.keys(EVENT_SET) as Array<keyof DevaimEvents>;
export const APP_LANGUAGE_CHANNEL = 'appLanguage';

export function buildEventSubscriberName(event: keyof DevaimEvents): keyof EventApi {
  return `on${event.charAt(0).toUpperCase()}${event.slice(1)}` as keyof EventApi;
}

export type DevaimMethod = keyof InvokeApi | keyof SendApi | keyof EventApi;

// The adapter of a port in the window: it passes each call and event of the port to the same method of window.devaim,
// with all its arguments, and offers no other method.
export function pickDevaimMethods<Method extends DevaimMethod>(api: DevaimApi, methods: readonly Method[]): Pick<DevaimApi, Method> {
  return Object.fromEntries(
    methods.map((method) => [method, (...args: unknown[]) => (api[method] as (...args: unknown[]) => unknown)(...args)]),
  ) as Pick<DevaimApi, Method>;
}
