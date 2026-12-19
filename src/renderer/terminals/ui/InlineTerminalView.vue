<script setup lang="ts">
import { shallowRef, useTemplateRef } from 'vue';
import { useText } from '#renderer/shared/i18n/index.ts';
import { BaseHint } from '#renderer/shared/ui/index.ts';
import { TerminalView, type TerminalViewHandle } from '#renderer/shared/widgets/index.ts';
import { type Text, text } from '#shared/i18n/text.ts';
import { useTerminalSession } from '../application/use-terminal-session.ts';
import type { InlineTerminalHandle } from './handles.ts';

// A terminal under the content of a screen, hidden until the screen runs a program in it through run(), such as a
// sign-in of Settings → Accounts, with the steps to follow above it. Each kind of program gets a screen of its own.
// exit reports each end of a program, with its kind and exit code, such as for the screen to read again what it changed.
const emit = defineEmits<{ exit: [kind: string, exitCode: number] }>();

const render = useText();
const screen = useTemplateRef<TerminalViewHandle>('screen');
const steps = shallowRef<Text | string | null>(null);
const isShown = shallowRef(false);
const { kind, status, run, restart, input, resize } = useTerminalSession(screen, {
  onExit: (programKind, exitCode) => {
    emit('exit', programKind, exitCode);
  },
});

defineExpose({
  // The steps change once the program of the last kind has stopped, as the old inline terminal did; it hid empty ones.
  run: async (programKind, programSteps) => {
    await run(programKind, () => {
      steps.value = programSteps === undefined || programSteps === '' ? null : programSteps;
      isShown.value = true;
    });
  },
} satisfies InlineTerminalHandle);
</script>

<template>
  <div class="inline-terminal-block" role="region" :aria-label="render(text('shared.terminal.inlineLabel'))" :hidden="!isShown">
    <BaseHint :message="steps" :hidden="steps === null" />
    <div class="inline-terminal">
      <TerminalView v-if="kind !== null" :key="kind" ref="screen" :status="status" @input="input" @resize="resize" @restart="restart" />
    </div>
  </div>
</template>
