import { userEvent } from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import type { Language } from '#shared/i18n/languages.ts';
import { generateBranchPullRequest } from '#test-support/generators/pull-request.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import type { PullRequestOffer } from '../domain/pull-requests.ts';
import ReviewBar from './ReviewBar.vue';

const NO_FAILURE = { error: null as unknown, count: 0 };
const NOTHING = {
  offer: null as PullRequestOffer | null,
  place: null,
  offerFailure: NO_FAILURE,
  isAsked: false,
  isAsking: false,
  isAnswered: false,
  askingFailure: NO_FAILURE,
  anotherFailure: NO_FAILURE,
  readyCount: 0,
  openCount: 0,
  sentCount: 0,
  isSending: false,
  failure: NO_FAILURE,
};
const MISSING: PullRequestOffer = { kind: 'missing' };
const OPENED: PullRequestOffer = { kind: 'opened', pullRequest: generateBranchPullRequest({ number: 201, title: 'feat: archive' }) };

function drawBar(props: Partial<typeof NOTHING>, language: Language = 'en') {
  return renderComponent(ReviewBar, { props: { ...NOTHING, ...props } }, { language });
}

const readBar = (container: Element) => ({
  button: screen.queryByRole('button', { name: /^(Send|Envoyer)/ })?.textContent.trim() ?? null,
  open: container.querySelector('.open-comments')?.textContent ?? null,
  said: findStatus(),
  error: screen.queryByRole('alert')?.textContent ?? null,
  isShown: container.querySelector('.review-bar')?.classList.contains('is-shown'),
});
// What the bar says of the comments. The card says its own state.
const findStatus = () => screen.getAllByRole('status').at(-1)?.textContent;
const EMPTY = { button: null, open: null, said: '', error: null, isShown: false };
const FAILURE_OF_GITHUB = { error: new Error('HTTP 502'), count: 1 };
const FAILURE = { error: new Error('The agent is busy'), count: 1 };

