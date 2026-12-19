<script setup lang="ts">
import { BaseButton, BaseField, BaseFormActions, BaseStatusMessage, BaseTextInput } from '#renderer/shared/ui/index.ts';
import type { SecretName } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';
import type { AccountField } from '../domain/accounts.ts';

// The form of the settings of an account, in its card of Settings → Accounts: a field for each setting and each token,
// a token field saying when the settings hold its token, never showing it, and Save with the status of the last save.
const { fields, savedTokens, status } = defineProps<{
  fields: readonly AccountField[];
  savedTokens: ReadonlySet<SecretName>;
  status: Text | null;
}>();
const emit = defineEmits<{ save: [] }>();
const values = defineModel<Readonly<Record<string, string>>>('values', { required: true });

// As the old form drew them: an empty placeholder on a token field the settings do not hold.
function describePlaceholder(field: AccountField): Text | string | undefined {
  if (!field.isToken) return field.placeholder;
  return savedTokens.has(field.name) ? text('settings.form.savedPlaceholder') : '';
}

function change(name: string, value: string): void {
  values.value = { ...values.value, [name]: value };
}
</script>

<template>
  <form class="settings-form" @submit.prevent="emit('save')">
    <BaseField v-for="field in fields" :key="field.name" :label="field.label">
      <BaseTextInput
        :model-value="values[field.name] ?? ''"
        :type="field.isToken ? 'password' : 'text'"
        :autocomplete="field.isToken ? 'off' : undefined"
        :placeholder="describePlaceholder(field)"
        @update:model-value="change(field.name, $event)"
      />
    </BaseField>
    <BaseFormActions>
      <BaseButton :label="text('common.save')" variant="primary" size="regular" type="submit" />
      <BaseStatusMessage :message="status" is-small />
    </BaseFormActions>
  </form>
</template>
