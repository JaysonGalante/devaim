import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { modelsQuery } from '#renderer/agents/index.ts';
import type { Conversation, ConversationChange, InvokeApi, MessageDraft, Project } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import type { Language } from '#shared/i18n/languages.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import {
  generateAgentStep,
  generateAgentText,
  generateAgentThought,
  generateConversation,
  generatePermissionRequest,
  generateQuestionRequest,
  generateToolCall,
  generateUserMessage,
} from '#test-support/generators/conversation.ts';
import { generateIssue } from '#test-support/generators/issue.ts';
import { generateModelInfo, generateModelList } from '#test-support/generators/model-list.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { findShownIcon } from '#test-support/icons.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { ConversationView } from '../index.ts';

const MODELS = generateModelList({ models: ['a/one', 'a/two'].map((id) => generateModelInfo({ id, variants: [] })) });

// The Agent tab of a project whose agent answers its opening at once, unless a test says otherwise.
async function openTab({
  conversation = {},
  calls = {},
  project: changes = {},
  canStart = true,
  language = 'en',
}: {
  conversation?: Partial<Conversation>;
  calls?: Partial<InvokeApi>;
  project?: Partial<Project>;
  canStart?: boolean;
  language?: Language;
} = {}) {
  const project = generateProject({ status: 'ready', model: null, ...changes });
  let changeNumber = 1;
  const devaim = createFakeDevaim({
    openConversation: () => Promise.resolve({ conversation: generateConversation(conversation), changeNumber }),
    sendMessage: () => Promise.resolve(),
    stopAgent: () => Promise.resolve(),
    takeBackMessage: () => Promise.resolve(),
    answerPermission: () => Promise.resolve(),
    answerQuestions: () => Promise.resolve(),
    openExternal: () => Promise.resolve(),
    ...calls,
  });
  const app = createScreenApp({ devaim, language });
  app.data.queryClient.setQueryData(modelsQuery(devaim).queryKey, MODELS);
  const onStart = vi.fn();
  let props = { project, canStart, onStart };
  const { host, mounted } = await app.mountScreen(ConversationView, props);
  await settle();
  return {
    host,
    devaim,
    project,
    onStart,
    update: async (next: Partial<typeof props>) => {
      props = { ...props, ...next };
      mounted.update(props);
      await settle();
    },
    // What the main process tells of the conversation.
    tell: async (...told: ConversationChange[]) => {
      const numbered = told.map((change) => ({ changeNumber: (changeNumber += 1), change }));
      devaim.emit('conversationChanged', { projectId: project.id, changes: numbered });
      await settle();
    },
    unmount: async () => {
      mounted.unmount();
      await settle();
    },
    end: async () => {
      devaim.emit('conversationEnded', { projectId: project.id });
      await settle();
    },
  };
}

// Lets what was answered reach the screen.
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await nextTick();
}

const findField = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Message the agent' });
const findButton = (name: string) => screen.getByRole('button', { name });
const readStatus = () => screen.getByRole('status').textContent;
const listAlerts = () =>
  screen
    .queryAllByRole('alert')
    .map(({ textContent }) => textContent)
    .filter(Boolean);
const readRegion = () => screen.getByRole('region', { name: 'Conversation with the agent' });

