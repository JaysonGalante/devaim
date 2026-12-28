// Builds what VitePress reads, in site/.content and site/.generated:
// - copies of the docs and the help, and their images;
// - the pages the site generates: the homes, the guide index and Coming soon;
// - the data of Coming soon, read from GitHub.
// Usage: node scripts/build-content.ts. SITE_WITHOUT_BOARD=1 builds Coming soon without the board, as a pull request
// does.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  DOCS_INDEX,
  HELP_INDEX,
  LANGUAGES,
  type Language,
  ROADMAP,
  findTechnicalGroup,
  listGuidePages,
  mapRepositoryFile,
  orderTechnicalDocs,
  readTitle,
} from './content-map.ts';
import { findToken, readIssues } from './github.ts';
import { COMING_SOON_PATH, MANIFEST_PATH, type Manifest } from './manifest.ts';
import { CONTENT_ROOT, GENERATED_ROOT, REPOSITORY_ROOT } from './paths.ts';
import { ASSET_PREFIX, FLAT_LOGO, GITHUB_URL, SITE_BASE } from './repository.ts';
import { parseRoadmap } from './roadmap.ts';
import { SITE_TEXTS } from './site-texts.ts';

// The colors of the kinds of project are in style.css, for each theme, as the app has them in themes.scss.
const PROJECT_TYPES = [
  { type: 'bug', page: 'bug-investigation' },
  { type: 'dri', page: 'dri-project' },
  { type: 'feature', page: 'feature-implementation' },
  { type: 'free', page: 'free-project' },
] as const;
const LOGOS = ['build/icon.svg', 'build/icon.png', FLAT_LOGO];
const SHOWCASE_IMAGE = 'bug-dashboard';

const read = (repositoryPath: string) => fs.readFileSync(path.join(REPOSITORY_ROOT, repositoryPath), 'utf8');
const write = (contentPath: string, text: string) => {
  const target = path.join(CONTENT_ROOT, contentPath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, text);
};
const frontmatter = (data: object) => `---\n${JSON.stringify(data, null, 2)}\n---\n`;

fs.rmSync(CONTENT_ROOT, { recursive: true, force: true });
fs.rmSync(GENERATED_ROOT, { recursive: true, force: true });
fs.mkdirSync(GENERATED_ROOT, { recursive: true });

const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: REPOSITORY_ROOT, encoding: 'utf8' })
  .split('\n')
  .filter((file) => file !== '' && fs.existsSync(path.join(REPOSITORY_ROOT, file)));
const directories = [
  ...new Set(
    files.flatMap((file) =>
      file
        .split('/')
        .slice(0, -1)
        .map((_part, index, parts) => parts.slice(0, index + 1).join('/')),
    ),
  ),
];

// The pages copied from the repository.
const pages: Record<string, string> = {};
const targets: Record<string, string> = {};
for (const file of files) {
  const contentPath = mapRepositoryFile(file);
  if (contentPath === undefined) continue;
  targets[file] = contentPath;
  if (file === HELP_INDEX) continue;
  pages[contentPath] = file;
  write(contentPath, read(file));
}

// The images and files that the pages show.
const assets = files.filter((file) => (file.startsWith('docs/') && !file.endsWith('.md')) || LOGOS.includes(file));
for (const asset of assets) {
  const target = path.join(CONTENT_ROOT, 'public', ASSET_PREFIX, asset);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(path.join(REPOSITORY_ROOT, asset), target);
}

// The menus.
const helpIndex = read(HELP_INDEX);
const guide = Object.fromEntries(
  LANGUAGES.map((language) => [
    language,
    listGuidePages(helpIndex, language).map((page) => ({ page, title: readTitle(read(`docs/help/${language}/${page}.md`), page) })),
  ]),
) as Manifest['guide'];
const technical = orderTechnicalDocs(
  read(DOCS_INDEX),
  files.filter((file) => mapRepositoryFile(file)?.startsWith('technical/')),
).map((file) => ({ contentPath: mapRepositoryFile(file) ?? '', title: readTitle(read(file), file), group: findTechnicalGroup(file) }));

// The texts of the app that the homes show, from its locales.
const locales = Object.fromEntries(
  LANGUAGES.map((language) => [language, JSON.parse(read(`src/shared/i18n/locales/${language}.json`)) as Record<string, string>]),
) as Record<Language, Record<string, string>>;
const appText = (language: Language, key: string) => {
  const value = locales[language][key];
  if (value === undefined) throw new Error(`The locale ${language} has no text ${key}.`);
  return value;
};
const texts = Object.fromEntries(
  LANGUAGES.map((language) => [language, { tagline: appText(language, 'app.shell.tagline'), intro: appText(language, 'app.shell.intro') }]),
) as Manifest['texts'];

