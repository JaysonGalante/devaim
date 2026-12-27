import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { type ElectronApplication, type Locator, type Page, _electron as electron } from 'playwright';
import type { Project } from '#shared/contract';
import type { Language } from '#shared/i18n/languages.ts';
import { createTextRenderer } from '#shared/i18n/render-text.ts';
import { type MessageKey, type TranslationParams, text } from '#shared/i18n/text.ts';
import { FAKE_BIN_DIRECTORY } from '#test-support/fake-binaries.ts';
import { installFakeClaudeCode, signInToFakeClaudeCode } from '#test-support/fake-claude-code.ts';
import { type RecordedGhCall, readRecordedGhCalls } from '#test-support/fake-gh-calls.ts';
import { type FakeServices, VALID_TOKEN, startFakeServices } from '#test-support/fake-services.ts';
import { createDemoRepository } from '#test-support/temporary.ts';
import { buildAllowedProgramLocations } from './allowed-programs.ts';
import { createIsolatedPathDirectories, findForeignPathDirectories, writeLoginProfiles } from './isolated-path.ts';
import { endProcesses, killProcessTree } from './process-tree.ts';
import { createRunDirectory, removeRunDirectory } from './run-directory.ts';
import { RUN_MARKER_VARIABLE, type RunProcess, buildRunMarkerArgument, findForeignPrograms, listRunProcesses } from './run-processes.ts';

const APP_DIRECTORY = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const ELECTRON_PATH = createRequire(import.meta.url)('electron') as string;
const WINDOW_SIZE = { width: 1440, height: 900 };
const STEP_TIMEOUT_MS = 15_000;
const CLOSE_TIMEOUT_MS = 5_000;
// The window of a test run is never shown. Once a modal dialog has closed in it, Chromium draws one frame a second, and
// Playwright waits for two frames before each click: a click took 2 s instead of 40 ms (#153).
const CHROMIUM_SWITCHES = ['--disable-frame-rate-limit'];
const SYSTEM_SHELL = process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash';
const INHERITED_VARIABLES = [
  'TMPDIR',
  'TZ',
  'LANG',
  'USER',
  'LOGNAME',
  '__CF_USER_TEXT_ENCODING',
  'DISPLAY',
  'WAYLAND_DISPLAY',
  'XAUTHORITY',
  'XDG_RUNTIME_DIR',
  'DBUS_SESSION_BUS_ADDRESS',
  'ELECTRON_ENABLE_LOGGING',
];

interface RestartOptions {
  findFirstScreen?: (page: Page) => Locator;
  beforeStart?: (app: ElectronApplication) => Promise<void>;
}

export interface DevaimSession {
  app: ElectronApplication;
  page: Page;
  services: FakeServices;
  repoPath: string;
  rootPath: string;
  t(key: MessageKey, params?: TranslationParams): string;
  fetchProject(issueNumber: number): Project;
  fetchProjectByTitle(title: string): Project;
  listRecordedGhCalls(): RecordedGhCall[];
  // findFirstScreen gives what shows once devaim started, when it is not the sidebar, such as why it could not start.
  // beforeStart runs once the main process is there, and before devaim starts.
  restart(options?: RestartOptions): Promise<{ hasQuitInTime: boolean }>;
  close(options?: { timeoutMs?: number }): Promise<{ hasQuitInTime: boolean }>;
}

