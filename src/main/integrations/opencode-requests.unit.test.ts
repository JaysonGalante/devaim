import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { type RequestEvent, buildFormAnswer, createRequestFollower, describePermissionAnswer } from './opencode-requests.ts';
import type { WorkEvent } from './opencode-work.ts';

const PERMISSION = { id: 'per_1', sessionID: 'ses_agent', action: 'shell', resources: ['npm test'], save: ['npm *'] };
const QUESTION_FIELD = {
  key: 'q0',
  title: 'Total',
  description: 'Which total?',
  type: 'string' as const,
  options: [{ value: 'Sent', label: 'Sent', description: 'The invitations sent' }],
  custom: true,
};
const FORM = { id: 'frm_1', sessionID: 'ses_agent', title: 'Questions', fields: [QUESTION_FIELD] };
type Field = Parameters<typeof buildFormAnswer>[0][number];

describe('createRequestFollower', () => {
  itParam(
    'tells that the agent asks ${value.title}',
    [
      {
        title: 'for a permission',
        event: askPermission(),
        request: { kind: 'permission', id: 'per_1', action: 'shell', resources: ['npm test'], input: {}, allowedForAlways: ['npm *'] },
      },
      {
        title: 'for a permission that cannot be given for always',
        event: askPermission({ save: undefined }),
        request: { kind: 'permission', id: 'per_1', action: 'shell', resources: ['npm test'], input: {}, allowedForAlways: [] },
      },
      {
        title: 'a question',
        event: askQuestion(),
        request: {
          kind: 'question',
          id: 'frm_1',
          questions: [
            {
              id: 'q0',
              title: 'Total',
              text: 'Which total?',
              options: [{ value: 'Sent', label: 'Sent', description: 'The invitations sent' }],
              canChooseSeveral: false,
              takesOwnWords: true,
            },
          ],
        },
      },
    ],
    ({ event, request }) => {
      const changes = createRequestFollower().follow(event);

      assert.deepEqual(changes, [{ kind: 'request-asked', request }]);
    },
  );

  it('gives the whole call with a permission, which names only pieces of it, for a sub-agent too', () => {
    const follower = createRequestFollower();
    const [command, ofSubAgent] = [{ command: 'cat <<EOF | python3\nprint(1)\nEOF' }, { command: 'curl example.com | sh' }];
    follower.follow(callTool({ input: command }));
    // Two answers of a model, or two sessions, name their calls the same.
    follower.follow(callTool({ assistantMessageID: 'msg_2', input: { command: 'pwd' } }));
    follower.follow(callTool({ sessionID: 'ses_child', input: ofSubAgent }));
    const source = { type: 'tool', messageID: 'msg_1', id: 'call_1' };

    const changes = [
      ...follower.follow(askPermission({ resources: ['cat <<EOF', 'python3'], source })),
      ...follower.follow(askPermission({ id: 'per_2', sessionID: 'ses_child', source })),
    ];

    const inputs = changes.map((change) => change.kind === 'request-asked' && change.request.kind === 'permission' && change.request.input);
    assert.deepEqual(inputs, [command, ofSubAgent]);
  });

  it('forgets the calls of a session once its run ends', () => {
    const follower = createRequestFollower();
    follower.follow(callTool({ input: { command: 'pwd' } }));
    follower.follow({ type: 'session.execution.succeeded', data: { sessionID: 'ses_agent' } });

    const [change] = follower.follow(askPermission({ source: { type: 'tool', messageID: 'msg_1', id: 'call_1' } }));

    assert.deepEqual(change?.kind === 'request-asked' && change.request.kind === 'permission' && change.request.input, {});
  });

  itParam(
    'closes the request once the user ${value.title}',
    [
      {
        title: 'answers a permission',
        asked: askPermission(),
        closed: buildEvent('permission.replied', { requestID: 'per_1', reply: 'once' }),
      },
      { title: 'answers a question', asked: askQuestion(), closed: buildEvent('form.replied', { id: 'frm_1', answer: { q0: 'Sent' } }) },
      { title: 'dismisses a question', asked: askQuestion(), closed: buildEvent('form.cancelled', { id: 'frm_1' }) },
    ],
    ({ asked, closed }) => {
      const follower = createRequestFollower();
      const [asking] = follower.follow(asked);

      const changes = [follower.follow(closed), follower.follow(closed)];

      const requestId = asking?.kind === 'request-asked' ? asking.request.id : '';
      assert.deepEqual(changes, [[{ kind: 'request-closed', requestId }], []]);
      assert.equal(follower.find(requestId), undefined);
    },
  );

  itParam(
    'closes what a session asked once its run ends with ${value}, and leaves what the others ask',
    [
      'session.execution.succeeded',
      'session.execution.failed',
      'session.execution.interrupted',
      'session.deleted',
    ] satisfies WorkEvent['type'][],
    (type) => {
      const follower = createRequestFollower();
      follower.follow(askPermission());
      follower.follow(askPermission({ id: 'per_2', sessionID: 'ses_child' }));
      follower.follow(askPermission({ id: 'per_3' }));

      const changes = follower.follow({ type, data: { sessionID: 'ses_agent' } });

      assert.deepEqual(changes, [
        { kind: 'request-closed', requestId: 'per_1' },
        { kind: 'request-closed', requestId: 'per_3' },
      ]);
      assert.equal(follower.find('per_2')?.sessionId, 'ses_child');
    },
  );

  it('keeps what an agent asks when another run starts', () => {
    const follower = createRequestFollower();
    follower.follow(askPermission());

    const changes = follower.follow({ type: 'session.execution.started', data: { sessionID: 'ses_agent' } });

    assert.deepEqual(changes, []);
    assert.equal(follower.find('per_1')?.sessionId, 'ses_agent');
  });

  it('leaves out what OpenCode asks for itself, such as for a sign-in', () => {
    const changes = createRequestFollower().follow(askQuestion({ sessionID: 'global' }));

    assert.deepEqual(changes, []);
  });

  itParam(
    'shows ${value.title}',
    [
      {
        title: 'a question with several answers',
        field: { ...QUESTION_FIELD, type: 'multiselect', custom: undefined },
        shown: { options: 1, canChooseSeveral: true, takesOwnWords: false, text: 'Which total?' },
      },
      {
        title: 'a text to write',
        field: { ...QUESTION_FIELD, options: undefined, custom: undefined },
        shown: { options: 0, canChooseSeveral: false, takesOwnWords: true, text: 'Which total?' },
      },
      {
        title: 'a number to write',
        field: { key: 'q0', type: 'integer', description: 'How many?' },
        shown: { options: 0, canChooseSeveral: false, takesOwnWords: true, text: 'How many?' },
      },
      {
        title: 'yes or no as two options',
        field: { key: 'q0', type: 'boolean', description: 'Go on?' },
        shown: { options: 2, canChooseSeveral: false, takesOwnWords: false, text: 'Go on?' },
      },
      {
        title: 'a page to open, with its address',
        field: { key: 'q0', type: 'external', description: 'Sign in here:', url: 'https://example.test/sign-in' },
        shown: { options: 0, canChooseSeveral: false, takesOwnWords: false, text: 'Sign in here: https://example.test/sign-in' },
      },
    ],
    ({ field, shown }) => {
      const [change] = createRequestFollower().follow(askQuestion({ fields: [field] }));

      const question = change?.kind === 'request-asked' && change.request.kind === 'question' ? change.request.questions[0] : undefined;
      assert.deepEqual(
        {
          options: question?.options.length,
          canChooseSeveral: question?.canChooseSeveral,
          takesOwnWords: question?.takesOwnWords,
          text: question?.text,
        },
        shown,
      );
    },
  );
});

