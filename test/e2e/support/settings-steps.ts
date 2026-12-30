import type { MessageKey } from '#shared/i18n/text.ts';
import type { DevaimSession } from './launch-devaim.ts';

export interface SkillFormEntry {
  name: string;
  source: 'repository' | 'github' | 'plugin';
  repo?: string;
  folder?: string;
  usage?: 'brief' | 'review';
}

const SUB_TAB_GROUPS: ReadonlyArray<{ section: MessageKey; group: MessageKey }> = [
  { section: 'settings.providers.title', group: 'settings.view.modelsLabel' },
  { section: 'settings.localModels.title', group: 'settings.view.modelsLabel' },
  { section: 'settings.agents.title', group: 'settings.view.agentLabel' },
  { section: 'common.connectors', group: 'settings.view.agentLabel' },
  { section: 'settings.skills.title', group: 'settings.view.agentLabel' },
  { section: 'settings.memories.title', group: 'settings.view.agentLabel' },
  { section: 'settings.history.title', group: 'settings.view.agentLabel' },
  { section: 'settings.accounts.title', group: 'settings.view.accountsLabel' },
  { section: 'settings.import.title', group: 'settings.view.accountsLabel' },
];

export async function openSettingsSection(devaim: DevaimSession, sectionLabel: string): Promise<void> {
  await devaim.page
    .getByRole('complementary')
    .getByRole('button', { name: devaim.t('common.settings'), exact: true })
    .click();
  await showSettingsSection(devaim, sectionLabel);
}

// Through the Settings navigation (and sub-tabs when grouped) while Settings shows: openSettingsSection() shows the last section again first.
export async function showSettingsSection(devaim: DevaimSession, sectionLabel: string): Promise<void> {
  const navigation = devaim.page.getByRole('navigation', { name: devaim.t('settings.view.navLabel') });
  const grouped = SUB_TAB_GROUPS.find(({ section }) => devaim.t(section) === sectionLabel);
  if (!grouped) {
    await navigation.getByRole('button', { name: sectionLabel, exact: true }).click();
    return;
  }
  const groupButton = navigation.getByRole('button', { name: devaim.t(grouped.group), exact: true });
  const tab = devaim.page.getByRole('tab', { name: sectionLabel, exact: true }).filter({ visible: true });
  if ((await groupButton.getAttribute('aria-current')) === 'page') {
    await tab.click();
    return;
  }
  await groupButton.click();
  if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
}

export async function chooseTheme(devaim: DevaimSession, theme: 'dark' | 'light'): Promise<void> {
  await openSettingsSection(devaim, devaim.t('settings.appearance.title'));
  await devaim.page
    .getByRole('radio', { name: devaim.t(theme === 'dark' ? 'settings.appearance.dark' : 'settings.appearance.light'), exact: true })
    .check();
  await devaim.page.waitForFunction((query) => matchMedia(query).matches, `(prefers-color-scheme: ${theme})`);
}

export async function addCoreSkillInSettings(
  devaim: DevaimSession,
  typeLabel: string,
  { name, source, repo, folder, usage }: SkillFormEntry,
): Promise<void> {
  const formName = devaim.t('settings.skills.addSkillLabel', { type: typeLabel });
  const form = devaim.page.getByRole('form', { name: formName });
  if (!(await form.isVisible())) {
    await devaim.page.getByRole('region', { name: typeLabel }).getByText(devaim.t('settings.skills.addSkill'), { exact: true }).click();
  }
  await form.getByLabel(devaim.t('common.name'), { exact: true }).fill(name);
  await form.getByLabel(devaim.t('settings.skills.source'), { exact: true }).selectOption(source);
  if (repo) await form.getByLabel(devaim.t('common.repository'), { exact: true }).fill(repo);
  if (folder) await form.getByLabel(devaim.t('common.folder'), { exact: true }).fill(folder);
  if (usage) await form.getByLabel(devaim.t('settings.skills.useAs'), { exact: true }).selectOption(usage);
  await form.getByRole('button', { name: formName }).click();
}
