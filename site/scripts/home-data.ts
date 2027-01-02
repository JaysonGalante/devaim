// Data and pure helpers for the product landing page (EN and FR): showcase tabs, providers, workflows, roadmap
// highlights and developer FAQ. build-content.ts writes the generated JSON, and HomeLanding.vue renders it.
import type { Language } from './content-map.ts';
import type { RoadmapPhase } from './roadmap.ts';
import { SITE_TEXTS } from './site-texts.ts';

export type ProjectKind = 'bug' | 'dri' | 'feature' | 'free';

export interface HomeShowcaseTab {
  id: string;
  label: string;
  src: string;
  alt: string;
}

export interface HomeTrustItem {
  title: string;
  detail: string;
}

export interface HomeProvider {
  name: string;
  method: string;
}

export interface HomeWorkflow {
  type: ProjectKind;
  title: string;
  description: string;
  link: string;
}

export interface HomeFaqItem {
  question: string;
  answer: string;
}

export interface HomeLanguageData {
  eyebrow: string;
  headlineStart: string;
  headlineAccent: string;
  lead: string;
  downloadLabel: string;
  guideLabel: string;
  guideLink: string;
  githubLabel: string;
  meta: readonly string[];
  showcaseLabel: string;
  tabs: readonly HomeShowcaseTab[];
  trustItems: readonly HomeTrustItem[];
  overviewKicker: string;
  overviewTitle: string;
  overviewBody: string;
  overviewImage: { src: string; alt: string };
  providersKicker: string;
  providersTitle: string;
  providersBody: string;
  providers: readonly HomeProvider[];
  keychainTitle: string;
  keychainBody: string;
  workflowsKicker: string;
  workflowsTitle: string;
  workflowsSub: string;
  workflows: readonly HomeWorkflow[];
  readGuideLabel: string;
  annotatedTitle: string;
  annotatedImage: { src: string; alt: string; markers: string };
  comingSoonTitle: string;
  comingSoonBody: string;
  comingSoonCta: string;
  comingSoonLink: string;
  comingSoonTopics: readonly string[];
  faqKicker: string;
  faqTitle: string;
  faq: readonly HomeFaqItem[];
  ctaTitle: string;
  ctaBody: string;
  ctaDownload: string;
  ctaGuide: string;
  ctaExplorer: string;
}

export interface HomeData {
  version: string;
  downloadUrl: string;
  githubUrl: string;
  explorerLink: string;
  languages: Record<Language, HomeLanguageData>;
}

const MAX_ROADMAP_TOPICS = 4;

const PROJECT_PAGES: readonly { type: ProjectKind; page: string }[] = [
  { type: 'bug', page: 'bug-investigation' },
  { type: 'dri', page: 'dri-project' },
  { type: 'feature', page: 'feature-implementation' },
  { type: 'free', page: 'free-project' },
];

export const HOME_PROVIDERS: Record<Language, readonly HomeProvider[]> = {
  en: [
    { name: 'Vertex AI', method: 'OAuth' },
    { name: 'Claude Code', method: 'OpenCode' },
    { name: 'ChatGPT', method: 'OAuth' },
    { name: 'GitHub Copilot', method: 'OAuth' },
    { name: 'Claude API', method: 'Key' },
    { name: 'OpenRouter', method: 'OAuth' },
    { name: 'Gemini API', method: 'Key' },
    { name: 'Ollama', method: 'Local' },
  ],
  fr: [
    { name: 'Vertex AI', method: 'OAuth' },
    { name: 'Claude Code', method: 'OpenCode' },
    { name: 'ChatGPT', method: 'OAuth' },
    { name: 'GitHub Copilot', method: 'OAuth' },
    { name: 'Claude API', method: 'Clé' },
    { name: 'OpenRouter', method: 'OAuth' },
    { name: 'Gemini API', method: 'Clé' },
    { name: 'Ollama', method: 'Local' },
  ],
};

