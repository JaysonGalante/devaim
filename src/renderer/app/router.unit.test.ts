import { describe, expect, it } from 'vitest';
import { createMemoryHistory } from 'vue-router';
import { createAppRouter, readShow, toLocation } from './router.ts';
import type { ScreenShow } from './selection.ts';

describe('the routes of the window', () => {
  it.each<{ show: ScreenShow; path: string }>([
    { show: { selection: null, section: null, place: null, takesFocus: false }, path: '/' },
    { show: { selection: 'project-1', section: null, place: null, takesFocus: false }, path: '/projects/project-1' },
    { show: { selection: 'a/b?c', section: null, place: null, takesFocus: false }, path: '/projects/a%2Fb%3Fc' },
    { show: { selection: 'overview', section: null, place: null, takesFocus: false }, path: '/overview' },
    { show: { selection: 'tasks', section: null, place: null, takesFocus: false }, path: '/tasks' },
    { show: { selection: 'settings', section: null, place: null, takesFocus: false }, path: '/settings' },
    { show: { selection: 'settings', section: 'agents', place: null, takesFocus: false }, path: '/settings/agents' },
    { show: { selection: 'settings', section: 'agents', place: null, takesFocus: true }, path: '/settings/agents?focus=screen' },
    { show: { selection: 'project-1', section: null, place: null, takesFocus: true }, path: '/projects/project-1?focus=screen' },
    { show: { selection: null, section: null, place: null, takesFocus: true }, path: '/?focus=screen' },
    {
      show: { selection: 'project-1', section: null, place: { tab: 'changes', item: null }, takesFocus: false },
      path: '/projects/project-1?tab=changes',
    },
    {
      show: { selection: 'project-1', section: null, place: { tab: 'review', item: 'fresh-review' }, takesFocus: true },
      path: '/projects/project-1?focus=screen&tab=review&item=fresh-review',
    },
    { show: { selection: 'help', section: 'free-project', place: null, takesFocus: false }, path: '/help/free-project' },
  ])('give $path its own screen, both ways', async ({ show, path }) => {
    const router = createAppRouter(createMemoryHistory());

    const { fullPath } = router.resolve(toLocation(show));
    await router.push(path);

    expect({ fullPath, show: readShow(router.currentRoute.value) }).toEqual({ fullPath: path, show });
  });
});
