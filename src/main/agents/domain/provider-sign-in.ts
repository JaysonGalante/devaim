import type {
  ProviderSignInFormCondition,
  ProviderSignInFormField,
  ProviderSignInFormOption,
  ProviderSignInMethod,
} from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';

export interface RawIntegrationFormField {
  type?: string;
  key?: string;
  title?: string;
  placeholder?: string;
  required?: boolean;
  options?: Array<{ label?: string; value?: string; description?: string }>;
  when?: Array<{ key?: string; op?: string; value?: string | number | boolean }>;
}

export interface RawIntegrationMethod {
  id?: string;
  type?: string;
  label?: string;
  form?: RawIntegrationFormField[];
}

export interface RawIntegrationInfo {
  id?: string;
  name?: string;
  methods?: RawIntegrationMethod[];
}

export function parseProviderSignInMethods(integration: RawIntegrationInfo): ProviderSignInMethod[] {
  const oauthMethods: ProviderSignInMethod[] = [];
  const keyMethods: ProviderSignInMethod[] = [];
  for (const method of integration.methods ?? []) {
    if (method.type === 'oauth' && method.id) {
      oauthMethods.push({
        id: method.id,
        type: 'oauth',
        label: method.label?.trim() || method.id,
        form: parseFormFields(method.form),
      });
    } else if (method.type === 'key') {
      keyMethods.push({
        id: 'key',
        type: 'key',
        label: method.label?.trim() || 'API key',
        form: parseFormFields(method.form),
      });
    }
  }
  return [...oauthMethods, ...keyMethods];
}

export function listVisibleFormFields(fields: ProviderSignInFormField[], answers: Record<string, string>): ProviderSignInFormField[] {
  return fields.filter((field) => isFieldVisible(field, answers));
}

export function validateFormAnswers(fields: ProviderSignInFormField[], rawAnswers: Record<string, string> = {}): Record<string, string> {
  const normalized: Record<string, string> = {};
  for (const field of fields) {
    const rawValue = rawAnswers[field.key];
    if (rawValue !== undefined) normalized[field.key] = rawValue.trim();
  }
  const validated: Record<string, string> = {};
  for (const field of listVisibleFormFields(fields, normalized)) {
    const value = normalized[field.key] ?? '';
    if (field.required && !value) {
      throw new UserFacingError('errors.providers.missingField', { field: field.title });
    }
    if (value) validated[field.key] = value;
  }
  return validated;
}

function parseFormFields(fields: RawIntegrationFormField[] | undefined): ProviderSignInFormField[] {
  const parsed: ProviderSignInFormField[] = [];
  for (const field of fields ?? []) {
    if (field.type !== 'string' || !field.key || !field.title) continue;
    const options: ProviderSignInFormOption[] | undefined = field.options
      ?.filter((option): option is { label: string; value: string; description?: string } => Boolean(option.label && option.value))
      .map((option) => ({
        label: option.label,
        value: option.value,
        ...(option.description ? { description: option.description } : {}),
      }));
    const when: ProviderSignInFormCondition[] | undefined = field.when
      ?.filter((rule): rule is { key: string; op: 'eq'; value: string | number | boolean } =>
        Boolean(rule.key && rule.op === 'eq' && rule.value !== undefined),
      )
      .map((rule) => ({ key: rule.key, op: 'eq', value: String(rule.value) }));
    parsed.push({
      type: 'string',
      key: field.key,
      title: field.title,
      ...(field.placeholder ? { placeholder: field.placeholder } : {}),
      required: Boolean(field.required),
      ...(options && options.length > 0 ? { options } : {}),
      ...(when && when.length > 0 ? { when } : {}),
    });
  }
  return parsed;
}

function isFieldVisible(field: ProviderSignInFormField, answers: Record<string, string>): boolean {
  if (!field.when || field.when.length === 0) return true;
  return field.when.every((rule) => (answers[rule.key] ?? '') === rule.value);
}
