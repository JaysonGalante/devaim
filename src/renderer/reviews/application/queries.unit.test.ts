import { QueryClient, type QueryKey, useQuery } from '@tanstack/vue-query';
import { describe, expect, it, vi } from 'vitest';
import { effectScope } from 'vue';
import { reviewsQuery } from '#renderer/agents/index.ts';
import { connectProjects } from '#renderer/projects/application/queries.ts';
import { devaimFileQuery, projectsQuery, writeDevaimFile } from '#renderer/projects/index.ts';
import { settingsQuery } from '#renderer/settings/index.ts';
import { INVOKE_METHODS, type InvokeApi, type Project, type ReviewPublication } from '#shared/contract';
import { type FakeDevaim, createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { type ReviewData, connectReviews, publicationQuery, publishFunctionalReview, readPublication } from './queries.ts';

const REPORT_FILE = 'reviews/functional-review.md';
const publication: ReviewPublication = { repo: 'acme/shop', issueNumber: 42, branch: 'devaim-reviews', imageCount: 2, comment: null };
const comment = { id: 7, url: 'https://github.com/acme/shop/issues/42#issuecomment-7', publishedAt: '2026-12-18T10:00:00.000Z' };

function setUpReviews(calls: Partial<InvokeApi> = {}) {
  const devaim = createFakeDevaim(calls);
  const queryClient = new QueryClient();
  const data: ReviewData = { queryClient, reviews: devaim };
  return { devaim, queryClient, data };
}

// Fills the publications and keys of the other contexts, so a test sees which ones a change writes and which it marks
// stale.
function seedEveryKey(queryClient: QueryClient, devaim: FakeDevaim, sources: { projects?: Project[] } = {}) {
  const keys: Record<string, QueryKey> = {
    publicationOne: publicationQuery(devaim, 'project-1').queryKey,
    publicationTwo: publicationQuery(devaim, 'project-2').queryKey,
    projects: projectsQuery(devaim).queryKey,
    reportOne: devaimFileQuery(devaim, 'project-1', REPORT_FILE).queryKey,
    issueOne: devaimFileQuery(devaim, 'project-1', 'issue.md').queryKey,
    agentReviews: reviewsQuery(devaim, 'project-1').queryKey,
    settings: settingsQuery(devaim).queryKey,
  };
  const seeded: Record<string, unknown> = {
    ...Object.fromEntries(Object.keys(keys).map((name) => [name, { seeded: name }])),
    publicationOne: publication,
    reportOne: '# Report',
    ...(sources.projects && { projects: sources.projects }),
  };
  for (const [name, key] of Object.entries(keys)) queryClient.setQueryData(key, seeded[name]);
  return {
    listStale: () =>
      Object.entries(keys)
        .filter(([, key]) => queryClient.getQueryState(key)?.isInvalidated)
        .map(([name]) => name)
        .sort(),
    listWritten: () =>
      Object.entries(keys)
        .map(([name, key]) => [name, queryClient.getQueryData(key)])
        .filter(([name, cached]) => JSON.stringify(cached) !== JSON.stringify(seeded[name as string])),
  };
}

function listCalledMethods(devaim: FakeDevaim): string[] {
  return INVOKE_METHODS.filter((method) => devaim[method].mock.calls.length > 0);
}

// A read that answers after a timer: only a change that waits for the screen to read again sees its answer.
function answerLater(answer: unknown) {
  return () =>
    new Promise((resolve) => {
      setTimeout(() => {
        resolve(answer);
      }, 20);
    });
}

describe('the publication of a functional review', () => {
  it('is read through fetchFunctionalReviewPublication, for its project, each time it is asked for', async () => {
    const fetchPublication = vi
      .fn<InvokeApi['fetchFunctionalReviewPublication']>()
      .mockResolvedValueOnce(publication)
      .mockResolvedValueOnce(null);
    const { devaim, queryClient } = setUpReviews({ fetchFunctionalReviewPublication: fetchPublication });

    const read = [
      await queryClient.query(publicationQuery(devaim, 'project-2')),
      await queryClient.query(publicationQuery(devaim, 'project-2')),
    ];

    expect(read).toEqual([publication, null]);
    expect(fetchPublication.mock.calls).toEqual([['project-2'], ['project-2']]);
  });

  it('is read by the old window for each call, even while an earlier one is still running, and kept apart for each project', async () => {
    const fetchPublication = vi
      .fn<InvokeApi['fetchFunctionalReviewPublication']>()
      .mockResolvedValueOnce(publication)
      .mockResolvedValueOnce({ ...publication, imageCount: 3 })
      .mockResolvedValueOnce(null);
    const { devaim, queryClient, data } = setUpReviews({ fetchFunctionalReviewPublication: fetchPublication });

    const read = await Promise.all([
      readPublication(data, 'project-1'),
      readPublication(data, 'project-1'),
      readPublication(data, 'project-2'),
    ]);

    expect(read).toEqual([publication, { ...publication, imageCount: 3 }, null]);
    expect(fetchPublication.mock.calls).toEqual([['project-1'], ['project-1'], ['project-2']]);
    expect(queryClient.getQueryData(publicationQuery(devaim, 'project-1').queryKey)).toEqual({ ...publication, imageCount: 3 });
    expect(queryClient.getQueryData(publicationQuery(devaim, 'project-2').queryKey)).toBeNull();
  });
});

describe('publishing a functional review', () => {
  it('writes the comment it posted to the publication, with no other call', async () => {
    const { devaim, queryClient, data } = setUpReviews({ publishFunctionalReview: () => Promise.resolve(comment) });
    const keys = seedEveryKey(queryClient, devaim);

    const posted = await publishFunctionalReview(data, 'project-1');

    expect(posted).toEqual(comment);
    expect(devaim.publishFunctionalReview).toHaveBeenCalledWith('project-1');
    expect(keys.listWritten()).toEqual([['publicationOne', { ...publication, comment }]]);
    expect(keys.listStale()).toEqual([]);
    expect(listCalledMethods(devaim)).toEqual(['publishFunctionalReview']);
  });

  it.each([
    {
      publication: 'not read yet',
      seed: (queryClient: QueryClient, key: QueryKey) => {
        queryClient.removeQueries({ queryKey: key });
      },
    },
    { publication: 'read as none', seed: (queryClient: QueryClient, key: QueryKey) => queryClient.setQueryData(key, null) },
  ])('writes nothing when the publication is $publication', async ({ seed }) => {
    const { devaim, queryClient, data } = setUpReviews({ publishFunctionalReview: () => Promise.resolve(comment) });
    const key = publicationQuery(devaim, 'project-1').queryKey;
    seed(queryClient, key);
    const before = queryClient.getQueryData(key);

    await publishFunctionalReview(data, 'project-1');

    expect(queryClient.getQueryData(key)).toBe(before);
  });

  it('marks the publication stale when publishing fails, and fails the same way', async () => {
    const { devaim, queryClient, data } = setUpReviews({ publishFunctionalReview: () => Promise.reject(new Error('The comment is gone')) });
    const keys = seedEveryKey(queryClient, devaim);

    await expect(publishFunctionalReview(data, 'project-1')).rejects.toThrow('The comment is gone');

    expect(keys.listWritten()).toEqual([]);
    expect(keys.listStale()).toEqual(['publicationOne']);
  });

  it('has a screen showing the publication read it again before publishing fails', async () => {
    const fetchPublication = vi
      .fn()
      .mockResolvedValueOnce(publication)
      .mockImplementationOnce(answerLater({ ...publication, comment: null, imageCount: 0 }));
    const { devaim, queryClient, data } = setUpReviews({
      publishFunctionalReview: () => Promise.reject(new Error('The comment is gone')),
      fetchFunctionalReviewPublication: fetchPublication,
    });
    const screen = effectScope();
    const shown = screen.run(() => useQuery(publicationQuery(devaim, 'project-1'), queryClient));
    try {
      await vi.waitUntil(() => shown?.isSuccess.value);

      await expect(publishFunctionalReview(data, 'project-1')).rejects.toThrow('The comment is gone');

      expect(fetchPublication).toHaveBeenCalledTimes(2);
      expect(shown?.data.value).toEqual({ ...publication, comment: null, imageCount: 0 });
    } finally {
      screen.stop();
    }
  });
});

describe('the publication that the projects and the report decide', () => {
  const projects = [generateProject({ id: 'project-1' }), generateProject({ id: 'project-2' })];
  const [first, second] = projects as [Project, Project];

  function setUpWatcher(before: Project[] = projects) {
    const { devaim, queryClient } = setUpReviews();
    const keys = seedEveryKey(queryClient, devaim, { projects: before });
    const stopProjects = connectProjects({ queryClient, projects: devaim });
    const stopReviews = connectReviews({ queryClient, projects: devaim });
    const disconnect = () => {
      stopReviews();
      stopProjects();
    };
    return { devaim, queryClient, keys, disconnect };
  }

  it.each([
    {
      change: 'issue moved',
      after: [{ ...first, issue: { ...first.issue, url: 'https://github.com/acme/shop/issues/43' } }, second],
      stale: ['publicationOne'],
    },
    {
      change: 'issue source changed',
      after: [first, { ...second, issue: { ...second.issue, source: 'trello' as const } }],
      stale: ['publicationTwo'],
    },
    { change: 'worktree moved', after: [{ ...first, worktreePath: '/worktrees/moved' }, second], stale: ['publicationOne'] },
    { change: 'issue renamed', after: [{ ...first, issue: { ...first.issue, title: 'Another title' } }, second], stale: [] },
    { change: 'status changed', after: [{ ...first, status: 'setup-failed' as const }, second], stale: [] },
    { change: 'project added', before: [first], after: [second, first], stale: [] },
    { change: 'project deleted', after: [second], stale: [] },
  ])('marks stale the publication of the project whose issue or worktree changed, with no call: $change', ({ before, after, stale }) => {
    const { devaim, queryClient, keys, disconnect } = setUpWatcher(before);

    queryClient.setQueryData(projectsQuery(devaim).queryKey, after);
    disconnect();

    expect(keys.listStale()).toEqual(stale);
    expect(listCalledMethods(devaim)).toEqual([]);
  });

  it.each([
    {
      change: 'the report changed',
      file: { projectId: 'project-1', fileName: REPORT_FILE, content: '# Rewritten' },
      stale: ['publicationOne'],
    },
    { change: 'the report deleted', file: { projectId: 'project-1', fileName: REPORT_FILE, content: null }, stale: ['publicationOne'] },
    {
      change: 'a report never read before',
      file: { projectId: 'project-2', fileName: REPORT_FILE, content: '# New' },
      stale: ['publicationTwo'],
    },
    {
      change: 'the report written again unchanged',
      file: { projectId: 'project-1', fileName: REPORT_FILE, content: '# Report' },
      stale: [],
    },
    { change: 'another file', file: { projectId: 'project-1', fileName: 'issue.md', content: '# Issue' }, stale: [] },
    {
      change: 'the report of another review',
      file: { projectId: 'project-1', fileName: 'reviews/accessibility-check.md', content: '# Accessibility' },
      stale: [],
    },
  ])('marks stale the publication whose report devaimFileChanged changes: $change', ({ file, stale }) => {
    const { devaim, keys, disconnect } = setUpWatcher();

    devaim.emit('devaimFileChanged', file);
    disconnect();

    expect(keys.listStale()).toEqual(stale);
    expect(listCalledMethods(devaim)).toEqual([]);
  });

  it('marks stale the publication whose report the window saves', async () => {
    const { devaim, queryClient, keys, disconnect } = setUpWatcher();

    await writeDevaimFile(
      { queryClient, projects: { ...devaim, writeDevaimFile: () => Promise.resolve() } },
      'project-1',
      REPORT_FILE,
      '# Edited',
    );
    disconnect();

    expect(keys.listStale()).toEqual(['publicationOne']);
  });

  it('marks nothing once it is disconnected', () => {
    const { devaim, queryClient, keys, disconnect } = setUpWatcher();

    disconnect();
    connectProjects({ queryClient, projects: devaim })();
    queryClient.setQueryData(projectsQuery(devaim).queryKey, [{ ...first, worktreePath: '/worktrees/moved' }, second]);
    queryClient.setQueryData(devaimFileQuery(devaim, 'project-1', REPORT_FILE).queryKey, '# Rewritten');

    expect(keys.listStale()).toEqual([]);
  });
});
