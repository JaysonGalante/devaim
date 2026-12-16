import { describe, expect, it } from 'vitest';
import { buildFixMessage } from './fix-message.ts';

describe('buildFixMessage', () => {
  it.each<{ label: string; fix: { id: string; title: string }; expectedStart: string }>([
    {
      label: 'a fix by its title and id',
      fix: { id: 'raise-limit', title: 'Raise the limit' },
      expectedStart: 'Implement the fix "Raise the limit" (id raise-limit) from',
    },
    { label: 'an untitled fix by its id only', fix: { id: 'fix-1', title: '' }, expectedStart: 'Implement the fix (id fix-1) from' },
  ])('names $label', ({ fix, expectedStart }) => {
    const message = buildFixMessage(fix);

    expect(message).toBe(
      `${expectedStart} .devaim/investigation-status.json. First say in a few lines what you will change. Then make the change, with a test that fails without the fix.`,
    );
  });
});
