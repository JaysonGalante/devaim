# Widgets (`shared/widgets`)

**Scope:** the components that show a terminal or Markdown: the only Vue code that touches xterm, Milkdown, marked and DOMPurify.

**Source of truth:** `src/renderer/shared/widgets/index.ts`, `src/renderer/shared/widgets/widgets.scss`, `src/renderer/terminals/index.ts`, `eslint.config.js`. When they disagree with this page, they win.

## Rules

- In the code of the window moved to Vue, never import xterm, Milkdown, CodeMirror, marked or DOMPurify outside `src/renderer/shared/widgets/`: lint refuses it ([What lint refuses](#what-lint-refuses)).
- Import `shared/widgets` through its `index.ts`.
- Show a program of the window, such as a sign-in, with `InlineTerminalView` from `terminals/index.ts` ([Terminals of a screen](#terminals-of-a-screen)).
- Never mount a component as an app of its own inside a widget, such as in a node view of Milkdown: teleport it ([One Vue app](islands.md#one-vue-app)).
- Check the sanitising of Markdown in Chromium, not in happy-dom ([Tests](#tests)).

## Example

```ts
// Good: the widget, through the index of shared/widgets (updates/ui/AboutSection.vue)
import { MarkdownView } from '#renderer/shared/widgets/index.ts';

// Bad: the renderer itself, which lint refuses outside shared/widgets
import { marked } from 'marked';
```

## Components

A screen shows a terminal or Markdown with the components of `src/renderer/shared/widgets/index.ts`, the only code of the window that touches xterm, Milkdown, marked and DOMPurify. Each creates its widget when it mounts and disposes of it when it unmounts. A screen calls what a widget exposes through a template ref typed with its handle, such as `useTemplateRef<TerminalViewHandle>('terminal')`.

| Need                                                                 | Component                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The terminal of a program that runs in a session of the main process | `TerminalView`: `write()` and `reset()` show what the program prints. `focus()` gives it the focus, and `hasFocus()` tells whether it has it, its bar included; `input` reports what the user types, and `resize` its columns and rows, which `readSize()` gives before a session starts. It draws itself once it has a size, so it waits in a hidden tab. It takes a new size only while it is in sight: xterm would otherwise lose its place in the output. Ctrl+Tab and Ctrl+Shift+Tab leave it. `findPreviousControl` tells where Ctrl+Shift+Tab goes. While `status` holds a message, a bar shows it with a Restart button that reports `restart`, and a screen reader hears it from a live region. When the bar hides while it holds the focus, the terminal takes it |
| Markdown to read                                                     | `MarkdownView`: sanitised by DOMPurify, its tables in a box that scrolls sideways. `headingOffset` moves its headings under those of the screen, and `resolveImageUrl` gives the address of each image, read when the Markdown is drawn. It never follows a link: `openLink` reports a web link, for the screen to open in the browser. When the Markdown changes, the blocks that stay the same stay in the page, with the focus and the selection in them. A new `imageVersion` loads the local images again, for a file that holds another image                                                                                                                                                                                                                         |
| Markdown to edit                                                     | `MarkdownEditor`, bound with `v-model` to the Markdown, its text box named by `label`. It reports the changes of the user, never a rewrite of the Markdown it is given. The blocks that the user leaves alone keep their Markdown as it is. A new model from outside changes only what differs, so the cursor stays, and an undo does not take it back. `load()` is the change from outside that an undo takes back. `flush()` reports a change at once, as before a save; it flushes before it goes. `focus()` gives it the focus, and `ready` reports it drawn. `showPlace()` moves the cursor too                                                                                                                                                                        |

## The place in a document

- `MarkdownView` and `MarkdownEditor` give the place at the top of the page with `readPlace()`, and go to one with `showPlace()`. The handle of both is `MarkdownPlaceHandle`.
- A place is the rank of a block, and how far into it. So a screen that switches from one widget to the other keeps the place of the user. The report of the functional review and the Confluence pages do so, with `useDocumentMode()` of `projects/`.
- The place is near when one widget draws a block that the other does not, such as an HTML comment.

## Terminals of a screen

- A screen that runs a program of the window, such as a sign-in, shows it under its content with `InlineTerminalView` from `terminals/index.ts`, hidden until the screen calls `run(kind, steps)` through its `InlineTerminalHandle`. It starts the session of the main process once its terminal is drawn, at its size, and gives the terminal the focus. It shows the output of its own launch only, stops the program of another kind before it runs one, in a terminal of its own, and reports each end of a program with `exit`, such as for the screen to read again what a sign-in changed (`terminals/application/use-terminal-session.ts`). The terminals context imports no other context, so that a screen of any context can show a terminal; starting the terminal of an agent or of a review, which marks agents data stale, is `startTerminal()` of `agents/index.ts`.
- A screen that keeps its terminal in view takes `useTerminalSession()` from `terminals/index.ts`, with `TerminalView`. It gives the project of the program, and what starts it. `state` tells whether the program starts, runs or ended. `run()` is for what the user asks: it gives the focus to the terminal, clears it, then starts the program. `start()` is for a program that devaim starts by itself, such as the agent once the setup ends: the focus and the output stay. The terminals of a project (`workspaces/application/use-project-terminals.ts`) and the sessions of the reviews (`reviews/application/use-review-session.ts`) work this way. The state of a review also follows [the activity of the review](../architecture.md#the-activity-of-a-review).

## Styles

- The widgets draw the classes of `widgets.scss`.

## What lint refuses

- Lint refuses, in the code it checks outside `shared/widgets` (not the legacy files), an import of xterm, Milkdown, CodeMirror, marked or DOMPurify, and, in a Vue file, the classes of the widgets. An import of `shared/widgets` goes through its `index.ts`.

## Tests

- happy-dom cannot run DOMPurify faithfully: its walk stops at the first node it removes. `test/e2e/markdown.e2e.test.ts` checks the sanitising in Chromium.
