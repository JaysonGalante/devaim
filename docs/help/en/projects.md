# Projects

## The four kinds of project

| Kind                   | Use it to                                                   | The agent starts by                                        |
| ---------------------- | ----------------------------------------------------------- | ---------------------------------------------------------- |
| Bug investigation      | Find the root cause of a bug and pick a fix                 | Investigating, then writing a report and a status file     |
| DRI project            | Own a feature end to end                                    | Summarizing the feature, the specs and the open questions  |
| Feature implementation | Build a feature                                             | Asking you about the open decisions, then proposing a plan |
| Free project           | Do any other work: a spike, a refactor, a chore, a question | Asking you what you want                                   |

A free project can also start from a title only, with no issue or card.

## The suggested kind

**New project** suggests a kind from the issue, and says why. You can choose another one.

| What the issue has                                                | Suggested kind         |
| ----------------------------------------------------------------- | ---------------------- |
| The issue type `Bug`, or the label `bug`                          | Bug investigation      |
| The issue type `Feature`, or the label `feature` or `enhancement` | Feature implementation |
| Only a title                                                      | Free project           |

- The issue type wins over the labels. Without an issue type, labels that tell two kinds suggest none.
- Nothing in an issue tells a DRI project: choose it yourself.
- The list of issues goes by the labels only. devaim reads the issue type once you pick the issue.

## Repository

Each project belongs to one of the repositories configured in **Settings → Repositories**. The **New project** dialog defaults to the default repository. When you give a GitHub issue link, devaim selects the repository whose `origin` remote matches its `owner/repo` and suggests the branch from that repository's base branch. Short references (`#95`) read from the selected repository, unless an issue assigned to you has this number. If no configured repository matches the link, devaim keeps the selected repository, explains which `owner/repo` the issue comes from, and links to **Settings → Repositories**; you can still create the project.

## Folders

Folders group your projects in the sidebar, for example by squad, by epic or by kind of work. A folder can hold other folders.

![Projects grouped in nested folders](../images/en/folders.png)

### Walkthrough: organize your projects

1. Click the **folder** button next to **Projects** and name the folder, for example `Boards squad`.
2. Point at the folder and click **⋯**. Choose **New subfolder** to add a folder inside it, for example `Bugs`.
3. To move a project, drag it onto a folder. You can also click its **⋯**, choose **Move to…**, then pick the folder.
4. To start a project directly in a folder, click the **⋯** of the folder, then **New project here**. The **New project** dialog also has a **Folder** field, under **More**.

![The menu of a folder](../images/en/folder-menu.png)

- Click a folder to fold or unfold it. The number on the right counts its projects, subfolders included.
- The button with the two arrows folds or unfolds all the folders at once.
- When the open project is in a folded folder, the folder name turns green and bold.
- **Delete folder** deletes the folder and everything inside, after one confirmation. The confirmation says how many projects and subfolders it deletes, and lists the projects with uncommitted changes, which are lost.
- Each project inside is deleted as with **Delete**: its agent, its terminals and its running scheduled tasks stop, its worktree folder is deleted, and its branch stays in the repository.
- If devaim cannot delete a project, it deletes the rest and says which project failed, and why. The folders that still hold that project stay: delete the folder again once the cause is fixed.

## The issue

The **Issue** tab shows `.devaim/issue.md`, which the agent reads first:

- The facts of the issue, one per line. For a GitHub issue: its type, its state, its author, its assignees, its milestone, its labels and its dates. For a Trello card: its list, its members, its due date and its labels.
- The description, then the comments. devaim reads every comment of a Trello card.
- The images that GitHub or Trello hosts, downloaded into `.devaim/issue-media/` so that the agent can open them, even those of a private repository. Images on other sites stay links.
- For a GitHub issue, a **Relations** section: the parent issue, the sub-issues, the issues that block it and the ones it blocks, and the linked pull requests. Reading the type, the parent, the sub-issues and the issues that block it or that it blocks needs GitHub CLI 2.94 or later: with an older `gh`, the section says so. When `gh` cannot read the facts and the relations for another reason, such as a token without access to pull requests, devaim still reads the issue, and the section gives the answer of `gh`.

**Refresh from source** loads the issue again. When the issue was renamed, the project takes the new title, in the sidebar and in its brief. Its branch and its folder keep their names.

## The agent

