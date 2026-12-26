<script setup lang="ts">
import { logEvent } from 'histoire/client';
import { computed, ref } from 'vue';
import BaseCombobox from './BaseCombobox.vue';

const FRUITS = ['Apple', 'Apricot', 'Banana', 'Blueberry', 'Cherry'];
const typed = ref('');
const activeId = ref('Apple');
const hasError = ref(false);
const groups = computed(() => [
  {
    id: 'fruits',
    label: 'Fruits',
    options: FRUITS.filter((fruit) => fruit.toLowerCase().includes(typed.value.toLowerCase())).map((id) => ({ id })),
  },
  { id: 'new', label: 'Or something else', options: [{ id: 'new' }] },
]);
</script>

<template>
  <Story title="Forms/BaseCombobox">
    <Variant title="Playground">
      <BaseCombobox
        v-model="typed"
        v-model:active-id="activeId"
        label="Fruit"
        placeholder="Type a fruit…"
        icon="plus"
        :groups="groups"
        :error="hasError ? { raw: 'No such fruit.' } : null"
        @choose="logEvent('choose', $event)"
      >
        <template #option="{ option }">
          <p style="padding: 8px 12px">{{ option.id === 'new' ? 'Add this fruit' : option.id }}</p>
        </template>
      </BaseCombobox>
      <template #controls>
        <HstCheckbox v-model="hasError" title="error" />
      </template>
    </Variant>
  </Story>
</template>
