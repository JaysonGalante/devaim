<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue';
import { formatHexColor, parseColor } from '#shared/color.ts';
import { type Text, rawText, text } from '#shared/i18n/text.ts';
import { AppText, useText } from '../../i18n/index.ts';
import BaseErrorMessage from '../messages/BaseErrorMessage.vue';

// A color, chosen in the color picker of the system or written as #rrggbb, or as #rrggbbaa for a translucent one. The model takes any
// color that parseColor() reads, and gives back a hex code. The picker knows no transparency: it keeps the one of the color. The model
// changes at each complete color. What is no color says so. The color that the field had when the user came then comes back as they
// leave, and with Escape at any time. Enter confirms the color: Escape then comes back to that one. Another window in front leaves the
// field as it is. The hint describes the field, such as the color that shows in its place. Its line stays without it, so that nothing
// under the field moves.
const { label, hint } = defineProps<{ label: Text | string; hint?: Text | string }>();
const value = defineModel<string>({ required: true });

// Colors to CSS, but here also the start of a longer one: three digits count once the user leaves, and four never do.
const THREE_DIGITS = /^#?[\da-f]{3}$/i;
const FOUR_DIGITS = /^#?[\da-f]{4}$/i;

const render = useText();
const id = useId();
const color = computed(() => parseColor(value.value));
const hex = computed(() => toHex(value.value) ?? value.value);
const typed = ref(hex.value);
const written = computed(() => {
  const words = typed.value.trim();
  return FOUR_DIGITS.test(words) ? null : (toHex(words) ?? toHex(`#${words}`));
});
// The color that comes back: the one that the screen or the picker gave, or the last one that the user confirmed.
let first = value.value;
// The last color that the user gave, to tell it from one that the screen gives, such as that of another theme.
let given = value.value;

watch(value, (next) => {
  if (toHex(next) !== toHex(given)) {
    first = next;
    typed.value = hex.value;
  }
  given = next;
});

function toHex(words: string): string | null {
  const read = parseColor(words);
  return read && formatHexColor(read);
}

function change(next: string | null): void {
  if (next === null || next === hex.value) return;
  given = next;
  value.value = next;
}

function follow(): void {
  if (!THREE_DIGITS.test(typed.value.trim())) change(written.value);
}

function confirm(): void {
  const { value: next } = written;
  if (next === null) {
    restore();
    return;
  }
  change(next);
  first = next;
  typed.value = next;
}

function restore(): void {
  if (value.value !== first) {
    given = first;
    value.value = first;
  }
  typed.value = toHex(first) ?? first;
}

// The page keeps the focus where it is while another window is in front.
function leave(event: Event): void {
  if (document.activeElement === event.target) return;
  confirm();
}

function pick(event: Event): void {
  const picked = parseColor((event.target as HTMLInputElement).value);
  if (!picked) return;
  const next = formatHexColor({ ...picked, alpha: color.value?.alpha ?? 1 });
  change(next);
  first = next;
  typed.value = next;
}
</script>

<template>
  <div class="color-field">
    <input
      class="color-field-picker"
      type="color"
      :value="hex.slice(0, 7)"
      :aria-label="render(text('common.colorPickerOf', { name: typeof label === 'string' ? rawText(label) : label }))"
      @input="pick"
    />
    <div class="color-field-words">
      <label class="color-field-label" :for="`${id}-code`"><AppText :text="label" /></label>
      <input
        :id="`${id}-code`"
        v-model="typed"
        class="color-field-code"
        type="text"
        autocomplete="off"
        spellcheck="false"
        :aria-invalid="written === null || undefined"
        :aria-describedby="written === null ? `${id}-error` : hint === undefined ? undefined : `${id}-hint`"
        @input="follow"
        @keydown.enter="confirm"
        @keydown.esc="restore"
        @blur="leave"
      />
    </div>
    <div class="color-field-note">
      <BaseErrorMessage :id="`${id}-error`" :error="written === null ? text('common.notAColor') : null" is-polite />
      <p v-if="hint !== undefined && written !== null" :id="`${id}-hint`" class="field-hint"><AppText :text="hint" /></p>
    </div>
  </div>
</template>
