import type { DevaimSession } from './launch-devaim.ts';

export interface SkillFormEntry {
  name: string;
  source: 'repository' | 'github' | 'plugin';
  repo?: string;
  folder?: string;
  usage?: 'brief' | 'review';
}

export async function openSettingsSection(devaim: DevaimSession, sectionLabel: string): Promise<void> {
  await devaim.page
    .getByRole('complementary')
    .getByRole('button', { name: devaim.t('common.settings'), exact: true })
    .click();
  await devaim.page
    .getByRole('navigation', { name: devaim.t('settings.view.navLabel') })
    .getByRole('button', { name: sectionLabel })
    .click();
}

// Through the Settings navigation only, while Settings shows: openSettingsSection() shows the last section again first.
export async function showSettingsSection(devaim: DevaimSession, sectionLabel: string): Promise<void> {
  await devaim.page
    .getByRole('navigation', { name: devaim.t('settings.view.navLabel') })
    .getByRole('button', { name: sectionLabel })
    .click();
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
