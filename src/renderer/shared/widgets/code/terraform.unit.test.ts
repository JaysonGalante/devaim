import { LanguageSupport, StreamLanguage } from '@codemirror/language';
import { describe, expect, it } from 'vitest';
import { createCodeHighlighter, joinTokens } from './code-highlighter.ts';
import { terraform } from './terraform.ts';

const highlight = createCodeHighlighter(new LanguageSupport(StreamLanguage.define(terraform)));

// Each line as "kind:words", without its plain text.
const describeCode = (...lines: string[]) =>
  highlight(lines.join('\n')).map((line) => line.flatMap(({ text, key }) => (key === null ? [] : [`${key}:${text}`])));

describe('the highlight of Terraform', () => {
  it('tells the blocks from what they set', () => {
    expect(describeCode('resource "aws_s3_bucket" "themes" {', '  count = 2', '  lifecycle {', '  }', '}')).toEqual([
      ['keyword:resource', 'string:"aws_s3_bucket"', 'string:"themes"', 'punctuation:{'],
      ['property:count', 'operator:=', 'number:2'],
      ['keyword:lifecycle', 'punctuation:{'],
      ['punctuation:}'],
      ['punctuation:}'],
    ]);
  });

  it('tells the values, the functions and the types', () => {
    expect(describeCode('a = var.is_on == true ? merge(local.b, {}) : null', 'type = list(string)')).toEqual([
      [
        ...['property:a', 'operator:=', 'variable:var', 'punctuation:.', 'property:is_on', 'operator:==', 'constant:true', 'operator:?'],
        ...['function:merge', 'punctuation:(', 'variable:local', 'punctuation:.', 'property:b', 'punctuation:,', 'punctuation:{})'],
        ...['operator::', 'constant:null'],
      ],
      ['property:type', 'operator:=', 'function:list', 'punctuation:(', 'type:string', 'punctuation:)'],
    ]);
  });

  it('reads the loops', () => {
    expect(describeCode('a = [for key, value in var.b : value if key != ""]')).toEqual([
      [
        ...['property:a', 'operator:=', 'punctuation:[', 'keyword:for', 'variable:key', 'punctuation:,', 'variable:value', 'keyword:in'],
        ...['variable:var', 'punctuation:.', 'property:b', 'operator::', 'variable:value', 'keyword:if', 'variable:key', 'operator:!='],
        ...['string:""', 'punctuation:]'],
      ],
    ]);
  });

  it('tells what a line sets from what it compares, or takes as a key', () => {
    expect(describeCode('a == b', 'c => d', 'e = f')).toEqual([
      ['variable:a', 'operator:==', 'variable:b'],
      ['variable:c', 'operator:=>', 'variable:d'],
      ['property:e', 'operator:=', 'variable:f'],
    ]);
  });

  it('colors a value in a text as code, and goes back to the text, also with braces and quotes in it', () => {
    expect(describeCode('a = "x-${lookup({ b = "c" }, "b")}-\\"$${y}"')).toEqual([
      [
        ...['property:a', 'operator:=', 'string:"x-', 'punctuation:${', 'function:lookup', 'punctuation:({', 'property:b', 'operator:='],
        ...['string:"c"', 'punctuation:},', 'string:"b"', 'punctuation:)}', 'string:-\\"$${y}"'],
      ],
    ]);
  });

  it('reads a condition in a text', () => {
    expect(describeCode('a = "%{ if b }c%{ endif }"')).toEqual([
      [
        ...['property:a', 'operator:=', 'string:"', 'punctuation:%{', 'keyword:if', 'variable:b', 'punctuation:}', 'string:c'],
        ...['punctuation:%{', 'keyword:endif', 'punctuation:}', 'string:"'],
      ],
    ]);
  });

  it('reads a text between markers to its end, with its values', () => {
    expect(describeCode('a = <<-EOF', '  "b" # ${var.c}', '  EOF', 'd = 1')).toEqual([
      ['property:a', 'operator:=', 'string:<<-EOF'],
      ['string:  "b" # ', 'punctuation:${', 'variable:var', 'punctuation:.', 'property:c', 'punctuation:}'],
      ['string:  EOF'],
      ['property:d', 'operator:=', 'number:1'],
    ]);
  });

  it('reads the comments, on one line or on several', () => {
    expect(describeCode('# a', 'b = 1 // c', '/* d', 'e */ f = 2')).toEqual([
      ['comment:# a'],
      ['property:b', 'operator:=', 'number:1', 'comment:// c'],
      ['comment:/* d'],
      ['comment:e */', 'property:f', 'operator:=', 'number:2'],
    ]);
  });

  it('ends a text with its line when its last quote is missing', () => {
    expect(describeCode('a = "b', 'c = 1')).toEqual([
      ['property:a', 'operator:=', 'string:"b'],
      ['property:c', 'operator:=', 'number:1'],
    ]);
  });

  it('gives each character of a file, whatever is in it', () => {
    const code = '}} "$" %{ if a ~} é "\\"" <<EOF\n$ % ${"\n~} @ "%%{x}"\nEOF\n<<';

    expect(highlight(code).map(joinTokens).join('\n')).toBe(code);
  });
});
