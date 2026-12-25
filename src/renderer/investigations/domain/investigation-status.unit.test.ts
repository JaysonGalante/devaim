import { describe, expect, it } from 'vitest';
import { toInvestigationStatus } from './investigation-status.ts';

describe('toInvestigationStatus', () => {
  it('reads what the agent wrote', () => {
    const file = {
      status: 'investigating',
      confidence: 60,
      confidenceReason: 'The code shows it.',
      rootCause: 'The import counts one batch only.',
      fixes: [{ id: 'raise', title: 'Raise the limit', summary: 'One line.', effort: 's', risk: 'Low', details: '## Files' }],
      updatedAt: '2026-12-24T10:00:00.000Z',
    };

    const status = toInvestigationStatus(file);

    expect(status).toEqual({
      confidence: 60,
      confidenceReason: 'The code shows it.',
      rootCause: 'The import counts one batch only.',
      fixes: [
        { key: 'raise 1', id: 'raise', title: 'Raise the limit', summary: 'One line.', effort: 'S', risk: 'low', details: '## Files' },
      ],
      updatedAt: '2026-12-24T10:00:00.000Z',
    });
  });

  it('is empty when the agent wrote nothing in it', () => {
    const status = toInvestigationStatus({});

    expect(status).toEqual({ confidence: null, confidenceReason: '', rootCause: '', fixes: [], updatedAt: null });
  });

  it.each([
    { written: 0, confidence: 0 },
    { written: '85', confidence: 85 },
    { written: 59.6, confidence: 60 },
    { written: 140, confidence: 100 },
    { written: -3, confidence: 0 },
    { written: null, confidence: null },
    { written: '', confidence: null },
    { written: ' ', confidence: null },
    { written: [], confidence: null },
    { written: true, confidence: null },
    { written: 'high', confidence: null },
  ])('rates the confidence $written as $confidence', ({ written, confidence }) => {
    expect(toInvestigationStatus({ confidence: written }).confidence).toBe(confidence);
  });

  it.each([
    { written: '2026-12-24', updatedAt: '2026-12-24' },
    { written: 'this morning', updatedAt: null },
    { written: null, updatedAt: null },
  ])('takes $written as the date $updatedAt', ({ written, updatedAt }) => {
    expect(toInvestigationStatus({ updatedAt: written }).updatedAt).toBe(updatedAt);
  });

  it('gives an id to a fix that has none, and tells apart those that share one', () => {
    const { fixes } = toInvestigationStatus({ fixes: [{ id: 'raise' }, 'not a fix', { id: 'raise' }, { title: 'No id' }, { id: 7 }] });

    expect(fixes.map(({ id, key }) => ({ id, key }))).toEqual([
      { id: 'raise', key: 'raise 1' },
      { id: 'raise', key: 'raise 2' },
      { id: 'fix-3', key: 'fix-3 1' },
      { id: '7', key: '7 1' },
    ]);
  });

  it.each([undefined, null, 42, ['## Files']])('has no details when the agent wrote %s', (details) => {
    expect(toInvestigationStatus({ fixes: [{ details }] }).fixes[0]?.details).toBe('');
  });
});
