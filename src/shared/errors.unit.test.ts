import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { UserFacingError, decodeErrorMessage, encodeErrorMessage, text } from './errors.ts';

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

describe('UserFacingError', () => {
  it('only takes the keys of the English locale', () => {
    // @ts-expect-error
    const error = new UserFacingError('errors.unknownProblem');

    assert.deepEqual(error.text, { key: 'errors.unknownProblem', params: {} });
  });
});

describe('text', () => {
  it('only takes the keys of the English locale', () => {
    // @ts-expect-error
    const translatableText = text('errors.unknownProblem');

    assert.deepEqual(translatableText, { key: 'errors.unknownProblem', params: {} });
  });
});
