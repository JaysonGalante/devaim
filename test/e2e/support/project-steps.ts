import type { Locator, Page } from 'playwright';
import type { MessageKey } from '#shared/i18n/text.ts';
import type { DevaimSession } from './launch-devaim.ts';

export async function createProjectFromAssignedIssue(
  devaim: DevaimSession,
  {
    issueTitle,
    typeLabel,
    folderName,
    confluencePageUrl,
  }: { issueTitle: string; typeLabel: MessageKey; folderName?: string; confluencePageUrl?: string },
): Promise<void> {
  const { page, t } = devaim;
  const dialog = page.getByRole('dialog');
  // A card of Trello can have the same title.
  await dialog.getByRole('option', { name: new RegExp(`^${issueTitle} .*#\\d+`) }).click();
  await chooseProjectType(devaim, { workTitle: issueTitle, typeLabel });
  if (confluencePageUrl) await dialog.getByLabel(t('projects.newProject.confluencePage')).fill(confluencePageUrl);
  if (folderName) {
    await dialog.getByRole('button', { name: new RegExp(`^${t('projects.newProject.more')}`) }).click();
    await dialog.getByLabel(t('common.folder')).selectOption({ label: folderName });
  }
  await confirmNewProject(devaim);
}

export async function createProjectFromTitle(devaim: DevaimSession, { title }: { title: string }): Promise<void> {
  await nameWork(devaim, title);
  await devaim.page.getByRole('dialog').getByRole('heading', { name: title }).waitFor();
  await confirmNewProject(devaim);
}

// Types what the project starts from, in the first step of the dialog: an address, a number or a title.
export async function nameWork({ page, t }: DevaimSession, value: string): Promise<void> {
  const field = page.getByRole('dialog').getByRole('combobox', { name: t('projects.newProject.workField') });
  await field.fill(value);
  await field.press('Enter');
}

// Waits for the second step of the dialog, which names the issue or the title, and picks a type.
export async function chooseProjectType(
  { page, t }: DevaimSession,
  { workTitle, typeLabel }: { workTitle: string; typeLabel: MessageKey },
): Promise<void> {
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('heading', { name: workTitle }).waitFor();
  await dialog.getByRole('radio', { name: t(typeLabel) }).check();
}

export async function confirmNewProject({ page, t }: DevaimSession): Promise<void> {
  await page
    .getByRole('dialog')
    .getByRole('button', { name: t('projects.newProject.create') })
    .click();
  await page.getByRole('dialog', { name: t('common.newProject'), includeHidden: true }).waitFor({ state: 'detached' });
}

export async function startNewProject({ page, t }: DevaimSession): Promise<void> {
  await page
    .getByRole('button', { name: t('common.newProject') })
    .first()
    .click();
}

// Opens the dialog of a new project, on an issue or a title, up to the list of its models, which it gives.
export async function openNewProjectModels(devaim: DevaimSession, workTitle = 'Look at the models'): Promise<Locator> {
  await startNewProject(devaim);
  const dialog = devaim.page.getByRole('dialog');
  await dialog.getByRole('option').nth(1).waitFor();
  await nameWork(devaim, workTitle);
  const agent = dialog.getByRole('button', { name: /^Agent/ });
  await agent.waitFor();
  // It opens by itself when the default model cannot run.
  if ((await agent.getAttribute('aria-expanded')) === 'false') await agent.click();
  return dialog.getByRole('combobox', { name: devaim.t('shared.modelPicker.model') });
}

// Opens the panel of the model and the effort of a project, in its header, and gives the list of its models. A press outside the
// panel closes it.
export async function openProjectModels(workspace: Locator): Promise<Locator> {
  await workspace.getByRole('button', { name: /^Agent: / }).click();
  return workspace.getByRole('combobox', { name: 'Model' });
}

// Waits until the agent of the project has started, and gives the tab of its conversation.
export async function waitForAgent(scope: Page | Locator): Promise<Locator> {
  const agent = scope.getByRole('tabpanel', { name: 'Agent' });
  await agent.getByText(/^Right on target: /).waitFor();
  return agent;
}

// Waits until the agent has answered, and rests.
export async function waitForRest(agent: Locator): Promise<void> {
  await agent.getByRole('region', { name: 'Work of the agent' }).getByRole('status').getByText('Done', { exact: true }).waitFor();
}

// Where the user writes to the agent.
export function findAgentMessage(scope: Page | Locator): Locator {
  return scope.getByRole('tabpanel', { name: 'Agent' }).getByRole('textbox', { name: 'Message the agent' });
}

export async function sendToAgent(scope: Page | Locator, message: string): Promise<void> {
  await findAgentMessage(scope).fill(message);
  await findAgentMessage(scope).press('Enter');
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
  await waitForAgent(page);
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
