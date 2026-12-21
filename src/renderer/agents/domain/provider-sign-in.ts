import type { ProviderOAuthAttempt, ProviderSignInFormField, ProviderSignInMethod } from '#shared/contract';

// What the user answered in the form of a sign-in method, by the key of each field. A field the form hides keeps its
// answer, which goes with the others, as in the old dialog.
export type SignInAnswers = Readonly<Record<string, string>>;

// The step a sign-in to a provider shows, one after the other, as in the old dialog. It reads the sign-in methods
// first: a read that failed offers to read them again, and a provider without one says so. With several methods, the
// user chooses one; a method with a form, or a key, shows its form, whose Cancel goes back to the methods when there
// are several. A sign-in in the browser starts, then waits for the browser, which may give a code to paste; a sign-in
// that failed, or could not start, offers to try again.
export type SignInStep =
  | { readonly kind: 'reading' }
  | { readonly kind: 'unread' }
  | { readonly kind: 'no-method' }
  | { readonly kind: 'methods'; readonly methods: readonly ProviderSignInMethod[] }
  | { readonly kind: 'form'; readonly method: ProviderSignInMethod; readonly isOneOfMethods: boolean }
  | { readonly kind: 'starting' }
  | { readonly kind: 'waiting'; readonly wait: SignInWait }
  | { readonly kind: 'failed' };

// What the step that waits for the browser shows. The instructions of OpenCode, the code they give to type in the
// browser, the form of a code to paste when the page gives one, and the button that opens the page again, for a web
// page only. The focus goes to the field of the code when the page always gives one, else to the first button.
export interface SignInWait {
  readonly attemptId: string;
  readonly instructions: string | null;
  readonly deviceCode: string | null;
  readonly hasCodeForm: boolean;
  readonly pageUrl: string | null;
  readonly focus: 'code' | 'copy' | 'page' | 'cancel';
}

// The code OpenCode asks to type in the browser, as GitHub's "Enter code: DEMO-1234".
const DEVICE_CODE_PATTERN = /\bcode:\s*([A-Z0-9-]{4,})\b/i;

export function describeSignInWait(attempt: ProviderOAuthAttempt): SignInWait {
  const deviceCode = DEVICE_CODE_PATTERN.exec(attempt.instructions)?.[1] ?? null;
  const pageUrl = isWebUrl(attempt.url) ? attempt.url : null;
  return {
    attemptId: attempt.attemptId,
    instructions: attempt.instructions === '' ? null : attempt.instructions,
    deviceCode,
    hasCodeForm: attempt.mode === 'code' || attempt.paste,
    pageUrl,
    focus: attempt.mode === 'code' ? 'code' : deviceCode !== null ? 'copy' : pageUrl !== null ? 'page' : 'cancel',
  };
}

// The answers a form starts with: those given before, when the user tries again, and the first option of each choice
// that has none.
export function fillDefaultAnswers(method: ProviderSignInMethod, answers: SignInAnswers = {}): SignInAnswers {
  const filled: Record<string, string> = { ...answers };
  for (const field of method.form) {
    const first = field.options?.[0];
    if (filled[field.key] === undefined && first) filled[field.key] = first.value;
  }
  return filled;
}

// A field shows while every answer its conditions name is the one they ask for.
export function isFieldVisible(field: ProviderSignInFormField, answers: SignInAnswers): boolean {
  return (field.when ?? []).every((rule) => (answers[rule.key] ?? '') === rule.value);
}

// The first field shown, required, whose answer is blank: the form says to fill it in, and sends nothing.
export function findMissingField(method: ProviderSignInMethod, answers: SignInAnswers): ProviderSignInFormField | null {
  return method.form.find((field) => isFieldVisible(field, answers) && field.required && !(answers[field.key] ?? '').trim()) ?? null;
}

// The options of a choice, each with its description after a dash.
export function describeFieldOptions(field: ProviderSignInFormField): Array<{ value: string; label: string }> {
  return (field.options ?? []).map((option) => ({
    value: option.value,
    label: option.description ? `${option.label} — ${option.description}` : option.label,
  }));
}

// A method that signs in in the browser without a form starts at once; the others show their form first.
export function hasSignInForm(method: ProviderSignInMethod): boolean {
  return method.type === 'key' || method.form.length > 0;
}

// The main process opens web pages only.
function isWebUrl(url: string): boolean {
  try {
    const { protocol } = new URL(url);
    return protocol === 'https:' || protocol === 'http:';
  } catch {
    return false;
  }
}
