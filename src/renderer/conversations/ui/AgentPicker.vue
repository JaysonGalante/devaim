<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue';
import { BasePillPopover, BaseRadioCards } from '#renderer/shared/ui/index.ts';
import type { AgentChoice } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { findAgentName } from '../domain/suggestions.ts';

// Which agent of the config reads the next message, such as Plan, which changes no file. A command can choose another one too.
const { agents, agentId, failures } = defineProps<{ agents: readonly AgentChoice[]; agentId: string; failures: number }>();
const emit = defineEmits<{ choose: [agentId: string] }>();

const name = computed(() => findAgentName(agents, agentId));
const cards = computed(() => agents.map((agent) => ({ value: agent.id, label: agent.name, description: agent.description })));

// The card that the user has just chosen, until the agent changes, or until devaim could not change it.
const chosen = shallowRef<string | null>(agentId);
watch([() => agentId, () => failures], () => {
  chosen.value = agentId;
});

// The user can go back to the first agent before OpenCode has answered for the second one.
function choose(next: string | null): void {
  if (next === null) return;
  chosen.value = next;
  emit('choose', next);
}
</script>

<template>
  <BasePillPopover
    :label="name"
    :aria-label="text('conversations.message.agent', { agent: name })"
    :panel-label="text('conversations.message.agentChoice')"
  >
    <BaseRadioCards
      :model-value="chosen"
      :legend="text('conversations.message.agentChoice')"
      :options="cards"
      is-stacked
      @update:model-value="choose"
    />
  </BasePillPopover>
</template>
