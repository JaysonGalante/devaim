import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { buildFixMessage } from './fix-message.ts';

describe('buildFixMessage', () => {
  itParam<{ label: string; fix: { id: string; title: string }; expectedStart: string }>(
    'names ${value.label}',
    [
      {
        label: 'a fix by its title and id',
        fix: { id: 'raise-limit', title: 'Raise the limit' },
        expectedStart: 'Implement the fix "Raise the limit" (id raise-limit) from',
      },
      { label: 'an untitled fix by its id only', fix: { id: 'fix-1', title: '' }, expectedStart: 'Implement the fix (id fix-1) from' },
    ],
    ({ fix, expectedStart }) => {
      const message = buildFixMessage(fix);

      assert.equal(
        message,
        `${expectedStart} .devaim/investigation-status.json. First say in a few lines what you will change. Then make the change, with a test that fails without the fix.`,
      );
    },
  );
});
