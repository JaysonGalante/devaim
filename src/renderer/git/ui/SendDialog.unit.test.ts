import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { nextTick } from 'vue';
import type { Language } from '#shared/i18n/languages.ts';
import { generateBranchEntry } from '#test-support/generators/branch-entry.ts';
import { generateBranchPullRequest } from '#test-support/generators/pull-request.ts';
import { generateReviewComment } from '#test-support/generators/review-comment.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import type { BranchEntry } from '../domain/project-branches.ts';
import SendDialog from './SendDialog.vue';

const FIRST = generateBranchEntry({ pullRequest: generateBranchPullRequest({ number: 201 }) });
const SCREEN = generateBranchEntry({
  name: 'dev-103-screen',
  pullRequest: generateBranchPullRequest({ number: 204, title: 'The screen', isDraft: true }),
});
const HELP = generateBranchEntry({ name: 'dev-103-help' });
const OUTSIDE = generateBranchEntry({
  name: 'dev-103-mobile',
  worktreePath: null,
  pullRequest: generateBranchPullRequest({ number: 209, title: 'The mobile app' }),
});
const ABOVE = generateBranchEntry({ name: 'dev-103-above', worktreePath: null, pullRequest: generateBranchPullRequest({ number: 210 }) });

async function drawDialog({
  branch = FIRST,
  stacked = [],
  commentCount = 2,
  language = 'en',
}: { branch?: BranchEntry; stacked?: BranchEntry[]; commentCount?: number; language?: Language } = {}) {
  const request = {
    branch,
    stacked: stacked.map((entry) => ({ entry, base: branch.name })),
    comments: Array.from({ length: commentCount }, () => generateReviewComment()),
    message: 'Address these review comments.',
  };
  const view = renderComponent(SendDialog, { props: { open: true, request } }, { language });
  await nextTick();
  return view;
}

const readDialog = () => {
  const dialog = within(screen.getByRole('dialog'));
  return {
    title: dialog.getByRole('heading').textContent,
    branches: dialog.queryAllByRole('listitem').map((item) => item.textContent.replaceAll(/\s+/g, ' ').trim()),
    send: dialog.getAllByRole('button').at(-1)?.textContent.trim(),
    hasWarning: dialog.queryByText(/outside this project: /) !== null,
  };
};

describe('SendDialog', () => {
  it('lists the branches that the agent updates too, in order, with their pull request, their name and their state', async () => {
    await drawDialog({ stacked: [SCREEN, HELP, OUTSIDE] });

    expect(readDialog()).toEqual({
      title: 'Send 2 comments on #201 to the agent?',
      branches: [
        '#204 The screen dev-103-screen Draft',
        'No pull request yet dev-103-help',
        '#209 The mobile app dev-103-mobile · Outside this project',
      ],
      send: 'Send and update 4 branches',
      hasWarning: true,
    });
  });

  it.each([
    { what: 'none', branch: FIRST, stacked: [SCREEN, HELP], expected: null },
    {
      what: 'the one stacked on the branch',
      branch: FIRST,
      stacked: [SCREEN, OUTSIDE],
      expected: '#209 is outside this project: it is not',
    },
    { what: 'both', branch: OUTSIDE, stacked: [ABOVE], expected: '#209, #210 are outside this project: they are not' },
  ])('warns of the pull requests outside the project: $what', async ({ branch, stacked, expected }) => {
    await drawDialog({ branch, stacked });

    const warning = screen.queryByText(/outside this project: /)?.textContent ?? null;

    expect(warning).toEqual(expected === null ? null : expect.stringContaining(expected));
  });

  it('warns that a pull request outside the project is not part of its work', async () => {
    await drawDialog({ branch: OUTSIDE, commentCount: 1 });

    expect({ ...readDialog(), warning: screen.getByText(/is outside this project/).textContent }).toEqual({
      title: 'Send 1 comment on #209 to the agent?',
      branches: [],
      send: 'Send anyway',
      hasWarning: true,
      warning: '#209 is outside this project: it is not part of the work done here. The agent will change its branch, and push it.',
    });
  });

  it('warns and lists the branches at once, in French too', async () => {
    await drawDialog({ branch: OUTSIDE, stacked: [HELP], commentCount: 1, language: 'fr' });

    expect({
      title: screen.getByRole('heading').textContent,
      warning: screen.getByText(/est hors de ce projet/).textContent.slice(0, 27),
      branches: screen.getAllByRole('listitem').length,
      send: screen.getAllByRole('button').at(-1)?.textContent.trim(),
    }).toEqual({
      title: "Envoyer 1 commentaire sur #209 à l'agent\u00a0?",
      warning: '#209 est hors de ce projet\u00a0',
      branches: 1,
      send: 'Envoyer et mettre à jour 2 branches',
    });
  });

  it.each([
    { button: 'Cancel', open: [false], sent: undefined },
    { button: 'Send and update 2 branches', open: undefined, sent: 1 },
  ])('closes on Cancel, and leaves it to the screen on Send: $button', async ({ button, open, sent }) => {
    const view = await drawDialog({ stacked: [SCREEN] });

    await userEvent.click(screen.getByRole('button', { name: button }));

    expect({ open: view.emitted()['update:open']?.[0], sent: view.emitted().send?.length }).toEqual({ open, sent });
  });

  it('has no accessibility issue', async () => {
    await drawDialog({ branch: OUTSIDE, stacked: [SCREEN, HELP] });

    expect(await listAxeViolations(document.body)).toEqual([]);
  });
});
