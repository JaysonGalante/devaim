# Settings

| Section             | What you do there                                                                                                                                                                                                              |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Accounts            | Check your Claude Code, GitHub and Google accounts. Add your Figma, Trello and Confluence tokens.                                                                                                                              |
| Model providers     | Connect Vertex AI with your Google account, use your Claude plan through Claude Code, sign in to ChatGPT, GitHub Copilot or OpenRouter, or save a key from the clipboard. Turn a provider off, or the OpenCode free models on. |
| Local models        | Install and start Ollama, download a model, and delete the ones you no longer use.                                                                                                                                             |
| Connectors          | See the MCP servers, add, edit or delete one in your global OpenCode config, log in to a remote one, or add a browser connector.                                                                                               |
| Memories            | Read, edit, create and delete your devaim memories. Share them across all projects and models.                                                                                                                                 |
| History             | Find and delete the agent sessions.                                                                                                                                                                                            |
| Skills              | Choose the core skills of each project type, from the repository, GitHub or a Claude Code plugin.                                                                                                                              |
| Notifications       | Choose which notifications devaim shows.                                                                                                                                                                                       |
| Language and agents | The language of the app and of the agents, the default model, and auto mode for new projects.                                                                                                                                  |
| Appearance          | The theme of the app: System, Dark or Light. The theme of the code in **Changes**.                                                                                                                                             |
| Repositories        | Add, edit and remove repositories, choose the default, and configure each repository's worktree folder, base branch and setup command.                                                                                         |
| Import              | Bring your setup from Claude Code.                                                                                                                                                                                             |
| About               | See the version of devaim, check for a new release and install it.                                                                                                                                                             |

## Connect a model provider

![Vertex AI connected with a Google sign-in, and the Claude subscription connected through Claude Code](../images/en/settings-providers.png)

### Walkthrough: connect Vertex AI

Vertex AI gives the agents Claude and Gemini through your company Google Cloud project. You sign in with your Google account: there is no key to copy, and the usage is billed to the company.

1. Open **Settings → Model providers**.
2. **Install the Google Cloud CLI.** If the step is not checked, click **Install** and wait for the end of the install. On Linux, the install asks for your password.
3. **Sign in with your Google account.** Click **Sign in with Google**. Your browser opens: sign in with your company account, then come back to devaim.
4. **Choose the Google Cloud project.** Enter the **Project ID** and the **Region** (`global` by default), then click **Save**.
5. The card shows **Connected**. Pick a `google-vertex` model in your projects.

Your account needs the Vertex AI User role on the project, and the models must be turned on in Model Garden. Ask your Google Cloud admin if a step fails.

### Walkthrough: use your Claude subscription

![The Claude subscription card, signed in to Claude Code with a Max plan and connected](../images/en/settings-claude-subscription.png)

With a Claude Pro, Max or Ultra plan, the agents run Claude through your Claude Code login. The usage of the agents counts against the limits of your plan, like your own Claude Code sessions.

1. Open **Settings → Model providers**.
2. **Install Claude Code.** If the step is not checked, click **Install**. devaim runs the installer of Anthropic, which puts `claude` in `~/.local/bin`.
3. **Sign in to Claude Code.** Click **Sign in**. Your browser opens: sign in with the Claude account of your plan, then come back to devaim. The step shows your plan, for example **Plan: Max**.
4. **Connect the agents to Claude Code.** Click **Connect**. OpenCode checks your login and loads the Claude models: it can take a minute.
5. The card shows **Connected**. Pick a model under **Claude subscription** in a project, in **Settings → Language and agents** or in a scheduled task.

devaim stores no Claude token: the login stays in Claude Code. devaim finds `claude` on your PATH, in `~/.local/bin` or in the global folder of npm, and gives its path to OpenCode. **Disconnect** stops the agents from using your plan and keeps Claude Code signed in. To log out of Claude Code, click **Log out** in **Settings → Accounts**.

