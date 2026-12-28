// The site of devaim on GitHub Pages: the user guide in English and French, the technical docs and Coming soon.
// The pages come from site/.content, which scripts/build-content.ts builds from the files of the repository.
import { type DefaultTheme, defineConfig } from 'vitepress';
import { slugifyHeading } from '../../scripts/docs/markdown.ts';
import type { Language } from '../scripts/content-map.ts';
import { readManifest } from '../scripts/manifest.ts';
import { ASSET_PREFIX, BRANCH, FLAT_LOGO, GITHUB_URL, SITE_BASE } from '../scripts/repository.ts';
import { SITE_TEXTS } from '../scripts/site-texts.ts';
import { useDevaimMarkdown } from './markdown.ts';

const manifest = readManifest();
const toLink = (contentPath: string) => `/${contentPath.replace(/(^|\/)index\.md$/, '$1').replace(/\.md$/, '')}`;

function buildGuideSidebar(language: Language): DefaultTheme.SidebarItem[] {
  const prefix = language === 'en' ? '/guide/' : `/${language}/guide/`;
  return [
    {
      text: SITE_TEXTS[language].guide,
      items: manifest.guide[language].map(({ page, title }) => ({ text: title, link: `${prefix}${page}` })),
    },
  ];
}

function buildTechnicalSidebar(): DefaultTheme.SidebarItem[] {
  const groups = new Map<string, DefaultTheme.SidebarItem[]>();
  for (const { contentPath, title, group } of manifest.technical) {
    groups.set(group, [...(groups.get(group) ?? []), { text: title, link: toLink(contentPath) }]);
  }
  return [
    ...[...groups].map(([text, items]) => ({ text, items })),
    {
      text: 'Design system',
      items: [{ text: 'Explorer', link: '/design-system' }],
    },
    {
      text: 'Plans',
      items: [
        { text: 'Roadmap', link: '/roadmap' },
        { text: 'Coming soon', link: '/coming-soon' },
      ],
    },
  ];
}

function buildNav(language: Language): DefaultTheme.NavItem[] {
  const words = SITE_TEXTS[language];
  const prefix = language === 'en' ? '/' : `/${language}/`;
  return [
    { text: words.navGuide, link: `${prefix}guide/${manifest.guide[language][0]?.page ?? ''}`, activeMatch: `^${prefix}guide/` },
    { text: words.technical, link: '/technical/', activeMatch: '^/(technical|roadmap)' },
    { text: words.comingSoon, link: '/coming-soon' },
    { text: words.download, link: `${GITHUB_URL}/releases/latest` },
  ];
}

const technicalSidebar = buildTechnicalSidebar();

export default defineConfig({
  base: SITE_BASE,
  srcDir: '.content',
  cleanUrls: true,
  title: 'devaim',
  description: manifest.texts.en.intro,
  head: [['link', { rel: 'icon', type: 'image/svg+xml', href: `${SITE_BASE}${ASSET_PREFIX}/${FLAT_LOGO}` }]],
  // A page copied from the repository names its file, so "Edit this page" opens the file, not its copy.
  transformPageData(pageData) {
    const source = manifest.pages[pageData.relativePath];
    if (source !== undefined) pageData.filePath = source;
  },
  markdown: {
    // Themes whose colors pass 4.5:1 on the code blocks: github-light draws keywords at 4.23:1, github-dark comments
    // at 3.65:1.
    theme: { light: 'github-light-high-contrast', dark: 'github-dark-default' },
    anchor: { slugify: slugifyHeading },
    config: (md) => {
      useDevaimMarkdown(md, manifest);
    },
  },
  themeConfig: {
    logo: { src: `/${ASSET_PREFIX}/${FLAT_LOGO}`, alt: '' },
    socialLinks: [{ icon: 'github', link: GITHUB_URL }],
    // filePath is the file of the repository: see transformPageData.
    editLink: { pattern: `${GITHUB_URL}/edit/${BRANCH}/:path`, text: SITE_TEXTS.en.editLink },
    search: {
      provider: 'local',
      options: {
        locales: {
          fr: {
            translations: {
              button: { buttonText: 'Rechercher', buttonAriaLabel: 'Rechercher' },
              modal: {
                displayDetails: 'Afficher la liste détaillée',
                resetButtonTitle: 'Effacer la recherche',
                backButtonTitle: 'Fermer la recherche',
                noResultsText: 'Aucun résultat pour',
                footer: { selectText: 'pour choisir', navigateText: 'pour naviguer', closeText: 'pour fermer' },
              },
            },
          },
        },
      },
    },
    footer: { message: `Built from the files of <a href="${GITHUB_URL}">JaysonGalante/devaim</a>.` },
  },
  locales: {
    root: {
      label: 'English',
      lang: 'en',
      themeConfig: {
        nav: buildNav('en'),
        sidebar: {
          '/guide/': buildGuideSidebar('en'),
          '/technical/': technicalSidebar,
          '/roadmap': technicalSidebar,
          '/coming-soon': technicalSidebar,
        },
      },
    },
    fr: {
      label: 'Français',
      lang: 'fr',
      description: manifest.texts.fr.intro,
      themeConfig: {
        nav: buildNav('fr'),
        sidebar: { '/fr/guide/': buildGuideSidebar('fr') },
        editLink: { pattern: `${GITHUB_URL}/edit/${BRANCH}/:path`, text: SITE_TEXTS.fr.editLink },
        outline: { label: 'Sur cette page' },
        docFooter: { prev: 'Page précédente', next: 'Page suivante' },
        darkModeSwitchLabel: 'Apparence',
        lightModeSwitchTitle: 'Passer au thème clair',
        darkModeSwitchTitle: 'Passer au thème sombre',
        sidebarMenuLabel: 'Menu',
        returnToTopLabel: 'Retour en haut',
        langMenuLabel: 'Changer de langue',
        skipToContentLabel: 'Aller au contenu',
        notFound: { title: 'Page introuvable', quote: '', linkLabel: 'Aller à l’accueil', linkText: 'Retour à l’accueil' },
        footer: { message: `Construit à partir des fichiers de <a href="${GITHUB_URL}">JaysonGalante/devaim</a>.` },
      },
    },
  },
});