for (const language of LANGUAGES) {
  const words = SITE_TEXTS[language];
  const prefix = language === 'en' ? '/' : `/${language}/`;
  const guidePrefix = `${prefix}guide/`;
  const showcaseAlt = new RegExp(`!\\[([^\\]]+)\\]\\(\\.\\./images/${language}/${SHOWCASE_IMAGE}\\.png\\)`).exec(
    read(`docs/help/${language}/getting-started.md`),
  )?.[1];
  if (showcaseAlt === undefined) throw new Error(`docs/help/${language}/getting-started.md no longer shows ${SHOWCASE_IMAGE}.png.`);
  write(
    `${prefix.slice(1)}index.md`,
    frontmatter({
      layout: 'home',
      title: 'devaim',
      titleTemplate: texts[language].tagline,
      editLink: false,
      hero: {
        name: 'devaim',
        text: texts[language].tagline,
        tagline: texts[language].intro,
        image: { src: `/${ASSET_PREFIX}/build/icon.svg`, alt: '' },
        actions: [
          { theme: 'brand', text: words.guide, link: `${guidePrefix}${guide[language][0]?.page ?? ''}` },
          { theme: 'alt', text: `${words.technical}${words.inEnglish}`, link: '/technical/' },
          { theme: 'alt', text: `${words.comingSoon}${words.inEnglish}`, link: '/coming-soon' },
          { theme: 'alt', text: words.download, link: `${GITHUB_URL}/releases/latest` },
        ],
      },
      features: PROJECT_TYPES.map(({ type, page }) => ({
        icon: `<svg class="project-type project-type--${type}" width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7"/></svg>`,
        title: appText(language, `domain.projectTypes.${type}.label`),
        details: appText(language, `domain.projectTypes.${type}.description`),
        link: `${guidePrefix}${page}`,
        linkText: words.readGuide,
      })),
    }) +
      `\n<div class="home-showcase">\n\n## ${words.showcase}\n\n<DocImage src="${SITE_BASE}${ASSET_PREFIX}/docs/help/images/${language}/${SHOWCASE_IMAGE}.png" alt="${showcaseAlt.replaceAll('"', '&quot;')}" markers="${SHOWCASE_IMAGE}" />\n\n</div>\n`,
  );
  write(
    `${guidePrefix.slice(1)}index.md`,
    frontmatter({ title: words.guide, editLink: false }) +
      `\n# ${words.guide}\n\n${words.guideIntro}\n\n${guide[language].map(({ page, title }) => `- [${title}](./${page}.md)`).join('\n')}\n`,
  );
}

write(
  'coming-soon.md',
  frontmatter({ title: SITE_TEXTS.en.comingSoon, editLink: false, aside: false, outline: false }) +
    `\n# ${SITE_TEXTS.en.comingSoon}\n\n<ComingSoon />\n`,
);

// The design-system explorer: the Histoire build of the stories of shared/ui, which the Pages workflow adds under
// explorer/. The page holds it full width, under its title.
write(
  'design-system.md',
  frontmatter({ title: 'Design system explorer', editLink: false, layout: 'page' }) +
    `\n<div class="design-system-page">\n\n# Design system explorer\n\n<DesignSystemExplorer />\n\n</div>\n`,
);

// Coming soon: the phases of the roadmap, with their issues as GitHub has them now.
const phases = parseRoadmap(read(ROADMAP), ['Next', 'Later']);
const numbers = [...new Set(phases.flatMap((phase) => phase.rows.flatMap((row) => row.issues)))];
const { issues, hasBoard } = await readIssues(numbers, {
  token: findToken(process.env),
  withBoard: process.env.SITE_WITHOUT_BOARD !== '1',
});
const issueByNumber = new Map(issues.map((issue) => [issue.number, issue]));
fs.writeFileSync(
  COMING_SOON_PATH,
  JSON.stringify({
    hasBoard,
    readAt: new Date().toISOString(),
    phases: phases.map(({ id, name, title, intro, rows }) => ({
      id,
      name,
      title,
      intro,
      rows: rows.map(({ issues: rowIssues, what, idea }) => ({ what, idea, issues: rowIssues.map((number) => issueByNumber.get(number)) })),
    })),
  }),
);

const manifest: Manifest = { pages, targets, files, directories, assets, guide, technical, texts };
fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest));
console.log(
  `Content built: ${String(Object.keys(pages).length)} pages from the repository, ${String(assets.length)} images and files, ` +
    `${String(numbers.length)} issues in Coming soon${hasBoard ? '' : ', without the board'}.`,
);
