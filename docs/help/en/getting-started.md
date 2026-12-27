# Getting started

devaim turns a GitHub issue or a Trello card into a **project**: a git worktree on its own branch, an OpenCode agent that already knows the issue, and the panels that kind of work needs. A free project can also start from a title only.

![The devaim window before the first project](../images/en/welcome.png)

## Walkthrough: set up devaim (5 minutes)

1. **Check the repositories.** Open **Settings → Repositories**. Check the main clone (for example `~/git/app`), the folder for the worktrees, the base branch and the setup command that prepares a new worktree. By default, the base branch is `main` and there is no setup command.
2. **Connect a model provider.** Open **Settings → Model providers**. Under **Vertex AI**, follow the three steps: install the Google Cloud CLI, sign in with your company Google account, and enter the project ID. There is no key to copy. With a Claude Pro, Max or Ultra plan, you can use **Claude subscription** instead. OpenCode also has free models, which send your prompts to third parties: devaim keeps them off unless you turn on **OpenCode free models** at the top of the page. Never use them with company data.
3. **Add your accounts.** Open **Settings → Accounts**. GitHub uses the `gh` CLI: version 2.94 or later also reads the type of an issue, its parent, its sub-issues and the issues that block it or that it blocks. Add your Trello key and token to load cards, your Confluence token for DRI projects, and your Figma token to see mockups.
4. **Import your Claude Code setup (optional).** **Settings → Import** brings your memories, MCP servers, permissions and plugin skills from Claude Code.

## Walkthrough: create your first project

1. Click **+** next to **Projects**, or **New project** in the middle of the window.
2. Under **Assigned to you**, click an issue or a card. You can also paste the link of a GitHub issue or a Trello card, or type `#12345`, then press Enter. To start a free project without an issue, type a title.
3. Choose the kind of project. devaim suggests one when the type or the labels of the issue tell it, and says why.
4. Check the repository, the branch and the agent, under the kinds of project. Click one to change it. Then click **Create project**.

![The first step of the New project dialog: a field, and the issues assigned to you](../images/en/new-project.png)

![The second step: the kinds of project, then the repository, the branch and the agent](../images/en/new-project-type.png)

To go faster, press Ctrl+Enter in the first step, or ⌘+Enter on macOS. devaim then creates the project at once, with the kind that it suggests. When something is left to decide, such as the kind, it shows the second step.

devaim creates the worktree from `origin/<base branch>`, runs the setup command in the **Setup** tab, then starts the agent in the **Agent** tab.

## The window

![A bug investigation: the project documents on the left, the agent on the right](../images/en/bug-dashboard.png)

- **Left sidebar**: your projects and folders, with the notification bell above them. Under them, four icons open **Overview** (a house), **Scheduled tasks** (a clock), **Settings** (a gear) and **Help** (a question mark). Point at an icon to read its name.
- **Left panel**: the documents of the project: dashboard, issue, changes…
- **Right panel**: the terminals: **Agent**, **Shell** and **Setup**. Drag the bar between the panels to resize them.
- **Keyboard in the tabs**: Tab stops only on the open tab of each panel, then the left and right arrow keys open the previous or next tab, and Home and End (Fn+Left and Fn+Right on a Mac laptop) the first or last one.
- **Keyboard in a terminal**: Tab, Shift+Tab and Escape go to the program. Press **Ctrl+Tab** to leave the terminal for the next control, or **Ctrl+Shift+Tab** for the previous one. This works in every terminal: **Agent**, **Shell**, **Setup**, the review sessions and the terminals of **Settings**. While a terminal has the focus, a line under it reminds you of these keys.
- **Header**: a button with the model and the effort of the agent, then its **Auto mode**. Click the button to change the model or the effort. After a change, click **Restart agent**: the conversation continues.

## The `.devaim` folder

Each worktree has a `.devaim/` folder, ignored by git. It holds the issue, the brief of the agent, the reports and the status files that the dashboards show.

## Install on macOS

devaim runs on macOS with Apple silicon. Download the `-arm64.dmg` of the [latest release](https://github.com/JaysonGalante/devaim/releases/latest), open it, drag **devaim** to **Applications**, then open it from there. devaim is not notarized by Apple, so the first time macOS says it cannot verify the app:

1. Click **Done**.
2. Open **System Settings → Privacy & Security**, scroll down to **Security** and click **Open Anyway** next to the message about devaim.
3. macOS asks again: click **Open Anyway**, then enter your password.

**Open Anyway** shows for about an hour after you try to open devaim. After an update, macOS may ask for your password so that devaim can read its saved tokens: click **Always Allow**.

If macOS says that devaim is damaged (v0.2.0 and older), close the message without moving devaim to the Trash, run this command in Terminal, then open devaim again. It removes the download flag from devaim only.

```sh
xattr -dr com.apple.quarantine /Applications/devaim.app
```

## Install on Ubuntu

devaim runs on Ubuntu 24.04 (x64). Install the `.deb` of the [latest release](https://github.com/JaysonGalante/devaim/releases/latest) with `sudo apt install ./devaim_<version>_amd64.deb`. devaim keeps your tokens in the system keyring, so GNOME Keyring or KWallet must be installed and unlocked. The Google Cloud CLI installs with snap and Ollama with its official script: both ask for your password in the terminal.
