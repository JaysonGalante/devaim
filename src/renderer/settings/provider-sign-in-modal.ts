import {
  completeProviderOAuthSignIn,
  connectProviderWithApiKey,
  pollProviderOAuthSignIn,
  readProviderSignInMethods,
  saveProviderKey,
} from '#renderer/agents/index.ts';
import { buildButton, h, setChildren, setText } from '#renderer/shared/dom.ts';
import { formatError } from '#renderer/shared/format.ts';
import { openModal } from '#renderer/shared/modal.ts';
import { windowData } from '#renderer/shared/window-data.ts';
import type {
  ModelProvider,
  ModelProviderList,
  ProviderOAuthAttempt,
  ProviderSignInFormField,
  ProviderSignInMethod,
} from '#shared/contract';
import { text } from '#shared/i18n/text.ts';

const OAUTH_POLL_INTERVAL_MS = 250;
const DEVICE_CODE_PATTERN = /\bcode:\s*([A-Z0-9-]{4,})\b/i;

export function openProviderSignInModal(provider: ModelProvider): Promise<boolean | null> {
  const title = text('settings.providers.signInTitle', { provider: provider.label });
  let activeAttemptId: string | null = null;
  let pollTimer: ReturnType<typeof setTimeout> | undefined;
  let isClosed = false;
  let isCompletingManually = false;
  let stepGeneration = 0;

  const cleanup = () => {
    if (isClosed) return;
    isClosed = true;
    stepGeneration += 1;
    clearTimeout(pollTimer);
    const attemptId = activeAttemptId;
    activeAttemptId = null;
    if (attemptId)
      windowData()
        .agents.cancelProviderOAuthSignIn(attemptId)
        .catch(() => {});
  };

  return openModal<boolean>(
    title,
    (closeModal) => {
      const content = h('div', { class: 'provider-signin-step' });
      const errorArea = h('p', { class: 'form-error', role: 'alert', hidden: true });
      let methods: ProviderSignInMethod[] = [];

      const close = (result: boolean | null) => {
        cleanup();
        closeModal(result);
      };

      const container = h('div', { class: 'dialog-form' }, h('h2', { class: 'dialog-title' }, title), content, errorArea);

      loadMethods();
      return container;

      async function loadMethods(): Promise<void> {
        const generation = ++stepGeneration;
        clearError();
        setChildren(
          content,
          h('p', { class: 'muted', role: 'status' }, text('settings.providers.loadingSignIn', { provider: provider.label })),
          buildFooter(buildButton(text('common.cancel'), () => close(null), { variant: 'quiet', size: 'regular' })),
        );
        try {
          methods = await readProviderSignInMethods(windowData(), provider.id);
        } catch (error) {
          if (isClosed || generation !== stepGeneration) return;
          showError(formatError(error));
          const retryButton = buildButton(text('settings.providers.tryAgain'), () => loadMethods(), {
            variant: 'primary',
            size: 'regular',
          });
          setChildren(
            content,
            buildFooter(
              buildButton(text('common.cancel'), () => close(null), { variant: 'quiet', size: 'regular' }),
              retryButton,
            ),
          );
          retryButton.focus();
          return;
        }
        if (isClosed || generation !== stepGeneration) return;
        if (methods.length === 0) {
          showError(text('settings.providers.noSignInMethods', { provider: provider.label }));
          const closeButton = buildButton(text('common.close'), () => close(null), { variant: 'quiet', size: 'regular' });
          setChildren(content, buildFooter(closeButton));
          closeButton.focus();
          return;
        }
        if (methods.length === 1 && methods[0]) {
          selectMethod(methods[0]);
          return;
        }
        showMethodPicker();
      }

      function showMethodPicker(): void {
        stepGeneration += 1;
        clearError();
        const methodButtons = methods.map((method, index) =>
          buildButton(method.label, () => selectMethod(method), {
            variant: index === 0 ? 'primary' : 'default',
            size: 'regular',
          }),
        );
        setChildren(
          content,
          h('p', { class: 'field-hint' }, text('settings.providers.chooseSignInMethod', { provider: provider.label })),
          h('div', { class: 'provider-signin-methods' }, methodButtons),
          buildFooter(buildButton(text('common.cancel'), () => close(null), { variant: 'quiet', size: 'regular' })),
        );
        methodButtons[0]?.focus();
      }

      function selectMethod(method: ProviderSignInMethod): void {
        clearError();
        if (method.type === 'oauth' && method.form.length === 0) {
          startOAuth(method, {});
          return;
        }
        showMethodForm(method);
      }

      function showMethodForm(method: ProviderSignInMethod, initialAnswers: Record<string, string> = {}): void {
        const generation = ++stepGeneration;
        clearError();
        const answers: Record<string, string> = { ...initialAnswers };
        for (const field of method.form) {
          if (answers[field.key] === undefined && field.options?.[0]) answers[field.key] = field.options[0].value;
        }
        const fieldBindings = method.form.map((field) => buildDynamicFieldBinding(field, answers, updateVisibility));
        const keyInput =
          method.type === 'key'
            ? h('input', {
                id: 'provider-signin-api-key',
                class: 'input mono',
                type: 'password',
                autocomplete: 'off',
                spellcheck: 'false',
                required: true,
                placeholder: text('settings.providers.apiKeyPlaceholder'),
              })
            : null;
        const fieldsContainer = h(
          'div',
          { class: 'provider-signin-fields' },
          fieldBindings.map((binding) => binding.wrapper),
          keyInput
            ? h(
                'div',
                { class: 'field' },
                h('label', { class: 'field-label', for: keyInput.id }, text('settings.providers.apiKeyLabel')),
                keyInput,
              )
            : null,
        );
        updateVisibility();

        const submitButton = buildButton(
          method.type === 'key' ? text('settings.providers.saveKey') : text('settings.providers.continue'),
          () => {},
          { variant: 'primary', size: 'regular', type: 'submit' },
        );

        const form = h(
          'form',
          {
            class: 'provider-signin-step',
            onSubmit: async (event: Event) => {
              event.preventDefault();
              clearError();
              const missingField = method.form.find(
                (field) => isFieldVisible(field, answers) && field.required && !(answers[field.key] ?? '').trim(),
              );
              if (missingField) {
                showError(text('errors.providers.missingField', { field: missingField.title }));
                fieldBindings.find((binding) => binding.field.key === missingField.key)?.control.focus();
                return;
              }
              submitButton.disabled = true;
              try {
                if (method.type === 'key') {
                  await connectProviderWithApiKey(windowData(), provider.id, keyInput?.value ?? '', answers);
                  if (isClosed || generation !== stepGeneration) return;
                  close(true);
                  return;
                }
                await startOAuth(method, answers);
              } catch (error) {
                if (isClosed || generation !== stepGeneration) return;
                showError(formatError(error));
                submitButton.disabled = false;
              }
            },
          },
          fieldsContainer,
          buildFooter(
            methods.length > 1
              ? buildButton(text('common.cancel'), () => showMethodPicker(), { variant: 'quiet', size: 'regular' })
              : buildButton(text('common.cancel'), () => close(null), { variant: 'quiet', size: 'regular' }),
            submitButton,
          ),
        );
        setChildren(content, form);
        fieldsContainer.querySelector<HTMLElement>('input:not([disabled]), select:not([disabled])')?.focus();

        function updateVisibility(): void {
          for (const binding of fieldBindings) {
            const visible = isFieldVisible(binding.field, answers);
            binding.wrapper.hidden = !visible;
            binding.control.disabled = !visible;
          }
        }
      }

      async function startOAuth(method: ProviderSignInMethod, answers: Record<string, string>): Promise<void> {
        const generation = ++stepGeneration;
        clearError();
        setChildren(
          content,
          h('p', { class: 'muted', role: 'status' }, text('settings.providers.waitingForBrowser')),
          buildFooter(buildButton(text('common.cancel'), () => close(null), { variant: 'quiet', size: 'regular' })),
        );
        let attempt: ProviderOAuthAttempt;
        try {
          attempt = await windowData().agents.startProviderOAuthSignIn(provider.id, method.id, answers);
        } catch (error) {
          if (isClosed || generation !== stepGeneration) return;
          showError(formatError(error));
          showOAuthRetry(method, answers);
          return;
        }
        if (isClosed || generation !== stepGeneration) {
          windowData()
            .agents.cancelProviderOAuthSignIn(attempt.attemptId)
            .catch(() => {});
          return;
        }
        activeAttemptId = attempt.attemptId;
        showOAuthProgress(method, answers, attempt);
        schedulePoll(method, answers, attempt.attemptId);
      }

      function showOAuthProgress(method: ProviderSignInMethod, answers: Record<string, string>, attempt: ProviderOAuthAttempt): void {
        const deviceCode = extractDeviceCode(attempt.instructions);
        const copyButton = deviceCode
          ? buildButton(
              text('settings.providers.copyCode'),
              async () => {
                try {
                  await navigator.clipboard.writeText(deviceCode);
                  if (copyButton) setText(copyButton, text('settings.providers.codeCopied'));
                } catch {
                  // Ignore clipboard errors without falsely showing "Copied".
                }
              },
              { variant: 'quiet' },
            )
          : null;
        const codeForm = attempt.mode === 'code' || attempt.paste ? buildManualCodeForm(method, answers, attempt.attemptId) : null;
        const openPageButton = isWebUrl(attempt.url)
          ? buildButton(
              text('settings.providers.openSignInPage'),
              () => {
                windowData()
                  .desktop.openExternal(attempt.url)
                  .catch((error) => showError(formatError(error)));
              },
              { size: 'regular' },
            )
          : null;
        const cancelButton = buildButton(text('common.cancel'), () => close(null), { variant: 'quiet', size: 'regular' });
        setChildren(
          content,
          attempt.instructions ? h('p', { class: 'field-hint' }, attempt.instructions) : null,
          deviceCode ? h('div', { class: 'provider-device-code' }, h('code', { class: 'mono' }, deviceCode), copyButton) : null,
          h('p', { class: 'muted', role: 'status' }, text('settings.providers.waitingForBrowser')),
          codeForm,
          buildFooter(cancelButton, openPageButton),
        );
        if (attempt.mode === 'code') codeForm?.querySelector<HTMLInputElement>('input')?.focus();
        else (copyButton ?? openPageButton ?? cancelButton).focus();
      }

      function buildManualCodeForm(method: ProviderSignInMethod, answers: Record<string, string>, attemptId: string): HTMLFormElement {
        const input = h('input', {
          id: 'provider-oauth-code',
          class: 'input mono',
          type: 'text',
          autocomplete: 'off',
          spellcheck: 'false',
          required: true,
          placeholder: text('settings.providers.authCodePlaceholder'),
        });
        const submitButton = buildButton(text('settings.providers.completeSignIn'), () => {}, {
          variant: 'primary',
          size: 'regular',
          type: 'submit',
        });
        return h(
          'form',
          {
            class: 'provider-signin-fields',
            onSubmit: async (event: Event) => {
              event.preventDefault();
              clearError();
              submitButton.disabled = true;
              isCompletingManually = true;
              clearTimeout(pollTimer);
              try {
                await completeProviderOAuthSignIn(windowData(), attemptId, input.value);
                activeAttemptId = null;
                close(true);
              } catch (error) {
                isCompletingManually = false;
                if (isClosed) return;
                showError(formatError(error));
                submitButton.disabled = false;
                if (activeAttemptId === attemptId) schedulePoll(method, answers, attemptId);
              }
            },
          },
          h(
            'div',
            { class: 'field' },
            h('label', { class: 'field-label', for: input.id }, text('settings.providers.authCodeLabel')),
            h('div', { class: 'input-row' }, input, submitButton),
          ),
        );
      }

      function schedulePoll(method: ProviderSignInMethod, answers: Record<string, string>, attemptId: string): void {
        clearTimeout(pollTimer);
        pollTimer = setTimeout(async () => {
          if (isClosed || isCompletingManually || activeAttemptId !== attemptId) return;
          try {
            const status = await pollProviderOAuthSignIn(windowData(), attemptId);
            if (isClosed || isCompletingManually || activeAttemptId !== attemptId) return;
            if (status.status === 'pending') {
              schedulePoll(method, answers, attemptId);
              return;
            }
            activeAttemptId = null;
            if (status.status === 'complete') {
              close(true);
              return;
            }
            showError(status.status === 'failed' ? status.message : text('settings.providers.signInExpired'));
            showOAuthRetry(method, answers);
          } catch (error) {
            if (isClosed || isCompletingManually || activeAttemptId !== attemptId) return;
            activeAttemptId = null;
            showError(formatError(error));
            showOAuthRetry(method, answers);
          }
        }, OAUTH_POLL_INTERVAL_MS);
      }

      function showOAuthRetry(method: ProviderSignInMethod, answers: Record<string, string>): void {
        const retryButton = buildButton(
          text('settings.providers.tryAgain'),
          () => (method.form.length > 0 ? showMethodForm(method, answers) : startOAuth(method, answers)),
          { variant: 'primary', size: 'regular' },
        );
        setChildren(
          content,
          buildFooter(
            buildButton(text('common.cancel'), () => close(null), { variant: 'quiet', size: 'regular' }),
            retryButton,
          ),
        );
        retryButton.focus();
      }

      function clearError(): void {
        errorArea.hidden = true;
        errorArea.textContent = '';
      }

      function showError(message: Parameters<typeof setText>[1]): void {
        setText(errorArea, message);
        errorArea.hidden = false;
      }
    },
    { size: 'narrow', onClose: cleanup },
  );
}

