const WORD = /(?:[^\s'"\\]+|'[^']*'|"(?:[^"\\]|\\[\s\S])*"|\\[\s\S])+/y;
const WORD_PART = /'([^']*)'|"((?:[^"\\]|\\[\s\S])*)"|\\([\s\S])|[^'"\\]+/g;
const DOUBLE_QUOTED_ESCAPE = /\\([\\"$`])/g;
const SPACES = /\s*/y;

export function parseCommandLine(commandLine: string, homeDirectory: string): string[] | null {
  const words: string[] = [];
  let position = skipSpaces(commandLine, 0);
  while (position < commandLine.length) {
    WORD.lastIndex = position;
    const rawWord = WORD.exec(commandLine)?.[0];
    if (!rawWord) return null;
    words.push(expandHomeDirectory(rawWord, unquoteWord(rawWord), homeDirectory));
    position = skipSpaces(commandLine, position + rawWord.length);
  }
  return words;
}

function skipSpaces(commandLine: string, position: number): number {
  SPACES.lastIndex = position;
  SPACES.exec(commandLine);
  return SPACES.lastIndex;
}

function unquoteWord(rawWord: string): string {
  return rawWord.replace(
    WORD_PART,
    (part, singleQuoted: string | undefined, doubleQuoted: string | undefined, escaped: string | undefined) =>
      singleQuoted ?? doubleQuoted?.replace(DOUBLE_QUOTED_ESCAPE, '$1') ?? escaped ?? part,
  );
}

function expandHomeDirectory(rawWord: string, word: string, homeDirectory: string): string {
  return rawWord === '~' || rawWord.startsWith('~/') ? `${homeDirectory}${word.slice(1)}` : word;
}
