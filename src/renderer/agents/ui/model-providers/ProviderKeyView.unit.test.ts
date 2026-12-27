import { screen, within } from '@testing-library/vue';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { ModelProvider, ModelProviderList } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import type { Language } from '#shared/i18n/languages.ts';
import { createTextRenderer } from '#shared/i18n/render-text.ts';
import { type MessageKey, text } from '#shared/i18n/text.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateModelProvider } from '#test-support/generators/model-providers.ts';
import { type Markup, describeMarkup } from '#test-support/markup.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import ProviderKeyView from './ProviderKeyView.vue';

const CLAUDE_API = generateModelProvider({
  id: 'anthropic',
  label: 'Claude API',
  keyPageUrl: 'https://console.anthropic.com/settings/keys',
});
const MISTRAL = generateModelProvider({ id: 'mistral', label: 'Mistral' });
const LIST: ModelProviderList = { providers: [CLAUDE_API], warning: null };

function element(tag: string, attributes: Record<string, string> = {}, ...children: Array<Node | string | null>): HTMLElement {
  const created = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) created.setAttribute(name, value);
  created.append(...children.filter((child): child is Node | string => child !== null && child !== ''));
  return created;
}

// The markup of the old key dialog (settings/provider-sign-in-modal.ts, deleted when the dialogs moved to Vue), written
// from the old code and checked against the old dialog drawn in each state of a capture, in English and French: a form
// named by a copy of its title, the field of the key, the alert, then Get a key when the provider has a page that gives
// one, Cancel and Save key, disabled while it saves.
function buildOldKeyDialog(
  language: Language,
  provider: string,
  { hasKeyPage = true, isSaving = false, error }: { hasKeyPage?: boolean; isSaving?: boolean; error?: string } = {},
): HTMLElement {
  const render = createTextRenderer(language);
  const t = (key: MessageKey) => render(text(key));
  const title = render(text('settings.providers.enterKeyTitle', { provider }));
  const button = (label: string, variant: string, isSubmit = false, isDisabled = false) =>
    element(
      'button',
      { class: `button button-${variant}`, type: isSubmit ? 'submit' : 'button', ...(isDisabled ? { disabled: '' } : {}) },
      label,
    );
  return element(
    'dialog',
    { class: 'dialog dialog-narrow', 'aria-label': title, open: '' },
    element(
      'form',
      { class: 'dialog-form' },
      element('h2', { class: 'dialog-title' }, title),
      element(
        'div',
        { class: 'field' },
        element('label', { class: 'field-label', for: 'provider-api-key' }, t('settings.providers.apiKeyLabel')),
        element('input', {
          id: 'provider-api-key',
          class: 'input mono',
          type: 'password',
          autocomplete: 'off',
          spellcheck: 'false',
          required: '',
          placeholder: t('settings.providers.apiKeyPlaceholder'),
        }),
      ),
      error === undefined
        ? element('p', { class: 'form-error', role: 'alert', hidden: '' })
        : element('p', { class: 'form-error', role: 'alert' }, error),
      element(
        'div',
        { class: 'dialog-footer' },
        hasKeyPage ? button(t('settings.providers.getKey'), 'quiet') : null,
        button(t('common.cancel'), 'quiet'),
        button(t('settings.providers.saveKey'), 'primary', true, isSaving),
      ),
    ),
  );
}

// What the user approved: Save key keeps the focus while it saves, unavailable rather than disabled.
function withApprovedChanges(dialog: HTMLElement): HTMLElement {
  const changed = dialog.cloneNode(true) as HTMLElement;
  for (const button of changed.querySelectorAll('button[type="submit"][disabled]')) {
    button.removeAttribute('disabled');
    button.setAttribute('aria-disabled', 'true');
  }
  return changed;
}

