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
    .locator('.sidebar')
    .getByRole('button', { name: devaim.t('Settings'), exact: true })
    .click();
  await devaim.page
    .getByRole('navigation', { name: devaim.t('Settings sections') })
    .getByRole('button', { name: sectionLabel })
    .click();
}

export async function chooseTheme(devaim: DevaimSession, theme: 'dark' | 'light'): Promise<void> {
  await openSettingsSection(devaim, devaim.t('Appearance'));
  await devaim.page.getByRole('radio', { name: devaim.t(theme === 'dark' ? 'Dark' : 'Light'), exact: true }).check();
  await devaim.page.waitForFunction((query) => matchMedia(query).matches, `(prefers-color-scheme: ${theme})`);
}

export async function addCoreSkillInSettings(
  devaim: DevaimSession,
  typeLabel: string,
  { name, source, repo, folder, usage }: SkillFormEntry,
): Promise<void> {
  const formName = devaim.t('Add a skill to {type}', { type: typeLabel });
  const form = devaim.page.getByRole('form', { name: formName });
  if (!(await form.isVisible())) {
    await devaim.page
      .locator('details.skill-add', { has: devaim.page.locator(`form[aria-label="${formName}"]`) })
      .locator('summary')
      .click();
  }
  await form.getByLabel(devaim.t('Name'), { exact: true }).fill(name);
  await form.getByLabel(devaim.t('Source'), { exact: true }).selectOption(source);
  if (repo) await form.getByLabel(devaim.t('Repository'), { exact: true }).fill(repo);
  if (folder) await form.getByLabel(devaim.t('Folder'), { exact: true }).fill(folder);
  if (usage) await form.getByLabel(devaim.t('Use as'), { exact: true }).selectOption(usage);
  await form.getByRole('button', { name: formName }).click();
}
