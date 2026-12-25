import { describe, expect, it } from 'vitest';
import { toDriStatus } from './dri-status.ts';

describe('toDriStatus', () => {
  it('reads what the agent wrote', () => {
    const file = {
      summary: 'Remind the late members.',
      specs: [{ title: 'Rate limit', status: 'partial', source: 'Product brief' }],
      questions: [
        { question: 'How many?', owner: 'Product', status: 'open', answer: '' },
        { question: 'Who?', owner: 'Legal', status: 'answered', answer: 'Team leads.' },
      ],
      updatedAt: '2026-12-25T10:00:00.000Z',
    };

    const status = toDriStatus(file);

    expect(status).toEqual({
      summary: 'Remind the late members.',
      specs: [{ key: 'Rate limit 1', title: 'Rate limit', status: 'partial', source: 'Product brief' }],
      questions: [
        { key: 'How many? 1', question: 'How many?', owner: 'Product', isAnswered: false, answer: '' },
        { key: 'Who? 1', question: 'Who?', owner: 'Legal', isAnswered: true, answer: 'Team leads.' },
      ],
      updatedAt: '2026-12-25T10:00:00.000Z',
    });
  });

  it('is empty when the agent wrote nothing in it', () => {
    expect(toDriStatus({})).toEqual({ summary: '', specs: [], questions: [], updatedAt: null });
  });

  it.each([
    { written: 'filled', status: 'filled' },
    { written: 'partial', status: 'partial' },
    { written: 'missing', status: 'missing' },
    { written: 'Filled', status: 'missing' },
    { written: undefined, status: 'missing' },
  ])('takes a spec whose state is $written as $status', ({ written, status }) => {
    expect(toDriStatus({ specs: [{ status: written }] }).specs[0]?.status).toBe(status);
  });

  it.each([undefined, null, 'closed'])('takes a question whose state is %s as left to answer', (status) => {
    expect(toDriStatus({ questions: [{ status }] }).questions[0]?.isAnswered).toBe(false);
  });

  it('gives a key of its own to each spec and to each question', () => {
    const { specs, questions } = toDriStatus({ specs: [{ title: 'Rate' }, {}, { title: 'Rate' }], questions: [{}, 'none', {}] });

    expect([specs, questions].map((list) => list.map(({ key }) => key))).toEqual([
      ['Rate 1', ' 1', 'Rate 2'],
      [' 1', ' 2'],
    ]);
  });
});
