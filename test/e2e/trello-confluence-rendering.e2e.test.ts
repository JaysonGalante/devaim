import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { launchDevaim } from './support/launch-devaim.ts';
import { startNewProject } from './support/project-steps.ts';

const TRELLO_CARD_URL = 'https://trello.com/c/Rem1';
const SCREENSHOT = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAGCAIAAABxZ0isAAAAEUlEQVR4nGOwbvqGFTEMpAQAxA9RkQE5O6UAAAAASUVORK5CYII=',
  'base64',
);
const LONG_URL = `https://example.com/${'very-long-segment-without-breaks-'.repeat(8)}end`;

describe('Trello card and Confluence page rendering', () => {
  it('shows Trello card images, wraps long links, keeps wide tables in their scroll box, and refreshes updated media', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    const card = devaim.services.trelloCards.get('Rem1');
    assert.ok(card);
    card.desc = [
      `Reference link: ${LONG_URL}`,
      '',
      '| Col 1 | Col 2 | Col 3 | Col 4 | Col 5 | Col 6 | Col 7 | Col 8 |',
      '| --- | --- | --- | --- | --- | --- | --- | --- |',
      '| AlphaLongValue12345 | BetaLongValue12345 | GammaLongValue12345 | DeltaLongValue12345 | EpsilonLongValue12345 | ZetaLongValue12345 | EtaLongValue12345 | ThetaLongValue12345 |',
      '',
      '```txt',
      'const veryLongLineOfCode = "' + 'x'.repeat(240) + '";',
      '```',
    ].join('\n');
    card.attachments = [{ id: 'att-1', name: 'card-shot.png', mimeType: 'image/png', content: SCREENSHOT }];

    await startNewProject(devaim);
    const dialog = devaim.page.getByRole('dialog');
    await dialog.getByLabel('GitHub issue or Trello card').fill(TRELLO_CARD_URL);
    await dialog.getByRole('button', { name: 'Fetch' }).click();
    await dialog.getByRole('heading', { name: card.name }).waitFor();
    await dialog.getByText('Feature implementation', { exact: true }).click();
    await dialog.getByRole('button', { name: 'Create project' }).click();
    await dialog.waitFor({ state: 'detached' });

    await devaim.page.getByRole('tab', { name: 'Issue' }).click();
    const article = devaim.page.getByRole('tabpanel', { name: 'Issue' }).getByRole('article');
    const image = article.getByRole('img', { name: 'card-shot.png' });
    await image.waitFor();
    const imageWidth = await image.evaluate(async (img: HTMLImageElement) => (await img.decode(), img.naturalWidth));
    assert.equal(imageWidth, 8);

    const layout = await article.evaluate((element) => {
      const page = element.parentElement as HTMLElement;
      const tableBox = element.querySelector('table')?.parentElement as HTMLElement | null;
      const codeBox = element.querySelector('pre') as HTMLElement | null;
      return {
        pageOverflows: page.scrollWidth > page.clientWidth + 1,
        hasTableBox: tableBox !== null && tableBox !== element,
        tableScrollsInternally: tableBox !== null && tableBox.scrollWidth > tableBox.clientWidth,
        codeScrollsInternally: codeBox !== null && codeBox.scrollWidth > codeBox.clientWidth,
      };
    });
    assert.deepEqual(layout, {
      pageOverflows: false,
      hasTableBox: true,
      tableScrollsInternally: true,
      codeScrollsInternally: true,
    });

    card.attachments = [{ id: 'att-2', name: 'refreshed-shot.png', mimeType: 'image/png', content: SCREENSHOT }];
    await devaim.page.getByRole('button', { name: devaim.t('projects.workspace.refreshIssue') }).click();
    const refreshedImage = article.getByRole('img', { name: 'refreshed-shot.png' });
    await refreshedImage.waitFor();
    const refreshedWidth = await refreshedImage.evaluate(async (img: HTMLImageElement) => (await img.decode(), img.naturalWidth));
    assert.equal(refreshedWidth, 8);
  });

  it('shows Confluence page images and tables without overflowing the reader panel', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    devaim.services.confluencePages.set('100', {
      title: 'Spec: weekly reminders',
      version: 3,
      storage: [
        '<h2>Overview</h2>',
        `<p>See <a href="${LONG_URL}">${LONG_URL}</a></p>`,
        '<p><ac:image ac:alt="Reminder diagram"><ri:attachment ri:filename="diagram.png" /></ac:image></p>',
        '<table data-layout="default">',
        '  <colgroup><col style="width: 180px" /><col style="width: 180px" /><col style="width: 180px" /><col style="width: 180px" /><col style="width: 180px" /><col style="width: 180px" /></colgroup>',
        '  <tbody>',
        '    <tr><th><p>Role</p></th><th><p>Permission</p></th><th><p>Scope</p></th><th><p>Frequency</p></th><th><p>Channel</p></th><th><p>Notes</p></th></tr>',
        '    <tr><td><p>Team lead</p></td><td><p>Send</p><p>Follow up</p></td><td><p>DirectReportsOnly</p></td><td><p>DailyDigestLimit</p></td><td><p>EmailAndInApp</p></td><td><p>RespectsQuietHours</p></td></tr>',
        '  </tbody>',
        '</table>',
      ].join('\n'),
      children: ['101'],
      attachments: [{ id: 'c-att-1', title: 'diagram.png', mediaType: 'image/png', content: SCREENSHOT }],
    });

    await startNewProject(devaim);
    const dialog = devaim.page.getByRole('dialog');
    await dialog.getByLabel('GitHub issue or Trello card').fill(TRELLO_CARD_URL);
    await dialog.getByRole('button', { name: 'Fetch' }).click();
    await dialog.getByRole('heading', { name: 'Weekly reminders by team lead' }).waitFor();
    await dialog.getByText('DRI project', { exact: true }).click();
    await dialog
      .getByLabel(devaim.t('projects.newProject.confluencePage'))
      .fill(`${devaim.services.confluenceUrl}/wiki/spaces/P/pages/100/Spec`);
    await dialog.getByRole('button', { name: 'Create project' }).click();
    await dialog.waitFor({ state: 'detached' });

    const reader = devaim.page.getByRole('tabpanel', { name: 'Dashboard' }).getByRole('article');
    const image = reader.getByRole('img', { name: 'Reminder diagram' });
    await image.waitFor();
    const imageWidth = await image.evaluate(async (img: HTMLImageElement) => (await img.decode(), img.naturalWidth));
    assert.equal(imageWidth, 8);

    await reader.getByRole('columnheader', { name: 'Permission' }).waitFor();
    const layout = await reader.evaluate((element) => {
      const container = element.parentElement as HTMLElement;
      const tableBox = element.querySelector('table')?.parentElement as HTMLElement | null;
      return {
        containerOverflows: container.scrollWidth > container.clientWidth + 1,
        tableRendered: element.querySelectorAll('table tbody tr').length === 1,
        tableScrollsInternally: tableBox !== null && tableBox.scrollWidth > tableBox.clientWidth,
      };
    });
    assert.deepEqual(layout, {
      containerOverflows: false,
      tableRendered: true,
      tableScrollsInternally: true,
    });
  });
});
