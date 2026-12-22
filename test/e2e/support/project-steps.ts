import type { Locator } from 'playwright';
import type { MessageKey } from '#shared/i18n/text.ts';
import type { DevaimSession } from './launch-devaim.ts';

export async function createProjectFromAssignedIssue(
  { page, t }: DevaimSession,
  {
    issueTitle,
    typeLabel,
    folderName,
    confluencePageUrl,
  }: { issueTitle: string; typeLabel: MessageKey; folderName?: string; confluencePageUrl?: string },
): Promise<void> {
  const dialog = page.getByRole('dialog');
  await dialog
    .getByRole('button', { name: new RegExp(`^${issueTitle}`) })
    .first()
    .click();
  await dialog.getByRole('heading', { name: issueTitle }).waitFor();
  await dialog.getByText(t(typeLabel), { exact: true }).click();
  if (confluencePageUrl) await dialog.getByLabel(t('projects.newProject.confluencePage')).fill(confluencePageUrl);
  if (folderName) await dialog.getByLabel(t('common.folder')).selectOption({ label: folderName });
  await dialog.getByRole('button', { name: t('projects.newProject.create') }).click();
  await page.getByRole('dialog', { name: t('common.newProject'), includeHidden: true }).waitFor({ state: 'detached' });
}

export async function createProjectFromTitle({ page, t }: DevaimSession, { title }: { title: string }): Promise<void> {
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(t('projects.newProject.titleOnly')).check();
  await dialog.getByLabel(t('projects.newProject.projectTitle'), { exact: true }).fill(title);
  await dialog.getByRole('button', { name: t('projects.newProject.create') }).click();
  await page.getByRole('dialog', { name: t('common.newProject'), includeHidden: true }).waitFor({ state: 'detached' });
}

export async function startNewProject({ page, t }: DevaimSession): Promise<void> {
  await page
    .getByRole('button', { name: t('common.newProject') })
    .first()
    .click();
}

export async function startAgentAndHangupProofShell(devaim: DevaimSession): Promise<void> {
  const shellRows = await startAgentAndShell(devaim);
  await devaim.page.keyboard.type("trap '' HUP; printf 'hangup %s\\n' ignored; sleep 60");
  await devaim.page.keyboard.press('Enter');
  await shellRows.getByText(/^hangup ignored\s*$/).waitFor();
}

export async function startAgentAndShell(devaim: DevaimSession): Promise<Locator> {
  const { page } = devaim;
  await startNewProject(devaim);
  await createProjectFromAssignedIssue(devaim, {
    issueTitle: 'Bulk archive of board cards',
    typeLabel: 'domain.projectTypes.feature.label',
  });
  await page.getByRole('tabpanel', { name: 'Agent' }).getByText('Looking at the code paths that send the invitations…').waitFor();
  await page.getByRole('tab', { name: 'Shell' }).click();
  const shellOutput = page.getByRole('tabpanel', { name: 'Shell' }).getByRole('region', { name: 'Terminal output' });
  await shellOutput.getByText(/\S/).filter({ visible: true }).first().waitFor();
  return shellOutput;
}

export async function createFolder(devaim: DevaimSession, { name, parentName }: { name: string; parentName?: string }): Promise<void> {
  const { page, t } = devaim;
  if (parentName) await openRowMenu(devaim, parentName, 'projects.sidebar.newSubfolder');
  else await page.getByRole('button', { name: t('projects.sidebar.newFolder') }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(t('common.name')).fill(name);
  await dialog.getByRole('button', { name: t('projects.folders.createFolder') }).click();
  await dialog.waitFor({ state: 'detached' });
}

export async function moveToFolder(devaim: DevaimSession, { rowName, folderName }: { rowName: string; folderName: string }): Promise<void> {
  const { page, t } = devaim;
  await openRowMenu(devaim, rowName, 'projects.sidebar.moveTo');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(t('common.folder')).selectOption({ label: folderName });
  await dialog.getByRole('button', { name: t('projects.folders.move') }).click();
  await dialog.waitFor({ state: 'detached' });
}

export async function openRowMenu({ page, t }: DevaimSession, rowName: string, itemLabel: MessageKey): Promise<void> {
  const actionsButton = page
    .getByRole('navigation', { name: t('projects.sidebar.projects') })
    .getByRole('button', { name: t('projects.sidebar.actionsLabel', { name: rowName }), exact: true });
  await actionsButton.hover();
  await actionsButton.click();
  await page.getByRole('menuitem', { name: t(itemLabel) }).click();
}

export function findSidebarProject({ page, t }: DevaimSession, title: string) {
  return page.getByRole('navigation', { name: t('projects.sidebar.projects') }).getByRole('button', { name: new RegExp(`^${title}`) });
}

export function findSidebarFolderGroup({ page, t }: DevaimSession, name: string) {
  return page
    .getByRole('navigation', { name: t('projects.sidebar.projects') })
    .getByRole('listitem')
    .filter({ has: page.getByRole('button', { name: new RegExp(`^${name}`) }) });
}

export function findSidebarFolder({ page, t }: DevaimSession, name: string) {
  return page.getByRole('navigation', { name: t('projects.sidebar.projects') }).getByRole('button', { name: new RegExp(`^${name}`) });
}
