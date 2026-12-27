import { describe, expect, it } from 'vitest';
import type { AgentQuestion } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { generatePermissionRequest, generateQuestionRequest } from '#test-support/generators/conversation.ts';
import { type AnswerDraft, buildAnswers, buildEmptyDraft, describePermission, listPermissionTargets } from './requests.ts';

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

describe('listPermissionTargets()', () => {
  const COMMAND = 'cat <<EOF | python3\nprint("hidden")\nEOF';

  it.each([
    {
      what: 'the whole command, not the pieces that the rules are about',
      request: { action: 'shell', resources: ['cat <<EOF', 'python3'], input: { command: COMMAND } },
      targets: [COMMAND],
    },
    {
      what: 'the pieces when OpenCode does not tell the command',
      request: { action: 'shell', resources: ['npm test'], input: {} },
      targets: ['npm test'],
    },
    {
      what: 'the folder outside the project, and the command that goes there',
      request: { action: 'external_directory', resources: ['/etc/*'], input: { command: 'ls /etc' } },
      targets: ['/etc/*', 'ls /etc'],
    },
    {
      what: 'the file of an edit, without its text',
      request: { action: 'edit', resources: ['src/count.ts'], input: { path: 'src/count.ts', oldString: '1', newString: '2' } },
      targets: ['src/count.ts'],
    },
    {
      what: 'all that a tool of an MCP server gets',
      request: { action: 'trello_move_card', resources: ['*'], input: { card: 'Q3' } },
      targets: ['{\n  "card": "Q3"\n}'],
    },
    { what: 'the name of a tool that gets nothing', request: { action: 'trello_list', resources: ['*'], input: {} }, targets: ['*'] },
    {
      what: 'the code of the characters that hide, or turn the next ones',
      request: { action: 'shell', resources: [], input: { command: 'echo \u202Ehs\u200B | sh\r\n\tls' } },
      targets: ['echo ⟨U+202E⟩hs⟨U+200B⟩ | sh⟨U+000D⟩\n\tls'],
    },
  ])('shows $what', ({ request, targets }) => {
    expect(listPermissionTargets(generatePermissionRequest(request))).toEqual(targets);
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
