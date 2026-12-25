<script setup lang="ts">
import BaseHint from './BaseHint.vue';
import BaseLinkButton from '../actions/BaseLinkButton.vue';
</script>

<template>
  <Story title="Messages/BaseHint">
    <Variant title="A detail">
      <BaseHint message="Checked 5 minutes ago." />
    </Variant>
    <Variant title="With a link button">
      <BaseHint message="Checked 5 minutes ago.">
        <BaseLinkButton label="Check now" />
      </BaseHint>
    </Variant>
  </Story>
</template>
