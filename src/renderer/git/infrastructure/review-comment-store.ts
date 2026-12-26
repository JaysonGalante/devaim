import type { ReviewCommentStore } from '../application/ports.ts';
import type { ReviewComment } from '../domain/review-comments.ts';

export function createReviewCommentStore(storage: Storage = window.localStorage): ReviewCommentStore {
  const buildKey = (projectId: string) => `reviewComments:${projectId}`;
  const forgetProject = (projectId: string) => {
    storage.removeItem(buildKey(projectId));
  };
  return {
    read(projectId) {
      const stored = storage.getItem(buildKey(projectId));
      return stored === null ? [] : (JSON.parse(stored) as ReviewComment[]);
    },
    write(projectId, comments) {
      if (comments.length === 0) {
        forgetProject(projectId);
        return;
      }
      try {
        storage.setItem(buildKey(projectId), JSON.stringify(comments));
      } catch {
        // The storage is full. The comments are still in the tab until the project closes.
      }
    },
    forgetProject,
  };
}
