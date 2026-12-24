<script setup lang="ts">
import { BasePill } from '#renderer/shared/ui/index.ts';
import { text } from '#shared/i18n/text.ts';
import { describeRisk } from '../domain/investigation-labels.ts';
import type { InvestigationFix } from '../domain/investigation-status.ts';

// The effort and the risk of a fix, as far as the agent gave them.
const { fix } = defineProps<{ fix: InvestigationFix }>();
</script>

<template>
  <BasePill v-if="fix.effort" :label="text('bug.fix.effort', { effort: fix.effort })" />
  <BasePill v-if="fix.risk" v-bind="describeRisk(fix.risk)" />
</template>
