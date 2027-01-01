# The shell of the window

**Scope:** what the window shows and when: its start, its routes, the screens that it keeps, its last error and its sidebar. The tabs of a project too, and when each screen reads its data again.

**Source of truth:** `src/renderer/index.ts`, `src/renderer/main.ts`, `src/renderer/app/`, `src/renderer/workspaces/ui/project-workspace/`, `src/architecture.unit.test.ts`. When they disagree with this page, they win.

## Rules

- Show a screen with `useNavigation().show()`, never with the router itself: it also remembers the screen for the next start ([The routes](#the-routes)).
- Never draw a screen with `<RouterView>`: it would destroy the one that the user leaves, with its terminals. Put it in a `KeptScreen` of `AppShell` ([The screens](#the-screens)).
- Follow the cache rather than tell the shell. A project that is gone closes by itself.
- Read data that changes without telling devaim each time its screen shows ([Hidden screens and fresh data](#hidden-screens-and-fresh-data)). A section of Settings goes in `READS_ON_SHOW` of `SettingsView`, a tab of a project takes `isShown`, and a view watches its `lastShow`.
- Only `src/renderer/main.ts` creates a Vue app: a screen or a widget teleports a component, and never mounts it as an app ([One Vue app](#one-vue-app)).

## Example

```vue
<!-- Good: the shell keeps the screen, and tells it each time that it shows (app/AppShell.vue) -->
<KeptScreen v-slot="{ lastShow }" selection="tasks" :current="navigation.current">
  <ScheduledTasksView :last-show="lastShow" />
</KeptScreen>

<!-- Bad: the router draws the screen, and destroys it when the user leaves -->
<RouterView />
```

## The files

| File                                         | What it does                                                                                                                                                                                                                    |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `index.ts`                                   | Loads the styles, creates the app and mounts it on the page                                                                                                                                                                     |
| `main.ts`                                    | Creates the app with its gateways and its cache, and hears the errors that nothing else shows                                                                                                                                   |
| `app/App.vue`                                | Shows the last of these errors, over the shell or over why devaim could not start                                                                                                                                               |
| `app/use-app-start.ts`                       | Reads the projects, the folders and the settings, then shows the first screen                                                                                                                                                   |
| `app/AppShell.vue`                           | Draws the sidebar, the screens and the dialog of a new project                                                                                                                                                                  |
| `app/navigation.ts`                          | `useNavigation()` says what the window shows, shows something else, and remembers it on this computer                                                                                                                           |
| `app/router.ts`                              | The routes, and how a screen becomes one                                                                                                                                                                                        |
| `app/KeptScreen.vue`                         | Draws a screen the first time that it shows, then hides it                                                                                                                                                                      |
| `app/AppSidebar.vue`, `app/SettingsView.vue` | Put the screens of several contexts together. Five of the contexts of Settings import `settings/`, so `settings/` cannot import their screens. `app/settings-navigation.ts` maps the 13 Settings sections onto 7 sidebar groups |

No context imports `app/`: lint and the architecture test refuse it, as `app/` imports the contexts.

## The start

- The window is empty while `useAppStart()` reads what it needs, which takes a few milliseconds.
- When the read fails, `StartFailure` says why, with **Try again**. The error names the file that devaim cannot read.
- The main process must not stop before the window loads. So each step of its start that reads the projects or the tasks warns and goes on when their file is damaged.
- devaim never writes over a file that it cannot read. A file of projects, folders or tasks that holds no list is one.

## The routes

| Address                | Screen                                |
| ---------------------- | ------------------------------------- |
| `/`                    | The Overview: every project, by state |
| `/projects/:projectId` | The workspace of a project            |
| `/tasks`               | The scheduled tasks                   |
| `/settings/:section?`  | Settings, on a section                |
| `/help/:section?`      | Help, on a page                       |

- Each route replaces the last one, so the window has no history ([#328](https://github.com/JaysonGalante/devaim/issues/328)).
- Showing the same screen again is a new route too. So a click on the open project gives the focus to the message for its agent.
- `?focus=screen` asks the screen to take the focus. A project gives it to the message for its agent or to its open terminal, and Settings to the name of its section. For the others, the `<main>` of the window takes it, so that Tab goes on in the screen.
- `?tab=changes` opens a project on a tab: a document, the agent or a terminal, which takes the focus. `&item=` says what the tab opens: a review by its id, or a branch by its worktree.
- `?tab=agent&item=quick-prompt` opens the conversation that received a quick prompt. A tab that still shows a failed start or an ended session reads the new conversation.
- The next show has no tab, and leaves the project as it is. A project without that tab ignores it. Once moved, a project opens on its first tabs.
- The screen, the section of Settings and the page of Help stay on this computer, for the next start. The first time, and when the project shown last is gone, the window opens on the Overview.

## The screens

- `KeptScreen` tells a screen whether the user sees it (`isShown`), and how it last showed (`lastShow`). `lastShow` is a new object each time that it shows, and stays the same while it is hidden.
- When the user deletes the open project, with its button or with its folder, the shell opens the Overview. It takes the focus when nothing else has it: after a folder, the sidebar gives it to another row.
- The dialog of a new project reports `closed` once the focus is back. It says what to show next: the project created, or a section of Settings.
- A notification opens what it is about: a project, the scheduled tasks or a section of Settings. The notification of a deleted project opens nothing.
- The user can click a notification of the system while a dialog is open. What had the focus before the dialog can then be out of sight. So the screen on show takes the focus once the dialog closes, when nothing else has it.

## The last error

- An error shows where the user acted, such as in the card of a form. A few have no such place: a link that the browser cannot open, or a screen that fails while it draws.
- `main.ts` hears them all, from Vue, from the promises that nothing waits for, and from the listeners that throw. `useUncaughtErrors()` keeps the last one.
- `App` shows it in a banner over the screen, until the user dismisses it or another error comes. The screen on show then takes the focus.

## The Overview

`OverviewView` of `overview/` shows every project in three groups. The shell gives it the live statuses, which it follows for the whole window ([Where each project stands](data-from-main-process.md#where-each-project-stands)).

- Without a project, it draws what the shell gives in its `empty` slot: the welcome, `WelcomeScreen`. Only `app/` can use the logo.
- It reads nothing again when it shows: the statuses are read every minute, whatever the window shows.
- Its button in the sidebar counts the projects that need the user, in amber. Its name says it too.
- `ProjectStatusRow` is a button over the whole row, with one action or one link over it.
- A row moves to another group by itself. `useKeptFocus()` keeps the keyboard on it.

## The project workspace

The workspace of a project is `ProjectWorkspaceView` in `workspaces/`. The shell keeps it, hidden, while the user is elsewhere. So its agent and its terminals go on.

- `ProjectWorkspaceView` follows the project in the cache, and goes with it once the user deletes it.
- It draws `OpenProjectView`: the header, the banners, the documents and the terminals. Once the project moved, it draws another one. So the documents and the terminals open again at the new place.
- `useLastFailure()` says why the last action failed, in one banner. The reason goes with the next action that works, or when the user dismisses it.
- The focus goes to the title of the project when the user closes a banner that had it.
- The split between the documents and the terminals is one for every project (`useWorkspaceSplit()`).

Beside the documents are the conversation with the agent (`ConversationView` of `conversations/`), a shell, and the setup of the worktree (`useProjectTerminals()`):

- `isAgentStartDue()` alone says when devaim starts the agent by itself. It does so once the setup is done and the user sees the project. It does so again when the agent could not start, and the user changed its settings since.
- An agent that ended waits for the user.
- devaim starts nothing while the user moves the project: the agent would run in the folder that it leaves.
- devaim never takes the user out of what they type. When the agent starts by itself, its tab opens, but the focus moves only from the terminal of the setup to the message. While the user is in the shell, its tab stays open and the agent starts behind it.
- What the user starts, such as with **Retry setup**, opens its tab and takes the focus.
- When the project shows, the message for the agent or the open terminal takes the focus, unless the window asks for a document (`ProjectShow`).
- A saved setting needs no restart: the main process gives it to the agent that runs.
- The Agent tab keeps the changes that come before the answer to its opening, then leaves out those that the answer holds (`useConversation()`).
- What the agent asks never takes the focus: an Enter typed in the message would allow it. Once the user answered, the focus goes back to the message.
- The end of the conversation stays in view while the agent writes, until the user goes up to read. Their next message brings them back.
- **Open in Changes**, on a file that the agent changed, opens the documents on the **Changes** tab (`documentShow` of `OpenProjectView`). `useAskedFile()` shows the file once the changes of its branch are read. It says when nothing changes in the file.
- A card that waits for an answer holds still, so that no other one comes under the mouse (`useEndInView()`).
- All the terminals are in the page from the start, in hidden tabs: a program can print in a tab that was never open.
- The shell starts as its tab shows, and again once it ended, under what it printed.

## The tabs of a project

- `ProjectDocumentsView` draws a tab the first time that it shows, then keeps it. It gives the tab the id of the project, and `isShown` when the tab reads only while the user sees it. The tab follows the rest from the cache, such as the branches of the project.
- `lastShow` tells the Mockups and the Review tabs each time that they show, with a new object. They take the focus when the user clicks the tab. They leave it where it is when a key selected the tab, or when the project shows: `isFocusKept` says so. When the window opens the project on one of them, it takes the focus.
- `lastShow` also gives the Review and the Changes tabs the item to open, when the window asks for one.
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
- When the user clicks the tab, the focus goes to the open session. It stays where it is when the user reaches the tab with an arrow key. When the project opens, it goes to the message for the agent, or to the open terminal.
- A report stays open when its review leaves the project.

The Dashboard tab of a bug shows what the agent says of its investigation, then the connectors of the project (`InvestigationDashboardView` in `investigations/`):

- The agent writes `investigation-status.json`. `useAgentStatus()` of `projects/` reads it each time the tab shows, and follows it from then on. While the agent writes the file, the last status stays. `AgentStatusMessages` says so, or why the file cannot be read.
- A fix keeps its card, its focus and its selected text while the agent changes it or adds others. When the agent removes the fix that has the focus, the focus goes to the title of the fixes.
- The dialog of a fix follows the agent, so the user always sends the fix that shows. Once the agent removed the fix, the dialog says so, and sends nothing.
- The connectors are in `agents/` (`ProjectConnectorsView`). OpenCode lists them each time the tab shows.
- The project says which connectors are off. So OpenCode does not list them again when the user turns one off.
- Once a connector is saved, the main process starts the agent again as soon as it rests.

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

`AppSidebar` in `app/` puts the bell of the notifications and the buttons of the views around the projects, through the slots of `ProjectSidebarView`. The projects are in their folders (`projects/ui/sidebar/`):

- It follows the cache, so a project or a folder shows as soon as it is saved, wherever the change comes from.
- Each row stays in the page while its data changes. So the keyboard focus, an open menu and a drag go on.
- A row that moves to another folder is drawn again there. Its buttons have a `data-focus-key`, by which `BaseDialog` gives them the focus back.
- The rows are nested as deep as the folders. One event, `action`, carries what the user asks for from level to level.
- The folded folders are in a Pinia store, `useCollapsedFolders()`, which keeps them on this computer. `useRevealFolder()` unfolds a folder and those around it.

## Hidden screens and fresh data

- A sectioned view keeps each section once created, as the shell keeps its screens. `BaseSectionedLayout` works this way, which Settings and Help use.
- A hidden screen stays mounted, and so do its queries. A change that marks their data stale reads it again, even while the screen is hidden. The connectors, the history, the memories and the scan of Import are the exceptions (below). So are the changes and the mockups of a project, which are not read while hidden.
- A screen follows the cache: it shows at once the data that the main process sends while it is on screen. The same four are the exceptions: marked for the next show, they wait for it, even on screen. For example, History names a session after a deleted project until it next shows, or until Refresh.
- The scheduled tasks are read again on each show too, with `readTasksAgain()`. The main process tells the next run of each task as it lists them. Their view reads them when its `lastShow` changes. Between two shows, `taskUpdated` brings each task that runs.
- The Git tree of a project is read when its tab first shows, and on **Refresh**. devaim reads it again when the branches of the project, the repositories of Settings or the GitHub account change, even while the tab is hidden.
- What the user left on a hidden screen stays. An open form, what it holds and the last outcome are there again when the section shows.

Some data changes without telling devaim. Its section reads it again on each show:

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

1. `SettingsView` groups its 13 canonical sections under 7 sidebar items, with `BaseTabs` inside **Models**, **Agent** and **Accounts & Import**. Routes, deep links and saved state still hold the canonical section id.
2. Leaving a group and coming back opens its last sub-tab.
3. `BaseSectionedLayout` emits `show` when a group shows or when the user picks the same group again. `BaseTabs` emits `show` when the user picks a sub-tab again.
4. `lastShow` tells `SettingsView` that the shell shows Settings again on the same section.
5. `SettingsView` calls the function of the active section from `READS_ON_SHOW`, once per show. The function marks the data stale, so the section reads it again.
6. The first time, the section is not drawn yet: the mark reads nothing, and the section reads its data once as it mounts.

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
- `useProjectBranches()` reads the branches of the project in git, and their pull requests on GitHub, in one query for 10 branches. It does so as the tab shows, every minute, as the dropdown opens, and when the branch on screen gets a commit. **Refresh** reads the files and GitHub, and its time is that of GitHub.
- `listBranchEntries()` puts them together, in the order of the stack. The open pull request of a branch tells the one below it. Without one, git tells where the branch started, or which branch it took whole since (`findBranchBelow()`, in the main process). It reads that in the reflog: the words of git say who made each commit.
- The commits of a stacked branch are compared with the branch below it (`findChangesPlace()`). When that one changes, the files on screen stay until they are read again, so an editor stays open.
- An open pull request of the user can be in the stack without a worktree here. It is outside the project: its key is its address, and `git-changes.ts` reads its last commit on GitHub. Git gets that commit if it does not have it, and changes no branch. Once the branch has a worktree, the entry has another key. The comments then move to it (`moveToWorktrees()`), and `chosenKey` stays, so nothing on screen starts afresh.
- `BranchPicker` keeps the order of its lines while it is open. A branch that gets its pull request goes to the other tab once the dropdown closes.
- The branch chosen is kept with the view (`ChangesChoiceStore`). One outside the project is not, as devaim would have to wait for GitHub to show it.
- `SendDialog` asks the user first when the comments change more than one branch of the project. It lists those stacked on it, and warns of a pull request outside the project. What it shows is what the agent gets (`CommentRequest`), though the branches change meanwhile.
- `findPullRequestOffer()` decides what the bar shows: the open pull request, or else the last one, until the branch has commits after it. Without one, the bar offers to ask the agent, but not in a DRI project.
- While GitHub is first read for a branch, the bar keeps the room of the card. So nothing moves under the pointer when the card comes.
- Once the pull request is merged or closed, its lines take no new comment (`canComment()`). An editor already open stays.
- `usePullRequestAsking()` asks the agent to open the pull request, and `useAnotherPullRequest()` the next one of the stack. devaim itself never commits nor pushes.
- `useCommentSending()` sends the comments in one message with `sendToAgent()`. It forgets only what the agent took: a comment changed meanwhile stays. With several branches, the message names the branch and its worktree, as the agent can run in any of them. It first waits until git and GitHub tell which branches are stacked, or fail to.
- The view is kept for each project on this computer (`ChangesChoiceStore`), until the project is deleted. Until the user chooses one, it follows the branch.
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

## One Vue app

- Only `main.ts` creates a Vue app. No other code takes from `vue` or `@vue/` what makes an app, or mounts a component outside one, such as `createApp` or `render`. Nor does it take the whole package under a namespace, through `import()` or with `export *`. A type does not count.
- A widget teleports a component, even inside a third-party view such as a node view of Milkdown.
- The shared code and the preload import nothing of the window, and no Vue package.
- The app loads code from `src/` and the packages only, takes the help from `docs/` as Markdown, and loads no test package.
- `src/architecture.unit.test.ts` checks these rules.
- A test mounts one screen, without the shell, with `createScreenApp()` of `test/support/screen-app.ts`. It gives the app a `root` of its own, a fake `window.devaim` and a real cache.
