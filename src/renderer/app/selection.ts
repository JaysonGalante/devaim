// What the window shows beside the sidebar: a project, by its id, a view, or the welcome for null.
export type Selection = string | null;

export const VIEW_NAMES = ['overview', 'tasks', 'settings', 'help'] as const;

export type ViewName = (typeof VIEW_NAMES)[number];

// How a view last showed: a new object each time, so that the view tells a show from the one before it.
export interface ViewShow {
  // Whether the view takes the focus, such as after a link from elsewhere. Settings gives it to the name of its section.
  readonly takesFocus: boolean;
}

// A tab of a project, a document or a terminal, and what it opens there, if the show asks for something.
export interface ScreenPlace {
  readonly tab: string;
  readonly item: string | null;
}

// What the window shows, and how.
export interface ScreenShow extends ViewShow {
  readonly selection: Selection;
  // The section of a view split into sections. Null for the first one, and for the other screens.
  readonly section: string | null;
  // Where a project opens. Null as the user left it.
  readonly place: ScreenPlace | null;
}

export function isView(selection: Selection): selection is ViewName {
  return VIEW_NAMES.some((name) => name === selection);
}

// The screen that the window opens on: the one shown last, unless its project is gone, or else the latest project.
export function chooseFirstSelection(last: string | null, projects: ReadonlyArray<{ readonly id: string }>): Selection {
  if (last !== null && (isView(last) || projects.some(({ id }) => id === last))) return last;
  return projects[0]?.id ?? null;
}
