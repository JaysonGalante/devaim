<script setup lang="ts">
import { computed, shallowRef, useId, watch } from 'vue';
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseInlineField, BaseSelect } from '#renderer/shared/ui/index.ts';
import type { ModelList } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { type ModelSelection, chooseModel, describeModelChoices } from '../domain/model-choices.ts';

// The model and the effort an agent runs with, among the models the main process lists, with a warning, which
// describes the model list, when the model cannot run. It shows the selection without an effort its listed model
// does not offer, and gives what the user picks; it never changes the selection on its own.
const { modelList, disabled } = defineProps<{ modelList: ModelList; disabled?: boolean }>();
const selection = defineModel<ModelSelection>({ required: true });

const warningId = `${useId()}-warning`;
const choices = computed(() => describeModelChoices(selection.value, modelList));

// The list of models is drawn from the selection given to the picker, and drawn again when the models change, but
// not when the screen gives back the selection the user just picked: a model that OpenCode does not list stays in the
// list while the user tries others, and goes once the selection comes from elsewhere, such as the settings once saved.
let picked: ModelSelection | null = null;
const drawnModel = shallowRef(selection.value.model);
watch(selection, (next) => {
  const isPick = next === picked;
  picked = null;
  if (!isPick) drawnModel.value = next.model;
});
watch(
  () => modelList,
  () => {
    drawnModel.value = selection.value.model;
  },
);
const models = computed(() => describeModelChoices({ model: drawnModel.value, variant: null }, modelList).models);

const model = computed({
  get: () => choices.value.selection.model ?? '',
  set: (value) => {
    pick(chooseModel(choices.value.selection, value || null, modelList));
  },
});
const effort = computed({
  get: () => choices.value.selection.variant ?? '',
  set: (value) => {
    pick({ model: choices.value.selection.model, variant: value || null });
  },
});

function pick(next: ModelSelection): void {
  picked = next;
  selection.value = next;
}
</script>

<template>
  <div class="model-picker">
    <BaseInlineField :label="text('shared.modelPicker.model')">
      <BaseSelect
        v-model="model"
        :options="models"
        :groups="choices.modelGroups"
        :described-by="choices.warning ? warningId : undefined"
        :disabled="disabled"
      />
    </BaseInlineField>
    <BaseInlineField :label="text('shared.modelPicker.effort')">
      <BaseSelect v-model="effort" :options="choices.efforts" is-narrow :disabled="disabled || choices.isEffortOff" />
    </BaseInlineField>
    <p :id="warningId" class="model-warning" :hidden="!choices.warning"><AppText v-if="choices.warning" :text="choices.warning" /></p>
  </div>
</template>
