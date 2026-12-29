import { describe, expect, it, vi } from 'vitest';
import { effectScope } from 'vue';
import { useDarkScheme } from './color-scheme.ts';

describe('useDarkScheme', () => {
  it('follows the theme of the window until its screen closes', () => {
    const listeners = new Set<() => void>();
    const query = {
      matches: true,
      addEventListener: (_event: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_event: string, listener: () => void) => listeners.delete(listener),
    };
    vi.spyOn(window, 'matchMedia').mockReturnValue(query as unknown as MediaQueryList);
    const scope = effectScope();
    const isDark = scope.run(useDarkScheme);

    const atFirst = isDark?.value;
    query.matches = false;
    for (const listener of listeners) listener();
    const onceLight = isDark?.value;
    scope.stop();

    expect({ atFirst, onceLight, listeners: listeners.size }).toEqual({ atFirst: true, onceLight: false, listeners: 0 });
  });
});
