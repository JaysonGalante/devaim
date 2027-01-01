import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { type Pinia, createPinia } from 'pinia';
import { type Component, type App as VueApp, createApp } from 'vue';
import type { Router, RouterHistory } from 'vue-router';
import type { DevaimApi } from '#shared/contract';
import { connectAgents } from './agents/application/queries.ts';
import { AGENT_GATEWAY, type AgentGateway } from './agents/index.ts';
import { createAgentGateway } from './agents/infrastructure/agent-gateway.ts';
import App from './app/App.vue';
import { type AppErrorListener, createErrorHandler, listenToWindowErrors, logUnexpectedError } from './app/error-handler.ts';
import { createAppRouter } from './app/router.ts';
import { useUncaughtErrors } from './app/uncaught-errors.ts';
import { connectCodeViewerThemes } from './code-viewer-themes/application/queries.ts';
import { CODE_VIEWER_THEME_GATEWAY, type CodeViewerThemeGateway } from './code-viewer-themes/index.ts';
import { createCodeViewerThemeGateway } from './code-viewer-themes/infrastructure/code-viewer-theme-gateway.ts';
import { connectConfluence } from './confluence/application/queries.ts';
import { CONFLUENCE_GATEWAY, type ConfluenceGateway } from './confluence/index.ts';
import { createConfluenceGateway } from './confluence/infrastructure/confluence-gateway.ts';
import { DESKTOP_GATEWAY, type DesktopGateway, WINDOW_PREFERENCES } from './desktop/index.ts';
import { createDesktopGateway } from './desktop/infrastructure/desktop-gateway.ts';
import { createWindowPreferences } from './desktop/infrastructure/window-preferences.ts';
import { connectGit } from './git/application/queries.ts';
import { CHANGES_CHOICE_STORE, REVIEW_COMMENT_STORE, VIEWED_FILE_STORE } from './git/application/ports.ts';
import { RUN_HEADER_STORE } from './conversations/application/ports.ts';
import { CONVERSATION_GATEWAY, type ConversationGateway } from './conversations/index.ts';
import { createConversationGateway } from './conversations/infrastructure/conversation-gateway.ts';
import { createRunHeaderStore } from './conversations/infrastructure/run-header-store.ts';
import { GIT_GATEWAY, type GitGateway } from './git/index.ts';
import { createChangesChoiceStore } from './git/infrastructure/changes-choice-store.ts';
import { createGitGateway } from './git/infrastructure/git-gateway.ts';
import { createReviewCommentStore } from './git/infrastructure/review-comment-store.ts';
import { createViewedFileStore } from './git/infrastructure/viewed-file-store.ts';
import { ISSUE_GATEWAY, type IssueGateway } from './issues/index.ts';
import { createIssueGateway } from './issues/infrastructure/issue-gateway.ts';
import { MEMORY_GATEWAY, type MemoryGateway } from './memories/index.ts';
import { createMemoryGateway } from './memories/infrastructure/memory-gateway.ts';
import { connectMigration } from './migration/application/queries.ts';
import { MIGRATION_GATEWAY, type MigrationGateway } from './migration/index.ts';
import { createMigrationGateway } from './migration/infrastructure/migration-gateway.ts';
import { connectMockups } from './mockups/application/queries.ts';
import { MOCKUP_GATEWAY, type MockupGateway } from './mockups/index.ts';
import { createMockupGateway } from './mockups/infrastructure/mockup-gateway.ts';
import { connectNotifications } from './notifications/application/queries.ts';
import { NOTIFICATION_GATEWAY, type NotificationGateway } from './notifications/index.ts';
import { createNotificationGateway } from './notifications/infrastructure/notification-gateway.ts';
import { SEEN_PROJECT_STORE } from './overview/application/ports.ts';
import { createSeenProjectStore } from './overview/infrastructure/seen-project-store.ts';
import { connectProjects, forgetDeletedProjects } from './projects/application/queries.ts';
import { UNSAVED_TEXT_STORE } from './projects/application/ports.ts';
import { PROJECT_GATEWAY, type ProjectGateway } from './projects/index.ts';
import { createProjectGateway } from './projects/infrastructure/project-gateway.ts';
import { createUnsavedTextStore } from './projects/infrastructure/unsaved-text-store.ts';
import { QUICK_PROMPT_GATEWAY, type QuickPromptGateway } from './quick-prompts/index.ts';
import { PROMPT_DRAFT_STORE } from './quick-prompts/application/ports.ts';
import { connectQuickPrompts } from './quick-prompts/application/queries.ts';
import { createPromptDraftStore } from './quick-prompts/infrastructure/prompt-draft-store.ts';
import { createQuickPromptGateway } from './quick-prompts/infrastructure/quick-prompt-gateway.ts';
import { connectReviews } from './reviews/application/queries.ts';
import { REVIEW_GATEWAY, type ReviewGateway } from './reviews/index.ts';
import { createReviewGateway } from './reviews/infrastructure/review-gateway.ts';
import { connectScheduling } from './scheduling/application/queries.ts';
import { SCHEDULING_GATEWAY, type SchedulingGateway } from './scheduling/index.ts';
import { createSchedulingGateway } from './scheduling/infrastructure/scheduling-gateway.ts';
import { connectSettings } from './settings/application/queries.ts';
import { SETTINGS_GATEWAY, type SettingsGateway } from './settings/index.ts';
import { createSettingsGateway } from './settings/infrastructure/settings-gateway.ts';
import { createI18n } from './shared/i18n/index.ts';
import { connectSkills } from './skills/application/queries.ts';
import { SKILL_GATEWAY, type SkillGateway } from './skills/index.ts';
import { createSkillGateway } from './skills/infrastructure/skill-gateway.ts';
import { TERMINAL_GATEWAY, type TerminalGateway } from './terminals/index.ts';
import { createTerminalGateway } from './terminals/infrastructure/terminal-gateway.ts';
import { connectUpdates } from './updates/application/queries.ts';
import { UPDATE_GATEWAY, type UpdateGateway } from './updates/index.ts';
import { createUpdateGateway } from './updates/infrastructure/update-gateway.ts';

