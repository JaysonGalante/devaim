# Architecture

**Scope:** what exists: the folders of devaim, the contract between the processes, the contexts and how they import each other. How to change things is in the [workflows](index.md#workflows).

**Source of truth:** `src/`, `package.json` (`imports`), `eslint.config.js`, `src/architecture.unit.test.ts`. When they disagree with this page, they win.

## Rules

- Never call between the processes outside the contract: add the call to `src/shared/contract/devaim-api.ts` ([One contract](#one-contract)).
- Never leave a context with a relative import: use its alias. Inside a context, stay relative ([Imports by alias](#imports-by-alias)).
- Never import `#shared/contract/<file>`, which does not resolve: import `#shared/contract`.
- Never import the `infrastructure/` of another context: only the composition roots, `src/main/composition-root.ts` and `src/renderer/main.ts`, wire them.
- In the window, import another context only through its `index.ts`, and point dependencies inward: `ui` → `application` → `domain`.
- Never write words in code: a text is a key of the locales ([Wordings](#wordings-in-json-locales-behind-one-i18n-brick)).
- Add folders to `skills/`; never rename or move one: older releases still sync some of them from GitHub ([Skills of devaim](skills.md)).
- Make a new call to OpenCode through the helper server. Never start a server for one call ([The helper server of OpenCode](#the-helper-server-of-opencode)).
- In a plugin of OpenCode, import only Node modules and types ([The plugin of the reviews](#the-plugin-of-the-reviews)).
- Never give the log a text of the user, or what a call sends or gets ([The log](#the-log)).
- Keep `@opencode/client` in `devDependencies`. electron-vite bundles the part that the main process uses, 86 KB. In `dependencies`, the app would also ship its packages: 46 MB, mostly `effect`.

## Example

```ts
// Good: the contract, from its one entry point
import { type DevaimApi, pickDevaimMethods } from '#shared/contract';

// Bad: a file of the contract, which package.json maps to nothing
import { type DevaimApi } from '#shared/contract/devaim-api.ts';
```

## How the parts talk

The window runs sandboxed, without Node. It calls the main process only through the preload, as `window.devaim`. The contract types each call on both sides. On the [docs site](https://jaysongalante.github.io/devaim/technical/architecture), each box links to its folder.

```mermaid
flowchart TB
    accTitle: How the parts of devaim talk
    accDescr: The window calls window.devaim, which the preload sends over IPC to the main process. There, interface/ runs the use case of a context, which reaches the outside tools through its ports and the integrations. The contract types the window, the preload and the main process.
    window["Window<br/>src/renderer"]
    preload["Preload<br/>src/preload"]
    subgraph main["Main process: src/main"]
        interface["interface/<br/>one handler per call"]
        contexts["Contexts<br/>domain, application, infrastructure"]
        integrations["integrations/<br/>clients of the outside tools"]
    end
    contract["Contract<br/>src/shared/contract"]
    tools["Outside tools and services"]
    window -- "window.devaim" --> preload
    preload -- "IPC" --> interface
    interface --> contexts
    contexts -- "ports" --> integrations
    integrations --> tools
    contract -. "types" .-> window
    contract -. "types" .-> preload
    contract -. "types" .-> interface
    click window "https://github.com/JaysonGalante/devaim/tree/main/src/renderer" "src/renderer on GitHub"
    click preload "https://github.com/JaysonGalante/devaim/tree/main/src/preload" "src/preload on GitHub"
    click interface "https://github.com/JaysonGalante/devaim/tree/main/src/main/interface" "src/main/interface on GitHub"
    click contexts "https://github.com/JaysonGalante/devaim/tree/main/src/main" "src/main on GitHub"
    click integrations "https://github.com/JaysonGalante/devaim/tree/main/src/main/integrations" "src/main/integrations on GitHub"
    click contract "https://github.com/JaysonGalante/devaim/tree/main/src/shared/contract" "src/shared/contract on GitHub"
```

## Folders

devaim is an Electron app in TypeScript, organized by domain.

```text
skills/                the built-in skills, shipped in the app; older releases still sync
                       some of these folders from GitHub: add folders, never rename or move them
src/
  shared/              code used by the main process and the window
    contract/          the typed IPC contract: one interface per call, event and payload
    i18n/              the translate function and the English and French JSON locales, keyed by area
    code-viewer-themes/ the colors of the code that the window shows
  main/                the Electron main process
    <context>/         agents, code-viewer-themes, confluence, conversations, diagnostics (the log), git, issues,
                       memories, migration, mockups, notifications, projects, reviews, scheduling,
                       settings, skills, terminals, updates, and shared (the adapters every context uses)
      domain/          pure rules, no I/O
      application/     use cases and the ports they need
      infrastructure/  the adapters of the ports: files, keychain, pty
    integrations/      clients of the outside tools: gh, git, opencode, Claude Code, Google Cloud, OpenRouter,
                       Trello, Confluence, Figma, Ollama
    interface/         maps each IPC call to its use case
    composition-root.ts
  preload/             exposes the contract to the window, generated from its method lists
  renderer/            the window, in Vue 3 (Composition API) with DDD
    index.ts           loads the styles, and mounts the app that main.ts creates
    main.ts            composition root: creates the Vue app, installs Router, Vue Query, Pinia and the texts
                       in the language of the app, and wires each context port to its adapter
    styles.scss        the styles of the shell and of the screens
    app/               App.vue, the start, the routes, the shell (AppShell), the errors that no screen shows, and
                       SettingsView and AppSidebar, which put the screens of several contexts together: no context
                       imports app/
    assets/            the images of the window: the logo, and one SVG file per icon in icons/, which BaseIcon draws
    <context>/         bounded contexts matching src/main (settings, projects, issues, agents, reviews, git,
                       confluence, mockups, terminals, scheduling, notifications, skills, memories, migration,
                       updates, code-viewer-themes), and six with no counterpart there: desktop (the browser,
                       the language of the app, the platform and what the window remembers), help (the pages of docs/help/), investigations
                       (the dashboard of a bug), dri (the dashboard of a DRI project), overview (where each
                       project stands) and workspaces (the project workspace, and the dialogs that create and
                       move a project)
      index.ts         public API of the context: the only entry point other contexts import
      domain/          pure TypeScript rules and value objects (no Vue, Pinia, Vue Query or I/O)
      application/     ports.ts, queries.ts (the queries, the changes and the events of the context), Pinia setup stores,
                       and one use-*.ts composable per use case
      infrastructure/  the adapter of the port: the calls and the events of window.devaim the context uses
      ui/              *View.vue route/panel containers and presentational *.vue components, in one subfolder per
                       feature when there are many, as in agents/ui/
    shared/
      ui/              the design system: tokens.scss (type, space, radii, elevation, layers, focus ring,
                       targets, window buttons, motion), themes.scss (the dark and light colors), base.scss (element
                       defaults), patterns.scss (the styles of the recurring patterns, one _*.scss partial
                       each), and the accessible Base* components drawn with them, in one subfolder per group of the
                       explorer, exported from index.ts
      widgets/         third-party DOM wrappers (xterm, Milkdown) mounted/disposed via lifecycle hooks, and what
                       highlights code (Lezer), in code/
      i18n/            useText() and <AppText>: the only Vue code that turns a text key into words,
                       in the window language; useLanguage(), formatRelativeTime(), useRelativeTime(),
                       formatDuration() and useClock() for dates, and formatFileSize() for sizes
```

## One contract

`src/shared/contract/devaim-api.ts` lists every call. The main process, the preload and the window all type-check against it, so a call cannot drift.

## The helper server of OpenCode

devaim keeps one OpenCode server for its own calls, the helper server (`src/main/integrations/opencode-helper-server.ts`). It only reads and prepares: it never runs a prompt or a tool. The agent of each project keeps its own OpenCode process, with its own config.

![The calls of devaim take three paths to one helper server. Each agent, review and scheduled task has an OpenCode of its own, apart from it. All of them use the same sessions, sign-ins and global config files.](architecture/helper-server.svg)

| Moment                                         | What the helper does                                                                          |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------- |
| The first call                                 | It starts. The calls made meanwhile wait for the same server                                  |
| Its environment or its config changes          | devaim replaces it. This covers the keys, the providers turned off and the local models       |
| A refresh of the model list                    | devaim replaces it, unless it just started, as OpenCode checks the Claude Code login at start |
| It gives no answer in time, or ends on its own | The next call starts another one                                                              |
| 10 minutes without a call                      | It ends, to free about 300 MB. The next call starts it again                                  |
| devaim quits                                   | It ends before the app                                                                        |

- **Replaced, never reloaded.** The next calls go to a new server, and the old one ends after its last call. OpenCode can reload its config on request, but it then forgets the sign-ins that wait for the browser.
- **The folder of a project.** A call for a project gives its folder to OpenCode, as `location[directory]`. OpenCode then reads the config of that folder, and creates the session there. The projects share the helper, but never their config.
- **A config read is always fresh.** OpenCode keeps the config of each folder that it reads. It misses an edit of a symlink, of a secret file, or of a folder made again. So `src/main/integrations/opencode-cli.ts` makes it forget the folder before each read, with `debug.location.evict`. A sign-in that waits for the browser stays, unless the folder is the home folder. When OpenCode fails to forget the folder, devaim replaces the helper.
- **The sign-ins, never kept.** The helper reads them at each call, so a sign-in made elsewhere, such as in the terminal of a review, shows at once. A new helper lists none at first, so each read waits for its plugins. OpenCode keeps the account of an MCP server among them, under an id that starts with `mcp_`. devaim leaves it out: it is no model provider (`src/main/shared/domain/mcp-account.ts`).
- **One read for the calls made at the same time.** The config of a folder, the sign-ins and the session history go through `shareRead()` (`src/main/integrations/shared-reads.ts`). A call joins a read only until OpenCode is asked. A later call starts its own, so no call gets an answer older than itself.
- **The session history.** It holds the sessions of the repository and its worktrees, as `opencode session list` does, without those of the sub-agents. OpenCode keeps the project of each folder too. So devaim makes it forget the repository before each read, as for a config.
- **No MCP server.** Its config turns off the plugin of OpenCode that starts them (`src/main/agents/domain/helper-config.ts`). Otherwise OpenCode starts the MCP servers of each folder that the helper reads. Its config also denies them with a policy, for the servers that a plugin of the user adds. The policy alone is not enough: a policy of the user that allows a server wins over it.
- **The list of models.** OpenCode adds models little by little when it starts, and some of a provider just after a sign-in. So each list waits until it has not changed for 1 second.
- **One config from the first call on.** A call that gives no config, such as a sign-in, gets the one of the last list of models. Before the first list, devaim builds that config for it. Otherwise the first list would replace the server.
- **A log at the debug level.** Each call of `OpencodeGateway` logs its name and its duration, and each start of the helper logs its reason. The steps of a sign-in in the browser are not logged after its start. The log never holds a key or a config.

devaim runs no command of the OpenCode CLI for its own data: each read and each change goes through the helper.

### The list of models of the last run

devaim saves the last list of models in `model-catalog.json`, in its user data folder. An agent can then start before OpenCode has listed its models, which takes more than a second. The code is in `src/main/agents/application/model-catalog.ts`.

| Who needs the models                       | What it gets                                                                                    |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| The check before an agent or a task starts | The last list known, at once. When the check fails on it, the list that OpenCode gives now      |
| The model pickers and the other screens    | The list that OpenCode gives now, or gave since devaim started. They never show the one on disk |

- **Listed again at each start.** The saved list serves until then.
- **Forgotten when it is wrong.** The file holds a hash of the config, the free models and the settings of Vertex AI: another config does not use it. `invalidateModelCatalog()` deletes it. Call it after each change that OpenCode makes for devaim, such as a sign-in or a sign-out. Another version of devaim does not use it either, as it has another OpenCode.
- **No key.** The file holds the names and the efforts of the models, and the hash.

## The conversation with an agent

The Agent tab of a project shows its conversation with its agent. The reviews still run in terminals:

| Piece                                              | What it does                                                                                                                   |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `src/shared/contract/conversations.ts`             | The conversation in the words of devaim: messages, steps of the agent, thoughts and tool calls                                 |
| `src/shared/conversation-changes.ts`               | How a change applies to a conversation. The main process and the window share it                                               |
| `src/main/conversations/`                          | Opens the conversation of a project, starts its agent, and passes on what the user does. Its port, `AgentHarness`, runs agents |
| `src/renderer/conversations/`                      | The Agent tab: what the agent does, the conversation in turns, the cards of what it asks, and the message                      |
| `src/main/integrations/opencode-harness.ts`        | The adapter of that port: one OpenCode server for each agent                                                                   |
| `src/main/integrations/opencode-conversation.ts`   | Translates the events and the messages of OpenCode                                                                             |
| `src/main/integrations/opencode-event-stream.ts`   | Takes the content of the files out of the events, whose client refuses one over 16 MB                                          |
| `src/main/integrations/opencode-choices.ts`        | The agents, the commands and the skills that the user can choose                                                               |
| `src/main/integrations/opencode-prompt.ts`         | Gives OpenCode a message, with its files and its skill                                                                         |
| `src/main/integrations/opencode-message-files.ts`  | Refuses files that are too large together, or out of the project                                                               |
| `src/main/integrations/opencode-media.ts`          | Names the pictures, the videos and the sounds of the conversation, and reads their content                                     |
| `src/main/integrations/opencode-edits.ts`          | Tells which files a tool changed, with their diffs                                                                             |
| `src/main/integrations/opencode-sub-agents.ts`     | Tells whether a session is the one of a sub-agent, and what the sub-agents cost                                                |
| `src/main/interface/answer-media-request.ts`       | Gives the window what it loads from an address of devaim                                                                       |
| `src/main/integrations/opencode-command-runner.ts` | Runs a command, stops it, and puts back the model of the user                                                                  |
| `src/main/integrations/opencode-work.ts`           | Tells when an agent starts to work, and when it stops                                                                          |
| `src/main/integrations/opencode-todo-list.ts`      | Reads the steps of the work in the calls of the tool `todo`                                                                    |
| `src/main/integrations/opencode-usage.ts`          | Follows the tokens and the cost of a conversation                                                                              |
| `src/main/integrations/opencode-requests.ts`       | Follows the permissions and the questions that wait for the user                                                               |

- **A server for each agent.** Each one has the config of its project, as a review has. It is not the helper server, which never runs a prompt.
- **No type of OpenCode outside the integrations.** Another agent program can then hold the same conversation ([#350](https://github.com/JaysonGalante/devaim/issues/350)).
- **Read once, then followed.** devaim reads the messages of the session when the server starts. From then on, the events tell each change.
- **The events are the life of the agent.** When they end alone, devaim ends the server, and tells that the agent ended.
- **One agent at a time.** The next agent of a project starts once the last one has ended. Two of them would write in the same session.
- **A sub-agent counts.** The agent works as long as one of its sub-agents does, as [a review does](#the-plugin-of-the-reviews).
- **No program left behind.** The programs that an agent starts inherit a mark. When devaim closes the agent, it ends the programs that have the mark.
- **It ends with its project.** A move, the deletion of the project, of its folder or of its session, and the quit of devaim end the agent first (`stopProjectPrograms()`).
- **Checked on OpenCode itself.** `opencode-harness.integration.test.ts` compares what the events told with what the next start reads.

### What the user does in a conversation

- **Send.** The agent reads the message at its next step. Until then, the message waits, and the user can take it back.
- **Stop.** devaim stops the sub-agents first, then the agent. OpenCode starts an agent again when its sub-agent stops, so devaim stops it once more. A message that waits stays, and goes with the next one.
- **Refuse.** A refusal without a reason stops the agent. When a sub-agent asked, it stops only the sub-agent, and the agent goes on. When a message waits, the agent goes on and reads it.
- **Auto mode.** devaim answers each permission by itself (`auto-mode.ts`). It never adds a rule that allows everything: such a rule lifts the denial of a connector turned off. The questions stay for the user.
- **Change a setting.** Another model or effort of the same provider holds from the next step on. OpenCode reads the provider and the connectors only when it starts. So the agent starts again once it rests, and what the user sends meanwhile waits for it (`apply-settings.ts`).

### What goes with a message

- **A command or a skill.** A message that starts with the name of one runs it (`src/main/conversations/domain/agent-message.ts`). OpenCode keeps the text that a command writes, not what the user typed. A command can also choose another agent, which stays. When it has a model of its own, devaim puts back the one of the project with the next message (`opencode-command-runner.ts`).
- **A command can take long.** It can run a program before it writes its text. devaim waits for 5 minutes, or until the user stops it.
- **A file of the project.** The text names it, and it goes with the message. devaim refuses a path out of the project, through a symbolic link too (`opencode-message-files.ts`).
- **A file of the computer.** devaim reads its type from its content, as its name can lie. It refuses one that no model reads. When the model of the project does not read one, such as a video, OpenCode tells the agent.
- **10 MB for all the files of a message.** They stay in the conversation, so each step of the agent sends them to the model again.
- **The choices come late.** OpenCode loads the folder of the project a little after its start. So devaim reads the agents, the commands and the skills again each time OpenCode says that they changed.
- **Only a known agent.** OpenCode takes the name of an agent that does not exist, and each run then fails. So devaim refuses one that is not in the choices.
- **Plan edits no file.** A rule on everything in the config of the user lifts what OpenCode forbids to this agent, and the auto mode would then allow it. A sub-agent has rules of its own, and could edit for it. So devaim forbids both again, after the rules of the user (`opencode-config.ts`). Plan can ask only `explore`, which searches. A command is another matter: OpenCode starts the agent that it names, and devaim cannot see which one.

### The work of the agent

- **The files that it changed.** A tool call holds the edits of its files (`FileEdit`). The path is whole, as the agent can move to another worktree. OpenCode gives the diff of an edit. For a file written whole, it gives only the content, so devaim builds the diff from it. Nothing then tells what a file written over another one replaced.
- **Open in Changes.** The conversation names the worktree and the file, and the workspace opens the **Changes** tab there. The files of `.devaim/` have no link, as git ignores them.
- **A sub-agent has a conversation of its own.** OpenCode has it work in the background, so the call of the tool ends as it starts. The call holds its id, and `sub-agents-changed` tells which ones work.
- **Read when the user looks.** The window reads the work of a sub-agent as its line unfolds, then each second while it works and the tab shows (`useSubAgent()`). The events of its session do not reach the window, but for what it asks the user.
- **No session of another project.** OpenCode has the sessions of all the projects. So devaim reads one only when it works for the agent of this project.

### What the header of the Agent tab tells

`RunHeaderView` shows it over the conversation. The end of the conversation says nothing of it.

- **The steps come from a tool of devaim.** The to-do list of OpenCode, `todowrite`, is experimental and off by default. So a plugin gives the agent the tool `todo`, and takes the other one away (`src/main/agents/infrastructure/plugins/todo-plugin.ts`). It is [shipped as the one of the reviews](#the-plugin-of-the-reviews).
- **The agent is told to use it.** Without the instructions of `todo-instructions.md`, the models that we tried never called the tool. The config of OpenCode names this file. What a plugin adds to the instructions does not reach Claude.
- **The calls of the tool do not show.** The adapter tells `todo-list-changed` in their place. A list that is all done goes away with the next message. After a stop, so does one with steps left.
- **Feature plan milestones come from devaim.** The user reviews `.devaim/plan.md` in the primary worktree and approves that exact revision. Approval is tied to the project and conversation. Implementation starts at the first Build step of its delivered request. A revised plan replaces an earlier queued request. After a stop or failure, the user can retry the same approval. The agent's task list is separate and cannot change these milestones.
- The project stores the outcome of the approved execution, including the sub-agents it started. Stop takes back queued results from that attempt and keeps ordinary queued messages. If the server ends after delivery without a saved outcome, devaim treats that attempt as interrupted.
- A new server takes back owned results from interrupted work before it accepts new input. A settings change waits for Stop to finish before restarting.
- An interrupted approval stays retryable while devaim takes back its results. If cleanup fails, devaim retries it before sending new input.
- Feature sessions load the current approval instructions from app data even when their saved brief predates the workflow. devaim keeps Build selected through the approved execution and the work that continues from its sub-agents' results.
- **The user can turn the steps off.** An agent that starts then gets neither the plugin nor its instructions, so the steps cost nothing (`areAgentStepsShown`).
- **The steps are those of the agent alone.** The plugin takes the tool away from a sub-agent.
- **The context is what the last answer leaves.** It has what the model read and what it answered. A summary empties it until the next answer. When a model uses more than its known limit, the limit is wrong: only the tokens then show.
- **The cost has the sub-agents.** Each one is a session with a cost of its own. With a Claude plan, OpenCode gives 0, so no cost shows.
- **The conversation opens first.** The limit of the model and the cost of the sub-agents come a little later, with `usage-changed`.
- **The files are those of git.** `useChangesSummary()` shares the reads of **Changes** for the branch of the project, compared with the branch below it in a stack. The edits of the conversation miss those of the commands and of the sub-agents.
- **The time is that of the last work since the agent started.** It has the time that the agent waited for the user.

### The media of a conversation

The conversation shows the pictures, the videos and the sounds that the user sent, that a tool gave, and that the agent names.

- **Addresses, not contents.** The conversation holds the id and the name of each one. The window loads it from `devaim-media:`, a scheme that only the main process answers (`src/shared/media-address.ts`). A player asks for one part at a time, so that the user can move in a video.
- **What can show.** `src/shared/media-types.ts` lists the types. Another file stays a name.
- **A file of the project.** The agent names it in an image, in a link or in the font of code. devaim shows it only when it is there, and once in each turn. It never follows a link out of the folder (`project-media-files.ts`). It looks again when the agent rests, as the agent can make the file later.
- **The web waits for a click.** An address can carry out what the agent has read. So devaim shows the whole address, and loads it only when the user asks ([#387](https://github.com/JaysonGalante/devaim/issues/387)).
- **The processor decodes the videos on Linux.** Some graphics cards end the process that draws the window, which then looks frozen (`main.ts`).
- **The policy of the window.** `src/renderer/index.html` lets pictures, videos and sounds come from `devaim-media:`. A drawing in SVG runs nothing.

### A new conversation

The agent of a new project reads its brief at once. After that, a new conversation waits: the window asks **Shall we start?** while nothing was said (`isUnstarted()`). `startOnBrief()` sends the brief alone. A first message tells the agent where the brief is, and the conversation shows only what the user wrote. When the new conversation cannot start, the project keeps the last one.

### What the window gets of a conversation

`openConversation()` gives the whole conversation, with the number of its last change. Then `conversationChanged` brings the changes, together, once for each frame. Each one has a number, which only goes up. A change can come before the answer of the call. The window keeps it, then drops those that are in the conversation already.

OpenCode can send its events late, such as in its first second. So when devaim knows that a session is about to start, it waits for that start, for 5 seconds at most (`opencode-work.ts`). It does not tell that the agent rests in between.

### The messages of devaim

Some buttons send a message to the agent of a project, such as **Implement this fix** or **Send 2 comments to the agent**. `sendToAgent()` sends it in the conversation, as one of the user. So it never answers a permission that the agent asks for. When no agent runs, devaim asks to start it first.

OpenCode keeps what the user asked with the message (`DevaimRequest`). So the conversation shows one line, such as **Implement this fix**, which unfolds to the text. To add such a button, add its kind to `DevaimRequestKind`: the types then ask for its label.

### What an agent does

The conversation tells whether its agent works, waits for the user or rests (`src/main/conversations/domain/conversation-activity.ts`). devaim saves how its last turn ended with the project, so the Overview still knows it after a restart.

The main process puts this together with the reviews that run (`src/main/terminals/application/project-activities.ts`). It tells the window what the agents of a project do, with `projectActivityChanged`. A review that does not run never works, whatever its file says.

## The plugin of the reviews

A review runs OpenCode in a terminal, which stays open after the last answer. So the end of the terminal does not tell that the review is done. A plugin of devaim tells it inside OpenCode, in a file that devaim watches: `.devaim/reviews/<id>.activity.json` (`src/shared/agent-activity.ts`). The plugin is `src/main/agents/infrastructure/plugins/activity-plugin.ts`.

- **Shipped as it is.** OpenCode reads TypeScript. `src/main/composition-root.ts` takes the source of the file with `?raw`, and `writeOpencodePlugin()` writes it in the user data of devaim. No step compiles it.
- **Alone.** OpenCode runs a copy of the file, out of devaim. So a plugin imports only Node modules. It can import any type, as OpenCode drops the types. `plugins.unit.test.ts` checks it.
- **Typed by OpenCode.** The events take their types from `@opencode/client`. When a new version of OpenCode renames an event, the typecheck fails.
- **Tested in OpenCode.** `plugins-in-opencode.integration.test.ts` runs it in the bundled OpenCode.
- **Any session counts.** Sub-agents run in the background: OpenCode ends the turn of the agent while they work. So a review works as long as one session of its OpenCode does.
- **A review that waits still works.** The file also says when a permission or a question waits for the user. Those of the sub-agents count too.
- **A new file for each start.** devaim writes it before OpenCode starts, so the end of the last run never shows.
- **One owner.** An OpenCode that the review runs in its shell gets the same variables. The first process that finds the file owns it, and the others leave it alone.
- **One copy for each folder.** OpenCode loads a copy of the plugin for each folder that it opens. The copies share what they know on `globalThis`.
- **Commands in the background do not count.** A review can start the app this way, and would never end. A review that waits for such a command shows as finished, then as running again.

## The log

devaim keeps its errors and its warnings in `logs/devaim.log`, in its user data folder. The code is in `src/main/diagnostics/`. Nothing leaves the computer: the user opens its folder from **Help**, and chooses what to share.

- **What it holds.** Each start with the version of devaim and the system, each end, and each `console.warn()` and `console.error()` of the main process. `console.debug()` stays out of it.
- **A call that fails answers its error.** `registerIpc()` never rejects, and the preload throws the error in the window. Electron prints each handler that rejects, with the parameters of its error.
- **The calls of the window that fail.** The log keeps the name of the call and the error, never the arguments. It leaves out each `UserFacingError`: devaim foresees it, so it is no fault.
- **The errors of the window.** Those that no screen caught, through `logWindowError()`. Never log the console of the window: KaTeX prints the text of a formula there.
- **How to add to it.** Call `console.warn()` with a sentence, then the error. An error gives its stack and its causes. An object gives only its type, as it can hold a document.
- **No secret.** Each entry goes through `src/main/diagnostics/domain/remove-secrets.ts`. It removes a secret that devaim read by its value, and the others by their shape. When you add a service with a key, add the shape of its key there. When a new key never goes through the encryption of the settings, give it to `secrets.remember()`.
- **What can stay.** What a command says, with the names of folders, branches and repositories. A folder name holds some words of the issue title. The home folder becomes `~`.
- **Its size.** 1 MB, and one older file, `devaim.old.log`.
- **An error that nothing caught.** Each line is written at once, so the error is in the file first. Then devaim asks the user: restart it, or keep working. It asks once for each run. The agents go on until the answer.
- **A promise that fails with nothing waiting.** It is only logged.
- **An error during the start.** devaim says why, then stops, as nothing works yet.
- **The end of the page.** When the process of the page ends, the log says why, and devaim offers to reload the window. `notify()` sends nothing to a page that ended: Electron would log each event.
- **A crash that no JavaScript sees.** The log then has a start without an end before it. A kill looks the same.
- **No crash dump.** devaim does not start the `crashReporter` of Electron: its files hold the memory of the process, so also the keys.

## Wordings in JSON locales, behind one i18n brick

Every wording sits in `src/shared/i18n/locales/en.json` and `fr.json` under a dotted key such as `settings.localModels.download`. The keys are typed from `en.json`, so a missing or misspelled key fails `tsc`, and English fills in a missing translation. The code passes keys, never text: only the brick, `src/shared/i18n/`, and a few building blocks turn them into text.

## Errors the user can read

A `UserFacingError` carries a translation key and its parameters across IPC, and the window shows it in the user's language.

## Small files, one job each

Each use case takes only the ports it needs, so tests pass fakes or real adapters on temporary folders.

## Imports by alias

An import that leaves its context uses an alias from `package.json`: `#shared/*` (the code both processes share), `#main/*`, `#renderer/*`, `#docs/*`, `#test-support/*` and `#e2e-support/*`. An import inside a context stays relative.

- A context is a folder directly under `src/main`, `src/renderer` or `scripts`. `src/shared`, `src/preload`, `test/support` and `test/e2e/support` are one context each. The files at the root of `src/main` and `src/renderer` import downward with `./`.
- Outside `src/shared`, the IPC contract is imported from its one entry point, `#shared/contract`. `#shared/contract/<file>` does not resolve.
- From another context in `src/main`, import its `domain/` and `application/`. Only the composition root wires the `infrastructure/` folders of the contexts and `integrations/`. `#main/shared` is open to every context.
- In `src/renderer`, contexts import other contexts only through `<context>/index.ts`, dependencies point inward (`ui` → `application` → `domain`, with `infrastructure` implementing `application/ports.ts`), and only `src/renderer/main.ts` imports `infrastructure/`.
- `eslint.config.js` (`eslint-plugin-boundaries`, `eslint-plugin-vue`, `typescript-eslint`) and `src/architecture.unit.test.ts` enforce these rules.

## The window (Vue 3 + DDD)

The window is written in **Vue 3 (`<script setup lang="ts">`)** with compile-time templates and the runtime-only Vue build so the strict `script-src 'self'` Content Security Policy stays without `unsafe-eval`.

- [Coding guidelines](coding-guidelines.md): where state lives, and the conventions of the Vue code.
- [Data from the main process](window/data-from-main-process.md): the ports, the adapters, the queries and the rules of the cache.
- [Design system](window/design-system.md): the `Base*` components of `shared/ui`.
- [Widgets](window/widgets.md): the terminal and the Markdown of `shared/widgets`.
- [Shell](window/shell.md): the start, the routes, the screens that the window keeps, and the tabs of a project.
- [Add a screen](workflows/add-a-screen.md): the steps, layer by layer.
