import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HELP_DIRECTORY = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'help');
const PAGES = [
  'getting-started',
  'projects',
  'bug-investigation',
  'dri-project',
  'feature-implementation',
  'free-project',
  'scheduled-tasks',
  'notifications',
  'settings',
  'troubleshooting',
];
const LANGUAGES = [
  { code: 'en', heading: 'English' },
  { code: 'fr', heading: 'Français' },
];

const wikiDirectory = process.argv[2];
if (!wikiDirectory) throw new Error('Pass the folder of a clone of the wiki: node scripts/build-wiki.ts ../devaim.wiki');

const writtenPageNames = new Set<string>();
const sections = LANGUAGES.map(({ code, heading }) => {
  const links = PAGES.map((page) => {
    const content = fs.readFileSync(path.join(HELP_DIRECTORY, code, `${page}.md`), 'utf8');
    const title = content.split('\n')[0]?.replace(/^# /, '').trim() ?? page;
    const titlePageName = title.replace(/\s+/g, '-');
    const wikiPageName = writtenPageNames.has(titlePageName) ? `${titlePageName}-(${code})` : titlePageName;
    writtenPageNames.add(wikiPageName);
    fs.writeFileSync(path.join(wikiDirectory, `${wikiPageName}.md`), content.replaceAll('](../images/', '](images/'));
    return `- [[${title}|${wikiPageName}]]`;
  });
  return [`## ${heading}`, '', ...links].join('\n');
});
fs.cpSync(path.join(HELP_DIRECTORY, 'images'), path.join(wikiDirectory, 'images'), { recursive: true });
const contents = sections.join('\n\n');
fs.writeFileSync(path.join(wikiDirectory, 'Home.md'), `# devaim\n\n**Every ticket, right on target.**\n\n${contents}\n`);
fs.writeFileSync(path.join(wikiDirectory, '_Sidebar.md'), `${contents}\n`);