export interface Gateways {
  readonly settings: SettingsGateway;
  readonly codeViewerThemes: CodeViewerThemeGateway;
  readonly projects: ProjectGateway;
  readonly issues: IssueGateway;
  readonly agents: AgentGateway;
  readonly reviews: ReviewGateway;
  readonly git: GitGateway;
  readonly confluence: ConfluenceGateway;
  readonly mockups: MockupGateway;
  readonly terminals: TerminalGateway;
  readonly conversations: ConversationGateway;
  readonly quickPrompts: QuickPromptGateway;
  readonly scheduling: SchedulingGateway;
  readonly notifications: NotificationGateway;
  readonly skills: SkillGateway;
  readonly memories: MemoryGateway;
  readonly migration: MigrationGateway;
  readonly updates: UpdateGateway;
  readonly desktop: DesktopGateway;
}

// The data of the main process in one cache, and the gateways that reach it.
export type WindowData = Gateways & { readonly queryClient: QueryClient };

export interface RendererAppOptions {
  // What the app draws: the window, or one screen of it in a test.
  readonly root?: Component;
  readonly history?: RouterHistory;
  readonly queryClient?: QueryClient;
  readonly gateways?: Gateways;
  readonly onError?: AppErrorListener;
}

export interface RendererAppInstance {
  readonly app: VueApp<Element>;
  readonly pinia: Pinia;
  readonly router: Router;
  readonly data: WindowData;
}

// Without an API, each adapter takes the one the preload gives the window.
export function createGateways(devaim?: DevaimApi): Gateways {
  return {
    settings: createSettingsGateway(devaim),
    codeViewerThemes: createCodeViewerThemeGateway(devaim),
    projects: createProjectGateway(devaim),
    issues: createIssueGateway(devaim),
    agents: createAgentGateway(devaim),
    reviews: createReviewGateway(devaim),
    git: createGitGateway(devaim),
    confluence: createConfluenceGateway(devaim),
    mockups: createMockupGateway(devaim),
    terminals: createTerminalGateway(devaim),
    conversations: createConversationGateway(devaim),
    quickPrompts: createQuickPromptGateway(devaim),
    scheduling: createSchedulingGateway(devaim),
    notifications: createNotificationGateway(devaim),
    skills: createSkillGateway(devaim),
    memories: createMemoryGateway(devaim),
    migration: createMigrationGateway(devaim),
    updates: createUpdateGateway(devaim),
    desktop: createDesktopGateway(devaim),
  };
}