// What no one sees: the dialog is named by its title, not by a copy; the field of BaseField holds a hidden error line
// after its control.
function withInvisibleChanges(dialog: HTMLElement): HTMLElement {
  const changed = dialog.cloneNode(true) as HTMLElement;
  changed.removeAttribute('aria-label');
  changed.setAttribute('aria-labelledby', 'title');
  changed.querySelector('h2')?.setAttribute('id', 'title');
  for (const field of changed.querySelectorAll('.field'))
    field.append(element('p', { id: 'error', class: 'form-error', role: 'alert', hidden: '' }));
  return changed;
}

// The ids of the old dialog were fixed, those of Vue are generated. Vue writes the classes a component is given after or
// before its own: the order changes nothing.
function describeDialog(dialog: Element): Markup | null {
  const merged = dialog.cloneNode(true);
  merged.normalize();
  return describeMarkup(merged, (name, value) => {
    if (name === 'id' || name === 'for' || name === 'aria-labelledby' || name === 'aria-describedby') return '(id)';
    return name === 'class' ? value.split(' ').sort().join(' ') : value;
  });
}

function describeFocus(): string {
  const focused = document.activeElement;
  if (!(focused instanceof HTMLElement) || !focused.isConnected || focused === document.body) return '(page)';
  if (focused instanceof HTMLInputElement) return `field ${document.querySelector(`label[for="${focused.id}"]`)?.textContent ?? '?'}`;
  return focused.textContent;
}

beforeEach(() => {
  // happy-dom does not hide [hidden] elements, as browsers do: axe would check what the page hides.
  const style = document.createElement('style');
  style.textContent = '[hidden] { display: none; }';
  document.head.append(style);
});

afterEach(() => {
  document.head.replaceChildren();
});

