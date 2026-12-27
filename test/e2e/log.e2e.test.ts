import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { VALID_TOKEN } from '#test-support/fake-services.ts';
import { type DevaimSession, launchDevaim } from './support/launch-devaim.ts';

const LINE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z (info|warning|error) +(\S.*)$/;

describe('The log', () => {
  it('has the version of devaim and the system at each start, and each end', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    const { version, system } = await devaim.app.evaluate(({ app }) => ({
      version: app.getVersion(),
      system: `${process.platform} ${process.getSystemVersion()} ${process.arch}, with Electron ${process.versions.electron}.`,
    }));

    await devaim.restart();

    const starts = readLog(devaim)
      .filter(({ level }) => level === 'info')
      .map(({ message }) => message.replace(' from its source code', ''));
    const start = `devaim ${version} starts, on ${system}`;
    assert.deepEqual(starts, [start, 'devaim ends.', start]);
  });

  it('keeps the calls of the window that fail in a way that devaim does not foresee, without a secret or the home folder', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());

    await devaim.page.evaluate(
      async ({ token, home }) => {
        await window.devaim.readMemory(`${home}/${token}`).catch(() => {});
        await window.devaim.updateFolder('unknown', { name: 'The words of the user' }).catch(() => {});
        await window.devaim.fetchIssuePreview('nothing that devaim knows').catch(() => {});
      },
      { token: VALID_TOKEN, home: path.join(devaim.rootPath, 'home') },
    );

    // Every error, and not only the lines that devaim writes itself: Electron prints some of them too.
    const errors = readLog(devaim).filter(({ level }) => level === 'error');
    assert.deepEqual(
      errors.map(({ message }) => message).filter((message) => !message.startsWith('at ')),
      ['readMemory() failed: Error: Invalid memory file ~/[removed].', 'updateFolder() failed: Error: No folder with id unknown.'],
    );
    assert.ok(errors.some(({ message }) => message.startsWith('at ')));
  });

  it('removes the value of each secret that devaim got, however it got it', async () => {
    // None has the shape of a key: only its value tells it.
    const secrets = {
      stored: 'made up stored',
      saved: 'made up saved',
      trello: 'made up trello',
      given: 'made up given',
      code: 'made up code',
    };
    const encrypted = Buffer.from(secrets.stored).toString('base64');
    const devaim = await launchDevaim({ settings: { trelloApiKey: secrets.trello, secrets: { figmaToken: encrypted } } });
    after(() => devaim.close());
    // This computer may have no keychain.
    await devaim.app.evaluate(({ safeStorage }) => {
      safeStorage.isEncryptionAvailable = () => true;
      safeStorage.encryptString = (value) => Buffer.from(value);
      safeStorage.decryptString = (value) => value.toString();
    });

    await devaim.page.evaluate(
      async ({ saved, given, code, all }) => {
        const { devaim: api } = window;
        const link = { fileKey: 'AbC123', nodeId: null, url: 'https://www.figma.com/design/AbC123/Shop' };
        await Promise.allSettled([api.fetchFigmaMockups(link), api.fetchIssuePreview('https://trello.com/c/Rem1')]);
        await Promise.allSettled([api.updateSettings({ secrets: { confluenceApiToken: saved } })]);
        await Promise.allSettled([
          api.connectProviderWithApiKey('unknown', ` ${given} `),
          api.completeProviderOAuthSignIn('unknown', code),
        ]);
        for (const secret of all) await api.readMemory(secret).catch(() => {});
      },
      { ...secrets, all: Object.values(secrets) },
    );

    const messages = readLog(devaim).filter(({ message }) => message.startsWith('readMemory() failed'));
    assert.deepEqual(
      messages.map(({ message }) => message),
      Object.keys(secrets).map(() => 'readMemory() failed: Error: Invalid memory file [removed].'),
    );
  });

  it('keeps the errors that no screen of the window caught, with their stack, and not what the window prints', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());

    await devaim.page.evaluate(() => {
      console.error('The text of a formula');
      setTimeout(() => {
        throw new Error('A listener failed');
      });
      setTimeout(() => void window.devaim.updateFolder('unknown', { name: 'The words of the user' }));
    });
    await devaim.page.getByRole('alert').filter({ hasText: 'No folder with id unknown.' }).waitFor();

    const log = readLog(devaim);
    const errors = log.filter(({ message }) => message.startsWith('The window failed')).map(({ level, message }) => `${level}: ${message}`);
    assert.deepEqual(errors, [
      'error: The window failed (error): Error: A listener failed',
      'error: The window failed (unhandledrejection): Error: No folder with id unknown.',
    ]);
    assert.deepEqual(
      log.filter(({ message }) => /formula|words of the user/.test(message)),
      [],
    );
  });

  it('does not freeze devaim once the terminal that started it is closed', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    const { stdout, stderr } = devaim.app.process();
    stdout?.destroy();
    stderr?.destroy();

    for (let warning = 1; warning <= 3; warning++) {
      await devaim.app.evaluate((_electron, count) => {
        console.warn(`Nobody reads warning ${count}`);
        console.debug('Nor this');
      }, warning);
    }
    const settings = await devaim.page.evaluate(() => window.devaim.fetchSettings());

    assert.deepEqual(
      readLog(devaim)
        .filter(({ level }) => level !== 'info')
        .map(({ level, message }) => `${level}: ${message}`),
      ['warning: Nobody reads warning 1', 'warning: Nobody reads warning 2', 'warning: Nobody reads warning 3'],
    );
    assert.equal(settings.appLanguage, 'en');
  });

  it('does not keep devaim from starting when it cannot be written', async () => {
    // A file takes the name of the folder.
    const devaim = await launchDevaim({ userDataFiles: { logs: 'not a folder' } });
    after(() => devaim.close());

    const isReady = await devaim.page.getByRole('navigation', { name: devaim.t('projects.sidebar.projects') }).isVisible();

    assert.equal(isReady, true);
  });
});

function readLog(devaim: DevaimSession): Array<{ level: string | undefined; message: string }> {
  const lines = fs
    .readFileSync(path.join(devaim.rootPath, 'user-data', 'logs', 'devaim.log'), 'utf8')
    .trimEnd()
    .split('\n');
  return lines.map((line) => {
    const [, level, message] = LINE.exec(line) ?? [];
    if (message === undefined) throw new Error(`This line of the log has no time or no level: ${line}`);
    return { level, message };
  });
}
