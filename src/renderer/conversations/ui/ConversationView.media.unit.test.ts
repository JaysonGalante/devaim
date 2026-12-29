import { fireEvent, screen, within } from '@testing-library/vue';
import { userEvent } from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Component } from 'vue';
import type { AgentStepPart, Conversation, ProjectMedia } from '#shared/contract';
import { findButton, findField, openTab, settle } from '#test-support/agent-tab.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import {
  generateAgentStep,
  generateAgentText,
  generateConversation,
  generateToolCall,
  generateUserMessage,
} from '#test-support/generators/conversation.ts';
import { listAxeViolations } from '#test-support/render-component.ts';

// The lists that the window draws again.
const draws = vi.hoisted((): string[] => []);
vi.mock('./MediaList.vue', async (importOriginal) => {
  const { default: list } = await importOriginal<{ default: Component }>();
  return { default: { ...list, updated: () => void draws.push('MediaList') } };
});

const HOME: ProjectMedia = { kind: 'image', path: 'shots/home.png', version: 7 };
const WEB_IMAGE = 'https://example.com/chart.png?secret=1';

describe('the media of the conversation', () => {
  it('show with the message that the user sent, beside its other files', async () => {
    const attachments = [
      { kind: 'image', id: 'msg_1/0', name: 'screen.png' },
      { kind: 'video', id: 'msg_1/1', name: 'demo.mp4' },
      { kind: 'audio', id: 'msg_1/2', name: null },
      { kind: 'file', name: 'notes.txt' },
    ] as const;

    const { project } = await openTab({ conversation: { entries: [generateUserMessage({ attachments: [...attachments] })] } });

    const message = screen.getByRole('article', { name: 'You' });
    expect(listSources(message)).toEqual(['msg_1/0', 'msg_1/1', 'msg_1/2'].map((id) => `devaim-media://conversation/${project.id}/${id}`));
    expect(listItems(message, 'Images, videos and sounds')).toEqual(['screen.png', 'demo.mp4', 'Sound']);
    expect(listItems(message, 'Attached files')).toEqual(['notes.txt']);
  });

  it('show with the message that waits', async () => {
    const message = generateUserMessage({ text: '', attachments: [{ kind: 'image', id: 'msg_1/0', name: null }] });

    await openTab({ conversation: { entries: [generateUserMessage()], waitingMessages: [message], isWorking: true } });

    expect(listMedia()).toEqual(['Image']);
    expect(findButton('Cancel the message: Image')).toBeDefined();
  });

  it('show what a tool gave, without unfolding its call', async () => {
    const call = generateToolCall({ status: 'done', media: [{ kind: 'image', id: 'msg_2/call_1/1', name: null }] });

    const { project } = await openTab({ conversation: answered(call, generateToolCall({ status: 'done' })) });

    expect(listSources(screen.getByRole('region'))).toEqual([`devaim-media://conversation/${project.id}/msg_2/call_1/1`]);
  });

  it('show the files of the project that the agent names', async () => {
    const findProjectMedia = vi.fn(() => Promise.resolve([HOME]));

    const { project } = await openTab({
      conversation: answered(generateAgentText({ text: 'I made `shots/home.png` and `gone.png`.' })),
      calls: { findProjectMedia },
    });
    await settle();

    expect(findProjectMedia.mock.calls).toEqual([[project.id, ['shots/home.png', 'gone.png']]]);
    expect(listSources(screen.getByRole('region'))).toEqual([`devaim-media://project/${project.id}/shots/home.png?version=7`]);
  });

  it('look again for what the last turn names, once the agent rests', async () => {
    const answers = [[], [HOME]];
    const findProjectMedia = vi.fn(() => Promise.resolve(answers.shift() ?? []));
    const { tell } = await openTab({
      conversation: { ...answered(generateAgentText({ text: 'I will make `shots/home.png`.' })), isWorking: true },
      calls: { findProjectMedia },
    });
    await settle();
    const before = listMedia();

    await tell({ kind: 'work-changed', isWorking: false });
    await settle();

    expect({ before, after: listMedia(), calls: findProjectMedia.mock.calls.length }).toEqual({
      before: [],
      after: ['shots/home.png'],
      calls: 2,
    });
  });

  it('ask for no file while the agent names none, nor when the search fails', async () => {
    const findProjectMedia = vi.fn(() => Promise.reject(new Error('The project is gone')));
    const step = generateAgentStep({ parts: [generateAgentText({ text: 'Done, in `count.ts`.' })] });
    const { tell } = await openTab({ conversation: { entries: [step] }, calls: { findProjectMedia } });
    const asked = findProjectMedia.mock.calls.length;

    await tell({ kind: 'part-added', stepId: step.id, part: generateAgentText({ text: 'See `a.png`.' }) });
    await settle();

    expect({ asked, then: findProjectMedia.mock.calls.length, shown: listMedia() }).toEqual({ asked: 0, then: 1, shown: [] });
  });

  it('load nothing from the web until the user asks, with the whole address in sight', async () => {
    await openTab({ conversation: answered(generateAgentText({ text: `![chart](${WEB_IMAGE})` })) });
    const region = screen.getByRole('region');
    const before = { sources: listSources(region), media: listMedia() };

    await userEvent.click(findButton('Load it from example.com'));

    expect(before.sources).toEqual([]);
    expect(before.media).toEqual([expect.stringContaining(WEB_IMAGE)]);
    expect(listSources(region)).toEqual([WEB_IMAGE]);
    expect(region.querySelector('img')?.referrerPolicy).toBe('no-referrer');
  });

  it('show what the address of the web hides, before the user asks for it', async () => {
    const hidden = '\u{E0073}\u202Egnp';
    await openTab({ conversation: answered(generateAgentText({ text: `![chart](https://example.com/chart.png?v=1${hidden})` })) });

    const [shown] = listMedia();
    await userEvent.click(findButton('Load it from example.com'));

    const [loaded] = listSources(screen.getByRole('region'));
    expect(loaded).toBe('https://example.com/chart.png?v=1%F3%A0%81%B3%E2%80%AEgnp');
    expect(shown).toContain(loaded);
  });

  it('look again for a file that the agent named before a message that waited', async () => {
    let isMade = false;
    const step = generateAgentStep({ parts: [generateAgentText({ text: 'I will make `shots/home.png`.' })] });
    const { tell } = await openTab({
      conversation: { entries: [step], isWorking: true },
      calls: { findProjectMedia: (_projectId, names) => Promise.resolve(isMade && names.includes(HOME.path) ? [HOME] : []) },
    });
    await tell({ kind: 'entry-added', entry: generateUserMessage() });
    await tell({ kind: 'entry-added', entry: generateAgentStep({ parts: [generateAgentText({ text: 'Done.' })] }) });

    isMade = true;
    await tell({ kind: 'work-changed', isWorking: false });
    await settle();

    expect(listMedia()).toEqual(['shots/home.png']);
  });

  it('keep the last answer, even when an older one comes after it', async () => {
    const { call: findProjectMedia, answers } = answerWhenTold<[string, string[]], ProjectMedia[]>();
    const { tell } = await openTab({
      conversation: { ...answered(generateAgentText({ text: 'I will make `shots/home.png`.' })), isWorking: true },
      calls: { findProjectMedia },
    });
    await tell({ kind: 'work-changed', isWorking: false });

    answers[1]?.resolve([HOME]);
    await settle();
    answers[0]?.resolve([]);
    await settle();

    expect(listMedia()).toEqual(['shots/home.png']);
  });

  it('open large, and give the keyboard back to the picture', async () => {
    await openTab({
      conversation: { entries: [generateUserMessage({ attachments: [{ kind: 'image', id: 'msg_1/0', name: 'screen.png' }] })] },
    });
    const picture = findButton('Enlarge screen.png');

    await userEvent.click(picture);
    const large = within(screen.getByRole('dialog', { name: 'screen.png' })).getByRole('img', { name: 'screen.png' });
    await userEvent.click(findButton('Close'));
    await settle();

    expect(large.getAttribute('src')).toContain('msg_1/0');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(picture);
  });

  it.each([
    { title: 'fits the window', size: [1440, 900], isTall: false },
    { title: 'takes its own width and scrolls, when it is that of a whole page', size: [600, 5000], isTall: true },
  ])('open large in a picture that $title', async ({ size: [width, height], isTall }) => {
    await openTab({
      conversation: { entries: [generateUserMessage({ attachments: [{ kind: 'image', id: 'msg_1/0', name: 'page.png' }] })] },
    });
    await userEvent.click(findButton('Enlarge page.png'));
    const large = screen.getByRole('img', { name: 'page.png' });
    Object.defineProperties(large, { naturalWidth: { value: width }, naturalHeight: { value: height } });

    await fireEvent.load(large);

    expect(large.classList.contains('is-tall')).toBe(isTall);
  });

  it('have no accessibility violations', async () => {
    const attachments = (['image', 'video', 'audio'] as const).map((kind, rank) => ({
      kind,
      id: `msg_1/${String(rank)}`,
      name: `a ${kind}`,
    }));
    const { host } = await openTab({
      conversation: {
        entries: [generateUserMessage({ attachments }), generateAgentStep({ parts: [generateAgentText({ text: `![a](${WEB_IMAGE})` })] })],
      },
    });

    expect(await listAxeViolations(host)).toEqual([]);
  });

  it.each(['image', 'video', 'audio'] as const)('say which %s cannot show, and try again', async (kind) => {
    await openTab({ conversation: { entries: [generateUserMessage({ attachments: [{ kind, id: 'msg_1/0', name: 'broken' }] })] } });
    const element = findMediaElement();

    await fireEvent.error(element);
    const said = listMedia();
    await userEvent.click(findButton('Try again to show broken'));

    expect(said).toEqual([expect.stringContaining('devaim cannot show broken.')]);
    // The keyboard is on the picture or on the player, whose link has gone.
    expect(findMediaElement().closest('button, video, audio')).toBe(document.activeElement);
  });

  it.each([
    { title: 'goes to the link when it was on the picture', isOnPicture: true },
    { title: 'stays where it was', isOnPicture: false },
  ])('leave the keyboard to the user as a picture fails: it $title', async ({ isOnPicture }) => {
    await openTab({
      conversation: { entries: [generateUserMessage({ attachments: [{ kind: 'image', id: 'msg_1/0', name: 'broken' }] })] },
    });
    const place = isOnPicture ? findButton('Enlarge broken') : findField();
    place.focus();

    await fireEvent.error(findMediaElement());

    expect(document.activeElement).toBe(isOnPicture ? findButton('Try again to show broken') : place);
  });

  it('show again once the agent made the file again', async () => {
    let version = 1;
    const { tell } = await openTab({
      conversation: { ...answered(generateAgentText({ text: 'See `shots/home.png`.' })), isWorking: true },
      calls: { findProjectMedia: () => Promise.resolve([{ ...HOME, version }]) },
    });
    await fireEvent.error(findMediaElement());
    const before = listMedia();

    version = 2;
    await tell({ kind: 'work-changed', isWorking: false });
    await settle();

    expect({ before, after: listMedia() }).toEqual({ before: [expect.stringContaining('devaim cannot show')], after: ['shots/home.png'] });
  });

  it('are drawn again only in the turn that the agent writes', async () => {
    const step = generateAgentStep({ parts: [generateAgentText({ id: 'text-now', text: 'See ' })] });
    const { tell } = await openTab({
      conversation: {
        entries: [...(answered(generateAgentText({ text: 'See `shots/home.png`.' })).entries ?? []), generateUserMessage(), step],
        isWorking: true,
      },
      calls: { findProjectMedia: () => Promise.resolve([HOME]) },
    });
    await settle();
    draws.length = 0;

    for (const text of ['the ', 'last ', 'word.']) await tell({ kind: 'text-added', stepId: step.id, partId: 'text-now', text });

    expect(draws).toEqual([]);
  });

  it('try again by themselves once the agent starts again', async () => {
    const entry = generateUserMessage({ attachments: [{ kind: 'image', id: 'msg_1/0', name: 'broken' }] });
    const again = { conversation: generateConversation({ entries: [entry] }), changeNumber: 2 };
    const { end } = await openTab({ conversation: { entries: [entry] }, calls: { restartAgent: () => Promise.resolve(again) } });
    await end();
    await fireEvent.error(findMediaElement());
    const before = listMedia();

    await userEvent.click(findButton('Restart the agent'));
    await settle();

    expect({ before, after: listMedia() }).toEqual({ before: [expect.stringContaining('devaim cannot show')], after: ['broken'] });
  });
});

function answered(...parts: AgentStepPart[]): Partial<Conversation> {
  return { entries: [generateUserMessage(), generateAgentStep({ parts })] };
}

function listItems(container: HTMLElement, name: string): string[] {
  const list = within(container).queryByRole('list', { name });
  return list
    ? within(list)
        .getAllByRole('listitem')
        .map(({ textContent }) => textContent.trim())
    : [];
}

const listMedia = () => listItems(screen.getByRole('region'), 'Images, videos and sounds');

const MEDIA_ELEMENTS = 'img, video, audio';

function listSources(container: HTMLElement): Array<string | null> {
  return [...container.querySelectorAll(MEDIA_ELEMENTS)].map((element) => element.getAttribute('src'));
}

function findMediaElement(): Element {
  const element = screen.getByRole('region').querySelector(MEDIA_ELEMENTS);
  if (!element) throw new Error('The conversation shows no media.');
  return element;
}
