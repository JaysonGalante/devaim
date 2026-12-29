import js from '@eslint/js';
import eslintConfigPrettier from 'eslint-config-prettier';
import boundaries from 'eslint-plugin-boundaries';
import pluginVue from 'eslint-plugin-vue';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import vueParser from 'vue-eslint-parser';

const ALL_RENDERER_AND_SHARED_ELEMENTS = [
  'renderer-app',
  'shared-ui',
  'shared-widgets',
  'shared-i18n',
  'shared-cache',
  'context',
  'context-domain',
  'context-application',
  'context-infrastructure',
  'context-ui',
  'shared-contract',
  'shared-core',
];

const RENDERER_ELEMENTS = [
  'renderer-app',
  'shared-ui',
  'shared-widgets',
  'shared-i18n',
  'shared-cache',
  'context',
  'context-domain',
  'context-application',
  'context-infrastructure',
  'context-ui',
];

// Code outside a shared module of the window imports it through its index.ts only.
function importThroughIndex(element, category, folder) {
  return {
    from: { element: { types: RENDERER_ELEMENTS.filter((type) => type !== element) }, file: { categories: { noneOf: ['test'] } } },
    disallow: { to: { element: { type: element }, file: { categories: { noneOf: [category] } } } },
    message: `Import src/renderer/shared/${folder}/ through its index.ts.`,
  };
}

// The classes of the patterns that shared/ui draws: a screen uses the Base components instead. The tone-* classes stay
// open: a screen tints its own markers with --tone.
const SHARED_UI_PATTERN_CLASSES = [
  'button',
  'button-primary',
  'button-quiet',
  'button-danger-quiet',
  'button-small',
  'icon-button',
  'corner-count',
  'link-button',
  'refresh-button',
  'icon',
  'pill',
  'pill-button',
  'disclosure-pill',
  'banner',
  'banner-danger',
  'banner-inline',
  'empty-state',
  'form-error',
  'status-strong',
  'field',
  'field-label',
  'field-hint',
  'field-inline',
  'field-inline-label',
  'input',
  'input-narrow',
  'color-field',
  'color-field-picker',
  'color-field-words',
  'color-field-label',
  'color-field-code',
  'color-field-note',
  'radio-list',
  'radio-list-option',
  'radio-cards',
  'radio-card',
  'combobox',
  'combobox-option',
  'select',
  'select-narrow',
  'textarea',
  'radio-row',
  'radio-option',
  'checkbox-row',
  'checkbox-option',
  'segmented-control',
  'segment',
  'segment-input',
  'switch',
  'switch-row',
  'form-actions',
  'card',
  'card-header',
  'card-title',
  'card-count',
  'panel-toolbar',
  'panel-toolbar-title',
  'toolbar-actions',
  'workspace-header',
  'workspace-heading',
  'workspace-title',
  'workspace-title-row',
  'workspace-meta',
  'workspace-actions',
  'tab-group',
  'tab-strip',
  'tab',
  'tab-body',
  'tab-panel',
  'split-panes',
  'split-pane',
  'split-divider',
  'settings-view',
  'settings-body',
  'settings-nav',
  'settings-nav-item',
  'settings-content',
  'dialog',
  'dialog-wide',
  'dialog-narrow',
  'dialog-form',
  'dialog-title',
  'dialog-footer',
  'dialog-steps',
  'step-header',
  'step-content',
  'key-hints',
  'menu',
  'menu-item',
  'row-menu-button',
  'popover-root',
  'popover',
  'popover-header',
  'popover-title',
  'pill-popover',
];

// The classes that the widgets of shared/widgets draw: a screen uses TerminalView, MarkdownView or MarkdownEditor.
const SHARED_WIDGET_CLASSES = [
  'terminal-panel',
  'terminal-screen',
  'terminal-hint',
  'terminal-status',
  'markdown-body',
  'markdown-table-scroll',
  'doc-editor-root',
];

// The third-party code that only shared/widgets wraps: the terminal, the Markdown editor, the Markdown renderer with its
// sanitiser, and what highlights the code.
const THIRD_PARTY_WIDGET_PACKAGES = ['@xterm/*', '@milkdown/*', '@codemirror/*', '@lezer/*', 'marked', 'dompurify'];

const PRELOAD_API = ['window', 'globalThis'].map((object) => ({
  object,
  property: 'devaim',
  message: 'Only src/renderer/<context>/infrastructure/ may access window.devaim.',
}));

// What builds the page by hand, on any object: document, or the ownerDocument of an element.
const HTML_PROPERTIES = ['innerHTML', 'outerHTML'];
const HAND_BUILT_DOM_MESSAGE = 'Vue draws the page: only src/renderer/shared/widgets/ builds a part of it by hand.';
const HAND_BUILT_DOM_NAMES = [
  ...['createElement', 'createElementNS', 'createTextNode', 'createDocumentFragment', 'insertAdjacentHTML'],
  ...HTML_PROPERTIES,
];
const HAND_BUILT_DOM = HAND_BUILT_DOM_NAMES.map((property) => ({ property, message: HAND_BUILT_DOM_MESSAGE }));
// { innerHTML: … }, given to h() or to v-bind.
const HTML_IN_OBJECT = ['name', 'value'].map((key) => `ObjectExpression > Property[key.${key}=/^\\.?(?:${HTML_PROPERTIES.join('|')})$/]`);

