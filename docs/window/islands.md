# Islands: a Vue screen inside the old window

**Scope:** how a screen moved to Vue shows inside the old window, until the shell moves to Vue at the end of Step 4 of #133. This page goes with the islands.

**Source of truth:** `src/renderer/app/islands.ts`, `src/renderer/shared/window-data.ts`, `src/renderer/shared/island-view.ts`, `src/renderer/app/SettingsView.vue`, `src/renderer/workspaces/ui/project-workspace/`, `src/renderer/main.ts`, `src/architecture.unit.test.ts`. When they disagree with this page, they win.

## Rules

- The old window takes a screen from the `index.ts` at the root of its context, or of `app/`, only. It never loads a `.vue` file, near or far ([What the old window loads](#what-the-old-window-loads)).
- Only `src/renderer/main.ts` creates a Vue app: a screen or a widget teleports a component, and never mounts it as an app ([One Vue app](#one-vue-app)).
- Never reach into an island right after mounting it: it draws on the next tick of Vue ([The host and the next tick](#the-host-and-the-next-tick)).
- Read data that changes without telling devaim each time its screen shows ([Hidden islands and fresh data](#hidden-islands-and-fresh-data)). A section of Settings goes in `READS_ON_SHOW` of `SettingsView`, a tab of a project takes `isShown`, and a view watches its `lastShow`.
- Put a screen of the shell moved before the shell in the context of its data, and a view made of the screens of several contexts in `app/` ([Screens of the shell](#screens-of-the-shell)).

## Example

```ts
// Good: the view from the index.ts of app/, shown by the old shell as any of its views (app/app-shell.ts)
import { SettingsView } from './index.ts';
createIslandView(SettingsView, {
  storageKey: 'settingsSection',
  props: ({ section, lastShow, 'onUpdate:section': onUpdateSection }) => ({ section, lastShow, 'onUpdate:section': onUpdateSection }),
});

// Bad: the .vue file itself, which the architecture test refuses in the old window
import SettingsView from './SettingsView.vue';
```

## What an island is

Until the shell moves to Vue, at the end of Step 4, a screen moved to Vue shows inside the old window as an **island**: the Vue app draws it with `<Teleport>` into an element the old window gives it. The old window and the Vue screens live side by side, and the old one shrinks one screen per PR, as in the [Strangler Fig](https://martinfowler.com/bliki/StranglerFigApplication.html) pattern: new code grows inside the legacy one through seams, and the code that lets them live together goes once the legacy one is gone.

![The old window hosts the shell, and the Vue app draws the screens already moved as islands inside it. Both read through the same ports.](../architecture/strangler-fig.svg)

The name comes from the [islands architecture](https://jasonformat.com/islands-architecture/), where a page rendered on the server holds regions that the browser turns into small independent apps. Here, there is no server rendering and nothing to hydrate, and the islands are not independent: they are part of the one Vue app, so each gets the gateways, the cache, Pinia, the router, the texts and the error handler that any screen of the app gets.

## Pieces

| Piece          | Where                                              | What it does                                                                                                                                                                                                                                                                                               |
| -------------- | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The islands    | `src/renderer/app/islands.ts`                      | `createIslands()` keeps the islands mounted; `mount(host, component, props)` returns `update(props)` and `unmount()`. The props are those the component declares (`IslandProps<Component>`), but not the key, the ref or the hooks of a vnode                                                              |
| Composition    | `src/renderer/main.ts`, `src/renderer/app/App.vue` | `createRendererApp()` creates and provides the islands, and returns them. `App.vue` draws each into its host                                                                                                                                                                                               |
| The old window | `src/renderer/shared/window-data.ts`               | `index.ts` connects the islands as it connects the window data. The old window mounts a screen with `mountIsland()`, until it unmounts it                                                                                                                                                                  |
| A view         | `src/renderer/shared/island-view.ts`               | `createIslandView()` makes a view of the old shell, such as Settings or a project, from a Vue view. It mounts the view the first time it shows, and tells it `isShown` and `lastShow` from then on. With a `storageKey`, it keeps the section shown, for the next time devaim opens. `close()` unmounts it |
| Tests          | `test/support/screen-app.ts`                       | `createScreenApp()` mounts the app on a fake `window.devaim` and a real cache; seed the cache through `app.data`, then `mountScreen()` mounts a screen as an island, as the old window shows it, and `mountComposable()` calls a composable in one, to test it alone                                       |

## What the old window loads

- The old window takes the screen from the `index.ts` at the root of its context, such as `HelpView` from `help/index.ts`, whatever file it goes through: no file it loads, near or far, is a `.vue` file, another file of a context, such as a barrel of its `ui/` folder, or the `index.ts` of `shared/ui`, `shared/widgets` or `shared/i18n`, whose components are not screens. An `import type` loads nothing, so it counts for none of this.
- The old shell takes `SettingsView` and `AppSidebar` from `app/index.ts` the same way. No context imports `app/`: lint and the architecture test refuse it, as `app/` imports the contexts.
- A file that the screens not moved yet share with the Vue code, such as the setup of a widget in `shared/widgets/`, loads no `.vue` file until those screens move: the old window would load it with them.

## One Vue app

- Only `main.ts` creates a Vue app: no other code of the window takes from `vue` or `@vue/` packages what makes an app or mounts a component outside one (`createApp`, a renderer, `render`, `hydrate`, a custom element), nor the whole package under a namespace, through `import()` or with `export *`; a type does not count. A screen or a widget never mounts a component as an app of its own, even inside a third-party view such as a node view of Milkdown: it teleports it. The shared code and the preload import nothing of the window and no Vue package, so they pass none on to it; the app loads code from `src/` and the packages only, takes the help from `docs/` as Markdown, and loads no test package. `src/architecture.unit.test.ts` checks these rules, which ESLint cannot check in the old window.

## The host and the next tick

- An island draws on the next tick of Vue: the old window does not reach into it right after mounting it.
- The host is an element of the old window. It is a `div` that the layout skips (`display: contents`). The screen keeps the markup of the old one inside it, so the styles of the old window still apply.

## The project workspace

The workspace of a project is `ProjectWorkspaceView` in `workspaces/`. The shell makes one the first time that the user opens the project, and keeps it, hidden, while they are elsewhere. So its terminals go on.

- `ProjectWorkspaceView` follows the project in the cache. It reports `deleted` once the user deleted it with its button, and the shell then closes it. The sidebar tells the shell which projects went with a folder.
- It draws `OpenProjectView`: the header, the banners, the documents and the terminals. Once the project moved, it draws another one. So the documents and the terminals open again at the new place.
- `useLastFailure()` says why the last action failed, in one banner. The reason goes with the next action that works, or when the user dismisses it.
- The focus goes to the title of the project when the user closes a banner that had it.
- The split between the documents and the terminals is one for every project (`useWorkspaceSplit()`).

The terminals of a project are those of its agent, a shell, and the setup of its worktree (`useProjectTerminals()`):

- `isAgentStartDue()` alone says when devaim starts the agent by itself. It does so once the setup is done and the user sees the project. It does so again when the agent could not start, and the user changed its settings since.
- An agent that ended waits for the user.
- devaim starts nothing while the user moves the project: the agent would run in the folder that it leaves.
- devaim never takes the user out of what they type. When the agent starts by itself, its tab opens, but the focus moves only from the terminal of the setup. While the user is in the shell, its tab stays open and the agent starts behind it.
- What the user starts, such as with **Restart agent** or **Retry setup**, opens its tab and takes the focus.
- When the project shows, the open terminal takes the focus.
- A saved setting of the agent offers to restart it, until the agent starts again.
- All the terminals are in the page from the start, in hidden tabs: a program can print in a tab that was never open.
- The shell starts as its tab shows, and again once it ended, under what it printed.

## The tabs of a project

- `ProjectDocumentsView` draws a tab the first time that it shows, then keeps it. It gives the tab the id of the project, and `isShown` when the tab reads only while the user sees it. The tab follows the rest from the cache, such as the branches of the project.
- `lastShow` tells the Mockups and the Review tabs each time that they show, with a new object. They take the focus when the user clicks the tab. They leave it where it is when a key selected the tab, or when the project shows: `isFocusKept` says so.
- The tabs go with the workspace, once the project is deleted or moved. Without that, a tab would go on reading a deleted project.

The documents of a project are files of its `.devaim` folder, which the agent writes too:

- The issue and the decisions are read each time their tab shows (`useDocument()`). `devaimFileChanged` brings what the agent writes, even while the tab is hidden. **Refresh from source** has the main process write the issue again.
- The investigation is one that the user edits (`useDocumentEditor()`). It is saved 0.6 seconds after the last change, and 5 seconds after a save that failed.
- A save reads the file first. What the agent has just written is there before the window hears of it.
- What the agent writes shows at once while the user has nothing to save. Otherwise nothing is saved until the user chooses a version. The question goes once the file is back as it was.
- A text that is not in the file yet is kept on this computer, by the `UnsavedTextStore`. So it is there again after a move of the project, a restart, or a new language of the app. It is forgotten once the project is deleted.
- The report of the functional review and the Confluence pages are both. Their screens switch between a page and `DocumentEditorView` with `useDocumentMode()` of `projects/`:
  - The text is saved with `saveNow()` before the page shows. When the user must choose first, or when the save fails, the editor stays and says why.
  - The document opens in its editor when this computer keeps a text of it (`useHasUnsavedText()`).
  - The place of the user stays from the page to the editor and back, through `readPlace()` and `showPlace()`.

The Review tab lists the reviews of the project, over the session or the report that the user opened last (`ReviewsView`):

- The reviews are read each time the tab shows, and when the user clicks it. When a read fails, the list stays, with the reason above it.
- Each review that the user runs gets a terminal of its own, `ReviewSessionView`. It stays mounted, hidden while the user opens something else, so the session goes on.
- A review keeps its row until the project closes once the user ran it, even when its skill is turned off.
- When the user clicks the tab, the focus goes to the open session. It stays where it is when the user reaches the tab with an arrow key. When the project opens, it goes to the terminal beside, such as that of the agent.
- A report stays open when its review leaves the project.

The Dashboard tab of a bug shows what the agent says of its investigation, then the connectors of the project (`InvestigationDashboardView` in `investigations/`):

- The agent writes `investigation-status.json`. `useAgentStatus()` of `projects/` reads it each time the tab shows, and follows it from then on. While the agent writes the file, the last status stays. `AgentStatusMessages` says so, or why the file cannot be read.
- A fix keeps its card, its focus and its selected text while the agent changes it or adds others. When the agent removes the fix that has the focus, the focus goes to the title of the fixes.
- The dialog of a fix follows the agent, so the user always sends the fix that shows. Once the agent removed the fix, the dialog says so, and sends nothing.
- The connectors are in `agents/` (`ProjectConnectorsView`). OpenCode lists them each time the tab shows.
- The project says which connectors are off. So OpenCode does not list them again when the user turns one off.
- The tab emits `agentSettingsChange` once a connector is saved, and the workspace then offers to restart the agent.

The Dashboard tab of a DRI project shows what the agent says of the feature, over the Confluence pages (`DriDashboardView` in `dri/`):

- The agent writes `dri-status.json`, which the tab reads and follows as that of a bug.
- A spec or a question keeps its line while the agent adds others. So the selected text stays, and so do the answered questions that the user opened.

The Confluence pages of a project are copies in `.devaim/confluence/`, which the user and the agent edit (`ConfluencePagesView` in `confluence/`):

- The list is read each time the tab shows, and when a copy changes. The page on screen is a document of the project, read with `useDocument()`.
- A sync copies the pages again. The card starts one as it opens when the last copy is over 10 minutes old, or when there is none.
- A sync, a push and a discard run one at a time. A sync that read a page right before its push would copy the older version over it.
- A push and a discard save the text of the editor and show the page first. devaim then asks the user to confirm.
- A sync writes only the files that differ, one by one. On Linux, Node stops watching a folder that another one replaces, and devaim would no longer hear what the agent writes in the pages.
- A sync reads the local changes after it downloaded everything, so it keeps what is written meanwhile.
- A page with local changes that is no longer under the linked page stays at the end of the list, as `left`. It cannot be pushed. Once the user discards its changes, the next sync deletes its copy.
- A sync looks for these pages among the files, not only in the tree. The editor can save a text after its page left the list.
- The images of a page are in `.devaim/confluence/media/<page id>/`. The tree keeps the hash of each image that a sync copied. So a page is changed when its text or one of its images is.
- A push sends the images that Confluence does not have as they are here, then the page. It refuses an image elsewhere on the computer. It never replaces an image that the user did not see.
- A push keeps the markup of the images that Confluence has, such as their size. A sync keeps the images added since the last one, as the text that shows them may wait to be saved.
- `confluenceImagesChanged` tells that images of the pages changed, once for all of them. The list and the page on screen are then read again, with its images.
- While no page is copied, the card asks for the address of the root page. It does so even once the project is linked, as that address can be wrong.

The Mockups tab shows the frames of one Figma link of the project, one by one (`MockupsView` in `mockups/`):

- The links are read each time the tab shows, and follow the files of the project from then on. The file and the mockup on screen stay while the project and the file have them.
- Figma limits how many reads an account can make, to 20 a month for some. So the mockups of a link are read once, whether that works or not. They are read again on **Refresh**, or when the Figma account changes.
- When the user opens the tab, the focus goes to the mockup, so that the arrow keys show the next one.

## The sidebar

The sidebar lists the projects in their folders (`projects/ui/sidebar/`):

- It follows the cache, so a project or a folder shows as soon as it is saved, wherever the change comes from.
- Each row stays in the page while its data changes. So the keyboard focus, an open menu and a drag go on.
- A row that moves to another folder is drawn again there. Its buttons have a `data-focus-key`, by which `BaseDialog` gives them the focus back.
- The rows are nested as deep as the folders. One event, `action`, carries what the user asks for from level to level.
- The folded folders are in a Pinia store, `useCollapsedFolders()`, which keeps them on this computer. `useRevealFolder()` unfolds a folder and those around it.

## Hidden islands and fresh data

- A sectioned view keeps each section once created, and never disposes of it. `BaseSectionedLayout` works this way, which Settings and Help use.
- A hidden screen stays mounted, and so do its queries. A change that marks their data stale reads it again, even while the screen is hidden. The connectors, the history, the memories and the scan of Import are the exceptions (below). So are the changes and the mockups of a project, which are not read while hidden.
- A Vue screen follows the cache: it shows at once the data the main process sends while it is on screen, where the old screen read it again only when shown. The same four are the exceptions: marked for the next show, they wait for it, even on screen. For example, History names a session after a deleted project until it next shows, or until Refresh.
- The scheduled tasks are read again on each show too, with `readTasksAgain()`. The main process tells the next run of each task as it lists them. Their view reads them when its `lastShow` changes. Between two shows, `taskUpdated` brings each task that runs.
- The Git tree of a project is read when its tab first shows, and on **Refresh**. devaim reads it again when the branches of the project, the repositories of Settings or the GitHub account change, even while the tab is hidden.
- What the user left on a hidden island stays. An open form, what it holds and the last outcome are there again when the section shows. Settings → Accounts, Settings → Repositories and Settings → Connectors work this way. Their old sections closed or emptied them on each show.

Some data changes without telling devaim. Its section reads it again on each show, as the old section did:

| Settings section | What it reads on each show                                 | Function                    | What changes it outside devaim                       |
| ---------------- | ---------------------------------------------------------- | --------------------------- | ---------------------------------------------------- |
| Accounts         | The accounts                                               | `readAccountsAgain()`       | The tools and the services they are for              |
| Model providers  | Vertex AI, the Claude plan and the providers               | `readModelProvidersAgain()` | The Google sign-in, Claude Code, OpenCode's sign-ins |
| Local models     | Ollama and the models on this computer                     | `readOllamaStatusAgain()`   | Ollama                                               |
| Connectors       | The MCP servers and the recommended connectors             | `readConnectorsAgain()`     | The configs of OpenCode and of Claude Code           |
| Memories         | The memories                                               | `readMemoriesAgain()`       | The agents, which write them                         |
| History          | The OpenCode sessions                                      | `readSessionHistoryAgain()` | OpenCode                                             |
| Skills           | The core skills                                            | `readCoreSkillsAgain()`     | A repository or a plugin                             |
| Import           | What Claude Code holds                                     | `readImportScanAgain()`     | Claude Code                                          |
| About            | The updates, so "Checked 2 hours ago" counts from the show | `readUpdateStateAgain()`    | Nothing: each check writes the state it ends with    |

How a read on show works:

1. `BaseSectionedLayout` emits `show` when a section shows in place of another one, or when the user picks the same one again.
2. `lastShow` tells `SettingsView` that the shell shows Settings again on the same section.
3. `SettingsView` calls the function of the section, from its `READS_ON_SHOW`. The function marks the data stale, so the section reads it again, and shows the answer or the error.
4. The first time, the section is not drawn yet: the mark reads nothing, and the section reads its data once as it mounts.

A tab of a project gives `isShown` to the `enabled` of its query, which then reads each time the tab shows. A screen that takes the focus as it shows watches `lastShow`, a new object each time.

The changes of a project work this way (`useChanges()`):

- Nothing tells what the agent changes, so the changes are read again 5 seconds after each read, while the tab shows. A hidden tab reads nothing.
- One read gives the three views: the files not committed yet, those that the commits of the branch change, and the commits. So a file that the agent commits goes from one list to the other in one step.
- The next read waits for the one that runs, so a slow git still shows its files.
- These reads write nothing in the index of git (`git-changes.ts`). Its lock would make a commit of the agent fail.
- The diff is read again after each read of the changes that works. It is not read on its own, as its file can be gone by then. The diff of a commit never changes, so it is read once.
- `useChangesChoice()` holds what the user chose: the view, the commit and the file. Its `place` changes each time they go elsewhere, and the diff then starts afresh.
- When the agent stages, commits or amends, the place stays. The file, the commit, the diff and the scroll stay with it.
- `useReviewComments()` holds the comments of the user for the agent, those being written included. They are kept for each project on this computer (`ReviewCommentStore`), until the agent has them or the project is deleted.
- A comment keeps its line, the three lines on each side, and which one it was among the lines alike. `createLineFinder()` finds the line again in any diff of the file. Half of the lines around it that have words must be the same, or one of them when no other line has its text. Otherwise, or when nothing tells several lines apart, the comment says that its line is gone.
- Each comment belongs to one file of **Whole branch**, where it counts, and shows even once its line is gone (`findCommentHomes()`).
- While the user writes in a comment, it belongs to the file on screen (`findPlace()`). The focus and each key keep the two together. Once saved, it belongs to the file and the change where it was written, under the name that the file has then.
- What a comment is on stays on screen in the view where it belongs (`listViewComments()`). It can be a file that the agent committed, one that nothing changes any more, or a commit that a squash took away. A comment follows its commit through an amend or a rebase (`followCommits()`).
- In `DiffGrid`, the comments come after all the lines in the page. The CSS `order` shows each under its line. So an editor never moves in the page, and keeps its focus, its caret and an accent being typed. `reading-flow` gives that order to the Tab key and to screen readers.
- `usePullRequest()` reads the pull requests of the branch on GitHub: as the tab shows, every minute, and when the branch gets a commit. **Refresh** reads the files and GitHub, and its time is that of GitHub.
- `findPullRequestOffer()` decides what the bar shows: the open pull request, or else the last one, until the branch has commits after it. Without one, the bar offers to ask the agent, but not in a DRI project.
- While GitHub is first read for a branch, the bar keeps the room of the card. So nothing moves under the pointer when the card comes.
- Once the pull request is merged or closed, its lines take no new comment (`canComment()`). An editor already open stays.
- `usePullRequestAsking()` asks the agent to open the pull request. devaim itself never commits nor pushes.
- `useCommentSending()` sends the comments in one message with `sendToAgent()`. It forgets only what the agent took: a comment changed meanwhile stays. With several branches, the message names the worktree, as the agent can run in any of them.
- The view is kept for each project on this computer (`ChangesViewStore`), until the project is deleted. Until the user chooses one, it follows the branch.
- The reason of a failed read stays above what was last read. It is drawn anew, so that a screen reader says it, only for a new reason or after **Refresh**.

Other rules of the reads on show:

- While a section reads again, it keeps what it shows, and its fields keep what the user typed. The cards of Model providers and Connectors stay, and so does the focus.
- When a read of Connectors fails, the open form closes, and the error takes the place of the servers. Connectors also reads again once a sign-in to a server ends.
- A memory is read each time it opens, into the text the user edits, which nothing outside replaces (`readMemoryToEdit()`).
- A change of another context marks the data of four sections stale without reading it, with `markForNextShow()`. So the change waits for no read, and the section reads the data when next shown:
  - Starting an agent marks the history (`markSessionHistoryStale()`). An import marks the memories and the connectors (`markMemoriesStale()`, `markConnectorsStale()`).
  - When the repository changes, `connectAgents()` marks the connectors and the history. It also marks the history when the projects that name the sessions change.
  - When the repositories change, `connectMigration()` marks the scan of Claude Code.
- So none of these changes starts an OpenCode process or a scan for a hidden section.
- The other watchers have a hidden section read again at once. For example, Skills reads the core skills again when the repository changes.

## What a Vue screen tells the old window

- A Vue screen tells the old window what it changed only where an old screen does not follow the cache. It also asks the shell for what only the shell does. It emits an event, which the old window listens to with the props of the island.
- A Vue screen follows the models with `useModelList()`, so no event tells that they changed. `useModelRefresh()` has OpenCode list them again, for a sign-in made outside devaim: when Settings → Model providers shows, and when a sign-in ends in its terminals.
- `NotificationCenterView` emits `open` when the user clicks a notification, in its list or in the notifications of the system. The shell then shows what the notification is about: a project, the scheduled tasks or a section of Settings. The router does it once the shell moves.
- `AppSidebar` asks the old shell for four things. `select` shows a project or a view, and `createProject` opens the dialog of a new project. `projectsDeleted` closes the projects that a deleted folder took with it. `openNotification` is the `open` of the bell.
- A dialog that the old shell opens is an island too, in an element out of the page, as `BaseDialog` draws itself in the body. The shell unmounts it once it is closed. `NewProjectView` reports `closed` once the focus is back, with what to show next: the project created, or a section of Settings.
- An event between two Vue screens stays in Vue. Settings → Model providers emits `openAccounts` for its link, and `SettingsView` shows Accounts.

## Screens of the shell

- A screen of the shell moved before the shell goes in the context of its data, and the old window takes it from the `index.ts` of that context: the notification center in `notifications/`, the project list in `projects/`, and the help in a `help/` context, which, like `desktop/`, has no counterpart in the main process. The scheduled tasks are in `scheduling/`.
- The sidebar is `AppSidebar` in `app/`. It puts the bell and the links to the views around the projects (`ProjectSidebarView` in `projects/`), through slots.
- The Settings view goes in `app/`, as it shows the screens of six contexts. Five of them import `settings/`, so `settings/` cannot import their screens without a cycle.
- The shell holds the section that Settings shows, and the page that Help shows. It gives each to its view with `v-model:section`. The router holds them once the shell moves.
- Once the shell moves, `app/` holds only `App.vue`, the layout, the sidebar, the Settings view and the routes.

## When the shell moves

- When the shell moves, each island becomes a plain child of a Vue screen. The islands go, with `mountIsland()`, `createIslandView()` and `app/index.ts`.
