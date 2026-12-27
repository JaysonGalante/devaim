const REMOVED = '[removed]';
// Another rule can have removed the value already.
const REMOVED_PATTERN = '\\[removed\\]';
// A shorter value, such as a word, would also remove ordinary text.
const MIN_KNOWN_LENGTH = 8;
const SECRET_NAME =
  '(?:token|secret|password|passwd|passphrase|credential|[-_]pat|(?:api|access|private|client|consumer|signing)[-_ ]?key)';
// In quotes, also those of a JSON text inside another one.
const QUOTED_VALUE = `\\\\?"[^"\\n]*"|\\\\?'[^'\\n]*'`;

// The start of the keys that services give: GitHub, GitLab, OpenAI and Anthropic, the providers that copy them, xAI, Groq,
// Hugging Face, Google, Figma, Atlassian, Trello, Slack, npm and AWS. The last one is a JWT.
const KEY_SHAPES = [
  'gh[opusr]_\\w{10,}',
  'github_pat_\\w{10,}',
  'glpat-[\\w-]{10,}',
  'sk-(?:(?:proj|ant|or|svcacct|admin|None)-[\\w-]{16,}|[A-Za-z\\d]{20,})',
  'xai-\\w{16,}',
  'gsk_\\w{20,}',
  'hf_[A-Za-z\\d]{20,}',
  'AIza[\\w-]{20,}',
  'AQ\\.[\\w-]{20,}',
  'ya29\\.[\\w.-]{10,}',
  'GOCSPX-[\\w-]{10,}',
  'fig[a-z]_[\\w-]{16,}',
  'ATATT[\\w=-]{16,}',
  'ATTA[\\da-f]{32,}',
  'xox[a-z]-[\\w-]{10,}',
  'npm_[A-Za-z\\d]{30,}',
  'A[KS]IA[A-Z\\d]{16}',
  'eyJ[\\w-]{8,2000}\\.[\\w-]+(?:\\.[\\w-]*)?',
];

interface Rule {
  pattern: RegExp;
  replacement: string;
}