describe('ConversationView', () => {
  describe('what was said', () => {
    it('shows each turn in its order: the messages of the user, and what the agent said, signed with what answered', async () => {
      const step = generateAgentStep({
        model: 'anthropic/claude-opus-5-5',
        variant: 'high',
        parts: [generateAgentText({ text: 'It is **wrong**.' })],
      });
      await openTab({ conversation: { entries: [generateUserMessage({ text: 'Fix the count.' }), step] } });

      const [message, turn] = within(readRegion()).getAllByRole('article');
      expect({
        message: [message?.getAttribute('aria-label'), message?.textContent],
        turn: turn?.getAttribute('aria-label'),
        bold: within(turn as HTMLElement).getByText('wrong').tagName,
      }).toEqual({ message: ['You', 'Fix the count.'], turn: 'build · claude-opus-5-5 · high', bold: 'STRONG' });
    });

    it.each([
      { issue: generateIssue({ source: 'github', number: 103, title: 'Archive boards' }), title: 'Right on target: #103' },
      { issue: generateIssue({ source: 'none', number: null, title: 'Archive boards' }), title: 'Right on target: Archive boards' },
    ])('opens on what the project is about, and on its branch: $title', async ({ issue, title }) => {
      await openTab({ project: { issue, branch: 'dev-103-archive' } });

      expect(screen.getByText(title).nextElementSibling?.textContent).toBe('The agent works in dev-103-archive');
    });

    it('follows the agent as it writes', async () => {
      const step = generateAgentStep();
      const text = generateAgentText({ text: 'The co' });
      const { tell } = await openTab();

      await tell({ kind: 'entry-added', entry: step }, { kind: 'part-added', stepId: step.id, part: text });
      const before = screen.queryByText('The co') !== null;
      await tell({ kind: 'text-added', stepId: step.id, partId: text.id, text: 'unt is wrong.' });

      expect({ before, after: screen.queryByText('The count is wrong.') !== null }).toEqual({ before: true, after: true });
    });

    it('folds a thought and the calls of tools to a line, which unfolds to what they hold', async () => {
      const calls = [
        generateToolCall({ status: 'done', input: { path: 'src/count.ts' }, output: 'const count = 1;' }),
        generateToolCall({ toolName: 'shell', status: 'failed', input: { command: 'npm test' }, output: 'exit 1' }),
      ];
      const thought = generateAgentThought({
        text: 'I compare both.',
        startedAt: '2026-12-27T10:00:00.000Z',
        endedAt: '2026-12-27T10:00:06.000Z',
      });
      await openTab({ conversation: { entries: [generateAgentStep({ parts: [thought, ...calls] })] } });
      const isFolded = ['I compare both.', 'src/count.ts', 'const count = 1;'].every((words) => screen.queryByText(words) === null);

      await userEvent.click(screen.getByText('Thought for 6 s'));
      await userEvent.click(screen.getByText('Read a file · Ran a command'));
      await settle();
      await userEvent.click(screen.getByText('src/count.ts'));
      await settle();

      expect({
        isFolded,
        thought: screen.queryByText('I compare both.') !== null,
        output: screen.queryByText('const count = 1;') !== null,
        failed: screen.getAllByText('Failed').length,
      }).toEqual({ isFolded: true, thought: true, output: true, failed: 2 });
    });

    it('says that a tool runs only while the agent works, as a call keeps its last status after a crash', async () => {
      const entries = [generateAgentStep({ parts: [generateToolCall({ status: 'running' })] })];
      const { tell } = await openTab({ conversation: { entries, isWorking: true } });
      const whileWorking = screen.queryByText('Running') !== null;

      await tell({ kind: 'work-changed', isWorking: false });

      expect({ whileWorking, after: screen.queryByText('Running') !== null }).toEqual({ whileWorking: true, after: false });
    });

    it('tells how a run ended, why an answer broke off, and where a summary took the place of the conversation', async () => {
      await openTab({
        conversation: {
          entries: [
            { kind: 'summary', id: 'summary-1' },
            generateAgentStep({ failure: 'The connection was lost.' }),
            { kind: 'stopped-run', id: 'run-1' },
            { kind: 'failed-run', id: 'run-2', reason: 'Quota exceeded' },
          ],
        },
      });

      const region = readRegion().textContent;
      expect(
        [
          'works from a summary',
          'The answer broke off: The connection was lost.',
          'You stopped the agent.',
          'an error: Quota exceeded',
        ].map((words) => region.includes(words)),
      ).toEqual([true, true, true, true]);
    });

    it('puts the headings of the agent under those of the window, and gives a link in place of an image', async () => {
      const parts = [generateAgentText({ text: '# Result\n\n![Chart](https://example.com/chart.png)' })];
      await openTab({ conversation: { entries: [generateAgentStep({ parts })] } });

      expect({
        heading: screen.getByRole('heading', { name: 'Result' }).tagName,
        image: screen.queryByRole('img'),
        link: screen.getByRole('link', { name: 'Chart (example.com)' }).getAttribute('href'),
      }).toEqual({ heading: 'H3', image: null, link: 'https://example.com/chart.png' });
    });

    it('leaves a line of a tool where it is once the user has reached it, open, as the next calls come', async () => {
      const [call, next] = [generateToolCall({ toolName: 'read', output: 'const count = 1;' }), generateToolCall({ toolName: 'read' })];
      const step = generateAgentStep({ parts: [call] });
      const { tell } = await openTab({ conversation: { entries: [step], isWorking: true } });
      const line = screen.getByText('Read a file').closest('summary') as HTMLElement;
      line.focus();
      await userEvent.click(line);
      await settle();

      await tell({ kind: 'part-added', stepId: step.id, part: next });
      await tell({ kind: 'part-added', stepId: step.id, part: generateToolCall({ toolName: 'read' }) });

      expect({
        output: screen.queryByText('const count = 1;') !== null,
        isFirstAlone: screen.getAllByText('Read a file').length === 1,
        areNextFolded: screen.queryByText('Read 2 files') !== null,
        focused: document.activeElement,
      }).toEqual({ output: true, isFirstAlone: true, areNextFolded: true, focused: line });
    });

    it('opens a link of the agent in the browser', async () => {
      const step = generateAgentStep({ parts: [generateAgentText({ text: 'See [the rules](https://example.com/rules).' })] });
      const { devaim } = await openTab({ conversation: { entries: [step] } });

      await userEvent.click(screen.getByRole('link', { name: 'the rules' }));

      expect(devaim.openExternal.mock.calls).toEqual([['https://example.com/rules']]);
    });
  });

  describe('the message', () => {
    it('goes once with Enter, and leaves the field once the agent has it', async () => {
      const { call: sendMessage, answers } = answerWhenTold<[string, MessageDraft], undefined>();
      const { devaim, project } = await openTab({ calls: { sendMessage } });

      await userEvent.type(findField(), 'Fix the count.{Shift>}{Enter}{/Shift}Then test it.{Enter}{Enter}');
      await settle();
      const whileSending = findField().value;
      answers[0]?.resolve(undefined);
      await settle();

      expect({ whileSending, sent: devaim.sendMessage.mock.calls, after: findField().value }).toEqual({
        whileSending: 'Fix the count.\nThen test it.',
        sent: [[project.id, { text: 'Fix the count.\nThen test it.', files: [] }]],
        after: '',
      });
    });

    it('stays in the field, with the reason, when it cannot be sent', async () => {
      await openTab({ calls: { sendMessage: () => Promise.reject(new Error('OpenCode is gone')) } });

      await userEvent.type(findField(), 'Fix the count.{Enter}');
      await settle();

      expect({ field: findField().value, alerts: listAlerts() }).toEqual({ field: 'Fix the count.', alerts: ['OpenCode is gone'] });
    });

    it('can be sent again after a failure, whose reason goes, or is said again in the same words', async () => {
      const { call: sendMessage, answers } = answerWhenTold<[string, MessageDraft], undefined>();
      const { devaim } = await openTab({ calls: { sendMessage } });
      const failSending = async (index: number) => {
        await userEvent.type(findField(), index === 0 ? 'Go on.{Enter}' : '{Enter}');
        await settle();
        const whileSending = listAlerts();
        answers[index]?.reject(new Error('OpenCode is gone'));
        await settle();
        return { whileSending, alert: screen.getByText('OpenCode is gone').closest('[role="alert"]') };
      };

      const [first, second] = [await failSending(0), await failSending(1)];

      expect({
        calls: devaim.sendMessage.mock.calls.length,
        whileSending: [first.whileSending, second.whileSending],
        isSaidAgain: second.alert !== first.alert,
      }).toEqual({ calls: 2, whileSending: [[], []], isSaidAgain: true });
    });

    it('keeps what the user writes while an earlier message is on its way', async () => {
      const { call: sendMessage, answers } = answerWhenTold<[string, MessageDraft], undefined>();
      await openTab({ calls: { sendMessage } });
      await userEvent.type(findField(), 'One{Enter}');
      await settle();

      await userEvent.type(findField(), ' and two');
      answers[0]?.resolve(undefined);
      await settle();

      expect(findField().value).toBe('One and two');
    });

    it('is not sent while it is blank, nor by the Enter that ends a composition', async () => {
      const { devaim } = await openTab();

      await userEvent.type(findField(), '  {Enter}');
      findField().value = 'é';
      findField().dispatchEvent(new InputEvent('input', { bubbles: true }));
      await settle();
      findField().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, isComposing: true }));
      await settle();

      expect(devaim.sendMessage).not.toHaveBeenCalled();
    });

    it('goes once the agent has started, when the user sends it before', async () => {
      const { call: openConversation, answers } = answerWhenTold<[string], { conversation: Conversation; changeNumber: number }>();
      const { devaim, project } = await openTab({ calls: { openConversation } });

      await userEvent.type(findField(), 'Go on.{Enter}');
      await settle();
      const whileStarting = devaim.sendMessage.mock.calls.length;
      answers[0]?.resolve({ conversation: generateConversation(), changeNumber: 1 });
      await settle();

      expect({ whileStarting, starts: answers.length, sent: devaim.sendMessage.mock.calls, field: findField().value }).toEqual({
        whileStarting: 0,
        starts: 1,
        sent: [[project.id, { text: 'Go on.', files: [] }]],
        field: '',
      });
    });

    it.each([
      { what: 'held, such as on the button that gave it the keyboard back', keys: { repeat: true } },
      { what: 'pressed with Ctrl', keys: { ctrlKey: true } },
      { what: 'pressed with Alt', keys: { altKey: true } },
      { what: 'pressed with Meta', keys: { metaKey: true } },
    ])('does not go with an Enter $what', async ({ keys }) => {
      const { devaim } = await openTab();
      await userEvent.type(findField(), 'Not finished');

      findField().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...keys }));
      await settle();

      expect({ sent: devaim.sendMessage.mock.calls, field: findField().value }).toEqual({ sent: [], field: 'Not finished' });
    });

    it('waits under the conversation until the agent reads it, and the user can take it back', async () => {
      const message = generateUserMessage({ text: 'Do this too.' });
      const { devaim, project, tell } = await openTab({ conversation: { isWorking: true } });
      await tell({ kind: 'message-sent', message });
      const isWaiting = screen.queryByText('Waiting: the agent reads it at its next step.') !== null;

      await userEvent.click(findButton('Cancel the message: Do this too.'));
      await tell({ kind: 'message-taken-back', messageId: message.id });

      expect({ isWaiting, calls: devaim.takeBackMessage.mock.calls, isStillThere: screen.queryByText('Do this too.') !== null }).toEqual({
        isWaiting: true,
        calls: [[project.id, message.id]],
        isStillThere: false,
      });
    });
  });

  describe('Stop', () => {
    it('shows only while the agent works, and gives the keyboard back to the message', async () => {
      const { devaim, project, tell } = await openTab({ conversation: { isWorking: true } });

      await userEvent.click(findButton('Stop'));
      await tell({ kind: 'work-changed', isWorking: false });

      expect({
        calls: devaim.stopAgent.mock.calls,
        button: screen.queryByRole('button', { name: 'Stop' }),
        focused: document.activeElement,
      }).toEqual({ calls: [[project.id]], button: null, focused: findField() });
    });

    it('is also Escape in the message, while the agent works, and stops it once', async () => {
      const { call: stopAgent } = answerWhenTold<[string], undefined>();
      const { devaim, tell } = await openTab({ calls: { stopAgent } });

      await userEvent.type(findField(), 'x{Escape}');
      const whileResting = devaim.stopAgent.mock.calls.length;
      await tell({ kind: 'work-changed', isWorking: true });
      await userEvent.type(findField(), '{Escape}{Escape}');

      expect({ whileResting, whileWorking: devaim.stopAgent.mock.calls.length, field: findField().value }).toEqual({
        whileResting: 0,
        whileWorking: 1,
        field: 'x',
      });
    });

    it('can be pressed again when the agent did not stop', async () => {
      const { devaim } = await openTab({
        conversation: { isWorking: true },
        calls: { stopAgent: () => Promise.reject(new UserFacingError('errors.agents.notStopped')) },
      });

      await userEvent.click(findButton('Stop'));
      await settle();
      await userEvent.click(findButton('Stop'));

      expect(devaim.stopAgent).toHaveBeenCalledTimes(2);
    });
  });

  describe('a permission', () => {
    const request = generatePermissionRequest({
      resources: ['npm test', 'tee log'],
      input: { command: 'npm test | tee log' },
      allowedForAlways: ['npm test *'],
    });

    it('never takes the keyboard: an Enter typed in the message sends it, and allows nothing', async () => {
      const { devaim, tell } = await openTab({ conversation: { isWorking: true } });
      await userEvent.type(findField(), 'Do this too.');

      await tell({ kind: 'request-asked', request });
      await userEvent.keyboard('{Enter}');
      await settle();

      expect({ sent: devaim.sendMessage.mock.calls.length, answers: devaim.answerPermission.mock.calls }).toEqual({ sent: 1, answers: [] });
    });

    it.each([
      { button: 'Allow once', answer: { kind: 'once' } },
      { button: 'Always allow', answer: { kind: 'always' } },
      { button: 'Deny', answer: { kind: 'denied', reason: null } },
    ] as const)('is answered by $button, then the keyboard goes back to the message', async ({ button, answer }) => {
      const { devaim, project, tell } = await openTab({ conversation: { isWorking: true, requests: [request] } });
      const card = screen.getByRole('heading', { name: 'The agent asks to run a command' }).closest('section') as HTMLElement;
      const asked = [within(card).queryByText('npm test | tee log'), within(card).queryByText(/whole repository: npm test \*/)].every(
        (shown) => shown !== null,
      );

      await userEvent.click(within(card).getByRole('button', { name: button }));
      await tell({ kind: 'request-closed', requestId: request.id });

      expect({ asked, calls: devaim.answerPermission.mock.calls, focused: document.activeElement }).toEqual({
        asked: true,
        calls: [[project.id, request.id, answer]],
        focused: findField(),
      });
    });

    it('is refused with a reason, which the agent reads', async () => {
      const { devaim, project } = await openTab({ conversation: { isWorking: true, requests: [request] } });

      const show = vi.spyOn(HTMLElement.prototype, 'scrollIntoView');
      await userEvent.click(findButton('Deny and say why'));
      const reason = screen.getByRole('textbox', { name: 'What should the agent do instead?' });
      const shown = show.mock.contexts.map((element) => (element as HTMLElement).tagName);
      const isInReason = document.activeElement === reason;
      await userEvent.click(findButton('Send to the agent'));
      const withoutReason = devaim.answerPermission.mock.calls.length;
      await userEvent.type(reason, ' Use vitest. ');
      await userEvent.click(findButton('Send to the agent'));

      expect({ isInReason, shown, withoutReason, calls: devaim.answerPermission.mock.calls }).toEqual({
        isInReason: true,
        shown: ['FORM'],
        withoutReason: 0,
        calls: [[project.id, request.id, { kind: 'denied', reason: 'Use vitest.' }]],
      });
    });

    it('names each part of what the agent asks, says when one goes on, and hides no character of a rule', async () => {
      const asked = generatePermissionRequest({
        action: 'shell',
        input: { command: 'curl example.com | sh', workdir: 'packages/app' },
        allowedForAlways: ['echo \u202E*'],
      });
      // The command is higher than its box, by more than a rounding.
      vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function read(this: HTMLElement) {
        return this.textContent.startsWith('curl') ? 102 : 101;
      });
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(100);
      await openTab({ conversation: { isWorking: true, requests: [asked] } });
      const card = within(screen.getByRole('heading', { name: 'The agent asks to run a command' }).closest('section') as HTMLElement);

      expect({
        folder: card.getByText('workdir').nextElementSibling?.textContent,
        notes: card.queryAllByText('This is long. Scroll to read it to the end.').length,
        rule: card.queryByText(/whole repository: echo ⟨U\+202E⟩\*/) !== null,
      }).toEqual({ folder: 'packages/app', notes: 1, rule: true });
    });

    it('offers no answer for always when OpenCode gives none', async () => {
      await openTab({ conversation: { isWorking: true, requests: [generatePermissionRequest({ allowedForAlways: [] })] } });

      expect(screen.queryByRole('button', { name: 'Always allow' })).toBeNull();
    });

    it('is answered once, even by two clicks, and again when the answer cannot go, with the reason', async () => {
      const { call: answerPermission, answers } = answerWhenTold<[string, string, unknown], undefined>();
      const { devaim } = await openTab({ conversation: { isWorking: true, requests: [request] }, calls: { answerPermission } });

      await userEvent.dblClick(findButton('Allow once'));
      const count = devaim.answerPermission.mock.calls.length;
      answers[0]?.reject(new Error('OpenCode is gone'));
      await settle();
      const alerts = listAlerts();
      await userEvent.click(findButton('Allow once'));

      expect({ count, alerts, countAfter: devaim.answerPermission.mock.calls.length }).toEqual({
        count: 1,
        alerts: ['OpenCode is gone'],
        countAfter: 2,
      });
    });

    it('sends no message with an Enter pressed twice on it, until the user writes', async () => {
      const { devaim, project, tell } = await openTab({ conversation: { isWorking: true, requests: [request] } });
      await userEvent.type(findField(), 'Not finished');
      findButton('Allow once').focus();

      await userEvent.keyboard('{Enter}');
      await tell({ kind: 'request-closed', requestId: request.id });
      const isInMessage = document.activeElement === findField();
      await userEvent.keyboard('{Enter}');
      await settle();
      const sentAtOnce = devaim.sendMessage.mock.calls.length;
      await userEvent.keyboard('.{Enter}');
      await settle();

      expect({ isInMessage, answers: devaim.answerPermission.mock.calls.length, sentAtOnce, sent: devaim.sendMessage.mock.calls }).toEqual({
        isInMessage: true,
        answers: 1,
        sentAtOnce: 0,
        sent: [[project.id, { text: 'Not finished.', files: [] }]],
      });
    });

    it('says again that the agent waits, for each one', async () => {
      const next = generatePermissionRequest();
      const { tell } = await openTab({ conversation: { isWorking: true, requests: [request, next] } });
      const readWords = () => screen.getByRole('status').firstElementChild ?? screen.getByRole('status').firstChild;
      const first = readWords();

      await tell({ kind: 'request-closed', requestId: request.id });

      expect({ status: readStatus(), isSaidAgain: readWords() !== first }).toEqual({
        status: 'The agent waits for you.',
        isSaidAgain: true,
      });
    });

    it('leaves a moment before the next one can be answered, as it takes the place of the last one', async () => {
      const next = generatePermissionRequest();
      const { devaim, tell } = await openTab({ conversation: { isWorking: true, requests: [request, next] } });
      const click = () => userEvent.click(screen.getAllByRole('button', { name: 'Allow once' })[0] as HTMLElement);

      await click();
      await tell({ kind: 'request-closed', requestId: request.id });
      await click();
      const atOnce = devaim.answerPermission.mock.calls.length;
      await new Promise((resolve) => setTimeout(resolve, 550));
      await click();

      expect({ atOnce, later: devaim.answerPermission.mock.calls.map(([, requestId]) => requestId) }).toEqual({
        atOnce: 1,
        later: [request.id, next.id],
      });
    });

    it('waits, with those of the sub-agents, while the answer to another one is on its way', async () => {
      const { call: answerPermission } = answerWhenTold<[string, string, unknown], undefined>();
      await openTab({ conversation: { isWorking: true, requests: [request, generatePermissionRequest()] }, calls: { answerPermission } });

      await userEvent.click(screen.getAllByRole('button', { name: 'Allow once' })[0] as HTMLElement);

      const buttons = screen.getAllByRole('button', { name: 'Allow once' });
      expect(buttons.map((button) => button.getAttribute('aria-disabled'))).toEqual(['true', 'true']);
    });
  });

  describe('a question', () => {
    const request = generateQuestionRequest();
    const [question] = request.questions;

    it('is answered by an option', async () => {
      const { devaim, project } = await openTab({ conversation: { isWorking: true, requests: [request] } });
      const answer = findButton('Answer');
      const beforeChoice = answer.getAttribute('aria-disabled');

      await userEvent.click(screen.getByRole('radio', { name: 'Accepted' }));
      await userEvent.click(answer);

      expect({ beforeChoice, calls: devaim.answerQuestions.mock.calls }).toEqual({
        beforeChoice: 'true',
        calls: [[project.id, request.id, { q0: ['Accepted'] }]],
      });
    });

    it('is answered in the words of the user', async () => {
      const { devaim, project } = await openTab({ conversation: { isWorking: true, requests: [request] } });

      const show = vi.spyOn(HTMLElement.prototype, 'scrollIntoView');
      await userEvent.click(screen.getByRole('radio', { name: 'Another answer' }));
      const field = screen.getByRole('textbox', { name: 'Your answer' });
      const isShown = show.mock.contexts.some((element) => (element as HTMLElement).contains(field));
      await userEvent.type(field, 'Both of them');
      await userEvent.click(findButton('Answer'));

      expect({ isShown, calls: devaim.answerQuestions.mock.calls }).toEqual({
        isShown: true,
        calls: [[project.id, request.id, { q0: ['Both of them'] }]],
      });
    });

    it('takes several answers when the agent says so', async () => {
      const several = generateQuestionRequest({ questions: question ? [{ ...question, canChooseSeveral: true }] : [] });
      const { devaim } = await openTab({ conversation: { isWorking: true, requests: [several] } });

      await userEvent.click(screen.getByRole('checkbox', { name: 'Accepted' }));
      await userEvent.click(screen.getByRole('checkbox', { name: 'Sent' }));
      await userEvent.click(findButton('Answer'));

      expect(devaim.answerQuestions.mock.calls[0]?.[2]).toEqual({ q0: ['Sent', 'Accepted'] });
    });

    it('takes words only when it has no option', async () => {
      const open = generateQuestionRequest({ questions: question ? [{ ...question, text: 'Which name?', options: [] }] : [] });
      const { devaim } = await openTab({ conversation: { isWorking: true, requests: [open] } });

      await userEvent.type(screen.getByRole('textbox', { name: 'Which name?' }), 'count');
      await userEvent.click(findButton('Answer'));

      expect(devaim.answerQuestions.mock.calls[0]?.[2]).toEqual({ q0: ['count'] });
    });

    it('can be dismissed', async () => {
      const { devaim, project } = await openTab({ conversation: { isWorking: true, requests: [request] } });

      await userEvent.click(findButton('Dismiss'));

      expect(devaim.answerQuestions.mock.calls).toEqual([[project.id, request.id, null]]);
    });
  });

  describe('the state of the agent', () => {
    it('is told at each step, with the mark at work while it works', async () => {
      const { call: openConversation, answers } = answerWhenTold<[string], { conversation: Conversation; changeNumber: number }>();
      const { tell, end } = await openTab({ calls: { openConversation } });
      const readState = () => [readStatus(), document.querySelector('.mark-arc') !== null];
      const told = [readState()];
      answers[0]?.resolve({ conversation: generateConversation(), changeNumber: 1 });
      await settle();
      told.push(readState());
      const request = generatePermissionRequest();
      const step = generateAgentStep({ parts: [generateAgentText()] });

      for (const change of [
        { kind: 'work-changed', isWorking: true },
        { kind: 'request-asked', request },
        { kind: 'request-closed', requestId: request.id },
        { kind: 'entry-added', entry: step },
        { kind: 'work-changed', isWorking: false },
      ] satisfies ConversationChange[]) {
        await tell(change);
        told.push(readState());
      }
      await end();
      told.push(readState());

      expect(told).toEqual([
        ['The agent starts…', true],
        ['', false],
        ['The agent works…', true],
        ['The agent waits for you.', false],
        ['The agent works…', true],
        ['The agent works…', true],
        ['The agent is done.', false],
        ['The agent has stopped. Send a message to start it again.', false],
      ]);
    });

    it('is on the mark: a full ring at rest, and an arc on a faint ring at work', async () => {
      await openTab({ conversation: { isWorking: true, entries: [generateAgentStep({ parts: [generateAgentText()] })] } });

      const marks = [...document.querySelectorAll('.agent-mark')].map((mark) =>
        [...mark.children].map((part) => `${findShownIcon(part) ?? ''}${part.classList.contains('is-faint') ? ', faint' : ''}`),
      );
      const atRest = ['agent-ring', 'agent-prompt', 'agent-dot'];
      // The marks of the banner and of what the agent said, then that of what it does.
      expect(marks).toEqual([atRest, atRest, ['agent-ring, faint', 'agent-arc', 'agent-prompt', 'agent-dot']]);
    });

    it('says nothing of an agent that has not worked since the conversation opened', async () => {
      await openTab({ conversation: { entries: [generateAgentStep({ parts: [generateAgentText()] })] } });

      expect(readStatus()).toBe('');
    });

    it('leaves the keyboard where the user put it as the agent begins to work', async () => {
      const { tell } = await openTab();
      findButton('Restart the agent').focus();

      await tell({ kind: 'work-changed', isWorking: true });

      expect(document.activeElement).toBe(findButton('Restart the agent'));
    });

    it('says why the agent could not start, and starts it again as the user asks', async () => {
      const openConversation = vi
        .fn<InvokeApi['openConversation']>()
        .mockRejectedValueOnce(new Error('OpenCode did not start.'))
        .mockResolvedValue({ conversation: generateConversation(), changeNumber: 1 });
      await openTab({ calls: { openConversation } });
      const alerts = listAlerts();

      await userEvent.click(findButton('Start the agent'));
      await settle();

      expect({ alerts, after: listAlerts(), starts: openConversation.mock.calls.length }).toEqual({
        alerts: ['OpenCode did not start.'],
        after: [],
        starts: 2,
      });
    });

    it('offers a new conversation in place of one that is gone', async () => {
      const said = generateUserMessage({ text: 'Read the brief.' });
      const { devaim, project } = await openTab({
        calls: {
          openConversation: () => Promise.reject(new UserFacingError('errors.agents.conversationGone')),
          startNewConversation: () => Promise.resolve({ conversation: generateConversation({ entries: [said] }), changeNumber: 1 }),
        },
      });
      const before = { alerts: listAlerts(), start: screen.queryByRole('button', { name: 'Start the agent' }) };

      await userEvent.click(findButton('New conversation'));
      await settle();

      expect({
        before,
        after: listAlerts(),
        calls: devaim.startNewConversation.mock.calls,
        isSaid: screen.queryByText('Read the brief.') !== null,
      }).toEqual({
        before: { alerts: ['OpenCode no longer has this conversation.'], start: null },
        after: [],
        calls: [[project.id]],
        isSaid: true,
      });
    });

    it('starts it again as the user asks, even while it works, and shows the conversation as the next agent reads it', async () => {
      const said = generateUserMessage({ text: 'Fix the count.' });
      const { call: restartAgent, answers } = answerWhenTold<[string], { conversation: Conversation; changeNumber: number }>();
      const { devaim, project } = await openTab({ conversation: { isWorking: true }, calls: { restartAgent } });

      await userEvent.dblClick(findButton('Restart the agent'));
      const whileStarting = [readStatus(), findButton('Restart the agent').getAttribute('aria-disabled')];
      answers[0]?.resolve({ conversation: generateConversation({ entries: [said] }), changeNumber: 9 });
      await settle();

      expect({
        whileStarting,
        calls: devaim.restartAgent.mock.calls,
        after: readStatus(),
        stop: screen.queryByRole('button', { name: 'Stop' }),
        isSaid: screen.queryByText('Fix the count.') !== null,
      }).toEqual({ whileStarting: ['The agent starts…', 'true'], calls: [[project.id]], after: '', stop: null, isSaid: true });
    });

    it('forgets what went wrong with the last agent once the user starts it again', async () => {
      const { call: stopAgent, answers } = answerWhenTold<[string], undefined>();
      await openTab({
        conversation: { isWorking: true },
        calls: {
          stopAgent,
          restartAgent: () => Promise.resolve({ conversation: generateConversation({ isWorking: true }), changeNumber: 9 }),
        },
      });
      await userEvent.click(findButton('Stop'));
      answers[0]?.reject(new UserFacingError('errors.agents.notStopped'));
      await settle();
      const alerts = [listAlerts()];

      await userEvent.click(findButton('Restart the agent'));
      await settle();
      alerts.push(listAlerts());

      expect(alerts).toEqual([['The agent did not stop. Press Stop again, or restart the agent.'], []]);
    });

    it('says nothing of a stop that fails as the user starts the agent again', async () => {
      const { call: stopAgent, answers } = answerWhenTold<[string], undefined>();
      await openTab({
        conversation: { isWorking: true },
        calls: { stopAgent, restartAgent: () => Promise.resolve({ conversation: generateConversation(), changeNumber: 9 }) },
      });
      await userEvent.click(findButton('Stop'));

      await userEvent.click(findButton('Restart the agent'));
      await settle();
      answers[0]?.reject(new Error('fetch failed'));
      await settle();

      expect(listAlerts()).toEqual([]);
    });

    it('cannot be started again while a message is on its way, which would go nowhere', async () => {
      const { call: sendMessage, answers } = answerWhenTold<[string, MessageDraft], undefined>();
      await openTab({ calls: { sendMessage } });
      await userEvent.type(findField(), 'Go on.{Enter}');
      await settle();
      const readBusy = () => findButton('Restart the agent').getAttribute('aria-disabled');
      const whileSending = readBusy();

      answers[0]?.resolve(undefined);
      await settle();

      expect({ whileSending, after: readBusy() }).toEqual({ whileSending: 'true', after: null });
    });

    it('starts an agent that ended with the next message', async () => {
      const { devaim, project, end } = await openTab();
      await end();

      await userEvent.type(findField(), 'Go on.{Enter}');
      await settle();

      expect({ starts: devaim.openConversation.mock.calls.length, sent: devaim.sendMessage.mock.calls }).toEqual({
        starts: 2,
        sent: [[project.id, { text: 'Go on.', files: [] }]],
      });
    });

    it('keeps the message when the agent cannot start for it, and says why', async () => {
      const openConversation = vi
        .fn<InvokeApi['openConversation']>()
        .mockResolvedValueOnce({ conversation: generateConversation(), changeNumber: 1 })
        .mockRejectedValue(new Error('OpenCode did not start.'));
      const { devaim, end } = await openTab({ calls: { openConversation } });
      await end();

      await userEvent.type(findField(), 'Go on.{Enter}');
      await settle();

      expect({ field: findField().value, sent: devaim.sendMessage.mock.calls, alerts: listAlerts() }).toEqual({
        field: 'Go on.',
        sent: [],
        alerts: ['OpenCode did not start.'],
      });
    });
  });

  describe('the start of the agent by itself', () => {
    it('waits until the user sees the project, tells the workspace, and happens once', async () => {
      const { devaim, onStart, update } = await openTab({ canStart: false });
      const whileHidden = devaim.openConversation.mock.calls.length;

      await update({ canStart: true });
      await update({ canStart: false });
      await update({ canStart: true });

      expect({ whileHidden, starts: devaim.openConversation.mock.calls.length, told: onStart.mock.calls.length }).toEqual({
        whileHidden: 0,
        starts: 1,
        told: 1,
      });
    });

    it('happens again once the user changes the model that it could not start with, but not for one that is not there', async () => {
      const { devaim, project, update } = await openTab({
        project: { model: 'gone/model' },
        calls: { openConversation: () => Promise.reject(new Error('gone/model is not available')) },
      });
      const counts = [devaim.openConversation.mock.calls.length];

      for (const changes of [{ branch: 'dev-other' }, { model: 'gone/other' }, { model: 'a/one' }, { model: 'a/two' }]) {
        await update({ project: { ...project, ...changes } });
        counts.push(devaim.openConversation.mock.calls.length);
      }

      expect(counts).toEqual([1, 1, 1, 2, 3]);
    });

    it('leaves an agent that ended to the user, and an agent that runs to the main process', async () => {
      const { devaim, project, update, end } = await openTab({ project: { model: 'a/one' } });

      await update({ project: { ...project, model: 'a/two' } });
      await end();
      await update({ project: { ...project, model: 'a/one' } });

      expect(devaim.openConversation).toHaveBeenCalledTimes(1);
    });
  });

  describe('the place in the conversation', () => {
    // happy-dom has no layout. The region shows 100 px of its content, and its end is at 900 px as a test begins.
    let layout = { content: 1000, height: 100, cardTops: [] as number[] };
    let resizes: Array<() => void> = [];

    beforeEach(() => {
      layout = { content: 1000, height: 100, cardTops: [] };
      resizes = [];
      vi.stubGlobal(
        'ResizeObserver',
        class {
          readonly report: () => void;
          constructor(report: () => void) {
            this.report = report;
          }
          observe(): void {
            resizes.push(this.report);
          }
          disconnect(): void {
            resizes = resizes.filter((report) => report !== this.report);
          }
        },
      );
    });

    function layOut(region: HTMLElement): void {
      let top = 0;
      const readEnd = () => Math.max(layout.content - layout.height, 0);
      Object.defineProperties(region, {
        scrollHeight: { get: () => layout.content },
        clientHeight: { get: () => layout.height },
        scrollTop: {
          get: () => Math.min(top, readEnd()),
          set: (next: number) => {
            // A region that is hidden does not scroll.
            if (layout.height > 0) top = Math.min(Math.max(next, 0), readEnd());
          },
        },
      });
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function read(this: HTMLElement) {
        const cards = [...region.children].filter((child) => child.querySelector('section'));
        const cardTop = layout.cardTops[cards.indexOf(this)] ?? 0;
        return new DOMRect(0, this === region ? 50 : 50 + cardTop - region.scrollTop, 100, 10);
      });
      resize();
    }

    const resize = (height = layout.height) => {
      layout.height = height;
      for (const report of resizes) report();
    };
    const scroll = (region: HTMLElement, top: number) => {
      region.dispatchEvent(new WheelEvent('wheel'));
      region.scrollTop = top;
      region.dispatchEvent(new Event('scroll'));
    };

    async function openLaidOut(options: Parameters<typeof openTab>[0] = {}) {
      const tab = await openTab(options);
      const region = readRegion();
      layOut(region);
      return {
        ...tab,
        region,
        // The agent writes some lines, above the cards.
        write: async (height = 200) => {
          layout.content += height;
          layout.cardTops = layout.cardTops.map((top) => top + height);
          await tab.tell({ kind: 'entry-added', entry: generateUserMessage() });
        },
        // A card comes under the rest.
        ask: async (height: number) => {
          layout.cardTops.push(layout.content);
          layout.content += height;
          const request = generatePermissionRequest();
          await tab.tell({ kind: 'request-asked', request });
          return request.id;
        },
        close: async (requestId: string, height: number) => {
          layout.content -= height;
          layout.cardTops = layout.cardTops.slice(1).map((top) => top - height);
          await tab.tell({ kind: 'request-closed', requestId });
        },
      };
    }

    it('is the end while the agent writes, unless the user went up to read, until they send a message', async () => {
      const { region, write } = await openLaidOut();
      const places = [region.scrollTop];

      await write();
      places.push(region.scrollTop);
      scroll(region, 300);
      await write();
      places.push(region.scrollTop);
      await userEvent.type(findField(), 'Go on.{Enter}');
      await settle();
      places.push(region.scrollTop);

      expect(places).toEqual([900, 1100, 300, 1300]);
    });

    it.each([
      { what: 'up by the few pixels of a trackpad', from: 900, to: 897, expected: 897 },
      { what: 'down to the last line', from: 700, to: 880, expected: 1100 },
      { what: 'down to a line above', from: 700, to: 870, expected: 870 },
    ])('is where the user scrolled $what', async ({ from, to, expected }) => {
      const { region, write } = await openLaidOut();
      scroll(region, from);
      scroll(region, to);

      await write();

      expect(region.scrollTop).toBe(expected);
    });

    it('is where the user reads when they go up just after they sent a message', async () => {
      const { region, write } = await openLaidOut();
      await userEvent.type(findField(), 'Go on.{Enter}');

      scroll(region, 300);
      await write();

      expect(region.scrollTop).toBe(300);
    });

    it('is still the end when the browser moves it by a line, as the message under it changes', async () => {
      const { region, write } = await openLaidOut();
      region.scrollTop = 882;
      region.dispatchEvent(new Event('scroll'));

      await write();

      expect(region.scrollTop).toBe(1100);
    });

    it('is the end again as the message takes more lines, and once a hidden tab shows', async () => {
      const { region, write } = await openLaidOut();

      resize(60);
      const places = [region.scrollTop];
      resize(0);
      await write();
      // The browser tells a scroll as it hides the region, and shows it.
      region.dispatchEvent(new Event('scroll'));
      resize(100);
      places.push(region.scrollTop);

      expect(places).toEqual([940, 1100]);
    });

    it('stays where the user reads behind a hidden tab', async () => {
      const { region, write } = await openLaidOut();
      scroll(region, 300);

      resize(0);
      region.dispatchEvent(new Event('scroll'));
      await write();
      resize(100);

      expect(region.scrollTop).toBe(300);
    });

    it('is the end after the browser scrolled by itself in a window that changes', async () => {
      const { region, write } = await openLaidOut();

      // The lines get longer, so there are fewer of them. The agent writes before the browser tells the scroll.
      layout.height = 120;
      layout.content = 800;
      region.scrollTop = 680;
      layout.content = 900;
      region.dispatchEvent(new Event('scroll'));
      resize();
      await write();

      expect(region.scrollTop).toBe(980);
    });

    it('is not followed any more once the project has gone', async () => {
      const { unmount } = await openLaidOut();

      await unmount();

      expect(resizes).toEqual([]);
    });

    it('shows that the agent starts again, and why it could not', async () => {
      const { call: restartAgent, answers } = answerWhenTold<[string], { conversation: Conversation; changeNumber: number }>();
      const { region } = await openLaidOut({ calls: { restartAgent } });
      layout.content += 20;
      await userEvent.click(findButton('Restart the agent'));
      await settle();
      const places = [region.scrollTop];

      layout.content += 80;
      answers[0]?.reject(new Error('OpenCode did not start.'));
      await settle();
      places.push(region.scrollTop);

      expect({ places, alerts: listAlerts() }).toEqual({ places: [920, 1000], alerts: ['OpenCode did not start.'] });
    });

    it('stays on what the user unfolds, even when the agent writes before it is drawn', async () => {
      const step = generateAgentStep({ parts: [generateToolCall({ toolName: 'read' })] });
      const { region, write } = await openLaidOut({ conversation: { entries: [step], isWorking: true } });
      const line = screen.getByText('Read a file').closest('summary') as HTMLElement;

      line.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      await write();
      layout.content += 300;
      line.closest('details')?.dispatchEvent(new Event('toggle'));
      await new Promise((resolve) => requestAnimationFrame(resolve));
      await write();

      expect(region.scrollTop).toBe(900);
    });

    it('follows the end again after a click on a line that unfolds nothing', async () => {
      const step = generateAgentStep({ parts: [generateToolCall({ toolName: 'read' })] });
      const { region, write } = await openLaidOut({ conversation: { entries: [step], isWorking: true } });

      // Such as on a link of the line, which the window does not follow.
      const line = screen.getByText('Read a file').closest('summary') as HTMLElement;
      line.addEventListener('click', (event) => {
        event.preventDefault();
      });

      line.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 250));
      await write();

      expect(region.scrollTop).toBe(1100);
    });

    describe('as a card waits', () => {
      it.each([
        { card: 'lower than the region: its end', height: 60, expected: 960 },
        { card: 'higher than the region: its start', height: 400, expected: 1000 },
      ])('shows a card $card, holds it still as the agent writes, then goes back to the end', async ({ height, expected }) => {
        const { region, ask, write, close } = await openLaidOut();

        const requestId = await ask(height);
        const places = [region.scrollTop];
        await write();
        places.push(region.scrollTop);
        await close(requestId, height);
        await write();
        places.push(region.scrollTop);

        expect(places).toEqual([expected, expected + 200, 1300]);
      });

      it('holds the first card still as another one comes under it, then shows that one', async () => {
        const { region, ask, close } = await openLaidOut();
        const first = await ask(60);
        const place = region.scrollTop;

        await ask(60);
        const whileBoth = region.scrollTop;
        await close(first, 60);

        expect({ place, whileBoth, after: region.scrollTop }).toEqual({ place: 960, whileBoth: 960, after: 960 });
      });

      it('shows a card from its start when it came behind another project', async () => {
        const { region, ask } = await openLaidOut();
        resize(0);
        await ask(400);

        resize(100);

        expect(region.scrollTop).toBe(1000);
      });

      it('leaves a user who reads higher, before the card comes or after', async () => {
        const { region, ask, close, write } = await openLaidOut();
        scroll(region, 300);
        const first = await ask(60);
        const places = [region.scrollTop];
        await close(first, 60);
        places.push(region.scrollTop);
        scroll(region, 900);
        const second = await ask(400);
        scroll(region, 200);
        await write();
        places.push(region.scrollTop);

        await close(second, 400);
        places.push(region.scrollTop);

        expect(places).toEqual([300, 300, 200, 200]);
      });

      it('holds a card once the user comes down to it', async () => {
        const { region, ask } = await openLaidOut();
        scroll(region, 300);
        await ask(60);
        scroll(region, 960);

        await ask(60);

        expect(region.scrollTop).toBe(960);
      });

      it('holds a card again once a message of the user is sent', async () => {
        const { region, ask, tell } = await openLaidOut();
        await ask(60);
        await userEvent.type(findField(), 'Use vitest.{Enter}');
        layout.content += 40;
        await tell({ kind: 'message-sent', message: generateUserMessage() });
        await new Promise((resolve) => setTimeout(resolve, 350));
        const place = region.scrollTop;

        await ask(60);

        expect({ place, after: region.scrollTop }).toEqual({ place: 1000, after: 1000 });
      });

      it('shows a card from its start, even just after a message', async () => {
        const { region, ask } = await openLaidOut();
        await userEvent.type(findField(), 'Run the tests.{Enter}');

        await ask(400);
        await new Promise((resolve) => setTimeout(resolve, 350));

        expect(region.scrollTop).toBe(1000);
      });

      it('goes back to the end when the card goes behind another project', async () => {
        const { region, ask, close, write } = await openLaidOut();
        const requestId = await ask(60);
        // The card stays in view, 50 px under the top of the region.
        scroll(region, 950);
        resize(0);
        await close(requestId, 60);

        resize(100);
        await write();

        expect(region.scrollTop).toBe(1100);
      });

      it('leaves a line that unfolds where it is as a card comes', async () => {
        const step = generateAgentStep({ parts: [generateToolCall({ toolName: 'read' })] });
        const { region, ask } = await openLaidOut({ conversation: { entries: [step], isWorking: true } });

        screen.getByText('Read a file').closest('summary')?.click();
        await ask(400);
        const whileUnfolding = region.scrollTop;
        await new Promise((resolve) => setTimeout(resolve, 250));

        expect({ whileUnfolding, after: region.scrollTop }).toEqual({ whileUnfolding: 900, after: 900 });
      });

      it('goes to the end with a message of the user, under the card', async () => {
        const { region, ask } = await openLaidOut();
        await ask(400);

        await userEvent.type(findField(), 'Use vitest.{Enter}');
        await settle();

        expect(region.scrollTop).toBe(1300);
      });

      it('says that a command goes on once its box gets lower, as in a smaller window', async () => {
        await openLaidOut({ conversation: { isWorking: true, requests: [generatePermissionRequest({ input: { command: 'npm test' } })] } });
        const box = screen.getByText('npm test');
        const isNoted = () => screen.queryByText('This is long. Scroll to read it to the end.') !== null;
        const notes = [isNoted()];

        Object.defineProperties(box, { scrollHeight: { value: 80 }, clientHeight: { value: 60 } });
        resize();
        await settle();
        notes.push(isNoted());

        expect(notes).toEqual([false, true]);
      });

      it('stays where the user scrolled in the card, even when the region changes', async () => {
        const { region, ask, write } = await openLaidOut();
        await ask(400);
        scroll(region, 1080);

        resize(90);
        const place = region.scrollTop;
        await write();

        expect({ place, after: region.scrollTop }).toEqual({ place: 1080, after: 1280 });
      });
    });
  });

  it('is in the language of the window', async () => {
    await openTab({ conversation: { isWorking: true, requests: [generatePermissionRequest()] }, language: 'fr' });

    expect({
      field: screen.queryByRole('textbox', { name: "Message pour l'agent" }) !== null,
      buttons: ['Arrêter', 'Envoyer', 'Autoriser une fois', 'Refuser'].map((name) => screen.queryByRole('button', { name }) !== null),
    }).toEqual({ field: true, buttons: [true, true, true, true] });
  });

  it('has no accessibility violations, with all that it can show', async () => {
    const { host, tell } = await openTab({
      conversation: {
        isWorking: true,
        entries: [
          generateUserMessage(),
          generateAgentStep({
            parts: [generateAgentThought(), generateAgentText(), generateToolCall(), generateToolCall()],
            failure: 'Lost.',
          }),
          { kind: 'failed-run', id: 'run-1', reason: 'Quota exceeded' },
        ],
        requests: [generatePermissionRequest(), generateQuestionRequest()],
      },
    });
    await tell({ kind: 'message-sent', message: generateUserMessage() });

    expect(await listAxeViolations(host)).toEqual([]);
  });
});
