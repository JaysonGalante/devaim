import { describe, expect, it, vi } from 'vitest';
import { computed, nextTick, shallowRef } from 'vue';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateProjectBranch } from '#test-support/generators/branch-changes.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { generateReviewComment } from '#test-support/generators/review-comment.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { buildCommentsRequest } from '../domain/agent-requests.ts';
import { type BranchEntry, listBranchEntries } from '../domain/project-branches.ts';
import type { ReviewComment } from '../domain/review-comments.ts';
import { useCommentSending } from './use-comment-sending.ts';

const OWN = '/worktrees/own';
const SIDE = '/worktrees/side';
const READY = [generateReviewComment(), generateReviewComment()];
const OPEN = generateReviewComment({ draft: 'Still writing' });

async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await nextTick();
}

// Two comments ready and one still open, on a project with two branches, for an agent that answers when the test says so. isStacked puts
// the second branch on top of the first one.
async function setUpSending({ isStacked = false } = {}) {
  const { call, answers } = answerWhenTold<[string, string], undefined>();
  const comments = shallowRef<readonly ReviewComment[]>([READY[0] as ReviewComment, OPEN, READY[1] as ReviewComment]);
  const forget = vi.fn((taken: readonly ReviewComment[]) => {
    comments.value = comments.value.filter((comment) => !taken.includes(comment));
  });
  const project = generateProject({
    branch: 'dev-1',
    worktreePath: OWN,
    branches: [{ branch: 'dev-1-side', worktreePath: SIDE, repositoryId: 'default', isAgentActive: false }],
  });
  const branches = [
    generateProjectBranch({ worktreePath: OWN, name: 'dev-1' }),
    generateProjectBranch({ worktreePath: SIDE, name: 'dev-1-side', stackedOn: isStacked ? OWN : null }),
  ];
  const entries = shallowRef<readonly BranchEntry[]>(listBranchEntries({ project, branches, pullRequests: undefined }));
  const [chosenKey, hasSeveral, place] = [shallowRef(OWN), shallowRef(isStacked), shallowRef(1)];
  const [isStackRead, isShown] = [shallowRef(true), shallowRef(true)];
  const chosen = computed(() => entries.value.find(({ key }) => key === chosenKey.value));
  const app = createScreenApp({ devaim: createFakeDevaim({ sendToAgent: call }) });
  const sending = await app.mountComposable(() =>
    useCommentSending(
      'project-1',
      { comments, forget },
      { branches: { chosen, chosenKey, entries, hasSeveral, isStackRead }, place, isShown: () => isShown.value },
    ),
  );
  const readState = () => ({
    ready: sending.ready.value.length,
    isSending: sending.isSending.value,
    error: sending.failure.value.error,
    sent: sending.sentCount.value,
  });
  return { sending, call, answers, forget, comments, entries, chosenKey, hasSeveral, isStackRead, isShown, place, readState };
}

