declare module 'turndown-plugin-gfm' {
  import type TurndownService from 'turndown';

  const turndownPluginGfm: { gfm: TurndownService.Plugin };
  export default turndownPluginGfm;
}

declare module '*.md' {
  const content: string;
  export default content;
}

declare module '*.svg' {
  const dataUrl: string;
  export default dataUrl;
}

declare module '*.css';