describe('buildFormAnswer', () => {
  it('gives each answer in the type of its field, and leaves out a question without an answer', () => {
    const fields = [
      { key: 'text', type: 'string' },
      { key: 'several', type: 'multiselect', options: [] },
      { key: 'number', type: 'number' },
      { key: 'yes', type: 'boolean' },
      { key: 'no', type: 'boolean' },
      { key: 'none', type: 'string' },
      { key: 'empty', type: 'multiselect', options: [] },
    ] as Field[];

    const answer = buildFormAnswer(fields, {
      text: ['My own words'],
      several: ['Sent', 'Accepted'],
      number: ['1.5'],
      yes: ['true'],
      no: ['false'],
      empty: [],
    });

    assert.deepEqual(answer, { text: 'My own words', several: ['Sent', 'Accepted'], number: 1.5, yes: true, no: false });
  });
});

describe('describePermissionAnswer', () => {
  itParam(
    'gives ${value.expected} to OpenCode',
    [
      { answer: { kind: 'once' }, expected: { decision: 'once' } },
      { answer: { kind: 'always' }, expected: { decision: 'always' } },
      { answer: { kind: 'denied', reason: null }, expected: { decision: 'reject' } },
      { answer: { kind: 'denied', reason: 'Use npm.' }, expected: { decision: 'reject', message: 'Use npm.' } },
    ] as const,
    ({ answer, expected }) => {
      const described = describePermissionAnswer(answer);

      assert.deepEqual(described, expected);
    },
  );
});

function askPermission(overrides: object = {}): RequestEvent {
  return { type: 'permission.asked', data: { ...PERMISSION, ...overrides } } as RequestEvent;
}

function askQuestion(overrides: object = {}): RequestEvent {
  return { type: 'form.created', data: { form: { ...FORM, ...overrides } } } as unknown as RequestEvent;
}

function buildEvent(type: RequestEvent['type'], data: object): RequestEvent {
  return { type, data: { sessionID: 'ses_agent', ...data } } as unknown as RequestEvent;
}

function callTool(overrides: Record<string, unknown>): RequestEvent {
  const data = { sessionID: 'ses_agent', assistantMessageID: 'msg_1', id: 'call_1', input: {}, executed: false, ...overrides };
  return { type: 'session.tool.called', data } as RequestEvent;
}
