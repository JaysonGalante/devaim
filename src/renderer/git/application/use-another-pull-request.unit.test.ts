import { describe, expect, it } from 'vitest';
import { computed, nextTick, shallowRef } from 'vue';
import type { BranchPullRequest, ProjectType } from '#shared/contract';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { generateBranchPullRequest } from '#test-support/generators/pull-request.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { buildAnotherRequest } from '../domain/agent-requests.ts';
import { listBranchEntries } from '../domain/project-branches.ts';
import { useAnotherPullRequest } from './use-another-pull-request.ts';

const OWN = '/worktrees/own';
const FIRST = generateBranchPullRequest({ number: 1, headRefName: 'dev-1', baseRefName: 'dev' });
const SECOND = generateBranchPullRequest({ number: 2, headRefName: 'dev-1-next', baseRefName: 'dev-1' });

async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await nextTick();
}

// A project with these pull requests, for an agent that answers when the test says so.
async function setUpRequest({ type = 'feature', first = [FIRST] }: { type?: ProjectType; first?: BranchPullRequest[] } = {}) {
  const { call, answers } = answerWhenTold<[string, string], undefined>();
  const project = shallowRef(generateProject({ type, branch: 'dev-1', worktreePath: OWN, repositoryId: 'default', branches: [] }));
  const pullRequests = shallowRef(first);
  const entries = computed(() =>
    listBranchEntries({
      project: project.value,
      branches: undefined,
      pullRequests: [{ repositoryId: 'default', pullRequests: pullRequests.value }],
    }),
  );
  const chosen = computed(() => entries.value[0]);
  const app = createScreenApp({ devaim: createFakeDevaim({ sendToAgent: call }) });
  const request = await app.mountComposable(() => useAnotherPullRequest('project-1', { project, chosen, entries }));
  const readState = () => ({ isAsked: request.isAsked.value, error: request.failure.value.error });
  return { request, call, answers, pullRequests, readState };
}

describe('useAnotherPullRequest', () => {
  it('asks for one on top of the stack, says so once the agent has the request, and until it shows', async () => {
    const { request, call, answers, pullRequests, readState } = await setUpRequest();

    request.ask();
    await settle();
    const whileAsked = readState();
    answers[0]?.resolve(undefined);
    await settle();
    const onceAsked = readState();
    pullRequests.value = [FIRST, SECOND];
    await settle();

    expect({ calls: call.mock.calls, whileAsked, onceAsked, onceOpened: readState() }).toEqual({
      calls: [
        [
          'project-1',
          buildAnotherRequest({ name: 'dev-1', worktreePath: OWN, number: 1 }),
          { kind: 'another-pull-request', subject: 'dev-1' },
        ],
      ],
      whileAsked: { isAsked: false, error: null },
      onceAsked: { isAsked: true, error: null },
      onceOpened: { isAsked: false, error: null },
    });
  });

  it('says why the agent did not take it, until the user asks again', async () => {
    const { request, answers, readState } = await setUpRequest();
    const reason = new Error('The agent is not running');
    request.ask();
    await settle();
    answers[0]?.reject(reason);
    await settle();
    const onceFailed = readState();

    request.ask();
    await settle();

    expect({ onceFailed, again: readState() }).toEqual({
      onceFailed: { isAsked: false, error: reason },
      again: { isAsked: false, error: null },
    });
  });

  it.each([
    { what: 'in a DRI project', setUp: { type: 'dri' as const } },
    { what: 'without an open pull request', setUp: { first: [] } },
  ])('cannot be asked $what', async ({ setUp }) => {
    const { request, call } = await setUpRequest(setUp);

    request.ask();
    await settle();

    expect({ top: request.top.value, calls: call.mock.calls }).toEqual({ top: null, calls: [] });
  });
});
