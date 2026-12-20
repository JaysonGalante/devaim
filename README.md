<p align="center"><img src="build/icon.png" width="112" alt=""></p>

<h1 align="center">devaim</h1>

<p align="center"><strong>Every ticket, right on target.</strong><br>A desktop workspace that turns a GitHub issue or a Trello card into a git worktree with its own OpenCode agent.</p>

![A bug investigation in devaim: the dashboard on the left, the agent on the right](docs/help/images/en/bug-dashboard.png)

## What it does

| Project                | What you get                                                                                                                                |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Bug investigation      | A confidence score, the root cause, the possible fixes, an editable report, and connectors you can turn off.                                |
| DRI project            | A feature summary, the specs, the open questions, a two-way copy of the Confluence pages, and the Figma mockups.                            |
| Feature implementation | A "grill me" round for the open decisions, the pull request stack, and four reviews.                                                        |
| Free project           | Any other work, from an issue, a card or only a title: the agent asks you what you want, then shows the changes and the pull request stack. |

Around the projects:

- **Folders**, nested, to group the projects. Fold and unfold them, drag projects and folders between them.
- **Per-project agent settings**: model, effort and auto mode.
- **Scheduled tasks**, such as a Monday release.
- **Settings** for accounts, model providers (Vertex AI with your Google account, your Claude plan through Claude Code, ChatGPT, GitHub Copilot, OpenRouter and more, with no key to paste), local models with Ollama, MCP connectors, browser control, memories, history, and an import from Claude Code.
- **English and French**, for the app and for the agents.
- **Help** in the app, with walkthroughs. The same pages are in [docs/help](docs/help), in English and French.

## Install

On macOS (Apple silicon):

1. Download `devaim-<version>-arm64.dmg` from the [latest release](../../releases/latest).
2. Open the DMG and drag **devaim** to **Applications**.
3. Open **devaim** from **Applications**. devaim is not notarized by Apple, so the first time macOS says it cannot verify the app. Click **Done**, then open **System Settings → Privacy & Security**, scroll down to **Security** and click **Open Anyway** next to the message about devaim. macOS asks again: click **Open Anyway**, then enter your password. **Open Anyway** shows for about an hour after you try to open devaim.
4. After an update, macOS may ask for your password so that devaim can read its saved tokens in **devaim Safe Storage**: click **Always Allow**.

If macOS says that devaim **is damaged and can't be opened** (v0.2.0 and older), close the message without moving devaim to the Trash, run this command in Terminal, then open devaim again. It removes the download flag from devaim only.

```sh
xattr -dr com.apple.quarantine /Applications/devaim.app
```

On Ubuntu (24.04, x64):

1. Download `devaim_<version>_amd64.deb` from the [latest release](../../releases/latest).
2. Install it with `sudo apt install ./devaim_<version>_amd64.deb`, then start **devaim** from the applications.
3. devaim keeps your tokens in the system keyring: GNOME Keyring or KWallet must be installed and unlocked.

The release also has `devaim-<version>-x86_64.AppImage`. Ubuntu 24.04 blocks the sandbox of AppImages by default, so prefer the `.deb`, or start the AppImage with `--no-sandbox`.

You also need `git`, the GitHub CLI (`gh auth login`) and a model provider. The [getting started](docs/help/en/getting-started.md) page walks you through the setup.

## Develop

Requires Node 26. The DMG builds on macOS, the Linux installers on Linux.

```sh
npm install          # also makes the node-pty helper executable and installs the git hook
npm run dev          # opens the app with hot reload of the window, preload reload and main restart
npm start            # builds the production bundle, then opens the app
npm run build        # builds the main process, preload and window into out/
npm run typecheck    # strict TypeScript + Vue templates (vue-tsc --noEmit)
npm run lint         # ESLint for Vue, strict TypeScript, and renderer DDD boundaries
npm test             # Node unit/integration tests and Vitest renderer tests
npm run test:e2e     # end-to-end tests in Electron, on demo data, with hidden windows
DEVAIM_E2E_HEADED=1 npm run test:e2e   # the same, with the windows shown
npm run format       # Prettier
npm run docs:images  # recaptures the help screenshots, in English and French
npm run dist         # builds the DMG in release/
npm run dist:linux   # builds the AppImage and the .deb in release/ (on Linux)
npm run wiki:build -- <wiki clone>  # writes the help pages as wiki pages
```

The end-to-end tests and the screenshots run the app against a demo repository, fake `gh` and `opencode` executables and a local fake of Trello, Confluence and Figma. They use a temporary home folder, so they never read your accounts or send data anywhere.

## Architecture

devaim is an Electron app in TypeScript, organized by domain.

```text
skills/                the built-in skills, shipped in the app; older releases still sync
                       some of these folders from GitHub: add folders, never rename or move them
src/
  shared/              code used by the main process and the window
    contract/          the typed IPC contract: one interface per call, event and payload
    i18n/              the translate function and the English and French JSON locales, keyed by area
  main/                the Electron main process
    <context>/         agents, confluence, design, git, issues, memories, migration,
                       notifications, projects, reviews, scheduling, settings, skills,
                       terminals, updates, and shared (the adapters every context uses)
      domain/          pure rules, no I/O
      application/     use cases and the ports they need
      infrastructure/  the adapters of the ports: files, keychain, pty
    integrations/      clients of the outside tools: gh, git, opencode, Trello, Confluence, Figma, Ollama
    interface/         maps each IPC call to its use case
    composition-root.ts
  preload/             exposes the contract to the window, generated from its method lists
  renderer/            the window, moving incrementally to Vue 3 (Composition API) with DDD (#133)
    main.ts            composition root: creates the Vue app, installs Router, Vue Query, Pinia and the texts
                       in the language of the app, and wires each context port to its adapter
    app/               App.vue, the shell layout, hash-history routes, and the global error handler
    <context>/         bounded contexts matching src/main (settings, projects, issues, agents, reviews, git,
                       confluence, design, terminals, scheduling, notifications, skills, memories, migration,
                       updates), and desktop: the browser, the language of the app and the platform
      index.ts         public API of the context: the only entry point other contexts import
      domain/          pure TypeScript rules and value objects (no Vue, Pinia, Vue Query or I/O)
      application/     ports.ts, queries.ts (the queries, the changes and the events of the context), Pinia setup stores,
                       and one use-*.ts composable per use case
      infrastructure/  the adapter of the port: the calls and the events of window.devaim the context uses
      ui/              *View.vue route/panel containers and presentational *.vue components
    shared/
      ui/              the design system: tokens.scss (type, space, radii, elevation, layers, focus ring,
                       targets, motion), themes.scss (the dark and light colors), base.scss (element
                       defaults), patterns.scss (the styles of the recurring patterns, one _*.scss partial
                       each), and the accessible Base* components drawn with them, exported from index.ts
      widgets/         third-party DOM wrappers (xterm, Milkdown) mounted/disposed via lifecycle hooks
      i18n/            useText() and <AppText>: the only Vue code that turns a text key into words,
                       in the window language; useLanguage(), formatRelativeTime() for dates and
                       formatFileSize() for sizes
```

