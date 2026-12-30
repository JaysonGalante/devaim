import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { writeOpencodePlugin, writeOpencodeTool } from './opencode-plugin.ts';

describe('writeOpencodePlugin', () => {
  it('writes the plugin as it is, and removes the one that an older devaim wrote', () => {
    const directory = path.join(createTemporaryDirectory(), 'opencode-plugins', 'devaim-activity');
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(path.join(directory, 'index.js'), 'export default { id: "old" };');

    const url = writeOpencodePlugin(directory, 'export default { id: "new" };');

    assert.deepEqual(
      { url, files: fs.readdirSync(directory), source: fs.readFileSync(path.join(directory, 'index.ts'), 'utf8') },
      { url: pathToFileURL(directory).href, files: ['index.ts'], source: 'export default { id: "new" };' },
    );
  });
});

describe('writeOpencodeTool', () => {
  it('writes the plugin, with the instructions of its tool beside it', () => {
    const directory = path.join(createTemporaryDirectory(), 'devaim-todo');

    const { pluginUrl, instructionsPath } = writeOpencodeTool(directory, { source: 'export default {};', instructions: 'Use it.' });

    assert.deepEqual(
      { pluginUrl, files: fs.readdirSync(directory).sort(), instructions: fs.readFileSync(instructionsPath, 'utf8') },
      { pluginUrl: pathToFileURL(directory).href, files: ['index.ts', 'instructions.md'], instructions: 'Use it.' },
    );
  });
});
