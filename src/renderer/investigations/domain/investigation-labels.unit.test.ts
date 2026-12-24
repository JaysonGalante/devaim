import { describe, expect, it } from 'vitest';
import { rawText, text } from '#shared/i18n/text.ts';
import { describeConfidence, describeFixTitle, describeRisk } from './investigation-labels.ts';

describe('describeConfidence', () => {
  it.each([
    { confidence: 100, label: text('bug.dashboard.confidenceHigh'), tone: 'success' },
    { confidence: 75, label: text('bug.dashboard.confidenceHigh'), tone: 'success' },
    { confidence: 74, label: text('bug.dashboard.confidenceMedium'), tone: 'warning' },
    { confidence: 40, label: text('bug.dashboard.confidenceMedium'), tone: 'warning' },
    { confidence: 39, label: text('bug.dashboard.confidenceLow'), tone: 'danger' },
    { confidence: 0, label: text('bug.dashboard.confidenceLow'), tone: 'danger' },
  ])('says how high $confidence is', ({ confidence, label, tone }) => {
    expect(describeConfidence(confidence)).toEqual({ label, tone });
  });
});

describe('describeRisk', () => {
  it.each([
    { risk: 'low', label: text('bug.fix.lowRisk'), tone: 'success' },
    { risk: 'medium', label: text('bug.fix.mediumRisk'), tone: 'warning' },
    { risk: 'high', label: text('bug.fix.highRisk'), tone: 'danger' },
    { risk: 'very high', label: text('bug.fix.otherRisk', { risk: 'Very high' }), tone: 'neutral' },
  ])('says that the risk is $risk', ({ risk, label, tone }) => {
    expect(describeRisk(risk)).toEqual({ label, tone });
  });
});

describe('describeFixTitle', () => {
  it.each([
    { title: 'Raise the limit', expected: rawText('Raise the limit') },
    { title: '', expected: text('bug.fix.untitled') },
  ])('names a fix titled "$title"', ({ title, expected }) => {
    expect(describeFixTitle({ title })).toEqual(expected);
  });
});
