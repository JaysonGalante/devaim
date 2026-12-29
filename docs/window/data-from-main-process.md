# Data from the main process (`ports.ts`, adapters, `queries.ts`)

**Scope:** how each context of the window reaches the main process, and the rules of the one Vue Query cache of the window.

**Source of truth:** `src/renderer/main.ts`, `src/renderer/shared/cache/`, `src/shared/contract/devaim-api.ts`, `src/architecture.unit.test.ts`, `test/support/fake-devaim.ts`, `test/support/marks.ts`. When they disagree with this page, they win.

## Rules

- Only the adapters, in `<context>/infrastructure/`, and `src/renderer/main.ts` name `devaim`: the architecture test refuses it anywhere else in the window ([The preload](#the-preload)).
- A change writes what it returns, and marks stale the other data it changes. A change that fails marks stale all it would have written or marked, through `runChange()` ([Changes](#changes-and-events-that-carry-the-whole-data)).
- Mark the data of another context with the function that context gives, such as `markSettingsStale()`.
- Call a gateway itself only for what keeps nothing in the cache ([Calls that are not queries](#calls-that-are-not-queries)).
- A query or a change takes the gateway, or `{ queryClient, <gateway> }`, first ([The gateway first](#the-gateway-first)).

## Example

```ts
// Good: the adapter, the only code of a context that touches window.devaim (settings/infrastructure/settings-gateway.ts)
export function createSettingsGateway(devaim: DevaimApi = window.devaim): SettingsGateway {
  return pickDevaimMethods(devaim, SETTINGS_METHODS);
}

// Bad: a composable that calls the preload itself, which the architecture test refuses
const settings = await window.devaim.fetchSettings();
```

## Pieces

Each context reaches the main process through one port, and keeps what it reads in the one Vue Query cache of the window.

| Piece       | Where                                   | What it holds                                                                                                                                                                                                                                                                                                                                                               |
| ----------- | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Port        | `<context>/application/ports.ts`        | The calls and events of the contract the context uses, under their names in the contract: `<CONTEXT>_METHODS`, the gateway `Pick<DevaimApi, …>` and its `InjectionKey`                                                                                                                                                                                                      |
| Adapter     | `<context>/infrastructure/*-gateway.ts` | `pickDevaimMethods(window.devaim, <CONTEXT>_METHODS)`: each call and event goes to the same method of `window.devaim`, with all its arguments. The only code that touches `window.devaim`, whose type the preload declares. The desktop adapter also copies the language of the app and the platform, which the preload sets once                                           |
| Queries     | `<context>/application/queries.ts`      | The `queryOptions` of each read, a function for each change that writes what the call returns and marks stale what else it changes, and `connect<Context>()` where the context needs it: it writes the data of each event to its key, or marks stale the data that the data of another context decides                                                                      |
| Composition | `src/renderer/main.ts`                  | Creates the gateways and the `QueryClient`, provides each gateway, runs each `connect<Context>()` until the app unmounts, and returns them as `data`, `{ queryClient, ...gateways }`, for `index.ts` and the tests                                                                                                                                                          |
| Cache       | `src/renderer/shared/cache/`            | What the queries of every context share to keep the cache by these rules: `write()`, `markStale()`, `markMatchingStale()`, `markForNextShow()`, `forget()`, `runChange()`, `watchData()`, `watchEachData()` and `isSame()`. Only the application layer of a context imports it, through its `index.ts`, and it imports only packages and `src/shared/` outside the contract |

## Reads

- What the main process keeps and announces (the settings, the projects, the folders and the project types) is seeded by `loadApp` when the window starts. So are the themes of the code that the user made. It never goes stale and is never collected: only its events and the results of its changes update it, and a change that fails after it may have changed it marks it stale.
- What the agents of each project do is kept the same way, by `projectActivityChanged`. The window reads it once, when a screen first asks for it (`projectActivitiesQuery()`).
- Any other read is made again each time it is asked for. `prepareModels()` lists the models as the window opens, so that the first screen that shows them does not wait. Nothing is read again on focus or on reconnect, a failed read is not tried again, and no read waits for the computer to be online: the main process answers without the network.
- The pull requests of all the projects have a light read of their own, `repositoryPullRequestsQuery()`, one for each repository. For 10 branches, it takes 1 point of the 5,000 that GitHub gives an hour. `pullRequestsQuery()` takes 7, as it also reads the stack of a project, for its **Changes** tab. Never read that one for every project: the agents use the same points.

## Where each project stands

`overview/` puts together what the other contexts read, for the Overview and the sidebar:

- `findLiveStatus()` holds the rules: one status for each project, the one that matters most to the user now. Change a rule there only, so that every screen says the same.
- Its facts are plain values. The composable `useLiveStatuses()` makes them from the activities, the status files, the copied pages, git and GitHub.
- `AppShell` calls `useLiveStatuses()`, once, and shares what it gives with the sidebar and the Overview. Never call it again: it follows every project. It reads git, GitHub and the copied pages again every minute, even while the window is hidden.
- It gives nothing until it has read once what the agents say, unless there is no project. Git and GitHub come later, as they can hang. A failed read hides no project.
- For the copied pages, it reads `copiedPagesQuery()`, not the tree. Each change of a page marks the tree stale, and a sync can change hundreds.
- `useSeenProject()` notes when the user sees a project. An ended turn is news until then.
- `useAttentionCount()` counts the projects that need the user. It gives 0 until GitHub answers once, or fails to: a merged project can look like one of them until then.
- `findAction()` says what the user does next on a project, and the place where they do it.

## Changes, and events that carry the whole data

- An event that carries the whole data writes it to its key. A change writes what it returns, and marks stale the other data it changes, such as the MCP servers after one is deleted, so that a screen showing that data reads it again. A save of the settings that changes what the accounts show, a token, or a setting of Trello or Confluence that differs from the one it replaces, marks the accounts stale. A change that the main process answers it did not make (the user did not confirm, the draft has a problem) leaves the cache as it was; logging out of a provider and disconnecting the Claude plan answer the same data either way, so they always write and mark, and starting an agent, a review or a scheduled task, which may or may not create an OpenCode session and list the models again, always marks the history and the models. Neither waits for a screen to read the models again, as OpenCode can take seconds to list them. A sign-in, a key or a disconnection of a provider does not wait for it either. A change that fails marks stale all it would have written or marked, as the main process can fail after changing part of it (`runChange()`). When the data a change marks belongs to another context, that context gives the function that marks it, such as `markSettingsStale()`, `markSessionHistoryStale()`, `markModelsStale()` or `markDevaimFilesStale()`, which a Confluence sync calls for the pages it copies again, `markReviewsStale()`, which each change of the core skills calls for the reviews of every project, or `markConnectorsStale()` and `markMemoriesStale()`, which an import calls for the items it imports. Once an import ends, the settings it changes are read again rather than marked (`refreshSettings()`), or marked when that read fails. An import that fails only marks them: Settings → Language and agents and Settings → Memories, which show the settings an import changes, follow the cache in Vue, so they read them again (#183).
- A read that started before a change can end after it, and write older data over its answer. So the changes of the providers and of the Claude plan cancel that read, then write (`changeProviders()` and `changeClaudeSubscription()` in `agents/application/queries.ts`). Otherwise, Settings → Model providers could show a provider still signed in, or connect the Claude plan twice. `refreshModels()` marks the models stale instead of writing its answer: a model can come while OpenCode lists them. The other changes do not cancel yet (#220).
- A key can be marked stale while it is read. The running read may be older than the change, and TanStack Query never cancels the first read of a key. So `markStale()` and `markMatchingStale()` wait for that read, then mark the key again. Mark keys with the functions of `shared/cache` only, never with `invalidateQueries()`.
- The user can leave a screen while its change runs. The report of the functional review can close while devaim publishes it. So its change has a `mutationKey`, and the report reads how the last one goes with `useMutationState()`. The report that opens again still says that it publishes, or why that failed (`reviews/application/use-report-publication.ts`).

## Events of one item, and events that only say data changed

- An event that carries one item of a list, such as a task or a notification, writes it into the list when a screen read it, as the main process does. An event that only says data changed, such as `coreSkillsSynced`, marks it stale. `taskUpdated` tells what changed by the last run of its task, compared with the tasks read, or as if it changed when they were not: a run that starts, whether the window or the schedule started it, marks stale the log of the task, the history and the models, as the main process may list the models again before it starts an OpenCode session; a run that ends after it started marks the log and the history; a run that fails before it starts marks the log and the models; a missed run marks the log; a last run unchanged, such as a run scheduled or an effort dropped, marks nothing.

## Deleted data

- Data that the main process can no longer read once a change deletes it, such as the log of a deleted task, is forgotten rather than marked: a screen showing it keeps what it last read.

## Data that another context decides

- Data that the data of another context decides is marked stale when that data changes, whether a change, an event or a read brought it: `connectAgents()`, `connectReviews()`, `connectGit()`, `connectConfluence()`, `connectMockups()`, `connectSkills()` and `connectMigration()` compare the fields of the settings, the accounts and the projects that the main process reads for each of their data, so changing the theme marks nothing. It marks without waiting: a change of another context resolves before a screen reads the data again.
  - A key that holds one data, such as the settings, is compared from its first data on (`watchData()`): `loadApp` seeds it, so its first data marks nothing.
  - Data that its screen reads again on each show can wait for that show. `watchData()` then marks it with `markForNextShow()`, which reads nothing, as for the connectors, the history and the scan of Import ([Hidden screens and fresh data](shell.md#hidden-screens-and-fresh-data)).
  - Data that its screen reads only once is forgotten with `forget()`, such as the mockups when the Figma account changes. The screen then reads it again, even after a read that failed.
  - A family of keys, such as each file of the `.devaim` folder of each project, which the review publication, the copy of the Confluence pages and the Figma links depend on, is compared key by key (`watchEachData()`), with a function that finds only the keys the data depends on, built on `findDevaimFile()` or `findConfluenceTree()`, so that the watcher keeps no other data. The first data of a key marks too: it often comes from an event saying the file changed. Data written again unchanged marks nothing.

## Calls that are not queries

- A call that the main process answers once, such as the status of a sign-in, which it forgets once the sign-in is over, is a change, not a query.
- A call that returns nothing to keep, such as starting a sign-in, cancelling a download, downloading an update or opening a link in the browser, goes to the gateway itself, and so do the language of the app and the platform, which the desktop gateway gives. A stream, such as the output of a terminal or the progress of a download, stays a subscription of the port, not data. Every other read or change goes through the queries of its context.

## The gateway first

- A query or a change takes the gateway, or `{ queryClient, <gateway> }`, first, as the use cases of the main process take their dependencies.

## Tests

- `test/support/fake-devaim.ts` builds a fake `window.devaim` from the contract: `queries.ts` is tested with it and a real `QueryClient`, and `main.unit.test.ts` checks that every gateway passes every call and event on. `recordMarksOutside()` (`test/support/marks.ts`) catches a mark on a key the test did not seed, such as a key of another context.

## The preload

- The window reaches the preload through the ports only. Outside the adapters and `main.ts`, `src/architecture.unit.test.ts` reads the syntax tree of each file and refuses any code that names `devaim` (`window.devaim`, `{ devaim } = window`, the key `'devaim'`), and any JavaScript file, which it would not read.
