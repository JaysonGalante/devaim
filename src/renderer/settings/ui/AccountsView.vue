<script setup lang="ts">
import { reactive, useTemplateRef } from 'vue';
import { type InlineTerminalHandle, InlineTerminalView } from '#renderer/terminals/index.ts';
import { useAccountForm } from '../application/use-account-form.ts';
import { useAccounts } from '../application/use-accounts.ts';
import { ACCOUNT_FORMS, type AccountSignIn } from '../domain/accounts.ts';
import AccountForm from './AccountForm.vue';
import AccountsSection from './AccountsSection.vue';

// Settings → Accounts, on the accounts, which the settings view reads again each time it shows the section, the
// settings of Figma, Trello and Confluence, and the terminal of the sign-ins to Claude Code and GitHub, whose end reads
// the accounts again.
const { accounts, error, isLoggingOut, logOut, readAgain } = useAccounts();
const forms = reactive({
  figma: useAccountForm(ACCOUNT_FORMS.figma),
  trello: useAccountForm(ACCOUNT_FORMS.trello),
  confluence: useAccountForm(ACCOUNT_FORMS.confluence),
});
const terminal = useTemplateRef<InlineTerminalHandle>('terminal');

function logIn({ kind, steps }: AccountSignIn): void {
  void terminal.value?.run(kind, steps);
}
</script>

<template>
  <AccountsSection :accounts="accounts" :error="error" :is-logging-out="isLoggingOut" @log-in="logIn" @log-out="logOut">
    <template #form="{ form }">
      <AccountForm
        v-model:values="forms[form].values"
        :fields="ACCOUNT_FORMS[form]"
        :saved-tokens="forms[form].savedTokens"
        :status="forms[form].status"
        @save="forms[form].save"
      />
    </template>
    <template #terminal>
      <InlineTerminalView ref="terminal" @exit="readAgain" />
    </template>
  </AccountsSection>
</template>
