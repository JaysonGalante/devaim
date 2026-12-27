import { screen } from '@testing-library/vue';
import { expect, it, vi } from 'vitest';
import { projectsQuery } from '#renderer/projects/index.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generatePageNode } from '#test-support/generators/page-node.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { DriDashboardView } from '../index.ts';

it('shows what the agent says of the feature over the Confluence pages, once the tab shows', async () => {
  const project = generateProject({ type: 'dri', confluencePageId: '100' });
  const tree = { syncedAt: new Date().toISOString(), root: generatePageNode({ id: '100', title: 'Spec' }) };
  const devaim = createFakeDevaim({
    readDevaimFile: () => Promise.resolve('{ "summary": "Remind the late members." }'),
    readConfluenceTree: () => Promise.resolve(tree),
  });
  const app = createScreenApp({ devaim });
  app.data.queryClient.setQueryData(projectsQuery(devaim).queryKey, [project]);
  const { host, mounted } = await app.mountScreen(DriDashboardView, { projectId: project.id, isShown: false });
  const readsWhileHidden = devaim.readDevaimFile.mock.calls.length + devaim.readConfluenceTree.mock.calls.length;

  mounted.update({ projectId: project.id, isShown: true });
  await vi.waitFor(() => screen.getByText('Remind the late members.'));
  await vi.waitFor(() => screen.getByRole('button', { name: 'Spec' }));

  expect({
    readsWhileHidden,
    titles: screen.getAllByRole('heading', { level: 2 }).map(({ textContent }) => textContent),
    issues: await listAxeViolations(host),
  }).toEqual({
    readsWhileHidden: 0,
    titles: ['Feature summary', 'Specs', 'Questions left to answer0', 'Confluence pages'],
    issues: [],
  });
});
