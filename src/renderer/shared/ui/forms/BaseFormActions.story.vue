<script setup lang="ts">
import { text } from '#shared/i18n/text.ts';
import BaseButton from '../actions/BaseButton.vue';
import BaseFormActions from './BaseFormActions.vue';
</script>

<template>
  <Story title="Forms/BaseFormActions">
    <BaseFormActions>
      <BaseButton :label="text('common.cancel')" />
      <BaseButton :label="text('common.save')" variant="primary" type="submit" />
    </BaseFormActions>
  </Story>
</template>
