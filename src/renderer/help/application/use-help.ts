import { inject } from 'vue';
import { DESKTOP_GATEWAY } from '#renderer/desktop/index.ts';
import { useLanguage } from '#renderer/shared/i18n/index.ts';
import type { Language } from '#shared/i18n/languages.ts';
import { resolveHelpImageUrl } from '../domain/help-pages.ts';

export interface Help {
  // The language of the pages, the one of the window.
  readonly language: Language;
  // The address to load an image of a page from, given its source in the Markdown.
  readonly resolveImageUrl: (source: string) => string;
  // Opens a web address of a page in the browser.
  readonly openLink: (url: string) => void;
  // Shows the folder of the log in the file manager.
  readonly openLogFolder: () => void;
}

// What the help needs from the window: its language, the address of the images of its pages, the browser and the log.
export function useHelp(): Help {
  const desktop = inject(DESKTOP_GATEWAY);
  if (!desktop) throw new Error('The desktop gateway is not provided: createRendererApp() provides it.');
  const language = useLanguage();

  return {
    language,
    resolveImageUrl: (source) => resolveHelpImageUrl(source, language, window.location.href),
    openLink: (url) => {
      void desktop.openExternal(url);
    },
    openLogFolder: () => {
      void desktop.openLogFolder();
    },
  };
}
