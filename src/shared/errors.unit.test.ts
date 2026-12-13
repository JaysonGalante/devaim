import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { UserFacingError, decodeErrorMessage, encodeErrorMessage } from './errors.ts';

describe('decodeErrorMessage', () => {
  it('reads the translatable text through the Electron error prefix', () => {
    const message = `Error invoking remote method 'createProject': Error: ${encodeErrorMessage(new UserFacingError('{name} is already downloading.', { name: 'qwen' }))}`;

    const text = decodeErrorMessage(message);

    assert.deepEqual(text, { key: '{name} is already downloading.', params: { name: 'qwen' } });
  });

  it('keeps the message of an unexpected error', () => {
    const message = encodeErrorMessage(new Error('boom'));

    const text = decodeErrorMessage(message);

    assert.deepEqual(text, { key: 'boom', params: {} });
  });
});
