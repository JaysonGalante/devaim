import path from 'node:path';
import { BrowserWindow, app, shell } from 'electron';
import { createAppSettings, createDependencies } from './composition-root.ts';
import { buildInvokeHandlers } from './interface/invoke-handlers.ts';
import { registerIpc } from './interface/register-ipc.ts';
import { startTaskScheduler } from './scheduling/application/scheduled-tasks.ts';
import { applyThemeSource, computeWindowBackgroundColor } from './settings/infrastructure/window-theme.ts';
import { startCoreSkillSync } from './skills/application/sync-core-skills.ts';
import { isWebUrl } from './shared/infrastructure/external-url.ts';
import { loadLoginShellPath } from './shared/infrastructure/system.ts';
import { buildTitleBarOptions } from './shared/infrastructure/title-bar.ts';
import { buildUnpackedAppPath } from './shared/infrastructure/unpacked-app-path.ts';
import { startUpdateCheck } from './updates/application/check-for-update.ts';

const isHeadless = process.env.DEVAIM_HEADLESS === '1';

app.setName('devaim');
if (isHeadless) app.dock?.hide();
if (process.env.DEVAIM_USER_DATA) app.setPath('userData', process.env.DEVAIM_USER_DATA);
loadLoginShellPath();
if (process.env.DEVAIM_EXTRA_PATH) process.env.PATH = `${process.env.DEVAIM_EXTRA_PATH}${path.delimiter}${process.env.PATH ?? ''}`;

Promise.all([app.whenReady(), waitForStartRelease()]).then(() => {
  if (!app.isPackaged) app.dock?.setIcon(path.join(app.getAppPath(), 'build', 'icon.png'));
  const settings = createAppSettings();
  applyThemeSource(settings.fetchTheme());
  const window = createMainWindow();
  const dependencies = createDependencies({ window, settings, opencodeBinaryPath: resolveOpencodeBinary() });
  registerIpc({
    invokeHandlers: buildInvokeHandlers(dependencies),
    sendHandlers: {
      writeTerminal: (sessionId, data) => dependencies.terminals.write(sessionId, data),
      resizeTerminal: (sessionId, cols, rows) => dependencies.terminals.resize(sessionId, cols, rows),
    },
    fetchAppLanguage: () => dependencies.settings.fetchAppLanguage(),
  });
  startTaskScheduler(dependencies);
  startCoreSkillSync(dependencies);
  window.webContents.once('did-finish-load', () => startUpdateCheck(dependencies));
  let haveTerminalsEnded = false;
  app.on('before-quit', (event) => {
    if (haveTerminalsEnded) return;
    event.preventDefault();
    dependencies.devaimWatcher.unwatchAll();
    dependencies.terminals.close().then(() => {
      haveTerminalsEnded = true;
      app.quit();
    });
  });
  window.loadFile(path.join(app.getAppPath(), 'src', 'renderer', 'index.html'));
});

app.on('window-all-closed', () => app.quit());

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
      preload: path.join(app.getAppPath(), 'dist', 'preload.cjs'),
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
  const platformName = process.platform === 'win32' ? 'windows' : process.platform;
  const binaryName = process.platform === 'win32' ? 'opencode.exe' : 'opencode';
  const appDirectory = buildUnpackedAppPath(app.getAppPath());
  return path.join(appDirectory, 'node_modules', `opencode-${platformName}-${process.arch}`, 'bin', binaryName);
}
