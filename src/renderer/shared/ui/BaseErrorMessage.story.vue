<script setup lang="ts">
import { markRaw } from 'vue';
import BaseErrorMessage from './BaseErrorMessage.vue';

const ERROR = markRaw(new Error('The repository could not be read.'));
</script>

<template>
  <Story title="Messages/BaseErrorMessage">
    <Variant title="A thrown error">
      <BaseErrorMessage :error="ERROR" />
    </Variant>
    <Variant title="A text">
      <BaseErrorMessage error="The token was refused." />
    </Variant>
    <Variant title="Polite">
      <BaseErrorMessage error="Enter a URL that starts with https://." is-polite />
    </Variant>
  </Story>
</template>
