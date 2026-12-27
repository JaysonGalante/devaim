import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { defineComponent, nextTick } from 'vue';
import type {
  InvokeApi,
  ModelProviderList,
  ProviderOAuthAttempt,
  ProviderOAuthStatus,
  ProviderSignInFormField,
  ProviderSignInMethod,
} from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { text } from '#shared/i18n/text.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateModelProvider } from '#test-support/generators/model-providers.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { describeSignInWait } from '../domain/provider-sign-in.ts';
import { type ProviderSignIn, useProviderSignIn } from './use-provider-sign-in.ts';

const CHATGPT = generateModelProvider({ id: 'openai', label: 'ChatGPT', connectMethod: 'browser-sign-in' });
const LIST: ModelProviderList = { providers: [CHATGPT], warning: null };
const BROWSER: ProviderSignInMethod = { id: 'browser', type: 'oauth', label: 'Sign in with ChatGPT', form: [] };
const KEY: ProviderSignInMethod = { id: 'key', type: 'key', label: 'API key', form: [] };
const DEPLOYMENT: ProviderSignInFormField = {
  type: 'string',
  key: 'deploymentType',
  title: 'Deployment',
  required: true,
  options: [
    { label: 'GitHub.com', value: 'github.com' },
    { label: 'GitHub Enterprise', value: 'enterprise' },
  ],
};
const ENTERPRISE_URL: ProviderSignInFormField = {
  type: 'string',
  key: 'enterpriseUrl',
  title: 'Enterprise URL',
  required: true,
  when: [{ key: 'deploymentType', op: 'eq', value: 'enterprise' }],
};
const DEVICE: ProviderSignInMethod = { id: 'device', type: 'oauth', label: 'GitHub', form: [DEPLOYMENT, ENTERPRISE_URL] };
const ATTEMPT: ProviderOAuthAttempt = {
  attemptId: 'con_1',
  providerId: 'openai',
  url: 'https://auth.example.test/openai',
  instructions: 'Enter code: DEMO-1234',
  mode: 'auto',
  paste: true,
  expiresAt: 0,
};

afterEach(() => {
  vi.useRealTimers();
});

async function startSignIn(calls: Partial<InvokeApi>) {
  const app = createScreenApp({ devaim: createFakeDevaim({ cancelProviderOAuthSignIn: () => Promise.resolve(), ...calls }) });
  const onConnected = vi.fn();
  let signIn: ProviderSignIn | undefined;
  const { mounted } = await app.mountScreen(
    defineComponent(() => {
      signIn = useProviderSignIn(CHATGPT, { onConnected });
      return () => null;
    }),
    {},
  );
  if (!signIn) throw new Error('The screen did not call useProviderSignIn().');
  return {
    devaim: app.devaim,
    signIn,
    onConnected,
    // The screen unmounts on the next tick, which ends the scope of the composable.
    close: async () => {
      mounted.unmount();
      await nextTick();
    },
  };
}

// The sign-in once it waits for the browser, with fake timers: the test asks OpenCode by moving the time 250 ms on. It
// waits without moving the time, which vi.waitFor() would do with fake timers.
async function waitForBrowser(calls: Partial<InvokeApi> = {}, attempt: ProviderOAuthAttempt = ATTEMPT) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const started = await startSignIn({
    fetchProviderSignInMethods: () => Promise.resolve([BROWSER]),
    startProviderOAuthSignIn: () => Promise.resolve(attempt),
    ...calls,
  });
  for (let round = 0; round < 20 && started.signIn.step.value.kind !== 'waiting'; round += 1) await vi.advanceTimersByTimeAsync(0);
  expect(started.signIn.step.value.kind).toBe('waiting');
  return started;
}

