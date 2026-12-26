import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateReviewComment } from '#test-support/generators/review-comment.ts';
import { createReviewCommentStore } from './review-comment-store.ts';

const COMMENTS = [generateReviewComment(), generateReviewComment({ draft: 'Not yet' })];

afterEach(() => {
  localStorage.clear();
});

describe('createReviewCommentStore', () => {
  it('gives back the comments of each project, even in another window, until the project is forgotten', () => {
    const before = createReviewCommentStore();
    before.write('project-1', COMMENTS);
    before.write('project-2', [COMMENTS[0] as (typeof COMMENTS)[0]]);
    const store = createReviewCommentStore();
    const kept = [store.read('project-1'), store.read('project-2'), store.read('project-3')];

    store.forgetProject('project-1');

    expect({ kept, left: [store.read('project-1'), store.read('project-2')] }).toEqual({
      kept: [COMMENTS, [COMMENTS[0]], []],
      left: [[], [COMMENTS[0]]],
    });
  });

  it('leaves nothing on this computer for a project without a comment', () => {
    const store = createReviewCommentStore();
    store.write('project-1', COMMENTS);

    store.write('project-1', []);

    expect(localStorage.length).toBe(0);
  });

  it('lets the user comment when the storage is full', () => {
    const setItem = vi.fn(() => {
      throw new DOMException('Full', 'QuotaExceededError');
    });

    expect(() => {
      createReviewCommentStore({ setItem } as unknown as Storage).write('project-1', COMMENTS);
    }).not.toThrow();
    expect(setItem).toHaveBeenCalledOnce();
  });
});
