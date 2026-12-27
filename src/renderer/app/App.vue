<script setup lang="ts">
import { BaseBanner, BaseButton } from '#renderer/shared/ui/index.ts';
import { text } from '#shared/i18n/text.ts';
import AppShell from './AppShell.vue';
import { useNavigation } from './navigation.ts';
import StartFailure from './StartFailure.vue';
import { useUncaughtErrors } from './uncaught-errors.ts';
import { useAppStart } from './use-app-start.ts';

// The window: the shell, or why devaim could not start, with the last error that no screen shows over it.
const { isReady, error, failures, isStarting, start } = useAppStart();
const uncaughtErrors = useUncaughtErrors();
const navigation = useNavigation();

// The button that had the focus goes. Before the start, there is no screen to give it to, and showing one would forget
// which one the window showed last.
function dismiss(): void {
  uncaughtErrors.dismiss();
  if (isReady.value) void navigation.showAgain();
}
</script>

<template>
  <BaseBanner
    v-if="uncaughtErrors.last"
    :key="uncaughtErrors.count"
    class="app-error"
    :message="text('app.shell.error', { error: uncaughtErrors.last })"
    tone="danger"
  >
    <template #actions><BaseButton :label="text('common.dismiss')" variant="quiet" @click="dismiss" /></template>
  </BaseBanner>
  <AppShell v-if="isReady" />
  <StartFailure v-else-if="failures > 0" :error="error" :failures="failures" :is-starting="isStarting" @try-again="start" />
</template>
