import { inject } from 'vue';
import { DESKTOP_GATEWAY } from '#renderer/desktop/index.ts';
import { type Text, text } from '#shared/i18n/text.ts';

interface KeyHint {
  readonly keys: string;
  readonly label: Text;
}

// The keys of each step of a new project, as the keyboard of this computer names them.
export function useKeyHints(): { readonly work: readonly KeyHint[]; readonly confirmation: readonly KeyHint[] } {
  const desktop = inject(DESKTOP_GATEWAY);
  if (!desktop) throw new Error('The desktop gateway is not provided: createRendererApp() provides it.');
  return {
    work: [
      { keys: '↑↓', label: text('projects.newProject.navigateHint') },
      { keys: desktop.platform === 'darwin' ? '⌘↵' : 'Ctrl+↵', label: text('projects.newProject.quickStartHint') },
    ],
    confirmation: [
      { keys: '1–4', label: text('projects.newProject.switchHint') },
      { keys: '⌫', label: text('shared.steps.back') },
    ],
  };
}
