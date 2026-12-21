import { useQueryClient } from '@tanstack/vue-query';
import { type Ref, inject, onScopeDispose, shallowRef } from 'vue';
import { DESKTOP_GATEWAY } from '#renderer/desktop/index.ts';
import type { ModelProvider, ProviderOAuthAttempt, ProviderOAuthStatus, ProviderSignInMethod } from '#shared/contract';
import { UnreachableCaseError } from '#shared/errors.ts';
import { text } from '#shared/i18n/text.ts';
import {
  type SignInAnswers,
  type SignInStep,
  describeSignInWait,
  fillDefaultAnswers,
  findMissingField,
  hasSignInForm,
} from '../domain/provider-sign-in.ts';
import { AGENT_GATEWAY } from './ports.ts';
import { completeProviderOAuthSignIn, connectProviderWithApiKey, pollProviderOAuthSignIn } from './queries.ts';

// How often the dialog asks OpenCode whether the user signed in in the browser.
const POLL_INTERVAL_MS = 250;

export interface ProviderSignIn {
  readonly step: Readonly<Ref<SignInStep>>;
  // The answers of the form shown, and the API key it takes when its method is a key.
  readonly answers: Readonly<Ref<SignInAnswers>>;
  readonly apiKey: Ref<string>;
  // Why the last step failed, or what is missing, until the next step; null while nothing failed.
  readonly error: Readonly<Ref<unknown>>;
  // How many times something failed, so that a screen reader says each failure, even in the same words.
  readonly failures: Readonly<Ref<number>>;
  // Whether the form, or the code pasted, is sent.
  readonly isSending: Readonly<Ref<boolean>>;
  // Whether the device code of the step shown was copied.
  readonly isCopied: Readonly<Ref<boolean>>;
  readonly answer: (fieldKey: string, value: string) => void;
  readonly readAgain: () => void;
  readonly choose: (method: ProviderSignInMethod) => void;
  readonly backToMethods: () => void;
  // Resolves the key of the field to fill in, when the form misses one: nothing is sent then.
  readonly send: () => Promise<string | null>;
  readonly complete: (code: string) => Promise<void>;
  readonly tryAgain: () => void;
  readonly openPage: () => void;
  readonly copyCode: () => Promise<void>;
}

