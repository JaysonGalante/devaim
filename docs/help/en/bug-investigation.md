# Bug investigation

## Walkthrough: from the issue to a fix

1. **Create the project.** In **New project**, pick the bug and choose **Bug investigation**. The agent reads the issue and starts to investigate.
2. **Follow the dashboard.** As the agent works, it updates the confidence, the root cause and the possible fixes. You do not need to refresh.
3. **Read and complete the report.** Open the **Investigation** tab. Add what you know, such as a customer detail or a log line. The agent reads your changes.
4. **Turn off what the agent must not use.** In **Connectors**, turn off a tool, for example the MongoDB shell. The agent takes the change once it rests.
5. **Pick a fix.** Click **Details** to read what a fix changes. Then click **Implement this fix** on the fix you prefer. The agent explains its plan, then changes the code with a test that fails without the fix. If the agent waits for a permission, answer it in the **Agent** tab: the agent reads your choice after that.

![The dashboard of a bug investigation](../images/en/bug-dashboard.png)

## Dashboard

- **Confidence**: how sure the agent is of the root cause, from 0 to 100%, with its reason.
- **Root cause**: the current hypothesis.
- **Possible fixes**: each fix with its effort and its risk. **Details** opens the fix in a dialog: its effort, its risk, and what the agent wrote about it, such as the files to change, the steps, the tests and the trade-offs. You can implement the fix from there too.
- **Connectors**: the MCP servers and command-line tools the agent can use.

![The details of a fix](../images/en/fix-details.png)

The agent keeps `.devaim/investigation-status.json` up to date. The dashboard reads it as soon as it changes. When the agent marks the investigation as done, devaim notifies you.

## Investigation

The **Investigation** tab is a document editor for `.devaim/investigation.md`. Use the toolbar, or type `/` to insert a block. devaim saves as you type.

![The investigation report in the document editor](../images/en/investigation-editor.png)

The agent writes in the same file. If it changes the file while you edit it, devaim asks which version to keep. Until you choose, your text stays on this computer, even if you quit devaim or move the project.

The images you add go in `.devaim/investigation/`, so that the agent can open them.

## Good to know

The agent never posts on GitHub or Trello by itself: you review everything first. It opens a pull request once you ask it to, in **Changes**.
