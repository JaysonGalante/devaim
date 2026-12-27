import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { ElectronApplication } from 'playwright';
import { writeFakeProgram } from '#test-support/fake-binaries.ts';
import { itParam } from '#test-support/it-param.ts';
import { resolveLanguage } from '#shared/i18n/languages.ts';
import { createTextRenderer } from '#shared/i18n/render-text.ts';
import { text } from '#shared/i18n/text.ts';
import { type DevaimSession, answerNextConfirmation, launchDevaim, listShownConfirmations, readErrorBox } from './support/launch-devaim.ts';
import { readLog } from './support/read-log.ts';
import { waitUntil } from './support/wait-until.ts';

// An argument that the launcher gives to devaim.
const RUN_ARGUMENT = '--use-mock-keychain';

describe('An error that nothing caught in the main process', () => {
  it('is in the log, and devaim asks once whether to restart: it goes on when the user keeps working', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await answerNextConfirmation(devaim.app, false);

    await throwInMainProcess(devaim.app, 'first failure');
    await waitUntil(async () => (await listShownConfirmations(devaim.app)).length > 0);
    await throwInMainProcess(devaim.app, 'second failure');

    assert.deepEqual(listErrors(devaim, 'Nothing caught this error'), [
      'Nothing caught this error: Error: first failure',
      'Nothing caught this error: Error: second failure',
    ]);
    assert.deepEqual(await listShownConfirmations(devaim.app), [
      {
        message: devaim.t('diagnostics.uncaughtError.title'),
        detail: `first failure\n\n${devaim.t('diagnostics.uncaughtError.hint')}`,
        buttons: [devaim.t('diagnostics.uncaughtError.restart'), devaim.t('diagnostics.uncaughtError.keepWorking')],
      },
    ]);
    await devaim.page.getByRole('button', { name: devaim.t('common.settings'), exact: true }).click();
    await devaim.page.getByRole('heading', { level: 1, name: devaim.t('common.settings') }).waitFor();
  });

  itParam(
    'restarts devaim when the user asks for it, after a quit that ends what runs: ${value.from}',
    [
      { from: 'installed', findAppFolder: null, expected: 'relaunch' },
      // The relaunch of Electron starts nothing from an AppImage.
      { from: 'from an AppImage', findAppFolder: path.dirname, expected: 'AppImage, detached, after the end, same arguments' },
      { from: 'from the terminal of another AppImage', findAppFolder: () => '/tmp/.mount_other', expected: 'relaunch' },
    ],
    async ({ findAppFolder, expected }) => {
      const devaim = await launchDevaim();
      after(() => devaim.close());
      const restartPath = path.join(devaim.rootPath, 'user-data', 'restart');
      const executablePath = await devaim.app.evaluate(() => process.execPath);
      const variables = findAppFolder && { APPIMAGE: writeFakeAppImage(), APPDIR: findAppFolder(executablePath) };
      await devaim.app.evaluate(
        ({ app }, { filePath, appImageVariables }) => {
          Object.assign(process.env, appImageVariables);
          app.relaunch = () => process.getBuiltinModule('node:fs').writeFileSync(filePath, 'relaunch');
        },
        { filePath: restartPath, appImageVariables: variables },
      );
      await answerNextConfirmation(devaim.app, true);
      const appProcess = devaim.app.process();

      await throwInMainProcess(devaim.app, 'failure').catch(() => {});
      await waitUntil(() => appProcess.exitCode !== null && fs.existsSync(restartPath));

      assert.deepEqual(
        { exitCode: appProcess.exitCode, restart: fs.readFileSync(restartPath, 'utf8'), last: readLog(devaim).at(-1)?.message },
        { exitCode: 0, restart: expected, last: 'devaim ends.' },
      );
    },
  );
});

describe('A promise that fails with nothing waiting in the main process', () => {
  it('is in the log, and devaim asks nothing', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await answerNextConfirmation(devaim.app, false);

    await devaim.app.evaluate(() => {
      void Promise.reject(new Error('nobody waits'));
    });
    await waitUntil(() => listErrors(devaim, 'A promise failed').length > 0);

    assert.deepEqual(listErrors(devaim, 'A promise failed'), ['A promise failed, and nothing waited for it: Error: nobody waits']);
    assert.deepEqual(await listShownConfirmations(devaim.app), []);
  });
});

