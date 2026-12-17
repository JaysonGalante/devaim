import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { type Pinia, createPinia } from 'pinia';
import { type App as VueApp, createApp } from 'vue';
import type { Router, RouterHistory } from 'vue-router';
import type { Language } from '#shared/i18n/languages.ts';
import App from './app/App.vue';
import { type AppErrorListener, createErrorHandler } from './app/error-handler.ts';
import { createAppRouter } from './app/router.ts';
import { createI18n } from './shared/i18n/index.ts';

export interface RendererAppOptions {
  readonly language: Language;
  readonly history?: RouterHistory;
  readonly queryClient?: QueryClient;
  readonly onError?: AppErrorListener;
}

export interface RendererAppInstance {
  readonly app: VueApp<Element>;
  readonly pinia: Pinia;
  readonly router: Router;
  readonly queryClient: QueryClient;
}

export function createRendererApp(options: RendererAppOptions): RendererAppInstance {
  const app = createApp(App);
  const pinia = createPinia();
  const router = createAppRouter(options.history);
  const queryClient =
    options.queryClient ??
    new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
        },
      },
    });

  app.config.errorHandler = createErrorHandler(options.onError);
  app.use(createI18n(options.language));
  app.use(pinia);
  app.use(router);
  app.use(VueQueryPlugin, { queryClient });

  return { app, pinia, router, queryClient };
}

export function mountRendererApp(target: Element, options: RendererAppOptions): RendererAppInstance {
  const instance = createRendererApp(options);
  instance.app.mount(target);
  return instance;
}
