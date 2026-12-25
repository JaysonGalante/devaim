<script setup lang="ts">
import { logEvent } from 'histoire/client';
import BasePillButton from './BasePillButton.vue';
</script>

<template>
  <Story title="Actions/BasePillButton">
    <Variant title="Suggestions under a field">
      <div class="story-row">
        <BasePillButton label="qwen3-coder:30b" @click="logEvent('click', $event)" />
        <BasePillButton label="llama3.3:70b" @click="logEvent('click', $event)" />
      </div>
    </Variant>
  </Story>
</template>
