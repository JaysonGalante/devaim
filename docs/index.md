# The docs of devaim

**Scope:** the map of the docs for the people and the coding agents who change devaim: what each doc holds, and which to read for a task. The help of the app, for its users, is in [help/](help/README.md).

**Source of truth:** the code, `eslint.config.js` and `src/architecture.unit.test.ts`. When a doc and the code disagree, the code wins: fix the doc in the same pull request.

## Rules

- Read [AGENTS.md](../AGENTS.md) first, then only the docs of your task ([Which doc for which task](#which-doc-for-which-task)).
- A pull request that changes a rule, a convention or a workflow changes the doc that states it. The README stays an overview.
- A doc holds one concern. What exists goes in [What exists](#what-exists) and [The window](#the-window), how to change it in [Workflows](#workflows).
- A doc opens with its scope, its source of truth and its rules, in its first 30 lines. `scripts/docs/docs.unit.test.ts` checks it, with every link and anchor of the docs, and the word budget of `AGENTS.md`.
- Write in simple English, for readers whose first language is not English ([How to write](#how-to-write)). The same test counts the long sentences.

## Reading order

1. [AGENTS.md](../AGENTS.md): the commands, and the rules that hold everywhere.
2. [Architecture](architecture.md): the folders, the contract, the contexts and the imports.
3. [Coding guidelines](coding-guidelines.md) and [Tests](testing.md).
4. The docs of your task.

## Which doc for which task

| Task                                                      | Read                                                                                                                                                                                      |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Move a screen to Vue, or add one                          | [Add a screen](workflows/add-a-screen.md), then [Data from the main process](window/data-from-main-process.md), [Design system](window/design-system.md) and [Islands](window/islands.md) |
| Read or change data of the main process in the window     | [Data from the main process](window/data-from-main-process.md)                                                                                                                            |
| Draw a button, a field or a dialog, or pick a color       | [Design system](window/design-system.md)                                                                                                                                                  |
| Show a terminal or Markdown                               | [Widgets](window/widgets.md)                                                                                                                                                              |
| Add or change a text of the app                           | [Add a wording](workflows/add-a-wording.md)                                                                                                                                               |
| Add a call between the main process and the window        | [One contract](architecture.md#one-contract), [Imports by alias](architecture.md#imports-by-alias) and [Data from the main process](window/data-from-main-process.md#pieces)              |
| Change a skill that devaim ships                          | [Skills of devaim](skills.md)                                                                                                                                                             |
| Push, open a pull request, or release                     | [Git flow and releases](workflows/git-flow-and-releases.md)                                                                                                                               |
| Check a pull request before the push, or review one       | [Check a pull request](workflows/check-a-pull-request.md)                                                                                                                                 |
| Write a test                                              | [Tests](testing.md)                                                                                                                                                                       |
| Change the docs site, or the markers of a help screenshot | [The docs site](../site/README.md)                                                                                                                                                        |

## What exists

- [Architecture](architecture.md): the folders, the contract between the processes, the contexts and how they import each other.
- [Coding guidelines](coding-guidelines.md): where the state of the window lives, the conventions of the Vue code, and the switches over a union.
- [Tests](testing.md): the kinds of tests, where they live, and how a test is written.
- [Skills of devaim](skills.md): the built-in skills, where each comes from, and what their test checks.

## The window

- [Data from the main process](window/data-from-main-process.md): the ports, the adapters, the queries and the rules of the cache.
- [Design system](window/design-system.md): the `Base*` components of `shared/ui`, and which color is for what.
- [Widgets](window/widgets.md): the terminal and the Markdown of `shared/widgets`.
- [Islands](window/islands.md): how a Vue screen shows inside the old window. It goes with the islands, once the shell moves to Vue (#133).

## Workflows

- [Add a screen](workflows/add-a-screen.md): the steps, layer by layer.
- [Add a wording](workflows/add-a-wording.md): a key in English and French, and the checks of the locales.
- [Git flow and releases](workflows/git-flow-and-releases.md): pull requests, the guards of `main`, and the releases every two days.
- [Check a pull request](workflows/check-a-pull-request.md): the checks of each tier before the push, the end-to-end tests, the planted mistakes and the review.

## How to write

Many readers of devaim do not speak English as their first language. Coding agents read the same texts. So the README, `CONTRIBUTING.md`, `AGENTS.md`, the docs, the help, the CHANGELOG, the issues and the pull requests follow these rules:

- One idea per sentence, about 20 words, and 25 at most. The test fails when a file gets more long sentences, or longer ones.
- Active voice, present tense, and common words. No idioms.
- A list for 3 items or more, numbered when the order matters. A table to compare.
- Short headings that say what the part is about.
- Code names exactly as in the code, in backticks.
- A diagram when a flow, a structure or an architecture is hard to say in words:
  - In the README, the docs, the issues and the pull requests: Mermaid. GitHub draws it, and agents read it as text.
  - When Mermaid cannot show it well: an SVG image in `docs/architecture/`, with its content in `<desc>`.
  - In the help: an SVG image in `docs/help/images/en/` and `fr/`, readable in the light and the dark theme. The Help view of the app does not draw Mermaid.
- Really shorten a long sentence. Do not hide prose in a code span, or cut it into pieces that do not stand alone.
- French too: split a long translation into two sentences, rather than drop a fact.
- A rewrite changes no rule, path or name.
- Old CHANGELOG entries stay as they were released.

How the test counts:

- A sentence ends at `.`, `!` or `?`, also before a closing quote, bracket or bold mark. A `:` or a `;` does not end it.
- Each heading, list item and table cell counts alone. Code blocks, comments and link definitions do not count.
- A span of code counts as one word, and a link as its text.
- `KNOWN_LONG_SENTENCES` holds, for each file, how many long sentences it had before this rule, and their words over 25. Neither may grow: when you shorten a sentence, lower them.