interface HomeCopy {
  eyebrow: (version: string) => string;
  lead: string;
  downloadLabel: string;
  guideLabel: string;
  githubLabel: string;
  meta: readonly string[];
  showcaseLabel: string;
  tabLabels: { changes: string; overview: string; bug: string; dri: string };
  tabAlts: { changes: string; overview: string; bug: string; dri: string };
  trustItems: readonly HomeTrustItem[];
  overviewKicker: string;
  overviewTitle: string;
  overviewBody: string;
  providersKicker: string;
  providersTitle: string;
  providersBody: string;
  keychainTitle: string;
  keychainBody: string;
  workflowsKicker: string;
  workflowsTitle: string;
  workflowsSub: string;
  comingSoonTitle: string;
  comingSoonBody: string;
  comingSoonCta: string;
  faqKicker: string;
  faqTitle: string;
  faq: readonly HomeFaqItem[];
  ctaTitle: string;
  ctaBody: string;
  ctaDownload: string;
  ctaGuide: string;
  ctaExplorer: string;
}

const HOME_COPY: Record<Language, HomeCopy> = {
  en: {
    eyebrow: (version) => `v${version} · MIT Open Source · macOS & Linux`,
    lead: 'Turn GitHub issues and Trello cards into isolated git worktrees with their own AI coding agent — built for parallel code review, stacked PRs, and your own models.',
    downloadLabel: 'Download for macOS & Linux',
    guideLabel: 'Read the user guide',
    githubLabel: 'GitHub',
    meta: ['100% local · No cloud backend', 'Built on OpenCode · BYO models & Ollama', 'English & Français'],
    showcaseLabel: 'Product views',
    tabLabels: {
      changes: 'Inline Diff → Agent',
      overview: 'Parallel Overview',
      bug: 'Bug Investigation',
      dri: 'DRI · Confluence & Figma',
    },
    tabAlts: {
      changes:
        'Feature workspace in devaim: compressed file tree, syntax-highlighted diff with an inline review comment, and the agent with live progress steps.',
      overview: 'Overview screen showing projects grouped under Needs your attention and Ready / In review, with nested sidebar folders.',
      bug: 'Bug investigation workspace: confidence score, root cause, possible fixes with effort and risk, and the agent conversation.',
      dri: 'DRI project workspace: feature summary, spec status, open questions, and two-way Confluence page sync.',
    },
    trustItems: [
      { title: 'One ticket, one worktree', detail: 'Isolated git branches so parallel agents never edit the same files.' },
      { title: 'Stack-aware diff comments', detail: 'Comment on lines in Changes; stacked pull requests update in order.' },
      { title: 'MIT licensed and local', detail: 'No subscription or cloud proxy. Tokens stay encrypted in your OS keychain.' },
      { title: 'Tested end to end', detail: 'Built with Electron, Vue 3, strict TypeScript, and automated Electron tests.' },
    ],
    overviewKicker: 'Parallel Cockpit',
    overviewTitle: 'One Overview across every active agent',
    overviewBody:
      'Stop hunting through terminal windows. Overview groups every project into Needs your attention, Agent working, and Ready / In review, with one-click jumps to failing CI, fix pickers, or open questions.',
    providersKicker: 'Zero Cloud Lock-In',
    providersTitle: 'Bring your own providers or run local',
    providersBody:
      'devaim runs on your machine on top of OpenCode. Connect your existing accounts and API keys, or work offline with Ollama.',
    keychainTitle: 'Encrypted in your OS keychain',
    keychainBody:
      'Tokens live in macOS Keychain, GNOME Keyring, or KWallet. Agents never publish reviews or push Confluence pages without your confirmation.',
    workflowsKicker: 'Structured Workflows',
    workflowsTitle: 'Built for engineering tickets, not blank chat boxes',
    workflowsSub: 'Pick a workflow when you open a ticket. devaim pairs your agent with a structured dashboard and editable Markdown docs.',
    comingSoonTitle: 'Live public roadmap & Coming soon',
    comingSoonBody: 'Synced from ROADMAP.md and GitHub Issues with live board status, mockups, and priorities',
    comingSoonCta: 'Explore Coming soon',
    faqKicker: 'Developer FAQ',
    faqTitle: 'Straight answers before you install',
    faq: [
      {
        question: 'Why not just run OpenCode or Claude Code in terminals?',
        answer:
          'Starting four terminals is easy; reviewing their diffs, tracking failing CI, and updating stacked PRs is where work gets messy. devaim gives every ticket its own worktree, Overview status, and inline review loop.',
      },
      {
        question: 'Does devaim proxy my API keys or charge a subscription?',
        answer:
          'No. devaim is MIT open-source and runs locally on your machine. Credentials stay in your OS keychain and talk directly to OpenCode and your own providers.',
      },
      {
        question: 'Which ticket trackers and tools work today?',
        answer:
          'GitHub Issues and Trello work today, with two-way Confluence sync and Figma mockups for DRI projects. GitLab and more code hosts are planned on the roadmap.',
      },
      {
        question: 'Which platforms are supported?',
        answer:
          'Apple Silicon macOS (.dmg), Ubuntu 24.04 (.deb), and Linux (AppImage) ship in every GitHub release. Built with Electron, Vue 3, and OpenCode.',
      },
    ],
    ctaTitle: 'Run parallel agents without losing your review loop',
    ctaBody: 'Download the latest release for macOS or Linux, or explore the source code on GitHub.',
    ctaDownload: 'Download latest release',
    ctaGuide: 'Getting started guide',
    ctaExplorer: 'Design system explorer',
  },
  fr: {
    eyebrow: (version) => `v${version} · Open source MIT · macOS et Linux`,
    lead: 'Transformez vos tickets GitHub et cartes Trello en worktrees git isolés avec leur propre agent de code — conçu pour la revue de diff en parallèle, les PR empilées et vos propres modèles.',
    downloadLabel: 'Télécharger pour macOS et Linux',
    guideLabel: 'Lire le guide',
    githubLabel: 'GitHub',
    meta: ['100\u00a0% local · Sans serveur cloud', 'Basé sur OpenCode · Vos modèles et Ollama', 'English & Français'],
    showcaseLabel: 'Vues du produit',
    tabLabels: {
      changes: 'Diff en ligne → Agent',
      overview: 'Vue d’ensemble',
      bug: 'Investigation de bug',
      dri: 'DRI · Confluence et Figma',
    },
    tabAlts: {
      changes:
        'Espace fonctionnalité dans devaim\u00a0: arborescence de fichiers compressée, diff coloré avec commentaire en ligne et agent avec suivi des étapes.',
      overview:
        'Écran Vue d’ensemble regroupant les projets sous Demande votre attention et Prêt / En revue, avec dossiers imbriqués dans la barre latérale.',
      bug: 'Tableau de bord d’une investigation de bug\u00a0: indice de confiance, cause racine, correctifs possibles et conversation avec l’agent.',
      dri: 'Tableau de bord d’un projet DRI\u00a0: résumé, suivi des spécifications, questions ouvertes et synchronisation Confluence.',
    },
    trustItems: [
      { title: 'Un ticket, un worktree', detail: 'Des branches git isolées pour que les agents parallèles ne se marchent jamais dessus.' },
      {
        title: 'Revue de diff et PR empilées',
        detail: 'Commentez une ligne dans Modifications\u00a0; les PR empilées se mettent à jour dans l’ordre.',
      },
      {
        title: 'Licence MIT et 100\u00a0% local',
        detail: 'Aucun abonnement ni proxy cloud. Vos jetons restent chiffrés dans le trousseau du système.',
      },
      { title: 'Testé de bout en bout', detail: 'Construit avec Electron, Vue 3, TypeScript strict et des tests Electron automatisés.' },
    ],
    overviewKicker: 'Poste de pilotage',
    overviewTitle: 'Une Vue d’ensemble sur tous vos agents actifs',
    overviewBody:
      'Ne cherchez plus quel terminal a fini ou échoué. La Vue d’ensemble classe chaque projet selon ce qui demande votre attention, ce qui tourne et ce qui est prêt.',
    providersKicker: 'Sans verrouillage cloud',
    providersTitle: 'Vos fournisseurs ou des modèles locaux',
    providersBody:
      'devaim tourne sur votre machine au-dessus d’OpenCode. Branchez vos comptes et clés API existants, ou travaillez hors ligne avec Ollama.',
    keychainTitle: 'Chiffré dans le trousseau système',
    keychainBody:
      'Les jetons restent dans le trousseau macOS, GNOME Keyring ou KWallet. Aucune revue ni page Confluence n’est publiée sans votre confirmation.',
    workflowsKicker: 'Parcours structurés',
    workflowsTitle: 'Pensé pour de vrais tickets, pas un simple chat vide',
    workflowsSub:
      'Choisissez un parcours à l’ouverture du ticket\u00a0: tableau de bord dédié, documents Markdown éditables et revues intégrées.',
    comingSoonTitle: 'Feuille de route publique et Bientôt',
    comingSoonBody: 'Synchronisé avec ROADMAP.md et GitHub Issues, avec état en direct, maquettes et priorités',
    comingSoonCta: 'Voir Bientôt',
    faqKicker: 'Questions fréquentes',
    faqTitle: 'Des réponses claires avant d’installer',
    faq: [
      {
        question: 'Pourquoi ne pas lancer OpenCode ou Claude Code dans des terminaux\u00a0?',
        answer:
          'Lancer quatre terminaux est simple\u00a0; relire leurs diffs, suivre la CI et mettre à jour des PR empilées devient vite confus. devaim donne à chaque ticket son worktree, son statut et sa boucle de revue.',
      },
      {
        question: 'devaim fait-il passer mes clés par un serveur ou demande-t-il un abonnement\u00a0?',
        answer:
          'Non. devaim est open source sous licence MIT et fonctionne en local. Vos identifiants restent dans le trousseau système et parlent directement à OpenCode et à vos fournisseurs.',
      },
      {
        question: 'Quels gestionnaires de tickets fonctionnent aujourd’hui\u00a0?',
        answer:
          'GitHub Issues et Trello fonctionnent aujourd’hui, avec synchronisation Confluence et maquettes Figma pour les projets DRI. GitLab et d’autres plateformes figurent sur la feuille de route.',
      },
      {
        question: 'Quels systèmes sont pris en charge\u00a0?',
        answer:
          'macOS Apple Silicon (.dmg), Ubuntu 24.04 (.deb) et Linux (AppImage) sont fournis à chaque version GitHub. Basé sur Electron, Vue 3 et OpenCode.',
      },
    ],
    ctaTitle: 'Pilotez vos agents en parallèle sans perdre le contrôle',
    ctaBody: 'Téléchargez la dernière version pour macOS ou Linux, ou parcourez le code source sur GitHub.',
    ctaDownload: 'Télécharger la dernière version',
    ctaGuide: 'Guide de démarrage',
    ctaExplorer: 'Design system explorer',
  },
};

