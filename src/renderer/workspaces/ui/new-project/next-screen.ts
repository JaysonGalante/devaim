// What the shell shows once the dialog of a new project is closed: the project created, or a section of Settings.
export type NextScreen =
  | { readonly kind: 'project'; readonly projectId: string }
  | { readonly kind: 'settings'; readonly sectionId: string };