- **One contract.** `src/shared/contract/devaim-api.ts` lists every call. The main process, the preload and the window all type-check against it, so a call cannot drift.
- **Wordings in JSON locales, behind one i18n brick.** Every wording sits in `src/shared/i18n/locales/en.json` and `fr.json` under a dotted key such as `settings.localModels.download`. The keys are typed from `en.json`, so a missing or misspelled key fails `tsc`, and English fills in a missing translation. The code passes keys, never text: only the brick, `src/shared/i18n/`, and a few building blocks turn them into text.
- **Errors the user can read.** A `UserFacingError` carries a translation key and its parameters across IPC, and the window shows it in the user's language.
- **Small files, one job each.** Each use case takes only the ports it needs, so tests pass fakes or real adapters on temporary folders.
- **Imports by alias.** An import that leaves its context uses an alias from `package.json`: `#shared/*` (the code both processes share), `#main/*`, `#renderer/*`, `#docs/*`, `#test-support/*` and `#e2e-support/*`. An import inside a context stays relative.
  - A context is a folder directly under `src/main`, `src/renderer` or `scripts`. `src/shared`, `src/preload`, `test/support` and `test/e2e/support` are one context each. The files at the root of `src/main` and `src/renderer` import downward with `./`.
  - Outside `src/shared`, the IPC contract is imported from its one entry point, `#shared/contract`. `#shared/contract/<file>` does not resolve.
  - From another context in `src/main`, import its `domain/` and `application/`. Only the composition root wires the `infrastructure/` folders of the contexts and `integrations/`. `#main/shared` is open to every context.
  - In `src/renderer`, migrated contexts import other contexts only through `<context>/index.ts`, dependencies point inward (`ui` → `application` → `domain`, with `infrastructure` implementing `application/ports.ts`), and only `src/renderer/main.ts` imports `infrastructure/`.
  - `eslint.config.js` (`eslint-plugin-boundaries`, `eslint-plugin-vue`, `typescript-eslint`) and `src/architecture.unit.test.ts` enforce these rules.

### Window architecture (Vue 3 + DDD)

The window is moving screen by screen to **Vue 3 (`<script setup lang="ts">`)** with compile-time templates and the runtime-only Vue build so the strict `script-src 'self'` Content Security Policy stays without `unsafe-eval`.

#### Where state lives

| State                              | Tool                                          | Examples                                                           |
| ---------------------------------- | --------------------------------------------- | ------------------------------------------------------------------ |
| Data owned by the main process     | TanStack Vue Query (`application/queries.ts`) | Projects, folders, settings, repositories, reviews, models         |
| Window state shared across screens | Pinia setup store (`defineStore('id', ...)`)  | Selected project/tab id, collapsed folders, open notification tray |
| State local to one component       | `ref` / `reactive` or `defineModel`           | Dialog form fields, hover, open menu                               |
| Navigation state                   | Vue Router (`createWebHashHistory()`)         | Active project, settings section, help page                        |

Pinia stores never duplicate server state: they hold IDs and UI state, expose `readonly` state plus getters and actions, and read main-process data through Vue Query.

#### Conventions

- **Single-file components**: `<script setup lang="ts">`, then `<template>`, then `<style scoped>` (`vue/block-order`), with typed `defineOptions` / `defineProps` / `defineEmits` / `defineSlots` first (`vue/define-macros-order`).
- **Naming**: multi-word `PascalCase` component names, `Base*` for `shared/ui`, `*View.vue` for route/panel containers, `use*` for single-use-case composables.
- **Component split**: presentational `*.vue` components receive props and emit events — they never import Pinia, Vue Query, `application/`, or ports. `*View.vue` containers wire composables to presentational components. Split components that exceed ~200 lines or do two jobs.
- **Side effects and errors**: only `infrastructure/` touches `window.devaim`; `connect<Context>()` in `application/queries.ts` writes the events of the main process to the cache through the port, until the app unmounts; every other subscription and timer cleans up in `onScopeDispose`; errors flow through `UserFacingError` into the global `app.config.errorHandler` and Vue Query error states without silent catches.
- **Wordings**: a template passes text keys, never words. `<AppText :text="text('the.key')" />` shows a text; it renders no element, so attributes go on its parent. For an attribute such as `aria-label`, call `const render = useText()` in the script and bind `:aria-label="render(text('the.key'))"` (not `renderText`: the architecture test reads that name as text rendering outside the brick). Data, such as a brand name, is `rawText('GitHub')`. A date or a size is drawn in the window language from `useLanguage()`: `formatRelativeTime(isoDate, language)` gives "2 hours ago" and `formatFileSize(bytes, language)` "206 MB", and the old window's `format.ts` calls the same functions. `vue/no-bare-strings-in-template` refuses letters in the content of a template, in its text attributes (`title`, `aria-label`, `placeholder`, `label`, `alt`…) and in the `text` of `<AppText>`. Symbols such as ✓ or → stay allowed.
- **No hand-built DOM**: no `document.createElement`, `innerHTML`, or `v-html` outside `src/renderer/shared/widgets/` (where third-party widgets like xterm and Milkdown live and sanitize Markdown with DOMPurify).
- **Styles and accessibility**: use design-token CSS variables inside `<style scoped>` (no global selectors outside `shared/ui`); every interactive element needs a semantic role and accessible name, verified with Testing Library queries by role and `axe-core`.