describe('ReviewBar', () => {
  it.each<{ what: string; props: Partial<typeof NOTHING>; language?: Language; expected: Partial<typeof EMPTY> | object }>([
    { what: 'no comment', props: {}, expected: {} },
    { what: 'a comment still open only', props: { openCount: 1 }, expected: {} },
    { what: 'one comment', props: { readyCount: 1 }, expected: { button: 'Send 1 comment to the agent', isShown: true } },
    {
      what: 'comments, one of them still open',
      props: { readyCount: 2, openCount: 1 },
      expected: { button: 'Send 2 comments to the agent', open: '1 comment still open', isShown: true },
    },
    {
      what: 'comments, two of them still open',
      props: { readyCount: 2, openCount: 2 },
      language: 'fr',
      expected: { button: "Envoyer 2 commentaires à l'agent", open: '2 commentaires encore ouverts', isShown: true },
    },
    {
      what: 'a failure',
      props: { readyCount: 1, failure: FAILURE },
      expected: { button: 'Send 1 comment to the agent', error: 'The agent is busy', isShown: true },
    },
    { what: 'a failure of comments deleted since', props: { failure: FAILURE }, expected: {} },
    { what: 'a pull request', props: { offer: OPENED }, expected: { isShown: true } },
    { what: 'a pull request being read', props: { offer: { kind: 'reading' } }, expected: { isShown: true } },
    { what: 'a branch without one', props: { offer: MISSING }, expected: { isShown: true } },
    { what: 'GitHub that cannot be read', props: { offerFailure: FAILURE_OF_GITHUB }, expected: { error: 'HTTP 502', isShown: true } },
    {
      what: 'an agent that did not take the request',
      props: { offer: MISSING, askingFailure: FAILURE },
      expected: { error: 'The agent is busy', isShown: true },
    },
    {
      what: 'an agent that did not take the request, once the pull request shows',
      props: { offer: OPENED, askingFailure: FAILURE },
      expected: { isShown: true },
    },
    {
      what: 'an agent that did not take the request for another pull request',
      props: { offer: OPENED, anotherFailure: FAILURE },
      expected: { error: 'The agent is busy', isShown: true },
    },
    {
      what: 'the same without a pull request to show',
      props: { anotherFailure: FAILURE },
      expected: { error: 'The agent is busy', isShown: true },
    },
    { what: 'a comment sent', props: { sentCount: 1 }, expected: { said: '1 comment sent to the agent.', isShown: true } },
    { what: 'comments sent', props: { sentCount: 3 }, expected: { said: '3 comments sent to the agent.', isShown: true } },
    {
      what: 'comments sent, and a new one',
      props: { sentCount: 3, readyCount: 1 },
      expected: { button: 'Send 1 comment to the agent', isShown: true },
    },
  ])('says what it can of $what', ({ props, language, expected }) => {
    const { container } = drawBar(props, language);

    expect(readBar(container)).toEqual({ ...EMPTY, ...expected });
  });

  it('sends once, and keeps the focus on the button while the agent takes the comments', async () => {
    const view = drawBar({ readyCount: 1 });
    const button = screen.getByRole('button');

    await userEvent.click(button);
    await view.rerender({ isSending: true });
    await userEvent.click(button);

    expect({
      sent: view.emitted().send?.length,
      isUnavailable: button.getAttribute('aria-disabled'),
      hasFocus: document.activeElement === button,
    }).toEqual({
      sent: 1,
      isUnavailable: 'true',
      hasFocus: true,
    });
  });

  it('gives the keyboard to the bar once the button goes, and only if the button had it', async () => {
    const view = drawBar({ readyCount: 1 });
    await view.rerender({ readyCount: 0, sentCount: 1 });
    const withoutFocus = document.activeElement;
    await view.rerender({ readyCount: 1 });
    screen.getByRole('button').focus();

    await view.rerender({ readyCount: 0 });

    expect({ withoutFocus, withFocus: document.activeElement }).toEqual({
      withoutFocus: document.body,
      withFocus: view.container.querySelector('.review-bar'),
    });
  });

  it('gives the keyboard to the bar once the pull request takes the place of the button that asks for it', async () => {
    const view = drawBar({ offer: MISSING, isAsked: true });
    screen.getByRole('button', { name: 'Ask again' }).focus();

    await view.rerender({ offer: OPENED });

    expect(document.activeElement).toBe(view.container.querySelector('.review-bar'));
  });

  it('passes on what the user does with the pull request', async () => {
    const view = drawBar({ offer: MISSING });
    await userEvent.click(screen.getByRole('button', { name: 'Ask the agent to open the pull request' }));
    await view.rerender({ offer: OPENED });
    await userEvent.click(screen.getByRole('button', { name: 'Open on GitHub' }));

    expect(view.emitted()).toMatchObject({ askForPullRequest: [[]], openPullRequest: [['https://github.com/acme/demo/pull/201']] });
  });

  it.each([
    { what: 'of the comments', before: { readyCount: 1, failure: FAILURE }, after: { failure: { ...FAILURE, count: 2 } } },
    { what: 'of the request', before: { offer: MISSING, askingFailure: FAILURE }, after: { askingFailure: { ...FAILURE, count: 2 } } },
    { what: 'of the request for another one', before: { anotherFailure: FAILURE }, after: { anotherFailure: { ...FAILURE, count: 2 } } },
    { what: 'of GitHub', before: { offerFailure: FAILURE }, after: { offerFailure: { ...FAILURE, count: 2 } } },
  ])('says a failure $what again in the same words', async ({ before, after }) => {
    const view = drawBar(before);
    const alert = screen.getByRole('alert');

    await view.rerender(after);

    expect(screen.getByRole('alert')).not.toBe(alert);
  });

  it('has no accessibility issue, with a pull request and two failures', async () => {
    const { container } = drawBar({ offer: OPENED, offerFailure: FAILURE_OF_GITHUB, readyCount: 2, openCount: 1, failure: FAILURE });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