describe('useProviderSignIn: the methods', () => {
  it('reads the sign-in methods of the provider as it starts, then lists them when there are several', async () => {
    const methods = answerWhenTold<[string], ProviderSignInMethod[]>();
    const { devaim, signIn } = await startSignIn({ fetchProviderSignInMethods: methods.call });
    const whileReading = signIn.step.value;

    methods.answers[0]?.resolve([BROWSER, KEY]);

    await vi.waitFor(() => {
      expect(signIn.step.value).toEqual({ kind: 'methods', methods: [BROWSER, KEY] });
    });
    expect({ whileReading, reads: devaim.fetchProviderSignInMethods.mock.calls, error: signIn.error.value }).toEqual({
      whileReading: { kind: 'reading' },
      reads: [['openai']],
      error: null,
    });
  });

  it('says why the methods could not be read, and reads them again on Try again, which forgets why', async () => {
    const failure = new Error('OpenCode did not answer.');
    const methods = answerWhenTold<[string], ProviderSignInMethod[]>();
    const { devaim, signIn } = await startSignIn({ fetchProviderSignInMethods: methods.call });
    methods.answers[0]?.reject(failure);
    await vi.waitFor(() => {
      expect(signIn.step.value).toEqual({ kind: 'unread' });
    });
    const unread = { error: signIn.error.value, failures: signIn.failures.value };

    signIn.readAgain();

    expect({
      unread,
      step: signIn.step.value,
      error: signIn.error.value,
      reads: devaim.fetchProviderSignInMethods.mock.calls.length,
    }).toEqual({ unread: { error: failure, failures: 1 }, step: { kind: 'reading' }, error: null, reads: 2 });
  });

  it('starts nothing with methods read once the dialog closed', async () => {
    const methods = answerWhenTold<[string], ProviderSignInMethod[]>();
    const { devaim, signIn, close } = await startSignIn({
      fetchProviderSignInMethods: methods.call,
      startProviderOAuthSignIn: () => Promise.resolve(ATTEMPT),
    });

    await close();
    methods.answers[0]?.resolve([BROWSER]);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect({ step: signIn.step.value, started: devaim.startProviderOAuthSignIn.mock.calls }).toEqual({
      step: { kind: 'reading' },
      started: [],
    });
  });

  it('says that OpenCode has no sign-in method for the provider', async () => {
    const { signIn } = await startSignIn({ fetchProviderSignInMethods: () => Promise.resolve([]) });

    await vi.waitFor(() => {
      expect(signIn.step.value).toEqual({ kind: 'no-method' });
    });
    expect({ error: signIn.error.value, failures: signIn.failures.value }).toEqual({
      error: text('settings.providers.noSignInMethods', { provider: 'ChatGPT' }),
      failures: 1,
    });
  });

  it('starts the sign-in in the browser at once when its only method has no form', async () => {
    const start = answerWhenTold<[string, string, Record<string, string>], ProviderOAuthAttempt>();
    const { devaim, signIn } = await startSignIn({
      fetchProviderSignInMethods: () => Promise.resolve([BROWSER]),
      startProviderOAuthSignIn: start.call,
    });

    await vi.waitFor(() => {
      expect(signIn.step.value).toEqual({ kind: 'starting' });
    });
    start.answers[0]?.resolve(ATTEMPT);
    await vi.waitFor(() => {
      expect(signIn.step.value).toEqual({ kind: 'waiting', wait: describeSignInWait(ATTEMPT) });
    });
    expect(devaim.startProviderOAuthSignIn.mock.calls).toEqual([['openai', 'browser', {}]]);
  });

  it('shows the form of an only method that has one, with the first option of each choice, and no way back', async () => {
    const { signIn } = await startSignIn({ fetchProviderSignInMethods: () => Promise.resolve([DEVICE]) });

    await vi.waitFor(() => {
      expect(signIn.step.value).toEqual({ kind: 'form', method: DEVICE, isOneOfMethods: false });
    });
    signIn.backToMethods();
    expect({ step: signIn.step.value.kind, answers: signIn.answers.value }).toEqual({
      step: 'form',
      answers: { deploymentType: 'github.com' },
    });
  });

  it('shows the form of the method chosen among several, whose Cancel goes back to the methods, forgetting why the key failed', async () => {
    const { signIn } = await startSignIn({
      fetchProviderSignInMethods: () => Promise.resolve([BROWSER, KEY]),
      connectProviderWithApiKey: () => Promise.reject(new UserFacingError('errors.providers.invalidKey')),
    });
    await vi.waitFor(() => {
      expect(signIn.step.value.kind).toBe('methods');
    });

    signIn.choose(KEY);
    const form = signIn.step.value;
    signIn.apiKey.value = '   ';
    await signIn.send();
    const refused = { error: signIn.error.value, failures: signIn.failures.value };
    signIn.backToMethods();

    expect({ form, refused, step: signIn.step.value, error: signIn.error.value }).toEqual({
      form: { kind: 'form', method: KEY, isOneOfMethods: true },
      refused: { error: new UserFacingError('errors.providers.invalidKey'), failures: 1 },
      step: { kind: 'methods', methods: [BROWSER, KEY] },
      error: null,
    });
  });

  it('shows a form afresh each time the user chooses its method, without the key typed before', async () => {
    const { signIn } = await startSignIn({ fetchProviderSignInMethods: () => Promise.resolve([BROWSER, KEY]) });
    await vi.waitFor(() => {
      expect(signIn.step.value.kind).toBe('methods');
    });
    signIn.choose(KEY);
    signIn.apiKey.value = 'sk-typed';

    signIn.backToMethods();
    signIn.choose(KEY);

    expect(signIn.apiKey.value).toBe('');
  });
});

