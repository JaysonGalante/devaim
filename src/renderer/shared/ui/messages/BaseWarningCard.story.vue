<script setup lang="ts">
import BaseButton from '../actions/BaseButton.vue';
import BaseWarningCard from './BaseWarningCard.vue';
</script>

<template>
  <Story title="Messages/BaseWarningCard">
    <BaseWarningCard
      title="Confluence has a newer version of this page."
      message="Discard your local changes to get it, then apply them again."
    >
      <template #actions>
        <BaseButton label="Discard local changes" variant="danger-quiet" />
      </template>
    </BaseWarningCard>
  </Story>
</template>