export function openApiKeyModal(provider: ModelProvider): Promise<ModelProviderList | null> {
  const title = text('settings.providers.enterKeyTitle', { provider: provider.label });
  return openModal<ModelProviderList>(
    title,
    (close) => {
      const input = h('input', {
        id: 'provider-api-key',
        class: 'input mono',
        type: 'password',
        autocomplete: 'off',
        spellcheck: 'false',
        required: true,
        placeholder: text('settings.providers.apiKeyPlaceholder'),
      });
      const errorArea = h('p', { class: 'form-error', role: 'alert', hidden: true });
      const saveButton = buildButton(text('settings.providers.saveKey'), () => {}, {
        variant: 'primary',
        size: 'regular',
        type: 'submit',
      });
      const form = h(
        'form',
        {
          class: 'dialog-form',
          onSubmit: async (event: Event) => {
            event.preventDefault();
            saveButton.disabled = true;
            errorArea.hidden = true;
            try {
              close(await saveProviderKey(windowData(), provider.id, input.value));
            } catch (error) {
              setText(errorArea, formatError(error));
              errorArea.hidden = false;
              saveButton.disabled = false;
            }
          },
        },
        h('h2', { class: 'dialog-title' }, title),
        h('div', { class: 'field' }, h('label', { class: 'field-label', for: input.id }, text('settings.providers.apiKeyLabel')), input),
        errorArea,
        h(
          'div',
          { class: 'dialog-footer' },
          provider.keyPageUrl
            ? buildButton(text('settings.providers.getKey'), () => windowData().desktop.openExternal(provider.keyPageUrl ?? ''), {
                variant: 'quiet',
                size: 'regular',
              })
            : null,
          buildButton(text('common.cancel'), () => close(null), { variant: 'quiet', size: 'regular' }),
          saveButton,
        ),
      );
      queueMicrotask(() => input.focus());
      return form;
    },
    { size: 'narrow' },
  );
}

