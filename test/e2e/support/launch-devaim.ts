import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { type ElectronApplication, type Page, _electron as electron } from 'playwright';
import type { Project } from '../../../src/shared/contract/projects.ts';
import { type Language, type TranslationParams, translate } from '../../../src/shared/i18n/translate.ts';
import { FAKE_BIN_DIRECTORY } from '../../support/fake-binaries.ts';
import { type FakeServices, VALID_TOKEN, startFakeServices } from '../../support/fake-services.ts';
import { createDemoRepository, createTemporaryDirectory } from '../../support/temporary.ts';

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
  close(): Promise<void>;
}

export async function launchDevaim({
  language = 'en',
  settings = {},
  userDataFiles = {},
  environment = {},
}: {
  language?: Language;
  settings?: Record<string, unknown>;
  userDataFiles?: Record<string, unknown>;
  environment?: Record<string, string>;
} = {}): Promise<DevaimSession> {
  const root = createTemporaryDirectory('devaim-e2e-');
  const services = await startFakeServices();
  const { repoPath, worktreeDir } = createDemoRepository(root);
  const userDataPath = path.join(root, 'user-data');
  const homePath = path.join(root, 'home');
  fs.mkdirSync(userDataPath);
  fs.mkdirSync(homePath);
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
      ...settings,
    }),
  );
  for (const [fileName, data] of Object.entries(userDataFiles)) fs.writeFileSync(path.join(userDataPath, fileName), JSON.stringify(data));
  const packagedExecutable = process.env.DEVAIM_E2E_EXECUTABLE;
  const app = await electron.launch({
    executablePath: packagedExecutable ?? ELECTRON_PATH,
    args: packagedExecutable ? ['--use-mock-keychain'] : ['--use-mock-keychain', APP_DIRECTORY],
    env: {
      ...process.env,
      HOME: homePath,
      DEVAIM_USER_DATA: userDataPath,
      DEVAIM_OPENCODE_BIN: path.join(FAKE_BIN_DIRECTORY, 'opencode'),
      DEVAIM_EXTRA_PATH: FAKE_BIN_DIRECTORY,
      DEVAIM_TRELLO_API_URL: services.trelloUrl,
      DEVAIM_FIGMA_API_URL: services.figmaUrl,
      TRELLO_TOKEN: VALID_TOKEN,
      CONFLUENCE_API_TOKEN: VALID_TOKEN,
      FIGMA_TOKEN: VALID_TOKEN,
      DEVAIM_OPENROUTER_URL: services.openRouterUrl,
      ...environment,
    },
  });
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
  const page = await app.firstWindow();
  page.setDefaultTimeout(STEP_TIMEOUT_MS);
  const t = (text: string, params?: TranslationParams) => translate(language, text, params);
  await page.getByRole('navigation', { name: t('Projects') }).waitFor();
  return {
    app,
    page,
    services,
    repoPath,
    rootPath: root,
    t,
    fetchProject(issueNumber) {
      const projects = JSON.parse(fs.readFileSync(path.join(userDataPath, 'projects.json'), 'utf8')) as Project[];
      const project = projects.find((candidate) => candidate.issue.number === issueNumber);
      if (!project) throw new Error(`No project for issue ${issueNumber}.`);
      return project;
    },
    async close() {
      const appProcess = app.process();
      await Promise.race([app.close(), new Promise((resolve) => setTimeout(resolve, CLOSE_TIMEOUT_MS))]);
      if (appProcess.exitCode === null) appProcess.kill('SIGKILL');
      await services.close();
    },
  };
}

export async function answerNextConfirmation(app: ElectronApplication, isConfirmed: boolean): Promise<void> {
  await app.evaluate(
    ({ dialog }, response) => {
      dialog.showMessageBox = (async () => ({ response, checkboxChecked: false })) as unknown as typeof dialog.showMessageBox;
    },
    isConfirmed ? 0 : 1,
  );
}