// Nothing is read again on focus or on reconnect, and a failed read is not tried again. The main process answers without
// the network, so no read or change waits for the computer to be online.
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        networkMode: 'always',
        retry: false,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
      },
      mutations: {
        networkMode: 'always',
      },
    },
  });
}

export function createRendererApp(options: RendererAppOptions = {}): RendererAppInstance {
  const app = createApp(options.root ?? App);
  const pinia = createPinia();
  const router = createAppRouter(options.history);
  const data: WindowData = { queryClient: options.queryClient ?? createQueryClient(), ...(options.gateways ?? createGateways()) };
  const unsavedTexts = createUnsavedTextStore();
  const changesChoices = createChangesChoiceStore();
  const reviewComments = createReviewCommentStore();
  const viewedFiles = createViewedFileStore();
  const seenProjects = createSeenProjectStore();
  const runHeaders = createRunHeaderStore();
  connectCodeViewerThemes(data);
  const disconnects = [
    connectSettings(data),
    connectProjects(data),
    connectQuickPrompts(data),
    forgetDeletedProjects(data, [unsavedTexts, changesChoices, reviewComments, viewedFiles, seenProjects, runHeaders]),
    connectAgents(data),
    connectReviews(data),
    connectGit(data),
    connectConfluence(data),
    connectMockups(data),
    connectScheduling(data),
    connectNotifications(data),
    connectSkills(data),
    connectMigration(data),
    connectUpdates(data),
  ];

  app.use(createI18n(data.desktop.appLanguage));
  app.use(pinia);
  app.use(router);
  app.use(VueQueryPlugin, { queryClient: data.queryClient });
  app.provide(SETTINGS_GATEWAY, data.settings);
  app.provide(CODE_VIEWER_THEME_GATEWAY, data.codeViewerThemes);
  app.provide(PROJECT_GATEWAY, data.projects);
  app.provide(UNSAVED_TEXT_STORE, unsavedTexts);
  app.provide(ISSUE_GATEWAY, data.issues);
  app.provide(AGENT_GATEWAY, data.agents);
  app.provide(REVIEW_GATEWAY, data.reviews);
  app.provide(GIT_GATEWAY, data.git);
  app.provide(CHANGES_CHOICE_STORE, changesChoices);
  app.provide(REVIEW_COMMENT_STORE, reviewComments);
  app.provide(VIEWED_FILE_STORE, viewedFiles);
  app.provide(SEEN_PROJECT_STORE, seenProjects);
  app.provide(CONFLUENCE_GATEWAY, data.confluence);
  app.provide(MOCKUP_GATEWAY, data.mockups);
  app.provide(TERMINAL_GATEWAY, data.terminals);
  app.provide(CONVERSATION_GATEWAY, data.conversations);
  app.provide(QUICK_PROMPT_GATEWAY, data.quickPrompts);
  app.provide(PROMPT_DRAFT_STORE, createPromptDraftStore());
  app.provide(RUN_HEADER_STORE, runHeaders);
  app.provide(SCHEDULING_GATEWAY, data.scheduling);
  app.provide(NOTIFICATION_GATEWAY, data.notifications);
  app.provide(SKILL_GATEWAY, data.skills);
  app.provide(MEMORY_GATEWAY, data.memories);
  app.provide(MIGRATION_GATEWAY, data.migration);
  app.provide(UPDATE_GATEWAY, data.updates);
  app.provide(DESKTOP_GATEWAY, data.desktop);
  app.provide(WINDOW_PREFERENCES, createWindowPreferences());
  const uncaughtErrors = useUncaughtErrors(pinia);
  const report: AppErrorListener = (record) => {
    uncaughtErrors.report(record.text);
    options.onError?.(record);
    logUnexpectedError(data.desktop, record);
  };
  app.config.errorHandler = createErrorHandler(report);
  const stopListening = listenToWindowErrors(report);
  app.onUnmount(() => {
    stopListening();
    for (const disconnect of disconnects) disconnect();
  });

  return { app, pinia, router, data };
}

export function mountRendererApp(target: Element, options: RendererAppOptions = {}): RendererAppInstance {
  const instance = createRendererApp(options);
  instance.app.mount(target);
  return instance;
}