- The **Agent** tab holds your conversation with the agent, which works in the worktree with OpenCode.
- A button in the header shows the model and the effort. Click it to change them, for this project only. When the model cannot run, the button has a warning icon, and its panel says why.
- **Auto mode** lets the agent run commands without asking. The connectors you turned off stay blocked.
- A change of the model, the effort, the auto mode or a connector applies by itself. For another provider or a connector, devaim waits until the agent rests.
- The **Shell** tab is a terminal in the worktree.

### The conversation

- **Write to the agent** in the field at the bottom. **Enter** sends, and **Shift+Enter** starts a new line.
- **Type `/`** at the start of the message for the commands and the skills. The arrows move in the list, **Enter** takes one, and **Escape** closes it. A command of the repository can run a program without asking. Read it first in a repository that is not yours.
- **Type `@`**, or click **File**, for a file or a folder of the project. It goes with the message when it is a text in UTF-8, a picture or a PDF. Of another one, the agent gets only the name.
- **Attach** files and pictures of your computer: with the button, a drop on the conversation, or a paste in the field. It takes texts in UTF-8, PNG, JPEG, GIF and WebP pictures, PDF files, videos and sounds. Not all models watch a video or hear a sound: the agent then says so. All the files of a message can take 10 MB together.
- **Choose the agent** with the button under the field. **Build** does the work. **Plan** prepares it. Neither it nor its sub-agents edit a file of the project, even in auto mode, but they can still run commands. A `/` command can name an agent of its own, which can edit. The agents of your OpenCode config are there too.
- **Send while it works**: the message waits under the conversation, and the agent reads it at its next step. **Cancel** takes it back.
- **Stop**, or **Escape** in the field, stops the agent and its sub-agents.
- **The lines in green open.** They show what the agent thought, which tools it used, on what, and what they gave.
- **When the agent changes a file**, the conversation shows the lines that changed. **Open in Changes** opens the file in the **Changes** tab, on its branch. A new file is a line that opens.
- **When the agent asks a sub-agent**, a line says so, with **Running** while it works. Open it to follow what the sub-agent does, and to read its answer. What it asks you shows at the end of the conversation.
- **When you click a button such as Implement this fix**, devaim writes the message for you. It shows as one line. Open it to read the whole text.
- **New conversation**, under the field, starts again from nothing. devaim asks **Shall we start?** Click **Start**, and the agent follows the brief of the project. Or write your first message: the agent reads the brief, then does only what you ask. The last conversation stays in **Settings → History**.
- **Pictures, videos and sounds** show in the conversation. They are those that you send, and those that a tool gives, such as a screenshot. Those of the project show too, once the agent names them. Click a picture to see it large.
- **Nothing from the web loads by itself.** An address can send out what the agent has read. devaim shows it, and you click **Load it from** to see the picture.
- **When the agent asks for a permission**, a card shows the command or the file. **Allow once** and **Deny** are for this time. **Always allow** holds for the whole repository. **Deny and say why** lets the agent go on another way.
- **When the agent asks a question**, choose an answer, or write your own. **Dismiss** stops the agent.
- **Restart the agent**, the arrow under the field, starts it again on the same conversation. Use it after a change in **Settings**, or when **Stop** does not work.
- **Plugins of OpenCode** that change how it looks in a terminal have no effect in this tab.

### The work of the agent

The top of the **Agent** tab tells what the agent does, wherever you are in the conversation:

- **The state**: the agent works, waits for you, or is done. Beside it is how long its work has lasted, with the time that it waited for you.
- **The steps** of its work, for a task of 3 steps or more. A step that is done has a check, and the one of now is in bold. Some models never give their steps. You can turn the steps off in **Settings → Agent → Language and agents**.
- **The files** that the branch of the project changes, with the lines added and removed. Click them to open **Changes**.
- **The context**: how much of the conversation the model holds. When it is full, the agent goes on from a summary.
- **The cost** of the conversation, with its sub-agents, at the prices that OpenCode knows. It does not show with a free model or with a Claude plan.

The arrow on the right minimizes all this to one line. Each project remembers your choice.

## Changes

The **Changes** tab shows what changed in the worktree. The control at the top gives three views:

- **Uncommitted** lists the files changed and not committed yet.
- **Whole branch** lists the same files, then those that the commits of the branch change since it left the base branch.
- **By commit** lists the commits of the branch, newest last, without the merge commits. Choose a commit to see its files.

The file tree shortens chains of folders. Use the controls above the files to fold or unfold all folders, or to show a flat list of paths.
A folded folder shows the total number of comments on its files. The filter finds filenames and paths, and opens the folders of matching files.
Clearing the filter restores the previous folds. The project remembers your choice of tree or flat list.

Click a file to see its diff:

