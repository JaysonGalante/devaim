import { describe, expect, it } from 'vitest';
import { rawText, text } from '#shared/i18n/text.ts';
import { describeQuestion, describeSpec } from './check-items.ts';

describe('describeSpec', () => {
  it.each([
    { source: 'Product brief', detail: rawText('Product brief') },
    { source: '', detail: null },
  ])('says where a spec is written: "$source"', ({ source, detail }) => {
    expect(describeSpec({ key: 'Rate 1', title: 'Rate', status: 'filled', source }).detail).toEqual(detail);
  });
});

describe('describeQuestion', () => {
  it.each([
    { isAnswered: false, owner: 'Legal', answer: 'Yes.', detail: text('dri.dashboard.askOwner', { owner: 'Legal' }) },
    { isAnswered: false, owner: '', answer: 'Yes.', detail: null },
    { isAnswered: true, owner: 'Legal', answer: 'Yes.', detail: rawText('Yes.') },
    { isAnswered: true, owner: 'Legal', answer: '', detail: null },
  ])('says who can answer, or the answer: $isAnswered, "$owner", "$answer"', ({ isAnswered, owner, answer, detail }) => {
    expect(describeQuestion({ key: 'Who? 1', question: 'Who?', isAnswered, owner, answer }).detail).toEqual(detail);
  });
});
