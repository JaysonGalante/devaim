import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import type { FileEdit } from '#shared/contract';
import { openTab, settle } from '#test-support/agent-tab.ts';
import { generateAgentStep, generateFileEdit, generateToolCall } from '#test-support/generators/conversation.ts';
import { listAxeViolations } from '#test-support/render-component.ts';

const WORKTREE = '/worktrees/project';
const OTHER_WORKTREE = '/worktrees/other';
const PROJECT = { worktreePath: WORKTREE, branches: [{ branch: 'other', worktreePath: OTHER_WORKTREE, repositoryId: 'repo-1' }] };
const CHANGED = generateFileEdit({
  path: `${WORKTREE}/src/count.ts`,
  diff: '@@ -1,2 +1,2 @@\n-const sent = 1;\n+const sent = 2;\n const accepted = 2;\n',
});
const ADDED = generateFileEdit({
  kind: 'added',
  path: `${WORKTREE}/src/new.ts`,
  diff: '@@ -0,0 +1,2 @@\n+const total = 3;\n+const left = 4;\n',
  lines: { added: 2, removed: 0 },
});

const openEdits = (...edits: FileEdit[]) =>
  openTab({
    project: PROJECT,
    conversation: { entries: [generateAgentStep({ parts: [generateToolCall({ toolName: 'edit', status: 'done', edits })] })] },
  });

const findCard = (name: string) => screen.getByRole('region', { name });

describe('the files that the agent changed', () => {
  it('show what changed in them at once, with their path in the project', async () => {
    await openEdits(CHANGED);

    const card = within(findCard('Edited src/count.ts'));
    expect({
      counts: card.getByRole('img', { name: '1 line added, 1 line removed' }).textContent,
      lines: within(card.getByRole('table')).getAllByRole('row').length,
      isInCalls: screen.queryByText('Edited a file') !== null,
    }).toEqual({ counts: '+1−1', lines: 3, isInCalls: false });
  });

  it('are a line that unfolds when all their lines are new', async () => {
    await openEdits(ADDED);
    const isFolded = screen.queryByText('const total = 3;') === null;

    await userEvent.click(screen.getByText('Created'));
    await settle();

    expect({ isFolded, isShown: screen.queryByText('const total = 3;') !== null }).toEqual({ isFolded: true, isShown: true });
  });

  it('are a line alone when no line changed', async () => {
    await openEdits({ ...ADDED, diff: '', lines: { added: 0, removed: 0 } });

    const card = findCard('Created src/new.ts');
    expect({ tables: within(card).queryAllByRole('table').length, disclosures: card.querySelectorAll('details').length }).toEqual({
      tables: 0,
      disclosures: 0,
    });
  });

  it('open in the Changes tab, but for those that it never lists', async () => {
    const paths = [CHANGED.path, `${OTHER_WORKTREE}/src/count.ts`, `${WORKTREE}/.devaim/investigation.md`, '/home/me/.zshrc'];
    const { onOpenInChanges } = await openEdits(...paths.map((path) => ({ ...CHANGED, path })));
    const links = screen.getAllByRole('button', { name: /^Open in Changes/ });

    for (const link of links) await userEvent.click(link);

    expect({ names: links.map((link) => link.getAttribute('aria-label')), opened: onOpenInChanges.mock.calls.flat() }).toEqual({
      names: ['Open in Changes: src/count.ts', 'Open in Changes: other/src/count.ts'],
      opened: [
        { worktreePath: WORKTREE, path: 'src/count.ts' },
        { worktreePath: OTHER_WORKTREE, path: 'src/count.ts' },
      ],
    });
  });

  it('stay among the calls while the tool runs, and when it fails', async () => {
    const step = generateAgentStep({ parts: [generateToolCall({ id: 'call-edit', toolName: 'edit', status: 'running' })] });
    const { tell } = await openTab({ project: PROJECT, conversation: { entries: [step], isWorking: true } });
    const whileRunning = [screen.queryByText('Edited a file') !== null, screen.queryByText('Running') !== null];

    await tell({ kind: 'tool-call-changed', stepId: step.id, toolCallId: 'call-edit', changes: { status: 'done', edits: [CHANGED] } });

    expect({ whileRunning, isCall: screen.queryByText('Edited a file') !== null, card: findCard('Edited src/count.ts').tagName }).toEqual({
      whileRunning: [true, true],
      isCall: false,
      card: 'SECTION',
    });
  });

  it('have no accessibility violations', async () => {
    const { host } = await openEdits(CHANGED, ADDED, { ...ADDED, kind: 'overwritten', path: `${WORKTREE}/src/old.ts` });

    expect(await listAxeViolations(host)).toEqual([]);
  });
});
