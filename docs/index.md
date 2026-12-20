# The docs of devaim

**Scope:** the map of the docs for the people and the coding agents who change devaim: what each doc holds, and which to read for a task. The help of the app, for its users, is in [help/](help/README.md).

**Source of truth:** the code, `eslint.config.js` and `src/architecture.unit.test.ts`. When a doc and the code disagree, the code wins: fix the doc in the same pull request.

## Rules

- Read [AGENTS.md](../AGENTS.md) first, then only the docs of your task ([Which doc for which task](#which-doc-for-which-task)).
- A pull request that changes a rule, a convention or a workflow changes the doc that states it. The README stays an overview.
- A doc holds one concern. What exists goes in [What exists](#what-exists) and [The window](#the-window), how to change it in [Workflows](#workflows).
- A doc opens with its scope, its source of truth and its rules, in its first 30 lines. `scripts/docs/docs.unit.test.ts` checks it, with every link and anchor of the docs, and the word budget of `AGENTS.md`.

## Reading order

1. [AGENTS.md](../AGENTS.md): the commands, and the rules that hold everywhere.
2. [Architecture](architecture.md): the folders, the contract, the contexts and the imports.
3. [Coding guidelines](coding-guidelines.md) and [Tests](testing.md).
4. The docs of your task.

## Which doc for which task

| Task                                                  | Read                                                                                                                                                                                      |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Move a screen to Vue, or add one                      | [Add a screen](workflows/add-a-screen.md), then [Data from the main process](window/data-from-main-process.md), [Design system](window/design-system.md) and [Islands](window/islands.md) |
| Read or change data of the main process in the window | [Data from the main process](window/data-from-main-process.md)                                                                                                                            |
| Draw a button, a field, a dialog or a menu            | [Design system](window/design-system.md)                                                                                                                                                  |
| Show a terminal or Markdown                           | [Widgets](window/widgets.md)                                                                                                                                                              |
| Add or change a text of the app                       | [Add a wording](workflows/add-a-wording.md)                                                                                                                                               |
| Add a call between the main process and the window    | [One contract](architecture.md#one-contract), [Imports by alias](architecture.md#imports-by-alias) and [Data from the main process](window/data-from-main-process.md#pieces)              |
| Change a skill that devaim ships                      | [Skills of devaim](skills.md)                                                                                                                                                             |
| Push, open a pull request, or release                 | [Git flow and releases](workflows/git-flow-and-releases.md)                                                                                                                               |
| Write a test                                          | [Tests](testing.md)                                                                                                                                                                       |

## What exists

- [Architecture](architecture.md): the folders, the contract between the processes, the contexts and how they import each other.
- [Coding guidelines](coding-guidelines.md): where the state of the window lives, the conventions of the Vue code, and the switches over a union.
- [Tests](testing.md): the kinds of tests, where they live, and how a test is written.
- [Skills of devaim](skills.md): the built-in skills, where each comes from, and what their test checks.

## The window

- [Data from the main process](window/data-from-main-process.md): the ports, the adapters, the queries and the rules of the cache.
- [Design system](window/design-system.md): the `Base*` components of `shared/ui`.
- [Widgets](window/widgets.md): the terminal and the Markdown of `shared/widgets`.
- [Islands](window/islands.md): how a Vue screen shows inside the old window. It goes with the islands, once the shell moves to Vue (#133).

## Workflows

- [Add a screen](workflows/add-a-screen.md): the steps, layer by layer.
- [Add a wording](workflows/add-a-wording.md): a key in English and French, and the checks of the locales.
- [Git flow and releases](workflows/git-flow-and-releases.md): pull requests, the guards of `main`, and the releases every two days.
