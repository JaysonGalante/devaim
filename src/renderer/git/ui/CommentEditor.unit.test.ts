import { userEvent } from '@testing-library/user-event';
import { fireEvent, screen } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { text } from '#shared/i18n/text.ts';
import { generateReviewComment } from '#test-support/generators/review-comment.ts';
import { renderComponent } from '#test-support/render-component.ts';
import type { ReviewComment } from '../domain/review-comments.ts';
import CommentEditor from './CommentEditor.vue';

function drawEditor(comment: Partial<ReviewComment>) {
  const view = renderComponent(CommentEditor, {
    props: { comment: generateReviewComment(comment), place: text('projects.changes.onLine', { line: 15 }) },
  });
  const editor = screen.getByRole('textbox');
  const listEvents = () => Object.keys(view.emitted()).filter((name) => ['save', 'cancel'].includes(name));
  return { editor, view, listEvents };
}

describe('CommentEditor', () => {
  it.each([
    { what: 'a new comment', comment: { text: '', draft: 'Why?' }, button: 'Add the comment' },
    { what: 'a comment already added', comment: { text: 'Why?', draft: 'Why?' }, button: 'Save' },
  ])('names the button for $what', ({ comment, button }) => {
    drawEditor(comment);

    expect(screen.queryByRole('button', { name: button })).not.toBeNull();
  });

  it('tells where the user writes as soon as they come to it, before a key', async () => {
    const { editor, view } = drawEditor({ text: 'Why?', draft: 'Why n' });

    await userEvent.click(editor);

    expect(view.emitted().write).toEqual([['Why n']]);
  });

  it('asks for words rather than keep an empty comment, until the user writes', async () => {
    const { editor, listEvents, view } = drawEditor({ text: '', draft: ' \n' });

    await userEvent.click(screen.getByRole('button', { name: 'Add the comment' }));
    const asked = { error: screen.queryByRole('alert')?.textContent, isInvalid: editor.getAttribute('aria-invalid'), events: listEvents() };
    const hasFocus = document.activeElement === editor;
    await userEvent.type(editor, 'W');

    expect({ asked, hasFocus, error: screen.queryByRole('alert'), written: view.emitted().write?.at(-1) }).toEqual({
      asked: { error: 'Write your comment first.', isInvalid: 'true', events: [] },
      hasFocus: true,
      error: null,
      written: [' \nW'],
    });
  });

  it.each([
    { keys: 'Control+Enter', press: { key: 'Enter', ctrlKey: true }, comment: { text: '', draft: 'Why?' }, expected: ['save'] },
    { keys: 'Command+Enter', press: { key: 'Enter', metaKey: true }, comment: { text: '', draft: 'Why?' }, expected: ['save'] },
    { keys: 'Enter', press: { key: 'Enter' }, comment: { text: '', draft: 'Why?' }, expected: [] },
    { keys: 'Escape', press: { key: 'Escape' }, comment: { text: '', draft: ' ' }, expected: ['cancel'] },
    { keys: 'Escape', press: { key: 'Escape' }, comment: { text: 'Why?', draft: 'Why?' }, expected: ['cancel'] },
    { keys: 'Escape', press: { key: 'Escape' }, comment: { text: 'Why?', draft: 'Why not?' }, expected: [] },
    { keys: 'Escape', press: { key: 'Escape', isComposing: true }, comment: { text: '', draft: '' }, expected: [] },
    { keys: 'Control+Enter', press: { key: 'Enter', ctrlKey: true, isComposing: true }, comment: { text: '', draft: 'é' }, expected: [] },
  ])('answers $keys on $comment with $expected', async ({ press, comment, expected }) => {
    const { editor, listEvents } = drawEditor(comment);

    await fireEvent.keyDown(editor, press);

    expect(listEvents()).toEqual(expected);
  });
});
