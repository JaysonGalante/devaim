import { shallowRef, watch } from 'vue';
import type { AgentText } from '#shared/contract';
import { type ShownMedia, showProjectMedia, showWebMedia } from '../domain/shown-media.ts';
import type { AgentTurn } from '../domain/timeline.ts';
import { injectConversations } from './inject-conversations.ts';

interface Names {
  readonly files: readonly string[];
  readonly webAddresses: readonly string[];
}

export interface NamedMediaOptions {
  readonly readTurns: () => readonly AgentTurn[];
  // What a text of the agent names.
  readonly readNames: (markdown: string) => Names;
  readonly isWorking: () => boolean;
}

export interface NamedMediaSearch {
  // The pictures, the videos and the sounds that the agent names in this turn: those of the project that are there, then those of the
  // web. The list stays the same object until it changes, so that the window draws only the turns that changed.
  readonly find: (turn: AgentTurn) => readonly ShownMedia[];
}

const NOTHING: readonly ShownMedia[] = [];

// Looks for the files that the agent names, as the turns come. The agent can name a file before it makes it. So devaim looks again, once
// the agent rests, for all that it named since it began to work.
export function useNamedMedia(projectId: string, { readTurns, readNames, isWorking }: NamedMediaOptions): NamedMediaSearch {
  const conversations = injectConversations();
  const found = shallowRef<ReadonlyMap<string, readonly ShownMedia[]>>(new Map());
  const searches = new Map<string, { question: string; count: number }>();
  const namedAtWork = new Set<string>();
  let searchCount = 0;

  // A text and a turn that did not change are the same objects, so each is read once.
  const readText = remember(({ text }: AgentText) => readNames(text));
  const readTurn = remember(({ blocks }: AgentTurn): Names => {
    const names = blocks.flatMap((block) => (block.kind === 'text' ? [readText(block)] : []));
    return {
      files: [...new Set(names.flatMap(({ files }) => files))],
      webAddresses: [...new Set(names.flatMap(({ webAddresses }) => webAddresses))],
    };
  });
  const lists = new WeakMap<AgentTurn, { files: readonly ShownMedia[]; media: readonly ShownMedia[] }>();

  const search = async (turnId: string, names: readonly string[], question: string) => {
    const count = (searchCount += 1);
    searches.set(turnId, { question, count });
    // A search that fails finds nothing: the user still has the text, with the names.
    const media = await conversations.findProjectMedia(projectId, [...names]).catch(() => []);
    // devaim has looked again meanwhile.
    if (searches.get(turnId)?.count !== count) return;
    found.value = new Map(found.value).set(
      turnId,
      media.map((one) => showProjectMedia(projectId, one)),
    );
  };

  watch(
    [readTurns, isWorking] as const,
    ([turns, isAtWork], [, wasAtWork]) => {
      const isRestingSince = wasAtWork === true && !isAtWork;
      for (const turn of turns) {
        const { files } = readTurn(turn);
        const question = files.join('\n');
        const isNew = question !== (searches.get(turn.id)?.question ?? '');
        if (isNew && isAtWork) namedAtWork.add(turn.id);
        if (isNew || (isRestingSince && namedAtWork.has(turn.id))) void search(turn.id, files, question);
      }
      if (!isAtWork) namedAtWork.clear();
    },
    { immediate: true },
  );

  return {
    find: (turn) => {
      const files = found.value.get(turn.id) ?? NOTHING;
      const last = lists.get(turn);
      if (last?.files === files) return last.media;
      const { webAddresses } = readTurn(turn);
      const media = webAddresses.length === 0 ? files : [...files, ...webAddresses.map(showWebMedia)];
      lists.set(turn, { files, media });
      return media;
    },
  };
}

function remember<Subject extends object, Result>(read: (subject: Subject) => Result): (subject: Subject) => Result {
  const known = new WeakMap<Subject, { result: Result }>();
  return (subject) => {
    const last = known.get(subject) ?? { result: read(subject) };
    known.set(subject, last);
    return last.result;
  };
}
