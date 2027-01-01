import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';
import type { Conversation, FoundFile, InvokeApi, MessageChoices, MessageDraft } from '#shared/contract';
import { MAX_MESSAGE_FILES_BYTES } from '#shared/message-files.ts';
import { findButton, findField, listAlerts, openTab, readRegion, settle } from '#test-support/agent-tab.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { generateConversation, generateUserMessage, generateWorkChange } from '#test-support/generators/conversation.ts';
import { listAxeViolations } from '#test-support/render-component.ts';

const CHOICES: MessageChoices = {
  agents: [
    { id: 'build', name: 'Build', description: 'Works.' },
    { id: 'plan', name: 'Plan', description: 'Changes no file.' },
  ],
  commands: [
    { kind: 'command', name: 'review', description: 'Reviews the changes' },
    { kind: 'command', name: 'init', description: 'Writes AGENTS.md' },
    { kind: 'skill', name: 'code-review', description: 'How we review' },
  ],
};
const COUNT: FoundFile = { kind: 'file', path: 'src/my count.ts' };
const SRC: FoundFile = { kind: 'folder', path: 'src/' };
// A little more than the time that devaim waits before it searches.
const SEARCH_MS = 120;
// A little more than the time that an answer takes to show.
const SHOWN_MS = 350;
const NOTES = new File(['Count twice.'], 'notes.txt', { type: 'text/plain' });
const SCREEN = new File(['png'], 'screen.png', { type: 'image/png' });
const NOTES_UPLOAD = { kind: 'upload', name: 'notes.txt', content: 'Q291bnQgdHdpY2Uu' };
const SCREEN_UPLOAD = { kind: 'upload', name: 'screen.png', content: 'cG5n' };

const started = (conversation: Partial<Conversation> = {}) => ({ entries: [generateUserMessage()], choices: CHOICES, ...conversation });
const waitFor = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const listOptions = () => screen.queryAllByRole('option').map(({ textContent }) => textContent.trim());
const listFiles = () => screen.queryAllByRole('listitem').map(({ textContent }) => textContent.trim());

// Types all at once, so that a slow computer does not search between two letters.
async function typeAtOnce(words: string): Promise<void> {
  await userEvent.click(findField());
  await userEvent.paste(words);
}

async function search(): Promise<void> {
  await waitFor(SEARCH_MS);
  await settle();
}

function findInput(): HTMLInputElement {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) throw new Error('The form has no file input.');
  return input;
}

async function attach(...files: File[]): Promise<void> {
  await userEvent.upload(findInput(), files);
  await waitForReads();
}

// FileReader answers a little after the file shows.
async function waitForReads(): Promise<void> {
  await settle();
  await vi.waitFor(() => {
    expect(document.querySelector('[aria-busy]')).toBeNull();
  });
  await settle();
}

function dispatchDrag(type: string, transfer: Partial<DataTransfer>, target: Element = readRegion()): Event {
  const event = Object.assign(new Event(type, { bubbles: true, cancelable: true }), { dataTransfer: transfer, relatedTarget: null });
  target.dispatchEvent(event);
  return event;
}