A Claude API key that you save in devaim only serves the Claude API models. If `ANTHROPIC_API_KEY` or `ANTHROPIC_AUTH_TOKEN` is set where devaim starts, Claude Code bills that key instead of your plan, and the card says so.

### The other providers

| Provider                                        | How to connect                                                                                                     |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| ChatGPT, GitHub Copilot                         | Click **Sign in**: devaim opens a dialog to sign in with OAuth in your browser or enter an API key directly.       |
| OpenRouter                                      | Click **Sign in with OpenRouter**. Your browser opens; once you approve, devaim saves the key.                     |
| Claude API, Gemini API, Mistral, Grok, DeepSeek | Click **Enter key** to type or paste an API key directly, or click **Get a key** and **Paste key from clipboard**. |

devaim saves the keys in the system keychain and never shows them. **Disconnect** deletes the key.

A Claude API key is billed per use. For a Claude Pro, Max or Ultra plan, use the Claude subscription instead.

### Turn a provider off

![The Claude API card turned off: its key stays, and Disconnect stays usable](../images/en/settings-provider-off.png)

Each card of **Settings → Model providers** has a switch at its top right, and so does the **Ollama** card of **Settings → Local models**. Turn a provider off to keep the agents, the reviews and the scheduled tasks away from it, without losing its sign-in, its key or its connection. Turn it back on to use it again. The switch applies to the agents and the reviews that start afterwards. For an agent that already runs, click **Restart the agent** in the **Agent** tab.

- The card shows **Off**, and its buttons are dimmed, except **Disconnect**.
- Its models leave the **Model** lists: in the projects, in **Settings → Language and agents** and in the scheduled tasks.
- The default model or a scheduled task that uses one of its models says "_model_ is turned off. Pick another model, or turn _provider_ back on in Settings". In the header of a project, the model gets a warning icon, and its panel says the same. The agent of such a project does not start: pick another model in the header of the project, and the agent starts on it. A scheduled run on such a model does not start either: it shows as **Failed**, and its **Log** says why.

A `provider.use` rule in your own OpenCode config, in the OpenCode config of a repository or from your organization wins over the switch: OpenCode can then still offer that provider to the agents. devaim keeps its models out of the lists and keeps the key it saved for it away from OpenCode.

**OpenCode free models**, at the top of the page, are off unless you turn them on, because they send your prompts to third parties. Once on, they appear in every model list, even with a provider connected, and OpenCode may pick one when a project uses the OpenCode default: never use them with company data. While they are off, a project, the default model or a scheduled task on a free model says so, as for a provider turned off.

## Let the agents use a browser

Claude in Chrome only works in the Claude apps, so OpenCode agents cannot use it. devaim offers two browser connectors instead.

![The recommended browser connectors](../images/en/settings-connectors.png)

1. Open **Settings → Connectors**.
2. Under **Recommended: browser control**, click **Add** next to one of them:
   - **Browser (Playwright)**: the agent opens its own browser window. It does not use your logins, so it is the safe choice for testing.
   - **Chrome (DevTools)**: the agent drives a Chrome window and reads the page, the console and the network.
3. Restart the agents of your open projects.

### Add, edit and delete MCP servers

In **Settings → Connectors**, **Add an MCP server** adds a local command or a remote `https://` server to your global OpenCode config (`~/.config/opencode/opencode.json` or `opencode.jsonc`).

- Each connector defined in your global OpenCode config has **Edit** and **Delete** in the list.
- **Edit** changes the connector's name and its command or URL while keeping everything the form does not show: environment variables, headers, its on/off state, and any other keys, as well as the rest of the file and the order of the other connectors.
- **Delete** asks for confirmation, then removes the connector from the file. Deleting a recommended browser connector shows **Add** again under **Recommended: browser control**.
- A project that turned a connector off keeps it off after you rename it, and drops it once you delete it.
- Connectors defined in Claude Code or in a repository's own `opencode.json` show no **Edit** or **Delete**, with a hint saying where they are defined.
- If your global OpenCode config has comments devaim cannot keep or cannot be edited, devaim leaves the file untouched and shows the exact entry to change or remove and the file path.
- Running agents keep their current connectors: changes apply the next time an agent or review starts.

