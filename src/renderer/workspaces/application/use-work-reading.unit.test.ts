import { describe, expect, it } from 'vitest';
import type { InvokeApi, IssuePreview } from '#shared/contract';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateAssignedItem } from '#test-support/generators/assigned-issues.ts';
import { generateIssuePreview } from '#test-support/generators/issue.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import type { WorkRow } from '../domain/work-choice.ts';
import { useWorkReading } from './use-work-reading.ts';

const ITEM = generateAssignedItem({ reference: 'https://github.com/acme/demo/issues/101' });
const ASSIGNED: WorkRow = { kind: 'assigned', id: ITEM.reference, item: ITEM, origin: ITEM.context, suggestedType: null };
const NAMED: WorkRow = { kind: 'reference', id: 'reference', value: '#7', reference: { source: 'github', repo: null, number: 7 } };
const TITLE: WorkRow = { kind: 'title', id: 'title', title: 'Spike' };

async function openReading() {
  const issue = answerWhenTold<Parameters<InvokeApi['fetchIssuePreview']>, IssuePreview>();
  const title = answerWhenTold<Parameters<InvokeApi['buildTitlePreview']>, IssuePreview>();
  const app = createScreenApp({ devaim: createFakeDevaim({ fetchIssuePreview: issue.call, buildTitlePreview: title.call }) });
  return { issue, title, reading: await app.mountComposable(() => useWorkReading()) };
}

describe('useWorkReading', () => {
  it.each([
    { row: ASSIGNED, issueCalls: [['https://github.com/acme/demo/issues/101', 'web']], titleCalls: [] },
    { row: NAMED, issueCalls: [['#7', 'web']], titleCalls: [] },
    { row: TITLE, issueCalls: [], titleCalls: [['Spike', 'web']] },
  ])('reads the issue of the row $row.kind from the repository chosen', async ({ row, issueCalls, titleCalls }) => {
    const { issue, title, reading } = await openReading();
    const preview = generateIssuePreview();

    const read = reading.read(row, 'web');
    const during = reading.readingId.value;
    (issue.answers[0] ?? title.answers[0])?.resolve(preview);

    expect(await read).toBe(preview);
    expect({ during, after: reading.readingId.value, issue: issue.call.mock.calls, title: title.call.mock.calls }).toEqual({
      during: row.id,
      after: null,
      issue: issueCalls,
      title: titleCalls,
    });
  });

  it('gives the last issue taken only, however late the one before answers', async () => {
    const { issue, reading } = await openReading();
    const [first, second] = [generateIssuePreview(), generateIssuePreview()];

    const reads = [reading.read(ASSIGNED, 'web'), reading.read(NAMED, 'web')];
    issue.answers[0]?.resolve(first);
    const late = await reads[0];
    const during = reading.readingId.value;
    issue.answers[1]?.resolve(second);

    expect({ late, during, last: await reads[1] }).toEqual({ late: null, during: 'reference', last: second });
  });

  it('gives nothing once the user did something else, not even an error', async () => {
    const { issue, reading } = await openReading();

    const reads = [reading.read(ASSIGNED, 'web')];
    reading.forget();
    issue.answers[0]?.resolve(generateIssuePreview());
    reads.push(reading.read(NAMED, 'web'));
    reading.forget();
    issue.answers[1]?.reject(new Error('HTTP 502'));

    expect({ read: await Promise.all(reads), error: reading.error.value, failures: reading.failures.value }).toEqual({
      read: [null, null],
      error: null,
      failures: 0,
    });
  });

  it('says why an issue cannot be read, until the next one, and counts the failures', async () => {
    const { issue, reading } = await openReading();

    const first = reading.read(NAMED, 'web');
    issue.answers[0]?.reject(new Error('HTTP 404'));
    await first;
    const failed = { error: reading.error.value, failures: reading.failures.value, readingId: reading.readingId.value };
    const second = reading.read(NAMED, 'web');
    const during = reading.error.value;
    issue.answers[1]?.reject(new Error('HTTP 404'));
    await second;

    expect({ failed, during, failures: reading.failures.value }).toEqual({
      failed: { error: new Error('HTTP 404'), failures: 1, readingId: null },
      during: null,
      failures: 2,
    });
  });
});
