import { createTestingPinia } from '@pinia/testing';
import { VueQueryPlugin } from '@tanstack/vue-query';
import { render } from '@testing-library/vue';
import axe from 'axe-core';
import { describe, expect, it, vi } from 'vitest';
import { createMemoryHistory } from 'vue-router';
import { createI18n } from '#renderer/shared/i18n/index.ts';
import App from './App.vue';
import { createAppRouter } from './router.ts';

describe('App', () => {
  it('mounts empty next to the legacy shell with zero accessibility violations', async () => {
    const router = createAppRouter(createMemoryHistory());
    await router.push('/');
    await router.isReady();

    const { container } = render(App, {
      global: {
        plugins: [createI18n('en'), createTestingPinia({ createSpy: vi.fn }), router, VueQueryPlugin],
      },
    });
    const results = await axe.run(container);

    expect(container.textContent).toBe('');
    expect(results.violations).toEqual([]);
  });
});
