// The design-system explorer: Histoire shows the stories of shared/ui, built with the Vite of the app. The docs site
// embeds its build, from /devaim/explorer/, in its page /devaim/design-system (docs/window/design-system.md#the-explorer).
import { HstVue } from '@histoire/plugin-vue';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'histoire';
import { markdownTextPlugin } from './scripts/markdown-text-plugin.ts';
import { svgIconPlugin } from './scripts/svg-icon-plugin.ts';

const FLAT_LOGO = '/src/renderer/assets/logo.svg';

export default defineConfig({
  plugins: [HstVue()],
  // No local MCP server for agents: the explorer is for reading the components.
  mcp: false,
  setupFile: '/src/renderer/shared/ui/stories/setup.ts',
  storyMatch: ['src/renderer/shared/ui/**/*.story.vue'],
  outDir: 'site/.vitepress/dist/explorer',
  tree: { file: 'title', order: 'asc' },
  routerMode: 'hash',
  theme: {
    title: 'devaim design system',
    logo: { square: FLAT_LOGO, light: FLAT_LOGO, dark: FLAT_LOGO },
    defaultColorScheme: 'auto',
    storeColorScheme: false,
    darkClass: 'dark',
  },
  backgroundPresets: [{ label: 'Window', color: 'var(--bg)', contrastColor: 'var(--text)' }],
  autoApplyContrastColor: true,
  vite: (_config, { command }) => ({
    base: command === 'build' ? '/devaim/explorer/' : '/',
    define: {
      __VUE_OPTIONS_API__: true,
      __VUE_PROD_DEVTOOLS__: false,
      __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: false,
    },
    plugins: [vue(), markdownTextPlugin(), svgIconPlugin()],
  }),
});
