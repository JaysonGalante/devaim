import { userEvent } from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseDisclosure from './BaseDisclosure.vue';

const SLOTS = { summary: 'Read 2 files', default: 'limits.ts, csv-import.ts' };

describe('BaseDisclosure', () => {
  it('draws its details only while they show', async () => {
    renderComponent(BaseDisclosure, { slots: SLOTS });
    const readDetails = () => screen.queryByText(SLOTS.default) !== null;
    const isDrawnFolded = readDetails();

    await userEvent.click(screen.getByText(SLOTS.summary));
    await expect.poll(readDetails).toBe(true);
    await userEvent.click(screen.getByText(SLOTS.summary));

    await expect.poll(readDetails).toBe(false);
    expect(isDrawnFolded).toBe(false);
  });

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(BaseDisclosure, { slots: SLOTS });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
