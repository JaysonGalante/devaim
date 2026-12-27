import { userEvent } from '@testing-library/user-event';
import { fireEvent, screen } from '@testing-library/vue';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { defineComponent, h, ref } from 'vue';
import type { Language } from '#shared/i18n/languages.ts';
import { type Text, text } from '#shared/i18n/text.ts';
import { findShownIcon } from '#test-support/icons.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BasePillPopover from './BasePillPopover.vue';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('BasePillPopover', () => {
  it('is a pill that shows its value, named by what the value is, also in its tooltip, with its panel closed', () => {
    const { pill } = renderPillPopover();

    expect({
      name: pill().getAttribute('aria-label'),
      tooltip: pill().title,
      value: pill().textContent.trim(),
      icon: findShownIcon(pill()),
      popup: pill().getAttribute('aria-haspopup'),
      expanded: pill().getAttribute('aria-expanded'),
      controls: pill().getAttribute('aria-controls'),
      panel: findPanel(),
    }).toEqual({
      name: 'Agent: High',
      tooltip: 'Agent: High',
      value: 'High',
      icon: 'sparkle',
      popup: 'dialog',
      expanded: 'false',
      controls: null,
      panel: null,
    });
  });

  it('opens on a click a panel that is not modal, named in the window language, and gives the focus to its first field', async () => {
    const { pill } = renderPillPopover({ language: 'fr' });

    await userEvent.click(pill());

    const panel = screen.getByRole('dialog', { name: 'Dossier' });
    expect({
      expanded: pill().getAttribute('aria-expanded'),
      controls: pill().getAttribute('aria-controls'),
      modal: panel.getAttribute('aria-modal'),
      tabIndex: panel.getAttribute('tabindex'),
      focused: document.activeElement,
    }).toEqual({ expanded: 'true', controls: panel.id, modal: null, tabIndex: '-1', focused: findEffort() });
  });

  it('shows on its pill what the user chooses in its panel, which stays open and keeps the focus', async () => {
    const { pill } = renderPillPopover();
    await userEvent.click(pill());

    await userEvent.selectOptions(findEffort(), 'Low');

    expect({ value: pill().textContent.trim(), isOpen: findPanel() !== null, focused: document.activeElement }).toEqual({
      value: 'Low',
      isOpen: true,
      focused: findEffort(),
    });
  });

  it.each([
    ['its first field', findEffort],
    ['its pill', () => screen.getByRole('button', { name: 'Agent: High' })],
  ])('closes on Escape from %s, and gives the focus back to its pill', async (_, find) => {
    const { pill } = renderPillPopover();
    await userEvent.click(pill());
    find().focus();

    await userEvent.keyboard('{Escape}');

    expect({ panel: findPanel(), expanded: pill().getAttribute('aria-expanded'), focused: document.activeElement }).toEqual({
      panel: null,
      expanded: 'false',
      focused: pill(),
    });
  });

  it('closes on a second click on its pill, which takes the focus', async () => {
    const { pill } = renderPillPopover();
    await userEvent.click(pill());

    await userEvent.click(pill());

    expect({ panel: findPanel(), focused: document.activeElement }).toEqual({ panel: null, focused: pill() });
  });

  it('closes when a pointer is pressed outside it, and leaves the focus alone', async () => {
    const { pill } = renderPillPopover();
    const outside = addOutsideButton();
    await userEvent.click(pill());

    await fireEvent.pointerDown(outside);

    expect({ panel: findPanel(), isPillFocused: document.activeElement === pill() }).toEqual({ panel: null, isPillFocused: false });
  });

  it('closes once Tab leaves its panel, and lets the focus go', async () => {
    const { pill } = renderPillPopover();
    const outside = addOutsideButton();
    await userEvent.click(pill());

    await userEvent.tab();

    expect({ panel: findPanel(), focused: document.activeElement }).toEqual({ panel: null, focused: outside });
  });

  it('stays open when a pointer is pressed between its fields', async () => {
    const { pill } = renderPillPopover();
    await userEvent.click(pill());

    await userEvent.click(screen.getByText('A note under the field.'));

    expect(findPanel()?.contains(document.activeElement)).toBe(true);
  });

  it('creates its content afresh each time it opens', async () => {
    const { pill } = renderPillPopover();
    await userEvent.click(pill());
    const firstContent = findEffort();

    await userEvent.click(pill());
    await userEvent.click(pill());

    expect(findEffort()).not.toBe(firstContent);
  });

  it('places its panel under its pill', async () => {
    const { pill } = renderPillPopover();
    vi.spyOn(pill(), 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ x: 40, y: 100, width: 180, height: 26 }));

    await userEvent.click(pill());

    const { top, left } = screen.getByRole('dialog').style;
    expect({ top, left }).toEqual({ top: '130px', left: '40px' });
  });

  it('is described by its problem, in the window language, and does not open by itself', () => {
    const { pill } = renderPillPopover({ language: 'fr', problem: text('errors.projects.baseBranch', { branch: 'dev' }) });

    expect({
      described: screen.getByRole('button', { description: 'Choisissez une autre branche que dev.' }),
      icon: findShownIcon(pill()),
      panel: findPanel(),
    }).toEqual({ described: pill(), icon: 'warning', panel: null });
  });

  it('has no accessibility violations, closed or open', async () => {
    const { pill } = renderPillPopover({ problem: { raw: 'Pick another model.' } });
    const closed = await listAxeViolations(document.body);

    await userEvent.click(pill());

    expect({ closed, open: await listAxeViolations(document.body) }).toEqual({ closed: [], open: [] });
  });
});

const findPanel = () => screen.queryByRole('dialog');

function findEffort(): HTMLElement {
  return screen.getByRole('combobox', { name: 'Effort' });
}

// A button of the window after the pill, which the pill does not hold.
function addOutsideButton(): HTMLButtonElement {
  const outside = document.createElement('button');
  outside.textContent = 'New project';
  document.body.append(outside);
  onTestFinished(() => {
    outside.remove();
  });
  return outside;
}

// The pill of an effort, whose panel holds the list that changes it, and a note.
function renderPillPopover({ language = 'en', problem = null }: { language?: Language; problem?: Text | null } = {}) {
  const effort = ref('High');
  const Host = defineComponent(
    () => () =>
      h(
        BasePillPopover,
        {
          label: effort.value,
          ariaLabel: { raw: `Agent: ${effort.value}` },
          icon: 'sparkle',
          panelLabel: text('common.folder'),
          problem,
        },
        () => [
          h(
            'select',
            {
              'aria-label': 'Effort',
              value: effort.value,
              onChange: ({ target }: Event) => {
                effort.value = (target as HTMLSelectElement).value;
              },
            },
            ['Low', 'High'].map((name) => h('option', { value: name }, name)),
          ),
          h('p', 'A note under the field.'),
        ],
      ),
  );
  renderComponent(Host, {}, { language });
  return { pill: () => screen.getByRole<HTMLButtonElement>('button', { name: /^Agent: / }) };
}