describe('An error during the start', () => {
  itParam(
    'is in the log and in a box, in the language of ${value.of}, and stops devaim',
    [
      { of: 'devaim', isSettingsFileDamaged: false },
      { of: 'the system when the settings cannot be read', isSettingsFileDamaged: true },
    ],
    async ({ isSettingsFileDamaged }) => {
      const devaim = await launchDevaim({ language: 'fr' });
      after(() => devaim.close());
      const systemLanguage = resolveLanguage(await devaim.app.evaluate(({ app }) => app.getLocale()));
      const userDataPath = path.join(devaim.rootPath, 'user-data');
      const pluginsPath = path.join(userDataPath, 'opencode-plugins');
      fs.rmSync(pluginsPath, { recursive: true });
      fs.writeFileSync(pluginsPath, 'a file with the name of the folder');
      if (isSettingsFileDamaged) fs.writeFileSync(path.join(userDataPath, 'settings.json'), 'damaged');

      const failure = await devaim.restart().catch((error: Error & { exitCode?: number | null }) => error);

      const renderText = createTextRenderer(isSettingsFileDamaged ? systemLanguage : 'fr');
      const { title, content } = readErrorBox(devaim);
      const messages = readLog(devaim).map(({ message }) => message);
      assert.equal(title, renderText(text('app.start.failed')));
      assert.match(content, /ENOTDIR|EEXIST/);
      assert.ok(content.endsWith(renderText(text('diagnostics.startFailure.hint', { folder: path.join(userDataPath, 'logs') }))));
      assert.match(messages.find((message) => message.startsWith('devaim could not start:')) ?? '', /ENOTDIR|EEXIST/);
      assert.deepEqual(
        { last: messages.at(-1), exitCode: (failure as { exitCode?: number }).exitCode },
        { last: 'devaim ends.', exitCode: 1 },
      );
    },
  );

  it('stops devaim too when nothing caught it, before there is a window to ask in', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());

    const failure = await devaim
      .restart({ beforeStart: (app) => throwInMainProcess(app, 'too early') })
      .catch((error: Error & { exitCode?: number | null }) => error);

    const messages = readLog(devaim).map(({ message }) => message);
    assert.deepEqual(
      {
        logged: messages.filter((message) => message.includes('too early')),
        last: messages.at(-1),
        title: readErrorBox(devaim).title,
        exitCode: (failure as { exitCode?: number }).exitCode,
      },
      {
        logged: ['devaim could not start: Error: too early'],
        last: 'devaim ends.',
        title: devaim.t('app.start.failed'),
        exitCode: 1,
      },
    );
  });
});

// Writes how it was started, in one step.
function writeFakeAppImage(): string {
  return writeFakeProgram(
    `cd "$DEVAIM_USER_DATA"
{
  printf AppImage
  [ "$(ps -o pgid= -p $$ | tr -d ' ')" = "$$" ] && printf ', detached'
  tail -n 1 logs/devaim.log | grep -q 'devaim ends' && printf ', after the end'
  case "$*" in *${RUN_ARGUMENT}*) printf ', same arguments' ;; esac
} > restart.tmp
mv restart.tmp restart`,
    { name: 'devaim.AppImage' },
  );
}

// It ends once the error is thrown, or fails when devaim ends with it.
function throwInMainProcess(app: ElectronApplication, message: string): Promise<void> {
  return app.evaluate(
    (_electron, words) =>
      new Promise<void>((resolve) => {
        setTimeout(() => {
          setTimeout(resolve, 50);
          throw new Error(words);
        });
      }),
    message,
  );
}

function listErrors(devaim: DevaimSession, start: string): string[] {
  return readLog(devaim)
    .filter(({ level, message }) => level === 'error' && message.startsWith(start) && !message.startsWith('at '))
    .map(({ message }) => message);
}
