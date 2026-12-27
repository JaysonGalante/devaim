import { defineComponent } from 'vue';
import {
  type RouteLocationNamedRaw,
  type RouteLocationNormalizedLoaded,
  type Router,
  type RouterHistory,
  createRouter,
  createWebHashHistory,
} from 'vue-router';
import { type ScreenShow, VIEW_NAMES, isView } from './selection.ts';

// AppShell draws the screens itself, from the route: <RouterView> would destroy the one that the user leaves, with its
// terminals and what its forms hold.
const DrawnByShell = defineComponent({ name: 'DrawnByShell', render: () => null });

export function createAppRouter(history: RouterHistory = createWebHashHistory()): Router {
  return createRouter({
    history,
    routes: [
      { path: '/', name: 'welcome', component: DrawnByShell },
      { path: '/projects/:projectId', name: 'project', component: DrawnByShell },
      { path: '/tasks', name: 'tasks', component: DrawnByShell },
      { path: '/settings/:section?', name: 'settings', component: DrawnByShell },
      { path: '/help/:section?', name: 'help', component: DrawnByShell },
    ],
  });
}

export function toLocation({ selection, section, takesFocus }: ScreenShow): RouteLocationNamedRaw {
  const query = takesFocus ? { focus: 'screen' } : {};
  if (selection === null) return { name: 'welcome', query };
  if (!isView(selection)) return { name: 'project', params: { projectId: selection }, query };
  return { name: selection, params: section === null ? {} : { section }, query };
}

export function readShow({ name, params, query }: RouteLocationNormalizedLoaded): ScreenShow {
  const view = VIEW_NAMES.find((candidate) => candidate === name) ?? null;
  return {
    selection: view ?? readParam(params.projectId),
    section: readParam(params.section),
    takesFocus: query.focus === 'screen',
  };
}

function readParam(value: string | string[] | undefined): string | null {
  return typeof value === 'string' ? value : null;
}
