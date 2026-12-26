// What the window shows beside the sidebar: a project, by its id, a view, or the welcome for null.
export type Selection = string | null;

export const VIEW_NAMES = ['tasks', 'settings', 'help'] as const;

export type ViewName = (typeof VIEW_NAMES)[number];

export function isView(selection: Selection): selection is ViewName {
  return VIEW_NAMES.some((name) => name === selection);
}
