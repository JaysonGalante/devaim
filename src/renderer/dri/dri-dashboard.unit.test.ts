import { within } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { connectIslands, connectWindowData } from '#renderer/shared/window-data.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { createDriDashboard } from './dri-dashboard.ts';

describe('createDriDashboard', () => {
  it('shows the status over the Confluence pages, and stops to follow it once the workspace closes', async () => {
    const devaim = createFakeDevaim({ readDevaimFile: () => Promise.resolve('{ "summary": "Remind the late members." }') });
    const { data, islands } = createScreenApp({ devaim });
    connectWindowData(data);
    connectIslands(islands.mount);
    const { element, onShow, dispose } = createDriDashboard(generateProject({ type: 'dri', confluencePageId: null }));
    const listTitles = () =>
      within(element)
        .getAllByRole('heading')
        .map((title) => title.textContent);

    onShow?.();
    await vi.waitFor(() => within(element).getByText('Remind the late members.'));
    const whileShown = listTitles();
    await dispose?.();
    await nextTick();

    expect([whileShown, listTitles()]).toEqual([
      ['Feature summary', 'Specs', 'Questions left to answer0', 'Confluence pages'],
      ['Confluence pages'],
    ]);
  });
});