- The code is in color, in the language of the file. The name of that language shows beside the path.
- Each line has its number before and after the change.
- The arrow keys, **Page Up**, **Page Down**, **Home** and **End** move between the lines.
- A change in a very long file, or in a language that devaim does not know, shows without colors.

Check **Viewed** in the diff header to mark the version you reviewed. The progress bar counts the files that match your filter, even in folded folders.
Marks stay on this computer when you close devaim. When a refresh finds a different patch, the file becomes unviewed.

Use **Previous file** and **Next file** in the diff header to follow the visible file order. The controls pause while the selected file is hidden.

You can comment on a line for the agent, in any view:

1. Move the pointer over the line and click **+**, or press **Enter** on the line.
2. Write your comment, then click **Add the comment** or press **Ctrl+Enter**. On a Mac, press **Command+Enter**.
3. Click **Send 2 comments to the agent**, above the views. The agent gets all the comments in one message. It changes the code and commits. It pushes only if the branch has an open pull request.

What happens to your comments:

- They stay on this computer until the agent has them, even if you quit devaim.
- A comment that is still open in its editor is not sent.
- A comment follows its line when the agent changes the file. Once the line is gone, the comment shows above the diff, with the old line.
- **Whole branch** shows all of them, and counts them for each file. When nothing changes in a file any more, it goes to **Other files with comments**.
- When the project has several branches, the button sends the comments of the branch that you see. Each branch keeps its own.
- When you move the project to another branch, the comments on the old one no longer show.

Above the views, a card shows the pull request of the branch, with its CI and its review. **Open on GitHub** opens it in your browser.

- When the branch has changes and no pull request, click **Ask the agent to open the pull request**. The agent commits what is left, pushes the branch and opens it. The card shows it within a minute.
- Once the pull request is merged or closed, its lines take no new comment. The files that are not committed yet still do. You can still send the comments that you wrote before.
- When the branch then gets a new commit, the button is back for a new pull request. Every line takes comments again.
- A DRI project has no such button. When its branch has a pull request, the card shows it.
- The card needs the GitHub CLI, signed in, and a repository on GitHub. When devaim cannot read GitHub, the reason shows above the card.

The tab opens on **Whole branch** once the branch has commits, and on **Uncommitted** until then. When you choose a view, devaim keeps it for the project.

When the project has several branches, a dropdown above the card chooses the one that you see:

- It has two tabs: your pull requests, and the branches without one. The search looks in both, for a number, a title or a branch.
- Each pull request shows one state, the most urgent one first, such as **CI failed**. Those merged or closed come last.
- A red dot on the dropdown says that another branch needs you: its CI failed, or it has comments to send.
- devaim opens the tab on the branch that you chose last.

A branch can be stacked on another one: its pull request is based on that one, or the agent started it from there.

- **Whole branch** and **By commit** then show the work of that branch only, without the one below it. The card says where the branch is in its stack.
- When you send comments on a branch that has others stacked on it, devaim lists them first. If you go on, the agent makes your changes, then merges them into each branch of the list. It does not rewrite the commits already there. **Cancel** sends nothing.
- **Ask the agent for another pull request**, at the end of the dropdown, asks for the next one on top of the stack. A DRI project does not have it.
- An open pull request of yours can be in the stack while its branch has no worktree here. devaim marks it **Outside this project**, and shows its files as GitHub has them. Before your comments change it, devaim warns you and asks if you want to go on.

While the tab shows, devaim reads the files every 5 seconds, and GitHub every minute. The arrow at the top right reads both at once. The time beside it, such as "2 min. ago", says when devaim last read GitHub. **Git tree**, **Mockups** and **Settings → History** have the same arrow.

## Move a project

**Move** is the folder with an arrow in the project header. It moves the project to a new branch of any configured repository:

- devaim suggests a branch from the project, refuses the base branch or a branch used by another project, creates the new worktree, copies `.devaim/` into it, moves the agent's OpenCode session so the conversation stays intact, and restarts the agent, setup command and running scheduled tasks in the new folder.
- Once moved, devaim offers to delete the old worktree and its branch (and any extra tracked worktrees/branches) if they have no uncommitted change and no commit missing from the remote. Otherwise it keeps them and explains why.
- If a step fails, the project stays on its old folder and devaim removes the new worktree it created.

## Delete a project

**Delete** is the red trash can in the project header. It stops the agent, the terminals and the scheduled tasks running in the project, offers to delete any clean, pushed extra worktrees and branches tracked by the project, then removes the project's worktree folder. The main branch stays in the repository. If the worktree has changes that are not committed, devaim lists them and asks again.