function buildDynamicFieldBinding(
  field: ProviderSignInFormField,
  answers: Record<string, string>,
  onVisibilityChange: () => void,
): { field: ProviderSignInFormField; wrapper: HTMLDivElement; control: HTMLInputElement | HTMLSelectElement } {
  const controlId = `provider-signin-field-${field.key}`;
  if (field.options && field.options.length > 0) {
    const select = h(
      'select',
      {
        id: controlId,
        class: 'input',
        onChange: () => {
          answers[field.key] = select.value;
          onVisibilityChange();
        },
      },
      field.options.map((option) =>
        h(
          'option',
          { value: option.value, selected: option.value === (answers[field.key] ?? field.options?.[0]?.value) },
          option.description ? `${option.label} — ${option.description}` : option.label,
        ),
      ),
    );
    const wrapper = h('div', { class: 'field' }, h('label', { class: 'field-label', for: controlId }, field.title), select);
    return { field, wrapper, control: select };
  }
  const input = h('input', {
    id: controlId,
    class: 'input',
    type: 'text',
    autocomplete: 'off',
    spellcheck: 'false',
    required: field.required,
    placeholder: field.placeholder ?? '',
    value: answers[field.key] ?? '',
    onInput: () => {
      answers[field.key] = input.value;
      onVisibilityChange();
    },
  });
  const wrapper = h('div', { class: 'field' }, h('label', { class: 'field-label', for: controlId }, field.title), input);
  return { field, wrapper, control: input };
}

function isFieldVisible(field: ProviderSignInFormField, answers: Record<string, string>): boolean {
  if (!field.when || field.when.length === 0) return true;
  return field.when.every((rule) => (answers[rule.key] ?? '') === rule.value);
}

function isWebUrl(url: string): boolean {
  try {
    const { protocol } = new URL(url);
    return protocol === 'https:' || protocol === 'http:';
  } catch {
    return false;
  }
}

function extractDeviceCode(instructions: string): string | null {
  return DEVICE_CODE_PATTERN.exec(instructions)?.[1] ?? null;
}

function buildFooter(...children: Array<HTMLElement | null>): HTMLDivElement {
  return h('div', { class: 'dialog-footer' }, children);
}
