import { userEvent } from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import type { BranchPullRequest } from '#shared/contract';
import type { Language } from '#shared/i18n/languages.ts';
import { type Text, rawText } from '#shared/i18n/text.ts';
import { generateBranchPullRequest } from '#test-support/generators/pull-request.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import type { PullRequestOffer } from '../domain/pull-requests.ts';
import PullRequestCard from './PullRequestCard.vue';

const MISSING: PullRequestOffer = { kind: 'missing' };
const TITLE = 'feat(103): archive several cards of a board at once';
const buildOffer = (pullRequest: Partial<BranchPullRequest>): PullRequestOffer => ({
  kind: 'opened',
  pullRequest: generateBranchPullRequest({ number: 201, title: TITLE, ...pullRequest }),
});

function drawCard(
  props: { offer: PullRequestOffer; place?: Text; isAsked?: boolean; isAsking?: boolean; isAnswered?: boolean },
  language: Language = 'en',
) {
  return renderComponent(
    PullRequestCard,
    { props: { place: null, isAsked: false, isAsking: false, isAnswered: false, ...props } },
    { language },
  );
}

// What the live regions of the card say.
const listSaid = () => screen.getAllByRole('status').flatMap((status) => status.textContent || []);
const readCard = () => screen.getByRole('group', { name: 'Pull request' }).textContent.replaceAll(/\s+/g, ' ').trim();

describe('PullRequestCard', () => {
  it.each<{ what: string; pullRequest: Partial<BranchPullRequest>; language?: Language; expected: string }>([
    {
      what: 'an open one, with its states',
      pullRequest: { isDraft: true, checks: 'failed', reviewDecision: 'REVIEW_REQUIRED' },
      expected: `#201 ${TITLE}DraftCI failedReview requiredOpen on GitHub`,
    },
    { what: 'an open one, without any', pullRequest: {}, expected: `#201 ${TITLE}Open on GitHub` },
    {
      what: 'a merged one',
      pullRequest: { state: 'merged', checks: 'passed' },
      expected: `#201 ${TITLE}MergedIts lines take no new commentOpen on GitHub`,
    },
    {
      what: 'a closed one, in French',
      pullRequest: { state: 'closed' },
      language: 'fr',
      expected: `#201 ${TITLE}FerméeSes lignes ne prennent plus de commentaireOuvrir sur GitHub`,
    },
  ])('shows $what', ({ pullRequest, language, expected }) => {
    drawCard({ offer: buildOffer(pullRequest) }, language);

    expect(readCard()).toBe(expected);
  });

  it('says where it is in its stack in place of its title, which the dropdown above has', () => {
    drawCard({ offer: buildOffer({ checks: 'passed' }), place: rawText('1 of 3 · base dev') });

    expect(readCard()).toBe('1 of 3 · base devCI passedOpen on GitHub');
  });

  it('says what a branch without one is on top of', () => {
    drawCard({ offer: MISSING, place: rawText('on top of #207') });

    expect(readCard()).toBe('No pull request yet · on top of #207Ask the agent to open the pull request');
  });

  it('says that it is read, without a word from a screen reader, as Refresh says it', () => {
    drawCard({ offer: { kind: 'reading' } });

    expect({ card: readCard(), said: listSaid(), buttons: screen.queryAllByRole('button').length }).toEqual({
      card: 'Reading the pull request…',
      said: [],
      buttons: 0,
    });
  });

  it('gives the whole title of a long one to the pointer', () => {
    drawCard({ offer: buildOffer({}) });

    expect(screen.getByTitle(TITLE).textContent).toContain(TITLE);
  });

  it('opens the pull request on GitHub', async () => {
    const view = drawCard({ offer: buildOffer({}) });

    await userEvent.click(screen.getByRole('button', { name: 'Open on GitHub' }));

    expect(view.emitted().open).toEqual([['https://github.com/acme/demo/pull/201']]);
  });

  it('asks the agent once, says so to screen readers, and keeps the focus on the button, which asks again', async () => {
    const view = drawCard({ offer: MISSING });
    const readState = () => ({ card: readCard(), said: listSaid() });
    const button = screen.getByRole('button', { name: 'Ask the agent to open the pull request' });
    const before = readState();

    await userEvent.click(button);
    await view.rerender({ isAsking: true });
    await userEvent.click(button);
    const asks = view.emitted().ask?.length;
    await view.rerender({ isAsking: false, isAsked: true });
    const onceAsked = { ...readState(), hasFocus: document.activeElement === button };
    await userEvent.click(button);

    expect({ before, asks, onceAsked, asksAgain: view.emitted().ask?.length }).toEqual({
      before: { card: 'No pull request yetAsk the agent to open the pull request', said: ['No pull request yet'] },
      asks: 1,
      onceAsked: {
        card: 'You asked the agent to open the pull request.Ask again',
        said: ['You asked the agent to open the pull request.'],
        hasFocus: true,
      },
      asksAgain: 2,
    });
  });

  it('tells a screen reader that the pull request it asked for is there, in a region that was there before', async () => {
    const view = drawCard({ offer: MISSING, isAsked: true });
    const [region] = screen.getAllByRole('status');

    await view.rerender({ offer: buildOffer({}), isAsked: false, isAnswered: true });

    expect({ said: listSaid(), isSameRegion: screen.getAllByRole('status')[0] === region }).toEqual({
      said: ['The agent opened the pull request.'],
      isSameRegion: true,
    });
  });

  it('says nothing of a pull request that nobody asked for', () => {
    drawCard({ offer: buildOffer({}) });

    expect(listSaid()).toEqual([]);
  });

  it.each([{ offer: MISSING }, { offer: { kind: 'reading' } as const }, { offer: buildOffer({ state: 'merged' }) }])(
    'has no accessibility issue: $offer.kind',
    async ({ offer }) => {
      const { container } = drawCard({ offer });

      expect(await listAxeViolations(container)).toEqual([]);
    },
  );
});
