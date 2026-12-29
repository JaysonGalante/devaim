import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { effectScope, nextTick, shallowRef } from 'vue';
import type { ConversationEntry, ProjectMedia } from '#shared/contract';
import { generateAgentStep, generateAgentText, generateUserMessage } from '#test-support/generators/conversation.ts';
import { type TimelineItem, buildTimeline } from '../domain/timeline.ts';
import { useNamedMedia } from './use-named-media.ts';

const findProjectMedia = vi.fn((_projectId: string, names: string[]) =>
  Promise.resolve(names.map((path): ProjectMedia => ({ kind: 'image', path, version: 1 }))),
);
vi.mock('./inject-conversations.ts', () => ({ injectConversations: () => ({ findProjectMedia }) }));

describe('useNamedMedia', () => {
  it('reads each text once, and keeps the list of a turn that did not change, so that the window does not draw it again', async () => {
    const before = generateAgentStep({ parts: [generateAgentText({ text: '`a.png` https://example.com/a.png' })] });
    const text = generateAgentText({ text: 'See ' });
    const first = generateAgentText({ text: 'I start.' });
    const now = generateAgentStep({ parts: [first, text] });
    const user = generateUserMessage();
    const { follow, find, readNames } = search([before, user, now]);
    await settle();
    const firstList = find(0);

    for (const words of ['See the ', 'See the last ', 'See the last word.']) {
      follow([before, user, { ...now, parts: [first, { ...text, text: words }] }]);
      await settle();
    }

    expect(firstList.map(({ name }) => name)).toEqual(['a.png', 'https://example.com/a.png']);
    expect(find(0)).toBe(firstList);
    expect(readNames).toHaveBeenCalledTimes(6);
    expect(findProjectMedia).toHaveBeenCalledTimes(1);
  });
});

// The timeline as the Agent tab builds it: what did not change stays the same object.
function search(entries: ConversationEntry[]) {
  const timeline = shallowRef<TimelineItem[]>(buildTimeline(entries));
  const listTurns = () => timeline.value.filter((item) => item.kind === 'agent-turn');
  // The words between two spaces that name a file or an address.
  const readNames = vi.fn((markdown: string) => ({
    files: [...markdown.matchAll(/`([^`]+)`/g)].map(([, name = '']) => name),
    webAddresses: markdown.match(/https:\S+/g) ?? [],
  }));
  const scope = effectScope();
  onTestFinished(() => {
    scope.stop();
  });
  const media = scope.run(() => useNamedMedia('project-1', { readTurns: listTurns, readNames, isWorking: () => true }));
  return {
    readNames,
    follow: (next: ConversationEntry[]) => {
      timeline.value = buildTimeline(next, timeline.value);
    },
    find: (index: number) => {
      const turn = listTurns()[index];
      if (!media || !turn) throw new Error(`There is no turn ${String(index)}.`);
      return media.find(turn);
    },
  };
}

async function settle(): Promise<void> {
  await nextTick();
  await new Promise((resolve) => setTimeout(resolve, 0));
}
