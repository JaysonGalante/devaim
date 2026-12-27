import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { UnreachableCaseError, UserFacingError, decodeErrorMessage, describeError, encodeErrorMessage } from './errors.ts';
import type { TranslatableText } from './i18n/text.ts';

describe('decodeErrorMessage', () => {
  it('reads the translatable text through the Electron error prefix', () => {
    const message = `Error invoking remote method 'createProject': Error: ${encodeErrorMessage(new UserFacingError('errors.localModels.alreadyDownloading', { name: 'qwen' }))}`;

    const text = decodeErrorMessage(message);

    assert.deepEqual(text, { key: 'errors.localModels.alreadyDownloading', params: { name: 'qwen' } });
  });

  it('passes the message of an unexpected error as a param, never as a key', () => {
    const message = encodeErrorMessage(new Error('boom'));

    const text = decodeErrorMessage(message);

    assert.deepEqual(text, { key: 'errors.unexpected', params: { message: 'boom' } });
  });
});

describe('describeError', () => {
  itParam<{ label: string; error: unknown; expected: TranslatableText }>(
    'describes ${value.label}',
    [
      {
        label: 'a user-facing error with its key',
        error: new UserFacingError('errors.localModels.alreadyDownloading', { name: 'qwen' }),
        expected: { key: 'errors.localModels.alreadyDownloading', params: { name: 'qwen' } },
      },
      {
        label: 'an unexpected error with its message',
        error: new Error('boom'),
        expected: { key: 'errors.unexpected', params: { message: 'boom' } },
      },
      {
        // As when each address of a server refuses the connection.
        label: 'an error without a message with its name',
        error: new AggregateError([]),
        expected: { key: 'errors.unexpected', params: { message: 'AggregateError' } },
      },
      { label: 'a thrown value that is no error', error: 'boom', expected: { key: 'errors.unexpected', params: { message: 'boom' } } },
    ],
    ({ error, expected }) => {
      const description = describeError(error);

      assert.deepEqual(description, expected);
    },
  );
});

describe('UnreachableCaseError', () => {
  type Status = 'running' | 'done';

  function describeStatus(status: Status): string {
    switch (status) {
      case 'running':
        return 'Running';
      case 'done':
        return 'Done';
      default:
        throw new UnreachableCaseError(status);
    }
  }

  it('says which value reached the default case of a switch that handles every value', () => {
    assert.throws(() => describeStatus('paused' as Status), { name: 'UnreachableCaseError', message: 'No case handles "paused".' });
  });

  it('is refused by TypeScript while a value has no case', () => {
    const status = 'running' as Status;
    // @ts-expect-error 'done' has no case, so it reaches the error.
    const error = status === 'running' ? null : new UnreachableCaseError(status);

    assert.equal(error?.message, undefined);
  });
});

describe('UserFacingError', () => {
  it('only takes the keys of the English locale', () => {
    // @ts-expect-error
    const error = new UserFacingError('errors.unknownProblem');

    assert.deepEqual(error.text, { key: 'errors.unknownProblem', params: {} });
  });
});
