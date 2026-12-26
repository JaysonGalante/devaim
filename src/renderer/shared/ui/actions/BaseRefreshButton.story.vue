<script setup lang="ts">
import { logEvent } from 'histoire/client';
import { computed, reactive } from 'vue';
import { text } from '#shared/i18n/text.ts';
import BaseRefreshButton from './BaseRefreshButton.vue';

const MINUTE_MS = 60 * 1000;
const openedAt = Date.now();

const state = reactive({ minutesAgo: 2, isReading: false, isUnavailable: false });
const readAt = computed(() => openedAt - state.minutesAgo * MINUTE_MS);
</script>

<template>
  <Story title="Actions/BaseRefreshButton">
    <Variant title="Playground">
      <BaseRefreshButton
        :read-at="readAt"
        :is-reading="state.isReading"
        :is-unavailable="state.isUnavailable"
        @click="logEvent('click', $event)"
      />
      <template #controls>
        <HstNumber v-model="state.minutesAgo" title="minutes since the last read" />
        <HstCheckbox v-model="state.isReading" title="isReading" />
        <HstCheckbox v-model="state.isUnavailable" title="isUnavailable" />
      </template>
    </Variant>
    <Variant title="With the time of the last read">
      <div class="story-row">
        <BaseRefreshButton :read-at="openedAt" :is-reading="false" />
        <BaseRefreshButton :read-at="openedAt - 2 * MINUTE_MS" :is-reading="false" />
        <BaseRefreshButton :read-at="openedAt - 2 * MINUTE_MS" is-reading />
      </div>
    </Variant>
    <Variant title="Before the first read">
      <BaseRefreshButton :read-at="0" :is-reading="false" />
    </Variant>
    <Variant title="With words">
      <div class="story-row">
        <BaseRefreshButton :label="text('settings.skills.syncNow')" :is-reading="false" />
        <BaseRefreshButton :label="text('settings.skills.syncNow')" is-reading />
        <BaseRefreshButton :label="text('settings.skills.syncNow')" :is-reading="false" is-unavailable />
      </div>
    </Variant>
  </Story>
</template>