// What a secret looks like, for the ones that devaim never read, such as the token in the address of a git remote. Each
// repetition that many starts can share has a limit: a long text would take seconds. Too much removed is better than a
// secret left.
const SECRET_RULES: Rule[] = [
  // https://user:token@host
  { pattern: /\b([a-z][a-z\d+.-]{0,20}:\/\/)[^\s/?#'"<>]+@/gi, replacement: `$1${REMOVED}@` },
  // The same with a password that holds a /, which git shows. A port is no password: http://localhost:4873/@scope/package.
  {
    pattern: /\b([a-z][a-z\d+.-]{0,20}:\/\/)[^\s'"<>@/:]{0,200}:(?!\d{1,5}\/)[^\s'"<>]{0,300}@/gi,
    replacement: `$1${REMOVED}@`,
  },
  {
    pattern: /-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY(?: BLOCK)?-----|$)/g,
    replacement: REMOVED,
  },
  { pattern: /\b(Bearer|Basic)\s+(?=[\w.~+/=-]*\d)[\w.~+/=-]{8,}/gi, replacement: `$1 ${REMOVED}` },
  // Of a sign-in, in the address that the browser goes back to.
  { pattern: /([?&](?:key|code|sig|signature)=)[^&\s'"#]+/gi, replacement: `$1${REMOVED}` },
  // token=…, "apiKey": "…", API_KEY='…', token%3D…
  {
    pattern: new RegExp(
      `(${SECRET_NAME}\\\\?["']?[ \\t]*(?:[:=]|%3D)[ \\t]*)(?:${QUOTED_VALUE}|${REMOVED_PATTERN}|[^\\s&,;)}\\]'"]+)`,
      'gi',
    ),
    replacement: `$1${REMOVED}`,
  },
  // --password …, and ["--password", "…"]
  {
    pattern: new RegExp(`(--[\\w-]{0,40}${SECRET_NAME}(?:[ \\t]+|\\\\?["'][ \\t]*,\\s*))(?:${QUOTED_VALUE}|[^\\s"'-][^\\s"',]*)`, 'gi'),
    replacement: `$1${REMOVED}`,
  },
  // A header, up to the end of its line: the kind of the secret comes before it, such as in Authorization: ApiKey …
  {
    pattern: new RegExp(`((?:authorization|cookie)\\\\?["']?[ \\t]*[:=][ \\t]*)(?:${QUOTED_VALUE}|[^\\n"']+)`, 'gi'),
    replacement: `$1${REMOVED}`,
  },
  // A JSON text writes a line break as \n, whose letter would hide the start of the key.
  { pattern: new RegExp(`(?:\\b|(?<=\\\\[nrt]))(?:${KEY_SHAPES.join('|')})`, 'g'), replacement: REMOVED },
];

// Errors that quote a text, which can be the one of a document.
const QUOTE_RULES: Rule[] = [
  // JSON.parse()
  {
    pattern: /Unexpected token [\s\S]{1,4}?, (?:\.\.\.)?"[\s\S]{0,80}?"(?:\.\.\.)? is not valid JSON/g,
    replacement: 'Unexpected token in a text that is not valid JSON',
  },
  { pattern: /"[^"\n]{0,80}" is not valid JSON/g, replacement: 'A text is not valid JSON' },
  // UnreachableCaseError gives its value whole, which can be a message of a conversation. Its type says enough.
  { pattern: /(No case handles (?:\{"type":"[\w.-]{1,60}"|[{[]))[^\n]*/g, replacement: '$1…' },
  // The editor of Markdown, up to the stack.
  { pattern: /(Invalid content for node \w+): [\s\S]{0,300}?(?=\n {4}at |$)/g, replacement: '$1' },
];

export interface SecretRemover {
  // Gives back the value, so that a secret is remembered where devaim reads it.
  remember<Value extends string | null>(value: Value): Value;
  remove(text: string): string;
}

// The one place that decides what the log never holds: the secrets, by their value when devaim knows it and by their
// shape otherwise, the texts that an error quotes, and the name of the user in the path of the home folder.
export function createSecretRemover({ homedir }: { homedir: string }): SecretRemover {
  const knownValues = new Set<string>();
  const homeRules = homedir.length > 1 ? buildHomeRules(homedir) : [];

  return {
    remember(value) {
      // A pasted key can come with a space or a line break, which devaim leaves out before it uses the key.
      const known = value?.trim() ?? '';
      if (known.length >= MIN_KNOWN_LENGTH) for (const spelling of listSpellings(known)) knownValues.add(spelling);
      return value;
    },
    remove(text) {
      const withoutKnownValues = [...knownValues]
        .sort((first, second) => second.length - first.length)
        .reduce((rest, value) => rest.replaceAll(value, REMOVED), text);
      return [...SECRET_RULES, ...QUOTE_RULES, ...homeRules].reduce(
        (rest, { pattern, replacement }) => rest.replace(pattern, replacement),
        withoutKnownValues,
      );
    },
  };
}

const SECRET_VARIABLE = /(?:TOKEN|KEY|SECRET|PASSWORD)$/i;

export function listSecretVariables(variables: Record<string, string | undefined>): string[] {
  return Object.entries(variables).flatMap(([name, value]) => (value && SECRET_VARIABLE.test(name) ? [value] : []));
}

// As it is, as an address holds it, and as a JSON text does.
function listSpellings(value: string): string[] {
  return [...new Set([value, encodeURIComponent(value), JSON.stringify(value).slice(1, -1)])];
}

// The home folder of ann is not the start of the one of anna, nor of ann.lee. Claude Code names the folder of a project
// after its path, with a - for each other character: -home-ann-shop.
function buildHomeRules(homedir: string): Rule[] {
  return [
    ...listSpellings(homedir).map((spelling) => ({
      pattern: new RegExp(`${escapePattern(spelling)}(?![\\w-]|\\.\\w)`, 'g'),
      replacement: '~',
    })),
    { pattern: new RegExp(`${homedir.replace(/[^A-Za-z\d]/g, '-')}(?!\\w)`, 'g'), replacement: '~' },
  ];
}

function escapePattern(text: string): string {
  return text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
}
