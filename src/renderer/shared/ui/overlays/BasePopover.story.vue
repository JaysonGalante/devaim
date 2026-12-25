<script setup lang="ts">
import { logEvent } from 'histoire/client';
import { reactive } from 'vue';
import BaseLinkButton from '../actions/BaseLinkButton.vue';
import BasePopover from './BasePopover.vue';
import BaseStatusMessage from '../messages/BaseStatusMessage.vue';

const state = reactive({ count: 3, label: 'Notifications', title: 'Notifications' });
</script>

<template>
  <Story title="Overlays/BasePopover">
    <Variant title="Playground">
      <BasePopover
        icon="bell"
        :label="state.label"
        :title="state.title"
        :count="state.count"
        @opened="logEvent('opened', null)"
        @closed="logEvent('closed', null)"
      >
        <template #actions>
          <BaseLinkButton label="Mark all as read" />
        </template>
        <BaseStatusMessage message="An agent needs an answer in devaim-demo." />
      </BasePopover>
      <template #controls>
        <HstNumber v-model="state.count" title="count" />
        <HstText v-model="state.label" title="label" />
        <HstText v-model="state.title" title="title" />
      </template>
    </Variant>
    <Variant title="No count">
      <BasePopover icon="bell" label="Notifications" title="Notifications">
        <p>Nothing new.</p>
      </BasePopover>
    </Variant>
  </Story>
</template>