export default tseslint.config(
  {
    ignores: [
      'out/**',
      '.histoire/**',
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
      'site/**',
      'test/**',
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
      // A type-based optional prop is undefined when absent, and typescript-eslint refuses a default of undefined.
      'vue/require-default-prop': 'off',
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

  // The stories of the design-system explorer: notes for developers, in English like the technical docs, whose titles
  // and sample texts are words. They draw the components of shared/ui, as a screen would.
  {
    files: ['src/renderer/shared/ui/**/*.story.vue'],
    rules: {
      'vue/no-bare-strings-in-template': 'off',
    },
  },

  // Every Vue file outside shared/ui, shared/widgets included, draws the patterns with the Base components: it does not
  // rebuild them with their classes, an <svg> icon, or a status or alert role. Its own buttons state their type.
  {
    files: ['src/renderer/**/*.vue'],
    rules: {
      'vue/html-button-has-type': 'error',
    },
  },

  {
    files: ['src/renderer/**/*.vue'],
    ignores: ['src/renderer/shared/ui/**'],
    rules: {
      'vue/no-restricted-html-elements': [
        'error',
        { element: ['svg'], message: 'Use BaseIcon from shared/ui, with the file of the icon in src/renderer/assets/icons/.' },
        {
          element: ['input', 'select', 'textarea'],
          message:
            'Use a control of shared/ui in a BaseField or a BaseInlineField: BaseTextInput, BaseTextarea, BaseSelect, BaseCheckbox, BaseRadioGroup or BaseSwitch, or add the control to shared/ui.',
        },
        { element: ['fieldset', 'legend'], message: 'Use BaseFieldset or BaseRadioGroup from shared/ui.' },
        { element: ['dialog'], message: 'Use BaseDialog from shared/ui.' },
      ],
      'vue/no-restricted-static-attribute': [
        'error',
        { key: 'role', value: 'status', message: 'Use BaseStatusMessage or BaseBanner from shared/ui.' },
        { key: 'role', value: 'alert', message: 'Use BaseErrorMessage or BaseBanner from shared/ui.' },
        { key: 'role', value: 'switch', message: 'Use BaseSwitch from shared/ui.' },
        ...['tablist', 'tab', 'tabpanel'].map((role) => ({ key: 'role', value: role, message: 'Use BaseTabs from shared/ui.' })),
        ...['dialog', 'alertdialog'].map((role) => ({
          key: 'role',
          value: role,
          message: 'Use BaseDialog from shared/ui, or BasePopover for a panel that is not modal.',
        })),
        ...['menu', 'menubar', 'menuitem', 'menuitemcheckbox', 'menuitemradio'].map((role) => ({
          key: 'role',
          value: role,
          message: 'Use BaseMenu from shared/ui, or add the menu to shared/ui.',
        })),
        ...['checkbox', 'radio', 'radiogroup', 'textbox'].map((role) => ({
          key: 'role',
          value: role,
          message:
            'Use the native control of shared/ui: BaseCheckbox, BaseRadioGroup, BaseTextInput or BaseTextarea, or add the control to shared/ui.',
        })),
      ],
      'vue/no-restricted-v-bind': [
        'error',
        {
          argument: 'role',
          message: 'Write the role as it is. A status or an alert comes from shared/ui: BaseStatusMessage, BaseErrorMessage or BaseBanner.',
        },
      ],
      'vue/no-restricted-class': ['error', ...SHARED_UI_PATTERN_CLASSES],
    },
  },

  // Outside shared/widgets too, a Vue file does not redraw a widget with its classes. The list holds the classes of
  // shared/ui as well: this block replaces the option of the one above for these files.
  {
    files: ['src/renderer/**/*.vue'],
    ignores: ['src/renderer/shared/ui/**', 'src/renderer/shared/widgets/**'],
    rules: {
      'vue/no-restricted-class': ['error', ...SHARED_UI_PATTERN_CLASSES, ...SHARED_WIDGET_CLASSES],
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
        // Only BaseIcon draws the icons: a screen names one of IconName.
        { type: 'renderer-icons', pattern: 'src/renderer/assets/icons', partialMatch: false },
        { type: 'renderer-assets', pattern: 'src/renderer/assets', partialMatch: false },
        { type: 'shared-ui', pattern: 'src/renderer/shared/ui', partialMatch: false },
        { type: 'shared-widgets', pattern: 'src/renderer/shared/widgets', partialMatch: false },
        { type: 'shared-i18n', pattern: 'src/renderer/shared/i18n', partialMatch: false },
        { type: 'shared-cache', pattern: 'src/renderer/shared/cache', partialMatch: false },
        { type: 'context-domain', pattern: 'src/renderer/*/domain', capture: ['context'], partialMatch: false },
        { type: 'context-application', pattern: 'src/renderer/*/application', capture: ['context'], partialMatch: false },
        { type: 'context-infrastructure', pattern: 'src/renderer/*/infrastructure', capture: ['context'], partialMatch: false },
        { type: 'context-ui', pattern: 'src/renderer/*/ui', capture: ['context'], partialMatch: false },
        { type: 'context', pattern: 'src/renderer/*', capture: ['context'], partialMatch: false },
        { type: 'shared-contract', pattern: 'src/shared/contract', partialMatch: false },
        { type: 'shared-core', pattern: 'src/shared', partialMatch: false },
      ],
      'boundaries/files': [
        // index.ts only loads the styles, and mounts the app that main.ts creates.
        { pattern: 'src/renderer/index.ts', category: 'renderer-entry' },
        { pattern: 'src/renderer/main.ts', category: 'renderer-root' },
        { pattern: 'src/renderer/shared/**/*.scss', category: 'shared-styles' },
        { pattern: 'src/renderer/*/index.ts', capture: ['context'], category: 'context-api' },
        { pattern: 'src/renderer/shared/i18n/index.ts', category: 'shared-i18n-api' },
        { pattern: 'src/renderer/shared/cache/index.ts', category: 'shared-cache-api' },
        { pattern: 'src/renderer/shared/ui/index.ts', category: 'shared-ui-api' },
        { pattern: 'src/renderer/shared/widgets/index.ts', category: 'shared-widgets-api' },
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
              from: { file: { categories: 'renderer-entry' } },
              allow: { to: { file: { categories: ['renderer-root', 'shared-styles'] } } },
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
                      types: [
                        'renderer-app',
                        'renderer-assets',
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
              from: { element: { type: 'shared-ui' } },
              allow: {
                to: { element: { types: ['shared-ui', 'shared-i18n', 'shared-core', 'renderer-icons'] } },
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
              from: { element: { type: 'shared-cache' } },
              allow: {
                to: { element: { types: ['shared-cache', 'shared-core'] } },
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
                  { element: { types: ['shared-i18n', 'shared-cache', 'shared-contract', 'shared-core'] } },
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
            importThroughIndex('shared-i18n', 'shared-i18n-api', 'i18n'),
            importThroughIndex('shared-cache', 'shared-cache-api', 'cache'),
            importThroughIndex('shared-ui', 'shared-ui-api', 'ui'),
            importThroughIndex('shared-widgets', 'shared-widgets-api', 'widgets'),
            ...[
              {
                element: { types: RENDERER_ELEMENTS.filter((type) => type !== 'shared-widgets') },
                file: { categories: { noneOf: ['test'] } },
              },
              { file: { categories: 'renderer-root' } },
            ].map((from) => ({
              from,
              disallow: { to: { module: { origin: 'external', source: THIRD_PARTY_WIDGET_PACKAGES } } },
              message:
                'Only src/renderer/shared/widgets/ wraps xterm, Milkdown, CodeMirror, Lezer, marked and DOMPurify: use TerminalView, MarkdownView, MarkdownEditor or useDiffHighlight().',
            })),
            {
              from: {
                element: { types: RENDERER_ELEMENTS.filter((type) => type !== 'shared-i18n') },
                file: { categories: { noneOf: ['test'] } },
              },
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
      'no-restricted-properties': ['error', ...PRELOAD_API, ...HAND_BUILT_DOM],
      'no-restricted-syntax': ['error', ...HTML_IN_OBJECT.map((selector) => ({ selector, message: HAND_BUILT_DOM_MESSAGE }))],
    },
  },

  // The same in a template, where :innerHTML does what v-html does.
  {
    files: ['src/renderer/**/*.vue'],
    rules: {
      'vue/no-restricted-syntax': [
        'error',
        ...[
          'VAttribute[directive=true][key.name.name="bind"][key.argument.rawName=/^(?:inner|outer)-?html$/i]',
          ...HTML_IN_OBJECT.map((selector) => `VAttribute ${selector}`),
          `VElement MemberExpression[property.name=/^(?:${HAND_BUILT_DOM_NAMES.join('|')})$/]`,
        ].map((selector) => ({ selector, message: HAND_BUILT_DOM_MESSAGE })),
      ],
    },
  },

  {
    files: ['src/renderer/*/infrastructure/**/*.ts'],
    rules: {
      'no-restricted-properties': ['error', ...HAND_BUILT_DOM],
    },
  },

  {
    files: ['src/renderer/shared/widgets/**/*.{ts,vue}'],
    rules: {
      'no-restricted-properties': ['error', ...PRELOAD_API],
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
