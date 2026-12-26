import { describe, expect, it, vi } from 'vitest';
import type { AssignedIssues, InvokeApi } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateAssignedIssues, generateAssignedItem } from '#test-support/generators/assigned-issues.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { useWorkList } from './use-work-list.ts';

const [LOGIN, IMPORT, EXPORT] = ['Fix the login', 'CSV import', 'CSV export'].map((title, index) =>
  generateAssignedItem({ title, updatedAt: `2026-12-1${String(9 - index)}T10:00:00Z` }),
) as [ReturnType<typeof generateAssignedItem>, ReturnType<typeof generateAssignedItem>, ReturnType<typeof generateAssignedItem>];
const ASSIGNED = generateAssignedIssues({ github: { items: [LOGIN, IMPORT, EXPORT] } });

async function openList(fetchAssignedIssues: InvokeApi['fetchAssignedIssues'] = () => Promise.resolve(ASSIGNED)) {
  const app = createScreenApp({ devaim: createFakeDevaim({ fetchAssignedIssues }) });
  const list = await app.mountComposable(() => useWorkList());
  return list;
}

const waitForNotice = (list: ReturnType<typeof useWorkList>) =>
  vi.waitFor(() => {
    expect(list.notice.value).not.toBeNull();
  });

describe('useWorkList', () => {
  it('takes the first row, until the user moves to another one, and the first again once they type', async () => {
    const list = await openList();
    await waitForNotice(list);

    const first = list.activeId.value;
    list.activeId.value = EXPORT.reference;
    const moved = list.activeId.value;
    list.typed.value = 'csv';
    const typed = list.activeId.value;

    expect({ first, moved, typed }).toEqual({ first: LOGIN.reference, moved: EXPORT.reference, typed: IMPORT.reference });
  });

  it('goes back to the first row when the one the user moved to leaves the list', async () => {
    const { call, answers } = answerWhenTold<[], AssignedIssues>();
    const list = await openList(call);
    list.activeId.value = 'title';
    const alone = list.activeId.value;
    list.activeId.value = 'https://github.com/acme/demo/issues/gone';
    answers[0]?.resolve(ASSIGNED);
    await waitForNotice(list);

    expect({ alone, gone: list.activeId.value }).toEqual({ alone: 'title', gone: LOGIN.reference });
  });

  it('offers the title alone while devaim reads the issues, and says nothing of them', async () => {
    const list = await openList(answerWhenTold<[], AssignedIssues>().call);

    list.typed.value = 'Spike';

    expect({ rows: list.rows.value, notice: list.notice.value, active: list.activeId.value }).toEqual({
      rows: [{ kind: 'title', id: 'title', title: 'Spike' }],
      notice: null,
      active: 'title',
    });
  });

  it('says what to do when nothing is assigned, and why devaim cannot tell', async () => {
    const empty = await openList(() => Promise.resolve(generateAssignedIssues()));
    await waitForNotice(empty);
    const failed = await openList(() => Promise.reject(new Error('EPIPE')));
    await vi.waitFor(() => {
      expect(failed.readError.value).not.toBeNull();
    });

    expect({ hint: empty.notice.value?.hint, error: failed.readError.value }).toEqual({
      hint: text('projects.newProject.nothingAssigned'),
      error: new Error('EPIPE'),
    });
  });
});
