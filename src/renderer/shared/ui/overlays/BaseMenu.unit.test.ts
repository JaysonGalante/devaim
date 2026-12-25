import { userEvent } from '@testing-library/user-event';
import { fireEvent, screen } from '@testing-library/vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import type { Language } from '#shared/i18n/languages.ts';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseMenu from './BaseMenu.vue';
import type { MenuItem } from './overlays.ts';

type ActionId = 'rename' | 'move' | 'delete';

const ITEMS: MenuItem<ActionId>[] = [
  { id: 'rename', label: text('projects.sidebar.rename') },
  { id: 'move', label: text('projects.sidebar.moveTo') },
  { id: 'delete', label: text('projects.sidebar.deleteFolder'), isDanger: true },
];

afterEach(() => {
  vi.restoreAllMocks();
});

describe('BaseMenu', () => {
  it('is a button named by its label, which is also its tooltip, with a closed menu, in the window language', () => {
    const { button } = renderMenu({ language: 'fr' });

    expect({
      tooltip: button().title,
      popup: button().getAttribute('aria-haspopup'),
      expanded: button().getAttribute('aria-expanded'),
      menu: screen.queryByRole('menu'),
    }).toEqual({ tooltip: 'Actions pour Releases', popup: 'menu', expanded: 'false', menu: null });
  });

  it('opens its menu on a click, named by the button, with the focus on its first action', async () => {
    const { button } = renderMenu();

    await userEvent.click(button());

    const menu = screen.getByRole('menu', { name: 'Actions for Releases' });
    expect({
      expanded: button().getAttribute('aria-expanded'),
      controls: button().getAttribute('aria-controls'),
      parent: menu.parentElement?.tagName,
      actions: screen.getAllByRole('menuitem').map((action) => action.textContent),
      focused: document.activeElement?.textContent,
    }).toEqual({
      expanded: 'true',
      controls: menu.id,
      parent: 'BODY',
      actions: ['Rename', 'Move to…', 'Delete folder'],
      focused: 'Rename',
    });
  });

  it('moves between its actions with the arrow keys, around the ends, and to the first and the last with Home and End', async () => {
    const { button } = renderMenu();
    await userEvent.click(button());
    const focused: Array<string | null | undefined> = [];

    for (const key of ['{ArrowDown}', '{ArrowDown}', '{ArrowDown}', '{ArrowUp}', '{Home}', '{End}']) {
      await userEvent.keyboard(key);
      focused.push(document.activeElement?.textContent);
    }

    expect(focused).toEqual(['Move to…', 'Delete folder', 'Rename', 'Delete folder', 'Rename', 'Delete folder']);
  });

  it.each([
    ['{ArrowDown}', 'Rename'],
    ['{ArrowUp}', 'Delete folder'],
  ])('opens from its button with %s, on the %s action', async (key, action) => {
    const { button } = renderMenu();
    button().focus();

    await userEvent.keyboard(key);

    expect({ menu: screen.queryByRole('menu') !== null, focused: document.activeElement?.textContent }).toEqual({
      menu: true,
      focused: action,
    });
  });

  it.each(['{Escape}', '{Tab}'])('closes on %s, and gives the focus back to its button, without choosing', async (key) => {
    const { button, selections } = renderMenu();
    await userEvent.click(button());

    await userEvent.keyboard(key);

    expect({
      menu: screen.queryByRole('menu'),
      expanded: button().getAttribute('aria-expanded'),
      focused: document.activeElement,
      selections: selections.mock.calls,
    }).toEqual({ menu: null, expanded: 'false', focused: button(), selections: [] });
  });

  it.each([
    ['a click', async () => userEvent.click(screen.getByRole('menuitem', { name: 'Move to…' }))],
    ['the keyboard', async () => userEvent.keyboard('{ArrowDown}{Enter}')],
  ])('chooses an action with %s: closes, gives the focus back to its button, then reports the action', async (_, choose) => {
    const { button, selections } = renderMenu();
    const focusedWhenReported: Array<Element | null> = [];
    selections.mockImplementation(() => focusedWhenReported.push(document.activeElement));
    await userEvent.click(button());

    await choose();

    expect({
      chosen: selections.mock.calls,
      focusedWhenReported,
      menu: screen.queryByRole('menu'),
      expanded: button().getAttribute('aria-expanded'),
    }).toEqual({
      chosen: [['move']],
      focusedWhenReported: [button()],
      menu: null,
      expanded: 'false',
    });
  });

  it('closes when a pointer is pressed outside it, and not when it is pressed on an action', async () => {
    const { button } = renderMenu();
    await userEvent.click(button());

    await fireEvent.pointerDown(screen.getByRole('menuitem', { name: 'Rename' }));
    const isOpenAfterAction = screen.queryByRole('menu') !== null;
    await fireEvent.pointerDown(document.body);

    expect({ isOpenAfterAction, menu: screen.queryByRole('menu'), focused: document.activeElement }).toEqual({
      isOpenAfterAction: true,
      menu: null,
      focused: button(),
    });
  });

  it('closes on a second click on its button, instead of opening again', async () => {
    const { button } = renderMenu();
    await userEvent.click(button());

    await userEvent.click(button());

    expect({ menu: screen.queryByRole('menu'), expanded: button().getAttribute('aria-expanded') }).toEqual({
      menu: null,
      expanded: 'false',
    });
  });

  it('places its menu under its button', async () => {
    const { button } = renderMenu();
    vi.spyOn(button(), 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ x: 40, y: 100, width: 24, height: 24 }));

    await userEvent.click(button());

    const { top, left } = screen.getByRole('menu').style;
    expect({ top, left }).toEqual({ top: '128px', left: '40px' });
  });

  it('gives its attributes to its button, such as disabled or a focus key', () => {
    const { button } = renderMenu({ attrs: { disabled: true, 'data-focus-key': 'folder:releases' } });

    expect({ disabled: button().disabled, focusKey: button().dataset.focusKey }).toEqual({ disabled: true, focusKey: 'folder:releases' });
  });

  it('stops listening to the pointer once closed', async () => {
    const { button } = renderMenu();
    await userEvent.click(button());
    const removeListener = vi.spyOn(document, 'removeEventListener');

    await userEvent.keyboard('{Escape}');

    expect(removeListener.mock.calls.filter(([type, , capture]) => type === 'pointerdown' && capture === true)).toHaveLength(1);
  });

  it('stops listening to the pointer when it is removed while open', async () => {
    const { button, unmount } = renderMenu();
    await userEvent.click(button());
    const removeListener = vi.spyOn(document, 'removeEventListener');

    unmount();

    expect(removeListener.mock.calls.filter(([type, , capture]) => type === 'pointerdown' && capture === true)).toHaveLength(1);
  });

  it('has no accessibility violations, closed or open', async () => {
    const { button } = renderMenu();
    const closed = await listAxeViolations(document.body);

    await userEvent.click(button());

    expect({ closed, open: await listAxeViolations(document.body) }).toEqual({ closed: [], open: [] });
  });
});

function renderMenu({ language = 'en', attrs = {} }: { language?: Language; attrs?: Record<string, unknown> } = {}) {
  const selections = vi.fn();
  const Host = defineComponent(
    () => () =>
      h(BaseMenu<ActionId>, {
        label: text('projects.sidebar.actionsLabel', { name: 'Releases' }),
        items: ITEMS,
        onSelect: selections,
        ...attrs,
      }),
  );
  const rendered = renderComponent(Host, {}, { language });
  return {
    selections,
    unmount: () => {
      rendered.unmount();
    },
    button: () =>
      screen.getByRole<HTMLButtonElement>('button', { name: language === 'fr' ? 'Actions pour Releases' : 'Actions for Releases' }),
  };
}
