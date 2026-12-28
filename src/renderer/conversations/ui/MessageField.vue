<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, useTemplateRef, watch } from 'vue';
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseField, BaseIcon, BaseSuggestingTextarea, type TextareaHandle } from '#renderer/shared/ui/index.ts';
import type { CommandChoice, FoundFile } from '#shared/contract';
import { type MessageKey, text } from '#shared/i18n/text.ts';
import { type Trigger, complete, describeFile, filterCommands, findTrigger } from '../domain/suggestions.ts';
import type { MessageFieldHandle } from './handles.ts';

// The text of the message. A "/" at its start lists the commands and the skills, and an "@" the files of the project.
const { commands, files, isSearching } = defineProps<{
  commands: readonly CommandChoice[];
  files: readonly FoundFile[];
  // Whether the files are not those of the last words yet.
  isSearching: boolean;
}>();
const emit = defineEmits<{
  // What the user types after an "@". Null while they type no file.
  search: [query: string | null];
  mention: [path: string];
  attach: [files: File[]];
  keydown: [event: KeyboardEvent];
}>();
const message = defineModel<string>({ required: true });

interface Suggestion {
  readonly id: string;
  // What goes in the text.
  readonly value: string;
  readonly label: string;
  readonly detail: string;
  readonly file?: FoundFile;
}

const GROUP_LABELS = { command: 'conversations.suggestions.commands', skill: 'conversations.suggestions.skills' } as const satisfies Record<
  CommandChoice['kind'],
  MessageKey
>;

const field = useTemplateRef<TextareaHandle>('field');
const caret = ref(0);
const activeId = ref<string | null>(null);
// The user closed the list there with Escape. It opens again for the next "/" or "@".
const dismissed = shallowRef<Trigger | null>(null);
// An Enter pressed before devaim knows whether it is for the list.
let heldEnter: KeyboardEvent | null = null;
const trigger = computed(() => findTrigger(message.value, caret.value));
const isDismissed = computed(() => dismissed.value?.start === trigger.value?.start && dismissed.value?.kind === trigger.value?.kind);

const groups = computed(() => {
  if (trigger.value === null || isDismissed.value) return [];
  if (trigger.value.kind === 'file') {
    const options = files.map(suggestFile);
    return options.length > 0 ? [{ id: 'files', label: text('conversations.suggestions.files'), options }] : [];
  }
  const matching = filterCommands(commands, trigger.value.query);
  return (['command', 'skill'] as const).flatMap((kind) => {
    const options = matching.filter((command) => command.kind === kind).map(suggestCommand);
    return options.length > 0 ? [{ id: kind, label: text(GROUP_LABELS[kind]), options }] : [];
  });
});
// The user types a file, and the ones that match come in a moment.
const isWaiting = computed(() => trigger.value?.kind === 'file' && isSearching && !isDismissed.value);
const suggestions = computed(() => groups.value.flatMap(({ options }) => options));

watch(trigger, (now) => {
  if (now === null) dismissed.value = null;
});
watch(
  () => (trigger.value?.kind === 'file' ? trigger.value.query : null),
  (query) => {
    emit('search', query);
  },
);

// The id of a row takes no space, and a path can have some.
function suggestFile(file: FoundFile): Suggestion {
  const { name, folder } = describeFile(file);
  return { id: encodeURIComponent(file.path), value: `@${file.path}`, label: name, detail: folder, file };
}

function suggestCommand({ kind, name, description }: CommandChoice): Suggestion {
  return { id: `${kind}-${encodeURIComponent(name)}`, value: `/${name}`, label: `/${name}`, detail: description };
}

async function choose(id: string): Promise<void> {
  const chosen = suggestions.value.find((suggestion) => suggestion.id === id);
  if (!chosen || trigger.value === null) return;
  const completed = complete(message.value, trigger.value, chosen.value);
  message.value = completed.text;
  if (chosen.file) emit('mention', chosen.file.path);
  await moveCaret(completed.caret);
}

async function moveCaret(position: number): Promise<void> {
  await nextTick();
  field.value?.moveCaret(position);
}

// The list is not up to date yet, but the key is for it: Enter would send a message that is not finished, and Escape stop the agent.
function onKeydown(event: KeyboardEvent): void {
  const isPlain = !event.isComposing && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey;
  if (!isWaiting.value || !isPlain || !['Enter', 'Tab', 'Escape'].includes(event.key)) {
    emit('keydown', event);
    return;
  }
  event.preventDefault();
  if (event.key === 'Escape') dismissed.value = trigger.value;
  // A key held down comes again and again: only the first one counts.
  if (!event.repeat) heldEnter = event.key === 'Enter' ? event : null;
}

// Nothing matches what looked like a file, such as "@bob": the Enter was for the message.
watch(isWaiting, (isNow) => {
  const enter = heldEnter;
  heldEnter = null;
  if (!isNow && enter && trigger.value?.kind === 'file' && files.length === 0) emit('keydown', enter);
});
watch(message, () => {
  heldEnter = null;
});

function takePastedFiles(event: ClipboardEvent): void {
  const pasted = [...(event.clipboardData?.files ?? [])];
  if (pasted.length === 0) return;
  // A copied cell of a sheet comes as a picture too, but the user means its text. A copied file can come with its name as a text.
  if (['text/plain', 'text/html'].every((type) => event.clipboardData?.getData(type))) return;
  event.preventDefault();
  emit('attach', pasted);
}

defineExpose({
  focus: () => {
    field.value?.focus();
  },
  // Types an "@" where the user was, after a space when it needs one.
  startFile: async () => {
    const position = field.value?.readCaret() ?? message.value.length;
    const before = message.value.slice(0, position);
    const sign = before === '' || /\s$/.test(before) ? '@' : ' @';
    message.value = `${before}${sign}${message.value.slice(position)}`;
    field.value?.focus();
    await moveCaret(position + sign.length);
  },
} satisfies MessageFieldHandle);
</script>

<template>
  <BaseField :label="text('conversations.message.label')" is-label-muted>
    <BaseSuggestingTextarea
      ref="field"
      v-model="message"
      v-model:caret="caret"
      v-model:active-id="activeId"
      rows="2"
      is-growing
      :groups="groups"
      :is-outdated="isWaiting"
      :list-label="text('conversations.suggestions.list')"
      :placeholder="text('conversations.message.placeholder')"
      @choose="choose"
      @dismiss="dismissed = trigger"
      @keydown="onKeydown"
      @paste="takePastedFiles"
    >
      <template #option="{ option }">
        <span class="suggestion">
          <BaseIcon v-if="option.file" :name="option.file.kind === 'folder' ? 'folder' : 'file'" />
          <span class="suggestion-label"><AppText :text="option.label" /></span>
          <span class="suggestion-detail muted"><AppText :text="option.detail" /></span>
        </span>
      </template>
    </BaseSuggestingTextarea>
  </BaseField>
</template>

<style scoped lang="scss">
.suggestion {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-1) var(--space-2);
}

.suggestion-label {
  flex: none;
  max-width: 60%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.suggestion-detail {
  min-width: 0;
  overflow: hidden;
  font-size: var(--font-size-xs);
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
