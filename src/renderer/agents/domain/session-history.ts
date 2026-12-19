import type { SessionSummary } from '#shared/contract';
import { type Text, rawText, text } from '#shared/i18n/text.ts';

// The title of a session as the History shows it, and as the confirmation of its deletion names it: OpenCode gives a
// session its title after the first message.
export function describeSessionTitle(session: SessionSummary): Text {
  return session.title ? rawText(session.title) : text('settings.history.untitledSession');
}
