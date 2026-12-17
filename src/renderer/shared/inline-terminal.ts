import { type Text, text } from '#shared/i18n/text.ts';
import { h, setChildren, setText } from './dom.ts';
import { type TerminalPanel, createTerminalPanel } from './terminal-panel.ts';

export function createInlineTerminal({ onExit }: { onExit?: (kind: string, exitCode: number) => void } = {}) {
  let panel: TerminalPanel | null = null;
  let currentKind: string | null = null;
  const hint = h('p', { class: 'field-hint', hidden: true });
  const area = h('div', { class: 'inline-terminal' });
  const element = h(
    'div',
    { class: 'inline-terminal-block', role: 'region', 'aria-label': text('shared.terminal.inlineLabel'), hidden: true },
    hint,
    area,
  );

  return {
    element,
    async run(kind: string, hintText?: Text | string): Promise<void> {
      if (panel && currentKind !== kind) {
        await panel.dispose();
        panel = null;
      }
      currentKind = kind;
      if (!panel) {
        panel = createTerminalPanel({ projectId: null, kind });
        panel.onExit((exitCode) => onExit?.(kind, exitCode));
        setChildren(area, panel.element);
      }
      setText(hint, hintText ?? '');
      hint.hidden = !hintText;
      element.hidden = false;
      panel.onShow();
      await panel.restart();
    },
  };
}
