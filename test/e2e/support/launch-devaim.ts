import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { type ElectronApplication, type Page, _electron as electron } from 'playwright';
import type { Project } from '#shared/contract';
import { type Language, type TranslationParams, translate } from '#shared/i18n/translate.ts';
import { FAKE_BIN_DIRECTORY } from '#test-support/fake-binaries.ts';
import { installFakeClaudeCode, signInToFakeClaudeCode } from '#test-support/fake-claude-code.ts';
import { type RecordedGhCall, readRecordedGhCalls } from '#test-support/fake-gh-calls.ts';
import { type FakeServices, VALID_TOKEN, startFakeServices } from '#test-support/fake-services.ts';
import { createDemoRepository, createUnmanagedTemporaryDirectory, removeTemporaryDirectory } from '#test-support/temporary.ts';
import { killProcessTree } from './process-tree.ts';

const APP_DIRECTORY = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const ELECTRON_PATH = createRequire(import.meta.url)('electron') as string;
const WINDOW_SIZE = { width: 1440, height: 900 };
const STEP_TIMEOUT_MS = 15_000;
const CLOSE_TIMEOUT_MS = 5_000;

export interface DevaimSession {
  app: ElectronApplication;
  page: Page;
  services: FakeServices;
  repoPath: string;
  rootPath: string;
  t(text: string, params?: TranslationParams): string;
  fetchProject(issueNumber: number): Project;
  fetchProjectByTitle(title: string): Project;
  listRecordedGhCalls(): RecordedGhCall[];
  restart(): Promise<{ hasQuitInTime: boolean }>;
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
  const root = createUnmanagedTemporaryDirectory('devaim-e2e-');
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
      ...settings,
    }),
  );
  for (const [fileName, data] of Object.entries(userDataFiles)) fs.writeFileSync(path.join(userDataPath, fileName), JSON.stringify(data));
  const {
    OPENCODE_CONFIG_DIR: _opencodeConfigDirectory,
    ANTHROPIC_API_KEY: _anthropicApiKey,
    ANTHROPIC_AUTH_TOKEN: _anthropicAuthToken,
    ...inheritedVariables
  } = process.env;
  const environmentVariables = {
    ...inheritedVariables,
    HOME: homePath,
    XDG_CONFIG_HOME: path.join(homePath, '.config'),
    XDG_DATA_HOME: path.join(homePath, '.local', 'share'),
    XDG_STATE_HOME: path.join(homePath, '.local', 'state'),
    XDG_CACHE_HOME: path.join(homePath, '.cache'),
    DEVAIM_HEADLESS: process.env.DEVAIM_E2E_HEADED === '1' ? '' : '1',
    DEVAIM_USER_DATA: userDataPath,
    DEVAIM_OPENCODE_BIN: path.join(FAKE_BIN_DIRECTORY, 'opencode'),
    DEVAIM_EXTRA_PATH: FAKE_BIN_DIRECTORY,
    DEVAIM_TRELLO_API_URL: services.trelloUrl,
    DEVAIM_FIGMA_API_URL: services.figmaUrl,
    TRELLO_TOKEN: VALID_TOKEN,
    CONFLUENCE_API_TOKEN: VALID_TOKEN,
    FIGMA_TOKEN: VALID_TOKEN,
    DEVAIM_OPENROUTER_URL: services.openRouterUrl,
    DEVAIM_OLLAMA_URL: services.ollamaUrl,
    DEVAIM_FAKE_GH_RECORD: ghRecordPath,
    DEVAIM_CLAUDE_BIN: path.join(homePath, '.local', 'bin', 'claude'),
    DEVAIM_CLAUDE_INSTALLER_URL: services.claudeInstallerUrl,
    DEVAIM_FAKE_CLAUDE_LOGIN: claudeLoginPath,
    ...environment,
  };
  let launchedApp: { app: ElectronApplication; page: Page };
  try {
    launchedApp = await startApp({ language, environmentVariables });
  } catch (error) {
    await services.close();
    removeTemporaryDirectory(root);
    throw error;
  }
  const t = (text: string, params?: TranslationParams) => translate(language, text, params);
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
    async restart() {
      const { hasQuitInTime } = await closeApp(session.app);
      Object.assign(session, await startApp({ language, environmentVariables }));
      return { hasQuitInTime };
    },
    close(options) {
      closing ??= closeSession(options);
      return closing;
    },
  };
  return session;

  async function closeSession({ timeoutMs }: { timeoutMs?: number } = {}) {
    try {
      return await closeApp(session.app, timeoutMs);
    } finally {
      await services.close();
      removeTemporaryDirectory(root);
    }
  }
}

async function startApp({
  language,
  environmentVariables,
}: {
  language: Language;
  environmentVariables: Record<string, string>;
}): Promise<{ app: ElectronApplication; page: Page }> {
  const packagedExecutable = process.env.DEVAIM_E2E_EXECUTABLE;
  const app = await electron.launch({
    executablePath: packagedExecutable ?? ELECTRON_PATH,
    args: ['--use-mock-keychain', ...(packagedExecutable ? [] : [APP_DIRECTORY])],
    colorScheme: null,
    env: { ...environmentVariables, DEVAIM_HOLD_START: '1' },
  });
  try {
    await app.evaluate(
      ({ app: electronApp }) =>
        new Promise<void>((resolve) => {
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
      Object.assign(globalThis, { openedPaths });
      shell.openPath = async (filePath: string) => {
        openedPaths.push(filePath);
        return '';
      };
      shell.showItemInFolder = (filePath: string) => {
        openedPaths.push(filePath);
      };
    });
    const page = await app.firstWindow();
    page.setDefaultTimeout(STEP_TIMEOUT_MS);
    await page.getByRole('navigation', { name: translate(language, 'Projects') }).waitFor();
    return { app, page };
  } catch (error) {
    await closeApp(app).catch(() => {});
    throw error;
  }
}

async function closeApp(app: ElectronApplication, timeoutMs = CLOSE_TIMEOUT_MS) {
  const appProcess = app.process();
  await Promise.race([app.close(), new Promise((resolve) => setTimeout(resolve, timeoutMs))]);
  const hasQuitInTime = appProcess.exitCode !== null || appProcess.signalCode !== null;
  if (!hasQuitInTime) await killProcessTree(appProcess);
  return { hasQuitInTime };
}

export function listOpenedPaths(app: ElectronApplication): Promise<string[]> {
  return app.evaluate(() => (globalThis as unknown as { openedPaths: string[] }).openedPaths);
}

export function readFirstWindowBackground(app: ElectronApplication): Promise<string | undefined> {
  return app.evaluate(() => (globalThis as unknown as { firstWindowBackground?: string }).firstWindowBackground);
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