#### Design system (`shared/ui`)

A screen builds its recurring patterns from the `Base*` components of `src/renderer/shared/ui/index.ts`. Each takes its texts as keys, and is tested by role, with axe-core, and against the markup of the legacy builder it replaces.

| Need                                                                     | Component                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A button, with a variant (`primary`, `quiet`, `danger-quiet`) and a size | `BaseButton`: `isBusy` keeps it focused but unavailable while its action runs. `ariaLabel` gives a longer name in a list; it holds the label, words in the same order. `focus()` of its template ref, typed `ButtonHandle`, gives it the focus                                                                                                                 |
| An icon alone in a button                                                | `BaseIconButton`: its label is its name and its tooltip                                                                                                                                                                                                                                                                                                        |
| An action that reads as a link                                           | `BaseLinkButton`: a link with `href`, a button without                                                                                                                                                                                                                                                                                                         |
| An icon next to a text                                                   | `BaseIcon`, with its shapes in `icons.ts`                                                                                                                                                                                                                                                                                                                      |
| A short state or kind                                                    | `BasePill`, with a `tone`                                                                                                                                                                                                                                                                                                                                      |
| A choice that fills a field, as a pill                                   | `BasePillButton`, such as a model suggested under the field of Settings → Local models: its label shows in the font of code                                                                                                                                                                                                                                    |
| A message across a panel, and its actions                                | `BaseBanner`: `info` and `warning` are a status, `danger` an alert                                                                                                                                                                                                                                                                                             |
| A status line, shown or for screen readers only                          | `BaseStatusMessage`: `isSmall` gives it the size of a field hint, as under the forms of Settings; `isStrong` makes it the outcome a card is about, such as the result of an update check; `isError` gives it the color of errors, and keeps it a status; `announcement` says the same message again at each outcome                                            |
| A small detail under what it describes, not announced when it changes    | `BaseHint`, such as when an update check last ran                                                                                                                                                                                                                                                                                                              |
| An error in the user's words: a text or a thrown error                   | `BaseErrorMessage`                                                                                                                                                                                                                                                                                                                                             |
| A list or a panel with nothing yet                                       | `BaseEmptyState`                                                                                                                                                                                                                                                                                                                                               |
| Content loaded from the main process                                     | `BaseAsyncContent`, with the `isPending` and `error` of its query                                                                                                                                                                                                                                                                                              |
| A field: a label, its control, its error and its hint                    | `BaseField`, holding one `BaseTextInput`, `BaseTextarea` or `BaseSelect`: the control is named by the label, described by the error then the hint, and marked invalid while there is an error. The error is an alert; `isErrorPolite`, for a value checked as the user types, waits for a pause instead. `describedBy` on the control adds another description |
| A label and its control on one line                                      | `BaseInlineField`                                                                                                                                                                                                                                                                                                                                              |
| A control alone, such as a search field                                  | `BaseTextInput` or `BaseSelect`, with its own `label`. `focus()` of the template ref of a `BaseTextInput`, typed `TextInputHandle`, gives it the focus, such as the first field of a form as it shows                                                                                                                                                          |
| Options under group names, such as the models of each provider           | `BaseSelect` with `groups`, listed after its `options`, in a field or alone                                                                                                                                                                                                                                                                                    |
| A choice among a few options, under a legend                             | `BaseRadioGroup`: its model takes the type of the values of its options, such as a theme; `BaseFieldset` groups other controls                                                                                                                                                                                                                                 |
| A checkbox and its hint                                                  | `BaseCheckbox`                                                                                                                                                                                                                                                                                                                                                 |
| A list of options to check, each with its description                    | `BaseCheckboxList`: each checkbox is named by its label and described by its hint; the `after` slot draws what follows an option, such as a count. The model holds the values checked, in the order of the options                                                                                                                                             |
| A setting that turns on or off at once                                   | `BaseSwitch`, in its card: the hint describes the switch, and does not name it. `isWarning` turns the card into the warning box. `isAlone` draws the switch alone, named by its label, such as in the header of a card; `focus()` of its template ref, typed `SwitchHandle`, gives it the focus                                                                |
| The buttons that end a form                                              | `BaseFormActions`                                                                                                                                                                                                                                                                                                                                              |
| The header of a view: its title, its description and its actions         | `BaseViewHeader`: the title is the main heading of the window; `titleId` names the view by it                                                                                                                                                                                                                                                                  |
| A box of related content, with a title, a count and actions              | `BaseCard`: the `title` slot holds a title with more than words, such as a pill; `label` names a card that has no title                                                                                                                                                                                                                                        |
| The bar on top of a panel: its title and its actions                     | `BaseToolbar`; `titleId` names the panel by its title                                                                                                                                                                                                                                                                                                          |
| The header of a section: its title and its actions                       | `BaseSectionHeader`: the title is the second-level heading of the section, and the actions go in its slot                                                                                                                                                                                                                                                      |
| The header of a part of a section, or of a card                          | `BaseSubsectionHeader`: the title is a third-level heading, with a count, and the actions go in its slot, as for the memory open in Settings → Memories. A class, such as `mono` for a file name, goes on the header, whose title takes its font. `BaseCard` draws its header with it                                                                          |
| Panels under tabs                                                        | `BaseTabs`: `v-model` holds the tab, and an unknown id selects the first. Each tab shows the slot of its id, created when first selected and kept with its state; the root of a panel fills the tab. The arrow keys, Home and End move between the tabs. `show` reports each time a tab shows, and whether the keyboard kept the focus on it                   |
| Two panes and a divider between them                                     | `BaseSplitPanes`: `v-model` holds the share of the first pane, shown between 25 % and 75 %, and at 50 % when it is not a number. `resized` reports it once a move ends, for the screen to keep it                                                                                                                                                              |
| A view split into sections, such as Settings or Help                     | `BaseSectionedLayout`: its `header` slot, and the section that `v-model` holds; an unknown id selects the first. Each section shows the slot of its id, created when first chosen and kept with its state. `show` reports each time a section shows. `isContentFocusable` makes the content a region the keyboard can scroll                                   |
| A modal dialog: its title, its content and its buttons                   | `BaseDialog`, bound with `v-model:open`: its content is created afresh each time it opens, and its title names it. `isForm` makes the content a form that reports `submit`; `isBusy` keeps it open on Escape while the form is sent. When it closes, it gives the focus back to the element that opened it, then reports `closed`                              |
| A button that opens the menu of a row's actions                          | `BaseMenu`: its label names the button; `select` reports the id of the action chosen, once the focus is back on the button. The arrow keys, Home and End move between the actions; Escape, Tab or a pointer pressed outside close the menu. It does not open from inside a `BaseDialog`                                                                        |

