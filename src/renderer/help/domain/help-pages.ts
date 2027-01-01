import bugInvestigationEn from '#docs/help/en/bug-investigation.md';
import driProjectEn from '#docs/help/en/dri-project.md';
import featureImplementationEn from '#docs/help/en/feature-implementation.md';
import freeProjectEn from '#docs/help/en/free-project.md';
import gettingStartedEn from '#docs/help/en/getting-started.md';
import notificationsEn from '#docs/help/en/notifications.md';
import overviewEn from '#docs/help/en/overview.md';
import projectsEn from '#docs/help/en/projects.md';
import quickPromptsEn from '#docs/help/en/quick-prompts.md';
import scheduledTasksEn from '#docs/help/en/scheduled-tasks.md';
import settingsEn from '#docs/help/en/settings.md';
import troubleshootingEn from '#docs/help/en/troubleshooting.md';
import bugInvestigationFr from '#docs/help/fr/bug-investigation.md';
import driProjectFr from '#docs/help/fr/dri-project.md';
import featureImplementationFr from '#docs/help/fr/feature-implementation.md';
import freeProjectFr from '#docs/help/fr/free-project.md';
import gettingStartedFr from '#docs/help/fr/getting-started.md';
import notificationsFr from '#docs/help/fr/notifications.md';
import overviewFr from '#docs/help/fr/overview.md';
import projectsFr from '#docs/help/fr/projects.md';
import quickPromptsFr from '#docs/help/fr/quick-prompts.md';
import scheduledTasksFr from '#docs/help/fr/scheduled-tasks.md';
import settingsFr from '#docs/help/fr/settings.md';
import troubleshootingFr from '#docs/help/fr/troubleshooting.md';
import type { Language } from '#shared/i18n/languages.ts';
import { type Text, text } from '#shared/i18n/text.ts';

interface HelpPage {
  readonly id: string;
  readonly label: Text;
  readonly markdown: Readonly<Record<Language, string>>;
}

// The pages of the help, in the order of its navigation. The app carries their Markdown, which docs/help/ holds.
export const HELP_PAGES = [
  { id: 'getting-started', label: text('app.help.gettingStarted'), markdown: { en: gettingStartedEn, fr: gettingStartedFr } },
  { id: 'projects', label: text('app.help.projects'), markdown: { en: projectsEn, fr: projectsFr } },
  { id: 'overview', label: text('overview.screen.title'), markdown: { en: overviewEn, fr: overviewFr } },
  { id: 'bug-investigation', label: text('app.help.bugInvestigation'), markdown: { en: bugInvestigationEn, fr: bugInvestigationFr } },
  { id: 'dri-project', label: text('app.help.driProject'), markdown: { en: driProjectEn, fr: driProjectFr } },
  {
    id: 'feature-implementation',
    label: text('app.help.featureImplementation'),
    markdown: { en: featureImplementationEn, fr: featureImplementationFr },
  },
  { id: 'free-project', label: text('app.help.freeProject'), markdown: { en: freeProjectEn, fr: freeProjectFr } },
  { id: 'quick-prompts', label: text('quickPrompts.section'), markdown: { en: quickPromptsEn, fr: quickPromptsFr } },
  { id: 'scheduled-tasks', label: text('common.scheduledTasks'), markdown: { en: scheduledTasksEn, fr: scheduledTasksFr } },
  { id: 'notifications', label: text('common.notifications'), markdown: { en: notificationsEn, fr: notificationsFr } },
  { id: 'settings', label: text('common.settings'), markdown: { en: settingsEn, fr: settingsFr } },
  { id: 'troubleshooting', label: text('app.help.troubleshooting'), markdown: { en: troubleshootingEn, fr: troubleshootingFr } },
] as const satisfies readonly HelpPage[];
export type HelpPageId = (typeof HELP_PAGES)[number]['id'];

// The address of an image of a page, from its source in the Markdown, which is relative to the folder of the page. In the
// app, the window is out/renderer/index.html, so docs/ is two folders up. In development, the window is at the root of
// the server, which serves the images of docs/help/ there.
export function resolveHelpImageUrl(source: string, language: Language, windowUrl: string): string {
  return new URL(source, new URL(`../../docs/help/${language}/`, windowUrl)).href;
}
