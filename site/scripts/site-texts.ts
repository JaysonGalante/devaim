// The words of the site itself, in each language: menus, buttons and the parts that only the site has. The pages
// come from the docs, and the homes take the tagline and the kinds of project from the locales of the app.
import type { Language } from './content-map.ts';

export interface SiteTexts {
  guide: string;
  // The short words of the nav bar, which must fit a window of 768 px.
  navGuide: string;
  // Said after a link to the parts that exist only in English.
  inEnglish: string;
  guideIntro: string;
  technical: string;
  comingSoon: string;
  download: string;
  readGuide: string;
  showcase: string;
  zoom: string;
  close: string;
  notes: string;
  diagram: string;
  editLink: string;
}

export const SITE_TEXTS: Record<Language, SiteTexts> = {
  en: {
    guide: 'User guide',
    navGuide: 'Guide',
    inEnglish: '',
    guideIntro: 'How to use devaim, page by page. The app shows these pages too, under Help.',
    technical: 'Technical docs',
    comingSoon: 'Coming soon',
    download: 'Download',
    readGuide: 'Read the guide',
    showcase: 'A bug investigation, part by part',
    zoom: 'Zoom',
    close: 'Close',
    notes: 'What the numbers show',
    diagram: 'Diagram',
    editLink: 'Edit this page on GitHub',
  },
  fr: {
    guide: 'Guide',
    navGuide: 'Guide',
    inEnglish: ' (en anglais)',
    guideIntro: 'Comment utiliser devaim, page par page. L’app montre aussi ces pages, sous Aide.',
    technical: 'Docs techniques',
    comingSoon: 'Bientôt',
    download: 'Télécharger',
    readGuide: 'Lire le guide',
    showcase: 'Une investigation de bug, partie par partie',
    zoom: 'Agrandir',
    close: 'Fermer',
    notes: 'Ce que montrent les numéros',
    diagram: 'Diagramme',
    editLink: 'Modifier cette page sur GitHub',
  },
};