- The components draw the classes of `patterns.scss`, which the screens not moved to Vue yet share, so a screen keeps its look when it moves. A new pattern adds its partial to `patterns.scss`, written with the tokens.
- A screen that needs a variant a component lacks adds it to the component, with its tests, rather than rebuilding the pattern.
- The live regions stay in the page while they have nothing to say, so a screen reader announces the next message: `BaseBanner` keeps an empty region that takes no room, `BaseStatusMessage` stays empty, and `BaseErrorMessage` stays hidden. Keep them mounted, and pass `null`. To say an error again in the same words, such as a second import that fails, give `BaseErrorMessage` a `key` that changes at each failure: it is drawn afresh, and a screen reader says it again. A status line is not drawn afresh, which would make it a new live region: to say it again in the same words, such as a second "Saved.", give `BaseStatusMessage` an `announcement` that changes at each outcome, and it writes its message again.
- Lint refuses, in every Vue file outside `shared/ui` (`shared/widgets` included), what these components already do: `<svg>`, `<input>`, `<select>`, `<textarea>`, `<fieldset>`, `<legend>` and `<dialog>`, `role="status"`, `"alert"`, `"switch"`, `"checkbox"`, `"radio"`, `"radiogroup"`, `"textbox"`, `"tablist"`, `"tab"`, `"tabpanel"`, `"dialog"`, `"alertdialog"`, or a menu role (a role written with `:role` too), and the classes of the patterns (`button` and its variants, `icon-button`, `link-button`, `icon`, `pill`, `pill-button`, the banners, `empty-state`, `form-error`, the fields and their controls, the radio and checkbox options, `switch`, `form-actions`, those of the layouts: the cards, the toolbars, the view headers, the tabs, the split panes and the sectioned views, and those of the dialogs, the menus and the row menu button). `connector-text`, `connector-name` and `mono` stay open: the screens set the text of their rows and code with them. Every `<button>` states its `type`. An import of `shared/ui` goes through its `index.ts`.

#### Widgets (`shared/widgets`)

A screen shows a terminal or Markdown with the components of `src/renderer/shared/widgets/index.ts`, the only Vue code that touches xterm, Milkdown, marked and DOMPurify; the legacy panels share their setup until their screens move. Each creates its widget when it mounts and disposes of it when it unmounts. A screen calls what a widget exposes through a template ref typed with its handle, such as `useTemplateRef<TerminalViewHandle>('terminal')`.

| Need                                                                 | Component                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The terminal of a program that runs in a session of the main process | `TerminalView`: `write()` and `reset()` show what the program prints, and `focus()` gives it the focus; `input` reports what the user types, and `resize` its columns and rows, which `readSize()` gives before a session starts. It draws itself once it has a size, so it waits in a hidden tab. Ctrl+Tab and Ctrl+Shift+Tab leave it. While `status` holds a message, a bar shows it with a Restart button that reports `restart`, and a screen reader hears it from a live region. When the bar hides while it holds the focus, the terminal takes it |
| Markdown to read                                                     | `MarkdownView`: sanitised by DOMPurify, its tables in a box that scrolls sideways. `headingOffset` moves its headings under those of the screen, and `resolveImageUrl` gives the address of each image, read when the Markdown is drawn. It never follows a link: `openLink` reports a web link, for the screen to open in the browser                                                                                                                                                                                                                    |
| Markdown to edit                                                     | `MarkdownEditor`, bound with `v-model` to the Markdown, its text box named by `label`. It reports the changes of the user, never Milkdown's rewrite of the Markdown it is given, and shows a new model from outside. `flush()` reports a change at once, as before a save; it flushes before it goes. `ready` reports it drawn                                                                                                                                                                                                                            |

- A screen that runs a program of the window, such as a sign-in, shows it under its content with `InlineTerminalView` from `terminals/index.ts`, hidden until the screen calls `run(kind, steps)` through its `InlineTerminalHandle`. It starts the session of the main process once its terminal is drawn, at its size, and gives the terminal the focus. It shows the output of its own launch only, stops the program of another kind before it runs one, in a terminal of its own, and reports each end of a program with `exit`, such as for the screen to read again what a sign-in changed (`terminals/application/use-terminal-session.ts`). The terminals context imports no other context, so that a screen of any context can show a terminal; starting the terminal of an agent or of a review, which marks agents data stale, is `startTerminal()` of `agents/index.ts`.
- The widgets draw the classes of `widgets.scss`, which the screens not moved to Vue yet share, so a screen keeps its look when it moves.
- Lint refuses, in the code it checks outside `shared/widgets` (not the legacy files), an import of xterm, Milkdown, CodeMirror, marked or DOMPurify, and, in a Vue file, the classes of the widgets. An import of `shared/widgets` goes through its `index.ts`.
- happy-dom cannot run DOMPurify faithfully: its walk stops at the first node it removes. `test/e2e/markdown.e2e.test.ts` checks the sanitising in Chromium.

