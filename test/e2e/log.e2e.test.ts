import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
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
