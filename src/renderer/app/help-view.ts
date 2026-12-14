import bugInvestigationEn from '#docs/help/en/bug-investigation.md';
import driProjectEn from '#docs/help/en/dri-project.md';
import featureImplementationEn from '#docs/help/en/feature-implementation.md';
import freeProjectEn from '#docs/help/en/free-project.md';
import gettingStartedEn from '#docs/help/en/getting-started.md';
import notificationsEn from '#docs/help/en/notifications.md';
import projectsEn from '#docs/help/en/projects.md';
import scheduledTasksEn from '#docs/help/en/scheduled-tasks.md';
import settingsEn from '#docs/help/en/settings.md';
import troubleshootingEn from '#docs/help/en/troubleshooting.md';
import bugInvestigationFr from '#docs/help/fr/bug-investigation.md';
import driProjectFr from '#docs/help/fr/dri-project.md';
import featureImplementationFr from '#docs/help/fr/feature-implementation.md';
import freeProjectFr from '#docs/help/fr/free-project.md';
import gettingStartedFr from '#docs/help/fr/getting-started.md';
import notificationsFr from '#docs/help/fr/notifications.md';
import projectsFr from '#docs/help/fr/projects.md';
import scheduledTasksFr from '#docs/help/fr/scheduled-tasks.md';
import settingsFr from '#docs/help/fr/settings.md';
import troubleshootingFr from '#docs/help/fr/troubleshooting.md';
import { buildViewHeader, h } from '#renderer/shared/dom.ts';
import { getLanguage } from '#renderer/shared/i18n.ts';
import { renderMarkdown, routeLinksToBrowser } from '#renderer/shared/markdown.ts';
import { type View, createSectionedView } from '#renderer/shared/sectioned-view.ts';
import type { Language } from '#shared/i18n/languages.ts';
import { type Text, text } from '#shared/i18n/text.ts';

const HELP_DIRECTORY_URL = new URL('../../docs/help/', window.location.href);

const HELP_PAGES: Array<{ id: string; label: Text; content: Record<Language, string> }> = [
  { id: 'getting-started', label: text('app.help.gettingStarted'), content: { en: gettingStartedEn, fr: gettingStartedFr } },
  { id: 'projects', label: text('app.help.projects'), content: { en: projectsEn, fr: projectsFr } },
  { id: 'bug-investigation', label: text('app.help.bugInvestigation'), content: { en: bugInvestigationEn, fr: bugInvestigationFr } },
  { id: 'dri-project', label: text('app.help.driProject'), content: { en: driProjectEn, fr: driProjectFr } },
  {
    id: 'feature-implementation',
    label: text('app.help.featureImplementation'),
    content: { en: featureImplementationEn, fr: featureImplementationFr },
  },
  { id: 'free-project', label: text('app.help.freeProject'), content: { en: freeProjectEn, fr: freeProjectFr } },
  { id: 'scheduled-tasks', label: text('common.scheduledTasks'), content: { en: scheduledTasksEn, fr: scheduledTasksFr } },
  { id: 'notifications', label: text('common.notifications'), content: { en: notificationsEn, fr: notificationsFr } },
  { id: 'settings', label: text('common.settings'), content: { en: settingsEn, fr: settingsFr } },
  { id: 'troubleshooting', label: text('app.help.troubleshooting'), content: { en: troubleshootingEn, fr: troubleshootingFr } },
];

export function createHelpView(): View {
  return createSectionedView({
    header: buildViewHeader({ title: text('app.help.title'), description: text('app.help.description') }),
    navLabel: text('app.help.navLabel'),
    storageKey: 'helpPage',
    isContentFocusable: true,
    sections: HELP_PAGES.map((page) => ({
      id: page.id,
      label: page.label,
      create: () => {
        const article = h('article', { class: 'markdown-body' });
        const language = getLanguage();
        renderMarkdown(article, page.content[language]);
        resolveImagePaths(article, language);
        routeLinksToBrowser(article);
        return { element: h('div', { class: 'help-page' }, h('div', { class: 'doc-page' }, article)) };
      },
    })),
  });
}

function resolveImagePaths(article: HTMLElement, language: Language): void {
  const pageDirectoryUrl = new URL(`${language}/`, HELP_DIRECTORY_URL);
  for (const image of article.querySelectorAll('img')) image.src = new URL(image.getAttribute('src') ?? '', pageDirectoryUrl).href;
}
