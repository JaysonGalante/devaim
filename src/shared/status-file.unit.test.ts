import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { parseStatusFile, toStatusObjects, toStatusText } from './status-file.ts';

describe('parseStatusFile', () => {
  itParam(
    'gives the fields of ${value.content}, or null when it holds no object',
    [
      { content: '{ "confidence": 60 }', expected: { confidence: 60 } },
      { content: '{}', expected: {} },
      { content: '{ "confidence": 6', expected: null },
      { content: '', expected: null },
      { content: 'null', expected: null },
      { content: '[{ "confidence": 60 }]', expected: null },
      { content: '60', expected: null },
    ],
    ({ content, expected }) => {
      assert.deepEqual(parseStatusFile(content), expected);
    },
  );
});

describe('toStatusText', () => {
  itParam(
    'reads ${value.value} as a text',
    [
      { value: 'The limit', expected: 'The limit' },
      { value: 7, expected: '7' },
      { value: null, expected: '' },
      { value: undefined, expected: '' },
    ],
    ({ value, expected }) => {
      assert.equal(toStatusText(value), expected);
    },
  );
});

describe('toStatusObjects', () => {
  itParam(
    'keeps the objects of ${value.value}',
    [
      { value: [{ id: 'one' }, 'text', null, ['a list'], { id: 'two' }], expected: [{ id: 'one' }, { id: 'two' }] },
      { value: { id: 'one' }, expected: [] },
      { value: undefined, expected: [] },
    ],
    ({ value, expected }) => {
      assert.deepEqual(toStatusObjects(value), expected);
    },
  );
});
