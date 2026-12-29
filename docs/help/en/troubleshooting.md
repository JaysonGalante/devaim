# Troubleshooting

**devaim closes by itself, or stops working.** devaim writes the errors that it did not expect in a log on your computer, and never sends it. To read it, click **Open the log folder** at the top of **Help**, in devaim. `devaim.log` has the last errors, and `devaim.old.log` those before them.

Read the log before you share it:

- devaim removes the keys, the tokens and the passwords that it recognizes. Your home folder becomes `~`.
- The messages of git, GitHub and OpenCode stay. They can name your folders, branches and repositories, with words from the titles of your issues.

**The agent uses a free model I did not choose.** You turned **OpenCode free models** on in **Settings → Model providers**, and OpenCode falls back to a free model when the chosen one is not available, or when no provider is connected. Turn them off, or connect a provider, then pick the model in the project header.

**Vertex AI answers "permission denied".** Your account needs the Vertex AI User role on the project, and the model must be turned on in Model Garden. Ask your Google Cloud admin.

**Vertex AI stopped working after a while.** Your Google sign-in expired. In **Settings → Model providers**, click **Sign in again** under **Vertex AI**.

**Connect fails under Claude subscription.** The card says what OpenCode found. The usual causes:

- Claude Code is signed out, or signed in without a Claude plan, for example with an API key: click **Sign in**, then **Connect**.
- OpenCode did not find `claude`: click **Install**, then **Connect**.
- OpenCode took more than two minutes to check the login, which can happen on a slow first start: click **Connect** again.

**The setup failed.** Read the **Setup** tab, fix the cause, then click **Retry setup**. Click **Start the agent anyway** to skip it, or **Go on without it** when the agent runs already.

**Trello answers 401.** The Trello key or token is wrong or expired. Create new ones and save them in **Settings → Accounts**.

**Confluence refuses a push.** The page changed on Confluence since your last sync. Discard your local changes, sync, then apply them again.

**The mockups do not load.** Check your Figma token in **Settings → Accounts**, and that your Figma account can open the file.

**A review is not available.** Its skill is not found. **Settings → Skills** shows where devaim looks for it: a built-in skill comes with devaim, a skill of the repository comes with the repository, and a GitHub skill shows its last check. If a built-in skill shows **Not found**, reinstall devaim.

**The agent cannot open a browser.** Add a browser connector in **Settings → Connectors**, then click **Restart the agent** in the **Agent** tab. The first start downloads the connector, so it takes a minute.

**The Agent tab says that OpenCode no longer has this conversation.** It was deleted outside devaim, such as in OpenCode. Click **New conversation**, then **Start**: the agent reads the brief of the project again.

**A project is missing from the sidebar.** It may be in a folded folder. Click the button with the two arrows next to **Projects** to unfold all the folders.

**The agent does not see my memories.** Turn on **Share my memories with the agents** in **Settings → Memories**, then click **Restart the agent** in the **Agent** tab.

**macOS refuses to open devaim.** devaim is not notarized by Apple. Open **System Settings → Privacy & Security**, click **Open Anyway** next to the message about devaim, then confirm with your password: **Install on macOS** in **Getting started** shows each step. If macOS says that devaim is damaged (v0.2.0 and older), run `xattr -dr com.apple.quarantine /Applications/devaim.app` in Terminal, then open devaim again.

**My own OpenCode 1 does not show what devaim did.** devaim runs OpenCode 2. OpenCode 1 still reads the global OpenCode config and lists the sessions of devaim, but not the messages that OpenCode 2 wrote, and not the sign-ins that you made in devaim. Move to OpenCode 2 too.

**A model of `google-vertex-anthropic` is not available.** OpenCode 2 merged that provider into `google-vertex`. At start, devaim moves the models of your projects, of your scheduled tasks and of your global OpenCode config. An agent session moves too when it resumes. devaim does not change a config with comments or the config of a repository: change `google-vertex-anthropic/` to `google-vertex/` there.

**An effort came back to Default.** OpenCode 2 lists other efforts for some models. At start, devaim sets an effort that the model no longer offers back to **Default** in your projects, your scheduled tasks and **Settings → Language and agents**, and a resumed agent session drops it too. Pick one of the efforts that the **Effort** list shows now.
