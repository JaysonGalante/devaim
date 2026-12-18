import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO_DIRECTORY = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE_FOLDERS = ['src', 'test', 'scripts'];
const IMPORT_SPECIFIER = /(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g;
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
const WINDOW_DEVAIM_ACCESS = /\b(?:window|globalThis)(?:\??\.devaim\b|(?:\?\.)?\[\s*['"]devaim['"]\s*\])/;
const LEGACY_WINDOW_DEVAIM_FILES = new Set(['src/renderer/shared/api.ts']);
const LEGACY_DEVAIM_USE = /(?<![\w.])devaim\s*\.\s*([a-zA-Z]\w*)/g;
// What the old window still reads from window.devaim through src/renderer/shared/api.ts. Each part of Step 3 of the Vue
// migration (#166) moves the calls and events of its contexts onto their ports, and removes them here.
const LEGACY_DEVAIM_USES = [
  // Part 4: the rest, then shared/api.ts goes.
  ...['listTasks', 'createTask', 'updateTask', 'deleteTask', 'runTask', 'readTaskLog', 'onTaskUpdated', 'listNotifications'],
  ...['markNotificationsRead', 'deleteNotifications', 'onNotificationAdded', 'onNotificationOpened', 'listCoreSkills', 'addCoreSkill'],
  ...['removeCoreSkill', 'setCoreSkillEnabled', 'syncCoreSkills', 'onCoreSkillsSynced', 'listMemories', 'readMemory', 'writeMemory'],
  ...['createMemory', 'deleteMemory', 'scanImport', 'applyImport', 'fetchUpdateState', 'checkForUpdate', 'downloadUpdate'],
  ...['onUpdateChecked', 'openExternal', 'appLanguage', 'platform'],
];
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
  ...['agents.startProviderOAuthSignIn', 'agents.cancelProviderOAuthSignIn', 'agents.cancelOllamaPull', 'agents.onOllamaPullProgress'],
  ...['reviews.createFunctionalReviewImage', 'terminals.stopTerminal', 'terminals.writeTerminal', 'terminals.resizeTerminal'],
  ...['terminals.sendToAgent', 'terminals.onTerminalData', 'terminals.onTerminalExit'],
];
const VUE_SCRIPT_BLOCK = /<script\b[^>]*>([\s\S]*?)<\/script>/g;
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
      ({ file, specifier }) => file.startsWith('src/') && !isTest(file) && /^#(test|e2e)-support\//.test(specifier),
    );

    assert.deepEqual(testHelperImports, []);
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

  it('keep cross-context imports between migrated renderer contexts behind each context index.ts', () => {
    const imports = listImports();

    const violations = imports.filter(({ file, specifier }) => {
      if (isTest(file)) return false;
      const sourceContext = findMigratedRendererContext(file);
      if (!sourceContext) return false;
      const resolved = resolveImport(file, specifier);
      const targetMatch = /^src\/renderer\/([a-z-]+)\/(.+)$/.exec(resolved);
      if (!targetMatch) return false;
      const [, targetContext = '', targetRest = ''] = targetMatch;
      if (targetContext === sourceContext || targetContext === 'shared' || targetContext === 'app') return false;
      return targetRest !== 'index.ts';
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

  it('restrict window.devaim access in the renderer to context infrastructure adapters', () => {
    const rendererFiles = listSourceFiles('src/renderer').filter((file) => !isTest(file));

    const violations = rendererFiles.filter(
      (file) =>
        !isRendererLayer(file, 'infrastructure') && !LEGACY_WINDOW_DEVAIM_FILES.has(file) && WINDOW_DEVAIM_ACCESS.test(readFile(file)),
    );

    assert.deepEqual(violations, []);
  });

  it('let the old window read through shared/api.ts only what no port carries yet, and nothing a port already carries', () => {
    const legacyFiles = listSourceFiles('src/renderer').filter((file) => !isTest(file) && !LEGACY_WINDOW_DEVAIM_FILES.has(file));

    const uses = new Set(legacyFiles.flatMap((file) => [...readFile(file).matchAll(LEGACY_DEVAIM_USE)].map(([, use]) => use)));

    assert.deepEqual([...uses].sort(), [...LEGACY_DEVAIM_USES].sort());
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
    [...readScriptContent(file).matchAll(IMPORT_SPECIFIER)].map(([, specifier = '']) => ({
      file,
      specifier,
    })),
  );
}

function readScriptContent(file: string): string {
  const content = readFile(file);
  if (!file.endsWith('.vue')) return content;
  return [...content.matchAll(VUE_SCRIPT_BLOCK)].map(([, body = '']) => body).join('\n');
}

function readCodeContent(file: string): string {
  const content = readFile(file);
  return file.endsWith('.vue') ? content.replace(VUE_STYLE_BLOCK, '') : content;
}

function isLocaleFile(target: string): boolean {
  return target.startsWith(LOCALE_FOLDER) && target.endsWith('.json');
}

function isRenderingTexts(file: string): boolean {
  const scriptContent = readScriptContent(file);
  const importsRenderer = [...scriptContent.matchAll(IMPORT_SPECIFIER)].some(([, specifier = '']) =>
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
// index.ts of the contexts, main.ts, and shared/ui, widgets, i18n and cache.
function isOldWindowFile(file: string): boolean {
  return (
    file.startsWith('src/renderer/') &&
    file.endsWith('.ts') &&
    !isTest(file) &&
    file !== 'src/renderer/main.ts' &&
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
