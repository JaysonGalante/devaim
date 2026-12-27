import { describe, expect, it, vi } from 'vitest';
import { defineComponent, nextTick, shallowRef } from 'vue';
import type { InvokeApi, PublishedComment, ReviewPublication } from '#shared/contract';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { type ReportPublication, useReportPublication } from './use-report-publication.ts';

const [PROJECT, OTHER_PROJECT] = [generateProject(), generateProject()];
const PUBLICATION: ReviewPublication = { repo: 'acme/shop', issueNumber: 42, branch: 'devaim-reviews', imageCount: 2, comment: null };
const COMMENT = { id: 7, url: 'https://github.com/acme/shop/issues/42#issuecomment-7', publishedAt: '2026-12-24T10:00:00.000Z' };

// open() opens the report of a project, as many times as the test needs, in the same window.
function setUpWindow(calls: Partial<InvokeApi> = {}) {
  const fetchPublication = vi.fn<InvokeApi['fetchFunctionalReviewPublication']>().mockResolvedValue(PUBLICATION);
  const app = createScreenApp({ devaim: createFakeDevaim({ fetchFunctionalReviewPublication: fetchPublication, ...calls }) });
  const isShown = shallowRef(true);
  return {
    fetchPublication,
    isShown,
    open: async (projectId = PROJECT.id) => {
      const publication = await app.mountComposable(() => useReportPublication(projectId, () => isShown.value));
      await settle();
      return publication;
    },
  };
}

// Lets what was answered reach the screen.
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 5));
  await nextTick();
}

describe('useReportPublication', () => {
  it('reads where the report goes as the report shows, and again when it shows again', async () => {
    const { fetchPublication, isShown, open } = setUpWindow();
    isShown.value = false;
    const { publication, readAt } = await open();
    const whileHidden = { reads: fetchPublication.mock.calls.length, publication: publication.value };

    isShown.value = true;
    await settle();
    const firstReadAt = readAt.value;
    isShown.value = false;
    await settle();
    isShown.value = true;
    await settle();

    expect({
      whileHidden,
      reads: fetchPublication.mock.calls,
      publication: publication.value,
      isLater: readAt.value > firstReadAt,
    }).toEqual({
      whileHidden: { reads: 0, publication: undefined },
      reads: [[PROJECT.id], [PROJECT.id]],
      publication: PUBLICATION,
      isLater: true,
    });
  });

  it('tells whether the report can be published, once read again', async () => {
    const { fetchPublication, open } = setUpWindow();
    const { publication, readAgain, readError, readFailures } = await open();
    fetchPublication
      .mockResolvedValueOnce({ ...PUBLICATION, imageCount: 3 })
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error('EACCES'));

    const onceRead = { canPublish: await readAgain(), publication: publication.value };
    const others = [await readAgain(), await readAgain()];

    expect({ onceRead, others, error: String(readError.value), readFailures: readFailures.value }).toEqual({
      onceRead: { canPublish: true, publication: { ...PUBLICATION, imageCount: 3 } },
      others: [false, false],
      error: 'Error: EACCES',
      readFailures: 1,
    });
  });

  it('tells apart why the last publishing failed and why the publication cannot be read', async () => {
    const { fetchPublication, open } = setUpWindow({ publishFunctionalReview: () => Promise.reject(new Error('HTTP 502')) });
    const { publish, readAgain, publishError, readError } = await open();
    const readErrors = () => [publishError.value, readError.value];
    publish();
    await settle();
    const onceFailed = readErrors();
    fetchPublication.mockRejectedValueOnce(new Error('EACCES'));

    await readAgain();

    expect({ onceFailed, whileUnread: readErrors() }).toEqual({
      onceFailed: [new Error('HTTP 502'), null],
      whileUnread: [new Error('HTTP 502'), new Error('EACCES')],
    });
  });

  it('publishes the report, and gives the comment', async () => {
    const publishings = answerWhenTold<[string], PublishedComment>();
    const { open } = setUpWindow({ publishFunctionalReview: publishings.call });
    const { publication, isPublishing, publish } = await open();

    publish();
    await settle();
    const isPublishingMeanwhile = isPublishing.value;
    publishings.answers[0]?.resolve(COMMENT);
    await settle();

    expect({
      calls: publishings.call.mock.calls,
      isPublishingMeanwhile,
      isPublishing: isPublishing.value,
      publication: publication.value,
    }).toEqual({
      calls: [[PROJECT.id]],
      isPublishingMeanwhile: true,
      isPublishing: false,
      publication: { ...PUBLICATION, comment: COMMENT },
    });
  });

  it('remembers that the report is being published when it opens again, and only that report', async () => {
    const publishings = answerWhenTold<[string], PublishedComment>();
    const { open } = setUpWindow({ publishFunctionalReview: publishings.call });
    const first = await open();
    first.publish();
    await settle();

    const [again, other] = [await open(), await open(OTHER_PROJECT.id)];
    const whilePublished = [again.isPublishing.value, other.isPublishing.value];
    publishings.answers[0]?.resolve(COMMENT);
    await settle();

    expect({ whilePublished, isPublishing: again.isPublishing.value, comment: again.publication.value?.comment }).toEqual({
      whilePublished: [true, false],
      isPublishing: false,
      comment: COMMENT,
    });
  });

  it('tells why the report was not published, even hours later in a report that opens again, until the next time', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const publishings = answerWhenTold<[string], PublishedComment>();
    const app = createScreenApp({
      devaim: createFakeDevaim({
        fetchFunctionalReviewPublication: () => Promise.resolve(PUBLICATION),
        publishFunctionalReview: publishings.call,
      }),
    });
    const open = async () => {
      const seen: { publication?: ReportPublication } = {};
      const screen = defineComponent(() => {
        seen.publication = useReportPublication(PROJECT.id, () => true);
        return () => null;
      });
      const { mounted } = await app.mountScreen(screen, {});
      if (!seen.publication) throw new Error('The screen is not mounted.');
      return {
        ...seen.publication,
        close: () => {
          mounted.unmount();
        },
      };
    };
    const first = await open();
    first.publish();
    await vi.advanceTimersByTimeAsync(10);
    first.close();
    publishings.answers[0]?.reject(new Error('HTTP 502'));
    await vi.advanceTimersByTimeAsync(3 * 60 * 60 * 1000);

    const { publishError, publish } = await open();
    const later = String(publishError.value);
    publish();
    await vi.advanceTimersByTimeAsync(10);

    expect({ later, error: publishError.value }).toEqual({ later: 'Error: HTTP 502', error: null });
  });
});
