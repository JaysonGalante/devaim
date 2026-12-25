<script setup lang="ts">
import { computed, useId } from 'vue';
import { useText } from '#renderer/shared/i18n/index.ts';
import { BaseArticleCard, BaseButton, BaseField, BaseHint, BasePill, BaseTextInput } from '#renderer/shared/ui/index.ts';
import type { VertexStatus } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { VERTEX_LABEL, VERTEX_PROJECT_EXAMPLE, describeVertex } from '../../domain/model-providers.ts';
import ProviderSwitch from '../ProviderSwitch.vue';
import SetupStep from './SetupStep.vue';

// The card of Vertex AI in Settings → Model providers: its switch, then its three steps, to install the Google Cloud
// CLI, to sign in with Google, and the form of the Google Cloud project, whose fields are described by the role that the
// account needs on it. While Vertex AI is off, its steps wait.
const { status, isOn, isSwitchSaving, isSaving } = defineProps<{
  status: VertexStatus;
  // Whether Vertex AI is on, as saved: its pills, and whether its steps can be used.
  isOn: boolean;
  isSwitchSaving: boolean;
  isSaving: boolean;
}>();
const emit = defineEmits<{ install: []; signIn: []; save: [] }>();
// What the switch shows, and the fields of the form.
const shownIsOn = defineModel<boolean>('switch', { required: true });
const projectId = defineModel<string>('projectId', { required: true });
const location = defineModel<string>('location', { required: true });

const NAMED = { provider: VERTEX_LABEL };

const render = useText();
const roleHintId = useId();
const card = computed(() => describeVertex(status, isOn));
</script>

<template>
  <BaseArticleCard :title="VERTEX_LABEL" is-named-by-title>
    <template #actions>
      <BasePill v-if="card.pill !== null" :label="card.pill.label" :tone="card.pill.tone" />
      <BasePill v-if="!isOn" :label="text('settings.providers.off')" tone="neutral" />
      <ProviderSwitch v-model="shownIsOn" :provider="VERTEX_LABEL" :is-saving="isSwitchSaving" />
    </template>
    <BaseHint :message="text('settings.providers.vertexDescription')" />
    <ol class="setup-steps">
      <SetupStep
        :done-label="text('settings.providers.done')"
        :title="text('settings.providers.installGoogleCloudCli')"
        :is-done="card.isInstalled"
      >
        <BaseButton
          v-if="!card.isInstalled"
          :label="text('settings.providers.install')"
          :aria-label="text('settings.providers.installLabel', NAMED)"
          :disabled="!isOn"
          @click="emit('install')"
        />
      </SetupStep>
      <SetupStep
        :done-label="text('settings.providers.done')"
        :title="text('settings.providers.googleSignInTitle')"
        :is-done="card.isSignedIn"
      >
        <BaseButton
          v-if="card.signIn !== null"
          :label="card.signIn.label"
          :aria-label="card.signIn.name"
          :disabled="!isOn"
          @click="emit('signIn')"
        />
      </SetupStep>
      <SetupStep :done-label="text('settings.providers.done')" :title="text('settings.providers.chooseProject')" :is-done="card.hasProject">
        <form class="vertex-form" :aria-label="render(text('settings.providers.chooseProject'))" @submit.prevent="emit('save')">
          <BaseField :label="text('settings.providers.projectId')">
            <BaseTextInput
              v-model="projectId"
              class="mono"
              autocomplete="off"
              spellcheck="false"
              :placeholder="VERTEX_PROJECT_EXAMPLE"
              :described-by="roleHintId"
              :disabled="!isOn"
            />
          </BaseField>
          <BaseField :label="text('settings.providers.region')">
            <BaseTextInput
              v-model="location"
              class="mono"
              autocomplete="off"
              spellcheck="false"
              :described-by="roleHintId"
              :disabled="!isOn"
            />
          </BaseField>
          <BaseButton
            :label="text('common.save')"
            :aria-label="text('settings.providers.saveProjectLabel', NAMED)"
            type="submit"
            :is-busy="isSaving"
            :disabled="!isOn"
          />
        </form>
      </SetupStep>
    </ol>
    <BaseHint :id="roleHintId" :message="text('settings.providers.vertexRoleHint')" />
  </BaseArticleCard>
</template>
