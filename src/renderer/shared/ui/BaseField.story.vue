<script setup lang="ts">
import { reactive } from 'vue';
import BaseField from './BaseField.vue';
import BaseTextInput from './BaseTextInput.vue';

const state = reactive({ value: '', label: 'Jira URL', hint: 'Such as https://acme.atlassian.net.', error: '', isErrorPolite: false });
</script>

<template>
  <Story title="Forms/BaseField">
    <Variant title="Playground">
      <BaseField :label="state.label" :hint="state.hint" :error="state.error || null" :is-error-polite="state.isErrorPolite">
        <BaseTextInput v-model="state.value" type="url" />
      </BaseField>
      <template #controls>
        <HstText v-model="state.label" title="label" />
        <HstText v-model="state.hint" title="hint" />
        <HstText v-model="state.error" title="error" />
        <HstCheckbox v-model="state.isErrorPolite" title="isErrorPolite" />
      </template>
    </Variant>
  </Story>
</template>