describe('useProviderSignIn: the form', () => {
  it('sends the key with the answers of the form, hidden ones included, and reports the provider connected', async () => {
    const method: ProviderSignInMethod = { ...KEY, form: [DEPLOYMENT, ENTERPRISE_URL] };
    const { devaim, signIn, onConnected } = await startSignIn({
      fetchProviderSignInMethods: () => Promise.resolve([method]),
      connectProviderWithApiKey: () => Promise.resolve(LIST),
    });
    await vi.waitFor(() => {
      expect(signIn.step.value.kind).toBe('form');
    });
    signIn.answer('deploymentType', 'enterprise');
    signIn.answer('enterpriseUrl', 'acme.ghe.com');
    signIn.answer('deploymentType', 'github.com');
    signIn.apiKey.value = ' sk-1 ';

    expect(await signIn.send()).toBeNull();

    expect({ sent: devaim.connectProviderWithApiKey.mock.calls, connected: onConnected.mock.calls.length }).toEqual({
      sent: [['openai', ' sk-1 ', { deploymentType: 'github.com', enterpriseUrl: 'acme.ghe.com' }]],
      connected: 1,
    });
  });

  it('says which field shown to fill in, sends nothing, and gives its key, each time', async () => {
    const { devaim, signIn } = await startSignIn({ fetchProviderSignInMethods: () => Promise.resolve([DEVICE]) });
    await vi.waitFor(() => {
      expect(signIn.step.value.kind).toBe('form');
    });
    signIn.answer('deploymentType', 'enterprise');
    signIn.answer('enterpriseUrl', ' \t');

    const missing = [await signIn.send(), await signIn.send()];

    expect({
      missing,
      error: signIn.error.value,
      failures: signIn.failures.value,
      step: signIn.step.value.kind,
      started: devaim.startProviderOAuthSignIn.mock.calls.length,
    }).toEqual({
      missing: ['enterpriseUrl', 'enterpriseUrl'],
      error: text('errors.providers.missingField', { field: 'Enterprise URL' }),
      failures: 2,
      step: 'form',
      started: 0,
    });
  });

  it('sends the key once while it is sent, then says why it was refused and lets the user send it again', async () => {
    const connect = answerWhenTold<[string, string, Record<string, string> | undefined], ModelProviderList>();
    const { devaim, signIn, onConnected } = await startSignIn({
      fetchProviderSignInMethods: () => Promise.resolve([KEY]),
      connectProviderWithApiKey: connect.call,
    });
    await vi.waitFor(() => {
      expect(signIn.step.value.kind).toBe('form');
    });
    signIn.apiKey.value = 'sk-1';

    const sent = signIn.send();
    void signIn.send();
    const whileSending = signIn.isSending.value;
    connect.answers[0]?.reject(new UserFacingError('errors.providers.invalidKey'));
    await sent;
    const refused = { isSending: signIn.isSending.value, error: signIn.error.value, step: signIn.step.value.kind };
    void signIn.send();
    const sentAgain = signIn.error.value;

    expect({
      whileSending,
      refused,
      sentAgain,
      calls: devaim.connectProviderWithApiKey.mock.calls.length,
      connected: onConnected.mock.calls,
    }).toEqual({
      whileSending: true,
      refused: { isSending: false, error: new UserFacingError('errors.providers.invalidKey'), step: 'form' },
      sentAgain: null,
      calls: 2,
      connected: [],
    });
  });

  it('ignores the answer of a key sent from a form the user left, or from a dialog closed', async () => {
    const connect = answerWhenTold<[string, string, Record<string, string> | undefined], ModelProviderList>();
    const { signIn, onConnected, close } = await startSignIn({
      fetchProviderSignInMethods: () => Promise.resolve([BROWSER, KEY]),
      connectProviderWithApiKey: connect.call,
    });
    await vi.waitFor(() => {
      expect(signIn.step.value.kind).toBe('methods');
    });
    signIn.choose(KEY);
    const refused = signIn.send();
    signIn.backToMethods();
    connect.answers[0]?.reject(new Error('OpenCode did not answer.'));
    await refused;
    const afterRefused = { error: signIn.error.value, failures: signIn.failures.value };
    signIn.choose(KEY);
    const formAgain = { isSending: signIn.isSending.value, apiKey: signIn.apiKey.value };
    const connected = signIn.send();
    signIn.backToMethods();
    connect.answers[1]?.resolve(LIST);
    await connected;
    signIn.choose(KEY);
    const late = signIn.send();
    await close();
    connect.answers[2]?.resolve(LIST);
    await late;

    expect({
      afterRefused,
      formAgain,
      error: signIn.error.value,
      step: signIn.step.value.kind,
      connected: onConnected.mock.calls,
    }).toEqual({
      afterRefused: { error: null, failures: 0 },
      formAgain: { isSending: false, apiKey: '' },
      error: null,
      step: 'form',
      connected: [],
    });
  });

  it('starts a sign-in in the browser with the answers of its form', async () => {
    const start = answerWhenTold<[string, string, Record<string, string>], ProviderOAuthAttempt>();
    const { devaim, signIn } = await startSignIn({
      fetchProviderSignInMethods: () => Promise.resolve([DEVICE]),
      startProviderOAuthSignIn: start.call,
    });
    await vi.waitFor(() => {
      expect(signIn.step.value.kind).toBe('form');
    });
    signIn.answer('deploymentType', 'enterprise');
    signIn.answer('enterpriseUrl', 'acme.ghe.com');

    void signIn.send();

    expect({ step: signIn.step.value, started: devaim.startProviderOAuthSignIn.mock.calls }).toEqual({
      step: { kind: 'starting' },
      started: [['openai', 'device', { deploymentType: 'enterprise', enterpriseUrl: 'acme.ghe.com' }]],
    });
  });
});

