import js from '@eslint/js';
import eslintConfigPrettier from 'eslint-config-prettier';
import boundaries from 'eslint-plugin-boundaries';
import pluginVue from 'eslint-plugin-vue';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import vueParser from 'vue-eslint-parser';

// Pre-migration plain-TS renderer files removed screen by screen in steps 4–5 of #133.
const LEGACY_RENDERER_FILES = [
  'src/renderer/index.ts',
  'src/renderer/styles.unit.test.ts',
  'src/renderer/app/app-shell.ts',
  'src/renderer/app/help-view.ts',
  'src/renderer/app/notification-center.ts',
  'src/renderer/app/project-sidebar.ts',
  'src/renderer/bug/*.ts',
  'src/renderer/dri/*.ts',
  'src/renderer/feature/*.ts',
  'src/renderer/projects/*.ts',
  'src/renderer/scheduling/*.ts',
  'src/renderer/settings/*.ts',
  'src/renderer/shared/*.ts',
];

const ALL_RENDERER_AND_SHARED_ELEMENTS = [
  'renderer-app',
  'shared-ui',
  'shared-widgets',
  'shared-i18n',
  'context',
  'context-domain',
  'context-application',
  'context-infrastructure',
  'context-ui',
  'shared-contract',
  'shared-core',
];

const RENDERER_ELEMENTS_OUTSIDE_I18N = [
  'renderer-app',
  'shared-ui',
  'shared-widgets',
  'context',
  'context-domain',
  'context-application',
  'context-infrastructure',
  'context-ui',
];

