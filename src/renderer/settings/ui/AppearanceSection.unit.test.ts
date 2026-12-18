import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';
import { UserFacingError } from '#shared/errors.ts';
import { describeMarkup } from '#test-support/markup.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import AppearanceSection from './AppearanceSection.vue';

// The markup the old section drew (settings/appearance-section.ts, deleted when the section moved to Vue), as the
// settings held the dark theme. The look of the section comes from its classes. The ids that link the hint to the
// group, and the name of the radios, are generated in Vue: only whether they are there counts.
const withoutGeneratedNames = (name: string, value: string) => (['id', 'aria-describedby', 'name'].includes(name) ? '' : value);
const OLD_MARKUP = [
  '<div class="settings-section"><h2 class="settings-section-title">Appearance</h2>',
  '<fieldset class="field" aria-describedby="theme-hint"><legend class="field-label">Theme</legend><div class="radio-row">',
  '<label class="radio-option"><input type="radio" name="theme" value="system">System</label>',
  '<label class="radio-option"><input type="radio" name="theme" value="dark">Dark</label>',
  '<label class="radio-option"><input type="radio" name="theme" value="light">Light</label></div>',
  '<p id="theme-hint" class="field-hint">System follows the light or dark mode of your computer, as soon as it changes.</p></fieldset>',
  '<p class="field-hint" role="status"></p></div>',
].join('');

describe('AppearanceSection', () => {
  it('offers System, Dark and Light under Theme, described by its hint, in the window language, with the theme of its model checked', () => {
    renderComponent(AppearanceSection, { props: { modelValue: 'dark', error: null } }, { language: 'fr' });

    const group = within(screen.getByRole('group', { name: 'Thème', description: /suit le mode clair ou sombre de votre ordinateur/ }));

    expect({
      title: screen.getByRole('heading', { level: 2 }).textContent,
      checked: ['Système', 'Sombre', 'Clair'].map((name) => group.getByRole<HTMLInputElement>('radio', { name }).checked),
    }).toEqual({ title: 'Apparence', checked: [false, true, false] });
  });

  it('reports the theme the user picks', async () => {
    const onUpdate = vi.fn();
    renderComponent(AppearanceSection, { props: { modelValue: 'dark', error: null, 'onUpdate:modelValue': onUpdate } });

    await userEvent.click(screen.getByRole('radio', { name: 'Light' }));

    expect(onUpdate.mock.calls).toEqual([['light']]);
  });

  it.each<{ label: string; error: Error | null; status: string }>([
    { label: 'nothing while every choice was saved', error: null, status: '' },
    {
      label: 'the text of a user-facing error',
      error: new UserFacingError('settings.memories.deleted'),
      status: 'La mémoire a été supprimée.',
    },
    { label: 'the message of another error', error: new Error('Disk full'), status: 'Disk full' },
  ])('says in its status line why the last choice was not saved: $label', ({ error, status }) => {
    renderComponent(AppearanceSection, { props: { modelValue: 'dark', error } }, { language: 'fr' });

    expect(screen.getByRole('status').textContent).toBe(status);
  });

  it('draws the markup of the old section, so it keeps its look', () => {
    const { container } = renderComponent(AppearanceSection, { props: { modelValue: 'dark', error: null } });
    const old = document.createElement('template');
    old.innerHTML = OLD_MARKUP;
    const [vue, legacy] = [container.firstElementChild, old.content.firstElementChild];
    if (!vue || !legacy) throw new Error('A section drew nothing.');

    expect(describeMarkup(vue, withoutGeneratedNames)).toEqual(describeMarkup(legacy, withoutGeneratedNames));
  });

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(AppearanceSection, { props: { modelValue: 'dark', error: new Error('Disk full') } });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
