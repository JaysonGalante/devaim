<script setup lang="ts">
import { type WritableComputedRef, computed, onMounted, shallowRef, useId, useTemplateRef, watch } from 'vue';
import { useText } from '#renderer/shared/i18n/index.ts';
import {
  BaseButton,
  BaseErrorMessage,
  BaseField,
  BaseFormActions,
  BaseStatusMessage,
  BaseTextInput,
  type TextInputHandle,
} from '#renderer/shared/ui/index.ts';
import type { McpServerDraft } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';
import type { ServerFormState } from '../../domain/connectors.ts';
import type { McpServerFormHandle } from './handles.ts';

// The form that adds an MCP server, or edits one in place of its card, in Settings → Connectors. Why its last save
// failed shows under the fields, drawn afresh at each failure, so that a screen reader says it even in the same words.
// A field the main process refused is marked invalid and described by it, after its hint, and takes the focus. The form
// that adds a server has a status line under that one, which says which server it added. The form that edits one is
// named by its title, takes the focus on its Name field as it shows, and closes on Cancel or Escape. Each field shows
// what the server holds, live, until the user changes it, then keeps what was typed until the form closes. The button
// that saves stays focused while it saves, as the user approved. clear() of its template ref empties the fields.
const props = defineProps<{
  initial: McpServerDraft;
  state: ServerFormState;
  submitLabel: Text;
  submitVariant: 'default' | 'primary';
  label?: Text | string;
  hasStatus?: boolean;
  status?: Text | null;
  isCancellable?: boolean;
  isFocusedOnShow?: boolean;
}>();
const emit = defineEmits<{ save: [draft: McpServerDraft]; cancel: [] }>();

const render = useText();
const errorId = useId();
// What the user typed in each field, which the field shows rather than what the server holds.
const typed = shallowRef<Partial<McpServerDraft>>({});
const name = field('name');
const target = field('target');
const inputs = { name: useTemplateRef<TextInputHandle>('name'), target: useTemplateRef<TextInputHandle>('target') };
const refusedField = computed(() => (props.state.failure?.kind === 'refused' ? props.state.failure.problem.field : null));
const error = computed(() => {
  const failure = props.state.failure;
  if (failure === null) return null;
  return failure.kind === 'refused' ? failure.problem.message : failure.error;
});

onMounted(() => {
  if (props.isFocusedOnShow) inputs.name.value?.focus();
});

// Each refusal gives the focus to the field refused, as the old form did.
watch(
  () => props.state.failures,
  () => {
    if (refusedField.value !== null) inputs[refusedField.value].value?.focus();
  },
  { flush: 'post' },
);

function field(key: keyof McpServerDraft): WritableComputedRef<string> {
  return computed({
    get: () => typed.value[key] ?? props.initial[key],
    set: (value) => {
      typed.value = { ...typed.value, [key]: value };
    },
  });
}

function save(): void {
  emit('save', { name: name.value, target: target.value });
}

function cancelOnEscape(event: KeyboardEvent): void {
  if (!props.isCancellable || event.key !== 'Escape') return;
  event.preventDefault();
  emit('cancel');
}

defineExpose({
  clear: () => {
    typed.value = {};
  },
} satisfies McpServerFormHandle);
</script>

<template>
  <form
    class="settings-form"
    :aria-label="label === undefined ? undefined : render(label)"
    @submit.prevent="save"
    @keydown="cancelOnEscape"
  >
    <BaseField :label="text('common.name')">
      <BaseTextInput
        ref="name"
        v-model="name"
        class="mono"
        autocomplete="off"
        spellcheck="false"
        :is-invalid="refusedField === 'name'"
        :described-by="refusedField === 'name' ? errorId : undefined"
      />
    </BaseField>
    <BaseField :label="text('settings.connectors.target')" :hint="text('settings.connectors.targetHint')">
      <BaseTextInput
        ref="target"
        v-model="target"
        class="mono"
        autocomplete="off"
        spellcheck="false"
        :is-invalid="refusedField === 'target'"
        :described-by="refusedField === 'target' ? errorId : undefined"
      />
    </BaseField>
    <BaseErrorMessage :id="errorId" :key="state.failures" :error="error" />
    <BaseStatusMessage v-if="hasStatus" is-small :message="status ?? null" />
    <BaseFormActions>
      <BaseButton :label="submitLabel" :variant="submitVariant" type="submit" :is-busy="state.isSaving" />
      <BaseButton v-if="isCancellable" :label="text('common.cancel')" variant="quiet" @click="emit('cancel')" />
    </BaseFormActions>
  </form>
</template>