export default tseslint.config(
  {
    ignores: [
      'out/**',
      'release/**',
      'node_modules/**',
      '.agents/**',
      'skills/**',
      'docs/**',
      'build/**',
      'review-output/**',
      'src/main/**',
      'src/preload/**',
      'src/shared/**',
      'src/types.d.ts',
      'src/architecture.unit.test.ts',
      'scripts/**',
      'test/**',
      ...LEGACY_RENDERER_FILES,
      '!src/renderer/*/index.ts',
    ],
  },

  js.configs.recommended,

  {
    files: ['eslint.config.js'],
    languageOptions: {
      globals: globals.node,
    },
  },

  ...tseslint.configs.strictTypeChecked.map((config) => ({
    ...config,
    files: ['src/renderer/**/*.{ts,vue}', 'electron.vite.config.ts', 'vitest.config.ts'],
  })),

  {
    files: ['src/renderer/**/*.ts', 'electron.vite.config.ts', 'vitest.config.ts'],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
        extraFileExtensions: ['.vue'],
      },
    },
  },

  {
    files: ['electron.vite.config.ts', 'vitest.config.ts'],
    languageOptions: {
      globals: globals.node,
    },
  },

  {
    files: ['src/renderer/**/*.ts'],
    languageOptions: {
      globals: globals.browser,
    },
  },

  ...pluginVue.configs['flat/recommended'].map((config) => ({
    ...config,
    files: ['src/renderer/**/*.vue'],
  })),

  {
    files: ['src/renderer/**/*.vue'],
    languageOptions: {
      globals: globals.browser,
      parser: vueParser,
      parserOptions: {
        parser: tseslint.parser,
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
        extraFileExtensions: ['.vue'],
      },
    },
    rules: {
      'vue/block-order': ['error', { order: ['script', 'template', 'style'] }],
      'vue/define-macros-order': [
        'error',
        {
          order: ['defineOptions', 'defineProps', 'defineEmits', 'defineSlots'],
          defineExposeLast: true,
        },
      ],
      'vue/define-props-declaration': ['error', 'type-based'],
      'vue/define-emits-declaration': ['error', 'type-based'],
      'vue/component-name-in-template-casing': ['error', 'PascalCase'],
      'vue/multi-word-component-names': 'error',
      'vue/enforce-style-attribute': ['error', { allow: ['scoped'] }],
      'vue/block-lang': ['error', { style: { lang: 'scss' } }],
      'vue/no-v-html': 'error',
      // Wordings come from the locale files: a template passes a text key to <AppText> or useText(), never words.
      // Only letters count, so symbols such as ✓, → or … stay allowed. Setting the attributes replaces the defaults.
      'vue/no-bare-strings-in-template': [
        'error',
        {
          allowlist: ['/[^\\p{L}]/u'],
          attributes: {
            '/.+/': [
              'title',
              'aria-label',
              'aria-description',
              'aria-placeholder',
              'aria-roledescription',
              'aria-valuetext',
              'placeholder',
              'label',
              'alt',
            ],
            AppText: ['text'],
          },
        },
      ],
    },
  },

  {
    files: ['src/renderer/app/App.vue'],
    rules: {
      'vue/multi-word-component-names': 'off',
    },
  },

  {
    files: ['src/renderer/shared/ui/**/*.vue'],
    rules: {
      'vue/enforce-style-attribute': 'off',
    },
  },

  {
    files: ['src/renderer/**/*.{ts,vue}'],
    plugins: {
      boundaries,
    },
    settings: {
      'import/resolver': {
        typescript: {
          alwaysTryTypes: true,
          project: './tsconfig.json',
        },
      },
      'boundaries/elements': [
        { type: 'renderer-app', pattern: 'src/renderer/app', partialMatch: false },
        { type: 'shared-ui', pattern: 'src/renderer/shared/ui', partialMatch: false },
        { type: 'shared-widgets', pattern: 'src/renderer/shared/widgets', partialMatch: false },
        { type: 'shared-i18n', pattern: 'src/renderer/shared/i18n', partialMatch: false },
        { type: 'context-domain', pattern: 'src/renderer/*/domain', capture: ['context'], partialMatch: false },
        { type: 'context-application', pattern: 'src/renderer/*/application', capture: ['context'], partialMatch: false },
        { type: 'context-infrastructure', pattern: 'src/renderer/*/infrastructure', capture: ['context'], partialMatch: false },
        { type: 'context-ui', pattern: 'src/renderer/*/ui', capture: ['context'], partialMatch: false },
        { type: 'context', pattern: 'src/renderer/*', capture: ['context'], partialMatch: false },
        { type: 'shared-contract', pattern: 'src/shared/contract', partialMatch: false },
        { type: 'shared-core', pattern: 'src/shared', partialMatch: false },
      ],
      'boundaries/files': [
        { pattern: 'src/renderer/main.ts', category: 'renderer-root' },
        { pattern: 'src/renderer/*/index.ts', capture: ['context'], category: 'context-api' },
        { pattern: 'src/renderer/shared/i18n/index.ts', category: 'shared-i18n-api' },
        { pattern: 'src/shared/i18n/render-text.ts', category: 'text-renderer' },
        { pattern: 'src/renderer/*/ui/**/*View.vue', capture: ['context'], category: 'context-view' },
        { pattern: '**/*.unit.test.ts', category: 'test' },
        { pattern: 'src/renderer/**/*.{ts,vue}', category: 'source' },
      ],
    },
    rules: {
      'boundaries/dependencies': [
        'error',
        {
          default: 'disallow',
          checkAllOrigins: true,
          checkInternals: true,
          policies: [
            {
              allow: { to: { module: { origin: ['external', 'core'] } } },
            },
            {
              from: { file: { categories: 'test' } },
              allow: {
                to: [
                  { element: { types: ALL_RENDERER_AND_SHARED_ELEMENTS } },
                  { file: { categories: ['renderer-root', 'context-api', 'context-view'] } },
                ],
              },
            },
            {
              from: { file: { categories: 'renderer-root' } },
              allow: {
                to: [
                  {
                    element: {
                      types: [
                        'renderer-app',
                        'context-application',
                        'context-infrastructure',
                        'shared-ui',
                        'shared-widgets',
                        'shared-i18n',
                        'shared-contract',
                        'shared-core',
                      ],
                    },
                  },
                  { file: { categories: 'context-api' } },
                ],
              },
            },
            {
              from: { element: { type: 'renderer-app' } },
              allow: {
                to: [
                  {
                    element: {
                      types: ['renderer-app', 'shared-ui', 'shared-widgets', 'shared-i18n', 'shared-contract', 'shared-core'],
                    },
                  },
                  { file: { categories: 'context-api' } },
                ],
              },
            },
            {
              from: { element: { type: 'shared-ui' } },
              allow: {
                to: { element: { types: ['shared-ui', 'shared-i18n', 'shared-core'] } },
              },
            },
            {
              from: { element: { type: 'shared-widgets' } },
              allow: {
                to: { element: { types: ['shared-widgets', 'shared-ui', 'shared-i18n', 'shared-contract', 'shared-core'] } },
              },
            },
            {
              from: { element: { type: 'shared-i18n' } },
              allow: {
                to: { element: { types: ['shared-i18n', 'shared-core'] } },
              },
            },
            {
              from: { file: { categories: 'context-api' } },
              allow: {
                to: [
                  {
                    element: {
                      types: ['context-domain', 'context-application', 'context-ui'],
                      captured: { context: '{{ from.file.captured.context }}' },
                    },
                  },
                  { element: { types: ['shared-contract', 'shared-core'] } },
                ],
              },
            },
            {
              from: { element: { type: 'context-domain' } },
              allow: {
                to: [
                  { element: { type: 'context-domain', captured: { context: '{{ from.element.captured.context }}' } } },
                  { element: { types: ['shared-contract', 'shared-core'] } },
                ],
              },
            },
            {
              from: { element: { type: 'context-application' } },
              allow: {
                to: [
                  {
                    element: {
                      types: ['context-domain', 'context-application'],
                      captured: { context: '{{ from.element.captured.context }}' },
                    },
                  },
                  { file: { categories: 'context-api' } },
                  { element: { types: ['shared-i18n', 'shared-contract', 'shared-core'] } },
                ],
              },
            },
            {
              from: { element: { type: 'context-infrastructure' } },
              allow: {
                to: [
                  {
                    element: {
                      types: ['context-domain', 'context-application', 'context-infrastructure'],
                      captured: { context: '{{ from.element.captured.context }}' },
                    },
                  },
                  { file: { categories: 'context-api' } },
                  { element: { types: ['shared-i18n', 'shared-contract', 'shared-core'] } },
                ],
              },
            },
            {
              from: { file: { categories: 'context-view' } },
              allow: {
                to: [
                  {
                    element: {
                      types: ['context-domain', 'context-application', 'context-ui'],
                      captured: { context: '{{ from.file.captured.context }}' },
                    },
                  },
                  { file: { categories: 'context-api' } },
                  { element: { types: ['shared-ui', 'shared-widgets', 'shared-i18n', 'shared-contract', 'shared-core'] } },
                ],
              },
            },
            {
              from: { element: { type: 'context-ui' }, file: { categories: { noneOf: ['context-view', 'test'] } } },
              allow: {
                to: [
                  {
                    element: {
                      types: ['context-domain', 'context-ui'],
                      captured: { context: '{{ from.element.captured.context }}' },
                    },
                  },
                  { element: { types: ['shared-ui', 'shared-widgets', 'shared-i18n', 'shared-contract', 'shared-core'] } },
                ],
              },
            },
            {
              from: { element: { type: 'context-domain' }, file: { categories: { noneOf: ['test'] } } },
              disallow: {
                to: { module: { origin: 'external', source: ['vue', 'vue-router', 'pinia', '@tanstack/vue-query'] } },
              },
              message: 'Domain files must remain pure TypeScript with no Vue, Router, Pinia or Vue Query imports.',
            },
            {
              from: { element: { type: 'context-ui' }, file: { categories: { noneOf: ['context-view', 'test'] } } },
              disallow: {
                to: { module: { origin: 'external', source: ['pinia', '@tanstack/vue-query'] } },
              },
              message: 'Presentational components must not import Pinia or Vue Query.',
            },
            {
              from: { element: { type: 'shared-ui' }, file: { categories: { noneOf: ['test'] } } },
              disallow: {
                to: { module: { origin: 'external', source: ['pinia', '@tanstack/vue-query'] } },
              },
              message: 'Design-system components in shared/ui must not import Pinia or Vue Query.',
            },
            {
              from: { element: { types: RENDERER_ELEMENTS_OUTSIDE_I18N }, file: { categories: { noneOf: ['test'] } } },
              disallow: { to: { element: { type: 'shared-i18n' }, file: { categories: { noneOf: ['shared-i18n-api'] } } } },
              message: 'Import src/renderer/shared/i18n/ through its index.ts.',
            },
            {
              from: { element: { types: RENDERER_ELEMENTS_OUTSIDE_I18N }, file: { categories: { noneOf: ['test'] } } },
              disallow: { to: { file: { categories: 'text-renderer' } } },
              message: 'Only src/renderer/shared/i18n/ renders texts in the window: use <AppText> or useText().',
            },
            {
              from: { file: { categories: { noneOf: ['test'] } } },
              disallow: { to: { file: { categories: 'test' } } },
              message: 'Application code must not import test files.',
            },
          ],
        },
      ],
      'no-restricted-properties': [
        'error',
        {
          object: 'window',
          property: 'devaim',
          message: 'Only src/renderer/<context>/infrastructure/ may access window.devaim.',
        },
        {
          object: 'globalThis',
          property: 'devaim',
          message: 'Only src/renderer/<context>/infrastructure/ may access window.devaim.',
        },
        {
          object: 'document',
          property: 'createElement',
          message: 'Do not build DOM nodes by hand outside src/renderer/shared/widgets/.',
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: 'MemberExpression[property.name="innerHTML"]',
          message: 'Do not use innerHTML outside src/renderer/shared/widgets/.',
        },
      ],
    },
  },

  {
    files: ['src/renderer/*/infrastructure/**/*.ts'],
    rules: {
      'no-restricted-properties': [
        'error',
        {
          object: 'document',
          property: 'createElement',
          message: 'Do not build DOM nodes by hand outside src/renderer/shared/widgets/.',
        },
      ],
    },
  },

  {
    files: ['src/renderer/shared/widgets/**/*.{ts,vue}'],
    rules: {
      'no-restricted-properties': [
        'error',
        {
          object: 'window',
          property: 'devaim',
          message: 'Only src/renderer/<context>/infrastructure/ may access window.devaim.',
        },
        {
          object: 'globalThis',
          property: 'devaim',
          message: 'Only src/renderer/<context>/infrastructure/ may access window.devaim.',
        },
      ],
      'no-restricted-syntax': 'off',
    },
  },

  {
    files: ['src/renderer/**/*.unit.test.ts'],
    rules: {
      'no-restricted-properties': 'off',
      'no-restricted-syntax': 'off',
    },
  },

  eslintConfigPrettier,
);
