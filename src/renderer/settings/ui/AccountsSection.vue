<script setup lang="ts">
import { computed } from 'vue';
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseButton, BaseCard, BaseErrorMessage, BaseHint, BasePill } from '#renderer/shared/ui/index.ts';
import type { AccountsSummary } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { type AccountFormId, type AccountSignIn, describeAccounts } from '../domain/accounts.ts';

// Settings → Accounts: a card for each account devaim and its agents use, the form of its settings for those that have
// one, drawn by the form slot, and the terminal of the sign-ins under the cards, drawn by the terminal slot. Until the
// first read answers, a line says the accounts load. An error, of the last read or of a log-out, takes the place of the
// cards: its line stays in the page, hidden, while there is none, so that a screen reader says the next one.
const { accounts, error, isLoggingOut } = defineProps<{
  accounts: AccountsSummary | undefined;
  error: Error | null;
  isLoggingOut: boolean;
}>();
const emit = defineEmits<{ logIn: [signIn: AccountSignIn]; logOut: [] }>();
defineSlots<{ form(props: { form: AccountFormId }): unknown; terminal(): unknown }>();

const cards = computed(() => accounts && describeAccounts(accounts));
const isLoading = computed(() => cards.value === undefined && error === null);
</script>

<template>
  <div class="settings-section">
    <h2 class="settings-section-title"><AppText :text="text('settings.accounts.title')" /></h2>
    <p class="muted"><AppText :text="text('settings.accounts.description')" /></p>
    <div class="settings-cards" :aria-busy="isLoading ? 'true' : undefined">
      <BaseErrorMessage :error="error" />
      <p v-if="isLoading" class="muted"><AppText :text="text('settings.accounts.loading')" /></p>
      <template v-else-if="error === null && cards">
        <BaseCard v-for="card in cards" :key="card.id" :title="card.title">
          <template #actions>
            <BasePill :label="card.status" :tone="card.isConnected ? 'success' : 'neutral'" />
            <BaseButton
              v-if="card.action?.type === 'logOut'"
              :label="text('settings.accounts.logOut')"
              variant="quiet"
              :is-busy="isLoggingOut"
              @click="emit('logOut')"
            />
            <BaseButton
              v-else-if="card.action?.type === 'logIn'"
              :label="text('settings.accounts.logIn')"
              @click="emit('logIn', card.action.signIn)"
            />
          </template>
          <p v-if="card.details !== null"><AppText :text="card.details" /></p>
          <BaseHint :message="card.hint" />
          <slot v-if="card.form !== null" name="form" :form="card.form" />
        </BaseCard>
      </template>
    </div>
    <slot name="terminal" />
  </div>
</template>