async function settle(): Promise<void> {
  for (let round = 0; round < 5; round += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}

function setUpKeys(language: Language) {
  const saveKey = answerWhenTold<[string, string], ModelProviderList>();
  const devaim = createFakeDevaim({ saveProviderKey: saveKey.call, openExternal: () => Promise.resolve() });
  const app = createScreenApp({ devaim, language });
  const opener = element('button', { type: 'button' }, 'Opener');
  document.body.append(opener);
  onTestFinished(() => {
    opener.remove();
  });
  const render = createTextRenderer(language);
  const t = (key: MessageKey) => render(text(key));
  // As Settings → Model providers does: the dialog shows until it reports the key saved or the user closed it. Chromium
  // reports the close of a dialog the screen stopped drawing once it is gone; happy-dom at once, which the screen ignores.
  const open = async (provider: ModelProvider) => {
    const onSaved = vi.fn();
    const onClose = vi.fn();
    let isShown = true;
    const end = (report: () => void) => {
      if (!isShown) return;
      isShown = false;
      report();
      mounted.unmount();
    };
    opener.focus();
    const { mounted } = await app.mountScreen(ProviderKeyView, {
      provider,
      onSaved: () => {
        end(onSaved);
      },
      onClose: () => {
        end(onClose);
      },
    });
    await settle();
    return { onSaved, onClose };
  };
  const dialog = () => screen.getByRole('dialog');
  const click = (name: string) => userEvent.click(within(dialog()).getByRole('button', { name }));
  const expectOld = (old: HTMLElement, focus: string) => {
    expect({ markup: describeDialog(dialog()), focus: describeFocus() }).toEqual({
      markup: describeDialog(withApprovedChanges(withInvisibleChanges(old))),
      focus,
    });
  };
  return { devaim, t, open, click, expectOld, saveKey };
}

describe.each<Language>(['en', 'fr'])('ProviderKeyView in %s', (language) => {
  it('draws the field of the key as the old dialog did, with the focus in it, then saves the key and reports it saved', async () => {
    const { devaim, t, open, click, expectOld, saveKey } = setUpKeys(language);
    const { onSaved, onClose } = await open(CLAUDE_API);
    expectOld(buildOldKeyDialog(language, 'Claude API'), `field ${t('settings.providers.apiKeyLabel')}`);

    await userEvent.type(screen.getByLabelText(t('settings.providers.apiKeyLabel')), 'short');
    await click(t('settings.providers.saveKey'));
    expectOld(buildOldKeyDialog(language, 'Claude API', { isSaving: true }), t('settings.providers.saveKey'));
    saveKey.answers[0]?.reject(new UserFacingError('errors.providers.invalidKey'));
    await settle();
    expectOld(buildOldKeyDialog(language, 'Claude API', { error: t('errors.providers.invalidKey') }), t('settings.providers.saveKey'));
    await click(t('settings.providers.getKey'));
    await userEvent.clear(screen.getByLabelText(t('settings.providers.apiKeyLabel')));
    await userEvent.type(screen.getByLabelText(t('settings.providers.apiKeyLabel')), 'sk-ant-1');
    await click(t('settings.providers.saveKey'));
    saveKey.answers[1]?.resolve(LIST);
    await settle();

    expect({
      dialogs: screen.queryAllByRole('dialog').length,
      focus: describeFocus(),
      saved: onSaved.mock.calls.length,
      closed: onClose.mock.calls.length,
      keys: devaim.saveProviderKey.mock.calls,
      pages: devaim.openExternal.mock.calls,
    }).toEqual({
      dialogs: 0,
      focus: 'Opener',
      saved: 1,
      closed: 0,
      keys: [
        ['anthropic', 'short'],
        ['anthropic', 'sk-ant-1'],
      ],
      pages: [['https://console.anthropic.com/settings/keys']],
    });
  });

  it('draws no Get a key for a provider without a page that gives one, as the old dialog did, and closes on Cancel', async () => {
    const { t, open, click, expectOld } = setUpKeys(language);
    const { onSaved, onClose } = await open(MISTRAL);
    expectOld(buildOldKeyDialog(language, 'Mistral', { hasKeyPage: false }), `field ${t('settings.providers.apiKeyLabel')}`);

    await click(t('common.cancel'));

    expect({
      dialogs: screen.queryAllByRole('dialog').length,
      focus: describeFocus(),
      saved: onSaved.mock.calls.length,
      closed: onClose.mock.calls.length,
    }).toEqual({ dialogs: 0, focus: 'Opener', saved: 0, closed: 1 });
  });
});

describe('ProviderKeyView', () => {
  it('reports the close when the browser closes the dialog on Escape, even while the key saves, and nothing of the save then', async () => {
    const { open, click, saveKey } = setUpKeys('en');
    const { onSaved, onClose } = await open(CLAUDE_API);
    await userEvent.type(screen.getByLabelText('API key'), 'sk-ant-1');
    await click('Save key');

    // happy-dom does not close a dialog on Escape: what Chromium does.
    const dialog = screen.getByRole<HTMLDialogElement>('dialog');
    if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close();
    saveKey.answers[0]?.resolve(LIST);
    await settle();

    expect({ closed: onClose.mock.calls.length, saved: onSaved.mock.calls.length, focus: describeFocus() }).toEqual({
      closed: 1,
      saved: 0,
      focus: 'Opener',
    });
  });

  it('says a refused key again, even in the same words, in a new alert that a screen reader announces', async () => {
    const { open, click, saveKey } = setUpKeys('en');
    await open(CLAUDE_API);
    await userEvent.type(screen.getByLabelText('API key'), 'short');
    await click('Save key');
    saveKey.answers[0]?.reject(new UserFacingError('errors.providers.invalidKey'));
    await settle();
    const first = screen.getByRole('alert');

    await click('Save key');
    saveKey.answers[1]?.reject(new UserFacingError('errors.providers.invalidKey'));
    await settle();

    expect({ text: screen.getByRole('alert').textContent, isNew: screen.getByRole('alert') !== first }).toEqual({
      text: 'Enter a valid API key.',
      isNew: true,
    });
  });

  it('has no accessibility violations', async () => {
    const { open } = setUpKeys('en');
    await open(CLAUDE_API);

    expect(await listAxeViolations(screen.getByRole('dialog'))).toEqual([]);
  });
});
