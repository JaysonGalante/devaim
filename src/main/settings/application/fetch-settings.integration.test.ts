import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createTestSettings } from '#test-support/fakes.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { fetchSettings } from './fetch-settings.ts';

describe('fetchSettings', () => {
  it('reads the saved settings without saving them again', () => {
    const directory = createTemporaryDirectory();
    const settings = createTestSettings(directory, { baseBranch: 'develop' });
    const filePath = path.join(directory, 'settings.json');
    const lastSave = new Date('2026-01-01T00:00:00.000Z');
    fs.utimesSync(filePath, lastSave, lastSave);

    const fetched = fetchSettings({ settings });

    assert.equal(fetched.baseBranch, 'develop');
    assert.equal(fs.statSync(filePath).mtime.toISOString(), lastSave.toISOString());
  });
});
