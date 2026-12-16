import { describe, expect, it, vi } from 'vitest';
import { UserFacingError } from '#shared/errors.ts';
import { type AppErrorRecord, createErrorHandler } from './error-handler.ts';

describe('createErrorHandler', () => {
  it('decodes a UserFacingError into translatable text and logs it', () => {
    const reported: AppErrorRecord[] = [];
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const handler = createErrorHandler((record) => {
      reported.push(record);
    });
    const failure = new UserFacingError('errors.unexpected', { message: 'boom' });

    handler(failure, null, 'setup function');

    expect(reported).toEqual([
      {
        text: { key: 'errors.unexpected', params: { message: 'boom' } },
        info: 'setup function',
        cause: failure,
      },
    ]);
    expect(errorSpy).toHaveBeenCalledWith('[devaim:vue] setup function', failure);
  });

  it('wraps an unexpected Error into errors.unexpected', () => {
    const reported: AppErrorRecord[] = [];
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const handler = createErrorHandler((record) => {
      reported.push(record);
    });
    const failure = new Error('network down');

    handler(failure, null, 'render function');

    expect(reported).toEqual([
      {
        text: { key: 'errors.unexpected', params: { message: 'network down' } },
        info: 'render function',
        cause: failure,
      },
    ]);
  });
});
