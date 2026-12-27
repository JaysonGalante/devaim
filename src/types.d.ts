// Story, Variant and the Hst* controls that Histoire registers for the *.story.vue files of shared/ui.
/// <reference types="@histoire/plugin-vue/components" />

declare module 'turndown-plugin-gfm' {
  import type TurndownService from 'turndown';

  const turndownPluginGfm: { gfm: TurndownService.Plugin };
  export default turndownPluginGfm;
}

declare module '*.md' {
  const content: string;
  export default content;
}

// The source of a file, as text.
declare module '*?raw' {
  const source: string;
  export default source;
}

declare module '*.svg' {
  const dataUrl: string;
  export default dataUrl;
}

// An SVG file drawn in the page as a component (scripts/svg-icon-plugin.ts).
declare module '*.svg?component' {
  import type { Component } from 'vue';

  const icon: Component;
  export default icon;
}

declare module '*.css';
declare module '*.scss';

// Keeps typescript-eslint's projectService aware of .vue imports while vue-tsc resolves real SFC types.
declare module '*.vue' {
  import type { DefineComponent } from 'vue';

  const component: DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>;
  export default component;
}
