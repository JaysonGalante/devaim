import { LanguageSupport, StreamLanguage } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { describe, expect, it, vi } from 'vitest';
import { type HighlightedLine, createCodeHighlighter, joinTokens } from './code-highlighter.ts';
import { findCodeLanguage } from './code-language.ts';

async function highlight(path: string, code: string): Promise<readonly HighlightedLine[]> {
  const language = findCodeLanguage(path);
  if (!language) throw new Error(`${path} has no language.`);
  return createCodeHighlighter(await language.load())(code);
}

// A line as "kind:words", without its plain text.
const describeLine = (line: HighlightedLine) => line.flatMap(({ text, key }) => (key === null ? [] : [`${key}:${text}`]));

describe('the highlight of a code', () => {
  it.each([
    {
      path: 'size.ts',
      code: 'export const size: Size = readSize(id.name, 14) ?? /a+/g;',
      line: [
        ...['keyword:export', 'keyword:const', 'variable:size', 'punctuation::', 'type:Size', 'operator:=', 'function:readSize'],
        ...['punctuation:(', 'variable:id', 'operator:.', 'property:name', 'punctuation:,', 'number:14', 'punctuation:)'],
        ...['operator:??', 'regexp:/a+/g', 'punctuation:;'],
      ],
    },
    {
      path: 'Theme.tsx',
      code: '<Theme id="a" />',
      line: ['punctuation:<', 'tag:Theme', 'attribute:id', 'operator:=', 'string:"a"', 'punctuation:/>'],
    },
    { path: 'theme.py', code: 'return None  # Nothing', line: ['keyword:return', 'constant:None', 'comment:# Nothing'] },
    {
      path: 'theme.json',
      code: '{ "size": 14, "isDark": true }',
      line: [
        ...['punctuation:{', 'property:"size"', 'punctuation::', 'number:14', 'punctuation:,', 'property:"isDark"'],
        ...['punctuation::', 'constant:true', 'punctuation:}'],
      ],
    },
    {
      path: 'theme.css',
      code: 'color: #fff',
      around: ['.a {', '}'],
      line: ['property:color', 'punctuation::', 'constant:#fff'],
    },
    { path: 'build.sh', code: 'echo "a" # Says it', line: ['function:echo', 'string:"a"', 'comment:# Says it'] },
  ])('tells the kinds of the words of $path', async ({ path, code, around, line }) => {
    const lines = await highlight(path, around ? [around[0], code, around[1]].join('\n') : code);

    expect(describeLine(lines[around ? 1 : 0] ?? [])).toEqual(line);
  });

  it('reads each part of a Vue file in its language', async () => {
    const lines = await highlight(
      'Theme.vue',
      ['<script setup lang="ts">', 'const size: Size = 14;', '</script>', '<style>', '.a { margin: 4px; }', '</style>'].join('\n'),
    );

    expect([lines[1], lines[4]].map((line) => describeLine(line ?? []))).toEqual([
      ['keyword:const', 'variable:size', 'punctuation::', 'type:Size', 'operator:=', 'number:14', 'punctuation:;'],
      ['type:a', 'punctuation:{', 'property:margin', 'punctuation::', 'number:4px', 'punctuation:;', 'punctuation:}'],
    ]);
  });

  it('gives a word inside another one its own kind, such as a code in a heading', async () => {
    const [line = []] = await highlight('README.md', '# The `size` of it');

    expect(describeLine(line)).toEqual(['meta:#', 'keyword: The ', 'meta:`', 'string:size', 'meta:`', 'keyword: of it']);
  });

  it('follows a comment and a text over several lines', async () => {
    const lines = await highlight('theme.ts', '/* One\nconst two */\nconst three = `four\nreturn five`;');

    expect(lines.map(describeLine)).toEqual([
      ['comment:/* One'],
      ['comment:const two */'],
      ['keyword:const', 'variable:three', 'operator:=', 'string:`four'],
      ['string:return five`', 'punctuation:;'],
    ]);
  });

  it('gives each line as it is, with its spaces, its empty lines and its ends of line', async () => {
    const code = '\n\tconst a = 1; \r\n\n  // é 👍\n';

    const lines = await highlight('theme.ts', code);

    expect(lines.map(joinTokens).join('\n')).toBe(code);
  });

  it('reads a file from Windows: the grammar of TOML never ended on its ends of line, nor on those of Unicode', async () => {
    const code = 'about = @Q@\r\nA demo.\r\n\r\n\u2028One\r\n\u2029Two\r\n@Q@\r\nsize = 14\r\n'.replaceAll('@Q@', '"'.repeat(3));

    const lines = await highlight('pyproject.toml', code);

    expect({ text: lines.map(joinTokens).join('\n'), kinds: lines.slice(1, 7).map((line) => line[0]?.key) }).toEqual({
      text: code,
      kinds: ['string', 'string', 'string', 'string', 'string', 'property'],
    });
  });

  it('ends in every language, on each end of line and on characters that a grammar can cut, and keeps the text', async () => {
    const code = ['"""a', "'b \\", '/* c', '# $\u{1D4B3} \u{1F44D} {%', '<<EOF', '`${d', '*/ """', '\u2028\u2029 (([['].join('\r\n');
    vi.spyOn(console, 'warn').mockReturnValue(undefined);

    for (const language of languages) {
      const lines = createCodeHighlighter(await language.load())(code);

      const halves = lines.flat().filter(({ text }) => /^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/.test(text));
      expect({ name: language.name, text: lines.map(joinTokens).join('\n'), halves }).toEqual({
        name: language.name,
        text: code,
        halves: [],
      });
    }
  });

  it('gives plain text when the grammar fails, rather than no code at all', async () => {
    const warn = vi.spyOn(console, 'warn').mockReturnValue(undefined);

    const lines = await highlight('boot.s', 'start:\n  call constructor');

    expect({ lines, warnings: warn.mock.calls.length }).toEqual({
      lines: [[{ text: 'start:', key: null }], [{ text: '  call constructor', key: null }]],
      warnings: 1,
    });
  });

  // Each line is a word that the grammar names after itself.
  it.each([
    { key: 'keyword', names: ['keyword', 'heading', 'modifier'] },
    { key: 'string', names: ['string', 'character', 'url', 'monospace', 'inserted'] },
    { key: 'number', names: ['number', 'unit'] },
    { key: 'comment', names: ['comment', 'quote'] },
    { key: 'function', names: ['variableName.function', 'propertyName.function', 'macroName', 'variableName.standard'] },
    { key: 'type', names: ['typeName', 'className', 'namespace'] },
    { key: 'variable', names: ['variableName', 'labelName'] },
    { key: 'property', names: ['propertyName'] },
    { key: 'operator', names: ['operator'] },
    { key: 'punctuation', names: ['punctuation', 'bracket'] },
    { key: 'tag', names: ['tagName', 'deleted'] },
    { key: 'attribute', names: ['attributeName'] },
    { key: 'constant', names: ['literal', 'bool', 'null', 'atom', 'variableName.constant', 'escape'] },
    { key: 'regexp', names: ['regexp'] },
    { key: 'meta', names: ['meta', 'processingInstruction'] },
    { key: null, names: ['content', 'link'] },
  ])('draws as $key what the grammars call $names', ({ key, names }) => {
    const grammar = StreamLanguage.define({
      token: (stream) => {
        stream.skipToEnd();
        return stream.current();
      },
    });

    const lines = createCodeHighlighter(new LanguageSupport(grammar))(names.join('\n'));

    expect(lines.flat()).toEqual(names.map((text) => ({ text, key })));
  });

  it('puts the words of the same kind side by side in one token', async () => {
    const [line = []] = await highlight('theme.ts', 'build([]);');

    expect(line).toEqual([
      { text: 'build', key: 'function' },
      { text: '([]);', key: 'punctuation' },
    ]);
  });

  it('leaves the lines of more than 5,000 characters plain, and colors the others', async () => {
    const buildLine = (length: number) => `const a = "${'x'.repeat(length - 12)}"`;
    const code = [buildLine(5000), buildLine(5001), 'const b = 1;', buildLine(9000), 'const c = 2;'];

    const lines = await highlight('theme.min.js', code.join('\n'));

    expect(lines.map((line) => ({ length: joinTokens(line).length, first: line[0]?.key }))).toEqual([
      { length: 5000, first: 'keyword' },
      { length: 5001, first: null },
      { length: 12, first: 'keyword' },
      { length: 9000, first: null },
      { length: 12, first: 'keyword' },
    ]);
  });

  it('looks for the long lines in no time, also when all of them are nearly that long', () => {
    const grammar = StreamLanguage.define({
      token: (stream) => {
        stream.skipToEnd();
        return null;
      },
    });
    const code = Array.from({ length: 200 }, () => 'x'.repeat(4900)).join('\n');
    const start = performance.now();

    createCodeHighlighter(new LanguageSupport(grammar))(code);

    // It took 4 seconds when the search started again at each character, and takes a few milliseconds now.
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
