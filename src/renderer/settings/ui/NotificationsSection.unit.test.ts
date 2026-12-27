import { userEvent } from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';
import { UserFacingError } from '#shared/errors.ts';
import { describeMarkup, parseElement } from '#test-support/markup.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import NotificationsSection from './NotificationsSection.vue';

// The look of the section comes from its classes. The hint of a switch describes it, and a status line says why the last
// change was not saved. The switches are checked through a property, not an attribute.
const SWITCHES = [
  ['scheduled-task', 'Scheduled tasks', 'When a scheduled run succeeds or is missed.'],
  ['investigation-done', 'Investigation done', 'When the agent marks a bug investigation as done.'],
  ['agent-done', 'Agent finished', 'When a project agent waits for you, while devaim is not in front.'],
  ['error', 'Errors', 'When a setup, a scheduled run or an agent fails.'],
  ['update-available', 'New release', 'When the automatic check finds a new version of devaim.'],
] as const;
const MARKUP = [
  '<div class="settings-section"><h2 class="settings-section-title">Notifications</h2>',
  '<p class="muted">devaim shows a system notification when its window is not in front, and keeps the last 100 notifications behind the bell.</p>',
  '<div class="settings-cards">',
  ...SWITCHES.map(
    ([kind, label, hint]) =>
      `<div class="card switch-row"><label for="notification-${kind}" class="connector-text"><span class="connector-name">${label}</span>` +
      `<span id="hint-${kind}" class="muted" aria-hidden="true">${hint}</span></label>` +
      `<input id="notification-${kind}" class="switch" type="checkbox" role="switch" aria-describedby="hint-${kind}"></div>`,
  ),
  '</div><p class="field-hint" role="status"></p></div>',
].join('');

const FRENCH_SWITCHES = [
  ['Tâches planifiées', 'Quand une exécution planifiée réussit ou est manquée.'],
  ['Investigation terminée', "Quand l'agent marque une investigation de bug comme terminée."],
  ['Agent terminé', "Quand l'agent d'un projet vous attend, alors que devaim n'est pas au premier plan."],
  ['Erreurs', 'Quand une installation, une exécution planifiée ou un agent échoue.'],
  ['Nouvelle version', 'Quand la vérification automatique trouve une nouvelle version de devaim.'],
] as const;
// Vue generates the ids that link a label and a hint to their switch: only whether they are there counts.
const withoutGeneratedIds = (name: string, value: string) => (['id', 'for', 'aria-describedby'].includes(name) ? '' : value);

describe('NotificationsSection', () => {
  it('shows a switch for each kind, named by its label and described by its hint, on unless muted, in the window language', () => {
    renderComponent(NotificationsSection, { props: { mutedKinds: ['error', 'agent-done'], error: null } }, { language: 'fr' });

    const switches = FRENCH_SWITCHES.map(([name, description]) => screen.getByRole<HTMLInputElement>('switch', { name, description }));

    expect({
      title: screen.getByRole('heading', { level: 2 }).textContent,
      description: screen.getByText(/^devaim affiche une notification système/).textContent,
      isInOrder: screen.getAllByRole('switch').every((element, index) => element === switches[index]),
      isOn: switches.map((element) => element.checked),
    }).toEqual({
      title: 'Notifications',
      description:
        "devaim affiche une notification système quand sa fenêtre n'est pas au premier plan, et garde les 100 dernières notifications derrière la cloche.",
      isInOrder: true,
      isOn: [true, true, false, false, true],
    });
  });

  it.each([
    { label: 'mutes a kind turned off', name: 'Scheduled tasks', muted: [] as const, emitted: ['scheduled-task', true] },
    { label: 'unmutes a kind turned on', name: 'Errors', muted: ['error'] as const, emitted: ['error', false] },
  ])('$label', async ({ name, muted, emitted }) => {
    const onSetMuted = vi.fn();
    renderComponent(NotificationsSection, { props: { mutedKinds: muted, error: null, onSetMuted } });

    await userEvent.click(screen.getByRole('switch', { name }));

    expect(onSetMuted.mock.calls).toEqual([emitted]);
  });

  it.each<{ label: string; error: Error | null; status: string }>([
    { label: 'nothing while every change was saved', error: null, status: '' },
    {
      label: 'the text of a user-facing error',
      error: new UserFacingError('settings.memories.deleted'),
      status: 'La mémoire a été supprimée.',
    },
    { label: 'the message of another error', error: new Error('Disk full'), status: 'Disk full' },
  ])('says in its status line why the last change was not saved: $label', ({ error, status }) => {
    renderComponent(NotificationsSection, { props: { mutedKinds: [], error } }, { language: 'fr' });

    expect(screen.getByRole('status').textContent).toBe(status);
  });

  it('draws its markup, so it keeps its look', () => {
    const { container } = renderComponent(NotificationsSection, { props: { mutedKinds: ['error'], error: null } });

    expect(describeMarkup(container.firstElementChild, withoutGeneratedIds)).toEqual(
      describeMarkup(parseElement(MARKUP), withoutGeneratedIds),
    );
  });

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(NotificationsSection, { props: { mutedKinds: ['error'], error: new Error('Disk full') } });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