#### Data from the main process (`ports.ts`, adapters, `queries.ts`)

Each context reaches the main process through one port, and keeps what it reads in the one Vue Query cache of the window, which the screens not moved to Vue yet read too.

| Piece       | Where                                   | What it holds                                                                                                                                                                                                                                                                                                                                     |
| ----------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Port        | `<context>/application/ports.ts`        | The calls and events of the contract the context uses, under their names in the contract: `<CONTEXT>_METHODS`, the gateway `Pick<DevaimApi, …>` and its `InjectionKey`                                                                                                                                                                            |
| Adapter     | `<context>/infrastructure/*-gateway.ts` | `pickDevaimMethods(window.devaim, <CONTEXT>_METHODS)`: each call and event goes to the same method of `window.devaim`, with all its arguments. The only code that touches `window.devaim`, whose type the preload declares. The desktop adapter also copies the language of the app and the platform, which the preload sets once                 |
| Queries     | `<context>/application/queries.ts`      | The `queryOptions` of each read, the `read…()` functions of the old window, a function for each change that writes what the call returns and marks stale what else it changes, and `connect<Context>()` where the context needs it: it writes the data of each event to its key, or marks stale the data that the data of another context decides |
| Composition | `src/renderer/main.ts`                  | Creates the gateways and the `QueryClient`, provides each gateway, runs each `connect<Context>()` until the app unmounts, and returns them as `data`, `{ queryClient, ...gateways }`: the old window reads it through `windowData()`                                                                                                              |
| Cache       | `src/renderer/shared/cache/`            | What the queries of every context share to keep the cache by these rules: `write()`, `markStale()`, `runChange()`, `watchData()`, `watchEachData()` and `isSame()`. Only the application layer of a context imports it, through its `index.ts`, and it imports only packages and `src/shared/` outside the contract                               |

