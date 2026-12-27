import { userEvent } from '@testing-library/user-event';
import { fireEvent, screen, within } from '@testing-library/vue';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { defineComponent, h, nextTick, ref } from 'vue';
import type { Language } from '#shared/i18n/languages.ts';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BasePopover from './BasePopover.vue';
import type { PopoverHandle } from './overlays.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('BasePopover', () => {
  it('is a button named by its label, which is also its tooltip, with its panel closed, in the window language', () => {
    const { button, reports } = renderPopover({ language: 'fr', count: 2 });

    expect({
      tooltip: button().title,
      popup: button().getAttribute('aria-haspopup'),
      expanded: button().getAttribute('aria-expanded'),
      panel: screen.queryByRole('dialog'),
      reports,
    }).toEqual({ tooltip: 'Notifications (non lues\u00a0: 2)', popup: 'dialog', expanded: 'false', panel: null, reports: [] });
  });

  it.each([
    { count: 12, shown: '12' },
    { count: 0, shown: null },
    { count: undefined, shown: null },
  ])('shows a count of $count on its button as $shown, for the eyes only', ({ count, shown }) => {
    const { button } = renderPopover({ count });

    const counter = [...button().querySelectorAll('[aria-hidden="true"]')].find((element) => !element.closest('.icon'));

    expect(counter?.textContent ?? null).toBe(shown);
  });

  it('opens on a click a panel that is not modal, named by its title, with its actions and its content, and gives it the focus', async () => {
    const { button, reports } = renderPopover();

    await userEvent.click(button());

    const panel = screen.getByRole('dialog', { name: 'Notifications' });
    expect({
      expanded: button().getAttribute('aria-expanded'),
      modal: panel.getAttribute('aria-modal'),
      tabIndex: panel.tabIndex,
      title: within(panel).getByRole('heading', { level: 2 }).textContent,
      controls: within(panel)
        .getAllByRole('button')
        .map((control) => control.textContent),
      focused: document.activeElement,
      reports,
    }).toEqual({
      expanded: 'true',
      modal: null,
      tabIndex: -1,
      title: 'Notifications',
      controls: ['Clear', 'First', 'Second'],
      focused: panel,
      reports: ['opened, focus on the panel'],
    });
  });

  it('lets the screen give the focus to a control of its content once open, and stays open', async () => {
    const { button, reports } = renderPopover({
      onOpened: () => {
        screen.getByRole('button', { name: 'First' }).focus();
      },
    });

    await userEvent.click(button());

    expect({ focused: document.activeElement?.textContent, panel: isPanelOpen(), reports }).toEqual({
      focused: 'First',
      panel: true,
      reports: ['opened, focus on the panel'],
    });
  });

  it.each([
    ['its panel', () => screen.getByRole('dialog')],
    ['a control of its content', () => screen.getByRole('button', { name: 'Second' })],
    ['its button', () => screen.getByRole('button', { name: 'Notifications' })],
  ])('closes on Escape from %s, gives the focus back to its button, and reports it once', async (_, find) => {
    const { button, reports } = renderPopover();
    await userEvent.click(button());
    find().focus();

    await userEvent.keyboard('{Escape}');

    expect({ panel: isPanelOpen(), expanded: button().getAttribute('aria-expanded'), focused: document.activeElement, reports }).toEqual({
      panel: false,
      expanded: 'false',
      focused: button(),
      reports: ['opened, focus on the panel', 'closed'],
    });
  });

  it('stays open on another key', async () => {
    const { button } = renderPopover();
    await userEvent.click(button());

    await userEvent.keyboard('{ArrowDown}a');

    expect(isPanelOpen()).toBe(true);
  });

  it('reports nothing on Escape while it is closed', async () => {
    const { button, reports } = renderPopover();
    button().focus();

    await userEvent.keyboard('{Escape}');

    expect(reports).toEqual([]);
  });

  it('closes on a second click on its button, which keeps the focus, instead of opening again', async () => {
    const { button, reports } = renderPopover();
    await userEvent.click(button());

    await userEvent.click(button());

    expect({ panel: isPanelOpen(), focused: document.activeElement, reports }).toEqual({
      panel: false,
      focused: button(),
      reports: ['opened, focus on the panel', 'closed'],
    });
  });

  it('closes when a pointer is pressed outside it, leaves the focus alone, and reports it once', async () => {
    const { button, reports } = renderPopover();
    const outside = addOutsideButton();
    await userEvent.click(button());

    await fireEvent.pointerDown(outside);
    const isButtonFocused = document.activeElement === button();
    await userEvent.click(outside);

    expect({ panel: isPanelOpen(), isButtonFocused, focused: document.activeElement, reports }).toEqual({
      panel: false,
      isButtonFocused: false,
      focused: outside,
      reports: ['opened, focus on the panel', 'closed'],
    });
  });

  it.each([
    ['its title', () => screen.getByRole('heading', { name: 'Notifications' })],
    ['a control of its content', () => screen.getByRole('button', { name: 'Second' })],
  ])('stays open when a pointer is pressed on %s', async (_, find) => {
    const { button, reports } = renderPopover();
    await userEvent.click(button());

    await userEvent.click(find());

    expect({ panel: isPanelOpen(), isFocusInside: screen.getByRole('dialog').contains(document.activeElement), reports }).toEqual({
      panel: true,
      isFocusInside: true,
      reports: ['opened, focus on the panel'],
    });
  });

  it('closes once Tab leaves its content, and lets the focus go', async () => {
    const { button, reports } = renderPopover();
    const outside = addOutsideButton();
    await userEvent.click(button());

    await userEvent.tab();
    await userEvent.tab();
    await userEvent.tab();
    const isOpenOnLastControl = isPanelOpen();
    await userEvent.tab();

    expect({ isOpenOnLastControl, panel: isPanelOpen(), focused: document.activeElement, reports }).toEqual({
      isOpenOnLastControl: true,
      panel: false,
      focused: outside,
      reports: ['opened, focus on the panel', 'closed'],
    });
  });

  it('closes when the window loses the focus, as when the user goes to another app', async () => {
    const { button, reports } = renderPopover();
    await userEvent.click(button());
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);

    await fireEvent.focusOut(screen.getByRole('dialog'), { relatedTarget: null });

    expect({ panel: isPanelOpen(), reports }).toEqual({ panel: false, reports: ['opened, focus on the panel', 'closed'] });
  });

  it('stays open when the control that has the focus goes, and takes the focus', async () => {
    const { button, reports } = renderPopover();
    await userEvent.click(button());
    const control = screen.getByRole('button', { name: 'Second' });
    control.focus();

    // Chromium reports the focus as leaving for nothing as it removes the control, which happy-dom does not.
    const reported = fireEvent.focusOut(control, { relatedTarget: null });
    control.remove();
    await reported;

    await vi.waitFor(() => {
      expect(document.activeElement).toBe(screen.getByRole('dialog'));
    });
    expect(reports).toEqual(['opened, focus on the panel']);
  });

  it('closes when its screen hides, as when a notification opens another one', async () => {
    const { button, reports } = renderPopover();
    await userEvent.click(button());
    const panel = screen.getByRole('dialog');
    // Chromium takes the focus from what hides, and gives it none, which happy-dom does not.
    vi.spyOn(panel, 'focus').mockReturnValue(undefined);

    panel.blur();
    await nextTick();
    await nextTick();

    expect({ panel: isPanelOpen(), reports }).toEqual({ panel: false, reports: ['opened, focus on the panel', 'closed'] });
  });

  it('reports nothing, and leaves the focus alone, when its button loses it while it is closed', async () => {
    const { button, reports } = renderPopover();
    const outside = addOutsideButton();
    button().focus();

    await userEvent.tab();
    const focusedAfterTab = document.activeElement;
    button().focus();
    button().blur();
    await nextTick();

    expect({ focusedAfterTab, focused: document.activeElement, reports }).toEqual({
      focusedAfterTab: outside,
      focused: document.body,
      reports: [],
    });
  });

  it('closes when the screen asks, and gives the focus back to its button', async () => {
    const { button, handle, reports } = renderPopover();
    await userEvent.click(button());

    handle().close();
    await nextTick();

    expect({ panel: isPanelOpen(), focused: document.activeElement, reports }).toEqual({
      panel: false,
      focused: button(),
      reports: ['opened, focus on the panel', 'closed'],
    });
  });

  it('does nothing when the screen asks it to close once it is closed: the user may be elsewhere', () => {
    const { handle, reports } = renderPopover();
    const outside = addOutsideButton();
    outside.focus();

    handle().close();

    expect({ focused: document.activeElement, reports }).toEqual({ focused: outside, reports: [] });
  });

  it('creates its content afresh each time it opens', async () => {
    const { button } = renderPopover();
    await userEvent.click(button());
    const firstContent = screen.getByRole('button', { name: 'First' });

    await userEvent.click(button());
    await userEvent.click(button());

    expect(screen.getByRole('button', { name: 'First' })).not.toBe(firstContent);
  });

  it('places its panel under its button', async () => {
    const { button } = renderPopover();
    vi.spyOn(button(), 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ x: 40, y: 100, width: 28, height: 28 }));

    await userEvent.click(button());

    const { top, left } = screen.getByRole('dialog').style;
    expect({ top, left }).toEqual({ top: '132px', left: '40px' });
  });

  it('stops listening to the pointer once closed', async () => {
    const { button } = renderPopover();
    await userEvent.click(button());
    const removeListener = vi.spyOn(document, 'removeEventListener');

    await userEvent.keyboard('{Escape}');

    expect(removeListener.mock.calls.filter(([type, , capture]) => type === 'pointerdown' && capture === true)).toHaveLength(1);
  });

  it('stops listening to the pointer when it is removed while open', async () => {
    const { button, unmount } = renderPopover();
    await userEvent.click(button());
    const removeListener = vi.spyOn(document, 'removeEventListener');

    unmount();

    expect(removeListener.mock.calls.filter(([type, , capture]) => type === 'pointerdown' && capture === true)).toHaveLength(1);
  });

  it('has no accessibility violations, closed or open', async () => {
    const { button } = renderPopover({ count: 2 });
    const closed = await listAxeViolations(document.body);

    await userEvent.click(button());

    expect({ closed, open: await listAxeViolations(document.body) }).toEqual({ closed: [], open: [] });
  });
});

