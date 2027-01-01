# Quick prompts

Click **+** next to **Quick prompts** in the sidebar, or press **Ctrl+Shift+K**. Type your question in **Message the agent** and press **Enter**. There is no project, branch or worktree to set up.

## What the agent can read

- From a project, the prompt starts with that project's worktree and ticket. **Back to** returns to the project you opened it from.
- From elsewhere, the context starts at **None**. The agent can answer a general question or read a GitHub issue or Trello card you link directly.
- To ask about another project or repository, choose **Attach a context**. A repository uses the last fetched commit of its base branch. Choose **Fetch and attach** to refresh that commit yourself.

The agent can only use the built-in reads. **Auto mode** approves those reads without asking. Open a file citation to see the cited line in the copy the agent read. Context, model, effort and Auto mode changes apply from the next message.

## Resume or share a conversation

If you leave an unsent question, select its **Draft** in the sidebar to return to it. Drafts last until you close devaim. Only the first send adds a prompt to the count and History.

Open **All in History** for older prompts, or use the prompt's **⋯** menu to delete it. Set defaults for new prompts in **Settings → Agent → Language and agents**.

If devaim cannot save a prompt, click **Retry saving** before closing the app. This saves the conversation without sending the question again. If deletion was interrupted, choose **⋯ → Delete** again to finish.

If a question turns into work, **Add to** previews the conversation and sends it as context to the attached project. Its agent keeps its own settings. **Turn into a free project** previews the same conversation and lets you review the repository, branch and folder before creating the project. It starts with the prompt's agent settings. In both cases the prompt stays in History.

If the agent rejects a conversation, devaim keeps it in the project's **Agent** tab. Expand its title to check the text. Only **Retry handoff** or sharing that conversation again will resend it.

If you stop the project agent before it reads the conversation, use **Add to** again to resume delivery. Before moving the project, let the agent read the queued message or cancel it in the **Agent** tab.
