import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { UserFacingError } from '#shared/errors.ts';
import { listVisibleFormFields, parseProviderSignInMethods, validateFormAnswers } from './provider-sign-in.ts';

describe('parseProviderSignInMethods', () => {
  it('keeps oauth and key methods, ignores env/external methods, and sorts oauth before key', () => {
    const methods = parseProviderSignInMethods({
      id: 'openai',
      name: 'OpenAI',
      methods: [
        { type: 'env' },
        { type: 'key' },
        { id: 'external-one', type: 'external', label: 'External' },
        { id: 'chatgpt-token-sharing', type: 'oauth', label: 'Sign in with ChatGPT' },
      ],
    });

    assert.deepEqual(methods, [
      { id: 'chatgpt-token-sharing', type: 'oauth', label: 'Sign in with ChatGPT', form: [] },
      { id: 'key', type: 'key', label: 'API key', form: [] },
    ]);
  });

  it('parses form options and conditional visibility rules', () => {
    const methods = parseProviderSignInMethods({
      id: 'github-copilot',
      methods: [
        {
          id: 'device',
          type: 'oauth',
          label: 'Login with GitHub Copilot',
          form: [
            {
              type: 'string',
              key: 'deploymentType',
              title: 'Select GitHub deployment type',
              required: true,
              options: [
                { label: 'GitHub.com', value: 'github.com', description: 'Public' },
                { label: 'GitHub Enterprise', value: 'enterprise', description: 'Self-hosted' },
              ],
            },
            {
              type: 'string',
              key: 'enterpriseUrl',
              title: 'Enter your GitHub Enterprise URL',
              placeholder: 'company.ghe.com',
              required: true,
              when: [{ key: 'deploymentType', op: 'eq', value: 'enterprise' }],
            },
          ],
        },
      ],
    });

    const form = methods[0]?.form ?? [];
    assert.deepEqual(
      listVisibleFormFields(form, { deploymentType: 'github.com' }).map((field) => field.key),
      ['deploymentType'],
    );
    assert.deepEqual(
      listVisibleFormFields(form, { deploymentType: 'enterprise' }).map((field) => field.key),
      ['deploymentType', 'enterpriseUrl'],
    );
  });

  it('compares a visibility rule on a number or a boolean with the answer as text', () => {
    const methods = parseProviderSignInMethods({
      methods: [
        {
          id: 'device',
          type: 'oauth',
          form: [
            { type: 'boolean', key: 'useProxy', title: 'Use a proxy' },
            { type: 'string', key: 'proxy', title: 'Proxy', when: [{ key: 'useProxy', op: 'eq', value: true }] },
            { type: 'string', key: 'port', title: 'Port' },
            { type: 'string', key: 'serverName', title: 'Server name', when: [{ key: 'port', op: 'eq', value: 443 }] },
          ],
        },
      ],
    });

    const form = methods[0]?.form ?? [];
    assert.deepEqual(
      {
        withoutAnswers: listVisibleFormFields(form, {}).map((field) => field.key),
        onPort443: listVisibleFormFields(form, { port: '443' }).map((field) => field.key),
        onPort80: listVisibleFormFields(form, { port: '80' }).map((field) => field.key),
      },
      { withoutAnswers: ['port'], onPort443: ['port', 'serverName'], onPort80: ['port'] },
    );
  });
});

describe('validateFormAnswers', () => {
  const fields =
    parseProviderSignInMethods({
      methods: [
        {
          id: 'device',
          type: 'oauth',
          label: 'Login',
          form: [
            { type: 'string', key: 'deploymentType', title: 'Deployment', required: true },
            {
              type: 'string',
              key: 'enterpriseUrl',
              title: 'Enterprise URL',
              required: true,
              when: [{ key: 'deploymentType', op: 'eq', value: 'enterprise' }],
            },
          ],
        },
      ],
    })[0]?.form ?? [];

  it('keeps trimmed visible answers and drops hidden fields', () => {
    assert.deepEqual(validateFormAnswers(fields, { deploymentType: ' github.com ', enterpriseUrl: 'ignored.ghe.com' }), {
      deploymentType: 'github.com',
    });
  });

  it('rejects when a required visible field is missing', () => {
    assert.throws(
      () => validateFormAnswers(fields, { deploymentType: 'enterprise', enterpriseUrl: '   ' }),
      (error: unknown) =>
        error instanceof UserFacingError &&
        error.text.key === 'errors.providers.missingField' &&
        error.text.params.field === 'Enterprise URL',
    );
  });
});
