import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vitest/config';
import { markdownTextPlugin } from './scripts/markdown-text-plugin.ts';
import { svgIconPlugin } from './scripts/svg-icon-plugin.ts';

export default defineConfig({
  plugins: [vue(), markdownTextPlugin(), svgIconPlugin()],
  test: {
    environment: 'happy-dom',
    include: ['src/renderer/**/*.unit.test.ts'],
    setupFiles: ['test/support/vitest-setup.ts'],
    clearMocks: true,
    restoreMocks: true,
  },
});
