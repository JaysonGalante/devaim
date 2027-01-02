<p align="center"><img src="build/icon.png" width="112" alt=""></p>

<h1 align="center">devaim</h1>

<p align="center"><strong>Every ticket, right on target.</strong><br>An open-source desktop workspace that turns GitHub issues and Trello cards into isolated git worktrees with their own AI coding agent.</p>

<p align="center">
  <a href="../../releases/latest"><strong>Download latest release</strong></a> ·
  <a href="https://jaysongalante.github.io/devaim/">Docs &amp; user guide</a> ·
  <a href="LICENSE">MIT license</a> ·
  macOS &amp; Linux · 100% local · Built on OpenCode
</p>

![Feature workspace in devaim: compressed file tree, syntax-highlighted diff with inline review comments on the left, and the agent with live progress steps on the right](docs/images/changes-review.png)

## Why devaim

Running several coding agents in terminals gets messy at review time. devaim wraps OpenCode in a local desktop workspace built for parallel work.

- **One ticket, one worktree, one agent.** Each project gets its own git worktree and agent session, so parallel agents never edit the same files.
- **One Overview for every project.** See which projects wait for you, which have failing CI, and which are ready to merge.
- **Inline diff comments that update the whole PR stack.** Comment on lines in **Changes** and send them back to the agent. Stacked pull requests update in order.
- **Local app, your own models.** devaim runs on your machine with no cloud backend. Connect Vertex AI, Claude Code (via OpenCode), ChatGPT, GitHub Copilot, OpenRouter, or local Ollama.

## Overview

![Overview screen showing parallel projects grouped under Needs your attention and Ready / In review, with nested sidebar folders](docs/images/overview.png)

## Structured workflows

![Bug investigation in devaim: confidence score, root cause, possible fixes with effort and risk, and the live agent](docs/help/images/en/bug-dashboard.png)

| Project                | What you get                                                                                                            |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Bug investigation      | A confidence score, the root cause, possible fixes with effort and risk, an editable Markdown report, and connectors.   |
| DRI project            | A feature summary, specs status, open questions, two-way Confluence page sync, and embedded Figma mockups.              |
| Feature implementation | A "grill me" decision round, stacked pull request tracking, inline diff review, and four built-in reviews.              |
| Free project           | Any work from an issue, a Trello card, or a title. The agent asks what you want, then tracks changes and pull requests. |

Around the projects:

- **Overview**: live status of every project, grouped by what needs your attention, what runs, and what is ready.
- **Changes and Git tree**: path-compressed file tree, Viewed progress, file stepper, inline review comments, and stacked PR tracking.
- **Nested folders**: organize projects into collapsible folders with drag and drop.
- **Per-project agent settings**: model, effort, and auto mode for each workspace.
- **Scheduled tasks**: recurring agent prompts, such as a Monday release check.
- **Settings and providers**: accounts, model providers, local Ollama models, MCP connectors, browser control, memories, history, and Claude Code import.
- **English and French**: both the interface and the agents speak English or French.
- **In-app help**: walkthroughs inside the app and in [docs/help](docs/help), in English and French.

## Install

Download an installer from the [latest release](../../releases/latest):

| Platform              | Package                            | Notes                                                         |
| --------------------- | ---------------------------------- | ------------------------------------------------------------- |
| macOS (Apple silicon) | `devaim-<version>-arm64.dmg`       | Drag **devaim** to **Applications**.                          |
| Ubuntu 24.04 (x64)    | `devaim_<version>_amd64.deb`       | Install with `sudo apt install ./devaim_<version>_amd64.deb`. |
| Linux (x64)           | `devaim-<version>-x86_64.AppImage` | Start with `--no-sandbox` on Ubuntu 24.04.                    |

You also need `git`, the GitHub CLI (`gh auth login`), and a model provider. The [getting started](docs/help/en/getting-started.md) guide walks through the setup.

<details>
<summary>macOS first launch and keychain notes</summary>

Apple does not notarize devaim yet. On the first launch, macOS says it cannot verify the app:

1. Click **Done**.
2. Open **System Settings → Privacy & Security**, scroll to **Security**, and click **Open Anyway** next to devaim.
3. Click **Open Anyway** again and enter your password. The button stays visible for about an hour.

After an update, macOS may ask to read saved tokens in **devaim Safe Storage**. Click **Always Allow**.

On v0.2.0 and older, macOS can say devaim **is damaged and can't be opened**. Close the alert and run this command in Terminal to clear the download flag on devaim only:

```sh
xattr -dr com.apple.quarantine /Applications/devaim.app
```

</details>

<details>
<summary>Linux keyring and AppImage notes</summary>

devaim stores tokens in the system keyring. Make sure GNOME Keyring or KWallet is installed and unlocked.

Ubuntu 24.04 blocks the AppImage sandbox by default. Prefer the `.deb` package, or launch the AppImage with `--no-sandbox`.

</details>

## Develop

Requires Node 26. The DMG builds on macOS, and the Linux installers build on Linux.

```sh
npm install      # installs dependencies, makes the node-pty helper executable, and installs the git hook
npm run dev      # runs the app with hot reload
npm run build    # builds the main process, preload, and window into out/
npm test         # runs unit, integration, and docs tests
```

<details>
<summary>All development, docs, and packaging commands</summary>

```sh
npm start                               # builds the production bundle, then opens the app
npm run typecheck                       # strict TypeScript + Vue templates (vue-tsc --noEmit)
npm run lint                            # ESLint on the window: Vue, TypeScript, and context boundaries
npm run test:e2e                        # end-to-end tests in Electron on demo data, with hidden windows
DEVAIM_E2E_HEADED=1 npm run test:e2e    # same end-to-end tests with visible windows
npm run format                          # Prettier
npm run docs:images                     # recaptures the help screenshots, in English and French
npm run build:icon                      # rebuilds the PNG package icons after a logo change
npm run dist                            # builds the macOS DMG in release/
npm run dist:linux                      # builds the AppImage and .deb in release/ (on Linux)
npm ci --prefix site                    # installs docs site dependencies, once
npm run docs:dev                        # serves the docs site locally from docs/ and ROADMAP.md
npm run docs:build                      # builds the docs site into site/.vitepress/dist
npm run explorer:dev                    # serves the design-system explorer (shared/ui stories)
npm run explorer:build                  # builds the explorer into site/.vitepress/dist/explorer, after docs:build
```

</details>

End-to-end tests and screenshot scripts run against a temporary demo repository and local fake services. They never read your accounts or send data out.

## Documentation

- [The docs site](https://jaysongalante.github.io/devaim/): user guide in English and French, technical docs, and upcoming features.
- [docs/](docs/index.md): architecture, coding guidelines, tests, window docs, and workflows. Start from its map.
- [AGENTS.md](AGENTS.md): instructions that OpenCode and Claude Code load in every session.
- [ROADMAP.md](ROADMAP.md): upcoming work in three phases.

## Security

- devaim encrypts tokens with the system keychain (macOS Keychain, GNOME Keyring, or KWallet) and never writes them in plain text.
- Agents never post to GitHub, Trello, or Confluence by themselves. Pushing pages or publishing reviews always asks for confirmation.
- `npm audit --omit=dev` is clean. Remaining advisories sit in build tools (`tar`, `glob`, `minimatch` under `electron-builder`) and do not ship with the app.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) first. Your first pull request asks you to sign the [Contributor License Agreement](CLA.md).

## License

devaim is under the [MIT license](LICENSE).
