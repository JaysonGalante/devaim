import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { writeOpencodePlugin } from './opencode-plugin.ts';

describe('writeOpencodePlugin', () => {
  it('writes the plugin as it is, and removes the one that an older devaim wrote', () => {
    const directory = path.join(createTemporaryDirectory(), 'opencode-plugins', 'devaim-agent-events');
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(path.join(directory, 'index.js'), 'export default { id: "old" };');

    const url = writeOpencodePlugin(directory, 'export default { id: "new" };');

    assert.deepEqual(
      { url, files: fs.readdirSync(directory), source: fs.readFileSync(path.join(directory, 'index.ts'), 'utf8') },
      { url: pathToFileURL(directory).href, files: ['index.ts'], source: 'export default { id: "new" };' },
    );
  });
});
