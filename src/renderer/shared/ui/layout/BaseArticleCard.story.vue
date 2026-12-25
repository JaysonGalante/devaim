<script setup lang="ts">
import { ref } from 'vue';
import BaseArticleCard from './BaseArticleCard.vue';
import BaseButton from '../actions/BaseButton.vue';
import BasePill from '../messages/BasePill.vue';
import BaseSwitch from '../forms/BaseSwitch.vue';

const isOn = ref(true);
</script>

<template>
  <Story title="Layout/BaseArticleCard">
    <BaseArticleCard title="JaysonGalante/devaim" is-named-by-title>
      <template #actions>
        <BaseSwitch v-model="isOn" label="Watch" is-alone />
      </template>
      <template #buttons>
        <BaseButton label="Edit" />
      </template>
      <p>~/Documents/devaim</p>
    </BaseArticleCard>
    <BaseArticleCard is-named-by-title>
      <template #title>A title with a pill <BasePill label="Default" tone="accent" /></template>
      <p>The content of the card.</p>
    </BaseArticleCard>
  </Story>
</template>
