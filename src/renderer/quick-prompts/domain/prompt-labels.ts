import type { QuickPromptSummary } from '#shared/contract';
import { UnreachableCaseError } from '#shared/errors.ts';
import { type Text, rawText, text } from '#shared/i18n/text.ts';

export function promptTitle(prompt: QuickPromptSummary): Text {
  return prompt.title === null ? text('quickPrompts.new') : rawText(prompt.title);
}

export function promptContextLabel({ context }: QuickPromptSummary): Text {
  switch (context.kind) {
    case 'none':
      return text('quickPrompts.none');
    case 'project':
    case 'repository':
      return rawText(context.label);
    default:
      throw new UnreachableCaseError(context);
  }
}
