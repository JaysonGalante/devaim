import { LanguageDescription, LanguageSupport, StreamLanguage } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { terraform } from './terraform.ts';

// CodeMirror gives these files a language that they rarely have: .cfg, such as setup.cfg, that of a tool that tests telecom
// protocols, .m that of Mathematica, before Objective-C, and .1 to .9, such as an old log, that of the manual pages.
const MISLEADING_LANGUAGES = ['TTCN_CFG', 'Mathematica', 'Troff'];
// Their grammar never ends on some code, which would freeze the window.
const ENDLESS_LANGUAGES = ['Textile', 'XQuery'];
const LEFT_OUT = [...MISLEADING_LANGUAGES, ...ENDLESS_LANGUAGES];

const TERRAFORM = LanguageDescription.of({
  name: 'Terraform',
  extensions: ['tf', 'tfvars', 'hcl'],
  support: new LanguageSupport(StreamLanguage.define(terraform)),
});

// CodeMirror has the language of the templates of Angular, and no file name for it.
const ANGULAR = LanguageDescription.of({
  name: 'Angular',
  filename: /\.component\.html$/,
  load: () => findLanguageByName('Angular Template').load(),
});

const LANGUAGES = [ANGULAR, TERRAFORM, ...languages.filter(({ name }) => !LEFT_OUT.includes(name))];

// The language of a file, from its name. Null when devaim knows none: the file then shows as plain text.
export function findCodeLanguage(path: string): LanguageDescription | null {
  return LanguageDescription.matchFilename(LANGUAGES, path.slice(path.lastIndexOf('/') + 1));
}

export function nameCodeLanguage(path: string): string | null {
  return findCodeLanguage(path)?.name ?? null;
}

function findLanguageByName(name: string): LanguageDescription {
  const language = languages.find((candidate) => candidate.name.trim() === name);
  if (!language) throw new Error(`CodeMirror has no language named ${name}.`);
  return language;
}
