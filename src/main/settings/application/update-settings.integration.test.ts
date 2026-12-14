import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Theme } from '#shared/contract';
import { createTestSettings } from '#test-support/fakes.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { updateSettings } from './update-settings.ts';

function setUpSettings() {
  const appliedThemes: Theme[] = [];
  return {
    appliedThemes,
    dependencies: {
      settings: createTestSettings(createTemporaryDirectory()),
      windowTheme: { apply: (theme: Theme) => appliedThemes.push(theme) },
    },
  };
}

describe('updateSettings', () => {
  it('applies the chosen theme to the window', () => {
    const { dependencies, appliedThemes } = setUpSettings();

    updateSettings(dependencies, { theme: 'light' });

    assert.deepEqual(appliedThemes, ['light']);
  });

  it('leaves the theme of the window alone when another setting changes', () => {
    const { dependencies, appliedThemes } = setUpSettings();

    updateSettings(dependencies, { baseBranch: 'main' });

    assert.deepEqual(appliedThemes, []);
  });
});
