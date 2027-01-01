import type { DevaimRequest, DevaimRequestKind } from '#shared/contract';
import { type Text, joinTexts, rawText, text } from '#shared/i18n/text.ts';

const LABELS: Record<DevaimRequestKind, Text> = {
  start: text('conversations.request.start'),
  fix: text('conversations.request.fix'),
  'implement-plan': text('conversations.plan.implementation'),
  comments: text('conversations.request.comments'),
  'pull-request': text('conversations.request.pullRequest'),
  'another-pull-request': text('conversations.request.anotherPullRequest'),
  'quick-prompt': text('quickPrompts.section'),
};

export function describeRequestKind({ kind }: DevaimRequest): Text {
  return LABELS[kind];
}

// Such as "Implement this fix · Count the users invited this month".
export function describeRequest(request: DevaimRequest): Text {
  const { subject } = request;
  return joinTexts([describeRequestKind(request), ...(subject === null ? [] : [rawText(subject)])], ' · ');
}
