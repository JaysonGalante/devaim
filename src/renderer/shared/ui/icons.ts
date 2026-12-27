// The icons of the window, drawn on a 16 × 16 grid: a line is stroked in the text color, a dot is filled with it.
export type IconShape = { readonly line: string } | { readonly dot: readonly [cx: number, cy: number, radius: number] };

const FOLDER = 'M1.75 4.25c0-.83.67-1.5 1.5-1.5h2.9l1.5 1.5h5.1c.83 0 1.5.67 1.5 1.5v6c0 .83-.67 1.5-1.5 1.5H3.25c-.83 0-1.5-.67-1.5-1.5z';

export const ICONS = {
  chevron: [{ line: 'M6 4l4 4-4 4' }],
  'arrow-left': [{ line: 'M13 8H3M7 4L3 8l4 4' }],
  'arrow-right': [{ line: 'M3 8h10M9 4l4 4-4 4' }],
  enter: [{ line: 'M13 3.5V8a1.5 1.5 0 0 1-1.5 1.5H3M6 6.5l-3 3 3 3' }],
  close: [{ line: 'M4 4l8 8M12 4l-8 8' }],
  warning: [{ line: 'M8 2.5L14.25 13.25H1.75zM8 6.5v3' }, { dot: [8, 11.4, 0.8] }],
  branch: [
    { line: 'M4.5 5.5v5M11.5 5.5v.75A2.75 2.75 0 0 1 8.75 9H7.25A2.75 2.75 0 0 0 4.5 11' },
    { dot: [4.5, 3.75, 1.75] },
    { dot: [4.5, 12.25, 1.75] },
    { dot: [11.5, 3.75, 1.75] },
  ],
  sparkle: [{ line: 'M8 2l1.5 4.5L14 8l-4.5 1.5L8 14l-1.5-4.5L2 8l4.5-1.5z' }],
  folder: [{ line: FOLDER }],
  'folder-plus': [{ line: FOLDER }, { line: 'M8 7v4M6 9h4' }],
  plus: [{ line: 'M8 3v10M3 8h10' }],
  search: [{ line: 'M11.25 7a4.25 4.25 0 1 1-8.5 0 4.25 4.25 0 0 1 8.5 0zM10.25 10.25l3 3' }],
  comment: [{ line: 'M2.75 3.25h10.5v7.5H7l-3 2.5v-2.5H2.75z' }],
  bell: [{ line: 'M4 11.5V7a4 4 0 0 1 8 0v4.5l1 1H3zM6.5 14a1.5 1.5 0 0 0 3 0' }],
  refresh: [{ line: 'M13.25 8a5.25 5.25 0 1 1-1.54-3.71L13.25 5.8M13.25 2.6v3.2h-3.2' }],
  more: [{ dot: [3.5, 8, 1.3] }, { dot: [8, 8, 1.3] }, { dot: [12.5, 8, 1.3] }],
  'collapse-all': [{ line: 'M4.5 2.5L8 6l3.5-3.5M4.5 13.5L8 10l3.5 3.5' }],
  'expand-all': [{ line: 'M4.5 6L8 2.5 11.5 6M4.5 10L8 13.5l3.5-3.5' }],
} as const satisfies Record<string, readonly IconShape[]>;

export type IconName = keyof typeof ICONS;
