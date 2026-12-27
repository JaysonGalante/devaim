import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { resolveLanguage } from '#shared/i18n/languages.ts';
import { createTextRenderer } from '#shared/i18n/render-text.ts';
import { text } from '#shared/i18n/text.ts';
import { type DevaimSession, answerNextConfirmation, launchDevaim, listShownConfirmations, readErrorBox } from './support/launch-devaim.ts';
import { readLog } from './support/read-log.ts';
import { waitUntil } from './support/wait-until.ts';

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
});

function listErrors(devaim: DevaimSession, start: string): string[] {
  return readLog(devaim)
    .filter(({ level, message }) => level === 'error' && message.startsWith(start) && !message.startsWith('at '))
    .map(({ message }) => message);
}
