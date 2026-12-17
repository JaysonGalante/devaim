<script setup lang="ts">
import type { Text } from '#shared/i18n/text.ts';
import { useText } from './use-text.ts';

const props = defineProps<{ text: Text | string }>();

const render = useText();
</script>

<template>{{ render(props.text) }}</template>
