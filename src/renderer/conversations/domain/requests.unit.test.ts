import { describe, expect, it } from 'vitest';
import type { AgentQuestion } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { generateQuestionRequest } from '#test-support/generators/conversation.ts';
import { type AnswerDraft, buildAnswers, buildEmptyDraft, describePermission } from './requests.ts';

const [QUESTION] = generateQuestionRequest().questions as [AgentQuestion];
const EMPTY: AnswerDraft = { chosen: [], isOwn: false, words: '' };

describe('describePermission()', () => {
  it.each([
    { action: 'shell', title: text('conversations.permission.command') },
    { action: 'edit', title: text('conversations.permission.edit') },
    { action: 'webfetch', title: text('conversations.permission.web') },
    { action: 'external_directory', title: text('conversations.permission.outside') },
    { action: 'trello_move_card', title: text('conversations.permission.other', { action: 'trello_move_card' }) },
  ])('says what the agent asks to do with $action', ({ action, title }) => {
    expect(describePermission({ action })).toEqual(title);
  });
});

describe('buildEmptyDraft()', () => {
  it('has the user write the answer to a question without options', () => {
    expect([QUESTION, { ...QUESTION, options: [] }].map(buildEmptyDraft)).toEqual([EMPTY, { ...EMPTY, isOwn: true }]);
  });
});

describe('buildAnswers()', () => {
  it.each([
    { title: 'an option', draft: { ...EMPTY, chosen: ['Sent'] }, answers: ['Sent'] },
    { title: 'options and words', draft: { chosen: ['Sent'], isOwn: true, words: ' Both ' }, answers: ['Sent', 'Both'] },
    {
      title: 'an option, without the words that the user gave up',
      draft: { chosen: ['Sent'], isOwn: false, words: 'Both' },
      answers: ['Sent'],
    },
  ])('sends $title', ({ draft, answers }) => {
    expect(buildAnswers([QUESTION], { [QUESTION.id]: draft })).toEqual({ [QUESTION.id]: answers });
  });

  it.each([
    { title: 'nothing is chosen', draft: EMPTY },
    { title: 'the words are blank', draft: { ...EMPTY, isOwn: true, words: '  ' } },
  ])('has nothing to send while $title, even when another question has its answer', ({ draft }) => {
    const other = { ...QUESTION, id: 'q1' };

    expect(buildAnswers([QUESTION, other], { [QUESTION.id]: { ...EMPTY, chosen: ['Sent'] }, q1: draft })).toBeNull();
  });
});