describe('useProviderSignIn: the sign-in in the browser', () => {
  it('says why the sign-in could not start, and starts it again on Try again, which forgets why', async () => {
    const failure = new Error('OpenCode could not start the sign-in.');
    const start = answerWhenTold<[string, string, Record<string, string>], ProviderOAuthAttempt>();
    const { devaim, signIn } = await startSignIn({
      fetchProviderSignInMethods: () => Promise.resolve([BROWSER]),
      startProviderOAuthSignIn: start.call,
    });
    await vi.waitFor(() => {
      expect(start.answers).toHaveLength(1);
    });
    start.answers[0]?.reject(failure);
    await vi.waitFor(() => {
      expect(signIn.step.value).toEqual({ kind: 'failed' });
    });
    const failed = signIn.error.value;

    signIn.tryAgain();

    expect({ failed, step: signIn.step.value, error: signIn.error.value, started: devaim.startProviderOAuthSignIn.mock.calls }).toEqual({
      failed: failure,
      step: { kind: 'starting' },
      error: null,
      started: [
        ['openai', 'browser', {}],
        ['openai', 'browser', {}],
      ],
    });
  });

  it('cancels a sign-in that starts once the dialog closed, and asks OpenCode nothing about it', async () => {
    const start = answerWhenTold<[string, string, Record<string, string>], ProviderOAuthAttempt>();
    const { devaim, close } = await startSignIn({
      fetchProviderSignInMethods: () => Promise.resolve([BROWSER]),
      startProviderOAuthSignIn: start.call,
      pollProviderOAuthSignIn: () => Promise.resolve({ status: 'pending' }),
    });
    await vi.waitFor(() => {
      expect(start.answers).toHaveLength(1);
    });

    await close();
    start.answers[0]?.resolve(ATTEMPT);

    await vi.waitFor(() => {
      expect(devaim.cancelProviderOAuthSignIn.mock.calls).toEqual([['con_1']]);
    });
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(devaim.pollProviderOAuthSignIn).not.toHaveBeenCalled();
  });

  it('asks OpenCode every 250 ms whether the browser signed in, and reports the provider connected once it did', async () => {
    const answers: ProviderOAuthStatus[] = [{ status: 'pending' }, { status: 'pending' }, { status: 'complete' }];
    const { devaim, signIn, onConnected, close } = await waitForBrowser({
      pollProviderOAuthSignIn: () => Promise.resolve(answers.shift() ?? { status: 'pending' }),
    });

    await vi.advanceTimersByTimeAsync(249);
    const before = devaim.pollProviderOAuthSignIn.mock.calls.length;
    await vi.advanceTimersByTimeAsync(1);
    await vi.advanceTimersByTimeAsync(250);
    const second = onConnected.mock.calls.length;
    await vi.advanceTimersByTimeAsync(250);
    await vi.advanceTimersByTimeAsync(1000);
    await close();

    expect({
      before,
      second,
      polls: devaim.pollProviderOAuthSignIn.mock.calls,
      connected: onConnected.mock.calls.length,
      cancelled: devaim.cancelProviderOAuthSignIn.mock.calls,
      step: signIn.step.value.kind,
    }).toEqual({ before: 0, second: 0, polls: [['con_1'], ['con_1'], ['con_1']], connected: 1, cancelled: [], step: 'waiting' });
  });

  it.each([
    { status: { status: 'failed', message: 'GitHub refused the device code.' }, error: 'GitHub refused the device code.' },
    { status: { status: 'expired' }, error: text('settings.providers.signInExpired') },
  ] as const)('says that the sign-in $status.status, offers to try again, and asks nothing more', async ({ status, error }) => {
    const { devaim, signIn, close } = await waitForBrowser({ pollProviderOAuthSignIn: () => Promise.resolve(status) });

    await vi.advanceTimersByTimeAsync(1000);
    await close();

    expect({
      step: signIn.step.value,
      error: signIn.error.value,
      failures: signIn.failures.value,
      polls: devaim.pollProviderOAuthSignIn.mock.calls.length,
      cancelled: devaim.cancelProviderOAuthSignIn.mock.calls,
    }).toEqual({ step: { kind: 'failed' }, error, failures: 1, polls: 1, cancelled: [] });
  });

  it('says why OpenCode could not tell whether the browser signed in, and asks nothing more, nor cancels it on close', async () => {
    const failure = new Error('OpenCode forgot the sign-in.');
    const { devaim, signIn, close } = await waitForBrowser({ pollProviderOAuthSignIn: () => Promise.reject(failure) });

    await vi.advanceTimersByTimeAsync(1000);
    await close();

    expect({
      step: signIn.step.value,
      error: signIn.error.value,
      polls: devaim.pollProviderOAuthSignIn.mock.calls.length,
      cancelled: devaim.cancelProviderOAuthSignIn.mock.calls,
    }).toEqual({ step: { kind: 'failed' }, error: failure, polls: 1, cancelled: [] });
  });

  it('shows the form again with its answers on Try again, once a sign-in with a form failed', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { signIn } = await startSignIn({
      fetchProviderSignInMethods: () => Promise.resolve([DEVICE]),
      startProviderOAuthSignIn: () => Promise.resolve(ATTEMPT),
      pollProviderOAuthSignIn: () => Promise.resolve({ status: 'expired' }),
    });
    for (let round = 0; round < 20 && signIn.step.value.kind !== 'form'; round += 1) await vi.advanceTimersByTimeAsync(0);
    signIn.answer('deploymentType', 'enterprise');
    signIn.answer('enterpriseUrl', 'acme.ghe.com');
    await signIn.send();
    signIn.answer('deploymentType', 'github.com');
    await vi.advanceTimersByTimeAsync(250);

    signIn.tryAgain();

    expect({ step: signIn.step.value, answers: signIn.answers.value, error: signIn.error.value }).toEqual({
      step: { kind: 'form', method: DEVICE, isOneOfMethods: false },
      answers: { deploymentType: 'enterprise', enterpriseUrl: 'acme.ghe.com' },
      error: null,
    });
  });

  it('stops asking once the dialog closes, and cancels the sign-in in OpenCode', async () => {
    const { devaim, close } = await waitForBrowser({ pollProviderOAuthSignIn: () => Promise.resolve({ status: 'pending' }) });
    await vi.advanceTimersByTimeAsync(250);

    await close();
    await vi.advanceTimersByTimeAsync(1000);

    expect({ polls: devaim.pollProviderOAuthSignIn.mock.calls.length, cancelled: devaim.cancelProviderOAuthSignIn.mock.calls }).toEqual({
      polls: 1,
      cancelled: [['con_1']],
    });
  });

  it('ignores what OpenCode tells of a sign-in once the dialog closed', async () => {
    const poll = answerWhenTold<[string], ProviderOAuthStatus>();
    const { signIn, onConnected, close } = await waitForBrowser({ pollProviderOAuthSignIn: poll.call });
    await vi.advanceTimersByTimeAsync(250);

    await close();
    poll.answers[0]?.resolve({ status: 'complete' });
    await vi.advanceTimersByTimeAsync(0);

    expect({ connected: onConnected.mock.calls.length, step: signIn.step.value.kind }).toEqual({ connected: 0, step: 'waiting' });
  });
});

