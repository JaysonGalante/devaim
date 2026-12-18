import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { type Pinia, createPinia } from 'pinia';
import { type App as VueApp, createApp } from 'vue';
import type { Router, RouterHistory } from 'vue-router';
import type { DevaimApi } from '#shared/contract';
import type { Language } from '#shared/i18n/languages.ts';
import { connectAgents } from './agents/application/queries.ts';
import { AGENT_GATEWAY, type AgentGateway } from './agents/index.ts';
import { createAgentGateway } from './agents/infrastructure/agent-gateway.ts';
import App from './app/App.vue';
import { type AppErrorListener, createErrorHandler } from './app/error-handler.ts';
import { createAppRouter } from './app/router.ts';
import { connectConfluence } from './confluence/application/queries.ts';
import { CONFLUENCE_GATEWAY, type ConfluenceGateway } from './confluence/index.ts';
import { createConfluenceGateway } from './confluence/infrastructure/confluence-gateway.ts';
import { connectDesign } from './design/application/queries.ts';
import { DESIGN_GATEWAY, type DesignGateway } from './design/index.ts';
import { createDesignGateway } from './design/infrastructure/design-gateway.ts';
import { connectGit } from './git/application/queries.ts';
import { GIT_GATEWAY, type GitGateway } from './git/index.ts';
import { createGitGateway } from './git/infrastructure/git-gateway.ts';
import { ISSUE_GATEWAY, type IssueGateway } from './issues/index.ts';
import { createIssueGateway } from './issues/infrastructure/issue-gateway.ts';
import { connectProjects } from './projects/application/queries.ts';
import { PROJECT_GATEWAY, type ProjectGateway } from './projects/index.ts';
import { createProjectGateway } from './projects/infrastructure/project-gateway.ts';
import { connectReviews } from './reviews/application/queries.ts';
import { REVIEW_GATEWAY, type ReviewGateway } from './reviews/index.ts';
import { createReviewGateway } from './reviews/infrastructure/review-gateway.ts';
import { connectSettings } from './settings/application/queries.ts';
import { SETTINGS_GATEWAY, type SettingsGateway } from './settings/index.ts';
import { createSettingsGateway } from './settings/infrastructure/settings-gateway.ts';
import { createI18n } from './shared/i18n/index.ts';
import { TERMINAL_GATEWAY, type TerminalGateway } from './terminals/index.ts';
import { createTerminalGateway } from './terminals/infrastructure/terminal-gateway.ts';

export interface Gateways {
  readonly settings: SettingsGateway;
  readonly projects: ProjectGateway;
  readonly issues: IssueGateway;
  readonly agents: AgentGateway;
  readonly reviews: ReviewGateway;
  readonly git: GitGateway;
  readonly confluence: ConfluenceGateway;
  readonly design: DesignGateway;
  readonly terminals: TerminalGateway;
}

// The data of the main process in one cache, and the gateways that reach it: the Vue app and the old window share them.
export type WindowData = Gateways & { readonly queryClient: QueryClient };

export interface RendererAppOptions {
  readonly language: Language;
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
    projects: createProjectGateway(devaim),
    issues: createIssueGateway(devaim),
    agents: createAgentGateway(devaim),
    reviews: createReviewGateway(devaim),
    git: createGitGateway(devaim),
    confluence: createConfluenceGateway(devaim),
    design: createDesignGateway(devaim),
    terminals: createTerminalGateway(devaim),
  };
}

// The window reads the main process at the same moments as it always has: nothing is read again on focus or on
// reconnect, and a failed read is not tried again. The main process answers without the network, so no read or change
// waits for the computer to be online.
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

export function createRendererApp(options: RendererAppOptions): RendererAppInstance {
  const app = createApp(App);
  const pinia = createPinia();
  const router = createAppRouter(options.history);
  const data: WindowData = { queryClient: options.queryClient ?? createQueryClient(), ...(options.gateways ?? createGateways()) };
  const disconnects = [
    connectSettings(data),
    connectProjects(data),
    connectAgents(data),
    connectReviews(data),
    connectGit(data),
    connectConfluence(data),
    connectDesign(data),
  ];

  app.config.errorHandler = createErrorHandler(options.onError);
  app.use(createI18n(options.language));
  app.use(pinia);
  app.use(router);
  app.use(VueQueryPlugin, { queryClient: data.queryClient });
  app.provide(SETTINGS_GATEWAY, data.settings);
  app.provide(PROJECT_GATEWAY, data.projects);
  app.provide(ISSUE_GATEWAY, data.issues);
  app.provide(AGENT_GATEWAY, data.agents);
  app.provide(REVIEW_GATEWAY, data.reviews);
  app.provide(GIT_GATEWAY, data.git);
  app.provide(CONFLUENCE_GATEWAY, data.confluence);
  app.provide(DESIGN_GATEWAY, data.design);
  app.provide(TERMINAL_GATEWAY, data.terminals);
  app.onUnmount(() => {
    for (const disconnect of disconnects) disconnect();
  });

  return { app, pinia, router, data };
}

export function mountRendererApp(target: Element, options: RendererAppOptions): RendererAppInstance {
  const instance = createRendererApp(options);
  instance.app.mount(target);
  return instance;
}
