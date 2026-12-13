# Settings

| Section             | What you do there                                                                                 |
| ------------------- | ------------------------------------------------------------------------------------------------- |
| Accounts            | Check your Claude Code, GitHub and Google accounts. Add your Figma, Trello and Confluence tokens. |
| Model providers     | Connect or log out of Claude, ChatGPT, Gemini, GitHub Copilot and more.                           |
| Local models        | Install and start Ollama, download a model, and delete the ones you no longer use.                |
| Connectors          | See the MCP servers, add one, log in to a remote one, or add a browser connector.                 |
| Memories            | Read, edit, create and delete your Claude Code memories. Share them with the agents.              |
| History             | Find and delete the agent sessions.                                                               |
| Language and agents | The language of the app and of the agents, the default model, and auto mode for new projects.     |
| Repository          | The main clone, the worktree folder, the base branch and the setup command.                       |
| Import              | Bring your setup from Claude Code.                                                                |

## Let the agents use a browser

Claude in Chrome only works in the Claude apps, so OpenCode agents cannot use it. devaim offers two browser connectors instead.

![The recommended browser connectors](../images/en/settings-connectors.png)

1. Open **Settings → Connectors**.
2. Under **Recommended: browser control**, click **Add** next to one of them:
   - **Browser (Playwright)**: the agent opens its own browser window. It does not use your logins, so it is the safe choice for testing.
   - **Chrome (DevTools)**: the agent drives a Chrome window and reads the page, the console and the network.
3. Restart the agents of your open projects.

## Language and agents

![The language and agent settings](../images/en/settings-agents.png)

- **Language of the app** changes the language of devaim. The app reloads at once, and the terminals keep running.
- **Language of the agents** is the language the agents write their messages and reports in. Code, branch names and commits stay in English.
- **Default model for new projects** and **Turn on auto mode in new projects** apply to the projects you create next.

## Import from Claude Code

devaim scans your Claude Code setup and lists what it found: memories, global instructions, MCP servers, command permissions, custom commands, subagents, plugin skills, effort and auto mode. Select what you want, then click **Import the selected items**. devaim adds what is missing to the global OpenCode config and to its own settings. It never overwrites what exists.

## Where your data lives

- Settings, projects and folders: `~/Library/Application Support/devaim/`.
- Tokens: encrypted with the macOS keychain.
- Each project: the `.devaim/` folder of its worktree.
