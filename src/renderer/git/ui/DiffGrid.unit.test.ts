import { userEvent } from '@testing-library/user-event';
import { fireEvent, screen, within } from '@testing-library/vue';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { computed, defineComponent, h, nextTick, shallowRef } from 'vue';
import { DEVAIM_DARK } from '#shared/code-viewer-themes/devaim-themes.ts';
import { generateCommentedLine, generateReviewComment } from '#test-support/generators/review-comment.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import { parseDiff } from '../domain/diff-lines.ts';
import { type CommentAction, type CommentPlace, type ReviewComment, changeComments } from '../domain/review-comments.ts';
import DiffGrid from './DiffGrid.vue';

const PLACE: CommentPlace = { path: 'one.ts', isUntracked: false, origin: { kind: 'uncommitted' } };
// The lines 0 to 5: the header of the hunk, then kept, old, new, last and end.
const DIFF = '@@ -8,4 +8,4 @@\n kept();\n-old();\n+new();\n last();\n end();\n';
const ON_NEW = generateCommentedLine({ text: 'new();', number: 9 });
const ON_LAST = generateCommentedLine({ kind: 'context', text: 'last();', number: 10 });
const GONE = generateCommentedLine({ text: 'gone();', number: 40 });

let scrollIntoView = vi.fn();
beforeEach(() => {
  scrollIntoView = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockReturnValue(undefined);
});

// Draws a diff whose comments change as the user acts, as the tab does.
function drawGrid(first: readonly ReviewComment[] = [], firstDiff = DIFF, canComment = shallowRef(true)) {
  const comments = shallowRef(first);
  const diff = shallowRef(firstDiff);
  const lines = computed(() => parseDiff(diff.value).lines);
  const actions: CommentAction[] = [];
  const act = (action: CommentAction) => {
    actions.push(action);
    if (action.kind === 'open')
      comments.value = [...comments.value, generateReviewComment({ id: action.id, line: action.line, text: '', draft: '' })];
    else comments.value = changeComments(comments.value, action, PLACE);
  };
  const { container } = renderComponent(
    defineComponent(
      () => () =>
        h(DiffGrid, {
          path: 'one.ts',
          lines: lines.value,
          tokens: [],
          codeTheme: DEVAIM_DARK,
          comments: comments.value.map((comment) => ({ comment, isAtHome: true })),
          canComment: canComment.value,
          onAct: act,
        }),
    ),
  );
  return { container, comments, diff, actions };
}

const findLines = () => [...document.querySelectorAll<HTMLElement>('[data-line]')];
const findLine = (index: number) => findLines()[index] as HTMLElement;
const findCommentRow = (index: number) => [...document.querySelectorAll<HTMLElement>('[data-comment]')][index] as HTMLElement;
const findEditors = () => screen.queryAllByRole<HTMLTextAreaElement>('textbox');

// What shows, from top to bottom: the lines by their index, and the comments by what they hold.
function readOrder(): string[] {
  return [...findLines(), ...document.querySelectorAll<HTMLElement>('[data-comment]')]
    .map((row) => ({ row, order: Number(row.style.order || 0) }))
    .sort((one, other) => one.order - other.order)
    .map(({ row }) => row.dataset.line ?? row.querySelector('textarea')?.value ?? row.querySelector('.comment-text')?.textContent ?? '');
}

