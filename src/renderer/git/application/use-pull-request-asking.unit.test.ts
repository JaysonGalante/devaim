import { describe, expect, it } from 'vitest';
import { computed, nextTick, shallowRef } from 'vue';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateProjectBranch } from '#test-support/generators/branch-changes.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { generateBranchPullRequest } from '#test-support/generators/pull-request.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { buildOpeningRequest } from '../domain/agent-requests.ts';
import { listBranchEntries } from '../domain/project-branches.ts';
import type { PullRequestOffer } from '../domain/pull-requests.ts';
import { usePullRequestAsking } from './use-pull-request-asking.ts';

const OWN = '/worktrees/own';
const SIDE = { branch: 'dev-1-side', worktreePath: '/worktrees/side', repositoryId: 'default', isAgentActive: false };
const THIRD = { ...SIDE, branch: 'dev-1-third', worktreePath: '/worktrees/third' };
const NOTHING = { isAsked: false, isAsking: false, isAnswered: false, error: null };
const OPENED: PullRequestOffer = { kind: 'opened', pullRequest: generateBranchPullRequest() };

// SIDE is stacked on the branch of the project.
const generateRead = (worktreePath: string) =>
  generateProjectBranch({
    worktreePath,
    name: { [OWN]: 'dev-1', [SIDE.worktreePath]: SIDE.branch }[worktreePath] ?? THIRD.branch,
    stackedOn: worktreePath === SIDE.worktreePath ? OWN : null,
  });

async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await nextTick();
}

// A branch without a pull request, for an agent that answers when the test says so.
async function setUpRequest() {
  const { call, answers } = answerWhenTold<[string, string], undefined>();
  const project = generateProject({ branch: 'dev-1', worktreePath: OWN, branches: [SIDE, THIRD] });
  const entries = shallowRef(
    listBranchEntries({ project, branches: [OWN, SIDE.worktreePath, THIRD.worktreePath].map(generateRead), pullRequests: undefined }),
  );
  const [chosenKey, hasSeveral] = [shallowRef(OWN), shallowRef(false)];
  const chosen = computed(() => entries.value.find(({ key }) => key === chosenKey.value));
  const offer = shallowRef<PullRequestOffer | null>({ kind: 'missing' });
  const app = createScreenApp({ devaim: createFakeDevaim({ sendToAgent: call }) });
  const request = await app.mountComposable(() => usePullRequestAsking('project-1', { chosen, chosenKey, entries, hasSeveral }, offer));
  const readState = () => ({
    isAsked: request.isAsked.value,
    isAsking: request.isAsking.value,
    isAnswered: request.isAnswered.value,
    error: request.failure.value.error,
  });
  const goTo = async (nextKey: string) => {
    chosenKey.value = nextKey;
    await settle();
  };
  return { request, call, answers, hasSeveral, offer, readState, goTo };
}

describe('usePullRequestAsking', () => {
  it('asks the agent, says so once the agent has the request, and until the pull request shows', async () => {
    const { request, call, answers, offer, readState } = await setUpRequest();

    request.ask();
    await settle();
    const whileAsked = readState();
    answers[0]?.resolve(undefined);
    await settle();
    const onceAsked = readState();
    offer.value = OPENED;
    await settle();
    const onceOpened = readState();
    offer.value = { kind: 'missing' };
    await settle();
    const afterThePullRequest = readState();
    offer.value = OPENED;
    await settle();

    expect({ calls: call.mock.calls, whileAsked, onceAsked, onceOpened, afterThePullRequest, onTheNextOne: readState() }).toEqual({
      calls: [['project-1', buildOpeningRequest(null), { kind: 'pull-request', subject: null }]],
      whileAsked: { ...NOTHING, isAsking: true },
      onceAsked: { ...NOTHING, isAsked: true },
      onceOpened: { ...NOTHING, isAnswered: true },
      afterThePullRequest: NOTHING,
      onTheNextOne: NOTHING,
    });
  });

  it('is asked for one branch, which the message names when there are several, with the one that it is stacked on', async () => {
    const { request, call, answers, hasSeveral, readState, goTo } = await setUpRequest();
    hasSeveral.value = true;
    await goTo(SIDE.worktreePath);

    request.ask();
    await settle();
    await goTo(OWN);
    const elsewhere = readState();
    answers[0]?.resolve(undefined);
    await settle();
    const elsewhereOnceAsked = readState();
    await goTo(SIDE.worktreePath);

    expect({ calls: call.mock.calls, elsewhere, elsewhereOnceAsked, onTheWayBack: readState().isAsked }).toEqual({
      calls: [
        [
          'project-1',
          buildOpeningRequest(
            { name: SIDE.branch, worktreePath: SIDE.worktreePath, number: null },
            { name: 'dev-1', worktreePath: OWN, number: null },
          ),
          { kind: 'pull-request', subject: 'dev-1-side' },
        ],
      ],
      elsewhere: NOTHING,
      elsewhereOnceAsked: NOTHING,
      onTheWayBack: true,
    });
  });

  it('stays asked while the user looks at another branch, which has its pull request, and while that one is read', async () => {
    const { request, answers, offer, readState, goTo } = await setUpRequest();
    request.ask();
    await settle();
    answers[0]?.resolve(undefined);
    await settle();

    offer.value = null;
    await goTo(SIDE.worktreePath);
    offer.value = OPENED;
    await settle();
    const onSide = readState();
    offer.value = null;
    await goTo(OWN);
    offer.value = { kind: 'missing' };
    await settle();

    expect({ onSide, onTheWayBack: readState() }).toEqual({ onSide: NOTHING, onTheWayBack: { ...NOTHING, isAsked: true } });
  });

  it('is over for the branch whose pull request shows, not for the other one that the user asked for', async () => {
    const { request, answers, offer, readState, goTo } = await setUpRequest();
    for (const [index, worktree] of [OWN, SIDE.worktreePath].entries()) {
      await goTo(worktree);
      request.ask();
      await settle();
      answers[index]?.resolve(undefined);
      await settle();
    }

    offer.value = OPENED;
    await settle();
    const onSide = readState();
    // Its pull request is already known: nothing else shows in between.
    offer.value = { ...OPENED };
    await goTo(THIRD.worktreePath);
    const onThird = readState();
    offer.value = { ...OPENED };
    await goTo(SIDE.worktreePath);
    const backOnSide = readState();
    offer.value = { kind: 'missing' };
    await goTo(OWN);

    expect({ onSide, onThird, backOnSide, onOwn: readState() }).toEqual({
      onSide: { ...NOTHING, isAnswered: true },
      onOwn: { ...NOTHING, isAsked: true },
      onThird: NOTHING,
      backOnSide: NOTHING,
    });
  });

  it('says why the agent did not take it, on its branch only, until the user asks again', async () => {
    const { request, answers, readState, goTo } = await setUpRequest();
    const reason = new Error('The agent is not running');
    request.ask();
    await settle();
    answers[0]?.reject(reason);
    await settle();
    const onceFailed = { ...readState(), count: request.failure.value.count };
    await goTo(SIDE.worktreePath);
    const elsewhere = readState().error;
    await goTo(OWN);

    request.ask();
    await settle();

    expect({ onceFailed, hasCount: onceFailed.count > 0, elsewhere, again: readState() }).toEqual({
      onceFailed: { ...NOTHING, error: reason, count: onceFailed.count },
      hasCount: true,
      elsewhere: null,
      again: { ...NOTHING, isAsking: true },
    });
  });
});