describe('useProviderSignIn: the code the page gives', () => {
  it('completes the sign-in with the code pasted, once, without asking OpenCode meanwhile', async () => {
    const complete = answerWhenTold<[string, string], ModelProviderList>();
    const { devaim, signIn, onConnected, close } = await waitForBrowser({
      pollProviderOAuthSignIn: () => Promise.resolve({ status: 'pending' }),
      completeProviderOAuthSignIn: complete.call,
    });

    void signIn.complete('code-1');
    void signIn.complete('code-2');
    const whileSending = signIn.isSending.value;
    await vi.advanceTimersByTimeAsync(1000);
    complete.answers[0]?.resolve(LIST);
    await vi.advanceTimersByTimeAsync(0);
    await close();

    expect({
      whileSending,
      completed: devaim.completeProviderOAuthSignIn.mock.calls,
      polls: devaim.pollProviderOAuthSignIn.mock.calls.length,
      connected: onConnected.mock.calls.length,
      cancelled: devaim.cancelProviderOAuthSignIn.mock.calls,
    }).toEqual({ whileSending: true, completed: [['con_1', 'code-1']], polls: 0, connected: 1, cancelled: [] });
  });

  it('says why the code was refused, then asks OpenCode again whether the browser signed in, and forgets why as a code is sent again', async () => {
    const failure = new Error('The code is not valid.');
    const { devaim, signIn } = await waitForBrowser({
      pollProviderOAuthSignIn: () => Promise.resolve({ status: 'pending' }),
      completeProviderOAuthSignIn: vi
        .fn<InvokeApi['completeProviderOAuthSignIn']>()
        .mockRejectedValueOnce(failure)
        .mockReturnValue(new Promise(() => undefined)),
    });

    await signIn.complete('code-1');
    const refused = { isSending: signIn.isSending.value, error: signIn.error.value, step: signIn.step.value.kind };
    await vi.advanceTimersByTimeAsync(250);
    const polls = devaim.pollProviderOAuthSignIn.mock.calls.length;
    void signIn.complete('code-2');

    expect({ refused, polls, sentAgain: signIn.error.value }).toEqual({
      refused: { isSending: false, error: failure, step: 'waiting' },
      polls: 1,
      sentAgain: null,
    });
  });

  it('ignores what OpenCode tells of a sign-in asked before the code was sent, and asks nothing while it is sent', async () => {
    const poll = answerWhenTold<[string], ProviderOAuthStatus>();
    const complete = answerWhenTold<[string, string], ModelProviderList>();
    const { devaim, signIn, onConnected } = await waitForBrowser({
      pollProviderOAuthSignIn: poll.call,
      completeProviderOAuthSignIn: complete.call,
    });
    await vi.advanceTimersByTimeAsync(250);

    void signIn.complete('code-1');
    poll.answers[0]?.resolve({ status: 'complete' });
    await vi.advanceTimersByTimeAsync(1000);
    const whileSending = { polls: devaim.pollProviderOAuthSignIn.mock.calls.length, connected: onConnected.mock.calls.length };
    complete.answers[0]?.reject(new Error('The code is not valid.'));
    await vi.advanceTimersByTimeAsync(250);

    expect({ whileSending, polls: devaim.pollProviderOAuthSignIn.mock.calls.length, step: signIn.step.value.kind }).toEqual({
      whileSending: { polls: 1, connected: 0 },
      polls: 2,
      step: 'waiting',
    });
  });

  it('ignores the answer to the code once the dialog closed, which cancelled the sign-in', async () => {
    const complete = answerWhenTold<[string, string], ModelProviderList>();
    const { devaim, signIn, onConnected, close } = await waitForBrowser({ completeProviderOAuthSignIn: complete.call });

    const completed = signIn.complete('code-1');
    await close();
    complete.answers[0]?.resolve(LIST);
    await completed;

    expect({ connected: onConnected.mock.calls.length, cancelled: devaim.cancelProviderOAuthSignIn.mock.calls }).toEqual({
      connected: 0,
      cancelled: [['con_1']],
    });
  });
});

