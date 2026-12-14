# Troubleshooting

**The agent uses a free model I did not choose.** OpenCode falls back to a free model when the chosen one is not available, or when no provider is connected. Connect a provider in **Settings → Model providers**, then pick the model in the project header and restart the agent.

**Vertex AI answers "permission denied".** Your account needs the Vertex AI User role on the project, and the model must be turned on in Model Garden. Ask your Google Cloud admin.

**Vertex AI stopped working after a while.** Your Google sign-in expired. In **Settings → Model providers**, click **Sign in again** under **Vertex AI**.

**The setup failed.** Read the **Setup** tab, fix the cause, then click **Retry setup**. Click **Start the agent anyway** to skip it.

**Trello answers 401.** The Trello key or token is wrong or expired. Create new ones and save them in **Settings → Accounts**.

**Confluence refuses a push.** The page changed on Confluence since your last sync. Discard your local changes, sync, then apply them again.

**The mockups do not load.** Check your Figma token in **Settings → Accounts**, and that your Figma account can open the file.

**A review is not available.** Its skill is not found. **Settings → Skills** shows where devaim looks for it: the repository skills come with the repository, the fresh review needs the `review-tools` Claude Code plugin, and a GitHub skill shows its last check.

**The agent cannot open a browser.** Add a browser connector in **Settings → Connectors**, then restart the agent. The first start downloads the connector, so it takes a minute.

**A project is missing from the sidebar.** It may be in a folded folder. Click the button with the two arrows next to **Projects** to unfold all the folders.

**The agent does not see my memories.** Turn on **Share my memories with the agents** in **Settings → Memories**, then restart the agent.

**macOS refuses to open devaim.** devaim is not notarized by Apple. Open **System Settings → Privacy & Security**, click **Open Anyway** next to the message about devaim, then confirm with your password: **Install on macOS** in **Getting started** shows each step. If macOS says that devaim is damaged (v0.2.0 and older), run `xattr -dr com.apple.quarantine /Applications/devaim.app` in Terminal, then open devaim again.