// The sign-in to a provider in a dialog of Settings → Model providers, step by step, as the old dialog made it. It
// reads the sign-in methods as it starts. A key, or the answers of a form, connect the provider at once; a sign-in in
// the browser starts, then waits, asking OpenCode every 250 ms whether the browser signed in, unless the user pastes
// the code the page gives. Each step forgets why the one before failed, except Try again, which says why it is offered.
// A late answer of a step the user left changes nothing; a sign-in that starts after the user left is cancelled.
// onConnected runs once the provider is connected; the change wrote the providers. The sign-in ends with the scope of
// its dialog: OpenCode forgets the attempt it waits for.
export function useProviderSignIn(provider: ModelProvider, { onConnected }: { onConnected: () => void }): ProviderSignIn {
  const agents = inject(AGENT_GATEWAY);
  const desktop = inject(DESKTOP_GATEWAY);
  if (!agents || !desktop) throw new Error('The agents and desktop gateways are not provided: createRendererApp() provides them.');
  const data = { queryClient: useQueryClient(), agents };
  const step = shallowRef<SignInStep>({ kind: 'reading' });
  const answers = shallowRef<SignInAnswers>({});
  const apiKey = shallowRef('');
  const error = shallowRef<unknown>(null);
  const failures = shallowRef(0);
  const isSending = shallowRef(false);
  const isCopied = shallowRef(false);
  let methods: readonly ProviderSignInMethod[] = [];
  // The method and the answers that Try again starts again with, once a sign-in in the browser failed.
  let attempted: { readonly method: ProviderSignInMethod; readonly answers: SignInAnswers } | null = null;
  let shown = 0;
  let isClosed = false;
  let activeAttemptId: string | null = null;
  let isCompletingManually = false;
  let pollTimer: ReturnType<typeof setTimeout> | undefined;

  onScopeDispose(() => {
    isClosed = true;
    clearTimeout(pollTimer);
    const attemptId = activeAttemptId;
    activeAttemptId = null;
    if (attemptId) agents.cancelProviderOAuthSignIn(attemptId).catch(() => undefined);
  });

  // Read through functions: TypeScript would keep what it learnt of a flag before an await. Closing forgets the attempt,
  // and a pasted code being sent stops the dialog from asking, even what it asked before.
  const isGone = () => isClosed;
  const isShown = (at: number) => !isClosed && at === shown;
  const isWaitingFor = (attemptId: string) => !isCompletingManually && activeAttemptId === attemptId;

  function show(next: SignInStep): number {
    shown += 1;
    isSending.value = false;
    isCopied.value = false;
    step.value = next;
    return shown;
  }

  function forget(): void {
    error.value = null;
  }

  function fail(failure: unknown): void {
    error.value = failure;
    failures.value += 1;
  }

  async function readMethods(): Promise<void> {
    forget();
    const at = show({ kind: 'reading' });
    try {
      methods = await data.agents.fetchProviderSignInMethods(provider.id);
    } catch (failure) {
      if (!isShown(at)) return;
      fail(failure);
      show({ kind: 'unread' });
      return;
    }
    if (!isShown(at)) return;
    const [first] = methods;
    if (!first) {
      fail(text('settings.providers.noSignInMethods', { provider: provider.label }));
      show({ kind: 'no-method' });
    } else if (methods.length === 1) choose(first);
    else showMethods();
  }

  function showMethods(): void {
    forget();
    show({ kind: 'methods', methods });
  }

  function choose(method: ProviderSignInMethod): void {
    if (hasSignInForm(method)) showForm(method);
    else void start(method, {});
  }

  function showForm(method: ProviderSignInMethod, given?: SignInAnswers): void {
    forget();
    answers.value = fillDefaultAnswers(method, given);
    apiKey.value = '';
    show({ kind: 'form', method, isOneOfMethods: methods.length > 1 });
  }

  async function send(): Promise<string | null> {
    const current = step.value;
    if (current.kind !== 'form' || isSending.value) return null;
    const at = shown;
    const { method } = current;
    const sent = answers.value;
    forget();
    const missing = findMissingField(method, sent);
    if (missing) {
      fail(text('errors.providers.missingField', { field: missing.title }));
      return missing.key;
    }
    if (method.type === 'oauth') {
      await start(method, sent);
      return null;
    }
    isSending.value = true;
    try {
      await connectProviderWithApiKey(data, provider.id, apiKey.value, sent);
      if (isShown(at)) onConnected();
    } catch (failure) {
      if (!isShown(at)) return null;
      fail(failure);
      isSending.value = false;
    }
    return null;
  }

  async function start(method: ProviderSignInMethod, given: SignInAnswers): Promise<void> {
    attempted = { method, answers: given };
    forget();
    const at = show({ kind: 'starting' });
    let attempt: ProviderOAuthAttempt;
    try {
      attempt = await data.agents.startProviderOAuthSignIn(provider.id, method.id, given);
    } catch (failure) {
      if (!isShown(at)) return;
      fail(failure);
      show({ kind: 'failed' });
      return;
    }
    if (!isShown(at)) {
      data.agents.cancelProviderOAuthSignIn(attempt.attemptId).catch(() => undefined);
      return;
    }
    activeAttemptId = attempt.attemptId;
    show({ kind: 'waiting', wait: describeSignInWait(attempt) });
    poll(attempt.attemptId);
  }

  function poll(attemptId: string): void {
    clearTimeout(pollTimer);
    pollTimer = setTimeout(() => void checkSignIn(attemptId), POLL_INTERVAL_MS);
  }

  async function checkSignIn(attemptId: string): Promise<void> {
    if (!isWaitingFor(attemptId)) return;
    let status: ProviderOAuthStatus;
    try {
      status = await pollProviderOAuthSignIn(data, attemptId);
    } catch (failure) {
      if (!isWaitingFor(attemptId)) return;
      activeAttemptId = null;
      fail(failure);
      show({ kind: 'failed' });
      return;
    }
    if (!isWaitingFor(attemptId)) return;
    switch (status.status) {
      case 'pending':
        poll(attemptId);
        return;
      case 'complete':
        activeAttemptId = null;
        onConnected();
        return;
      case 'failed':
        activeAttemptId = null;
        fail(status.message);
        show({ kind: 'failed' });
        return;
      case 'expired':
        activeAttemptId = null;
        fail(text('settings.providers.signInExpired'));
        show({ kind: 'failed' });
        return;
      default:
        throw new UnreachableCaseError(status);
    }
  }

  // The code the page gives ends the sign-in, instead of the browser: the dialog stops asking meanwhile, and asks again
  // when the code is refused.
  async function complete(code: string): Promise<void> {
    const current = step.value;
    if (current.kind !== 'waiting' || isSending.value) return;
    const { attemptId } = current.wait;
    forget();
    isSending.value = true;
    isCompletingManually = true;
    try {
      await completeProviderOAuthSignIn(data, attemptId, code);
      activeAttemptId = null;
      if (!isGone()) onConnected();
    } catch (failure) {
      isCompletingManually = false;
      if (isGone()) return;
      fail(failure);
      isSending.value = false;
      if (activeAttemptId === attemptId) poll(attemptId);
    }
  }

  void readMethods();

  return {
    step,
    answers,
    apiKey,
    error,
    failures,
    isSending,
    isCopied,
    answer: (fieldKey, value) => {
      answers.value = { ...answers.value, [fieldKey]: value };
    },
    readAgain: () => {
      if (step.value.kind === 'unread') void readMethods();
    },
    choose: (method) => {
      if (step.value.kind === 'methods') choose(method);
    },
    backToMethods: () => {
      if (step.value.kind === 'form' && step.value.isOneOfMethods) showMethods();
    },
    send,
    complete,
    // A form shows again with the answers given; a sign-in without one starts again.
    tryAgain: () => {
      if (step.value.kind !== 'failed' || !attempted) return;
      const { method, answers: given } = attempted;
      if (method.form.length > 0) showForm(method, given);
      else void start(method, given);
    },
    openPage: () => {
      const current = step.value;
      if (current.kind !== 'waiting' || current.wait.pageUrl === null) return;
      desktop.openExternal(current.wait.pageUrl).catch((failure: unknown) => {
        if (!isGone()) fail(failure);
      });
    },
    // A clipboard that refuses the code says nothing, rather than "Copied".
    copyCode: async () => {
      const current = step.value;
      if (current.kind !== 'waiting' || current.wait.deviceCode === null) return;
      try {
        await navigator.clipboard.writeText(current.wait.deviceCode);
      } catch {
        return;
      }
      if (step.value === current) isCopied.value = true;
    },
  };
}