export async function launchDevaim({
  language = 'en',
  settings = {},
  userDataFiles = {},
  environment = {},
  claudeCode = 'missing',
}: {
  language?: Language;
  settings?: Record<string, unknown>;
  userDataFiles?: Record<string, unknown>;
  environment?: Record<string, string>;
  claudeCode?: 'missing' | 'signed-out' | 'signed-in';
} = {}): Promise<DevaimSession> {
  const root = await createRunDirectory();
  const services = await startFakeServices();
  const { repoPath, worktreeDir } = createDemoRepository(root);
  const userDataPath = path.join(root, 'user-data');
  const homePath = path.join(root, 'home');
  const ghRecordPath = path.join(root, 'gh-calls.jsonl');
  const claudeLoginPath = path.join(root, 'claude-login.json');
  fs.mkdirSync(userDataPath);
  fs.mkdirSync(homePath);
  if (claudeCode !== 'missing') installFakeClaudeCode(homePath);
  if (claudeCode === 'signed-in') signInToFakeClaudeCode(claudeLoginPath);
  fs.writeFileSync(
    path.join(userDataPath, 'settings.json'),
    JSON.stringify({
      repoPath,
      worktreeDir,
      baseBranch: 'dev',
      setupCommand: '',
      appLanguage: language,
      trelloApiKey: 'demo-key',
      confluenceSiteUrl: services.confluenceUrl,
      confluenceEmail: 'demo@example.com',
      theme: 'dark',
      // devaim tells it only while its window is behind another one, which a test cannot know.
      mutedNotificationKinds: ['agent-done'],
      ...settings,
    }),
  );
  for (const [fileName, data] of Object.entries(userDataFiles)) fs.writeFileSync(path.join(userDataPath, fileName), JSON.stringify(data));
  const pathDirectories = createIsolatedPathDirectories(root);
  const environmentVariables = {
    ...pickInheritedVariables(),
    PATH: pathDirectories.join(path.delimiter),
    SHELL: SYSTEM_SHELL,
    HOME: homePath,
    XDG_CONFIG_HOME: path.join(homePath, '.config'),
    XDG_DATA_HOME: path.join(homePath, '.local', 'share'),
    XDG_STATE_HOME: path.join(homePath, '.local', 'state'),
    XDG_CACHE_HOME: path.join(homePath, '.cache'),
    DEVAIM_HEADLESS: process.env.DEVAIM_E2E_HEADED === '1' ? '' : '1',
    DEVAIM_USER_DATA: userDataPath,
    DEVAIM_KEEP_PATH: '1',
    [RUN_MARKER_VARIABLE]: root,
    DEVAIM_OPENCODE_BIN: path.join(FAKE_BIN_DIRECTORY, 'opencode'),
    DEVAIM_TRELLO_API_URL: services.trelloUrl,
    DEVAIM_FIGMA_API_URL: services.figmaUrl,
    TRELLO_TOKEN: VALID_TOKEN,
    CONFLUENCE_API_TOKEN: VALID_TOKEN,
    FIGMA_TOKEN: VALID_TOKEN,
    DEVAIM_OPENROUTER_URL: services.openRouterUrl,
    DEVAIM_OLLAMA_URL: services.ollamaUrl,
    OPENCODE_CONFIG: writeLocalModelServersConfig(root, services),
    OPENCODE_DISABLE_MODELS_FETCH: '1',
    OPENCODE_DISABLE_AUTOUPDATE: '1',
    DEVAIM_FAKE_GH_RECORD: ghRecordPath,
    DEVAIM_CLAUDE_BIN: path.join(homePath, '.local', 'bin', 'claude'),
    DEVAIM_CLAUDE_INSTALLER_URL: services.claudeInstallerUrl,
    DEVAIM_FAKE_CLAUDE_LOGIN: claudeLoginPath,
    ...environment,
  };
  writeLoginProfiles(homePath, environmentVariables.PATH);
  let launchedApp: { app: ElectronApplication; page: Page };
  try {
    launchedApp = await startApp({ root, language, environmentVariables, pathDirectories });
  } catch (error) {
    await runEveryStep([() => services.close(), () => removeRunDirectory(root)]);
    throw error;
  }
  const renderText = createTextRenderer(language);
  const t = (key: MessageKey, params?: TranslationParams) => renderText(text(key, params));
  const fetchProjects = () => JSON.parse(fs.readFileSync(path.join(userDataPath, 'projects.json'), 'utf8')) as Project[];
  let closing: Promise<{ hasQuitInTime: boolean }> | undefined;
  const session: DevaimSession = {
    ...launchedApp,
    services,
    repoPath,
    rootPath: root,
    t,
    fetchProject(issueNumber) {
      const project = fetchProjects().find((candidate) => candidate.issue.number === issueNumber);
      if (!project) throw new Error(`No project for issue ${issueNumber}.`);
      return project;
    },
    fetchProjectByTitle(title) {
      const project = fetchProjects().find((candidate) => candidate.issue.title === title);
      if (!project) throw new Error(`No project titled ${title}.`);
      return project;
    },
    listRecordedGhCalls: () => readRecordedGhCalls(ghRecordPath),
    async restart({ findFirstScreen, beforeStart } = {}) {
      const { hasQuitInTime } = await closeApp(session.app);
      Object.assign(session, await startApp({ root, language, environmentVariables, pathDirectories, findFirstScreen, beforeStart }));
      return { hasQuitInTime };
    },
    close(options) {
      closing ??= closeSession(options);
      return closing;
    },
  };
  return session;

  async function closeSession({ timeoutMs }: { timeoutMs?: number } = {}) {
    let runProcesses: RunProcess[] = [];
    let closeResult = { hasQuitInTime: false };
    await runEveryStep([
      () => {
        runProcesses = listRunProcesses(root);
        assertOnlyFakesRan(runProcesses, root);
      },
      async () => {
        closeResult = await closeApp(session.app, timeoutMs);
      },
      () => endProcesses(runProcesses.map(({ processId }) => processId)),
      () => services.close(),
      () => removeRunDirectory(root),
    ]);
    return closeResult;
  }
}

