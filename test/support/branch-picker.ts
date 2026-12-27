import { userEvent } from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import { nextTick } from 'vue';

export const findBranchPicker = () => screen.getByRole('button', { name: /^Pull request or branch/ });

// Has the user choose a branch in the dropdown of the Changes tab. name is what its line starts with.
export async function pickBranch(name: string): Promise<void> {
  const isBranch = (label: string) => `${label} `.startsWith(`${name} `);
  await userEvent.click(findBranchPicker());
  if (screen.queryAllByRole('option', { name: isBranch }).length === 0) {
    await userEvent.click(screen.getByRole('tab', { selected: false }));
  }
  await userEvent.click(screen.getByRole('option', { name: isBranch }));
  await new Promise((resolve) => setTimeout(resolve, 5));
  await nextTick();
}
