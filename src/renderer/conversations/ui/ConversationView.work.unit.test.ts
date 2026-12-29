import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConversationEntry, FileEdit, InvokeApi } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { openTab, settle } from '#test-support/agent-tab.ts';
import {
  generateAgentStep,
  generateAgentText,
  generateFileEdit,
  generatePermissionRequest,
  generateToolCall,
  generateUserMessage,
} from '#test-support/generators/conversation.ts';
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

describe('a sub-agent', () => {
  const CALL = generateToolCall({
    toolName: 'subagent',
    status: 'done',
    input: { description: 'Count the invitations', agent: 'explore' },
    output: 'The subagent is working in the background.',
    subAgentId: 'ses_2',
  });
  const ASKED = generateUserMessage({ text: 'Count them one by one.' });
  const ANSWERED = generateAgentStep({
    agentName: 'explore',
    parts: [generateToolCall({ toolName: 'read', status: 'done' }), generateAgentText({ text: 'There are **12**.' })],
  });

  const openSubAgent = ({
    entries = [ASKED, ANSWERED],
    readSubAgent = () => Promise.resolve(entries),
    isWorking = false,
  }: { entries?: ConversationEntry[]; readSubAgent?: InvokeApi['readSubAgent']; isWorking?: boolean } = {}) =>
    openTab({
      project: PROJECT,
      conversation: { entries: [generateAgentStep({ parts: [CALL] })], isWorking, workingSubAgentIds: isWorking ? ['ses_2'] : [] },
      calls: { readSubAgent },
    });
  const unfold = async () => {
    await userEvent.click(screen.getByText('Asked a sub-agent'));
    await settle();
  };
  const findWork = () => within(screen.getByRole('region', { name: 'Work of the sub-agent' }));

  afterEach(() => {
    vi.useRealTimers();
  });

  it('is a line that unfolds to what it was asked, did and answered, read only then', async () => {
    const { devaim, project } = await openSubAgent();
    const readsBefore = devaim.readSubAgent.mock.calls.length;

    await unfold();

    const work = findWork();
    expect({
      readsBefore,
      reads: devaim.readSubAgent.mock.calls,
      target: screen.queryByText('Count the invitations') !== null,
      asked: work.queryByText('Count them one by one.') !== null,
      did: work.queryByText('Read a file') !== null,
      answered: work.getByText('12').tagName,
      author: work.getByText('Sub-agent').tagName,
      isToolOutputShown: screen.queryByText(CALL.output) !== null,
    }).toEqual({
      readsBefore: 0,
      reads: [[project.id, 'ses_2']],
      target: true,
      asked: true,
      did: true,
      answered: 'STRONG',
      author: 'STRONG',
      isToolOutputShown: false,
    });
  });

  it('runs until it is done, although its call is done as it starts', async () => {
    const { tell } = await openSubAgent({ isWorking: true });
    const whileWorking = screen.queryByText('Running') !== null;

    await tell({ kind: 'sub-agents-changed', workingSubAgentIds: [] });

    expect({ whileWorking, after: screen.queryByText('Running') !== null }).toEqual({ whileWorking: true, after: false });
  });

  it('is followed while it works and the user looks at it, up to its answer', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const entries: ConversationEntry[] = [ASKED];
    const { devaim, tell } = await openSubAgent({ readSubAgent: () => Promise.resolve([...entries]), isWorking: true });
    await unfold();
    entries.push(generateAgentStep({ parts: [generateToolCall({ toolName: 'read', status: 'done' })] }));

    await vi.advanceTimersByTimeAsync(1100);
    const whileWorking = findWork().queryByText('Read a file') !== null;
    entries.push(generateAgentStep({ parts: [generateAgentText({ text: 'There are 12.' })] }));
    await tell({ kind: 'sub-agents-changed', workingSubAgentIds: [] });
    await vi.advanceTimersByTimeAsync(10);
    const answered = findWork().queryByText('There are 12.') !== null;
    const readsAtTheEnd = devaim.readSubAgent.mock.calls.length;
    await vi.advanceTimersByTimeAsync(5000);

    expect({ whileWorking, answered, readsAfter: devaim.readSubAgent.mock.calls.length - readsAtTheEnd }).toEqual({
      whileWorking: true,
      answered: true,
      readsAfter: 0,
    });
  });

  it('says why it stopped', async () => {
    await openSubAgent({
      entries: [
        ASKED,
        { kind: 'summary', id: 'summary-1' },
        { kind: 'stopped-run', id: 'run-1' },
        { kind: 'failed-run', id: 'run-2', reason: 'Quota exceeded' },
      ],
    });

    await unfold();

    const work = screen.getByRole('region', { name: 'Work of the sub-agent' }).textContent;
    expect(
      ['works from a summary', 'The sub-agent was stopped.', 'The sub-agent stopped on an error: Quota exceeded'].map((words) =>
        work.includes(words),
      ),
    ).toEqual([true, true, true]);
  });

  it('says why its work cannot be read', async () => {
    await openSubAgent({ readSubAgent: () => Promise.reject(new UserFacingError('errors.terminals.agentNotRunning')) });

    await unfold();

    expect(findWork().getByRole('alert').textContent).toContain('agent');
  });

  it('opens in the Changes tab the files that it changed', async () => {
    const edits = [CHANGED];
    const { onOpenInChanges } = await openSubAgent({
      entries: [ASKED, generateAgentStep({ parts: [generateToolCall({ toolName: 'edit', status: 'done', edits })] })],
    });
    await unfold();

    await userEvent.click(screen.getByRole('button', { name: 'Open in Changes: src/count.ts' }));

    expect(onOpenInChanges.mock.calls).toEqual([[{ worktreePath: WORKTREE, path: 'src/count.ts' }]]);
  });

  it('asks the user in the conversation, even while its line is folded', async () => {
    const { tell } = await openSubAgent({ isWorking: true });

    await tell({ kind: 'request-asked', request: generatePermissionRequest() });

    expect(screen.queryByRole('button', { name: 'Allow once' })).not.toBeNull();
  });

  it('has no accessibility violations', async () => {
    const { host } = await openSubAgent();
    await unfold();

    expect(await listAxeViolations(host)).toEqual([]);
  });
});

