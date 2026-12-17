import { describe, expect, it, vi } from 'vitest';
import { createMemoryHistory } from 'vue-router';
import { UserFacingError } from '#shared/errors.ts';
import { text } from '#shared/i18n/text.ts';
import type { AppErrorRecord } from './app/error-handler.ts';
import { mountRendererApp } from './main.ts';
import { useText } from './shared/i18n/index.ts';

describe('mountRendererApp', () => {
  it('installs Pinia, Vue Router, Vue Query, the global error handler and the texts in the window language', async () => {
    const reported: AppErrorRecord[] = [];
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const target = document.createElement('div');
    document.body.appendChild(target);

    const { app, pinia, router, queryClient } = mountRendererApp(target, {
      language: 'fr',
      history: createMemoryHistory(),
      onError: (record) => {
        reported.push(record);
      },
    });
    try {
      await router.isReady();
      app.config.errorHandler?.(new UserFacingError('errors.unexpected', { message: 'test' }), null, 'mount');

      expect(target.innerHTML).toBe('<!---->');
      expect(pinia.state.value).toEqual({});
      expect(router.currentRoute.value.name).toBe('root');
      expect(queryClient.getDefaultOptions().queries?.retry).toBe(false);
      expect(reported).toHaveLength(1);
      expect(app.runWithContext(() => useText())(text('common.cancel'))).toBe('Annuler');
    } finally {
      app.unmount();
      target.remove();
    }
  });
});
