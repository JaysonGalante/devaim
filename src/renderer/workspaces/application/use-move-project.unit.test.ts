import { describe, expect, it, vi } from 'vitest';
import type { InvokeApi, MoveProjectResult } from '#shared/contract';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { useMoveProject } from './use-move-project.ts';

describe('useMoveProject', () => {
  it('moves once at a time, and counts each failure, even with the same words', async () => {
    const { call, answers } = answerWhenTold<Parameters<InvokeApi['moveProject']>, MoveProjectResult>();
    const app = createScreenApp({ devaim: createFakeDevaim({ moveProject: call }) });
    const onMoved = vi.fn();
    const { save, isSaving, failures } = await app.mountComposable(() => useMoveProject('csv', { onMoved }));
    const draft = { repositoryId: 'api', branch: 'mine' };

    const first = save(draft);
    const ignored = save(draft);
    const moving = { isMoving: isSaving.value, calls: call.mock.calls.length };
    answers[0]?.reject(new Error('ENOENT'));
    await Promise.all([first, ignored]);
    const failedOnce = failures.value;
    const second = save(draft);
    answers[1]?.reject(new Error('ENOENT'));
    await second;

    expect({ moving, failedOnce, failedTwice: failures.value, moved: onMoved.mock.calls }).toEqual({
      moving: { isMoving: true, calls: 1 },
      failedOnce: 1,
      failedTwice: 2,
      moved: [],
    });
  });
});
