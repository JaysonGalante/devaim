# Islands: a Vue screen inside the old window

**Scope:** how a screen moved to Vue shows inside the old window, until the shell moves to Vue at the end of Step 4 of #133. This page goes with the islands.

**Source of truth:** `src/renderer/app/islands.ts`, `src/renderer/shared/window-data.ts`, `src/renderer/shared/island-panel.ts`, `src/renderer/main.ts`, `src/architecture.unit.test.ts`. When they disagree with this page, they win.

## Rules

- The old window takes a screen from the `index.ts` at the root of its context only, and never loads a `.vue` file, near or far ([What the old window loads](#what-the-old-window-loads)).
- Only `src/renderer/main.ts` creates a Vue app: a screen or a widget teleports a component, and never mounts it as an app ([One Vue app](#one-vue-app)).
- Never reach into an island right after mounting it: it draws on the next tick of Vue ([The host and the next tick](#the-host-and-the-next-tick)).
- Read data that changes without telling devaim each time its screen shows, with the `onShow` of `createIslandPanel()` ([Hidden islands and fresh data](#hidden-islands-and-fresh-data)).
- Put a screen of the shell moved before the shell in the context of its data ([Screens of the shell](#screens-of-the-shell)).

## Example

```ts
// Good: the screen from the index.ts of its context, mounted as a panel read again on each show (settings/settings-view.ts)
import { MemoriesView, readMemoriesAgain } from '#renderer/memories/index.ts';
create: () => createIslandPanel(MemoriesView, {}, { onShow: readMemoriesWhenShown }), // calls readMemoriesAgain()

// Bad: the .vue file itself, which the architecture test refuses in the old window
import MemoriesView from '#renderer/memories/ui/MemoriesView.vue';
```

## What an island is

Until the shell moves to Vue, at the end of Step 4, a screen moved to Vue shows inside the old window as an **island**: the Vue app draws it with `<Teleport>` into an element the old window gives it. The old window and the Vue screens live side by side, and the old one shrinks one screen per PR, as in the [Strangler Fig](https://martinfowler.com/bliki/StranglerFigApplication.html) pattern: new code grows inside the legacy one through seams, and the code that lets them live together goes once the legacy one is gone.

![The old window hosts the shell and most screens; the Vue app draws the screens already moved as islands inside it; both read through the same ports; the preload and the main process are unchanged](../architecture/strangler-fig.svg)

The name comes from the [islands architecture](https://jasonformat.com/islands-architecture/), where a page rendered on the server holds regions that the browser turns into small independent apps. Here, there is no server rendering and nothing to hydrate, and the islands are not independent: they are part of the one Vue app, so each gets the gateways, the cache, Pinia, the router, the texts and the error handler that any screen of the app gets.

## Pieces

| Piece          | Where                                                                       | What it does                                                                                                                                                                                                                                                         |
| -------------- | --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The islands    | `src/renderer/app/islands.ts`                                               | `createIslands()` keeps the islands mounted; `mount(host, component, props)` returns `update(props)` and `unmount()`. The props are those the component declares (`IslandProps<Component>`), but not the key, the ref or the hooks of a vnode                        |
| Composition    | `src/renderer/main.ts`, `src/renderer/app/App.vue`                          | `createRendererApp()` creates and provides the islands, and returns them. `App.vue` draws each into its host                                                                                                                                                         |
| The old window | `src/renderer/shared/window-data.ts`, `src/renderer/shared/island-panel.ts` | `index.ts` connects the islands as it connects the window data. The old window mounts a screen with `mountIsland()`, or makes a panel of a sectioned view with `createIslandPanel()`, which mounts the screen into the element of the panel until it is disposed     |
| Tests          | `test/support/screen-app.ts`                                                | `createScreenApp()` mounts the app on a fake `window.devaim` and a real cache; seed the cache through `app.data`, then `mountScreen()` mounts a screen as an island, as the old window shows it, and `mountComposable()` calls a composable in one, to test it alone |

## What the old window loads

- The old window takes the screen from the `index.ts` at the root of its context, such as `AppearanceView` from `settings/index.ts`, whatever file it goes through: no file it loads, near or far, is a `.vue` file, another file of a context, such as a barrel of its `ui/` folder, or the `index.ts` of `shared/ui`, `shared/widgets` or `shared/i18n`, whose components are not screens. An `import type` loads nothing, so it counts for none of this.
- A file that the screens not moved yet share with the Vue code, such as the setup of a widget in `shared/widgets/`, loads no `.vue` file until those screens move: the old window would load it with them.

## One Vue app

- Only `main.ts` creates a Vue app: no other code of the window takes from `vue` or `@vue/` packages what makes an app or mounts a component outside one (`createApp`, a renderer, `render`, `hydrate`, a custom element), nor the whole package under a namespace, through `import()` or with `export *`; a type does not count. A screen or a widget never mounts a component as an app of its own, even inside a third-party view such as a node view of Milkdown: it teleports it. The shared code and the preload import nothing of the window and no Vue package, so they pass none on to it; the app loads code from `src/` and the packages only, takes the help from `docs/` as Markdown, and loads no test package. `src/architecture.unit.test.ts` checks these rules, which ESLint cannot check in the old window.

## The host and the next tick

- An island draws on the next tick of Vue: the old window does not reach into it right after mounting it.
- The host is an element of the old window, a `div` with no style for a panel, as `BaseSectionedLayout` puts each section in a `div`. The screen keeps the markup of the old one inside it, so the styles of the old window still apply.

## Hidden islands and fresh data

- The old sectioned view keeps each section once created, and never disposes of it, as `BaseSectionedLayout` will: an island panel stays mounted while it is hidden, and so do its queries. A change that marks their data stale reads it again, even while the screen is hidden, except data that its screen reads again each time it is shown (below).
- A Vue screen follows the cache: it shows at once the data the main process sends while it is on screen, where the old screen read it again only when shown.
- What the user left on a hidden island stays. An open form, what it holds and the last outcome are there again when the section shows. Settings → Accounts, Settings → Repositories and Settings → Connectors work this way. Their old sections closed or emptied them on each show.
- Data that changes without telling devaim, such as the OpenCode sessions of Settings → History, what Claude Code holds for Settings → Import, the accounts of Settings → Accounts, the memories that the agents write, of Settings → Memories, or Ollama and the models on this computer, of Settings → Local models, is read again each time its screen is shown, as the old screen did: the old window passes `createIslandPanel(View, props, { onShow })`, and onShow marks the data stale, so the screen reads it again and shows the answer or the error (`readSessionHistoryAgain()`, `readImportScanAgain()`, `readAccountsAgain()`, `readMemoriesAgain()`, `readOllamaStatusAgain()`). A memory opened is read each time it opens, into the text the user edits, which nothing outside replaces (`readMemoryToEdit()`). While it reads, the screen keeps what it shows, and the fields keep what the user typed. Settings → About reads the state of the updates again on each show too, though each check writes the state it ends with, so that "Checked 2 hours ago" counts from the show (`readUpdateStateAgain()`). On the first show, onShow runs before the island draws: it marks nothing yet, and the screen reads the data once as it mounts. `BaseSectionedLayout` emits `show` for the same use. A change of another context marks such data stale without reading it (`markSessionHistoryStale()`, and `markMemoriesStale()`, which an import calls): the change waits for no read, even while the screen stays mounted, hidden, and the screen reads the data when next shown. The exceptions, until the settings frame moves: the watchers of `connectAgents()` read the history again, without waiting, when the repository or the projects that name the sessions change, and the watcher of `connectMigration()` scans Claude Code again when the repositories change.
- Settings → Skills reads the core skills again on each show too (`readCoreSkillsAgain()`). The skills of a repository or of a plugin change outside devaim.
- Settings → Model providers reads Vertex AI, the Claude plan and the providers again on each show (`readModelProvidersAgain()`). The Google sign-in, Claude Code and the sign-ins of OpenCode change outside devaim. While it reads, the cards stay, and so does the focus.
- Settings → Connectors reads the MCP servers and the recommended connectors again on each show (`readConnectorsAgain()`), and once a sign-in to a server ends. The configs of OpenCode and of Claude Code change outside devaim. While it reads, the cards stay, marked busy, and so does an open form. A read that fails closes the form, and its error takes the place of the servers. An import of MCP servers marks them stale without reading them (`markConnectorsStale()`).

## What a Vue screen tells the old window

- A Vue screen tells the old window what it changed only where an old screen does not follow the cache, through an event the old window listens to with the props of the island: Settings → Local models emits `modelsChange` once a download is done, a model deleted or the Ollama switch saved, and the settings view has the screens of the old window that list the models apart from the cache (the model pickers of the new-project dialog, the workspace and the task dialog, and the scheduled tasks, which warn when the model of a task is turned off or missing) list them again with `fetchModels({ refresh: true })`, as the old section did. The event goes when those screens move to Vue.
- Settings → Model providers emits `modelsChange` the same way, and `openAccounts` for its link to Settings → Accounts. The settings view shows Accounts then.

## Screens of the shell

- A screen of the shell moved before the shell goes in the context of its data, and the old window takes it from the `index.ts` of that context: the notification center in `notifications/`, the project sidebar in `projects/`, and the help in a `help/` context, which, like `desktop/`, has no counterpart in the main process. Once the shell moves, `app/` holds only `App.vue`, the layout and the routes.

## When the shell moves

- When the shell moves, each island becomes a plain child of a Vue screen, and the islands, `mountIsland()` and `createIslandPanel()` go.
