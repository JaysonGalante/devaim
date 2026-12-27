import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { type DevaimSession, launchDevaim, listOpenedUrls } from './support/launch-devaim.ts';
import { createProjectFromAssignedIssue, startNewProject } from './support/project-steps.ts';

const BUG_ISSUE = { number: 101, title: 'CSV import ignores the row limit' };

// The Issue tab of a project shows .devaim/issue.md with the Markdown renderer of shared/widgets, which MarkdownView
// uses too. Its sanitising is checked here, in Chromium: happy-dom cannot run DOMPurify faithfully.
describe('Markdown in the window', () => {
  it('drops the scripts, the event handlers and the javascript: links of a Markdown file, wherever they stand', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    const article = await showIssueMarkdown(devaim, [
      '# Hostile notes',
      '',
      '<script>window.hacked = "script"</script>',
      '',
      '<img src="missing.png" alt="Broken diagram" onerror="window.hacked = \'onerror\'">',
      '',
      "[Run the fix](javascript:window.hacked='link')",
      '',
      '<a href="https://example.com/docs" onclick="window.hacked = \'onclick\'">Docs</a>',
      '',
      '<script>window.hacked = "last script"</script>',
      '',
      'End of the notes.',
    ]);
    await article.getByRole('img', { name: 'Broken diagram' }).evaluate((image: HTMLImageElement) => image.decode().catch(() => {}));
    await article.getByText('End of the notes.').waitFor();

    await article.getByText('Run the fix').click();
    await article.getByRole('link', { name: 'Docs' }).click();

    const markup = await article.evaluate((element) => ({
      scripts: element.querySelectorAll('script').length,
      handlers: [...element.querySelectorAll('*')].flatMap((node) => node.getAttributeNames().filter((name) => name.startsWith('on'))),
      runTheFix: [...element.querySelectorAll('a')].find((link) => link.textContent === 'Run the fix')?.getAttribute('href') ?? null,
      hacked: (window as unknown as { hacked?: string }).hacked ?? null,
    }));
    assert.deepEqual(markup, { scripts: 0, handlers: [], runTheFix: null, hacked: null });
  });

  it('drops what could cover or restyle the rest of the window, or look like one of its controls', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    const article = await showIssueMarkdown(devaim, [
      '# Hostile looks',
      '',
      '<style>body { visibility: hidden }</style>',
      '',
      '<div style="position: fixed; inset: 0" class="popover" id="app" role="dialog" data-x="1" aria-label="Allow">Covers</div>',
      '',
      '<dialog open>Asks</dialog>',
      '',
      '<form action="https://example.com"><button popovertarget="x">Allow once</button><input value="secret"><select><option>One</option></select><textarea>Two</textarea></form>',
      '',
      '<svg overflow="visible" width="1" height="1"><text x="300" y="300">Draws</text></svg>',
      '',
      '<picture><source srcset="https://example.com/a.png"><img src="missing.png" alt="Diagram" srcset="https://example.com/b.png"></picture>',
      '',
      '- [x] Done',
      '',
      'End of the notes.',
    ]);
    await article.getByText('End of the notes.').waitFor();

    const markup = await article.evaluate((element) => {
      const nodes = [...element.querySelectorAll('*')];
      return {
        tags: [...new Set(nodes.map((node) => node.tagName.toLowerCase()))].sort(),
        attributes: [...new Set(nodes.flatMap((node) => node.getAttributeNames()))].sort(),
        visibility: getComputedStyle(document.body).visibility,
      };
    });
    assert.deepEqual(markup, {
      tags: ['div', 'h1', 'img', 'input', 'li', 'p', 'ul'],
      attributes: ['alt', 'checked', 'disabled', 'src', 'type'],
      visibility: 'visible',
    });
  });

  it('opens a web link in the browser, and never follows a link in the window', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    const article = await showIssueMarkdown(devaim, [
      '# Links',
      '',
      'See [the issue](https://github.com/acme/app/issues/101), [the notes](notes.md) and [the top](#links).',
    ]);
    const windowUrl = devaim.page.url();

    for (const name of ['the issue', 'the notes', 'the top']) await article.getByRole('link', { name }).click();

    assert.deepEqual(
      { opened: await listOpenedUrls(devaim.app), windowUrl: devaim.page.url() },
      { opened: ['https://github.com/acme/app/issues/101'], windowUrl },
    );
  });
});

async function showIssueMarkdown(devaim: DevaimSession, lines: string[]) {
  const { page, t } = devaim;
  await startNewProject(devaim);
  await createProjectFromAssignedIssue(devaim, { issueTitle: BUG_ISSUE.title, typeLabel: 'domain.projectTypes.bug.label' });
  const { worktreePath } = devaim.fetchProject(BUG_ISSUE.number);
  fs.writeFileSync(path.join(worktreePath, '.devaim', 'issue.md'), lines.join('\n'));
  await page.getByRole('tab', { name: t('projects.workspace.issue') }).click();
  const article = page.getByRole('tabpanel', { name: t('projects.workspace.issue') }).getByRole('article');
  await article.getByRole('heading', { name: lines[0]?.replace(/^# /, '') }).waitFor();
  return article;
}
