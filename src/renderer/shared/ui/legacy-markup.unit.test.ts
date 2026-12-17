import { describe, expect, it } from 'vitest';
import type { Component } from 'vue';
import { UserFacingError } from '#shared/errors.ts';
import { type Text, text } from '#shared/i18n/text.ts';
import { renderComponent } from '#test-support/render-component.ts';
import BaseButton from './BaseButton.vue';
import BaseErrorMessage from './BaseErrorMessage.vue';
import BaseIcon from './BaseIcon.vue';
import BaseIconButton from './BaseIconButton.vue';
import BaseLinkButton from './BaseLinkButton.vue';
import BasePill from './BasePill.vue';
import BaseSwitch from './BaseSwitch.vue';
import type { ButtonSize, ButtonVariant } from './buttons.ts';
import { ICONS, type IconName } from './icons.ts';
import type { Tone } from './tones.ts';

// The legacy builders read the window language when they load. A screen keeps its look when it moves to Vue only if
// the Base components draw the markup that the builders draw: this file goes when the builders go (#133, step 5).
Object.assign(window, { devaim: { appLanguage: 'en' } });
const { buildButton, buildErrorText, buildPill, buildSwitch, h } = await import('../dom.ts');
const { buildIcon } = await import('../icons.ts');

describe('the Base components draw the markup of the legacy builders', () => {
  it.each<{ variant: ButtonVariant; size: ButtonSize; type: 'button' | 'submit'; title?: Text; ariaLabel?: Text; disabled?: boolean }>([
    { variant: 'default', size: 'small', type: 'button' },
    { variant: 'primary', size: 'regular', type: 'submit' },
    { variant: 'quiet', size: 'small', type: 'button', title: text('common.close') },
    { variant: 'danger-quiet', size: 'regular', type: 'button', ariaLabel: text('settings.skills.removeLabel', { name: 'triage' }) },
    { variant: 'default', size: 'small', type: 'button', disabled: true },
  ])('BaseButton: the $variant $size $type button of buildButton()', ({ disabled = false, ...options }) => {
    const legacy = buildButton(text('common.save'), () => undefined, { ...options, disabled });

    const vue = drawComponent(BaseButton, { label: text('common.save'), ...options }, disabled ? { disabled } : {});

    expect(describeMarkup(vue)).toEqual(describeMarkup(legacy));
  });

  it.each<Tone | undefined>([undefined, 'success', 'warning', 'danger', 'accent', 'neutral'])(
    'BasePill: the %s pill of buildPill()',
    (tone) => {
      const legacy = buildPill(text('common.running'), tone);

      const vue = drawComponent(BasePill, { label: text('common.running'), tone });

      expect(describeMarkup(vue)).toEqual(describeMarkup(legacy));
    },
  );

  it.each(Object.keys(ICONS) as IconName[])('BaseIcon: the %s icon of buildIcon()', (name) => {
    const legacy = buildIcon(name);

    const vue = drawComponent(BaseIcon, { name });

    expect(describeMarkup(vue)).toEqual(describeMarkup(legacy));
  });

  it('BaseIconButton: the icon buttons of the sidebar', () => {
    const legacy = h(
      'button',
      { class: 'icon-button', type: 'button', title: text('common.newProject'), 'aria-label': text('common.newProject') },
      buildIcon('plus'),
    );

    const vue = drawComponent(BaseIconButton, { icon: 'plus', label: text('common.newProject') });

    expect(describeMarkup(vue)).toEqual(describeMarkup(legacy));
  });

  it('BaseLinkButton: the link buttons of the screens', () => {
    const legacy = h('button', { class: 'link-button', type: 'button' }, text('settings.about.seeRelease'));

    const vue = drawComponent(BaseLinkButton, { label: text('settings.about.seeRelease') });

    expect(describeMarkup(vue)).toEqual(describeMarkup(legacy));
  });

  it.each<{ label: string; error: unknown }>([
    { label: 'user-facing', error: new UserFacingError('settings.memories.deleted') },
    { label: 'unexpected', error: new Error('Disk full') },
  ])('BaseErrorMessage: the $label error of buildErrorText()', ({ error }) => {
    const legacy = buildErrorText(error);

    const vue = drawComponent(BaseErrorMessage, { error });

    expect(describeMarkup(vue)).toEqual(describeMarkup(legacy));
  });
});

describe('the Base components draw the look of the legacy builders, with the accessibility wiring they add', () => {
  it('BaseSwitch: the switch card of buildSwitch(), its hint describing the switch instead of naming it', () => {
    const label = text('settings.providers.freeModels');
    const hint = text('settings.providers.freeModelsHint');
    const legacy = buildSwitch({ id: 'free-models', label, hint, checked: true, onChange: () => undefined });
    const withoutWiring = (name: string, value: string) =>
      ['id', 'aria-hidden', 'aria-describedby'].includes(name) ? null : name === 'for' ? 'the switch' : value;

    const vue = drawComponent(BaseSwitch, { label, hint, modelValue: true });

    expect(describeMarkup(vue, withoutWiring)).toEqual(describeMarkup(legacy, withoutWiring));
  });
});

function drawComponent(component: Component, props: Record<string, unknown>, attrs: Record<string, unknown> = {}): Element {
  const { container } = renderComponent(component, { props, attrs });
  const element = container.firstElementChild;
  if (!element) throw new Error('The component drew nothing.');
  return element;
}

type Markup = string | { tag: string; attributes: Record<string, string>; children: Markup[] };

// normalize rewrites an attribute value, or drops the attribute when it returns null.
function describeMarkup(node: Node, normalize: (name: string, value: string) => string | null = (_, value) => value): Markup | null {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent === '' ? null : node.textContent;
  if (!(node instanceof Element)) return null;
  const attributes = [...node.attributes].flatMap(({ name, value }): Array<[string, string]> => {
    const normalized = normalize(name.toLowerCase(), value);
    return normalized === null ? [] : [[name.toLowerCase(), normalized]];
  });
  return {
    tag: node.tagName.toLowerCase(),
    attributes: Object.fromEntries(attributes.sort()),
    children: [...node.childNodes].map((child) => describeMarkup(child, normalize)).filter((child): child is Markup => child !== null),
  };
}
