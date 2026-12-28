<script setup lang="ts">
import { logEvent } from 'histoire/client';
import { computed, ref } from 'vue';
import BaseSuggestingTextarea from './BaseSuggestingTextarea.vue';

const FRUITS = ['apple', 'apricot', 'banana', 'blueberry', 'cherry'];
const typed = ref('');
const caret = ref(0);
const activeId = ref<string | null>(null);
const groups = computed(() => {
  const query = typed.value.slice(0, caret.value).match(/@(\w*)$/)?.[1];
  const options = query === undefined ? [] : FRUITS.filter((fruit) => fruit.includes(query)).map((id) => ({ id }));
  return options.length > 0 ? [{ id: 'fruits', label: 'Fruits', options }] : [];
});
</script>

<template>
  <Story title="Forms/BaseSuggestingTextarea">
    <Variant title="Playground">
      <div style="padding-top: 220px">
        <BaseSuggestingTextarea
          v-model="typed"
          v-model:caret="caret"
          v-model:active-id="activeId"
          label="Message"
          placeholder="Type @ for a fruit…"
          list-label="Fruits"
          :groups="groups"
          is-growing
          @choose="logEvent('choose', $event)"
          @dismiss="logEvent('dismiss', {})"
        >
          <template #option="{ option }">
            <p style="padding: 4px 12px">{{ option.id }}</p>
          </template>
        </BaseSuggestingTextarea>
      </div>
    </Variant>
  </Story>
</template>