- What the main process keeps and announces (the settings, the projects, the folders and the project types) is seeded by `loadApp` when the window starts. It never goes stale and is never collected: only its events and the results of its changes update it, and a change that fails after it may have changed it marks it stale.
- Any other read is made again each time it is asked for. The old window reads with the `read…()` functions, such as `readMcpServers()` or `readVertexStatus()`: each call reaches the main process at the moment it always has, even while an earlier read of the same data is running, and writes what it reads. Nothing is read again on focus or on reconnect, a failed read is not tried again, and no read waits for the computer to be online: the main process answers without the network.
- An event that carries the whole data writes it to its key. A change writes what it returns, and marks stale the other data it changes, such as the MCP servers after one is deleted, so that a screen showing that data reads it again. A save of the settings that changes what the accounts show, a token, or a setting of Trello or Confluence that differs from the one it replaces, marks the accounts stale. A change that the main process answers it did not make (the user did not confirm, the draft has a problem) leaves the cache as it was; logging out of a provider and disconnecting the Claude plan answer the same data either way, so they always write and mark, and starting the terminal of an agent or running a scheduled task, which may or may not create an OpenCode session and list the models again, always marks the history and the models. A change that fails marks stale all it would have written or marked, as the main process can fail after changing part of it (`runChange()`). When the data a change marks belongs to another context, that context gives the function that marks it, such as `markSettingsStale()`, `markSessionHistoryStale()`, `markModelsStale()` or `markDevaimFilesStale()`, which a Confluence sync calls for the pages it copies again, `markReviewsStale()`, which each change of the core skills calls for the reviews of every project, or `markConnectorsStale()` and `markMemoriesStale()`, which an import calls for the items it imports. Once an import ends, the settings it changes are read again rather than marked (`refreshSettings()`), or marked when that read fails: the old screens read them from the cache, where a mark reads nothing while no screen watches them. An import that fails only marks them, as the old section read nothing either: Settings → Language and agents and Settings → Memories, which show the settings an import changes, follow the cache in Vue, so they read them again (#183).
- An event that carries one item of a list, such as a task or a notification, writes it into the list when a screen read it, as the main process does. An event that only says data changed, such as `coreSkillsSynced`, marks it stale. `taskUpdated` tells what changed by the last run of its task, compared with the tasks read, or as if it changed when they were not: a run that starts, whether the window or the schedule started it, marks stale the log of the task, the history and the models, as the main process may list the models again before it starts an OpenCode session; a run that ends after it started marks the log and the history; a run that fails before it starts marks the log and the models; a missed run marks the log; a last run unchanged, such as a run scheduled or an effort dropped, marks nothing.
- Data that the main process can no longer read once a change deletes it, such as the log of a deleted task, is forgotten rather than marked: a screen showing it keeps what it last read.
- Data that the data of another context decides is marked stale when that data changes, whether a change, an event or a read brought it: `connectAgents()`, `connectReviews()`, `connectGit()`, `connectConfluence()`, `connectDesign()`, `connectSkills()` and `connectMigration()` compare the fields of the settings, the accounts and the projects that the main process reads for each of their data, so changing the theme marks nothing. It marks without waiting: a change of another context resolves before a screen reads the data again.
  - A key that holds one data, such as the settings, is compared from its first data on (`watchData()`): `loadApp` seeds it, so its first data marks nothing.
  - A family of keys, such as each file of the `.devaim` folder of each project, which the review publication, the copy of the Confluence pages and the Figma links depend on, is compared key by key (`watchEachData()`), with a function that finds only the keys the data depends on, built on `findDevaimFile()` or `findConfluenceTree()`, so that the watcher keeps no other data. The first data of a key marks too: it often comes from an event saying the file changed. Data written again unchanged marks nothing.
- A call that the main process answers once, such as the status of a sign-in, which it forgets once the sign-in is over, is a change, not a query.
- A call that returns nothing to keep, such as starting a sign-in, cancelling a download, downloading an update or opening a link in the browser, goes to the gateway itself, and so do the language of the app and the platform, which the desktop gateway gives. A stream, such as the output of a terminal or the progress of a download, stays a subscription of the port, not data. `DIRECT_GATEWAY_CALLS` in `src/architecture.unit.test.ts` lists what the old window calls on a gateway itself: every other read or change goes through the queries of its context. The old window names the window data only `data`, never names its type nor that of a gateway, reads the cache itself only with `getQueryData()`, and never imports `shared/cache`.
- A query or a change takes the gateway, or `{ queryClient, <gateway> }`, first, as the use cases of the main process take their dependencies.
- `test/support/fake-devaim.ts` builds a fake `window.devaim` from the contract: `queries.ts` is tested with it and a real `QueryClient`, and `main.unit.test.ts` checks that every gateway passes every call and event on. `recordMarksOutside()` (`test/support/marks.ts`) catches a mark on a key the test did not seed, such as a key of another context.
- The window reaches the preload through the ports only. Outside the adapters and `main.ts`, `src/architecture.unit.test.ts` reads the syntax tree of each file and refuses any code that names `devaim` (`window.devaim`, `{ devaim } = window`, the key `'devaim'`), but for the text of an element of the old window, and any JavaScript file, which it would not read; the old window takes nothing from `main.ts` but `createRendererApp` in `index.ts` and the type `WindowData` in `window-data.ts`. The old window reads the language of the app and the platform from the desktop gateway once its window data is connected, and `app-shell.unit.test.ts` checks that it loads before.

#### Islands: a Vue screen inside the old window

Until the shell moves to Vue, at the end of Step 4, a screen moved to Vue shows inside the old window as an **island**: the Vue app draws it with `<Teleport>` into an element the old window gives it. The old window and the Vue screens live side by side, and the old one shrinks one screen per PR, as in the [Strangler Fig](https://martinfowler.com/bliki/StranglerFigApplication.html) pattern: new code grows inside the legacy one through seams, and the code that lets them live together goes once the legacy one is gone.

![The old window hosts the shell and most screens; the Vue app draws the screens already moved as islands inside it; both read through the same ports; the preload and the main process are unchanged](docs/architecture/strangler-fig.svg)

The name comes from the [islands architecture](https://jasonformat.com/islands-architecture/), where a page rendered on the server holds regions that the browser turns into small independent apps. Here, there is no server rendering and nothing to hydrate, and the islands are not independent: they are part of the one Vue app, so each gets the gateways, the cache, Pinia, the router, the texts and the error handler that any screen of the app gets.

| Piece          | Where                                                                       | What it does                                                                                                                                                                                                                                                         |
| -------------- | --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The islands    | `src/renderer/app/islands.ts`                                               | `createIslands()` keeps the islands mounted; `mount(host, component, props)` returns `update(props)` and `unmount()`. The props are those the component declares (`IslandProps<Component>`), but not the key, the ref or the hooks of a vnode                        |
| Composition    | `src/renderer/main.ts`, `src/renderer/app/App.vue`                          | `createRendererApp()` creates and provides the islands, and returns them. `App.vue` draws each into its host                                                                                                                                                         |
| The old window | `src/renderer/shared/window-data.ts`, `src/renderer/shared/island-panel.ts` | `index.ts` connects the islands as it connects the window data. The old window mounts a screen with `mountIsland()`, or makes a panel of a sectioned view with `createIslandPanel()`, which mounts the screen into the element of the panel until it is disposed     |
| Tests          | `test/support/screen-app.ts`                                                | `createScreenApp()` mounts the app on a fake `window.devaim` and a real cache; seed the cache through `app.data`, then `mountScreen()` mounts a screen as an island, as the old window shows it, and `mountComposable()` calls a composable in one, to test it alone |

- The old window takes the screen from the `index.ts` at the root of its context, such as `AppearanceView` from `settings/index.ts`, whatever file it goes through: no file it loads, near or far, is a `.vue` file, another file of a context, such as a barrel of its `ui/` folder, or the `index.ts` of `shared/ui`, `shared/widgets` or `shared/i18n`, whose components are not screens. An `import type` loads nothing, so it counts for none of this.
- A file that the screens not moved yet share with the Vue code, such as the setup of a widget in `shared/widgets/`, loads no `.vue` file until those screens move: the old window would load it with them.
- Only `main.ts` creates a Vue app: no other code of the window takes from `vue` or `@vue/` packages what makes an app or mounts a component outside one (`createApp`, a renderer, `render`, `hydrate`, a custom element), nor the whole package under a namespace, through `import()` or with `export *`; a type does not count. A screen or a widget never mounts a component as an app of its own, even inside a third-party view such as a node view of Milkdown: it teleports it. The shared code and the preload import nothing of the window and no Vue package, so they pass none on to it; the app loads code from `src/` and the packages only, takes the help from `docs/` as Markdown, and loads no test package. `src/architecture.unit.test.ts` checks these rules, which ESLint cannot check in the old window.
- An island draws on the next tick of Vue: the old window does not reach into it right after mounting it.
- The host is an element of the old window, a `div` with no style for a panel, as `BaseSectionedLayout` puts each section in a `div`. The screen keeps the markup of the old one inside it, so the styles of the old window still apply.
- The old sectioned view keeps each section once created, and never disposes of it, as `BaseSectionedLayout` will: an island panel stays mounted while it is hidden, and so do its queries. A change that marks their data stale reads it again, even while the screen is hidden, except data that its screen reads again each time it is shown (below).
- A Vue screen follows the cache: it shows at once the data the main process sends while it is on screen, where the old screen read it again only when shown.
- Data that changes without telling devaim, such as the OpenCode sessions of Settings → History, what Claude Code holds for Settings → Import, the accounts of Settings → Accounts, the memories that the agents write, of Settings → Memories, or Ollama and the models on this computer, of Settings → Local models, is read again each time its screen is shown, as the old screen did: the old window passes `createIslandPanel(View, props, { onShow })`, and onShow marks the data stale, so the screen reads it again and shows the answer or the error (`readSessionHistoryAgain()`, `readImportScanAgain()`, `readAccountsAgain()`, `readMemoriesAgain()`, `readOllamaStatusAgain()`). A memory opened is read each time it opens, into the text the user edits, which nothing outside replaces (`readMemoryToEdit()`). While it reads, the screen keeps what it shows, and the fields keep what the user typed. Settings → About reads the state of the updates again on each show too, though each check writes the state it ends with, so that "Checked 2 hours ago" counts from the show (`readUpdateStateAgain()`). On the first show, onShow runs before the island draws: it marks nothing yet, and the screen reads the data once as it mounts. `BaseSectionedLayout` emits `show` for the same use. A change of another context marks such data stale without reading it (`markSessionHistoryStale()`, and `markMemoriesStale()`, which an import calls): the change waits for no read, even while the screen stays mounted, hidden, and the screen reads the data when next shown. The exceptions, until the settings frame moves: the watchers of `connectAgents()` read the history again, without waiting, when the repository or the projects that name the sessions change, and the watcher of `connectMigration()` scans Claude Code again when the repositories change.
- A Vue screen tells the old window what it changed only where an old screen does not follow the cache, through an event the old window listens to with the props of the island: Settings → Local models emits `modelsChange` once a download is done, a model deleted or the Ollama switch saved, and the settings view has the screens of the old window that list the models apart from the cache (the model pickers of the new-project dialog, the workspace and the task dialog, and the scheduled tasks, which warn when the model of a task is turned off or missing) list them again with `fetchModels({ refresh: true })`, as the old section did. The event goes when those screens move to Vue.
- A screen of the shell moved before the shell goes in the context of its data, and the old window takes it from the `index.ts` of that context: the notification center in `notifications/`, the project sidebar in `projects/`, and the help in a `help/` context, which, like `desktop/`, has no counterpart in the main process. Once the shell moves, `app/` holds only `App.vue`, the layout and the routes.
- When the shell moves, each island becomes a plain child of a Vue screen, and the islands, `mountIsland()` and `createIslandPanel()` go.

#### How to add a screen

1. **Domain (`src/renderer/<context>/domain/`)**: put pure view rules (sorting, filtering, validation, formatting, state transitions) in plain TypeScript with colocated `*.unit.test.ts` tests.
2. **Application (`src/renderer/<context>/application/`)**: define the gateway in `ports.ts` as the calls and events of the contract the context needs (with a typed `InjectionKey`), declare the queries, the changes and the events of the context in `queries.ts` (see above), add a Pinia setup store if cross-screen UI state is needed, and write one `use-*.ts` composable per use case returning `readonly` refs and commands, tested against a fake port. A composable injects the gateway, reads with `useQuery(xQuery(gateway))`, and changes with `useMutation()` around the change function of `queries.ts`, whose `variables`, `isPending` and `error` tell the screen how the last change goes: when the user changes the same data again before the main process answers, the screen follows the last change only. What must outlive the next change is kept by the composable, apart from the mutation, which forgets it as soon as the next change starts: what the last import did stays on screen while the next import waits for its confirmation. An error that a later event ends tells the writes of the cache from its reads: a failed update check shows until the next check, the window's or the main process's, writes the state it ends with, while the read the failed check makes, or a show makes, ends nothing (`updates/application/use-updates.ts`). A setting saved as soon as the user changes it, such as the theme or a switch of Settings, takes `useSetting(key)` from `settings/application/use-setting.ts`, which holds these rules: the value shows the change while it is saved, goes back to the saved value with the error when the save fails, and follows the last change only. A form of settings saved with a button, such as Settings → Language and agents, takes `useSettingsForm(rules)` from `settings/application/use-settings-form.ts`: its rules read the fields from the settings, turn them into the changes a save sends, and compare each field with what a save sent. Each field shows the cache, live, until the user changes it: the field then keeps the user's choice until a save succeeds. A save sends the values the form shows, and the fields whose change it sent, by value, follow the cache again, so a form left open never saves back, in a field the user did not change, a value that another screen or the main process changed, such as an import from Claude Code. `onSaved` runs once a save succeeds, such as to reload the window in a new language of the app (`agents/application/use-language-and-agents.ts`).
3. **Infrastructure (`src/renderer/<context>/infrastructure/`)**: write the adapter of the port with `pickDevaimMethods`, and wire it in `src/renderer/main.ts`: add it to `createGateways()`, `provide()` it, and connect its events.
4. **UI (`src/renderer/<context>/ui/`)**: build presentational `*.vue` components on `shared/ui` primitives, wire them in a `*View.vue` container, and export the screen's public surface from `<context>/index.ts`. A screen goes in the context of its data. One that shows the data of several contexts goes in the context that already reads the others, as contexts import each other one way only: Settings → Language and agents, which saves settings and lists the models, is in `agents/`, which reads the settings. Settings → About, which shows the updates and the switch of their automatic check, is in `updates/`, which takes `useSetting()` from `settings/`, as the updates of the main process read the settings; Settings → Memories, with the switch that shares the memories with the agents, is in `memories/` the same way. Settings → Local models, on Ollama, its downloads and its switch, is in `agents/`, with the switch of a model provider (`useProviderSwitch()` and `ProviderSwitch`), which Settings → Model providers takes when it moves. Settings → Accounts, on the accounts and the settings of Figma, Trello and Confluence, is in `settings/`, and shows the sign-ins in the terminal of `terminals/`, which imports no other context. A control that shows the data of a context belongs to that context: the model picker is `agents/ui/ModelPicker.vue`, which follows the rules of `agents/domain/model-choices.ts`, as the old picker of the dialogs does until they move.
5. **Routing and tests**: register the route in `src/renderer/app/router.ts`, or, while the shell is the old window, mount the view as an island where the old screen was (see above). Write Vitest + `@testing-library/vue` tests querying by role and accessible name plus `axe-core` checks, and run `npm run typecheck`, `npm run lint`, `npm test`, and `npm run test:e2e`.

### Wordings

To add a wording:

1. Name its key after where it shows, `<area>.<subArea>.<name>`, such as `settings.localModels.download`. A wording shown in three or more places goes to `common.`. The last segment says what the text is for (`title`, `…Hint`, `…Label`, `…Confirm`), not the sentence.
2. Add the key to both `en.json` and `fr.json`, in sorted order. A unit test checks that both files have the same keys, sorted.
3. Keep the same `{placeholders}` in both texts. The test checks them too.
4. In French, put a no-break space (U+00A0, written `\u00a0`) before `?`, `!`, `:` and `%`, and inside `« »`. The test checks it.
5. Pass `text('the.key', params)` to the building blocks of the window (`h()`, `buildButton()`, `setText()`…, and `<AppText>` or `useText()` in a Vue component), return it from the main process and the domain, or throw `UserFacingError('the.key', params)`. Never turn it into a string: the building blocks render it in the user's language. A param can be a text too, such as a translated label in a sentence.
6. Text that comes from data, such as an issue title, a model name, a path or a brand name, is a plain string or `rawText(value)`, so it is never looked up as a key. `joinTexts(items, separator)` joins texts and data into one text.
7. Only the brick renders a text, through the building blocks listed in `src/architecture.unit.test.ts`: `render-text.ts`, `dom.ts`, `filter-by-query.ts`, the Markdown editor and `shared/i18n/` (for the Vue components) in the window, the desktop notifier, the confirmation dialog and the run logs in the main process. The prompts for the model are in English, through `renderEnglish()`. The test fails on a `t()` call, on a locale file read outside the brick, and on any other file that renders a text.

### Tests

| Kind        | Where                                         | Runs                                                                        |
| ----------- | --------------------------------------------- | --------------------------------------------------------------------------- |
| Unit (main) | `*.unit.test.ts` outside `src/renderer/`      | `node --test`: domain & architecture rules, using `test/support` generators |
| Unit (UI)   | `src/renderer/**/*.unit.test.ts`              | Vitest (`happy-dom`), `@testing-library/vue`, `@pinia/testing`, `axe-core`  |
| Integration | `*.integration.test.ts`, next to the use case | Use cases with real git, files and HTTP clients, on fake services           |
| End to end  | `test/e2e/*.e2e.test.ts`                      | The real app through Playwright, in development or packaged mode            |

Tests follow Arrange, Act, Assert, with a blank line between the sections. Cases that differ only by their data use `itParam`. Test data comes from the `generate…` functions in `test/support/generators/`.

## Git flow

`main` only changes through a pull request, merged with a squash.

- `npm install` copies a `pre-push` hook into the clone that refuses a push to `main`, on every branch and worktree. `--no-verify` skips it.
- The **Main guard** workflow opens an issue when a commit pushed to `main` is not the squash commit GitHub made for a pull request merged into `main`, or when `main` is force-pushed. Merges done by the Automerge workflow do not start it.
- On GitHub Pro, block every change to `main` that skips a pull request with the ruleset in `.github/rulesets/main.json`: `gh api repos/JaysonGalante/devaim/rulesets --method POST --input .github/rulesets/main.json`. It asks for a pull request with no approval, so the automerge keeps working.

## Releases

Every two days, the **Release** workflow checks the **Unreleased** section of `CHANGELOG.md`. When it has entries, it moves them under the next version (minor when something is added, patch for fixes only), bumps `package.json`, and opens or updates the `main-release` pull request with the `automerge` label, with the `SKILLS_SYNC_TOKEN` secret so that CI runs on it. A major version is bumped by hand.

Once the Automerge workflow merges it, it starts **Publish release**. That workflow builds the macOS and Linux installers, runs the project tests against the packaged Linux app, and publishes the GitHub release, tagged `v<version>`, with the changelog entries as notes. If a release pull request merged without a release, the next **Release** run starts **Publish release** again.

- Run **Release** by hand from the Actions tab to release now, or with **dry_run** to see the next version and its notes.
- **Publish release** run by hand keeps **dry_run** on by default: it builds the installers of `main` and keeps them on the run. With **dry_run** off, it publishes the version of `main`, and rebuilds a version already tagged from its tag.

## Skills of devaim

`skills/` holds the eight built-in skills, one folder each, and the app ships them in `app.asar.unpacked/skills/`, where an agent can read them.

- The three fundamentals and `fresh-review` come with devaim: it reads them from the copy it ships, and they change when the app updates. devaim no longer syncs them from GitHub.
- At each start, devaim copies every shipped skill to `shipped-skills/` in its user data folder, and briefs and reviews name that copy: the path inside the app changes at each launch of the AppImage, or of a macOS app run from where it was downloaded.
- `investigate-bug`, `functional-review`, `accessibility-check` and `ui-regression-hunt` come from the project's repository, `.claude/skills/<name>`, when it holds them. Otherwise devaim uses the copy it ships, a generic version written for any repository.
- When a skill improves in another repository, a backlog issue says what to bring into the copy of devaim.
- `src/main/skills/domain/bundled-skills.unit.test.ts` checks every skill of `skills/`: the [Agent Skills](https://agentskills.io/specification) format that OpenCode, Claude Code and other agents read, no internal name, no text that only one agent understands (an MCP tool name, a slash command), every file named in `SKILL.md`, and a word budget. A shipped skill names what it needs, such as "the browser tool that you have", says what to do without it, and leaves where to write its report to the brief or the review prompt of devaim.

The history of this repository holds copies of skills from private company repositories: `skills/mirrored/`, removed since, and `skills/fresh-review`, which was adapted from one of them. To go public, publish a new repository from a history without them (`git filter-repo --path skills/mirrored --path skills/fresh-review --invert-paths`), after replacing `skills/fresh-review/` with a public rewrite.

## Security

- Tokens are encrypted with the system keychain (the macOS keychain, or GNOME Keyring or KWallet on Linux) and never written in plain text.
- The agents never post on GitHub, Trello or Confluence by themselves. A Confluence push and the publishing of a functional review on GitHub always ask for your confirmation.
- `npm audit --omit=dev` is clean. The remaining advisories are in the build tools (`tar`, `glob`, `minimatch` under electron-builder). They only matter when those tools extract untrusted archives, and they do not ship with the app.

## License

Private for now. All rights reserved.
