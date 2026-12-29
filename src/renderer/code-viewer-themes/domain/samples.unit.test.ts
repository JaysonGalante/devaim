import { describe, expect, it } from 'vitest';
import { createCodeHighlighter } from '#renderer/shared/widgets/code/code-highlighter.ts';
import { findCodeLanguage } from '#renderer/shared/widgets/code/code-language.ts';
import { CODE_VIEWER_TOKEN_KEYS } from '#shared/contract';
import { readDiffLines } from '#shared/diff-lines.ts';
import { readDiffSides } from '#shared/diff-sides.ts';
import type { Text } from '#shared/i18n/text.ts';
import { SAMPLE_GROUPS, findSample, searchSamples } from './samples.ts';

const SAMPLES = SAMPLE_GROUPS.flatMap(({ samples }) => samples);
// Right for TypeScript, but unknown to its grammar.
const EXPORT_AFTER_DECORATOR = 'export class';
const describeLabel = (label: Text) => JSON.stringify(label);
const listNames = (query: string) => searchSamples(query, describeLabel).flatMap(({ samples }) => samples.map(({ name }) => name));

describe('the samples of code', () => {
  it('are 40, each with an id, a name and a code of its own', () => {
    const counts = (['id', 'name', 'diff'] as const).map((key) => new Set(SAMPLES.map((sample) => sample[key])).size);

    expect([SAMPLES.length, ...counts]).toEqual([40, 40, 40, 40]);
  });

  it.each(SAMPLES)('$name is a small change of a whole file, in a language that devaim knows', ({ path, diff }) => {
    const lines = [...readDiffLines(diff)];
    const count = (kinds: string[]) => lines.filter(({ kind }) => kinds.includes(kind)).length;
    const header = `@@ -1,${String(count(['context', 'removed']))} +1,${String(count(['context', 'added']))} @@`;

    expect({
      language: findCodeLanguage(path)?.name !== undefined,
      header: lines[0]?.text,
      isChange: count(['added']) > 0 && count(['removed']) > 0,
      isShort: lines.length <= 11,
      others: count(['meta']),
    }).toEqual({ language: true, header, isChange: true, isShort: true, others: 0 });
  });

  // The grammars that build a tree mark what they cannot read. The other ones read word by word, and mark nothing:
  // those of Kotlin, C#, Ruby, Swift, Dart, Terraform, Docker and Shell. Only a review checks their samples.
  it.each(SAMPLES)('$name is right code, before the change and after it', async ({ name, path, diff }) => {
    const support = await findCodeLanguage(path)?.load();
    const { before, after } = readDiffSides(diff);

    const faults = [before, after].map((code) => {
      const unread: string[] = [];
      support?.language.parser.parse(code).iterate({
        enter: ({ type, from }) => {
          const rest = code.slice(from, from + 30);
          if (type.isError && !(name === 'NestJS' && rest.startsWith(EXPORT_AFTER_DECORATOR))) unread.push(rest);
        },
      });
      return unread;
    });

    expect(faults).toEqual([[], []]);
  });

  it('use each kind of word, and plain text, between them, so that each color of a theme shows on one', async () => {
    const used = await Promise.all(
      SAMPLES.map(async ({ path, diff }) => {
        const support = await findCodeLanguage(path)?.load();
        const lines = support ? createCodeHighlighter(support)(readDiffSides(diff).after) : [];
        return lines.flat().flatMap(({ text: words, key }) => (words.trim() === '' ? [] : [key ?? 'text']));
      }),
    );

    expect([...new Set(used.flat())].sort()).toEqual([...CODE_VIEWER_TOKEN_KEYS, 'text'].sort());
  });

  it('are found by their id, and the first one stands for an unknown one', () => {
    expect(['terraform', 'gone', null].map((id) => findSample(id).name)).toEqual(['Terraform', 'TypeScript', 'TypeScript']);
  });

  it('are searched by their name, and by the one of their group', () => {
    expect({
      byName: listNames('fast'),
      byGroup: listNames('Python'),
      none: searchSamples('cobol', describeLabel),
      all: listNames('').length,
    }).toEqual({
      byName: ['FastAPI'],
      byGroup: ['Python', 'FastAPI', 'Django', 'Flask'],
      none: [],
      all: 40,
    });
  });
});
