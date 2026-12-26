<script setup lang="ts">
import { logEvent } from 'histoire/client';
import { markRaw, reactive } from 'vue';
import BaseIconButton from './BaseIconButton.vue';
import { ICONS, type IconName } from '../icons.ts';
import type { ButtonSize, IconButtonVariant } from './buttons.ts';

const ICON_NAMES = markRaw(Object.keys(ICONS) as IconName[]);
const VARIANTS = markRaw<IconButtonVariant[]>(['default', 'primary']);
const SIZES = markRaw<ButtonSize[]>(['regular', 'small']);
const state = reactive<{ icon: IconName; label: string; variant: IconButtonVariant; size: ButtonSize }>({
  icon: 'plus',
  label: 'New project',
  variant: 'default',
  size: 'regular',
});
</script>

<template>
  <Story title="Actions/BaseIconButton">
    <Variant title="Playground">
      <BaseIconButton
        :icon="state.icon"
        :label="state.label"
        :variant="state.variant"
        :size="state.size"
        @click="logEvent('click', $event)"
      />
      <template #controls>
        <HstSelect v-model="state.icon" title="icon" :options="ICON_NAMES" />
        <HstText v-model="state.label" title="label" />
        <HstSelect v-model="state.variant" title="variant" :options="VARIANTS" />
        <HstSelect v-model="state.size" title="size" :options="SIZES" />
      </template>
    </Variant>
    <Variant title="Every icon">
      <div class="story-row">
        <BaseIconButton v-for="name in ICON_NAMES" :key="name" :icon="name" :label="name" />
      </div>
    </Variant>
  </Story>
</template>
