import { userEvent } from '@testing-library/user-event';
import { fireEvent, screen } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';
import { defineComponent, h, ref } from 'vue';
import type { Language } from '#shared/i18n/languages.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseSplitPanes from './BaseSplitPanes.vue';

describe('BaseSplitPanes', () => {
  it('shows its two panes, split by a divider named in the window language, at the share of its model, in its range', () => {
    renderSplitPanes(0.4, 'fr');

    const divider = screen.getByRole('separator', { name: 'Redimensionner les panneaux' });

    expect({
      start: screen.getByText('Brief').textContent,
      end: screen.getByText('Diff').textContent,
      value: [divider.getAttribute('aria-valuemin'), divider.getAttribute('aria-valuenow'), divider.getAttribute('aria-valuemax')],
      ratio: divider.parentElement?.style.getPropertyValue('--split-ratio'),
    }).toEqual({ start: 'Brief', end: 'Diff', value: ['25', '40', '75'], ratio: '0.4' });
  });

  it.each([
    { model: 0.9, shown: '75' },
    { model: 0.1, shown: '25' },
    { model: Number.NaN, shown: '50' },
  ])('shows a share of $model as $shown %', ({ model, shown }) => {
    renderSplitPanes(model);

    const divider = screen.getByRole('separator');

    expect([divider.getAttribute('aria-valuenow'), divider.parentElement?.style.getPropertyValue('--split-ratio')]).toEqual([
      shown,
      String(Number(shown) / 100),
    ]);
  });

  it.each([
    { key: '{ArrowRight}', from: 0.5, to: 0.52 },
    { key: '{ArrowLeft}', from: 0.5, to: 0.48 },
    { key: '{ArrowLeft}', from: 0.25, to: 0.25 },
  ])('moves the divider from $from to $to on $key, and reports the new share', async ({ key, from, to }) => {
    const { ratio, resized } = renderSplitPanes(from);
    screen.getByRole('separator').focus();

    await userEvent.keyboard(key);

    expect({ ratio: ratio.value, resized: resized.mock.lastCall }).toEqual({ ratio: to, resized: [to] });
  });

  it('follows the pointer that drags the divider, and reports the share once, when the drag ends', async () => {
    const { ratio, resized, divider } = renderDraggable(0.5);

    await fireEvent.pointerDown(divider, { pointerId: 1, clientX: 600, button: 0, isPrimary: true });
    await fireEvent.pointerMove(divider, { pointerId: 1, clientX: 700 });
    const reportedWhileDragging = resized.mock.calls.length;
    await fireEvent.pointerUp(divider, { pointerId: 1, clientX: 700 });
    await fireEvent.pointerMove(divider, { pointerId: 1, clientX: 300 });

    expect({ ratio: ratio.value, reportedWhileDragging, resized: resized.mock.calls }).toEqual({
      ratio: 0.6,
      reportedWhileDragging: 0,
      resized: [[0.6]],
    });
  });

  it('keeps a dragged share at 75 % at most', async () => {
    const { ratio, divider } = renderDraggable(0.5);

    await fireEvent.pointerDown(divider, { pointerId: 1, clientX: 600, button: 0, isPrimary: true });
    await fireEvent.pointerMove(divider, { pointerId: 1, clientX: 1050 });
    await fireEvent.pointerUp(divider, { pointerId: 1 });

    expect(ratio.value).toBe(0.75);
  });

  it('ends the drag when the pointer is cancelled', async () => {
    const { ratio, resized, divider } = renderDraggable(0.5);

    await fireEvent.pointerDown(divider, { pointerId: 1, clientX: 600, button: 0, isPrimary: true });
    await fireEvent.pointerMove(divider, { pointerId: 1, clientX: 700 });
    await fireEvent.pointerCancel(divider, { pointerId: 1 });
    await fireEvent.pointerMove(divider, { pointerId: 1, clientX: 300 });

    expect({ ratio: ratio.value, resized: resized.mock.calls }).toEqual({ ratio: 0.6, resized: [[0.6]] });
  });

  it('is not dragged by the secondary button', async () => {
    const { ratio, resized, divider } = renderDraggable(0.5);

    await fireEvent.pointerDown(divider, { pointerId: 1, clientX: 600, button: 2, isPrimary: true });
    await fireEvent.pointerMove(divider, { pointerId: 1, clientX: 700 });
    await fireEvent.pointerUp(divider, { pointerId: 1 });

    expect({ ratio: ratio.value, resized: resized.mock.calls }).toEqual({ ratio: 0.5, resized: [] });
  });

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(BaseSplitPanes, {
      props: { modelValue: 0.5 },
      slots: { start: () => h('p', 'Brief'), end: () => h('p', 'Diff') },
    });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});

function renderSplitPanes(initial: number, language: Language = 'en') {
  const ratio = ref(initial);
  const resized = vi.fn();
  const Panes = defineComponent(
    () => () =>
      h(
        BaseSplitPanes,
        { modelValue: ratio.value, 'onUpdate:modelValue': (value: number) => (ratio.value = value), onResized: resized },
        { start: () => h('p', 'Brief'), end: () => h('p', 'Diff') },
      ),
  );
  renderComponent(Panes, {}, { language });
  return { ratio, resized };
}

// happy-dom lays nothing out: the panes are given 1,000 px, from x = 100.
function renderDraggable(initial: number) {
  const panes = renderSplitPanes(initial);
  const divider = screen.getByRole('separator');
  vi.spyOn(divider.parentElement ?? divider, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 0, 1000, 600));
  Object.assign(divider, { setPointerCapture: vi.fn() });
  return { ...panes, divider };
}