describe('useProviderSignIn: the page and the code to type', () => {
  it('opens the sign-in page again, and says why it could not', async () => {
    const failure = new Error('No browser opens this page.');
    const { devaim, signIn } = await waitForBrowser({
      openExternal: vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(failure),
    });

    signIn.openPage();
    await vi.advanceTimersByTimeAsync(0);
    const opened = signIn.error.value;
    signIn.openPage();
    await vi.advanceTimersByTimeAsync(0);

    expect({ opened, error: signIn.error.value, urls: devaim.openExternal.mock.calls }).toEqual({
      opened: null,
      error: failure,
      urls: [['https://auth.example.test/openai'], ['https://auth.example.test/openai']],
    });
  });

  it('opens nothing when the sign-in has no web page', async () => {
    const { devaim, signIn } = await waitForBrowser({}, { ...ATTEMPT, url: 'urn:ietf:wg:oauth:2.0:oob' });

    signIn.openPage();

    expect(devaim.openExternal).not.toHaveBeenCalled();
  });

  it('copies the code to type in the browser, and says so until the next step', async () => {
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    onTestFinished(() => {
      writeText.mockRestore();
    });
    const { signIn } = await waitForBrowser({ pollProviderOAuthSignIn: () => Promise.resolve({ status: 'expired' }) });

    await signIn.copyCode();
    const copied = signIn.isCopied.value;
    await vi.advanceTimersByTimeAsync(250);

    expect({ copied, writes: writeText.mock.calls, after: signIn.isCopied.value, step: signIn.step.value.kind }).toEqual({
      copied: true,
      writes: [['DEMO-1234']],
      after: false,
      step: 'failed',
    });
  });

  it('does not say Copied on the next step when the copy ends after the step changed', async () => {
    let endCopy: () => void = () => undefined;
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          endCopy = resolve;
        }),
    );
    onTestFinished(() => {
      writeText.mockRestore();
    });
    const { signIn } = await waitForBrowser({ pollProviderOAuthSignIn: () => Promise.resolve({ status: 'expired' }) });

    const copied = signIn.copyCode();
    await vi.advanceTimersByTimeAsync(250);
    endCopy();
    await copied;

    expect({ step: signIn.step.value.kind, copied: signIn.isCopied.value }).toEqual({ step: 'failed', copied: false });
  });

  it('says nothing when the clipboard refuses the code', async () => {
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('Not allowed'));
    onTestFinished(() => {
      writeText.mockRestore();
    });
    const { signIn } = await waitForBrowser();

    await signIn.copyCode();

    expect({ copied: signIn.isCopied.value, error: signIn.error.value }).toEqual({ copied: false, error: null });
  });
});
