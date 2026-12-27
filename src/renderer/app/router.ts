import { defineComponent } from 'vue';
import {
  type LocationQuery,
  type RouteLocationNamedRaw,
  type RouteLocationNormalizedLoaded,
  type Router,
  type RouterHistory,
  createRouter,
  createWebHashHistory,
} from 'vue-router';
import { type ScreenPlace, type ScreenShow, VIEW_NAMES, isView } from './selection.ts';

// AppShell draws the screens itself, from the route: <RouterView> would destroy the one that the user leaves, with its
// terminals and what its forms hold.
const DrawnByShell = defineComponent({ name: 'DrawnByShell', render: () => null });

export function createAppRouter(history: RouterHistory = createWebHashHistory()): Router {
  return createRouter({
    history,
    routes: [
      { path: '/', name: 'welcome', component: DrawnByShell },
      { path: '/projects/:projectId', name: 'project', component: DrawnByShell },
      { path: '/overview', name: 'overview', component: DrawnByShell },
      { path: '/tasks', name: 'tasks', component: DrawnByShell },
      { path: '/settings/:section?', name: 'settings', component: DrawnByShell },
      { path: '/help/:section?', name: 'help', component: DrawnByShell },
    ],
  });
}

export function toLocation({ selection, section, place, takesFocus }: ScreenShow): RouteLocationNamedRaw {
  const query = { ...(takesFocus && { focus: 'screen' }), ...(place && writePlace(place)) };
  if (selection === null) return { name: 'welcome', query };
  if (!isView(selection)) return { name: 'project', params: { projectId: selection }, query };
  return { name: selection, params: section === null ? {} : { section }, query };
}

export function readShow({ name, params, query }: RouteLocationNormalizedLoaded): ScreenShow {
  const view = VIEW_NAMES.find((candidate) => candidate === name) ?? null;
  return {
    selection: view ?? readParam(params.projectId),
    section: readParam(params.section),
    place: readPlace(query),
    takesFocus: query.focus === 'screen',
  };
}

function writePlace({ tab, item }: ScreenPlace): Record<string, string> {
  return { tab, ...(item !== null && { item }) };
}

function readPlace({ tab, item }: LocationQuery): ScreenPlace | null {
  const shownTab = readParam(tab);
  return shownTab === null ? null : { tab: shownTab, item: readParam(item) };
}

function readParam(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}
