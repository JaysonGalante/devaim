# Widgets (`shared/widgets`)

**Scope:** what shows a terminal, Markdown or code in color: the only code of the window that touches xterm, Milkdown, CodeMirror, Lezer, marked and DOMPurify.

**Source of truth:** `src/renderer/shared/widgets/index.ts`, `src/renderer/shared/widgets/widgets.scss`, `src/renderer/terminals/index.ts`, `eslint.config.js`. When they disagree with this page, they win.

## Rules

- Never import xterm, Milkdown, CodeMirror, Lezer, marked or DOMPurify outside `src/renderer/shared/widgets/`: lint refuses it ([What lint refuses](#what-lint-refuses)). Only `src/renderer/index.ts` loads their styles.
- Import `shared/widgets` through its `index.ts`.
- Show a program of the window, such as a sign-in, with `InlineTerminalView` from `terminals/index.ts` ([Terminals of a screen](#terminals-of-a-screen)).
- Never mount a component as an app of its own inside a widget, such as in a node view of Milkdown: teleport it ([One Vue app](shell.md#one-vue-app)).
- Color a part of a file from the whole file, never alone ([Code in color](#code-in-color)).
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
| Markdown to read                                                     | `MarkdownView`: sanitised by DOMPurify, its tables in a box that scrolls sideways. It keeps only a list of tags and attributes: no style, no class, no control. `areImagesLinks` gives a link in place of each image, for what an agent writes. `headingOffset` moves its headings under those of the screen, and `resolveImageUrl` gives the address of each image, read when the Markdown is drawn. It never follows a link: `openLink` reports a web link, for the screen to open in the browser. When the Markdown changes, the blocks that stay the same stay in the page, with the focus and the selection in them. A new `imageVersion` loads the local images again, for a file that holds another image                                                            |
| Markdown to edit                                                     | `MarkdownEditor`, bound with `v-model` to the Markdown, its text box named by `label`. It reports the changes of the user, never a rewrite of the Markdown it is given. The blocks that the user leaves alone keep their Markdown as it is. A new model from outside changes only what differs, so the cursor stays, and an undo does not take it back. `load()` is the change from outside that an undo takes back. `flush()` reports a change at once, as before a save; it flushes before it goes. `focus()` gives it the focus, and `ready` reports it drawn. `showPlace()` moves the cursor too                                                                                                                                                                        |

## Code in color

The diff of **Changes** shows code in color. These parts of `src/renderer/shared/widgets/code/` do it, for any screen:

| Need                                   | Part                                                                                                                                             |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| The language of a file, and its colors | `useDiffHighlight(path, wholeFile, lines)`: `languageName`, then the `tokens` of each line of a diff. There are none until the grammar is loaded |
| A line of code                         | `CodeTokens`: a `<span>` for each word in color, and no element around the line                                                                  |
| The colors themselves                  | `useCodeColors(theme)`: CSS custom properties, such as `--code-keyword`. Bind them to the `style` of what holds the code                         |
| The dot of a language, beside its name | `LanguageDot`: in the color that GitHub gives it, or grey                                                                                        |

- **The whole file.** A line does not tell its colors alone: it can be in a comment, or in the script of a Vue file. So `fetchDiff()` gives the diff, and the same change with the whole file around it. `useDiffHighlight()` colors the two files, then takes the lines shown.
- **Plain text first.** A code shows without colors until its grammar is loaded, once for each language. It also does on a line over 5,000 characters, after 60,000 words, in an unknown language, and when the grammar fails. Git gives no whole file past 1 MB, for its two versions together.
- **Never freeze.** Some grammars never end on odd code, and nothing can stop them. So `prepareForGrammar()` hides from them what they cannot read, and `code-language.ts` leaves out Textile and XQuery. Try a new grammar on many random texts first.
- **The languages.** `code-language.ts` finds one from the name of the file: those of CodeMirror, Angular templates and Terraform. `terraform.ts` is a small grammar of devaim.
- **Easy to read.** A palette keeps the colors of its author. `buildCodeColors()` lightens or darkens a text under 4.5:1 on one of its backgrounds, as the terminal does.
- **The themes.** `BUILT_IN_THEMES`, of `src/shared/code-viewer-themes/`, holds the 32 themes that devaim ships. Devaim Dark and Devaim Light take their backgrounds from `themes.scss`: a test compares them. Add a theme there, and its author and license to `NOTICE.md`. A test checks its contrast.
- **The theme chosen.** `useChosenTheme(isDark)`, of `code-viewer-themes/`, gives the one of the settings, in the colors that the user saved. For Auto, it is Devaim Dark or Devaim Light: give it `useDarkScheme()`. A view passes the theme down to what calls `useCodeColors()`.
- **The themes of the user.** `src/main/code-viewer-themes/` keeps the themes that the user made or changed, each in a `.devaim-codeviewer-theme` file of the user data. `checkTheme()` checks each value. A file that cannot be read is left out, and the log says why. An import goes through the same checks, and says to the user which part is wrong.
- **The focus.** The code can be light in a dark window. Set `--focus-ring-color` to `var(--code-focus-ring)` on what takes the focus over it. What the window draws among the lines, such as a comment, sets `color` and `color-scheme` back.
- **No logo.** Never show the logo of a language or of a framework. Many owners forbid it without their permission, such as Go, Java and Docker. Many forbid to change its color too.

## The place in a document

- `MarkdownView` and `MarkdownEditor` give the place at the top of the page with `readPlace()`, and go to one with `showPlace()`. The handle of both is `MarkdownPlaceHandle`.
- A place is the rank of a block, and how far into it. So a screen that switches from one widget to the other keeps the place of the user. The report of the functional review and the Confluence pages do so, with `useDocumentMode()` of `projects/`.
- The place is near when one widget draws a block that the other does not, such as an HTML comment.

## Terminals of a screen

- A screen that runs a program of the window, such as a sign-in, shows it under its content with `InlineTerminalView` from `terminals/index.ts`, hidden until the screen calls `run(kind, steps)` through its `InlineTerminalHandle`. It starts the session of the main process once its terminal is drawn, at its size, and gives the terminal the focus. It shows the output of its own launch only, stops the program of another kind before it runs one, in a terminal of its own, and reports each end of a program with `exit`, such as for the screen to read again what a sign-in changed (`terminals/application/use-terminal-session.ts`). The terminals context imports no other context, so that a screen of any context can show a terminal; starting the terminal of a review, which marks agents data stale, is `startTerminal()` of `agents/index.ts`.
- A screen that keeps its terminal in view takes `useTerminalSession()` from `terminals/index.ts`, with `TerminalView`. It gives the project of the program, and what starts it. `state` tells whether the program starts, runs or ended. `run()` is for what the user asks: it gives the focus to the terminal, clears it, then starts the program. `start()` is for a program that devaim starts by itself, such as the setup of a new project: the focus and the output stay. The terminals of a project (`workspaces/application/use-project-terminals.ts`) and the sessions of the reviews (`reviews/application/use-review-session.ts`) work this way. The state of a review also follows [the activity of its agent](../architecture.md#the-plugin-of-the-reviews).

## Styles

- The widgets draw the classes of `widgets.scss`.

## What lint refuses

- Outside `shared/widgets`, lint refuses an import of xterm, Milkdown, CodeMirror, Lezer, marked or DOMPurify, and, in a Vue file, the classes of the widgets. An import of `shared/widgets` goes through its `index.ts`.

## Tests

- happy-dom cannot run DOMPurify faithfully: its walk stops at the first node it removes. `test/e2e/markdown.e2e.test.ts` checks the sanitising in Chromium.
