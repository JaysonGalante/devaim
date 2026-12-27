<script setup lang="ts">
import { logEvent } from 'histoire/client';
import { markRaw, reactive } from 'vue';
import BaseIconButton from './BaseIconButton.vue';
import { ICONS, type IconName } from '../icons.ts';
import type { ButtonSize, IconButtonVariant } from './buttons.ts';

const ICON_NAMES = markRaw(Object.keys(ICONS) as IconName[]);
const VARIANTS = markRaw<IconButtonVariant[]>(['default', 'primary', 'danger']);
const SIZES = markRaw<ButtonSize[]>(['regular', 'small']);
const state = reactive<{
  icon: IconName;
  label: string;
  variant: IconButtonVariant;
  size: ButtonSize;
  isBusy: boolean;
  isCurrent: boolean;
  count: number;
}>({
  icon: 'plus',
  label: 'New project',
  variant: 'default',
  size: 'regular',
  isBusy: false,
  isCurrent: false,
  count: 0,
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
        :is-busy="state.isBusy"
        :is-current="state.isCurrent"
        :count="state.count"
        @click="logEvent('click', $event)"
      />
      <template #controls>
        <HstSelect v-model="state.icon" title="icon" :options="ICON_NAMES" />
        <HstText v-model="state.label" title="label" />
        <HstSelect v-model="state.variant" title="variant" :options="VARIANTS" />
        <HstSelect v-model="state.size" title="size" :options="SIZES" />
        <HstCheckbox v-model="state.isBusy" title="isBusy" />
        <HstCheckbox v-model="state.isCurrent" title="isCurrent" />
        <HstNumber v-model="state.count" title="count" />
      </template>
    </Variant>
    <Variant title="Variants">
      <div class="story-row">
        <BaseIconButton v-for="variant in VARIANTS" :key="variant" icon="trash" :label="variant" :variant="variant" />
      </div>
    </Variant>
    <Variant title="Busy">
      <BaseIconButton icon="trash" label="Delete" variant="danger" is-busy />
    </Variant>
    <Variant title="Current">
      <div class="story-row">
        <BaseIconButton icon="folder" label="Projects" is-current />
        <BaseIconButton icon="bell" label="Notifications" />
      </div>
    </Variant>
    <Variant title="Count">
      <BaseIconButton icon="home" label="Overview, 3 projects need your attention" :count="3" />
    </Variant>
    <Variant title="Every icon">
      <div class="story-row">
        <BaseIconButton v-for="name in ICON_NAMES" :key="name" :icon="name" :label="name" />
      </div>
    </Variant>
  </Story>
</template>
