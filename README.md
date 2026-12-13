<p align="center"><img src="build/icon.png" width="112" alt=""></p>

<h1 align="center">devaim</h1>

<p align="center"><strong>Every ticket, right on target.</strong><br>A desktop workspace that turns a GitHub issue or a Trello card into a git worktree with its own OpenCode agent.</p>

![A bug investigation in devaim: the dashboard on the left, the agent on the right](docs/help/images/en/bug-dashboard.png)

## What it does

| Project                | What you get                                                                                                     |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Bug investigation      | A confidence score, the root cause, the possible fixes, an editable report, and connectors you can turn off.     |
| DRI project            | A feature summary, the specs, the open questions, a two-way copy of the Confluence pages, and the Figma mockups. |
| Feature implementation | A "grill me" round for the open decisions, the pull request stack, and four reviews.                             |

Around the projects:

- **Folders**, nested, to group the projects. Fold and unfold them, drag projects and folders between them.
- **Per-project agent settings**: model, effort and auto mode.
- **Scheduled tasks**, such as a Monday release.
- **Settings** for accounts, model providers (Vertex AI with your Google account, ChatGPT, GitHub Copilot, OpenRouter and more, with no key to paste), local models with Ollama, MCP connectors, browser control, memories, history, and an import from Claude Code.
- **English and French**, for the app and for the agents.
- **Help** in the app, with walkthroughs. The same pages are in [docs/help](docs/help), in English and French.

## Install

1. Download `devaim-<version>-arm64.dmg` from the [latest release](../../releases/latest). It runs on Apple silicon Macs.
2. Open the DMG and drag **devaim** to **Applications**.
3. The app is not signed or notarized yet. The first time, right-click **devaim** in **Applications**, choose **Open**, then confirm.

You also need `git`, the GitHub CLI (`gh auth login`) and a model provider. The [getting started](docs/help/en/getting-started.md) page walks you through the setup.

## Develop

Requires Node 26 and macOS.

```sh
npm install          # also makes the node-pty helper executable
npm start            # builds, then opens the app
npm run typecheck    # strict TypeScript, no emit
npm test             # unit and integration tests
npm run test:e2e     # end-to-end tests in Electron, on demo data
npm run format       # Prettier
npm run docs:images  # recaptures the help screenshots, in English and French
npm run dist         # builds the DMG in release/
npm run wiki:build -- <wiki clone>  # writes the help pages as wiki pages
```

The end-to-end tests and the screenshots run the app against a demo repository, fake `gh` and `opencode` executables and a local fake of Trello, Confluence and Figma. They use a temporary home folder, so they never read your accounts or send data anywhere.

## Architecture

devaim is an Electron app in TypeScript, organized by domain.

```text
src/
  shared/              code used by the main process and the window
    contract/          the typed IPC contract: one interface per call, event and payload
    i18n/              the translate function and the French dictionary
  main/                the Electron main process
    <context>/         agents, confluence, design, git, issues, memories,
                       migration, projects, scheduling, settings, terminals
      domain/          pure rules, no I/O
      application/     use cases and the ports they need
      infrastructure/  the adapters of the ports: files, keychain, pty
    integrations/      clients of the outside tools: gh, git, opencode, Trello, Confluence, Figma, Ollama
    interface/         maps each IPC call to its use case
    composition-root.ts
  preload/             exposes the contract to the window, generated from its method lists
  renderer/            the window, in plain TypeScript and DOM, one folder per feature
```

- **One contract.** `src/shared/contract/devaim-api.ts` lists every call. The main process, the preload and the window all type-check against it, so a call cannot drift.
- **Errors the user can read.** A `UserFacingError` carries a translation key and its parameters across IPC, and the window shows it in the user's language.
- **Small files, one job each.** Each use case takes only the ports it needs, so tests pass fakes or real adapters on temporary folders.

### Tests

| Kind        | Where                                         | Runs                                                              |
| ----------- | --------------------------------------------- | ----------------------------------------------------------------- |
| Unit        | `*.unit.test.ts`, next to the file they test  | Domain rules, with entity generators from `test/support`          |
| Integration | `*.integration.test.ts`, next to the use case | Use cases with real git, files and HTTP clients, on fake services |
| End to end  | `test/e2e/*.e2e.test.ts`                      | The real app through Playwright, in development or packaged mode  |

Tests follow Arrange, Act, Assert, with a blank line between the sections. Cases that differ only by their data use `itParam`. Test data comes from the `generate…` functions in `test/support/generators/`.

## Security

- Tokens are encrypted with the macOS keychain and never written in plain text.
- The agents never post on GitHub, Trello or Confluence by themselves. A Confluence push always asks for your confirmation.
- `npm audit --omit=dev` is clean. The remaining advisories are in the build tools (`tar`, `glob`, `minimatch` under electron-builder). They only matter when those tools extract untrusted archives, and they do not ship with the app.

## License

Private for now. All rights reserved.
