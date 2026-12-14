import type { DevaimSession } from './launch-devaim.ts';

export async function createProjectFromAssignedIssue(
  { page, t }: DevaimSession,
  {
    issueTitle,
    typeLabel,
    folderName,
    confluencePageUrl,
  }: { issueTitle: string; typeLabel: string; folderName?: string; confluencePageUrl?: string },
): Promise<void> {
  const dialog = page.getByRole('dialog');
  await dialog
    .getByRole('button', { name: new RegExp(`^${issueTitle}`) })
    .first()
    .click();
  await dialog.locator('.issue-preview-title', { hasText: issueTitle }).waitFor();
  await dialog.getByText(t(typeLabel), { exact: true }).click();
  if (confluencePageUrl) await dialog.getByLabel(t('Confluence root page (optional)')).fill(confluencePageUrl);
  if (folderName) await dialog.getByLabel(t('Folder')).selectOption({ label: folderName });
  await dialog.getByRole('button', { name: t('Create project') }).click();
  await dialog.waitFor({ state: 'detached' });
}

export async function createProjectFromTitle({ page, t }: DevaimSession, { title }: { title: string }): Promise<void> {
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(t('A title only')).check();
  await dialog.getByLabel(t('Title'), { exact: true }).fill(title);
  await dialog.getByRole('button', { name: t('Create project') }).click();
  await dialog.waitFor({ state: 'detached' });
}

export async function startNewProject({ page, t }: DevaimSession): Promise<void> {
  await page
    .getByRole('button', { name: t('New project') })
    .first()
    .click();
}

export async function createFolder(devaim: DevaimSession, { name, parentName }: { name: string; parentName?: string }): Promise<void> {
  const { page, t } = devaim;
  if (parentName) await openRowMenu(devaim, parentName, 'New subfolder');
  else await page.getByRole('button', { name: t('New folder') }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(t('Name')).fill(name);
  await dialog.getByRole('button', { name: t('Create folder') }).click();
  await dialog.waitFor({ state: 'detached' });
}

export async function moveToFolder(devaim: DevaimSession, { rowName, folderName }: { rowName: string; folderName: string }): Promise<void> {
  const { page, t } = devaim;
  await openRowMenu(devaim, rowName, 'Move to…');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(t('Folder')).selectOption({ label: folderName });
  await dialog.getByRole('button', { name: t('Move') }).click();
  await dialog.waitFor({ state: 'detached' });
}

export async function openRowMenu({ page, t }: DevaimSession, rowName: string, itemLabel: string): Promise<void> {
  const row = page.locator('.tree-row', { has: page.getByText(rowName, { exact: true }) }).first();
  await row.hover();
  await row.getByRole('button', { name: t('Actions for {name}', { name: rowName }) }).click();
  await page.getByRole('menuitem', { name: t(itemLabel) }).click();
}

export function findSidebarProject({ page, t }: DevaimSession, title: string) {
  return page.getByRole('navigation', { name: t('Projects') }).getByRole('button', { name: new RegExp(`^${title}`) });
}

export function findSidebarFolderGroup({ page, t }: DevaimSession, name: string) {
  return page
    .getByRole('navigation', { name: t('Projects') })
    .locator('li.tree-item')
    .filter({ has: page.getByRole('button', { name: new RegExp(`^${name}`) }) });
}

export function findSidebarFolder({ page, t }: DevaimSession, name: string) {
  return page.getByRole('navigation', { name: t('Projects') }).getByRole('button', { name: new RegExp(`^${name}`) });
}
