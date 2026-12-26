import { describe, expect, it, vi } from 'vitest';
import { nextTick, shallowRef } from 'vue';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateReviewComment } from '#test-support/generators/review-comment.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { buildCommentsRequest } from '../domain/agent-requests.ts';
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

// Two comments ready and one still open, for an agent that answers when the test says so.
async function setUpSending() {
  const { call, answers } = answerWhenTold<[string, string], undefined>();
  const comments = shallowRef<readonly ReviewComment[]>([READY[0] as ReviewComment, OPEN, READY[1] as ReviewComment]);
  const forget = vi.fn((taken: readonly ReviewComment[]) => {
    comments.value = comments.value.filter((comment) => !taken.includes(comment));
  });
  const [worktreePath, branches, place] = [shallowRef(OWN), shallowRef([{ value: OWN, label: 'dev-1' }]), shallowRef(1)];
  const app = createScreenApp({ devaim: createFakeDevaim({ sendToAgent: call }) });
  const sending = await app.mountComposable(() => useCommentSending('project-1', { comments, forget }, { worktreePath, branches, place }));
  const readState = () => ({
    ready: sending.ready.value.length,
    isSending: sending.isSending.value,
    error: sending.failure.value.error,
    sent: sending.sentCount.value,
  });
  return { sending, call, answers, forget, comments, worktreePath, branches, place, readState };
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
      calls: [['project-1', buildCommentsRequest(READY, null)]],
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

  it.each([OWN, SIDE])('names the worktree %s when the project has several, as the agent can be in any of them', async (shown) => {
    const { sending, call, worktreePath, branches } = await setUpSending();
    branches.value = [...branches.value, { value: SIDE, label: 'dev-1-side' }];
    worktreePath.value = shown;

    sending.send();
    await settle();

    expect(call.mock.lastCall?.[1]).toBe(buildCommentsRequest(READY, shown));
  });

  it('says why it failed in the worktree of the comments only', async () => {
    const { sending, answers, worktreePath, readState } = await setUpSending();
    worktreePath.value = SIDE;
    sending.send();
    await settle();
    answers[0]?.reject(new Error('Busy'));
    await settle();
    const inSide = readState().error;

    worktreePath.value = OWN;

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