describe('the message of the Agent tab', () => {
  describe('the commands and the skills', () => {
    it('come with a "/" at the start, and narrow down as the user types', async () => {
      await openTab({ conversation: started() });

      await userEvent.type(findField(), '/');
      const all = listOptions();
      await userEvent.type(findField(), 'rev');

      expect({
        all,
        matching: listOptions(),
        groups: screen.getAllByRole('group').map((group) => group.getAttribute('aria-labelledby') !== null),
      }).toEqual({
        all: ['/review Reviews the changes', '/init Writes AGENTS.md', '/code-review How we review'].map(joinWords),
        matching: ['/review Reviews the changes', '/code-review How we review'].map(joinWords),
        groups: [true, true],
      });
    });

    it('go in the text with Enter, which sends the message at the next press only', async () => {
      const { devaim, project } = await openTab({ conversation: started() });

      await userEvent.type(findField(), '/rev{Enter}');
      const chosen = { text: findField().value, sent: devaim.sendMessage.mock.calls.length, options: listOptions() };
      await userEvent.type(findField(), 'the tests{Enter}');
      await settle();

      expect({ chosen, sent: devaim.sendMessage.mock.calls }).toEqual({
        chosen: { text: '/review ', sent: 0, options: [] },
        sent: [[project.id, { text: '/review the tests', files: [] }]],
      });
    });

    it('come once OpenCode has loaded those of the project', async () => {
      const { tell } = await openTab({ conversation: started({ choices: { agents: [], commands: [] } }) });
      await userEvent.type(findField(), '/');
      const before = listOptions().length;

      await tell({ kind: 'choices-changed', choices: CHOICES });

      expect({ before, after: listOptions().length }).toEqual({ before: 0, after: 3 });
    });

    it('go with Escape, which stops the agent at the next press only, and come back for the next "/"', async () => {
      const { devaim } = await openTab({ conversation: started({ isWorking: true }) });
      await userEvent.type(findField(), '/re{Escape}');
      const closed = { options: listOptions(), stops: devaim.stopAgent.mock.calls.length };

      await userEvent.type(findField(), 'v');
      const whileTyping = listOptions();
      await userEvent.keyboard('{Escape}');
      await userEvent.clear(findField());
      await userEvent.type(findField(), '/');

      expect({ closed, whileTyping, stops: devaim.stopAgent.mock.calls.length, again: listOptions().length }).toEqual({
        closed: { options: [], stops: 0 },
        whileTyping: [],
        stops: 1,
        again: 3,
      });
    });
  });

  describe('the files of the project', () => {
    const findProjectFiles = (_projectId: string, query: string) => Promise.resolve(query === 'src/' ? [COUNT] : [SRC, COUNT]);

    it('come with an "@", and go with the message while the text names them', async () => {
      const { devaim, project } = await openTab({ conversation: started(), calls: { findProjectFiles } });

      await typeAtOnce('Fix @co');
      await search();
      const options = listOptions();
      await userEvent.click(screen.getByRole('option', { name: /my count\.ts/ }));
      const text = findField().value;
      await userEvent.type(findField(), 'now{Enter}');
      await settle();
      await typeAtOnce('@co');
      await search();
      await userEvent.keyboard('{ArrowDown}{Enter}');
      await userEvent.clear(findField());
      await userEvent.type(findField(), 'Forget it.{Enter}');
      await settle();

      expect({ options, text, searches: devaim.findProjectFiles.mock.calls, sent: devaim.sendMessage.mock.calls }).toEqual({
        options: ['src/', 'my count.tssrc'],
        text: 'Fix @src/my count.ts ',
        searches: [
          [project.id, 'co'],
          [project.id, 'co'],
        ],
        sent: [
          [project.id, { text: 'Fix @src/my count.ts now', files: [{ kind: 'project-file', path: 'src/my count.ts' }] }],
          [project.id, { text: 'Forget it.', files: [] }],
        ],
      });
    });

    it('go on inside a folder that the user takes', async () => {
      await openTab({ conversation: started(), calls: { findProjectFiles } });
      await userEvent.type(findField(), '@s');
      await search();

      await userEvent.keyboard('{Enter}');
      await search();

      expect({ text: findField().value, options: listOptions() }).toEqual({ text: '@src/', options: ['my count.tssrc'] });
    });

    it('take no key for those of the last words: Enter neither chooses one, sends the message, nor stops the agent with Escape', async () => {
      const { call, answers } = answerWhenTold<[string, string], FoundFile[]>();
      const { devaim } = await openTab({ conversation: started({ isWorking: true }), calls: { findProjectFiles: call } });
      await typeAtOnce('@c');
      await userEvent.keyboard('{Enter}{Tab}');
      const beforeAny = findField().value;
      await search();
      answers[0]?.resolve([SRC]);
      await settle();
      await userEvent.keyboard('o{Enter}');
      const whileSearching = { text: findField().value, options: listOptions() };
      await search();
      answers[1]?.resolve([COUNT]);
      await settle();
      await userEvent.keyboard('{Enter}');
      const chosen = findField().value;
      await typeAtOnce('@x');
      await userEvent.keyboard('{Escape}');
      await search();
      answers[2]?.resolve([COUNT]);
      await settle();

      expect({
        beforeAny,
        whileSearching,
        chosen,
        options: listOptions(),
        hasFocus: document.activeElement === findField(),
        calls: [devaim.sendMessage.mock.calls.length, devaim.stopAgent.mock.calls.length],
      }).toEqual({
        beforeAny: '@c',
        whileSearching: { text: '@co', options: ['src/'] },
        chosen: '@src/my count.ts ',
        options: [],
        hasFocus: true,
        calls: [0, 0],
      });
    });

    it('take a click at once, even before those of the last words come', async () => {
      const { call, answers } = answerWhenTold<[string, string], FoundFile[]>();
      await openTab({ conversation: started(), calls: { findProjectFiles: call } });
      await typeAtOnce('Fix @c');
      await search();
      answers[0]?.resolve([COUNT]);
      await settle();

      await userEvent.paste('o');
      await userEvent.click(screen.getByRole('option', { name: /my count\.ts/ }));

      expect(findField().value).toBe('Fix @src/my count.ts ');
    });

    it('are none when the search fails, and the user can still write', async () => {
      const { devaim } = await openTab({
        conversation: started(),
        calls: { findProjectFiles: () => Promise.reject(new Error('OpenCode is gone')) },
      });

      await userEvent.type(findField(), 'Fix @co');
      await search();
      await userEvent.keyboard('{Enter}');
      await settle();

      expect({ options: listOptions(), alerts: listAlerts(), sent: devaim.sendMessage.mock.calls.length }).toEqual({
        options: [],
        alerts: [],
        sent: 1,
      });
    });

    it.each([
      { what: 'before any list', first: 'Thanks @bob', next: '' },
      { what: 'over the list of an earlier search', first: 'Thanks @', next: 'bob' },
    ])('leave the Enter to the message when nothing matches, such as a name, $what', async ({ first, next }) => {
      const findNoBob = (_projectId: string, query: string) => Promise.resolve(query === 'bob' ? [] : [COUNT]);
      const { devaim, project } = await openTab({ conversation: started(), calls: { findProjectFiles: findNoBob } });

      await typeAtOnce(first);
      if (next) {
        await search();
        await userEvent.paste(next);
      }
      await userEvent.keyboard('{Enter}');
      // The key held down a little long.
      findField().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true, cancelable: true }));
      const atOnce = devaim.sendMessage.mock.calls.length;
      await search();
      await settle();

      expect({ atOnce, sent: devaim.sendMessage.mock.calls }).toEqual({
        atOnce: 0,
        sent: [[project.id, { text: 'Thanks @bob', files: [] }]],
      });
    });

    it.each([
      { typed: '', expected: '@' },
      { typed: 'Fix', expected: 'Fix @' },
      { typed: 'Fix ', expected: 'Fix @' },
    ])('come with the button too, after "$typed"', async ({ typed, expected }) => {
      await openTab({ conversation: started(), calls: { findProjectFiles } });
      if (typed) await userEvent.type(findField(), typed);

      await userEvent.click(findButton('File of the project'));
      await search();

      expect({ text: findField().value, options: listOptions().length, hasFocus: document.activeElement === findField() }).toEqual({
        text: expected,
        options: 2,
        hasFocus: true,
      });
    });
  });

  describe('the files of the computer', () => {
    it('show by name, go with the message, and leave once the agent has it', async () => {
      const { devaim, project } = await openTab({ conversation: started() });

      await attach(NOTES, SCREEN);
      const attached = listFiles();
      await userEvent.type(findField(), 'See this.{Enter}');
      await settle();

      expect({ attached, sent: devaim.sendMessage.mock.calls, after: listFiles() }).toEqual({
        attached: ['notes.txt', 'screen.png'],
        sent: [[project.id, { text: 'See this.', files: [NOTES_UPLOAD, SCREEN_UPLOAD] }]],
        after: [],
      });
    });

    it('stay when the message cannot be sent, but for the one that the user removes', async () => {
      const { devaim } = await openTab({
        conversation: started(),
        calls: { sendMessage: () => Promise.reject(new Error('OpenCode is gone')) },
      });
      await attach(NOTES, SCREEN);

      await userEvent.type(findField(), 'See this.{Enter}');
      await settle();
      await userEvent.click(findButton('Remove notes.txt'));
      const nextFocus = document.activeElement === findButton('Remove screen.png');
      await userEvent.click(findField());
      await userEvent.keyboard('{Enter}');
      await settle();

      expect({ nextFocus, left: listFiles(), files: devaim.sendMessage.mock.calls.map(([, { files }]) => files) }).toEqual({
        nextFocus: true,
        left: ['screen.png'],
        files: [[NOTES_UPLOAD, SCREEN_UPLOAD], [SCREEN_UPLOAD]],
      });
    });

    it('keep one that the user attaches while the message is on its way', async () => {
      const { call: sendMessage, answers } = answerWhenTold<[string, MessageDraft], undefined>();
      await openTab({ conversation: started(), calls: { sendMessage } });
      await attach(NOTES);
      await userEvent.type(findField(), 'See this.{Enter}');
      await settle();

      await attach(SCREEN);
      answers[0]?.resolve(undefined);
      await settle();

      expect(listFiles()).toEqual(['screen.png']);
    });

    it('leave out one that does not fit with the others, and say which one', async () => {
      await openTab({ conversation: started() });
      const film = new File([''], 'film.mov');
      Object.defineProperty(film, 'size', { value: MAX_MESSAGE_FILES_BYTES - NOTES.size + 1 });

      await attach(NOTES, film, SCREEN);

      expect({ files: listFiles(), alerts: listAlerts() }).toEqual({
        files: ['notes.txt', 'screen.png'],
        alerts: ['film.mov was not attached: the files of a message can take 10 MB together.'],
      });
    });

    it('show at once, and the message waits until they are read', async () => {
      const reads: Array<() => void> = [];
      vi.spyOn(FileReader.prototype, 'readAsDataURL').mockImplementation(function read(this: FileReader) {
        reads.push(() => {
          Object.defineProperty(this, 'result', { value: 'data:text/plain;base64,Q291bnQgdHdpY2Uu' });
          this.dispatchEvent(new ProgressEvent('load'));
        });
      });
      const { devaim } = await openTab({ conversation: started() });
      await userEvent.upload(findInput(), [NOTES]);
      await settle();
      const isReading = screen.getByRole('listitem').getAttribute('aria-busy');

      await userEvent.type(findField(), 'See this.{Enter}');
      await settle();
      const sentBefore = devaim.sendMessage.mock.calls.length;
      reads.forEach((finish) => {
        finish();
      });
      await settle();
      vi.restoreAllMocks();

      expect({ isReading, sentBefore, sent: devaim.sendMessage.mock.calls.map(([, draft]) => draft), left: listFiles() }).toEqual({
        isReading: 'true',
        sentBefore: 0,
        sent: [{ text: 'See this.', files: [NOTES_UPLOAD] }],
        left: [],
      });
    });

    it('cannot be a folder, which the message leaves out, and says so', async () => {
      vi.spyOn(FileReader.prototype, 'readAsDataURL').mockImplementation(function fail(this: FileReader) {
        setTimeout(() => {
          this.dispatchEvent(new ProgressEvent('error'));
        }, 0);
      });
      await openTab({ conversation: started() });

      await attach(new File([''], 'src'));
      vi.restoreAllMocks();

      expect({ files: listFiles(), alerts: listAlerts() }).toEqual({
        files: [],
        alerts: ['devaim could not attach src. It takes files, not folders.'],
      });
    });

    it('can all be removed with the keyboard, which then goes to the message and sends nothing', async () => {
      const { devaim } = await openTab({ conversation: started() });
      await userEvent.type(findField(), 'Not finished');
      await attach(NOTES, SCREEN);

      findButton('Remove screen.png').focus();
      await userEvent.keyboard('{Enter}');
      const next = document.activeElement?.getAttribute('aria-label');
      await userEvent.keyboard('{Enter}{Enter}');
      await settle();

      expect({ next, left: listFiles(), hasFocus: document.activeElement === findField(), sent: devaim.sendMessage.mock.calls }).toEqual({
        next: 'Remove notes.txt',
        left: [],
        hasFocus: true,
        sent: [],
      });
    });

    it('go one at a time, even with a key held down', async () => {
      await openTab({ conversation: started() });
      await attach(NOTES, SCREEN);
      const press = new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true, cancelable: true });

      findButton('Remove notes.txt').dispatchEvent(press);

      // The browser clicks the button unless the key is refused.
      expect(press.defaultPrevented).toBe(true);
    });

    it('send nothing once the only one is removed while devaim reads it', async () => {
      const reads: FileReader[] = [];
      vi.spyOn(FileReader.prototype, 'readAsDataURL').mockImplementation(function read(this: FileReader) {
        reads.push(this);
      });
      const { devaim } = await openTab({ conversation: started() });
      await userEvent.upload(findInput(), [NOTES]);
      await settle();

      await userEvent.click(findButton('Send'));
      await userEvent.click(findButton('Remove notes.txt'));
      for (const reader of reads) {
        Object.defineProperty(reader, 'result', { value: 'data:text/plain;base64,Q291bnQ=' });
        reader.dispatchEvent(new ProgressEvent('load'));
      }
      await settle();
      vi.restoreAllMocks();

      expect({ sent: devaim.sendMessage.mock.calls, left: listFiles() }).toEqual({ sent: [], left: [] });
    });

    it('name a message that has no text, for who takes it back', async () => {
      const message = generateUserMessage({ text: '', attachments: [{ kind: 'image', id: 'msg_1/0', name: 'screen.png' }] });
      await openTab({ conversation: started({ waitingMessages: [message] }) });

      expect(findButton('Cancel the message: screen.png')).toBeDefined();
    });

    it('can go alone, without a text', async () => {
      const { devaim, project } = await openTab({ conversation: started() });
      await attach(SCREEN);

      await userEvent.click(findButton('Send'));
      await settle();

      expect(devaim.sendMessage.mock.calls).toEqual([[project.id, { text: '', files: [SCREEN_UPLOAD] }]]);
    });

    it.each([
      { what: 'a picture', texts: {}, attached: ['screen.png'], isTaken: true },
      { what: 'a picture of a web page', texts: { 'text/html': '<img>' }, attached: ['screen.png'], isTaken: true },
      { what: 'a file, with its name', texts: { 'text/plain': 'screen.png' }, attached: ['screen.png'], isTaken: true },
      { what: 'a cell of a sheet, with its picture', texts: { 'text/plain': '42', 'text/html': '<td>' }, attached: [], isTaken: false },
    ])('come with a paste of $what: $isTaken', async ({ texts, attached, isTaken }) => {
      await openTab({ conversation: started() });
      const paste = Object.assign(new Event('paste', { bubbles: true, cancelable: true }), {
        clipboardData: { files: [SCREEN], getData: (type: string) => new Map<string, string>(Object.entries(texts)).get(type) ?? '' },
      });

      findField().dispatchEvent(paste);
      await waitForReads();

      expect({ attached: listFiles(), isTaken: paste.defaultPrevented }).toEqual({ attached, isTaken });
    });

    it('come with a drop on the conversation, which takes nothing else', async () => {
      await openTab({ conversation: started() });
      const files = { types: ['Files'], files: [NOTES] as unknown as FileList };
      const isMarked = () => document.querySelector('.is-dropping') !== null;

      const textOver = dispatchDrag('dragover', { types: ['text/plain'] });
      const over = dispatchDrag('dragover', files);
      await settle();
      const marks = [isMarked()];
      dispatchDrag('dragleave', files, document.querySelector('.conversation') ?? undefined);
      await settle();
      marks.push(isMarked());
      const drop = dispatchDrag('drop', files);
      await waitForReads();

      expect({ taken: [textOver, over, drop].map(({ defaultPrevented }) => defaultPrevented), marks, attached: listFiles() }).toEqual({
        taken: [false, true, true],
        marks: [true, false],
        attached: ['notes.txt'],
      });
    });

    it('show by name with a message that was sent', async () => {
      const message = generateUserMessage({ text: 'See this.', attachments: [{ kind: 'file', name: 'notes.txt' }] });
      await openTab({ conversation: started({ entries: [message] }) });

      const list = within(readRegion()).getByRole('list', { name: 'Attached files' });

      expect({ text: list.textContent.trim(), buttons: within(list).queryAllByRole('button').length }).toEqual({
        text: 'notes.txt',
        buttons: 0,
      });
    });
  });

  describe('the agent that reads it', () => {
    it('is the one that the user chooses, or that a command chooses', async () => {
      const { devaim, project, tell } = await openTab({ conversation: started(), calls: { switchAgent: () => Promise.resolve() } });

      await userEvent.click(findButton('Reads the next message: Build'));
      await userEvent.click(screen.getByRole('radio', { name: /Plan/ }));
      await settle();
      const calls = [...devaim.switchAgent.mock.calls];
      await tell({ kind: 'agent-switched', agentId: 'plan' });

      expect({ calls, button: findButton('Reads the next message: Plan').textContent.trim() }).toEqual({
        calls: [[project.id, 'plan']],
        button: 'Plan',
      });
    });

    it('is the last one that the user chose, even before OpenCode has answered for the one before', async () => {
      const { devaim, project } = await openTab({ conversation: started(), calls: { switchAgent: () => new Promise(() => {}) } });
      await userEvent.click(findButton('Reads the next message: Build'));

      await userEvent.click(screen.getByRole('radio', { name: /Plan/ }));
      await userEvent.click(screen.getByRole('radio', { name: /Build/ }));

      expect(devaim.switchAgent.mock.calls).toEqual([
        [project.id, 'plan'],
        [project.id, 'build'],
      ]);
    });

    it('stays the same when it cannot change, and says why', async () => {
      await openTab({ conversation: started(), calls: { switchAgent: () => Promise.reject(new Error('OpenCode is gone')) } });

      await userEvent.click(findButton('Reads the next message: Build'));
      await userEvent.click(screen.getByRole('radio', { name: /Plan/ }));
      await settle();

      expect({
        alerts: listAlerts(),
        button: screen.queryByRole('button', { name: 'Reads the next message: Build' }) !== null,
        chosen: screen.getByRole<HTMLInputElement>('radio', { name: /Build/ }).checked,
      }).toEqual({ alerts: ['OpenCode is gone'], button: true, chosen: true });
    });
  });

  describe('a new conversation', () => {
    const startNewConversation: InvokeApi['startNewConversation'] = () =>
      Promise.resolve({ conversation: generateConversation({ choices: CHOICES }), changeNumber: 99 });

    it('takes the place of the last one at once when the agent rests, and gives the keyboard to the message', async () => {
      const { devaim, project } = await openTab({ conversation: started(), calls: { startNewConversation } });

      await userEvent.click(findButton('New conversation'));
      await settle();

      expect({
        calls: devaim.startNewConversation.mock.calls,
        isAsking: screen.queryByRole('heading', { name: 'Shall we start?' }) !== null,
        hasFocus: document.activeElement === findField(),
      }).toEqual({ calls: [[project.id]], isAsking: true, hasFocus: true });
    });

    it('leaves the keyboard where the user went while it started', async () => {
      const { call, answers } = answerWhenTold<[string], { conversation: Conversation; changeNumber: number }>();
      await openTab({ conversation: started(), calls: { startNewConversation: call } });
      const other = document.body.appendChild(document.createElement('button'));

      await userEvent.click(findButton('New conversation'));
      other.focus();
      answers[0]?.resolve({ conversation: generateConversation(), changeNumber: 99 });
      await settle();

      expect(document.activeElement).toBe(other);
      other.remove();
    });

    it('asks first while the agent works, and leaves it alone when the user cancels', async () => {
      const { devaim } = await openTab({ conversation: started({ isWorking: true }), calls: { startNewConversation } });
      const findDialog = () => screen.getByRole('dialog', { name: 'Start a new conversation?' });

      await userEvent.click(findButton('New conversation'));
      await userEvent.click(within(findDialog()).getByRole('button', { name: 'Cancel' }));
      const cancelled = { calls: devaim.startNewConversation.mock.calls.length, dialog: screen.queryByRole('dialog') };
      await userEvent.click(findButton('New conversation'));
      await userEvent.click(within(findDialog()).getByRole('button', { name: 'New conversation' }));
      await settle();

      expect({ cancelled, calls: devaim.startNewConversation.mock.calls.length, dialog: screen.queryByRole('dialog') }).toEqual({
        cancelled: { calls: 0, dialog: null },
        calls: 1,
        dialog: null,
      });
    });
  });

  describe('the question that starts a conversation', () => {
    const isAsking = () => screen.queryByRole('heading', { name: 'Shall we start?' }) !== null;

    it('waits for queued context but offers the brief once only a rejected handoff remains', async () => {
      const handoff = { id: 'one', title: 'The total', transcript: 'User: What is the total?' };
      const { project, update } = await openTab({ project: { type: 'free', quickPromptHandoffs: [handoff] } });
      const queued = isAsking();

      await update({ project: { ...project, quickPromptHandoffs: [{ ...handoff, failed: true }] } });

      expect({ queued, rejected: isAsking() }).toEqual({ queued: false, rejected: true });
    });

    it('starts on the brief with its button, and with no Enter in the empty message', async () => {
      const { devaim, project, tell } = await openTab({ calls: { startOnBrief: () => Promise.resolve() } });
      await userEvent.click(findField());
      await userEvent.keyboard('{Enter}');
      const afterEnter = {
        isAsking: isAsking(),
        starts: devaim.startOnBrief.mock.calls.length,
        sent: devaim.sendMessage.mock.calls.length,
      };

      await userEvent.dblClick(findButton('Start'));
      await settle();
      const onceStarted = isAsking();
      await tell(generateWorkChange(true));
      await waitFor(SHOWN_MS);

      expect({ afterEnter, onceStarted, starts: devaim.startOnBrief.mock.calls, whileItWorks: isAsking() }).toEqual({
        afterEnter: { isAsking: true, starts: 0, sent: 0 },
        onceStarted: false,
        starts: [[project.id]],
        whileItWorks: false,
      });
    });

    it('goes with the first message of the user', async () => {
      const { devaim, project, tell } = await openTab();

      await userEvent.type(findField(), 'yes{Enter}');
      await settle();
      const onceSent = isAsking();
      await tell({ kind: 'message-sent', message: generateUserMessage({ text: 'yes' }) });
      await waitFor(SHOWN_MS);

      expect({ onceSent, sent: devaim.sendMessage.mock.calls, later: isAsking() }).toEqual({
        onceSent: false,
        sent: [[project.id, { text: 'yes', files: [] }]],
        later: false,
      });
    });

    it('comes back when the agent did not get the answer, with the reason', async () => {
      await openTab({ calls: { startOnBrief: () => Promise.reject(new Error('OpenCode is gone')) } });

      await userEvent.click(findButton('Start'));
      await waitFor(SHOWN_MS);
      await settle();

      expect({ isAsking: isAsking(), alerts: listAlerts() }).toEqual({ isAsking: true, alerts: ['OpenCode is gone'] });
    });

    it.each([
      { what: 'something was said', conversation: started() },
      { what: 'a message waits', conversation: { waitingMessages: [generateUserMessage()] } },
      { what: 'the agent works', conversation: { isWorking: true } },
    ])('is not asked once $what', async ({ conversation }) => {
      await openTab({ conversation });

      expect(isAsking()).toBe(false);
    });

    it('is not asked once the agent has ended, which the next message starts again', async () => {
      const { end } = await openTab();
      const before = isAsking();

      await end();

      expect([before, isAsking()]).toEqual([true, false]);
    });

    it('is not asked before the agent runs', async () => {
      const { call: openConversation } = answerWhenTold<[string], { conversation: Conversation; changeNumber: number }>();
      await openTab({ calls: { openConversation } });

      expect(isAsking()).toBe(false);
    });
  });

  it.each([
    { what: 'the list of commands and an attached file', conversation: started(), prepare: () => userEvent.type(findField(), '/') },
    {
      what: 'the choice of the agent',
      conversation: started(),
      prepare: () => userEvent.click(findButton('Reads the next message: Build')),
    },
    { what: 'the question that starts', conversation: { choices: CHOICES }, prepare: () => Promise.resolve() },
    {
      what: 'the dialog of a new conversation',
      conversation: started({ isWorking: true }),
      prepare: () => userEvent.click(findButton('New conversation')),
    },
  ])('has no accessibility violations with $what', async ({ conversation, prepare }) => {
    const { host } = await openTab({ conversation });
    await attach(NOTES);

    await prepare();
    await settle();

    expect(await listAxeViolations(host)).toEqual([]);
  });
});

// The label and the description of an option are apart on screen only.
function joinWords(option: string): string {
  return option.replace(' ', '');
}
