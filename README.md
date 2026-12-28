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
npm run lint         # ESLint on the window: Vue, strict TypeScript and the boundaries of its contexts
npm test             # Node unit/integration tests and Vitest renderer tests
npm run test:e2e     # end-to-end tests in Electron, on demo data, with hidden windows
DEVAIM_E2E_HEADED=1 npm run test:e2e   # the same, with the windows shown
npm run format       # Prettier
npm run docs:images  # recaptures the help screenshots, in English and French
npm run build:icon   # draws the PNG icons of the packages again, after a change of the logo
npm run dist         # builds the DMG in release/
npm run dist:linux   # builds the AppImage and the .deb in release/ (on Linux)
npm ci --prefix site # installs the tools of the docs site, once
npm run docs:dev     # serves the docs site on your machine, from docs/ and ROADMAP.md
npm run docs:build   # builds the docs site into site/.vitepress/dist
npm run explorer:dev   # serves the design-system explorer, the stories of shared/ui
npm run explorer:build # builds it into site/.vitepress/dist/explorer, after docs:build
```

The end-to-end tests and the screenshots run the app against a demo repository, fake `gh` and `opencode` executables and a local fake of Trello, Confluence and Figma. They use a temporary home folder, so they never read your accounts or send data anywhere.

## Documentation

- [The docs site](https://jaysongalante.github.io/devaim/): the user guide in English and French, the docs below, and the features coming soon. It is built from these files.
- [docs/](docs/index.md): the architecture, the coding guidelines, the tests, the docs of the window, and the steps to add a screen, add a wording or release. Start from its map.
- [AGENTS.md](AGENTS.md): what a coding agent reads first. OpenCode and Claude Code load it in every session.
- [ROADMAP.md](ROADMAP.md): what devaim builds next, in three phases.

## Security

- Tokens are encrypted with the system keychain (the macOS keychain, or GNOME Keyring or KWallet on Linux) and never written in plain text.
- The agents never post on GitHub, Trello or Confluence by themselves. A Confluence push and the publishing of a functional review on GitHub always ask for your confirmation.
- `npm audit --omit=dev` is clean. The remaining advisories are in the build tools (`tar`, `glob`, `minimatch` under electron-builder). They only matter when those tools extract untrusted archives, and they do not ship with the app.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) first. Your first pull request asks you to sign the [Contributor License Agreement](CLA.md).

## License

devaim is under the [MIT license](LICENSE).
