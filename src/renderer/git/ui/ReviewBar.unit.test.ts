import { userEvent } from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import type { Language } from '#shared/i18n/languages.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import ReviewBar from './ReviewBar.vue';

const NOTHING = { readyCount: 0, openCount: 0, sentCount: 0, isSending: false, failure: { error: null as unknown, count: 0 } };

function drawBar(props: Partial<typeof NOTHING>, language: Language = 'en') {
  return renderComponent(ReviewBar, { props: { ...NOTHING, ...props } }, { language });
}

const readBar = (container: Element) => ({
  button: screen.queryByRole('button')?.textContent.trim() ?? null,
  open: container.querySelector('.open-comments')?.textContent ?? null,
  said: screen.getByRole('status').textContent,
  error: screen.queryByRole('alert')?.textContent ?? null,
  isShown: container.querySelector('.review-bar')?.classList.contains('is-shown'),
});
const EMPTY = { button: null, open: null, said: '', error: null, isShown: false };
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

  it('says a failure again in the same words', async () => {
    const view = drawBar({ readyCount: 1, failure: FAILURE });
    const alert = screen.getByRole('alert');

    await view.rerender({ failure: { ...FAILURE, count: 2 } });

    expect(screen.getByRole('alert')).not.toBe(alert);
  });

  it('has no accessibility issue, with a failure', async () => {
    const { container } = drawBar({ readyCount: 2, openCount: 1, failure: FAILURE });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