async function runEveryStep(steps: Array<() => unknown>): Promise<void> {
  const errors: unknown[] = [];
  for (const step of steps) {
    try {
      await step();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length === 1) throw errors[0];
  if (errors.length > 1) throw new AggregateError(errors, 'Several steps of closing devaim failed.');
}

function assertOnlyFakesRan(runProcesses: RunProcess[], root: string): void {
  const foreignPrograms = findForeignPrograms(runProcesses, buildAllowedProgramLocations(root));
  if (foreignPrograms.length > 0) throw new Error(`devaim ran tools from outside the fakes: ${foreignPrograms.join(', ')}.`);
}

function pickInheritedVariables() {
  return Object.fromEntries(Object.entries(process.env).filter(([name]) => INHERITED_VARIABLES.includes(name) || name.startsWith('LC_')));
}

function writeLocalModelServersConfig(root: string, services: FakeServices): string {
  const configPath = path.join(root, 'opencode.json');
  const providers = {
    ollama: { settings: { baseURL: `${services.ollamaUrl}/v1` } },
    lmstudio: { settings: { baseURL: `${services.lmStudioUrl}/v1` } },
  };
  fs.writeFileSync(configPath, JSON.stringify({ providers }));
  return configPath;
}

async function startApp({
  root,
  language,
  environmentVariables,
  pathDirectories,
  findFirstScreen = (page) => page.getByRole('navigation', { name: createTextRenderer(language)(text('projects.sidebar.projects')) }),
  beforeStart,
}: RestartOptions & {
  root: string;
  language: Language;
  environmentVariables: Record<string, string>;
  pathDirectories: string[];
}): Promise<{ app: ElectronApplication; page: Page }> {
  const packagedExecutable = process.env.DEVAIM_E2E_EXECUTABLE;
  const app = await electron.launch({
    executablePath: packagedExecutable ? path.resolve(packagedExecutable) : ELECTRON_PATH,
    cwd: root,
    args: [...CHROMIUM_SWITCHES, '--use-mock-keychain', buildRunMarkerArgument(root), ...(packagedExecutable ? [] : [APP_DIRECTORY])],
    colorScheme: null,
    env: { ...environmentVariables, DEVAIM_HOLD_START: '1' },
  });
  app.once('close', () => endedApps.add(app));
  const appProcess = app.process();
  try {
    await assertIsolatedPath(app, pathDirectories);
    // It waits for a click, which no test can give, and devaim ends right after: readErrorBox() reads it.
    await app.evaluate(({ app: electronApp, dialog }) => {
      const { writeFileSync } = process.getBuiltinModule('node:fs');
      dialog.showErrorBox = (title, content) =>
        writeFileSync(`${electronApp.getPath('userData')}/error-box.json`, JSON.stringify({ title, content }));
    });
    await beforeStart?.(app);
    await app.evaluate(
      ({ app: electronApp, BrowserWindow }) =>
        new Promise<void>((resolve) => {
          const windowButtonColors: Electron.TitleBarOverlayOptions[] = [];
          Object.assign(globalThis, { windowButtonColors });
          const { setTitleBarOverlay } = BrowserWindow.prototype;
          BrowserWindow.prototype.setTitleBarOverlay = function recordColors(this: Electron.BrowserWindow, options) {
            windowButtonColors.push(options);
            setTitleBarOverlay.call(this, options);
          };
          electronApp.once('browser-window-created', (_event, window) => {
            window.webContents.once('did-start-loading', () => {
              Object.assign(globalThis, { firstWindowBackground: window.getBackgroundColor() });
            });
            resolve();
          });
          (globalThis as unknown as { releaseStart(): void }).releaseStart();
        }),
    );
    await app.evaluate(
      ({ BrowserWindow }, { width, height }) => BrowserWindow.getAllWindows()[0]?.setContentSize(width, height),
      WINDOW_SIZE,
    );
    await app.evaluate(({ Notification }) => {
      const shownNotifications: Electron.Notification[] = [];
      Object.assign(globalThis, { shownNotifications });
      Notification.prototype.show = function show(this: Electron.Notification) {
        shownNotifications.push(this);
      };
    });
    await app.evaluate(({ shell }) => {
      const openedPaths: string[] = [];
      const openedUrls: string[] = [];
      Object.assign(globalThis, { openedPaths, openedUrls });
      shell.openPath = async (filePath: string) => {
        openedPaths.push(filePath);
        return '';
      };
      shell.showItemInFolder = (filePath: string) => {
        openedPaths.push(filePath);
      };
      shell.openExternal = async (url: string) => {
        openedUrls.push(url);
      };
    });
    const page = await app.firstWindow();
    page.setDefaultTimeout(STEP_TIMEOUT_MS);
    await findFirstScreen(page).waitFor();
    return { app, page };
  } catch (error) {
    await closeApp(app).catch(() => {});
    throw Object.assign(error as Error, { exitCode: appProcess.exitCode });
  }
}

async function assertIsolatedPath(app: ElectronApplication, allowedDirectories: string[]): Promise<void> {
  const foreignDirectories = findForeignPathDirectories(await app.evaluate(() => process.env.PATH ?? ''), allowedDirectories);
  if (foreignDirectories.length > 0)
    throw new Error(`devaim would run tools from outside the fakes: its PATH holds ${foreignDirectories.join(', ')}.`);
}

// The apps that quit by themselves, such as on a failed start: Playwright no longer gives their process.
const endedApps = new WeakSet<ElectronApplication>();

async function closeApp(app: ElectronApplication, timeoutMs = CLOSE_TIMEOUT_MS) {
  if (endedApps.has(app)) return { hasQuitInTime: true };
  const appProcess = app.process();
  await Promise.race([app.close(), new Promise((resolve) => setTimeout(resolve, timeoutMs))]);
  const hasQuitInTime = appProcess.exitCode !== null || appProcess.signalCode !== null;
  if (!hasQuitInTime) await killProcessTree(appProcess);
  return { hasQuitInTime };
}

// The last box that devaim showed without a window, such as why it could not start.
export function readErrorBox({ rootPath }: Pick<DevaimSession, 'rootPath'>): { title: string; content: string } {
  return JSON.parse(fs.readFileSync(path.join(rootPath, 'user-data', 'error-box.json'), 'utf8')) as { title: string; content: string };
}

export function listOpenedPaths(app: ElectronApplication): Promise<string[]> {
  return app.evaluate(() => (globalThis as unknown as { openedPaths: string[] }).openedPaths);
}

export function listOpenedUrls(app: ElectronApplication): Promise<string[]> {
  return app.evaluate(() => (globalThis as unknown as { openedUrls: string[] }).openedUrls);
}

export function readFirstWindowBackground(app: ElectronApplication): Promise<string | undefined> {
  return app.evaluate(() => (globalThis as unknown as { firstWindowBackground?: string }).firstWindowBackground);
}

export function listWindowButtonColors(app: ElectronApplication): Promise<Electron.TitleBarOverlayOptions[]> {
  return app.evaluate(() => (globalThis as unknown as { windowButtonColors: Electron.TitleBarOverlayOptions[] }).windowButtonColors);
}

export function countShownNotifications(app: ElectronApplication): Promise<number> {
  return app.evaluate(() => (globalThis as unknown as { shownNotifications: unknown[] }).shownNotifications.length);
}

export async function answerNextConfirmation(app: ElectronApplication, isConfirmed: boolean): Promise<void> {
  await app.evaluate(
    ({ dialog }, response) => {
      const shownConfirmations: Electron.MessageBoxOptions[] = [];
      Object.assign(globalThis, { shownConfirmations });
      dialog.showMessageBox = (async (...args: unknown[]) => {
        shownConfirmations.push(args.at(-1) as Electron.MessageBoxOptions);
        return { response, checkboxChecked: false };
      }) as unknown as typeof dialog.showMessageBox;
    },
    isConfirmed ? 0 : 1,
  );
}

export async function holdNextConfirmation(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ dialog }) => {
    const shownConfirmations: Electron.MessageBoxOptions[] = [];
    const { promise: response, resolve: releaseConfirmation } = Promise.withResolvers<number>();
    Object.assign(globalThis, { shownConfirmations, releaseConfirmation });
    dialog.showMessageBox = (async (...args: unknown[]) => {
      shownConfirmations.push(args.at(-1) as Electron.MessageBoxOptions);
      return { response: await response, checkboxChecked: false };
    }) as unknown as typeof dialog.showMessageBox;
  });
}

export async function releaseConfirmation(app: ElectronApplication, isConfirmed: boolean): Promise<void> {
  await app.evaluate(
    (_electron, response) => (globalThis as unknown as { releaseConfirmation(response: number): void }).releaseConfirmation(response),
    isConfirmed ? 0 : 1,
  );
}

export function listShownConfirmations(app: ElectronApplication): Promise<Array<{ message: string; detail?: string; buttons?: string[] }>> {
  return app.evaluate(() =>
    (globalThis as unknown as { shownConfirmations: Electron.MessageBoxOptions[] }).shownConfirmations.map(
      ({ message, detail, buttons }) => ({
        message,
        detail,
        buttons,
      }),
    ),
  );
}
