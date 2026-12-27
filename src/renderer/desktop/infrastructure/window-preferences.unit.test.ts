import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWindowPreferences } from './window-preferences.ts';

afterEach(() => {
  localStorage.clear();
});

describe('createWindowPreferences', () => {
  it('keeps a value on this computer', () => {
    const preferences = createWindowPreferences();

    const before = preferences.read('workspaceSplit');
    preferences.write('workspaceSplit', '0.6');

    expect({ before, kept: createWindowPreferences().read('workspaceSplit') }).toEqual({ before: null, kept: '0.6' });
  });

  it('reads nothing from a storage out of reach, without an error', () => {
    const getItem = vi.fn(() => {
      throw new DOMException('Access is denied.', 'SecurityError');
    });
    const preferences = createWindowPreferences({ getItem } as unknown as Storage);

    expect(preferences.read('workspaceSplit')).toBeNull();
    expect(getItem).toHaveBeenCalledOnce();
  });

  it('loses a value that the storage refuses, without an error', () => {
    const setItem = vi.fn(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    });
    const preferences = createWindowPreferences({ getItem: () => null, setItem } as unknown as Storage);

    preferences.write('workspaceSplit', '0.6');

    expect({ kept: preferences.read('workspaceSplit'), attempts: setItem.mock.calls }).toEqual({
      kept: null,
      attempts: [['workspaceSplit', '0.6']],
    });
  });
});
