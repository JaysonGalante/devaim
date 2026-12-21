import { describe, expect, it } from 'vitest';
import type { ProviderOAuthAttempt, ProviderSignInFormField, ProviderSignInMethod } from '#shared/contract';
import {
  describeFieldOptions,
  describeSignInWait,
  fillDefaultAnswers,
  findMissingField,
  hasSignInForm,
  isFieldVisible,
} from './provider-sign-in.ts';

const ATTEMPT: ProviderOAuthAttempt = {
  attemptId: 'con_1',
  providerId: 'openai',
  url: 'https://auth.example.test/openai',
  instructions: 'Complete authorization in your browser.',
  mode: 'auto',
  paste: false,
  expiresAt: 0,
};

const DEPLOYMENT: ProviderSignInFormField = {
  type: 'string',
  key: 'deploymentType',
  title: 'Deployment',
  required: true,
  options: [
    { label: 'GitHub.com', value: 'github.com', description: 'Public' },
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
const NOTE: ProviderSignInFormField = { type: 'string', key: 'note', title: 'Note', required: false };
const REGION: ProviderSignInFormField = { type: 'string', key: 'region', title: 'Region', required: true };
const COPILOT: ProviderSignInMethod = { id: 'device', type: 'oauth', label: 'GitHub', form: [DEPLOYMENT, ENTERPRISE_URL, NOTE] };

describe('describeSignInWait', () => {
  it('shows the instructions, the page to open again, and gives the focus to Open sign-in page', () => {
    expect(describeSignInWait(ATTEMPT)).toEqual({
      attemptId: 'con_1',
      instructions: 'Complete authorization in your browser.',
      deviceCode: null,
      hasCodeForm: false,
      pageUrl: 'https://auth.example.test/openai',
      focus: 'page',
    });
  });

  it.each([
    { instructions: 'Enter code: DEMO-1234', code: 'DEMO-1234' },
    { instructions: 'Go to the page, then type the CODE:  ab12-cd34 there.', code: 'ab12-cd34' },
    { instructions: 'Enter code: ABC', code: null },
    { instructions: 'The postcode: 75011 is yours.', code: null },
  ])('finds the code of "$instructions" to type in the browser: $code', ({ instructions, code }) => {
    expect(describeSignInWait({ ...ATTEMPT, instructions }).deviceCode).toBe(code);
  });

  it('gives the focus to Copy code when there is a code to type, before the page to open', () => {
    expect(describeSignInWait({ ...ATTEMPT, instructions: 'Enter code: DEMO-1234' }).focus).toBe('copy');
  });

  it('shows the form of a code when the page gives one, and still gives the focus to the first button', () => {
    expect(describeSignInWait({ ...ATTEMPT, paste: true })).toMatchObject({ hasCodeForm: true, focus: 'page' });
  });

  it('gives the focus to the field of the code when the page always gives one, even with a code to type', () => {
    expect(describeSignInWait({ ...ATTEMPT, mode: 'code', instructions: 'Enter code: DEMO-1234' })).toMatchObject({
      hasCodeForm: true,
      focus: 'code',
    });
  });

  it.each(['urn:ietf:wg:oauth:2.0:oob', 'file:///etc/passwd', 'not a page', 'http://localhost:1455/auth'])(
    'offers to open %s again only when it is a web page',
    (url) => {
      const wait = describeSignInWait({ ...ATTEMPT, url });

      expect({ pageUrl: wait.pageUrl, focus: wait.focus }).toEqual(
        url.startsWith('http') ? { pageUrl: url, focus: 'page' } : { pageUrl: null, focus: 'cancel' },
      );
    },
  );

  it('shows no instructions when OpenCode gives none', () => {
    expect(describeSignInWait({ ...ATTEMPT, instructions: '' }).instructions).toBeNull();
  });
});

describe('fillDefaultAnswers', () => {
  it('answers each choice without an answer with its first option, and leaves the text fields empty', () => {
    expect(fillDefaultAnswers(COPILOT)).toEqual({ deploymentType: 'github.com' });
  });

  it('keeps the answers given before, such as when the user tries again, hidden fields included', () => {
    const given = { deploymentType: 'enterprise', enterpriseUrl: 'acme.ghe.com', hidden: 'kept' };

    expect(fillDefaultAnswers(COPILOT, given)).toEqual(given);
  });

  it('keeps an empty answer of a choice, which is an answer', () => {
    expect(fillDefaultAnswers(COPILOT, { deploymentType: '' })).toEqual({ deploymentType: '' });
  });
});

describe('isFieldVisible', () => {
  it('shows a field without conditions', () => {
    expect(isFieldVisible(NOTE, {})).toBe(true);
  });

  it.each<{ answers: Record<string, string>; isVisible: boolean }>([
    { answers: { deploymentType: 'enterprise' }, isVisible: true },
    { answers: { deploymentType: 'github.com' }, isVisible: false },
    { answers: {}, isVisible: false },
  ])('shows a field while each condition holds: $answers', ({ answers, isVisible }) => {
    expect(isFieldVisible(ENTERPRISE_URL, answers)).toBe(isVisible);
  });

  it('hides a field until every condition holds', () => {
    const field: ProviderSignInFormField = {
      ...NOTE,
      when: [
        { key: 'a', op: 'eq', value: '1' },
        { key: 'b', op: 'eq', value: '' },
      ],
    };

    expect([isFieldVisible(field, { a: '1' }), isFieldVisible(field, { a: '1', b: 'x' }), isFieldVisible(field, { b: '' })]).toEqual([
      true,
      false,
      false,
    ]);
  });
});

describe('findMissingField', () => {
  it('finds the first required field shown whose answer is empty or blank', () => {
    const method: ProviderSignInMethod = { ...COPILOT, form: [DEPLOYMENT, ENTERPRISE_URL, REGION] };

    expect([
      findMissingField(method, { deploymentType: 'enterprise', enterpriseUrl: '  ' })?.key,
      findMissingField(method, { deploymentType: 'enterprise', enterpriseUrl: 'acme' })?.key,
      findMissingField(method, { deploymentType: 'enterprise', enterpriseUrl: 'acme', region: '\t' })?.key,
      findMissingField(method, { deploymentType: 'enterprise', enterpriseUrl: 'acme', region: 'eu' }),
    ]).toEqual(['enterpriseUrl', 'region', 'region', null]);
  });

  it('misses no field the form hides, nor one the user may leave empty', () => {
    expect(findMissingField(COPILOT, { deploymentType: 'github.com' })).toBeNull();
  });
});

describe('describeFieldOptions', () => {
  it('writes the description of an option after its label, with a dash', () => {
    expect(describeFieldOptions(DEPLOYMENT)).toEqual([
      { value: 'github.com', label: 'GitHub.com — Public' },
      { value: 'enterprise', label: 'GitHub Enterprise' },
    ]);
  });
});

describe('hasSignInForm', () => {
  it.each<{ method: ProviderSignInMethod; hasForm: boolean }>([
    { method: { id: 'browser', type: 'oauth', label: 'Browser', form: [] }, hasForm: false },
    { method: COPILOT, hasForm: true },
    { method: { id: 'key', type: 'key', label: 'API key', form: [] }, hasForm: true },
  ])('shows a form first for $method.label: $hasForm', ({ method, hasForm }) => {
    expect(hasSignInForm(method)).toBe(hasForm);
  });
});