describe('a message that devaim wrote for the user', () => {
  const FIX = generateUserMessage({ text: 'Implement the fix (id 2).', request: { kind: 'fix', subject: 'Count the users' } });

  it('is a line that says what the user asked, and unfolds to the text that the agent reads', async () => {
    await openTab({ conversation: { entries: [FIX] } });
    const isFolded = screen.queryByText(FIX.text) === null;
    const line = screen.getByText('Implement this fix').closest('summary') as HTMLElement;

    await userEvent.click(line);
    await settle();

    expect({ isFolded, line: line.textContent.replaceAll(/\s+/g, ' ').trim(), isShown: screen.queryByText(FIX.text) !== null }).toEqual({
      isFolded: true,
      line: 'devaim sentImplement this fix· Count the users',
      isShown: true,
    });
  });

  it.each([
    { kind: 'start', label: 'Start on the brief' },
    { kind: 'comments', label: 'Your comments on the changes' },
    { kind: 'pull-request', label: 'Open the pull request' },
    { kind: 'another-pull-request', label: 'Open another pull request' },
  ] as const)('says what each button asks: $label', async ({ kind, label }) => {
    await openTab({ conversation: { entries: [generateUserMessage({ request: { kind, subject: null } })] } });

    expect(screen.getByText(label).closest('summary')?.textContent.trim()).toBe(`devaim sent${label}`);
  });

  it('can be taken back by what the user asked, while it waits', async () => {
    const { devaim, project } = await openTab({ conversation: { waitingMessages: [FIX], isWorking: true } });

    await userEvent.click(screen.getByRole('button', { name: 'Cancel the message: Implement this fix · Count the users' }));

    expect(devaim.takeBackMessage.mock.calls).toEqual([[project.id, FIX.id]]);
  });

  it('has no accessibility violations', async () => {
    const { host } = await openTab({ conversation: { entries: [FIX] } });

    expect(await listAxeViolations(host)).toEqual([]);
  });
});
