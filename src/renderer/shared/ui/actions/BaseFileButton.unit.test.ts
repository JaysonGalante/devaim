import { userEvent } from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseFileButton from './BaseFileButton.vue';

const NOTES = new File(['Count twice.'], 'notes.txt', { type: 'text/plain' });
const SCREEN = new File(['png'], 'screen.png', { type: 'image/png' });

function renderButton() {
  const onPick = vi.fn();
  const { container } = renderComponent(BaseFileButton, { props: { label: 'Attach', icon: 'paperclip', onPick } });
  const input = container.querySelector('input');
  if (!input) throw new Error('The button has no file input.');
  return { container, input, onPick };
}

describe('BaseFileButton', () => {
  it('opens the window of the system that picks files', async () => {
    const { input } = renderButton();
    const open = vi.spyOn(input, 'click');

    await userEvent.click(screen.getByRole('button', { name: 'Attach' }));

    expect(open).toHaveBeenCalledTimes(1);
  });

  it('reports the files that the user picks, and the same ones again', async () => {
    const { input, onPick } = renderButton();

    await userEvent.upload(input, [NOTES, SCREEN]);
    // The browser tells of a pick only when it differs from the last one.
    const left = input.value;
    await userEvent.upload(input, [NOTES]);

    expect({ picked: onPick.mock.calls, left }).toEqual({ picked: [[[NOTES, SCREEN]], [[NOTES]]], left: '' });
  });

  it('reports nothing when the user picks none', () => {
    const { input, onPick } = renderButton();

    input.dispatchEvent(new Event('change'));

    expect(onPick).not.toHaveBeenCalled();
  });

  it('has no accessibility violations', async () => {
    const { container } = renderButton();

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
