import { spawn } from 'node:child_process';
import path from 'node:path';
import { BrowserWindow, app, shell } from 'electron';
import { type Language, resolveLanguage } from '#shared/i18n/languages.ts';
import { migrateLegacyModelIds } from './agents/application/legacy-model-ids.ts';
import { clearStaleVariants } from './agents/application/stale-variants.ts';
import { createAppSettings, createDependencies, createDiagnostics } from './composition-root.ts';
import { createDeadPageHandler } from './diagnostics/application/dead-page.ts';
import { logConsole } from './diagnostics/application/log-console.ts';
import { logFailedCall } from './diagnostics/application/log-failed-call.ts';
import { createUncaughtErrorHandler } from './diagnostics/application/uncaught-error.ts';
import { END_LINE, type RunningSystem, describeStart } from './diagnostics/domain/describe-start.ts';
import { showStartFailure } from './diagnostics/infrastructure/start-failure-box.ts';
import { openMedia } from './conversations/application/conversation-media.ts';
import { buildInvokeHandlers } from './interface/invoke-handlers.ts';
import { registerIpc } from './interface/register-ipc.ts';
import { allowMediaScheme, registerMediaScheme } from './interface/register-media-scheme.ts';
import { migrateLegacyClaudeMemories } from './memories/application/migrate-claude-memories.ts';
import { startTaskScheduler, stopTasksOnQuit } from './scheduling/application/scheduled-tasks.ts';
import { buildTaskView } from './scheduling/domain/scheduled-task.ts';
import { applyThemeSource, computeWindowBackgroundColor } from './settings/infrastructure/window-theme.ts';
import type { BundledSkills } from './skills/application/ports.ts';
import { startCoreSkillSync } from './skills/application/sync-core-skills.ts';
import { buildPreloadPath, buildRendererEntry } from './shared/infrastructure/app-entry-paths.ts';
import { findOwnAppImage } from './shared/infrastructure/app-image.ts';
import { isWebUrl } from './shared/infrastructure/external-url.ts';
import { buildOpencodeBinaryPath } from './shared/infrastructure/opencode-binary-path.ts';
import { loadLoginShellPath } from './shared/infrastructure/system.ts';
import { buildTitleBarOptions } from './shared/infrastructure/title-bar.ts';
import { buildUnpackedAppPath } from './shared/infrastructure/unpacked-app-path.ts';
import { startUpdateCheck } from './updates/application/check-for-update.ts';

const isHeadless = process.env.DEVAIM_HEADLESS === '1';

app.setName('devaim');
allowMediaScheme();
// The graphics card can fail to decode a video, and the window then stops being drawn: an AMD card does with X11. The processor is fast
// enough for the videos of a conversation.
if (process.platform === 'linux') app.commandLine.appendSwitch('disable-accelerated-video-decode');
if (isHeadless) app.dock?.hide();
if (process.env.DEVAIM_USER_DATA) app.setPath('userData', process.env.DEVAIM_USER_DATA);
const { log, secrets, logFolder } = createDiagnostics();
// The terminal that started devaim can close. A write to it then fails, and to say so would fail again, without end.
for (const output of [process.stdout, process.stderr]) output.on('error', () => {});
logConsole(log, console);
log.write('info', describeStart(describeSystem()));
app.on('quit', () => log.write('info', END_LINE));
process.on('unhandledRejection', (reason) => console.error('A promise failed, and nothing waited for it:', reason));
// Until devaim has started, nothing works yet, and there is no window to ask in.
let onUncaughtError: (error: unknown) => unknown = stopAfterFailedStart;
process.on('uncaughtException', (error) => onUncaughtError(error));
if (process.env.DEVAIM_KEEP_PATH !== '1') loadLoginShellPath();

Promise.all([app.whenReady(), waitForStartRelease()]).then(start).catch(stopAfterFailedStart);

app.on('window-all-closed', () => app.quit());

