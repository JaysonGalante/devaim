import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildLogLines, removeControlCharacters } from './log-lines.ts';

const time = new Date('2026-12-27T13:02:11.123Z');

describe('buildLogLines', () => {
  it('gives the time and the level to each line of a text, and drops the empty ones', () => {
    const lines = buildLogLines({ time, level: 'error', text: 'Error: boom\n    at update (main.js:3:1)\n\n   \nlast\n' });

    assert.equal(
      lines,
      [
        '2026-12-27T13:02:11.123Z error   Error: boom\n',
        '2026-12-27T13:02:11.123Z error       at update (main.js:3:1)\n',
        '2026-12-27T13:02:11.123Z error   last\n',
      ].join(''),
    );
  });

  it('lines the texts up, whatever the level', () => {
    const lines = (['info', 'warning', 'error'] as const).map((level) => buildLogLines({ time, level, text: 'text' }));

    assert.deepEqual(
      lines.map((line) => line.slice('2026-12-27T13:02:11.123Z '.length)),
      ['info    text\n', 'warning text\n', 'error   text\n'],
    );
  });
});

describe('removeControlCharacters', () => {
  it('drops the colors and the characters that a terminal would obey, and keeps the lines', () => {
    const text = removeControlCharacters('\u001b[1;31mfailed\u001b[0m\u001b[0K\u001b[?25h\u0007 here\tand\rthere\u007f\r\nlast\n');

    assert.equal(text, 'failed here\tand\nthere\nlast\n');
  });
});
