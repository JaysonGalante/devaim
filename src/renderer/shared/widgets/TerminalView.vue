<script setup lang="ts">
import { onBeforeUnmount, onMounted, useId, useTemplateRef, watch } from 'vue';
import { type Text, text } from '#shared/i18n/text.ts';
import { AppText, useText } from '../i18n/index.ts';
import { BaseButton, BaseStatusMessage } from '../ui/index.ts';
import type { FocusableControl, TerminalViewHandle } from './handles.ts';
import { type TerminalScreen, type TerminalSize, createTerminalScreen } from './terminal-screen.ts';

// The screen of a program that runs in a terminal session of the main process, which the screen holding it starts and
// stops. write() shows what the program prints, reset() clears it; input reports what the user types, and resize the
// new columns and rows, which readSize() gives before a session starts. It draws itself the first time it has a size,
// as a hidden tab has none, and fits its size from then on. Tab is a key of the program: Ctrl+Tab and Ctrl+Shift+Tab
// leave it, as its hint tells while it has the focus. While status holds a message, such as the exit code of the
// program, a bar shows it with a Restart button. A screen reader hears it from a live region that stays in the page, as
// the bar is hidden while the program runs: the words of the bar are for the eye only. When the bar hides while it holds
// the focus, as once Restart is pressed, the terminal takes the focus.
const { status = null, findPreviousControl } = defineProps<{
  status?: Text | string | null;
  // Where Ctrl+Shift+Tab leaves the terminal to, read at each press. It is the control before the terminal otherwise.
  findPreviousControl?: () => FocusableControl | undefined;
}>();
const emit = defineEmits<{ input: [data: string]; resize: [size: TerminalSize]; restart: [] }>();

const render = useText();
const hintId = useId();
const panel = useTemplateRef<HTMLDivElement>('panel');
const screen = useTemplateRef<HTMLDivElement>('screen');
const statusBar = useTemplateRef<HTMLDivElement>('statusBar');
let terminalScreen: TerminalScreen | null = null;

onMounted(() => {
  if (!screen.value) return;
  terminalScreen = createTerminalScreen({ screen: screen.value, hintId, findPreviousControl: () => findPreviousControl?.() });
  terminalScreen.terminal.onData((data) => {
    emit('input', data);
  });
  terminalScreen.terminal.onResize(({ cols, rows }) => {
    emit('resize', { cols, rows });
  });
  terminalScreen.fit();
});

// Before the bar hides: it still holds the focus then.
watch(
  () => status,
  (value) => {
    if (value === null && statusBar.value?.contains(document.activeElement)) focus();
  },
);

onBeforeUnmount(() => {
  terminalScreen?.dispose();
  terminalScreen = null;
});

function write(data: string): void {
  terminalScreen?.terminal.write(data);
}

function reset(): void {
  terminalScreen?.terminal.reset();
}

function focus(): void {
  terminalScreen?.fit();
  terminalScreen?.terminal.focus();
}

function hasFocus(): boolean {
  return panel.value?.contains(document.activeElement) ?? false;
}

function readSize(): TerminalSize | null {
  return terminalScreen?.readSize() ?? null;
}

defineExpose({ write, reset, focus, hasFocus, readSize } satisfies TerminalViewHandle);
</script>

<template>
  <div ref="panel" class="terminal-panel">
    <div ref="screen" class="terminal-screen" role="region" :aria-label="render(text('shared.terminal.outputLabel'))" />
    <p :id="hintId" class="terminal-hint"><AppText :text="text('shared.terminal.leaveHint')" /></p>
    <BaseStatusMessage :message="status" is-visually-hidden />
    <div ref="statusBar" class="terminal-status" :hidden="status === null">
      <span aria-hidden="true"><AppText v-if="status !== null" :text="status" /></span>
      <BaseButton :label="text('shared.terminal.restart')" @click="emit('restart')" />
    </div>
  </div>
</template>
