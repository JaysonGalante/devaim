import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [vue()],
  test: {
    environment: 'happy-dom',
    include: ['src/renderer/**/*.unit.test.ts'],
    setupFiles: ['test/support/vitest-setup.ts'],
    clearMocks: true,
    restoreMocks: true,
  },
});
