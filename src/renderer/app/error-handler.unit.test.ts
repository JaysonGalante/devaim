import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { UserFacingError, describeError, encodeErrorMessage } from '#shared/errors.ts';
import { type AppErrorRecord, createErrorHandler, listenToWindowErrors, logUnexpectedError } from './error-handler.ts';

const USER_FACING = new UserFacingError('errors.unexpected', { message: 'boom' });
const UNEXPECTED = new Error('network down');

describe('createErrorHandler', () => {
  it.each([
    { error: USER_FACING, message: 'boom' },
    { error: UNEXPECTED, message: 'network down' },
  ])('reports an error that Vue caught in the words of the user, and logs it: $message', ({ error, message }) => {
    const reported: AppErrorRecord[] = [];
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});

    createErrorHandler((record) => reported.push(record))(error, null, 'setup function');

    expect(reported).toEqual([{ text: { key: 'errors.unexpected', params: { message } }, info: 'setup function', cause: error }]);
    expect(log).toHaveBeenCalledWith('[devaim:vue] setup function', error);
  });
});

describe('logUnexpectedError', () => {
  const log = (cause: unknown) => {
    const logWindowError = vi.fn();
    logUnexpectedError({ logWindowError }, { text: describeError(cause), info: 'render function', cause });
    return logWindowError.mock.calls;
  };

  it('gives the log an error that devaim does not foresee, with its stack', () => {
    const calls = log(UNEXPECTED);

    expect(calls).toEqual([['render function', UNEXPECTED.stack]]);
  });

  it.each([
    { from: 'the window', error: new UserFacingError('errors.trello.notConfigured') },
    {
      from: 'the main process',
      error: new Error(
        `Error invoking remote method 'fetchIssuePreview': Error: ${encodeErrorMessage(new UserFacingError('errors.trello.notConfigured'))}`,
      ),
    },
  ])('gives it nothing of an error that devaim foresees, which comes from $from', ({ error }) => {
    const calls = log(error);

    expect(calls).toEqual([]);
  });
});

describe('listenToWindowErrors', () => {
  function listen() {
    const reported: AppErrorRecord[] = [];
    const stop = listenToWindowErrors((record) => reported.push(record));
    onTestFinished(stop);
    return { reported, stop };
  }

  const send = (type: string, details: object) => window.dispatchEvent(Object.assign(new Event(type), details));

  it.each([
    { type: 'unhandledrejection', details: { reason: UNEXPECTED } },
    { type: 'error', details: { error: UNEXPECTED } },
  ])('reports what fails outside Vue: $type', ({ type, details }) => {
    const { reported } = listen();

    send(type, details);

    expect(reported).toEqual([{ text: { key: 'errors.unexpected', params: { message: 'network down' } }, info: type, cause: UNEXPECTED }]);
  });

  it('says nothing of a warning of the browser, which holds no error', () => {
    const { reported } = listen();

    send('error', { error: null, message: 'ResizeObserver loop completed with undelivered notifications.' });

    expect(reported).toEqual([]);
  });

  it('stops when told', () => {
    const { reported, stop } = listen();

    stop();
    send('unhandledrejection', { reason: UNEXPECTED });
    send('error', { error: UNEXPECTED });

    expect(reported).toEqual([]);
  });
});