## Choose the skills of each project type

![The skills of each project type, with a skill synced from GitHub](../images/en/settings-skills.png)

devaim gives the agents a few core skills. Each one is used **for the brief**, which asks the agent to follow it, or **as a review**, a review of the **Review** tab of feature projects.

| Project type           | Built-in skills for the brief                   | Built-in review skills                                                              |
| ---------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------- |
| Bug investigation      | `investigation-fundamentals`, `investigate-bug` | None                                                                                |
| DRI project            | `dri-fundamentals`                              | None                                                                                |
| Feature implementation | `feature-fundamentals`                          | `functional-review`, `accessibility-check`, `ui-regression-hunt` and `fresh-review` |
| Free project           | None                                            | None                                                                                |

devaim ships a copy of each built-in skill, and the copies change when devaim updates:

- The three **fundamentals** are methods learned on past investigations, features and DRI work.
- `fresh-review` reviews the pull request with agents that never saw the work: a junior and a senior engineer, plus a product designer, an architect and a PM when the change needs them.
- `investigate-bug`, `functional-review`, `accessibility-check` and `ui-regression-hunt` are methods for any repository and any model: when a tool such as a browser is missing, they say what they could not check. When the project's repository has its own copy in `.claude/skills/<name>`, devaim uses that one instead.

**Settings → Skills** shows **Comes with devaim** for the fundamentals and `fresh-review`.

A built-in skill cannot be removed: turn it off with its switch, and back on at any time. A turned-off skill stays in the list and leaves the briefs and the **Review** tab. The skills you add have **Remove** instead.

A skill you add comes from one of three places:

- **The project's repository**: a folder of the project's worktree, `.claude/skills/<name>` by default.
- **A GitHub repository**: a folder of any repository your `gh` account can read. devaim downloads it, and checks it at start and every 6 hours: when the folder changes, devaim downloads it again. **Sync now** checks at once.
- **A Claude Code plugin**: a skill of a plugin installed in Claude Code.

### Walkthrough: add a skill from GitHub

1. Open **Settings → Skills**.
2. Under the project type, open **Add a skill** and enter the **Name** of the skill, for example `bug-triage`.
3. Choose **A GitHub repository** as the **Source**. For a feature project, choose its **Use** too.
4. Enter the **Repository** (`owner/name`) and the **Folder** that holds `SKILL.md`. Leave the **Branch** empty for the default branch of the repository.
5. Click **Add**. The skill shows **Found** and the commit it comes from.

New projects get the skills in their brief, and the **Review** tab of feature projects follows the review skills at once.

In **Settings → Skills**, devaim looks for the repository skills in the main clone. Each project uses the ones of its own worktree, so a skill added on a branch shows up in the projects of that branch only.

## Notifications

See the **Notifications** page of the help.

## Language and agents

![The language and agent settings](../images/en/settings-agents.png)

- **Language of the app** changes the language of devaim. The app reloads at once, and the agents and the terminals keep running.
- **Language of the agents** is the language the agents write their messages and reports in. Code, branch names and commits stay in English.
- **Default model for new projects** and **Turn on auto mode in new projects** apply to the projects you create next.

## Appearance

Choose the **Theme** of devaim. It applies at once, to the terminals and the Markdown editor too.

- **System** (the default) follows the light or dark mode of your computer, as soon as it changes.
- **Dark** and **Light** keep that theme whatever the mode of your computer.

devaim remembers your choice and opens in that theme. Both themes meet the WCAG 2.2 AA contrast.

