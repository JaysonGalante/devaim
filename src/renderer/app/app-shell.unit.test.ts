import { describe, expect, it } from 'vitest';
import { windowData } from '#renderer/shared/window-data.ts';

describe('the old window', () => {
  it('loads before index.ts connects the window data, which it reads only once it starts', async () => {
    expect(() => windowData()).toThrow('The window data is not connected yet');

    const shell = await import('./app-shell.ts');

    expect(shell.startApp).toBeTypeOf('function');
  });
});
