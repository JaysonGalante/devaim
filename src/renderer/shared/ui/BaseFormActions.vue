<script setup lang="ts">
// The buttons that end a form, on one line.
defineSlots<{ default(): unknown }>();
</script>

<template>
  <div class="form-actions"><slot /></div>
</template>