**Code viewer themes** sets the colors of the code in **Changes**:

- **Auto** (the default) follows the theme of devaim.
- 32 themes come with devaim, dark and light, such as Dracula, Nord, Tokyo Night and Solarized. Click one to apply it at once.
- The preview shows the theme on a small change. Its dropdown has 40 languages and frameworks, with a search. Some colors show in some languages only, such as **Text** in HTML.
- devaim lightens or darkens the colors that would be hard to read. So a color can differ a little from the original theme.

To change a theme, choose it. Under **Auto**, you change **Devaim Dark** or **Devaim Light**, the one that shows.

1. Under the preview, click a color, or write its code, such as `#1a1b26`. In a code with eight digits, the last two are its opacity. **More colors** has the other ones. The background of the line numbers follows **Background**, until you change it.
2. Click **Save changes**. Until then, only the preview has your colors, and the theme says **Unsaved**. You can look at other themes meanwhile, but you lose these changes if you close devaim.

- **Discard changes** forgets the colors that you did not save.
- **Reset to default** gives a theme of devaim its own colors back.
- **New theme** makes a theme of yours. It starts with the colors on show.
- **Delete theme** deletes a theme of yours, once you confirm. The code goes back to **Auto**.
- **Export…** writes the theme on show to a file, including the colors that you did not save. Send it to someone, or keep it.
- **Import…** adds the theme of such a file, and chooses it. It never replaces another theme: when the name is taken, the new one gets a number, such as **Nord 2**. devaim says why it refuses a file.
- Under a color, **Shown as** gives the color that devaim draws in its place, to stay easy to read.

## Repositories

Configure one or more local repositories in **Settings → Repositories**. Each entry sets the main clone path, the folder where worktrees are created, the base branch and an optional setup command.

- One repository is marked **Default** and pre-selected in **New project**.
- Click **Add repository** to add another clone, **Edit** to update its settings, or **Set as default** to change the default.
- devaim refuses to remove the default repository or any repository still used by a project, and explains why.

## Import from Claude Code

devaim scans your Claude Code setup and lists what it found: memories, global instructions, MCP servers, command permissions, custom commands, subagents, plugin skills, effort and auto mode. Select what you want, then click **Import the selected items**. devaim copies missing memories into its own memory folder (leaving Claude Code's files untouched) and adds what is missing to the global OpenCode config and to its own settings. It never overwrites what exists, and it keeps the config readable by OpenCode 1 too.

## About and updates

![Settings → About with a new release, what changed and Download and install](../images/en/settings-about.png)

**Settings → About** shows the version of devaim you use. devaim checks for a new release at start and once a day, with the sign-in of your GitHub CLI (`gh`). When it finds one, a notification tells you: click it to open **Settings → About**.

1. Open **Settings → About**. **Check now** checks at once.
2. When a new release is out, read what changed under its version.
3. Click **Download and install**. devaim downloads the installer of your system, checks its size, then opens it: the DMG on macOS, the `.deb` on Ubuntu.
4. Install it, then restart devaim. When devaim runs as an AppImage, devaim shows the new AppImage in its folder instead: replace your devaim AppImage with this one, then restart devaim.

Turn off **Check for updates automatically** to stop the checks at start and every day. **Check now** still works.

devaim reads its releases with the GitHub CLI, so the check needs `gh`, signed in. When `gh` is missing or signed out, or when your account cannot read the repository, **Settings → About** says so, with no error notification.

## Where your data lives

- Settings, projects, folders and memories: `~/Library/Application Support/devaim/` on macOS, `~/.config/devaim/` on Linux (memories live in the `memories/` subfolder).
- The log of the errors: the `logs/` subfolder of the same folder. **Help → Open the log folder** shows it.
- Tokens: encrypted with the system keychain (the macOS keychain, or GNOME Keyring or KWallet on Linux).
- Each project: the `.devaim/` folder of its worktree.