describe('the comments in a diff', () => {
  it('show under their lines, and above the diff once their line is gone, with that line', () => {
    drawGrid([
      generateReviewComment({ line: ON_LAST, text: 'Second' }),
      generateReviewComment({ line: GONE, text: 'Lost' }),
      generateReviewComment({ line: ON_NEW, text: 'First' }),
      generateReviewComment({ line: ON_NEW, text: 'First too' }),
    ]);

    expect({ order: readOrder(), goneLines: screen.getAllByText(/^On the line as it was/).map((said) => said.textContent) }).toEqual({
      order: ['Lost', '0', '1', '2', '3', 'First', 'First too', '4', 'Second', '5'],
      goneLines: ['On the line as it was: gone();'],
    });
  });

  it('follow their lines when a new read moves them', async () => {
    const { diff } = drawGrid([generateReviewComment({ line: { ...ON_NEW, before: ['kept();'] }, text: 'First' })]);

    diff.value = '@@ -8,3 +8,5 @@\n+more();\n+and more();\n kept();\n+new();\n last();\n';
    await nextTick();

    expect({ order: readOrder(), name: screen.getByRole('article').getAttribute('aria-label') }).toEqual({
      order: ['0', '1', '2', '3', '4', 'First', '5'],
      name: 'Your comment for the agent, line 11',
    });
  });

  it('are said with their line by a screen reader, once added', () => {
    drawGrid([
      generateReviewComment({ line: ON_NEW, text: 'Name it.' }),
      generateReviewComment({ line: ON_NEW, text: 'Test it.' }),
      generateReviewComment({ line: ON_NEW, text: 'Open', draft: 'Still writing' }),
    ]);
    const readDescription = (line: HTMLElement) =>
      (line.getAttribute('aria-describedby') ?? '')
        .split(' ')
        .map((id) => document.getElementById(id)?.textContent)
        .join(' | ');

    expect({ onNew: readDescription(findLine(3)), onLast: findLine(4).hasAttribute('aria-describedby') }).toEqual({
      onNew: 'Your comment for the agentName it. | Your comment for the agentTest it.',
      onLast: false,
    });
  });

  it('have the number of a removed line in the file before the change', () => {
    const removed = generateCommentedLine({ kind: 'removed', text: 'old();', number: 40 });
    drawGrid([generateReviewComment({ line: removed })], '@@ -20,2 +30,2 @@\n kept();\n-old();\n+new();\n');

    expect(screen.getByRole('article').getAttribute('aria-label')).toBe('Your comment for the agent, removed line 21');
  });

  it('have names that tell them apart, and so do their buttons', () => {
    drawGrid([
      generateReviewComment({ line: ON_NEW }),
      generateReviewComment({ line: { ...GONE, kind: 'removed' }, draft: 'Still writing' }),
    ]);

    expect({
      comment: screen.getByRole('article').getAttribute('aria-label'),
      buttons: within(screen.getByRole('article'))
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label')),
      hasEditor: screen.queryByRole('textbox', { name: 'Your comment for the agent · removed line 40' }) !== null,
    }).toEqual({
      comment: 'Your comment for the agent, line 9',
      buttons: ['Edit the comment, line 9', 'Delete the comment, line 9'],
      hasEditor: true,
    });
  });

  it('have no accessibility issue, with an editor, its error and a line that is gone', async () => {
    const { container } = drawGrid([
      generateReviewComment({ line: ON_NEW }),
      generateReviewComment({ line: GONE }),
      generateReviewComment({ line: ON_LAST, text: '', draft: '' }),
    ]);
    findLine(1).focus();
    await userEvent.click(screen.getByRole('button', { name: 'Add the comment' }));

    expect({ hasError: screen.queryByText('Write your comment first.') !== null, issues: await listAxeViolations(container) }).toEqual({
      hasError: true,
      issues: [],
    });
  });
});