function isPanelOpen(): boolean {
  return screen.queryByRole('dialog') !== null;
}

// A button of the window after the popover, which it does not hold.
function addOutsideButton(): HTMLButtonElement {
  const outside = document.createElement('button');
  outside.textContent = 'New project';
  document.body.append(outside);
  onTestFinished(() => {
    outside.remove();
  });
  return outside;
}

function renderPopover({ language = 'en', count, onOpened }: { language?: Language; count?: number; onOpened?: () => void } = {}) {
  const reports: string[] = [];
  const popover = ref<PopoverHandle>();
  const Host = defineComponent(
    () => () =>
      h(
        BasePopover,
        {
          ref: popover,
          icon: 'bell',
          label: count ? text('notifications.center.unreadLabel', { count }) : text('common.notifications'),
          title: text('common.notifications'),
          count,
          onOpened: () => {
            reports.push(`opened, focus on ${document.activeElement?.getAttribute('role') === 'dialog' ? 'the panel' : 'something else'}`);
            onOpened?.();
          },
          onClosed: () => reports.push('closed'),
        },
        {
          actions: () => h('button', { type: 'button' }, 'Clear'),
          default: () => ['First', 'Second'].map((name) => h('button', { type: 'button' }, name)),
        },
      ),
  );
  const rendered = renderComponent(Host, {}, { language });
  return {
    reports,
    handle: () => {
      if (!popover.value) throw new Error('The popover is not drawn.');
      return popover.value;
    },
    unmount: () => {
      rendered.unmount();
    },
    button: () => screen.getByRole<HTMLButtonElement>('button', { name: /^Notifications/ }),
  };
}