describe('useCommentSending', () => {
  it('sends the comments in one message, without the one still open, and forgets them once the agent has them', async () => {
    const { sending, call, answers, forget, readState } = await setUpSending();

    sending.send();
    await settle();
    const whileSent = { ...readState(), forgotten: forget.mock.calls.length };
    answers[0]?.resolve(undefined);
    await settle();

    expect({ calls: call.mock.calls, forgotten: forget.mock.calls, whileSent, after: readState() }).toEqual({
      calls: [['project-1', buildCommentsRequest(READY, null), { kind: 'comments', subject: null }]],
      forgotten: [[READY]],
      whileSent: { ready: 2, isSending: true, error: null, sent: 0, forgotten: 0 },
      after: { ready: 0, isSending: false, error: null, sent: 2 },
    });
  });

  it('keeps the comments when the agent does not take them, and says why until they are sent again', async () => {
    const { sending, answers, forget, readState } = await setUpSending();
    const reason = new Error('The agent is not running');
    sending.send();
    await settle();
    answers[0]?.reject(reason);
    await settle();
    const failed = { ...readState(), forgotten: forget.mock.calls.length };
    const { count } = sending.failure.value;
    await new Promise((resolve) => setTimeout(resolve, 5));

    sending.send();
    await settle();

    expect({ failed, again: readState(), isAnotherFailure: sending.failure.value.count !== count }).toEqual({
      failed: { ready: 2, isSending: false, error: reason, sent: 0, forgotten: 0 },
      again: { ready: 2, isSending: true, error: null, sent: 0 },
      isAnotherFailure: true,
    });
  });

  it.each([
    { name: 'dev-1', worktreePath: OWN },
    { name: 'dev-1-side', worktreePath: SIDE },
  ])('names the branch $name when the project has several, as the agent can be in any of them', async (shown) => {
    const { sending, call, chosenKey, hasSeveral } = await setUpSending();
    hasSeveral.value = true;
    chosenKey.value = shown.worktreePath;

    sending.send();
    await settle();

    expect(call.mock.lastCall?.slice(1)).toEqual([
      buildCommentsRequest(READY, { ...shown, number: null }),
      { kind: 'comments', subject: shown.name },
    ]);
  });

  it('waits for the user when others are stacked on it, then asks to update them', async () => {
    const { sending, call } = await setUpSending({ isStacked: true });
    sending.send();
    await settle();
    const asked = { isConfirming: sending.isConfirming.value, calls: call.mock.calls.length };

    sending.confirm();
    await settle();

    const own = { name: 'dev-1', worktreePath: OWN, number: null };
    const side = { name: 'dev-1-side', worktreePath: SIDE, number: null };
    expect({ asked, isConfirming: sending.isConfirming.value, message: call.mock.lastCall?.[1] }).toEqual({
      asked: { isConfirming: true, calls: 0 },
      isConfirming: false,
      message: buildCommentsRequest(READY, own, [{ branch: side, base: 'dev-1' }]),
    });
  });

  it('sends what the user confirms, though the branches change meanwhile', async () => {
    const { sending, call, entries, comments, hasSeveral } = await setUpSending({ isStacked: true });
    sending.send();
    entries.value = [];
    comments.value = [];
    hasSeveral.value = false;

    sending.confirm();
    await settle();

    const own = { name: 'dev-1', worktreePath: OWN, number: null };
    const side = { name: 'dev-1-side', worktreePath: SIDE, number: null };
    expect(call.mock.lastCall?.[1]).toBe(buildCommentsRequest(READY, own, [{ branch: side, base: 'dev-1' }]));
  });

  it('waits for git and GitHub to tell what is stacked on it', async () => {
    const { sending, call, isStackRead, readState } = await setUpSending({ isStacked: true });
    isStackRead.value = false;
    sending.send();
    await settle();
    const before = { isSending: readState().isSending, isConfirming: sending.isConfirming.value, calls: call.mock.calls.length };

    isStackRead.value = true;
    await settle();

    expect({ before, after: { isSending: readState().isSending, isConfirming: sending.isConfirming.value } }).toEqual({
      before: { isSending: true, isConfirming: false, calls: 0 },
      after: { isSending: false, isConfirming: true },
    });
  });

  it.each([
    {
      what: 'goes to another branch',
      act: ({ chosenKey }: Awaited<ReturnType<typeof setUpSending>>) => {
        chosenKey.value = SIDE;
      },
    },
    {
      what: 'deletes the comments',
      act: ({ comments }: Awaited<ReturnType<typeof setUpSending>>) => {
        comments.value = [];
      },
    },
    {
      what: 'leaves the tab',
      act: ({ isShown }: Awaited<ReturnType<typeof setUpSending>>) => {
        isShown.value = false;
      },
    },
  ])('sends nothing once the user $what before git and GitHub answer', async ({ act }) => {
    const setUp = await setUpSending({ isStacked: true });
    setUp.isStackRead.value = false;
    setUp.sending.send();

    act(setUp);
    await settle();
    setUp.isStackRead.value = true;
    await settle();

    const { sending, call, readState } = setUp;
    expect({ isSending: readState().isSending, isConfirming: sending.isConfirming.value, calls: call.mock.calls.length }).toEqual({
      isSending: false,
      isConfirming: false,
      calls: 0,
    });
  });

  it('says why it failed on the branch of the comments only', async () => {
    const { sending, answers, chosenKey, readState } = await setUpSending();
    chosenKey.value = SIDE;
    sending.send();
    await settle();
    answers[0]?.reject(new Error('Busy'));
    await settle();
    const inSide = readState().error;

    chosenKey.value = OWN;

    expect({ inSide, inOwn: readState().error }).toEqual({ inSide: new Error('Busy'), inOwn: null });
  });

  it('forgets what it sent only, not a comment added meanwhile, and says it where the user went', async () => {
    const { sending, answers, comments, place, forget, readState } = await setUpSending();
    sending.send();
    await settle();
    comments.value = [...comments.value, generateReviewComment()];
    place.value += 1;

    answers[0]?.resolve(undefined);
    await settle();

    expect({ forgotten: forget.mock.calls, after: readState() }).toEqual({
      forgotten: [[READY]],
      after: { ready: 1, isSending: false, error: null, sent: 2 },
    });
  });

  it.each([
    {
      until: 'goes elsewhere',
      act: ({ place }: Awaited<ReturnType<typeof setUpSending>>) => {
        place.value += 1;
      },
    },
    {
      until: 'writes another comment, even once it is deleted',
      act: ({ comments }: Awaited<ReturnType<typeof setUpSending>>) => {
        const before = comments.value;
        comments.value = [...before, generateReviewComment()];
        comments.value = [...before];
      },
    },
  ])('says how many it sent until the user $until', async ({ act }) => {
    const setUp = await setUpSending();
    const { sending, answers, readState } = setUp;
    sending.send();
    await settle();
    answers[0]?.resolve(undefined);
    await settle();
    const here = readState().sent;

    act(setUp);

    expect({ here, after: readState().sent }).toEqual({ here: 2, after: 0 });
  });
});
