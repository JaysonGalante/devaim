import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { parse as parseVueFile } from 'vue/compiler-sfc';

const REPO_DIRECTORY = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE_FOLDERS = ['src', 'test', 'scripts'];
// A statement of a file that reaches another module. loads tells whether it loads the module when the code runs: an
// import type, an export type and a type that names a module load nothing. isComputed tells that the code computes the
// module, as import(`./${name}.ts`) does, so that no test can tell which one it is.
interface ModuleReference {
  readonly specifier: string;
  readonly statement: string;
  readonly loads: boolean;
  readonly isComputed: boolean;
}

const MODULE_REFERENCES = new Map<string, ModuleReference[]>();
const VUE_APP_REFERENCES = new Map<string, string[]>();
const I18N_BRICK = 'src/shared/i18n/';
const LOCALE_FOLDER = 'src/shared/i18n/locales/';
const TEXT_RENDERER_MODULES = ['src/shared/i18n/render-text.ts', 'src/renderer/shared/render-text.ts'];
const IMPORT_ALIASES = listImportAliases();
const TEXT_RENDERING = /(?<![\w.$'"`])(?:translate|createTextRenderer|renderEnglish|renderText)\b/;
const TRANSLATION_CALL = /(?<![\w.$'"`])t\(/;
const TEXT_RENDERERS: Record<string, string> = {
  'src/renderer/shared/render-text.ts': 'holds the renderer of the window language',
  'src/renderer/shared/i18n/text-renderer.ts': 'holds the renderer of the window language for the Vue components',
  'src/renderer/shared/dom.ts': 'h(), setText(), setAttributeText() and updateText() put the texts in the window',
  'src/renderer/shared/filter-by-query.ts': 'matches the query against the texts as the user reads them',
  'src/renderer/shared/markdown-panels.ts': 'the Markdown editor takes its placeholder as a string',
  'src/main/notifications/infrastructure/desktop-notifier.ts': 'shows the desktop notifications',
  'src/main/shared/infrastructure/confirmation-dialog.ts': 'shows the native confirmation dialog',
  'src/main/scheduling/infrastructure/task-process-runner.ts': 'writes the run logs the user reads',
  'src/main/agents/domain/reviews.ts': 'writes the review prompt in English, for the model',
  'src/main/projects/domain/project-brief.ts': 'writes the agent brief in English, for the model',
};

const RENDERER_DOMAIN_FORBIDDEN_PACKAGES = ['vue', 'vue-router', 'pinia', '@tanstack/vue-query'];
const RENDERER_PRESENTATIONAL_FORBIDDEN_PACKAGES = ['pinia', '@tanstack/vue-query'];
// What the old window takes from the window data, windowData() or the data it gave, and what it calls on it, or the
// query it builds with it, whose key it reads when `).queryKey` follows (QUERY_KEY_READ).
const WINDOW_DATA_ACCESS =
  /(?:\b(\w+Query)\(\s*)?(?:\bwindowData\(\)|(?<![\w.$/'"`-])data)\s*(?:\?\.|\.)\s*([\w$]+)(?:\s*(?:\?\.|\.)\s*([\w$]+))?/g;
const QUERY_KEY_READ = /^[^()]*\)\s*\.\s*queryKey\b/;
// The window data under another name, a part of it under its own name, or a part read with brackets.
const WINDOW_DATA_ALIAS =
  /\b(?:const|let|var)\s+(\{[^}]*\}|[\w$]+)\s*=\s*(?:windowData\(\)|data)(?![\w$(.?\s])|(?:\bwindowData\(\)|(?<![\w.$/'"`-])data)\s*(?:\?\.)?\s*\[/g;
// What the old window calls on the cache itself.
const CACHE_CALL = /\bqueryClient\s*(?:\?\.|\.)\s*([\w$]+)/g;
// What the old window calls on a gateway itself, which keeps nothing in the cache: a call that returns nothing to keep,
// or an event. Every other read or change goes through the queries of its context, which keep the cache.
const DIRECT_GATEWAY_CALLS = [
  ...['projects.onProjectUpdated', 'projects.onDevaimFileChanged', 'projects.refreshIssue', 'projects.revealProject'],
  ...['reviews.createFunctionalReviewImage', 'terminals.stopTerminal', 'terminals.writeTerminal', 'terminals.resizeTerminal'],
  ...['terminals.sendToAgent', 'terminals.onTerminalData', 'terminals.onTerminalExit'],
  ...['desktop.openExternal', 'desktop.appLanguage', 'desktop.platform'],
];
// Vue and its packages, and what of them makes an app or mounts a component outside one.
const VUE_PACKAGES = ['vue', '@vue'];
const VUE_APP_NAMES = [
  ...['createApp', 'createSSRApp', 'createRenderer', 'createHydrationRenderer', 'hydrate', 'render'],
  ...['defineCustomElement', 'defineSSRCustomElement'],
];
// The packages of the tests, which the app never loads.
const TEST_PACKAGES = [
  '@testing-library',
  '@vue/test-utils',
  '@pinia/testing',
  'vitest',
  'happy-dom',
  'axe-core',
  'playwright',
  '@playwright',
];
// The public API of a context, the only file of it the old window imports.
const CONTEXT_API = /^src\/renderer\/(?!shared\/|app\/)[a-z-]+\/index\.ts$/;
// The views of app/ that the old shell mounts as islands, such as Settings, which shows screens of several contexts.
const APP_VIEWS = 'src/renderer/app/index.ts';
// The public API of shared/ui, shared/widgets and shared/i18n: Vue components the old window does not mount as islands.
const SHARED_COMPONENT_APIS = [
  'src/renderer/shared/ui/index.ts',
  'src/renderer/shared/widgets/index.ts',
  'src/renderer/shared/i18n/index.ts',
];
// What the app takes from outside src/: the help as Markdown, and the images.
const NON_CODE_FILE = /\.(?:md|png|svg|jpe?g|gif|webp)$/;
const VUE_STYLE_BLOCK = /<style\b[^>]*>[\s\S]*?<\/style>/g;
const V_HTML_DIRECTIVE = /\bv-html\b/;
const E2E_SELECTOR_CALL =
  /(?:\b(?:locator|waitForSelector|querySelector(?:All)?|closest|matches)|\.\$\$?(?:eval)?)(?:<[^>]+>)?\s*\(\s*(['"`])([\s\S]*?)\1/g;
const E2E_CLASS_ACCESS = /\bclassList\b|\bclassName\b|\bgetElementsByClassName\b|\[\s*class\s*[~|^$*]?=|@class\b/;
const ALLOWED_THIRD_PARTY_E2E_CLASSES = new Set([
  // xterm.js and CodeMirror render internal visual elements (rows, viewport, cursor, theme surface) without ARIA roles.
  '.xterm-screen',
  '.xterm-scrollable-element',
  '.xterm-cursor-block',
  '.cm-editor',
]);

describe('imports', () => {
  it('keep relative paths inside their context', () => {
    const imports = listImports();

    const climbingImports = imports.filter(
      ({ file, specifier }) => specifier.startsWith('.') && !isInside(resolveRelative(file, specifier), findContext(file)),
    );

    assert.deepEqual(climbingImports, []);
  });

  // So that a screen of any context can show a terminal: a context that imports terminals would make a cycle with each
  // context that terminals imported.
  it('leave the terminals context of the window free of the other contexts', () => {
    const imports = listImports();

    const contextImports = imports.filter(
      ({ file, specifier }) =>
        file.startsWith('src/renderer/terminals/') && !isTest(file) && /^#renderer\/(?!shared\/|terminals\/)/.test(specifier),
    );

    assert.deepEqual(contextImports, []);
  });

  it('never reach the main process from the window, the preload or the shared code', () => {
    const imports = listImports();

    const mainImports = imports.filter(
      ({ file, specifier }) =>
        specifier.startsWith('#main/') &&
        ['src/renderer/', 'src/preload/', 'src/shared/'].some((folder) => file.startsWith(folder)) &&
        !isTest(file),
    );

    assert.deepEqual(mainImports, []);
  });

  it('never reach the infrastructure of another context, except from the composition root', () => {
    const imports = listImports();

    const infrastructureImports = imports.filter(
      ({ file, specifier }) =>
        file.startsWith('src/') &&
        file !== 'src/main/composition-root.ts' &&
        !isTest(file) &&
        (/^#main\/(?!shared\/)[a-z-]+\/infrastructure\//.test(specifier) || specifier.startsWith('#main/integrations/')),
    );

    assert.deepEqual(infrastructureImports, []);
  });

  it('never load the test helpers in the app', () => {
    const imports = listImports();

    const testHelperImports = imports.filter(
      ({ file, specifier }) =>
        file.startsWith('src/') && !isTest(file) && (/^#(test|e2e)-support\//.test(specifier) || matchesPackage(specifier, TEST_PACKAGES)),
    );

    assert.deepEqual(testHelperImports, []);
  });

  it('load code from src/ and the packages only, each named: the app takes the help from docs/ as Markdown', () => {
    const outsideReferences = listSourceFiles('src')
      .filter((file) => !isTest(file))
      .flatMap((file) =>
        listModuleReferences(file)
          .filter(({ specifier, isComputed }) => {
            if (isComputed) return true;
            if (!/^[.#]/.test(specifier)) return false;
            const resolved = resolveImport(file, specifier);
            return !resolved.startsWith('src/') && !NON_CODE_FILE.test(resolved);
          })
          .map(({ statement }) => `${file}: ${statement}`),
      );

    assert.deepEqual(outsideReferences, []);
  });

  it('keep each script of src/ in TypeScript or Vue, which these tests read', () => {
    const scriptsUnread = fs
      .readdirSync(path.join(REPO_DIRECTORY, 'src'), { recursive: true, encoding: 'utf8' })
      .filter((name) => /\.(?:[cm]?jsx?|[cm]ts|tsx)$/.test(name));

    assert.deepEqual(scriptsUnread, []);
  });

  it('export every contract file from the contract entry point', () => {
    const contractFiles = fs
      .readdirSync(path.join(REPO_DIRECTORY, 'src/shared/contract'))
      .filter((name) => name !== 'index.ts' && !isTest(name));

    const exportedFiles = [
      ...fs.readFileSync(path.join(REPO_DIRECTORY, 'src/shared/contract/index.ts'), 'utf8').matchAll(/from '\.\/([^']+)'/g),
    ].map(([, name]) => name);

    assert.deepEqual(exportedFiles.sort(), contractFiles.sort());
  });
});

describe('renderer DDD boundaries', () => {
  it('keep renderer domain files pure with no Vue, Pinia, Vue Query, Router or outer-layer imports', () => {
    const imports = listImports();

    const violations = imports.filter(({ file, specifier }) => {
      if (isTest(file) || !isRendererLayer(file, 'domain')) return false;
      if (matchesPackage(specifier, RENDERER_DOMAIN_FORBIDDEN_PACKAGES)) return true;
      const resolved = resolveImport(file, specifier);
      return (
        /^src\/renderer\/[a-z-]+\/(?:application|infrastructure|ui)\//.test(resolved) ||
        resolved.startsWith('src/renderer/app/') ||
        resolved.startsWith('src/renderer/shared/ui/') ||
        resolved.startsWith('src/renderer/shared/widgets/')
      );
    });

    assert.deepEqual(violations, []);
  });

  it('never import renderer infrastructure outside src/renderer/main.ts and its own infrastructure folder', () => {
    const imports = listImports();

    const violations = imports.filter(({ file, specifier }) => {
      if (!file.startsWith('src/renderer/') || isTest(file) || file === 'src/renderer/main.ts') return false;
      const resolved = resolveImport(file, specifier);
      const targetMatch = /^src\/renderer\/([a-z-]+)\/infrastructure\//.exec(resolved);
      if (!targetMatch) return false;
      return !file.startsWith(`src/renderer/${targetMatch[1]}/infrastructure/`);
    });

    assert.deepEqual(violations, []);
  });

  it('keep cross-context imports between migrated renderer contexts behind each context index.ts, and out of app/, which puts them together', () => {
    const imports = listImports();

    const violations = imports.filter(({ file, specifier }) => {
      if (isTest(file)) return false;
      const sourceContext = findMigratedRendererContext(file);
      if (!sourceContext) return false;
      const resolved = resolveImport(file, specifier);
      const targetMatch = /^src\/renderer\/([a-z-]+)\/(.+)$/.exec(resolved);
      if (!targetMatch) return false;
      const [, targetContext = '', targetRest = ''] = targetMatch;
      if (targetContext === sourceContext || targetContext === 'shared') return false;
      return targetContext === 'app' || targetRest !== 'index.ts';
    });

    assert.deepEqual(violations, []);
  });

  it('keep presentational Vue components free of application composables, Pinia and Vue Query', () => {
    const imports = listImports();

    const violations = imports.filter(({ file, specifier }) => {
      if (isTest(file) || !isPresentationalVueComponent(file)) return false;
      if (matchesPackage(specifier, RENDERER_PRESENTATIONAL_FORBIDDEN_PACKAGES)) return true;
      const resolved = resolveImport(file, specifier);
      return /^src\/renderer\/[a-z-]+\/application\//.test(resolved);
    });

    assert.deepEqual(violations, []);
  });

  it('read the preload in the adapters of the contexts only: no other code of the window names devaim', () => {
    const rendererFiles = listSourceFiles('src/renderer').filter(
      (file) => !isTest(file) && !isRendererLayer(file, 'infrastructure') && file !== 'src/renderer/main.ts',
    );

    const violations = rendererFiles.flatMap(listDevaimNames);

    assert.deepEqual(violations, []);
  });

  it('let the old window reach the gateways through the window data only: it takes from main.ts what starts the app and the type of the data', () => {
    const references = listSourceFiles('src/renderer')
      .filter(isOldWindowFile)
      .flatMap((file) =>
        listModuleReferences(file)
          .filter(({ specifier }) => resolveImport(file, specifier) === 'src/renderer/main.ts')
          .map(({ statement }) => `${file}: ${statement}`),
      );

    assert.deepEqual(references.sort(), [
      "src/renderer/index.ts: import { createRendererApp } from './main.ts';",
      "src/renderer/shared/window-data.ts: import type { WindowData } from '#renderer/main.ts';",
    ]);
  });

  it('mount one Vue app, in main.ts: a screen the old window shows is an island of it', () => {
    const appCreations = listSourceFiles('src/renderer')
      .filter((file) => !isTest(file) && file !== 'src/renderer/main.ts')
      .flatMap(listVueAppReferences);

    assert.deepEqual(appCreations, []);
  });

  it('let the old window take a screen moved to Vue, or anything else of a context, from the index.ts of the context or of app/ only, through any file', () => {
    const isForbidden = (file: string): boolean =>
      file.endsWith('.vue') ||
      (findMigratedRendererContext(file) !== null && !CONTEXT_API.test(file)) ||
      SHARED_COMPONENT_APIS.includes(file) ||
      (file !== 'src/renderer/main.ts' && listVueAppReferences(file).length > 0);
    const isEnd = (file: string): boolean =>
      CONTEXT_API.test(file) || file === APP_VIEWS || file === 'src/renderer/main.ts' || isForbidden(file);
    const shortestChains = new Map<string, string[]>();

    for (const start of listSourceFiles('src/renderer').filter(isOldWindowFile)) {
      for (const { file, chain } of listLoadedFiles(start, isEnd)) {
        const known = shortestChains.get(file);
        if (isForbidden(file) && (!known || chain.length < known.length)) shortestChains.set(file, chain);
      }
    }

    assert.deepEqual(
      [...shortestChains.values()].map((chain) => chain.join(' → ')),
      [],
    );
  });

  it('give the old shell the views of app/ only: its index.ts passes nothing else on', () => {
    const exports = listModuleReferences(APP_VIEWS).map(({ statement }) => statement);

    assert.deepEqual(exports, ["export { default as SettingsView } from './SettingsView.vue';"]);
  });

  it('keep the window and Vue out of the shared code and the preload, so that nothing passes them on to the window', () => {
    const windowImports = listImports().filter(
      ({ file, specifier }) =>
        (file.startsWith('src/shared/') || file.startsWith('src/preload/')) &&
        !isTest(file) &&
        (resolveImport(file, specifier).startsWith('src/renderer/') || matchesPackage(specifier, VUE_PACKAGES)),
    );

    assert.deepEqual(windowImports, []);
  });

  it('let the old window call a gateway itself only for what keeps nothing in the cache', () => {
    const calls = new Set(
      listSourceFiles('src/renderer')
        .filter(isOldWindowFile)
        .flatMap((file) => [...readFile(file).matchAll(WINDOW_DATA_ACCESS)])
        .filter((access) => !isQueryKeyRead(access) && !(access[2] === 'queryClient' && access[3] === 'getQueryData'))
        .map(([, , gateway, method]) => (method ? `${gateway}.${method}` : `${gateway}, passed on`)),
    );

    assert.deepEqual([...calls].sort(), [...DIRECT_GATEWAY_CALLS].sort());
  });

  it('let the old window name the window data only data, and take nothing else from it but the cache', () => {
    const violations = listSourceFiles('src/renderer')
      .filter(isOldWindowFile)
      .flatMap((file) => [...readFile(file).matchAll(WINDOW_DATA_ALIAS)].map(([alias]) => ({ file, alias: alias.replace(/\s+/g, ' ') })))
      .filter(({ alias }) => !/^const data = windowData\(\)$|^const \{ queryClient \} = (?:data|windowData\(\))$/.test(alias));

    assert.deepEqual(violations, []);
  });

  it('let the old window only read the cache itself, and change it through the queries of each context', () => {
    const calls = new Set(
      listSourceFiles('src/renderer')
        .filter(isOldWindowFile)
        .flatMap((file) => [...readFile(file).matchAll(CACHE_CALL)].map(([, method]) => method)),
    );

    assert.deepEqual([...calls].sort(), ['getQueryData']);
  });

  it('have the cache read data again through the functions of shared/cache only, which know about a first read still running', () => {
    const violations = listSourceFiles('src/renderer').filter(
      (file) =>
        !isTest(file) &&
        !file.startsWith('src/renderer/shared/cache/') &&
        /\b(?:invalidate|refetch|reset)Queries\b|\.invalidate\(/.test(readFile(file)),
    );

    assert.deepEqual(violations, []);
  });

  it('keep the types of the window data and of the gateways out of the old window, so that none of its functions takes them', () => {
    const contextTypes = listSourceFiles('src/renderer')
      .filter((file) => /^src\/renderer\/(?!shared\/|app\/)[a-z-]+\/index\.ts$/.test(file))
      .flatMap((file) => [...readFile(file).matchAll(/\btype\s+([A-Z]\w*(?:Data|Gateway|Sources))\b/g)].map(([, name]) => name));
    const windowDataTypes = new RegExp(`\\b(?:WindowData|Gateways|${contextTypes.join('|')})\\b|\\btypeof\\s+windowData\\b`);

    const violations = listSourceFiles('src/renderer').filter(
      (file) => isOldWindowFile(file) && file !== 'src/renderer/shared/window-data.ts' && windowDataTypes.test(readFile(file)),
    );

    assert.ok(contextTypes.includes('ConfluenceGateway') && contextTypes.includes('AgentData'), contextTypes.join());
    assert.deepEqual(violations, []);
  });

  it('keep the cache helpers out of the old window, which ESLint does not check', () => {
    const violations = listImports().filter(
      ({ file, specifier }) => isOldWindowFile(file) && resolveImport(file, specifier).startsWith('src/renderer/shared/cache/'),
    );

    assert.deepEqual(violations, []);
  });

  it('forbid v-html in Vue components outside shared/widgets', () => {
    const vueFiles = listSourceFiles('src/renderer').filter(
      (file) => file.endsWith('.vue') && !file.startsWith('src/renderer/shared/widgets/'),
    );

    const violations = vueFiles.filter((file) => V_HTML_DIRECTIVE.test(readFile(file)));

    assert.deepEqual(violations, []);
  });
});

describe('end-to-end locators', () => {
  it('query the window by role and accessible name rather than devaim CSS classes', () => {
    const violations = listE2eCssClassSelectors().filter(({ className }) => !ALLOWED_THIRD_PARTY_E2E_CLASSES.has(className));

    assert.deepEqual(violations, []);
  });

  it('never read the CSS classes of the window', () => {
    const files = listSourceFiles('test/e2e').filter((file) => E2E_CLASS_ACCESS.test(readFile(file)));

    assert.deepEqual(files, []);
  });

  it('allow only the third-party widget CSS classes still inspected by E2E tests', () => {
    const used = new Set(listE2eCssClassSelectors().map(({ className }) => className));

    const unused = [...ALLOWED_THIRD_PARTY_E2E_CLASSES].filter((className) => !used.has(className));

    assert.deepEqual(unused, []);
  });
});

describe('wordings', () => {
  it('are read from the locale files by the i18n brick only', () => {
    const imports = listImports();

    const localeImports = imports.filter(
      ({ file, specifier }) => isLocaleFile(resolveImport(file, specifier)) && !file.startsWith(I18N_BRICK),
    );

    assert.deepEqual(localeImports, []);
  });

  it('become text in the app only in the allowed building blocks, while tests may render keys to find texts on screen', () => {
    const appFiles = listAppFiles();

    const renderingFiles = appFiles.filter((file) => isRenderingTexts(file) && !(file in TEXT_RENDERERS));

    assert.deepEqual(renderingFiles, []);
  });

  it('allow only the building blocks that still render texts', () => {
    const allowedFiles = Object.keys(TEXT_RENDERERS);

    const idleFiles = allowedFiles.filter((file) => !isRenderingTexts(file));

    assert.deepEqual(idleFiles, []);
  });

  it('are never translated by a t() call in the app, tests apart', () => {
    const appFiles = listAppFiles();

    const translatingFiles = appFiles.filter((file) => TRANSLATION_CALL.test(readCodeContent(file)));

    assert.deepEqual(translatingFiles, []);
  });
});

function listE2eCssClassSelectors(): Array<{ file: string; className: string; selector: string }> {
  return listSourceFiles('test/e2e').flatMap((file) =>
    [...readFile(file).matchAll(E2E_SELECTOR_CALL)].flatMap(([, , selector = '']) =>
      listCssClassesInSelector(selector).map((className) => ({ file, className, selector })),
    ),
  );
}

function listCssClassesInSelector(selector: string): string[] {
  const withoutAttributeValues = selector.replace(/\[[^\]]*\]/g, '');
  return [...withoutAttributeValues.matchAll(/\.[a-zA-Z_-][a-zA-Z0-9_-]*/g)].map(([className]) => className);
}

function listImports(): Array<{ file: string; specifier: string }> {
  return SOURCE_FOLDERS.flatMap((folder) => listSourceFiles(folder)).flatMap((file) =>
    listModuleReferences(file).map(({ specifier }) => ({ file, specifier })),
  );
}

// Where a file names devaim, the API the preload gives the window, under any form: window.devaim, self.devaim,
// { devaim } = window, a variable or a parameter named devaim, or the key 'devaim' (Reflect.get(window, 'devaim')). The
// word as the text of an element that the h() of shared/dom.ts builds, h('h1', {}, 'devaim'), is the name of the app.
function listDevaimNames(file: string): string[] {
  const source = parseScript(file);
  const importsElementBuilder = listModuleReferences(file).some(
    ({ specifier, statement }) =>
      resolveImport(file, specifier) === 'src/renderer/shared/dom.ts' && /^import\s*\{[^}]*(?<![\w$]\s*as\s*)\bh\b[^}]*\}/.test(statement),
  );
  const names: string[] = [];
  const visit = (node: ts.Node): void => {
    const isName = ts.isIdentifier(node) && node.text === 'devaim';
    const isKey =
      (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
      node.text === 'devaim' &&
      !(importsElementBuilder && isTextOfElement(node));
    if (isName || isKey) names.push(`${file}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1} ${node.parent.getText()}`);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return names;
}

// The files of the repository that a file loads when it runs, each with the shortest chain of imports that reaches it:
// its imports, and theirs in turn, whatever folder they are in, up to the files where isEnd stops the walk. A reference
// that loads nothing, such as an import type, is not followed.
function listLoadedFiles(start: string, isEnd: (file: string) => boolean): Array<{ file: string; chain: string[] }> {
  const seen = new Set([start]);
  const loaded: Array<{ file: string; chain: string[] }> = [];
  const queue = [{ file: start, chain: [start] }];
  for (let next = queue.shift(); next; next = queue.shift()) {
    for (const { specifier, loads } of listModuleReferences(next.file)) {
      const file = resolveImport(next.file, specifier);
      if (!loads || seen.has(file) || !/\.(?:ts|vue)$/.test(file) || !fs.existsSync(path.join(REPO_DIRECTORY, file))) continue;
      seen.add(file);
      const chain = [...next.chain, file];
      loaded.push({ file, chain });
      if (!isEnd(file)) queue.push({ file, chain });
    }
  }
  return loaded;
}

// What a file takes from Vue to make an app or mount a component outside one, read from its syntax tree, so a name
// written with an escape counts: a name of VUE_APP_NAMES imported or passed on, under any local name, the whole package
// under a namespace or with export *, or import() of it. A type does not count.
function listVueAppReferences(file: string): string[] {
  const cached = VUE_APP_REFERENCES.get(file);
  if (cached) return cached;
  const source = parseScript(file);
  const references: string[] = [];
  const isVue = (specifier: ts.Node | undefined): boolean =>
    specifier !== undefined && ts.isStringLiteralLike(specifier) && matchesPackage(specifier.text, VUE_PACKAGES);
  const takesAppName = (elements: ts.NodeArray<ts.ImportSpecifier | ts.ExportSpecifier>): boolean =>
    elements.some((element) => !element.isTypeOnly && VUE_APP_NAMES.includes((element.propertyName ?? element.name).text));
  const visit = (node: ts.Node): void => {
    let isReference = false;
    if (ts.isImportDeclaration(node) && isVue(node.moduleSpecifier) && node.importClause?.phaseModifier !== ts.SyntaxKind.TypeKeyword) {
      const bindings = node.importClause?.namedBindings;
      isReference = bindings !== undefined && (ts.isNamespaceImport(bindings) || takesAppName(bindings.elements));
    } else if (ts.isExportDeclaration(node) && isVue(node.moduleSpecifier) && !node.isTypeOnly) {
      isReference = !node.exportClause || ts.isNamespaceExport(node.exportClause) || takesAppName(node.exportClause.elements);
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      isReference = isVue(node.arguments[0]);
    }
    if (isReference) references.push(`${file}: ${node.getText()}`);
    ts.forEachChild(node, visit);
  };
  visit(source);
  VUE_APP_REFERENCES.set(file, references);
  return references;
}

// The text of an element the old window builds: h('h1', {}, 'devaim'), a tag first.
function isTextOfElement(node: ts.Node): boolean {
  const call = node.parent;
  return (
    ts.isCallExpression(call) &&
    ts.isIdentifier(call.expression) &&
    call.expression.text === 'h' &&
    call.arguments[0] !== node &&
    call.arguments[0] !== undefined &&
    ts.isStringLiteral(call.arguments[0])
  );
}

// Each statement of a file that reaches another module, with the module it names: an import, an export from it, an
// import(), an import type, and the script a Vue file takes from another file. An import() of a module the code
// computes keeps the text of its argument.
function listModuleReferences(file: string): ModuleReference[] {
  const cached = MODULE_REFERENCES.get(file);
  if (cached) return cached;
  const source = parseScript(file);
  const references = listVueScriptSources(file);
  const visit = (node: ts.Node): void => {
    const specifier =
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier
        ? node.moduleSpecifier
        : ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword
          ? node.arguments[0]
          : ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)
            ? node.argument.literal
            : undefined;
    if (specifier) {
      const isNamed = ts.isStringLiteralLike(specifier);
      const loads = ts.isImportDeclaration(node)
        ? node.importClause?.phaseModifier !== ts.SyntaxKind.TypeKeyword
        : ts.isExportDeclaration(node)
          ? !node.isTypeOnly
          : !ts.isImportTypeNode(node);
      references.push({
        specifier: isNamed ? specifier.text : specifier.getText(),
        statement: node.getText(),
        loads,
        isComputed: !isNamed,
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  MODULE_REFERENCES.set(file, references);
  return references;
}

function parseScript(file: string): ts.SourceFile {
  return ts.createSourceFile(file, readScriptContent(file), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
}

// The script of a file; for a Vue file, its script blocks as the Vue compiler reads them, so an attribute holding a >,
// such as a generic, does not cut a block short.
function readScriptContent(file: string): string {
  if (!file.endsWith('.vue')) return readFile(file);
  const { script, scriptSetup } = readVueFile(file);
  return [script?.content ?? '', scriptSetup?.content ?? ''].join('\n');
}

// The script blocks of a Vue file that take their script from another file, <script src="./setup.ts">, which the file
// loads as it would import it.
function listVueScriptSources(file: string): ModuleReference[] {
  if (!file.endsWith('.vue')) return [];
  const { script, scriptSetup } = readVueFile(file);
  return [script?.src, scriptSetup?.src].flatMap((specifier) =>
    specifier === undefined ? [] : [{ specifier, statement: `<script src="${specifier}">`, loads: true, isComputed: false }],
  );
}

// A Vue file as its compiler reads it. A file the compiler cannot read fails the tests, rather than hiding a script.
function readVueFile(file: string) {
  const { descriptor, errors } = parseVueFile(readFile(file), { filename: file });
  if (errors.length > 0) throw new Error(`${file} is not a Vue file the compiler reads: ${errors.map(String).join('; ')}`);
  return descriptor;
}

function readCodeContent(file: string): string {
  const content = readFile(file);
  return file.endsWith('.vue') ? content.replace(VUE_STYLE_BLOCK, '') : content;
}

function isLocaleFile(target: string): boolean {
  return target.startsWith(LOCALE_FOLDER) && target.endsWith('.json');
}

function isRenderingTexts(file: string): boolean {
  const importsRenderer = listModuleReferences(file).some(({ specifier }) =>
    TEXT_RENDERER_MODULES.includes(resolveImport(file, specifier)),
  );
  return importsRenderer || TEXT_RENDERING.test(readCodeContent(file));
}

function matchesPackage(specifier: string, packages: readonly string[]): boolean {
  return packages.some((pkg) => specifier === pkg || specifier.startsWith(`${pkg}/`));
}

function resolveImport(file: string, specifier: string): string {
  if (specifier.startsWith('.')) return resolveRelative(file, specifier);
  const alias = IMPORT_ALIASES.find(({ prefix }) => specifier.startsWith(prefix));
  return alias ? `${alias.folder}${specifier.slice(alias.prefix.length)}` : specifier;
}

function listImportAliases(): Array<{ prefix: string; folder: string }> {
  const { imports } = JSON.parse(readFile('package.json')) as { imports: Record<string, string | null> };
  return Object.entries(imports).flatMap(([alias, target]) =>
    alias.endsWith('/*') && target ? [{ prefix: alias.slice(0, -1), folder: path.posix.normalize(target.slice(0, -1)) }] : [],
  );
}

function listAppFiles(): string[] {
  return listSourceFiles('src').filter((file) => !isTest(file) && !file.startsWith(I18N_BRICK));
}

function readFile(file: string): string {
  return fs.readFileSync(path.join(REPO_DIRECTORY, file), 'utf8');
}

function listSourceFiles(folder: string): string[] {
  return fs
    .readdirSync(path.join(REPO_DIRECTORY, folder), { recursive: true, encoding: 'utf8' })
    .filter((name) => (name.endsWith('.ts') || name.endsWith('.vue')) && !name.includes('node_modules'))
    .map((name) => path.posix.join(folder, name.split(path.sep).join('/')));
}

function isRendererLayer(file: string, layer: 'domain' | 'application' | 'infrastructure' | 'ui'): boolean {
  return new RegExp(`^src/renderer/(?!shared/|app/)[a-z-]+/${layer}/`).test(file);
}

function findMigratedRendererContext(file: string): string | null {
  const match = /^src\/renderer\/(?!shared\/|app\/)([a-z-]+)\/(?:(?:domain|application|infrastructure|ui)\/|index\.ts$)/.exec(file);
  return match?.[1] ?? null;
}

// A gateway passed to a function ending in Query, whose key is read: `projectsQuery(data.projects).queryKey`.
function isQueryKeyRead(access: RegExpExecArray | RegExpMatchArray): boolean {
  const [text, query, , method] = access;
  return Boolean(query && !method && QUERY_KEY_READ.test(access.input?.slice((access.index ?? 0) + text.length) ?? ''));
}

// A file of the window not moved to Vue yet, or that may be: every .ts file of the window outside the layers and the
// index.ts of the contexts, the index.ts of app/, main.ts, and shared/ui, widgets, i18n and cache.
function isOldWindowFile(file: string): boolean {
  return (
    file.startsWith('src/renderer/') &&
    file.endsWith('.ts') &&
    !isTest(file) &&
    file !== 'src/renderer/main.ts' &&
    file !== APP_VIEWS &&
    findMigratedRendererContext(file) === null &&
    !/^src\/renderer\/shared\/(?:ui|widgets|i18n|cache)\//.test(file)
  );
}

function isPresentationalVueComponent(file: string): boolean {
  return isRendererLayer(file, 'ui') && file.endsWith('.vue') && !file.endsWith('View.vue');
}

function findContext(file: string): string {
  const parts = file.split('/');
  if (parts[0] === 'src' && (parts[1] === 'main' || parts[1] === 'renderer') && parts.length > 3) return parts.slice(0, 3).join('/');
  if (parts[0] === 'src' && parts.length > 2) return parts.slice(0, 2).join('/');
  if (file.startsWith('test/e2e/support/')) return 'test/e2e/support';
  if (file.startsWith('test/support/')) return 'test/support';
  if (parts[0] === 'scripts' && parts.length > 2) return parts.slice(0, 2).join('/');
  return parts.slice(0, -1).join('/');
}

function resolveRelative(file: string, specifier: string): string {
  return path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier));
}

function isInside(target: string, context: string): boolean {
  return target.startsWith(`${context}/`);
}

function isTest(file: string): boolean {
  return file.endsWith('.test.ts');
}
