import { h } from '#renderer/shared/dom.ts';
import { createIslandPanel } from '#renderer/shared/island-panel.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import type { Project } from '#shared/contract';
import { createConfluencePages } from './confluence-pages.ts';
import { DriStatusView } from './index.ts';

// The Dashboard tab of a DRI project: what the agent says of the feature, over the Confluence pages, which are not in Vue
// yet.
export function createDriDashboard(project: Project): Panel {
  const status = createIslandPanel(DriStatusView, ({ isShown }) => ({ projectId: project.id, isShown }));
  return {
    ...status,
    element: h('div', { class: 'dashboard panel-scroll' }, status.element, createConfluencePages(project).element),
  };
}