export interface BuildHomeOptions {
  version: string;
  siteBase: string;
  assetPrefix: string;
  githubUrl: string;
  locales: Record<Language, Record<string, string>>;
  roadmapPhases: readonly RoadmapPhase[];
  firstGuidePage: Record<Language, string>;
  bugShowcaseAlt: Record<Language, string>;
}

// Picks concise upcoming roadmap topics from the Next and Later phases for the homepage banner.
export function pickRoadmapTopics(phases: readonly RoadmapPhase[], limit = MAX_ROADMAP_TOPICS): string[] {
  const seen = new Set<string>();
  const topics: string[] = [];
  for (const phase of phases) {
    for (const row of phase.rows) {
      const label = row.what.trim();
      if (label === '' || seen.has(label)) continue;
      seen.add(label);
      topics.push(label);
      if (topics.length >= limit) return topics;
    }
  }
  return topics;
}

// Keyboard roving navigation for the interactive showcase tablist.
export function moveTabIndex(current: number, count: number, key: string): number | null {
  if (count <= 0) return null;
  if (key === 'ArrowRight') return (current + 1) % count;
  if (key === 'ArrowLeft') return (current - 1 + count) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return null;
}

export function buildHomeData(options: BuildHomeOptions): HomeData {
  const { version, siteBase, assetPrefix, githubUrl, locales, roadmapPhases, firstGuidePage, bugShowcaseAlt } = options;
  const asset = (repositoryPath: string) => `${siteBase}${assetPrefix}/${repositoryPath}`;
  const comingSoonTopics = pickRoadmapTopics(roadmapPhases);

  const buildFor = (language: Language): HomeLanguageData => {
    const copy = HOME_COPY[language];
    const words = SITE_TEXTS[language];
    const prefix = language === 'en' ? '/' : `/${language}/`;
    const guidePrefix = `${siteBase}${prefix.slice(1)}guide/`;
    const appText = (key: string) => {
      const value = locales[language][key];
      if (value === undefined) throw new Error(`The locale ${language} has no text ${key}.`);
      return value;
    };
    const tagline = appText('app.shell.tagline');
    const comma = tagline.indexOf(', ');
    const headlineStart = comma === -1 ? '' : tagline.slice(0, comma + 2);
    const headlineAccent = comma === -1 ? tagline : tagline.slice(comma + 2);
    const bugImage = asset(`docs/help/images/${language}/bug-dashboard.png`);
    const driImage = asset(`docs/help/images/${language}/dri-dashboard.png`);
    const changesImage = asset('docs/images/changes-review.png');
    const overviewImage = asset('docs/images/overview.png');

    return {
      eyebrow: copy.eyebrow(version),
      headlineStart,
      headlineAccent,
      lead: copy.lead,
      downloadLabel: copy.downloadLabel,
      guideLabel: copy.guideLabel,
      guideLink: `${guidePrefix}${firstGuidePage[language]}`,
      githubLabel: copy.githubLabel,
      meta: copy.meta,
      showcaseLabel: copy.showcaseLabel,
      tabs: [
        { id: 'changes', label: copy.tabLabels.changes, src: changesImage, alt: copy.tabAlts.changes },
        { id: 'overview', label: copy.tabLabels.overview, src: overviewImage, alt: copy.tabAlts.overview },
        { id: 'bug', label: copy.tabLabels.bug, src: bugImage, alt: copy.tabAlts.bug },
        { id: 'dri', label: copy.tabLabels.dri, src: driImage, alt: copy.tabAlts.dri },
      ],
      trustItems: copy.trustItems,
      overviewKicker: copy.overviewKicker,
      overviewTitle: copy.overviewTitle,
      overviewBody: copy.overviewBody,
      overviewImage: { src: overviewImage, alt: copy.tabAlts.overview },
      providersKicker: copy.providersKicker,
      providersTitle: copy.providersTitle,
      providersBody: copy.providersBody,
      providers: HOME_PROVIDERS[language],
      keychainTitle: copy.keychainTitle,
      keychainBody: copy.keychainBody,
      workflowsKicker: copy.workflowsKicker,
      workflowsTitle: copy.workflowsTitle,
      workflowsSub: copy.workflowsSub,
      workflows: PROJECT_PAGES.map(({ type, page }) => ({
        type,
        title: appText(`domain.projectTypes.${type}.label`),
        description: appText(`domain.projectTypes.${type}.description`),
        link: `${guidePrefix}${page}`,
      })),
      readGuideLabel: words.readGuide,
      annotatedTitle: words.showcase,
      annotatedImage: { src: bugImage, alt: bugShowcaseAlt[language], markers: 'bug-dashboard' },
      comingSoonTitle: copy.comingSoonTitle,
      comingSoonBody: `${copy.comingSoonBody}${words.inEnglish}.`,
      comingSoonCta: `${copy.comingSoonCta}${words.inEnglish}`,
      comingSoonLink: `${siteBase}coming-soon`,
      comingSoonTopics,
      faqKicker: copy.faqKicker,
      faqTitle: copy.faqTitle,
      faq: copy.faq,
      ctaTitle: copy.ctaTitle,
      ctaBody: copy.ctaBody,
      ctaDownload: copy.ctaDownload,
      ctaGuide: copy.ctaGuide,
      ctaExplorer: `${copy.ctaExplorer}${words.inEnglish}`,
    };
  };

  return {
    version,
    downloadUrl: `${githubUrl}/releases/latest`,
    githubUrl,
    explorerLink: `${siteBase}design-system`,
    languages: {
      en: buildFor('en'),
      fr: buildFor('fr'),
    },
  };
}
