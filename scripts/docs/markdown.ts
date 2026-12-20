// What docs.unit.test.ts reads in a Markdown file, as GitHub renders it: the anchors of its headings, the targets of
// its links and images, the files that a CLAUDE.md imports, and the "Source of truth" line of a doc.

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const INLINE_CODE = /(`+)[\s\S]*?\1/g;
const COMMENT = /<!--[\s\S]*?-->/g;
// A comment that opens a block, as GitHub reads it: a line that starts with <!--, up to the line that holds -->. A <!--
// elsewhere, such as in code or in a sentence, opens nothing.
const COMMENT_BLOCK_START = /^ {0,3}<!--/;
const COMMENT_END = '-->';
const HEADING = /^ {0,3}#{1,6}[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;
// A link or an image, whose text may hold one level of brackets, such as a badge, and whose target may sit in angle
// brackets, with spaces, and be followed by a title in quotes or parentheses.
const INLINE_LINK = /!?\[(?:[^[\]]|\[[^\]]*\])*\]\(\s*(?:<([^>]*)>|([^\s)]+))(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)/g;
const REFERENCE_DEFINITION = /^ {0,3}\[[^\]]+\]:\s*(?:<([^>]*)>|(\S+))/;
// An HTML tag, and the attributes of it that the test reads, quoted or bare: not data-src, nor src= in a web address.
const HTML_TAG = /<[a-z][a-z\d-]*(?:\s[^>]*)?>/gi;
const HTML_TARGET = /\s(?:href|src)=(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
const HTML_ANCHOR = /\s(?:id|name)=(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
// A file that a CLAUDE.md imports: @ and a path, at the start of a line or after a space, outside code.
const CLAUDE_IMPORT = /(?:^|\s)@([^\s`]+)/g;
const SOURCE_OF_TRUTH = /^\*\*Source of truth:\*\*/;
const CODE_SPAN = /`([^`]+)`/g;
// A span of code that names a file or a folder: it holds a slash or ends with an extension, as `package.json`.
const PATH_LIKE = /\/|\.[a-z]+$/;
// The start of a block that is its own text: a heading, a list item or a table row.
const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s+/;
const TABLE_ROW = /^\s*\|/;
const TABLE_DELIMITER = /^[\s|:-]+$/;
const QUOTE_MARK = /^\s*>\s?/;
// A sentence ends at '.', '!' or '?', after a closing quote, bracket or bold mark if any, and before a space. ':' and ';'
// do not end it, and neither does a dot inside a name, such as v0.6.0.
const SENTENCE_END = /(?<=[.!?][*_'"’”)\]»]*)\s+/u;
const IMAGE = /!\[(?:[^[\]]|\[[^\]]*\])*\]\([^)]*\)/g;
const LINK = /\[((?:[^[\]]|\[[^\]]*\])*)\](?:\([^)]*\)|\[[^\]]*\])/g;
const WORD = /[\p{L}\p{N}]/u;

// The lines of the file, with code blocks and comments blanked: a heading or a link there is not shown.
function listProseLines(markdown: string): string[] {
  let fence: string | undefined;
  let isInComment = false;
  return markdown.split('\n').map((line) => {
    if (isInComment) {
      if (line.includes(COMMENT_END)) isInComment = false;
      return '';
    }
    const opening = FENCE.exec(line)?.[1];
    if (fence === undefined && opening !== undefined) {
      fence = opening;
      return '';
    }
    if (fence !== undefined) {
      if (opening !== undefined && opening[0] === fence[0] && opening.length >= fence.length && line.trim() === opening) {
        fence = undefined;
      }
      return '';
    }
    if (COMMENT_BLOCK_START.test(line) && !line.includes(COMMENT_END)) {
      isInComment = true;
      return '';
    }
    return line.replace(COMMENT, '');
  });
}

// The value of each attribute given, in the HTML tags of a line.
function listTagAttributes(line: string, attribute: RegExp): string[] {
  return [...line.matchAll(HTML_TAG)].flatMap(([tag]) => [...tag.matchAll(attribute)].map((match) => readMatch(match) ?? ''));
}

// The first group that matched, of the forms a target or an attribute may take.
function readMatch(match: RegExpMatchArray | null | undefined): string | undefined {
  return match?.slice(1).find((group) => group !== undefined);
}

// The anchor GitHub gives a heading: its text as shown, in lower case, without punctuation, spaces as hyphens.
export function slugifyHeading(heading: string): string {
  const shown = heading
    .replace(/!?\[((?:[^[\]]|\[[^\]]*\])*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .toLowerCase();
  return shown.replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '').replace(/ /g, '-');
}

// Every anchor of the file: one per heading, numbered from the second heading of the same anchor on (-1, -2…), and
// the id or name of an HTML element.
export function listAnchors(markdown: string): string[] {
  const counts = new Map<string, number>();
  const anchors: string[] = [];
  for (const line of listProseLines(markdown)) {
    const heading = HEADING.exec(line)?.[1];
    if (heading !== undefined) {
      const slug = slugifyHeading(heading);
      const count = counts.get(slug) ?? 0;
      counts.set(slug, count + 1);
      anchors.push(count === 0 ? slug : `${slug}-${String(count)}`);
    }
    anchors.push(...listTagAttributes(line.replace(INLINE_CODE, ''), HTML_ANCHOR));
  }
  return anchors;
}

// The target of every link and image of the file, outside code and comments, as written: a web address, a path, an
// anchor.
export function listLinkTargets(markdown: string): string[] {
  return listProseLines(markdown).flatMap((line) => {
    const prose = line.replace(INLINE_CODE, '');
    const definition = readMatch(REFERENCE_DEFINITION.exec(prose));
    return [
      ...[...prose.matchAll(INLINE_LINK)].map((match) => readMatch(match) ?? ''),
      ...(definition === undefined ? [] : [definition]),
      ...listTagAttributes(prose, HTML_TARGET),
    ];
  });
}

// The files that a CLAUDE.md imports, such as @AGENTS.md, outside code and comments.
export function listImports(markdown: string): string[] {
  return listProseLines(markdown).flatMap((line) =>
    [...line.replace(INLINE_CODE, '').matchAll(CLAUDE_IMPORT)].map(([, file = '']) => file),
  );
}

// The "Source of truth" line of a doc: its line number, from 1, and the files and folders it names, from the root of
// the repository.
export function findSourceOfTruth(markdown: string): { lineNumber: number; paths: string[] } | undefined {
  const lines = listProseLines(markdown);
  const index = lines.findIndex((line) => SOURCE_OF_TRUTH.test(line));
  if (index === -1) return undefined;
  const paths = [...(lines[index] ?? '').matchAll(CODE_SPAN)].map(([, span = '']) => span).filter((span) => PATH_LIKE.test(span));
  return { lineNumber: index + 1, paths };
}

// The texts of the file that a reader reads as prose, outside code, comments and link definitions, with the number of
// the line where each starts: each heading, list item and table cell alone, and each paragraph, its lines joined.
function listTexts(markdown: string): { line: number; text: string }[] {
  const texts: { line: number; text: string }[] = [];
  let paragraph: { line: number; lines: string[] } | undefined;
  const endParagraph = () => {
    if (paragraph !== undefined) texts.push({ line: paragraph.line, text: paragraph.lines.join(' ') });
    paragraph = undefined;
  };
  for (const [index, proseLine] of listProseLines(markdown).entries()) {
    const line = proseLine.replace(QUOTE_MARK, '');
    const lineNumber = index + 1;
    if (line.trim() === '' || REFERENCE_DEFINITION.test(line)) {
      endParagraph();
    } else if (TABLE_ROW.test(line)) {
      endParagraph();
      if (!TABLE_DELIMITER.test(line)) {
        texts.push(
          ...line
            .replace(INLINE_CODE, 'code')
            .split('|')
            .map((cell) => ({ line: lineNumber, text: cell })),
        );
      }
    } else if (HEADING.test(line)) {
      endParagraph();
      texts.push({ line: lineNumber, text: HEADING.exec(line)?.[1] ?? '' });
    } else if (LIST_ITEM.test(line)) {
      endParagraph();
      paragraph = { line: lineNumber, lines: [line.replace(LIST_ITEM, '')] };
    } else if (paragraph === undefined) {
      paragraph = { line: lineNumber, lines: [line.trim()] };
    } else {
      paragraph.lines.push(line.trim());
    }
  }
  endParagraph();
  return texts;
}

// Each sentence of the file, with the line where its text starts, as the words a reader reads: a span of code counts
// as one word, a link as its text, and an image or an HTML tag as nothing.
export function listSentences(markdown: string): { line: number; text: string; wordCount: number }[] {
  return listTexts(markdown).flatMap(({ line, text }) =>
    text
      .replace(INLINE_CODE, 'code')
      .replace(IMAGE, '')
      .replace(LINK, '$1')
      .replace(/<[^>]+>/g, ' ')
      .split(SENTENCE_END)
      .map((sentence) => sentence.trim())
      .filter((sentence) => sentence !== '')
      .map((sentence) => ({ line, text: sentence, wordCount: sentence.split(/\s+/).filter((word) => WORD.test(word)).length })),
  );
}

// The number, from 1, of the first line outside code and comments that the test accepts, such as "## Rules".
export function findLine(markdown: string, isWanted: (line: string) => boolean): number | undefined {
  const index = listProseLines(markdown).findIndex((line) => isWanted(line));
  return index === -1 ? undefined : index + 1;
}

// The line of the heading given, from 1, outside code and comments, when a list opens what follows it, as the
// heading "## Rules" opens the rules of a doc.
export function findHeadingOfList(markdown: string, heading: string): number | undefined {
  const lines = listProseLines(markdown);
  const index = lines.findIndex((line) => line === heading);
  if (index === -1) return undefined;
  const firstLine = lines.slice(index + 1).find((line) => line.trim() !== '');
  return firstLine?.startsWith('- ') ? index + 1 : undefined;
}