describe('writing a comment', () => {
  it('is explained to a screen reader as it comes to the diff', () => {
    drawGrid();

    expect(screen.getByRole('grid').getAttribute('aria-description')).toBe('Press Enter on a line to comment on it.');
  });

  it('goes from the line to the editor with Enter, and back to the line with Ctrl+Enter', async () => {
    const { actions, comments } = drawGrid();
    findLine(3).focus();

    await userEvent.keyboard('{Enter}');
    const editorHasFocus = document.activeElement === findEditors()[0];
    const isSaidWhileOpen = findLine(3).hasAttribute('aria-describedby');
    await userEvent.keyboard('Name it.{Enter}Please.');
    await userEvent.keyboard('{Control>}{Enter}{/Control}');

    expect({
      editorHasFocus,
      isSaid: [isSaidWhileOpen, findLine(3).hasAttribute('aria-describedby')],
      hasEditor: findEditors().length,
      first: actions[0],
      comment: comments.value[0]?.text,
      isBackOnLine: document.activeElement === findLine(3),
      isInView: scrollIntoView.mock.contexts.includes(findCommentRow(0)),
    }).toEqual({
      editorHasFocus: true,
      isSaid: [false, true],
      hasEditor: 0,
      first: {
        kind: 'open',
        id: expect.any(String) as string,
        line: {
          ...{ kind: 'added', text: 'new();', number: 9, before: ['kept();'], after: ['last();', 'end();'] },
          alike: { index: 0, count: 1 },
        },
      },
      comment: 'Name it.\nPlease.',
      isBackOnLine: true,
      isInView: true,
    });
  });

  it('starts from the button of the line under the pointer, and from that of the line with the focus', async () => {
    drawGrid();
    const readButtons = () =>
      screen.queryAllByRole('button', { name: 'Comment on this line' }).map((button) => ({
        line: button.closest<HTMLElement>('[data-line]')?.dataset.line,
        tabIndex: button.tabIndex,
      }));
    const atFirst = readButtons();
    findLine(1).focus();
    await nextTick();
    await fireEvent.pointerOver(within(findLine(3)).getByText('new();'));
    const onLine = readButtons();
    await userEvent.click(screen.getAllByRole('button', { name: 'Comment on this line' })[1] as HTMLElement);
    const editors = findEditors().length;
    await fireEvent.pointerOver(findCommentRow(0));
    const onComment = readButtons();
    await fireEvent.pointerOver(findLine(4));
    await fireEvent.pointerLeave(findLine(4).parentElement as HTMLElement);

    const focused = { line: '1', tabIndex: 0 };
    expect({ atFirst, onLine, editors, order: readOrder(), onComment, onceOut: readButtons() }).toEqual({
      // The header of a hunk is not a line of the file.
      atFirst: [],
      onLine: [focused, { line: '3', tabIndex: -1 }],
      editors: 1,
      order: ['0', '1', '2', '3', '', '4', '5'],
      onComment: [focused],
      onceOut: [focused],
    });
  });

  it('opens one editor when the user presses Enter on the button of the line', async () => {
    const { actions } = drawGrid();
    findLine(3).focus();
    await userEvent.tab();

    await userEvent.keyboard('{Enter}');

    expect(actions.filter(({ kind }) => kind === 'open').length).toBe(1);
  });

  it.each([
    { what: 'the header of a hunk', line: 0, keys: '{Enter}' },
    { what: 'a line, with Shift', line: 3, keys: '{Shift>}{Enter}{/Shift}' },
  ])('does not open on $what', async ({ line, keys }) => {
    const { actions } = drawGrid();
    findLine(line).focus();

    await userEvent.keyboard(keys);

    expect(actions).toEqual([]);
  });

  it('goes back to the new comment already open on the line, and opens another one next to an added one', async () => {
    drawGrid([generateReviewComment({ line: ON_NEW, text: 'Added' }), generateReviewComment({ line: ON_NEW, text: '', draft: 'Started' })]);
    findLine(3).focus();

    await userEvent.keyboard('{Enter}');
    const onOpened = (document.activeElement as HTMLTextAreaElement).value;
    await userEvent.keyboard('{Control>}{Enter}{/Control}');
    await userEvent.keyboard('{Enter}');

    expect({ onOpened, order: readOrder() }).toEqual({
      onOpened: 'Started',
      order: ['0', '1', '2', '3', 'Added', 'Started', '', '4', '5'],
    });
  });

  it('leaves the editor, the focus and the caret where they are as lines come and go, and once its line is gone', async () => {
    const { diff } = drawGrid();
    findLine(3).focus();
    await userEvent.keyboard('{Enter}');
    await userEvent.keyboard('Name it.');
    const [editor] = findEditors();
    const row = findCommentRow(0);
    editor?.setSelectionRange(2, 4);
    const observer = new MutationObserver(() => {});
    observer.observe(row.parentElement as HTMLElement, { childList: true });
    const readState = () => ({
      isSame: findEditors()[0] === editor,
      hasFocus: document.activeElement === editor,
      selection: [editor?.selectionStart, editor?.selectionEnd],
      isRowMoved: observer.takeRecords().some(({ removedNodes }) => [...removedNodes].includes(row)),
      order: readOrder(),
    });

    diff.value = '@@ -8,2 +8,5 @@\n+more();\n kept();\n+new();\n last();\n end();\n';
    await nextTick();
    const onceMoved = readState();
    diff.value = '@@ -8,2 +8,1 @@\n kept();\n-last();\n';
    await nextTick();
    const onceGone = readState();
    diff.value = '';
    await nextTick();

    const kept = { isSame: true, hasFocus: true, selection: [2, 4], isRowMoved: false };
    expect({ onceMoved, onceGone, onceEmpty: readState() }).toEqual({
      onceMoved: { ...kept, order: ['0', '1', '2', '3', 'Name it.', '4', '5'] },
      onceGone: { ...kept, order: ['Name it.', '0', '1', '2'] },
      onceEmpty: { ...kept, order: ['Name it.'] },
    });
  });

  describe('while lines come above it', () => {
    const MORE = '@@ -8,2 +8,6 @@\n+more();\n+and more();\n kept();\n+new();\n last();\n end();\n';

    // A view of 100 px, whose rows take 20 px each.
    async function setUpEditor(scrollTop = 0) {
      const { diff } = drawGrid();
      const view = screen.getByRole('grid');
      view.scrollTop = scrollTop;
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        if (this === view) return new DOMRect(0, 0, 0, 100);
        return new DOMRect(0, 20 * readOrder().findIndex((row) => row.startsWith('Name')) - view.scrollTop, 0, 20);
      });
      findLine(3).focus();
      await userEvent.keyboard('{Enter}');
      await userEvent.keyboard('Name it.');
      return { diff, view };
    }

    it.each([
      { what: 'stays at the same height on screen', focus: () => {}, scrollTop: 0, expected: 20 },
      {
        what: 'stays there too with the focus on its button',
        focus: () => {
          screen.getByRole('button', { name: 'Cancel' }).focus();
        },
        scrollTop: 0,
        expected: 20,
      },
      {
        what: 'moves nothing when the focus is elsewhere',
        focus: () => {
          findLine(1).focus();
        },
        scrollTop: 0,
        expected: 0,
      },
      { what: 'moves nothing for a user who scrolled below it', focus: () => {}, scrollTop: 100, expected: 100 },
      { what: 'moves nothing for a user who scrolled above it', focus: () => {}, scrollTop: -20, expected: -20 },
    ])('$what', async ({ focus, scrollTop, expected }) => {
      const { diff, view } = await setUpEditor(scrollTop);
      focus();

      diff.value = MORE;
      await nextTick();

      expect(view.scrollTop).toBe(expected);
    });
  });

  it('does not take the focus for an editor that was already open', async () => {
    drawGrid([generateReviewComment({ line: ON_NEW, draft: 'Started' })]);
    await nextTick();

    expect(document.activeElement).toBe(document.body);
  });
});

