import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import { writeFakeProgram } from '#test-support/fake-binaries.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { buildAllowedProgramLocations } from './allowed-programs.ts';

describe('the programs a test may run', () => {
  it('allows the developer folder that xcode-select points to', { skip: process.platform !== 'darwin' }, () => {
    const developerDirectory = createTemporaryDirectory();
    const xcodeSelectPath = writeFakeProgram(`echo '${developerDirectory}'`, { name: 'xcode-select' });
    const testPath = process.env.PATH;
    process.env.PATH = `${path.dirname(xcodeSelectPath)}${path.delimiter}${testPath}`;

    let allowedLocations: string[];
    try {
      allowedLocations = buildAllowedProgramLocations(createTemporaryDirectory());
    } finally {
      process.env.PATH = testPath;
    }

    assert.equal(allowedLocations.includes(developerDirectory), true);
  });
});
