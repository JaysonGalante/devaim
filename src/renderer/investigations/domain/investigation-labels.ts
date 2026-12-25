import { capitalize } from '#shared/capitalize.ts';
import { type Text, rawText, text } from '#shared/i18n/text.ts';
import type { InvestigationFix } from './investigation-status.ts';

// A level that the agent gave, such as a risk: how it reads, and the color that carries its meaning.
export interface Level {
  readonly label: Text;
  readonly tone: 'success' | 'warning' | 'danger' | 'neutral';
}

const HIGH_CONFIDENCE = 75;
const MEDIUM_CONFIDENCE = 40;

export function describeConfidence(confidence: number): Level {
  if (confidence >= HIGH_CONFIDENCE) return { label: text('bug.dashboard.confidenceHigh'), tone: 'success' };
  if (confidence >= MEDIUM_CONFIDENCE) return { label: text('bug.dashboard.confidenceMedium'), tone: 'warning' };
  return { label: text('bug.dashboard.confidenceLow'), tone: 'danger' };
}

// The agent can write a risk of its own words.
export function describeRisk(risk: string): Level {
  switch (risk) {
    case 'low':
      return { label: text('bug.fix.lowRisk'), tone: 'success' };
    case 'medium':
      return { label: text('bug.fix.mediumRisk'), tone: 'warning' };
    case 'high':
      return { label: text('bug.fix.highRisk'), tone: 'danger' };
    default:
      return { label: text('bug.fix.otherRisk', { risk: capitalize(risk) }), tone: 'neutral' };
  }
}

export function describeFixTitle({ title }: Pick<InvestigationFix, 'title'>): Text {
  return title ? rawText(title) : text('bug.fix.untitled');
}