describe('lines that take no new comment', () => {
  it('have no button and open no editor, but keep the comments, which can still be changed', async () => {
    const { comments } = drawGrid([generateReviewComment({ line: ON_LAST, text: 'Name it' })], DIFF, shallowRef(false));
    findLine(1).focus();

    await userEvent.keyboard('{Enter}');
    const onNewLine = { editors: findEditors().length, button: screen.queryByRole('button', { name: 'Comment on this line' }) };
    await userEvent.click(screen.getByRole('button', { name: /^Edit/ }));
    await userEvent.keyboard(' well');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect({ onNewLine, hint: screen.getByRole('grid').getAttribute('aria-description'), text: comments.value[0]?.text }).toEqual({
      onNewLine: { editors: 0, button: null },
      hint: null,
      text: 'Name it well',
    });
  });

  it('leave the editor open where the user writes, and take a comment again later', async () => {
    const canComment = shallowRef(true);
    drawGrid([], DIFF, canComment);
    const countButtons = () => screen.queryAllByRole('button', { name: 'Comment on this line' }).length;
    findLine(1).focus();
    await userEvent.keyboard('{Enter}');
    await userEvent.keyboard('Name');

    canComment.value = false;
    await nextTick();
    await userEvent.keyboard(' it');
    const whileRefused = { words: findEditors()[0]?.value, hasFocus: document.activeElement === findEditors()[0], buttons: countButtons() };
    findLine(1).focus();
    await userEvent.keyboard('{Enter}');
    await nextTick();
    const onceBack = { editors: findEditors().length, hasFocus: document.activeElement === findEditors()[0] };
    canComment.value = true;
    await nextTick();

    expect({ whileRefused, onceBack, buttonsLater: countButtons() }).toEqual({
      whileRefused: { words: 'Name it', hasFocus: true, buttons: 0 },
      onceBack: { editors: 1, hasFocus: true },
      buttonsLater: 1,
    });
  });
});

describe('changing a comment', () => {
  it('opens its editor on its words, then goes back to its line', async () => {
    const { comments } = drawGrid([generateReviewComment({ line: ON_LAST, text: 'Name it' })]);

    await userEvent.click(screen.getByRole('button', { name: /^Edit/ }));
    const inEditor = { hasFocus: document.activeElement === findEditors()[0], words: findEditors()[0]?.value };
    await userEvent.keyboard(' well');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect({ inEditor, comment: comments.value[0]?.text, isBackOnLine: document.activeElement === findLine(4) }).toEqual({
      inEditor: { hasFocus: true, words: 'Name it' },
      comment: 'Name it well',
      isBackOnLine: true,
    });
  });

  it('goes back to the last line with the focus when the comment has no line', async () => {
    drawGrid([generateReviewComment({ line: GONE })]);
    findLine(2).focus();

    await userEvent.click(screen.getByRole('button', { name: /^Delete/ }));

    expect(document.activeElement).toBe(findLine(2));
  });

  it.each([
    { what: 'deletes a comment', button: /^Delete/, line: ON_LAST, focused: 4 },
    { what: 'deletes a comment whose line is gone', button: /^Delete/, line: GONE, focused: 0 },
  ])('$what, and gives the keyboard to line $focused', async ({ button, line, focused }) => {
    const { comments } = drawGrid([generateReviewComment({ line })]);

    await userEvent.click(screen.getByRole('button', { name: button }));

    expect({ left: comments.value.length, isOnLine: document.activeElement === findLine(focused) }).toEqual({ left: 0, isOnLine: true });
  });

  it('gives up a change with Cancel', async () => {
    const { comments } = drawGrid([generateReviewComment({ line: ON_LAST, text: 'Name it', draft: 'Something else' })]);

    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect({ comment: comments.value[0], isBackOnLine: document.activeElement === findLine(4) }).toMatchObject({
      comment: { text: 'Name it', draft: null },
      isBackOnLine: true,
    });
  });
});
