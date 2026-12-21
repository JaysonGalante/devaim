import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';

interface PackageFile {
  version: string;
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
}

const readPackage = (relativePath: string) => JSON.parse(fs.readFileSync(new URL(relativePath, import.meta.url), 'utf8')) as PackageFile;

describe('the client of OpenCode', () => {
  it('has the version of the bundled OpenCode CLI, so that a change of the API of OpenCode fails the typecheck', () => {
    const app = readPackage('../../../package.json');
    const bundledCli = app.dependencies['@opencode/cli'];

    const versions = {
      pinnedClient: app.devDependencies['@opencode/client'],
      installedCli: readPackage('../../../node_modules/@opencode/cli/package.json').version,
      installedClient: readPackage('../../../node_modules/@opencode/client/package.json').version,
    };

    assert.deepEqual(versions, { pinnedClient: bundledCli, installedCli: bundledCli, installedClient: bundledCli });
  });
});