function start(): void {
  if (!app.isPackaged) app.dock?.setIcon(path.join(app.getAppPath(), 'build', 'icon.png'));
  const settings = createAppSettings(secrets);
  applyThemeSource(settings.fetchTheme());
  const window = createMainWindow();
  const dependencies = createDependencies({ window, settings, secrets, logFolder, opencodeBinaryPath: resolveOpencodeBinary() });
  copyShippedSkills(dependencies.bundledSkills);
  migrateLegacyModelIds(dependencies);
  migrateLegacyClaudeMemories(dependencies);
  clearStaleVariants(dependencies)
    .then(({ settings: clearedSettings, projects, tasks }) => {
      if (clearedSettings) dependencies.notify('settingsUpdated', clearedSettings);
      for (const project of projects) dependencies.notify('projectUpdated', project);
      for (const task of tasks) dependencies.notify('taskUpdated', buildTaskView(task, new Date()));
    })
    .catch((error: unknown) => console.warn('Could not check the efforts against the models of OpenCode:', error));
  registerIpc({
    invokeHandlers: buildInvokeHandlers(dependencies),
    sendHandlers: {
      writeTerminal: (sessionId, data) => dependencies.terminals.write(sessionId, data),
      resizeTerminal: (sessionId, cols, rows) => dependencies.terminals.resize(sessionId, cols, rows),
      logWindowError: (info, description) => log.write('error', `The window failed (${info}):`, description),
    },
    fetchAppLanguage: () => dependencies.settings.fetchAppLanguage(),
    onFailedCall: (method, error) => logFailedCall(log, method, error),
  });
  registerMediaScheme((address) => openMedia(dependencies, address));
  const { confirmation } = dependencies;
  onUncaughtError = createUncaughtErrorHandler({ confirmation, restart: restartDevaim });
  const onDeadPage = createDeadPageHandler({ confirmation, reload: () => window.webContents.reload(), quit: () => app.quit() });
  window.webContents.on('render-process-gone', (_event, details) => onDeadPage(details));
  const taskScheduler = startTaskScheduler(dependencies);
  startCoreSkillSync(dependencies);
  window.webContents.once('did-finish-load', () => startUpdateCheck(dependencies));
  let haveProcessesEnded = false;
  app.on('before-quit', (event) => {
    if (haveProcessesEnded) return;
    event.preventDefault();
    dependencies.devaimWatcher.unwatchAll();
    Promise.allSettled([
      dependencies.terminals.close(),
      dependencies.openConversations.closeAll(),
      dependencies.quickPrompts.closeAll(),
      dependencies.providerSignInSessions.closeAll(),
      stopTasksOnQuit(dependencies, taskScheduler),
    ])
      .then(() => dependencies.opencode.close())
      .finally(() => {
        haveProcessesEnded = true;
        app.quit();
      });
  });
  const rendererEntry = buildRendererEntry({
    appPath: app.getAppPath(),
    isPackaged: app.isPackaged,
    rendererUrl: process.env.ELECTRON_RENDERER_URL,
  });
  if (rendererEntry.kind === 'url') window.loadURL(rendererEntry.url);
  else window.loadFile(rendererEntry.filePath);
}

function stopAfterFailedStart(error: unknown): void {
  console.error('devaim could not start:', error);
  showStartFailure(error, { language: fetchStartLanguage(), logFolder });
  app.exit(1);
}

// The settings can be what keeps devaim from starting.
function fetchStartLanguage(): Language {
  try {
    return createAppSettings(secrets).fetchAppLanguage();
  } catch {
    return resolveLanguage(app.getLocale());
  }
}

// Quits as the user does, so the agents and the tasks end first. The relaunch of Electron starts nothing from an AppImage:
// its file starts once this devaim has ended.
function restartDevaim(): void {
  const appImagePath = findOwnAppImage(process.env, process.execPath);
  if (appImagePath) app.once('quit', () => spawn(appImagePath, process.argv.slice(1), { detached: true, stdio: 'ignore' }).unref());
  else app.relaunch();
  app.quit();
}

function describeSystem(): RunningSystem {
  return {
    version: app.getVersion(),
    isPackaged: app.isPackaged,
    platform: process.platform,
    systemVersion: process.getSystemVersion(),
    arch: process.arch,
    electronVersion: process.versions.electron,
  };
}

function waitForStartRelease(): Promise<void> {
  if (process.env.DEVAIM_HOLD_START !== '1') return Promise.resolve();
  const { promise, resolve } = Promise.withResolvers<void>();
  Object.assign(globalThis, { releaseStart: resolve });
  return promise;
}

function createMainWindow(): BrowserWindow {
  const window = new BrowserWindow({
    show: !isHeadless,
    width: 1480,
    height: 920,
    minWidth: 980,
    minHeight: 620,
    backgroundColor: computeWindowBackgroundColor(),
    ...buildTitleBarOptions(process.platform),
    webPreferences: {
      preload: buildPreloadPath(app.getAppPath()),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: !isHeadless,
    },
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (isWebUrl(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event, url) => {
    if (url === window.webContents.getURL()) return;
    event.preventDefault();
    if (isWebUrl(url)) shell.openExternal(url);
  });
  return window;
}

function resolveOpencodeBinary(): string {
  if (process.env.DEVAIM_OPENCODE_BIN) return process.env.DEVAIM_OPENCODE_BIN;
  return buildOpencodeBinaryPath({ appDirectory: buildUnpackedAppPath(app.getAppPath()), platform: process.platform, arch: process.arch });
}

// Briefs name the copy, whose path survives a restart. Without it, devaim keeps naming the skills inside the app.
function copyShippedSkills(bundledSkills: BundledSkills): void {
  try {
    bundledSkills.copyShippedSkills();
  } catch (error) {
    console.warn(`Could not copy the skills shipped with devaim: ${(error as Error).message}`);
  }
}
