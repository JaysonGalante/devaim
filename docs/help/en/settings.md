# Settings

| Section             | What you do there                                                                                                               |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Accounts            | Check your Claude Code, GitHub and Google accounts. Add your Figma, Trello and Confluence tokens.                               |
| Model providers     | Connect Vertex AI with your Google account, sign in to ChatGPT, GitHub Copilot or OpenRouter, or save a key from the clipboard. |
| Local models        | Install and start Ollama, download a model, and delete the ones you no longer use.                                              |
| Connectors          | See the MCP servers, add one, log in to a remote one, or add a browser connector.                                               |
| Memories            | Read, edit, create and delete your Claude Code memories. Share them with the agents.                                            |
| History             | Find and delete the agent sessions.                                                                                             |
| Notifications       | Choose which notifications devaim shows.                                                                                        |
| Language and agents | The language of the app and of the agents, the default model, and auto mode for new projects.                                   |
| Repository          | The main clone, the worktree folder, the base branch and the setup command.                                                     |
| Import              | Bring your setup from Claude Code.                                                                                              |

## Connect a model provider

![Vertex AI connected with a Google sign-in, and the other providers](../images/en/settings-providers.png)

### Walkthrough: connect Vertex AI

Vertex AI gives the agents Claude and Gemini through your company Google Cloud project. You sign in with your Google account: there is no key to copy, and the usage is billed to the company.

1. Open **Settings → Model providers**.
2. **Install the Google Cloud CLI.** If the step is not checked, click **Install with Homebrew** and wait for the end of the install.
3. **Sign in with your Google account.** Click **Sign in with Google**. Your browser opens: sign in with your company account, then come back to devaim.
4. **Choose the Google Cloud project.** Enter the **Project ID** and the **Region** (`global` by default), then click **Save**.
5. The card shows **Connected**. Pick a `google-vertex` model in your projects.

Your account needs the Vertex AI User role on the project, and the models must be turned on in Model Garden. Ask your Google Cloud admin if a step fails.

### The other providers

| Provider                                        | How to connect                                                                                               |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| ChatGPT, GitHub Copilot                         | Click **Sign in**, then pick the provider in the list. Your browser opens to sign in.                        |
| OpenRouter                                      | Click **Sign in with OpenRouter**. Your browser opens; once you approve, devaim saves the key.               |
| Claude API, Gemini API, Mistral, Grok, DeepSeek | Click **Get a key** to open the page of the provider, copy the key, then click **Paste key from clipboard**. |

devaim saves the keys in the macOS keychain and never shows them. **Disconnect** deletes the key.

Anthropic does not allow Claude Pro or Max sign-in in other tools. To use Claude, connect Vertex AI or save a Claude API key.

## Let the agents use a browser

Claude in Chrome only works in the Claude apps, so OpenCode agents cannot use it. devaim offers two browser connectors instead.

![The recommended browser connectors](../images/en/settings-connectors.png)

1. Open **Settings → Connectors**.
2. Under **Recommended: browser control**, click **Add** next to one of them:
   - **Browser (Playwright)**: the agent opens its own browser window. It does not use your logins, so it is the safe choice for testing.
   - **Chrome (DevTools)**: the agent drives a Chrome window and reads the page, the console and the network.
3. Restart the agents of your open projects.

## Notifications

See the **Notifications** page of the help.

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
