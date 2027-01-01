# Changelog

All notable changes to devaim are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Ask the agent read-only questions from **Quick prompts** in the sidebar, with or without a project. Resume them from History or send a conversation to a project as context.

## [0.11.0] - 2026-12-29

### Added

- **Overview**, the house at the bottom of the sidebar, shows all your projects by what you have to do with them. It has three groups: **Needs your attention**, **Agent working** and **Ready / In review**. They follow the agents, the CI and the reviews by themselves.
- Each project that needs you has one button, such as **Pick a fix** or **Review failure**. It opens the project on the right tab. **Open PR** opens the pull request of the others.
- The number on the **Overview** button says how many projects need your attention, whatever you look at.
- devaim keeps a log of its errors on your computer, and never sends it. **Help** has a button that opens its folder. When devaim itself fails, it says so and offers to restart. When its window stops working, devaim offers to reload it, and your agents go on.
- **Changes** shows the code in color, for more than 120 languages, such as TypeScript, Vue, Python and Terraform. The colors stay easy to read on the lines added and removed.
- In **Changes**, the name of the language shows beside the path of the file, with a dot in its color.
- **Settings → Appearance** has 32 themes for the code of **Changes**, such as Dracula, Nord, Tokyo Night and Solarized. A preview shows each one in 40 languages and frameworks. **Auto**, the default, follows the light or dark theme of devaim.
- You can change the colors of each theme of the code, and make your own. A theme that you changed can go back to its own colors.
- You can export a theme of the code to a file, and import one that someone gives you.
- The **Agent** tab shows your conversation with the agent, in place of a terminal. The answers are formatted text, and each thought or tool opens to its details.
- When the agent asks for a permission, a card shows the whole command, with **Allow once**, **Always allow**, **Deny** and **Deny and say why**. A question shows its options.
- In your message, type `/` for the commands and the skills, and `@` for the files of the project. **Attach** adds files and pictures of your computer, and so does a drop or a paste.
- The conversation shows the pictures, the videos and the sounds that you send, that a tool gives, or that the agent names. An image of the web loads only when you click.
- A message takes videos and sounds.
- In the **Agent** tab, each file that the agent changes shows its diff. **Open in Changes** opens it in the **Changes** tab.
- A sub-agent is one line, which opens to what it was asked, what it does and its answer.
- The top of the **Agent** tab tells what the agent does: its state, its steps, the files changed, the context used and the cost. An arrow minimizes it to one line.
- **Settings → Agent → Language and agents** has a box that turns off the steps of the agent's work. With some models, they take a few more requests.
- A message that devaim writes for you, such as **Implement this fix**, is one line that opens to its text.
- A button under your message chooses the agent: **Build**, **Plan**, or one of your OpenCode config.
- **New conversation** starts again from nothing. devaim asks **Shall we start?** before the agent does anything. The last conversation stays in **Settings → History**.

### Changed

- The first time, devaim opens on the **Overview**. It also does when the project that you saw last is gone, and once you delete the open project. Before, it opened the latest project and started its agent.
- The header of a project shows the model and the effort on one button. Click it to change them, as in **New project**. When the model cannot run, the button has a warning icon.
- devaim has a new logo: a chevron and a dot in the middle of a green target, with soft colors.
- On Linux, devaim installs its icon in the usual sizes, from 16 to 512 pixels, and no longer in one large size only.
- The search of an issue, a card, a session or a memory ignores the accents and the apostrophes: "resume" finds "résumé".
- A message sent while the agent works waits for its next step, and **Cancel** takes it back.
- A change of the model, the effort, the auto mode or a connector applies by itself, without a restart of the agent by hand.
- **Settings** groups its 13 screens into 7 entries with icons and subtitles, with **About** pinned at the bottom. **Models**, **Agent** and **Accounts & Import** switch between screens with tabs at the top.

### Fixed

- Deleting a scheduled task that runs stops its run, with every program it started. The run went on with nothing to show it, then devaim showed an error. The confirmation says that the run stops.

## [0.10.0] - 2026-12-27

### Added

- You can add images to a Confluence page in the editor of devaim. **Push to Confluence** sends them, with their caption.
- **Changes** has three views: **Uncommitted**, **Whole branch** and **By commit**. The work of the agent no longer leaves the tab once it is committed.
- In **Changes**, each file and each commit shows how many lines it adds and removes.
- In **Changes**, the diff shows the number of each line. The arrow keys move from line to line, and screen readers say which lines are added or removed.
- In **Changes**, you can comment on any line for the agent, with the mouse or the keyboard. **Send comments to the agent** sends them all in one message. The agent then changes the code and commits.
- Your comments stay on this computer until the agent has them. They follow their lines while the agent changes the files, also while you write.
- **Changes** shows the pull request of the branch, with its CI and its review. You see there when it is a draft, merged or closed. **Open on GitHub** opens it in your browser.
- When the branch has no pull request yet, **Ask the agent to open the pull request** does it in one click. The agent commits, pushes the branch and opens it.
- When a project has several branches, a dropdown in **Changes** chooses the one that you see. It lists your pull requests and the branches without one, with a search. It takes the place of the **Branch** picker.
- A red dot on that dropdown says that another branch needs you: its CI failed, or it has comments to send. devaim opens **Changes** on the branch that you chose last.
- In **Changes**, a branch stacked on another one shows its own files and commits only. The card says where it is in its stack.
- When you send comments on a branch that has others stacked on it, devaim lists them and asks first. The agent then updates them too, with a merge, without rewriting their commits.
- **Changes** also lists your open pull requests that are in the stack without a worktree here, marked **Outside this project**. devaim warns you before your comments change one of them.
- **Ask the agent for another pull request** asks for the next one on top of the stack.
- **New project** has two steps. The first one asks what you work on: an issue, a card, a link, a number or a title. The second one asks for the kind of project.
- **New project** suggests a kind of project from the type or the labels of the issue, and says why. You can choose another one.
- In the first step of **New project**, press Ctrl+Enter, or ⌘+Enter on macOS, to create the project at once. When something is left to choose, such as the kind, the second step opens.
- **New project** has new keys: the up and down arrows choose an issue, and the keys 1 to 4 choose a kind of project.

### Changed

- The agent of your project starts sooner when you open devaim. devaim keeps the list of models from the last time, and reads it again in the background.
- The main buttons, the checkboxes, the radio buttons, the switches and the tabs take the green of the devaim logo. Links and the keyboard focus are sky blue.
- A link inside a sentence is underlined. Only its color told it.
- On Linux, the title bar and the **File**, **Edit**, **View**, **Window** menu bar are gone, which leaves more room for your project. Their shortcuts still work.
- On Linux, the window buttons are at the top of the page, on the side that your desktop puts them. They follow the theme.
- On Linux, the actions of a project go below its title in a narrow window. They left almost no room for the title.
- **Refresh** is now an arrow with the time of the last read, such as "2 min. ago". While devaim reads, the arrow turns. **Changes**, **Git tree**, **Mockups** and **Settings → History** have it.
- **Refresh from source**, **Sync now** and **Check now** have the same arrow. It turns while they work.
- In **New project**, your GitHub issues and your Trello cards are in one list, which you filter as you type.
- When you have connected neither GitHub nor Trello, **New project** says so in one line, with a link to **Settings**.
- The split between the documents and the terminals is the same in every project.
- **Scheduled tasks**, **Settings** and **Help** are icons in one row under your projects, which leaves more room for the list. Point at an icon to read its name.
- **Move** and **Delete** are icons at the end of the header of a project, which leaves more room for the title.

### Fixed

- **Implement this fix** no longer approves a command that the agent asks permission for. The permission stays for you to answer, and the agent then reads your choice.
- When the agent does not take the fix that you chose, the dashboard says so.
- A review says **Finished** once its agent and its sub-agents are done. It said **Running** until you quit OpenCode in its session. The session stays open, and the review runs again when you write in it.
- **Run again** asks first only while the agent of the review works. It asked almost each time.
- On Linux, a press on **Alt** alone in a terminal does nothing. It took the next letter that you typed.
- **Settings → Model providers** no longer lists the account of an MCP server, such as Datadog, as a model provider.
- In **Settings → Model providers**, screen readers name the provider of each card and of each button. Many buttons shared a name, such as **Sign in**.
- In **Model providers**, the reason of a failed change shows in the card of its provider. It showed above all the cards, often out of view.
- In **Model providers**, screen readers say when a provider is connected or disconnected. After **Disconnect**, the keyboard focus goes to the title of its card.
- A second press of **Paste key from clipboard** or **Disconnect** does nothing while the first one runs. It ran the change twice.
- When devaim cannot read the model providers again, their cards stay, with the reason above them. The error replaced them.
- In the Markdown editor, the keyboard focus shows on the buttons of the toolbar. Nothing showed it.
- When the open project is in a folded folder, the folder name is green and bold. Only its color told it.
- The **Answered** questions of a DRI project stay open when the agent writes. The keyboard focus and the text that you selected stay too.
- On the dashboard of a DRI project, the time since the last update follows the clock. It stayed at "just now".
- When devaim cannot read the status of a DRI project, the dashboard says why, and keeps the last one.
- A long link on a dashboard goes on the next line. Before, it was cut.
- A screen reader now says whether a spec is filled, partial or missing.
- The Confluence pages of a DRI project show at once what the agent writes, and you can push it. It took a sync before.
- A Confluence sync keeps what you or the agent write in its pages while it runs. Before, it could replace that text without a word.
- A Confluence page with changes that you did not push stays in the list when someone deletes or moves it. It shows **Left** until you discard them. Before, the next sync deleted the changes without a word.
- **Done editing** no longer loses the text of a Confluence page. When devaim cannot save it, or must ask which version to keep, the editor stays and says why.
- The text that you typed right before devaim quits is there again, in the editor of its Confluence page.
- **Push to Confluence** and **Discard local changes** no longer leave a blank page when you click them in the editor.
- A double click on **Push to Confluence** pushes the page once. It asked twice, then showed an error.
- A long Confluence page and a long list of pages each scroll on their own, inside the card.
- When the first copy of the Confluence page of a project fails, you can link another page.
- **Push to Confluence** also sends the images that the agent adds to a page, or draws again. They must be PNG, JPEG, GIF or WebP files in the folder of the page. Before, an added image became a broken link, and the next sync deleted its local file.
- The images that a page already has on Confluence keep their size, alignment, caption and description after a push. The size that you give to an image in devaim does not go to Confluence.
- Before a push, devaim says how many elements the push removes. It no longer counts the images that stay.
- **Push to Confluence** no longer changes a code block that shows the HTML of an image.
- The first change in a Confluence page no longer rewrites the rest of its file.
- When devaim cannot read a Confluence page, or the list of pages, the card says why.
- In the Confluence pages, a click no longer loses the keyboard focus. After a push or a discard, it goes to **Edit**. The keyboard also scrolls the page.
- When the agent changes the page while devaim asks you to confirm, **Push to Confluence** and **Discard local changes** change nothing. The card says why.
- In **Settings → About**, **Check now** keeps the keyboard focus while it checks. The focus went back to the top of the window.
- A commit of the agent could fail when devaim read the changes at the same moment. It no longer does.
- In **Changes**, the diff of a new file no longer ends with an empty line that the file does not have.
- In **Changes**, a renamed file shows what changed in it. The whole file showed as new.
- When the move of a project or a folder by a drag fails, the sidebar says why. It said nothing.
- The sidebar keeps the keyboard focus when a project changes, and after you rename, move or delete a folder.
- The dialog of a folder stays open while devaim saves it. Closed too early, it left a folder that the sidebar did not show.
- In the dialog that moves a project, the branch is empty when devaim cannot suggest one for the repository that you choose. It kept the branch of the last repository.
- The dialog that moves a project keeps the keyboard focus while the project moves, and once the move failed. During the move, it no longer closes when you press Escape several times.
- The model of your last project shows at once in the next **New project** and in **Settings**. It showed after a restart only, and a save in **Settings** could undo it.
- When devaim cannot create a project, **New project** brings the reason into view. It was below what you saw.
- A branch name that you typed for one issue no longer stays for the next one. The repository that the issue comes from no longer stays either.
- **New project** stays open while devaim creates the project. Closed with Escape, it left a project that the sidebar did not show.
- When the setup of a project ends, the keyboard focus stays in the document or the shell that you type in. It jumped to the terminal of the agent.
- When auto mode, the model or the effort cannot be saved, it goes back to its saved value. The reason goes once a change works.
- **Open folder** says why the folder does not open.
- A double click on **Delete** in a project opens one dialog, not two.
- When you open another project while devaim deletes one, you stay on it. devaim opened the project that you created last.
- The offer to restart the agent goes once the agent started again, whatever button you used.
- A terminal shows its last lines again after the window got smaller while its tab was hidden.
- The keyboard focus is no longer lost after **Dismiss** or **Close** on a message of a project, or after **Restart** under a terminal.
- When devaim cannot read your projects or your folders at the start, it says which file and why, with **Try again**. The window stayed empty.
- When only the scheduled tasks cannot be read, devaim still opens, and **Scheduled tasks** says why. The window stayed empty.
- When a link does not open, a message at the top of the window says why. So does any other error that had no place to show.
- When you click a notification of your system while a dialog is open, the keyboard focus is no longer lost once the dialog closes.

## [0.9.0] - 2026-12-25

### Changed

- **Run again** asks first when the session of the review still runs. It used to stop that session without a question.
- devaim starts fewer OpenCode processes. Loading the models, signing in to a provider and preparing an agent now share one OpenCode server. That server starts no MCP server, and your agents keep theirs.

### Fixed

- The **Git tree** stays in place while devaim reads it again. It disappeared, and lost your place and the keyboard focus.
- When devaim cannot read the **Git tree** again, the error shows above it. It used to replace the tree.
- When **Remove from list** fails, the **Git tree** says why.
- After **Remove from list**, the keyboard focus goes to the next branch to remove.
- The **Git tree** follows the repositories and the GitHub account you change in **Settings**, without **Refresh**.
- The **Changes** tab keeps your place while it reads the files again. It lost the keyboard focus and the text you selected every 5 seconds.
- The **Changes** tab shows the files of a repository where git takes more than 5 seconds. It showed none.
- When devaim cannot read the changes, the files and the diff stay, with the error above them.
- When you choose another file or branch in **Changes**, the old diff no longer shows while devaim reads the new one. A diff starts at its top.
- **Changes** shows a path that starts with a dot as it is: `.editorconfig`, not `editorconfig.`.
- In the diff of **Changes**, a removed line that starts with `--` is red, and an added one that starts with `++` is green. Both were grey.
- Screen readers say what changed in each file of **Changes**, and which file is chosen.
- **Investigation** and the report of the functional review keep the text they have not saved yet. It could be lost when you moved the project, quit or changed the language.
- **Investigation** and the report of the functional review no longer replace what the agent has just written. devaim reads the file before each save, and asks you which version to keep.
- In **Investigation** and in the report of the functional review, the cursor and the selection stay in place when the agent writes. The cursor jumped to the end.
- In **Investigation** and in the report of the functional review, an undo no longer removes what the agent wrote.
- In **Investigation**, the question about the version of the agent goes away once the file is back as it was.
- **Investigation** tries a failed save again every 5 seconds. It waited for your next change.
- When **Investigation** cannot read its file, it tries again each time the tab shows. The error stayed until devaim restarted.
- An image that you add to **Investigation** is stored with the project. It stopped working once devaim closed, and the agent never saw it.
- **Investigation** and **Decisions** show the images of the `.devaim` folder that their text links. They were broken.
- **Investigation** leaves the parts that you do not edit as they are in the file. Your first edit wrote the whole file again.
- Screen readers say when **Investigation** waits for your choice.
- **Issue**, **Decisions** and the reports of the reviews keep the text you selected and the keyboard focus when their file changes. They also say why they cannot read it.
- **Refresh from source** is greyed out while it runs, and its error goes away with the next refresh.
- **Issue** shows the new image when one replaces another of the same name. It kept the old one.
- In the report of the functional review, **Preview** no longer replaces what the agent wrote while devaim asks which version to keep. It no longer loses your text when a save fails.
- When you open the report of the functional review again while devaim publishes it, it still says **Publishing…**. It offered to publish again, which posted a second comment.
- When devaim cannot publish the report of the functional review, the reason is still there once you come back to it.
- A double click on **Publish on the issue** opens one dialog, not two.
- The dialog that publishes the report counts the screenshots again when the agent changes the report. It kept the old number.
- In the report of the functional review, **Edit** and **Preview** keep your place. Each one went back to the top.
- The time after **Last published** is right each time the report shows. It could still say "just now" hours later.
- A review says **Running** as soon as you run it, and after **Restart** in its session. When it cannot start, it says **Not run**. It said **Finished** in all three cases.
- The list of reviews stays when devaim cannot read it again, with the reason above it. It disappeared, so you could not open another session.
- A review that you ran stays in the list when you turn its skill off, so you can still open its session.
- The reports of the reviews show their images. Only the report of the functional review did.
- **Report** leaves a report that is already open as it is. It went back to the top, and closed the editor.
- Screen readers name the review of each button, and say which session or report is open.
- A review, or a sign-in in **Settings**, uses the whole height of its terminal when it runs again. It could start two rows short.
- The arrow keys work as soon as the **Mockups** tab opens. You had to click the mockup first.
- In **Mockups**, **Refresh** keeps the file and the mockup on screen. It went back to the first ones.
- **Mockups** no longer shows the mockups of one Figma file under the name of another.
- **Mockups** shows a Figma link that is added after the tab opens, without **Refresh**. It also says why it cannot read the links.
- In **Mockups**, the arrow keys scroll a mockup in **Actual size** once Tab gives it the focus. Screen readers say which mockup of the list is on screen.
- On the dashboard of a bug, two connectors that you turn off quickly are both saved. Only the last one was.
- On the dashboard of a bug, a switch goes back when devaim cannot save the connector. The dashboard says why.
- A double click on **Implement this fix**, or the Enter key held down, sends the fix once. When devaim cannot send it, the reason shows on the fix, not above the list.
- The **Details** of a fix change when the agent changes the fix. They kept the old text. They also say when the agent removed it.
- The dashboard of a bug no longer shows "0% Low" when the agent has not rated its confidence yet.
- On the dashboard of a bug, the time since the last update moves as time goes by. It stayed the same until the agent wrote again.
- The dashboard of a bug keeps the text you selected when the agent writes. It keeps the keyboard focus when devaim lists the connectors again.
- When devaim cannot read what the agent says of a bug, the dashboard says why.
- Screen readers say which fix each **Implement this fix** button is for.

## [0.8.0] - 2026-12-23

### Changed

- The default repository is now `~/git/app`, with the base branch `main` and no setup command. It used to be another folder, with the base branch `dev` and a setup script. A repository with no saved path, base branch or setup command now gets these new values, so check **Settings → Repositories** after the update. Repositories saved with their own values do not change.

### Fixed

- The list of notifications stays open when a new one arrives. It closed, and marked the new one as read before you saw it.
- A click on the title of the list of notifications no longer closes it.
- Escape closes the list of notifications when it is empty.
- When devaim cannot read or clear the notifications, the list says why.
- In **Scheduled tasks**, the keyboard focus stays on the button you use. It was lost after **Pause**, **Run now** or **Save**, and every minute.
- A double click on **Create task** creates one task, not two. The dialog stays open until the task is saved.
- When devaim cannot read or change a scheduled task, or read its log, the screen says why. The message scrolls into view in a long list.
- A weekly task can be created again after you type part of a date under **Once**.
- The log of a scheduled task stays closed once you close it, and scrolls into view when you click **Log**.
- An open log follows the run of its task. It kept the previous run until the new one ended.
- A scheduled run that fails before it starts opens its log, with the reason.
- A scheduled task needs a name and a prompt, not only spaces, and a date in the future.
- Editing a task whose project was deleted no longer moves it to the repository.
- A task that has run once becomes active again when you give it a new date.
- A change made while a list first loads now shows in that list, such as an MCP server added in **Settings → Connectors**. It was missing until the screen showed again.

## [0.7.0] - 2026-12-22

### Added

- The **Issue** tab and `.devaim/issue.md`, which the agent reads first, now hold the whole issue:
  - A GitHub issue lists its type, its state (with why it was closed), its author, its assignees, its milestone and its dates.
  - Then a **Relations** section lists the parent issue and the sub-issues (with how many are closed). It then lists the issues that block this one, the ones this one blocks, and the linked pull requests.
  - Reading the type, the parent, the sub-issues and the issues that block it or that it blocks needs GitHub CLI 2.94 or later. With an older `gh`, the section says so.
  - When `gh` cannot read the facts and the relations for another reason, devaim still reads the issue as before. One such reason is a token without access to pull requests. The section then gives the answer of `gh`.
  - A Trello card lists its list, its members and its due date.
- devaim now downloads the images that GitHub hosts in an issue and its comments (`github.com/user-attachments/assets/…`) into `.devaim/issue-media/`, as it already did for Trello. So the agent and the **Issue** tab see the mockups and screenshots of a private repository. devaim sends the token of the GitHub CLI to `github.com` only; images on other sites stay links.

### Changed

- devaim reads every comment of a Trello card, not only the latest 100.
- **Refresh from source** renames the project when its issue or card was renamed. The sidebar, the workspace heading, the notifications and the agent's brief take the new title. The branch and the folder keep their names.
- In **Settings → History**, when a session cannot be deleted, the sessions stay listed and the reason shows above them. The error used to replace the list until you refreshed it.
- **Settings → Accounts**, **Model providers**, **Connectors** and **Repositories** now keep what you typed when you leave the section and come back. **Accounts**, **Model providers** and **Connectors** also keep their cards on screen while they refresh. Across **Settings**, most buttons now keep the keyboard focus while their action runs.
- devaim's own skills (the three fundamentals and `fresh-review`) come with the app and change when it updates. devaim no longer syncs them from GitHub, and **Settings → Skills** shows them as **Comes with devaim**. Skills you add from GitHub keep syncing.

### Fixed

- `investigate-bug`, `functional-review`, `accessibility-check` and `ui-regression-hunt` no longer show **Not found** in a repository that has no copy of its own. devaim now ships a generic version of each, written for any repository and any model. A copy in the project's `.claude/skills` still wins.
- The facts at the top of the **Issue** tab show one per line, instead of running together into one line.
- In **Settings → Notifications**, when a switch cannot be saved, it now turns back and the section says why. It used to stay where you put it, with no message. Turning a second switch before the first is saved no longer loses the first.
- In **Settings → Import**, the Import button stays off until you check an item. When Claude Code held nothing devaim could import, it used to ask to import 0 items, then show an empty "Import done" card.
- When you import from Claude Code after opening **Settings → Language and agents**, the section now shows the imported effort and auto mode. Saving the section no longer undoes them.
- In **Settings → About**, when **Check for updates automatically** cannot be saved, the switch now turns back and the section says why. It used to stay where you put it, with no message.
- In **Settings → Accounts**, saving a Figma, Trello or Confluence token or setting now updates its card at once. It used to change only the next time the section showed.
- In **Settings → Accounts**, an empty token field no longer says its token is saved after you save another field of its form.
- When **Settings → Accounts** and **Settings → Model providers** both run the Claude sign-in, both terminals now show it to the end. The first one used to stop updating.
- In **Settings → Memories**, **Share my memories with the agents** now shows on after an import from Claude Code turned it on. This holds even when the import failed on a later item. It used to show off.
- In **Settings → Memories**, when **Share my memories with the agents** cannot be saved, the switch now turns back and the section says why. It used to stay where you put it, with no message.
- In **Settings → Memories**, a memory that cannot be opened or deleted now says why. The editor used to stay as it was, with no message.
- In **Settings → Memories**, the search finds a memory with no name by the file name that the list shows.
- In **Settings → Repositories**, **Set as default** and **Remove** no longer empty the form you are filling in.
- In **Settings → Model providers**, when the Google Cloud project of Vertex AI cannot be saved, the section now says why. It used to fail with no message.
- In **Settings → Model providers**, when a step of a sign-in fails, the reason now shows above the buttons of the dialog. It used to show under them, with its top edge hidden.
- In **Settings → Connectors**, when devaim cannot write a change after you closed the Edit form, the section now says why. The message used to go to the closed form, where you could not see it.

## [0.6.0] - 2026-12-17

### Changed

- The built-in review `fresh-review` of feature projects is now one of devaim's own skills, like the fundamentals: devaim ships it in the app and keeps it up to date from the `skills/` folder of its repository, so it no longer needs a Claude Code plugin, and it shows **Found** in **Settings → Skills**. It works with any model: its reviewers run as subagents of the agent, and it reads the repository's `AGENTS.md` as well as its `CLAUDE.md`. Turning it off still works as before.

## [0.5.0] - 2026-12-16

### Added

- **Settings → Connectors** now lets you **Edit** and **Delete** MCP servers defined in your global OpenCode config. Editing updates the name and command or URL with the same field validation as adding, while keeping hidden entry keys (environment variables, headers, on/off state and extra keys) and the rest of the config file and connector order untouched; deleting asks for confirmation and restores **Add** on deleted recommended browser connectors. Projects that turned a connector off keep it off when renamed and drop it when deleted; Claude Code and project-config connectors stay read-only with a hint pointing to where they are defined; uneditable or commented config files show the path and manual entry; running agents keep their connectors until the next agent or review starts, with WCAG 2.2 AA focus return after edit or delete.

### Fixed

- Deleting a project, a folder with projects, or extra tracked branches now works even when a project folder is no longer tracked as a git worktree (for example after an interrupted `git worktree remove` removed `.git/worktrees/<name>`): devaim detects the untracked folder without crashing `fetchUncommittedFiles`, warns that git no longer tracks it and its changes cannot be checked, removes the folder and runs `git worktree prune` once confirmed, and finishes cleaning up leftover files when `git worktree remove` fails partway — showing both the git error and the exact blocking file while keeping the project for retry if a file still blocks removal. Before removing a project folder, devaim now stops every process started by the project's terminals, including detached or surviving child processes (MCP servers, language servers and watchers).
- Starting a new project's agent or a review from the **Review** tab no longer races OpenCode's provider plugin startup and falls back to a free OpenCode model (such as `opencode/deepseek-v4.1-flash-fast`) with `Model unavailable`. Once the model list has settled and validated that the saved model and effort are available, devaim creates the OpenCode session itself, sets the project's model and effort on that session the same way as on a resume, saves the main agent session ID on the project, and then starts OpenCode on that session with the first prompt — so OpenCode never sends a prompt to any other model, even when free models appear first.

## [0.4.0] - 2026-12-16

### Added

- Projects now track every extra branch and worktree created by the agent, via `.devaim/branches.json` (documented in the agent instructions) and OpenCode `session.moved` events (marking where the agent works while keeping the project's main folder). **Git tree** shows all tracked branches (stacked or side by side, local or pushed, across any configured repository) with pull request/review states, flags gone worktrees with a **Remove from list** action, **Changes** adds a **Branch** picker, and **Delete**/**Move** offer to clean up safe extra worktrees and branches.
- **Move** on a project moves it to a new branch of any configured repository: devaim creates the worktree, copies `.devaim/`, moves the OpenCode agent session to keep the conversation, restarts terminals, setup and running scheduled tasks in the new folder, offers to delete the old worktree and branch only when clean and pushed (otherwise keeps them and explains why), and rolls back the new worktree if any step fails.
- **Settings → Repositories** manages a list of repositories, each with its path, worktree folder, base branch and setup command, with one default repository. Existing single-repository settings become the first and default entry automatically, and devaim refuses to remove the default repository or one still used by a project. The **New project** dialog has a repository picker that auto-matches GitHub issue links against each repository's `origin` remote (or warns with a link to Settings if unmatched), resolves short `#number` references against the chosen repository, and runs each project's worktree, setup, branch suggestions, Git tree, agents, reviews, terminals and scheduled tasks against its own repository.

### Changed

- Memories now belong to devaim (`memories/` inside devaim's user data folder) instead of Claude Code's per-repository folder, so they work without Claude Code installed and are shared across every model, every configured repository, and every project or scheduled task when sharing is enabled. **Settings → Import** now copies Claude Code memories into devaim without overwriting existing devaim memories or modifying `~/.claude`, and upgrading users with memory sharing enabled have their Claude Code memories migrated once automatically.
- On the dashboard of a DRI project, **Specs** and **Questions left to answer** stop growing at 40% of the window height. A longer list scrolls inside its own box, and the rest of the dashboard stays in place. Tab reaches each box, named by its title and count, and the arrow keys scroll it. When the agent updates the status, the box keeps its focus and its scroll position.

### Fixed

- Trello card and Confluence page images now download with authentication into `.devaim/` so they render in the **Issue** and **Confluence pages** panels and stay accessible to the agent (and **Refresh from source** re-downloads updated Trello images). Confluence tables with `<colgroup>` or multi-paragraph cells now convert cleanly into GFM Markdown tables, and wide tables, code blocks, images, and long links stay contained within their panel without overflowing.
- In **Settings → Model providers**, clicking **Sign in** on ChatGPT, GitHub Copilot or another OpenCode provider now opens an in-app sign-in dialog targeting that provider directly (supporting OAuth, device-code / enterprise prompts, or API key entry) instead of restarting a generic terminal at the bottom of the page. API-key provider cards also offer an **Enter key** dialog alongside **Get a key** and **Paste key from clipboard**.
- Starting a new project's agent (including after deleting an Ollama model) now locks OpenCode to the project's chosen model provider and checks that the saved model and effort are actually available before launching, instead of letting OpenCode silently fall back to another model such as a free OpenCode model. Efforts that a model or the installed Claude Code CLI does not support (such as `xhigh`) are no longer offered in the effort picker and are cleared from the default model, existing projects, and scheduled tasks, while deleting an Ollama model leaves projects and defaults on other providers unchanged.

## [0.3.0] - 2026-12-14

### Added

- **Claude subscription** in **Settings → Model providers**: with a Claude Pro, Max or Ultra plan, the agents, the reviews and the scheduled tasks run Claude through your Claude Code login, with the Claude Agent provider of OpenCode, and the usage counts against your plan. Three steps install Claude Code, sign you in with `claude auth login` and connect OpenCode. devaim stores no Claude token, and finds `claude` even outside the PATH of the app. A Claude API key saved in devaim no longer reaches Claude Code, and the card warns when `ANTHROPIC_API_KEY` from your environment would bill instead of the plan. The Claude API card now points the Pro, Max and Ultra plans there.
- A switch on each card of **Settings → Model providers**, and on **Ollama** in **Settings → Local models**, turns a provider off and back on without losing its sign-in, key or connection. The agents, the reviews and the scheduled tasks stop using it, and its models leave the model lists. A project, the default model or a task on one of its models says so: the agent waits until you pick another model, and a scheduled run fails with the reason in its log. The free models of OpenCode, which send your prompts to third parties, are now off unless you turn on **OpenCode free models**: once on, they sit in every model list and can become the OpenCode default.

### Changed

- devaim runs OpenCode 2.5.1 instead of OpenCode 1, with each agent, review and scheduled task on its own OpenCode server that ends with it. The sessions, sign-ins and connectors of OpenCode 1 keep working: the Claude models of Vertex AI move to the `google-vertex` provider of OpenCode 2, an effort that a model no longer offers is dropped, and the global OpenCode config stays readable by OpenCode 1. A resumed agent takes the model and the effort of its project. **Add an MCP server** in **Settings → Connectors** is a form now. Stopping the agent with Escape no longer notifies an error.
- **Delete folder** deletes the folder and everything inside, instead of moving its projects and subfolders up one level. One confirmation counts the projects and subfolders, and lists the projects whose uncommitted changes are lost. Each project is deleted as with **Delete**: its worktree folder goes and its branch stays. If a project cannot be deleted, devaim deletes the rest and says why.

### Fixed

- When `XDG_CONFIG_HOME` or `OPENCODE_CONFIG_DIR` is set, devaim changes the global OpenCode config that OpenCode reads, in that folder, instead of `~/.config/opencode`: the MCP servers you add, the imports and the moved models reach the agents.
- macOS no longer says that devaim is damaged when you download it from a release. The first time you open it, click **Open Anyway** in **System Settings → Privacy & Security**: **Help → Getting started** shows the steps.
- Quitting devaim while a terminal starts, for example right after **Create project** or **Run**, no longer leaves devaim hanging and the terminal running.
- Quitting devaim no longer hangs when a program in a terminal ignores the hang-up signal, for example after `trap '' HUP` in the **Shell** tab. devaim gives it 1.5 seconds, then ends it with every program it started. Restarting a terminal and deleting a project end it the same way.
- Quitting devaim during a scheduled run no longer leaves the run going on its own: devaim gives it 1.5 seconds, then ends it with every program it started. The run shows as **Stopped**, not as failed, its log ends with the reason, and a notification behind the bell reminds you to run it again. A run due while devaim quits does not start, and shows as **Stopped** too. **Delete** on a project, and **Delete folder** on the folder that holds it, stop its scheduled runs the same way, without a notification, before deleting the worktree. A double click on **Run now** no longer starts the task twice.
- Quitting devaim during the setup of a project no longer marks the project as ready, or as failed with a notification: the setup runs again the next time you open the project, or devaim asks you to retry it. Deleting a project during its setup no longer notifies a failure either.
- Each tab strip is a single Tab stop, on its open tab, and the left and right arrow keys, Home and End move between its tabs. **Ctrl+Shift+Tab** from a terminal goes to the tab of that terminal, and from a review session to the **Session** button of that review.

## [0.2.0] - 2026-12-14

### Added

- In the **Review** tab, the report of the **Functional review** shows as a page with its screenshots, and **Edit** opens it in the editor, which saves the images you paste next to the report. **Publish on the issue** posts it as a comment on the GitHub issue, after you confirm, with its screenshots uploaded to the `devaim-reviews` branch so that they show on GitHub. **Update the comment** then edits that comment.
- **Settings → Appearance** offers a light theme next to the dark one. **System**, the default, follows the light or dark mode of the computer as soon as it changes. The terminals and the Markdown editor follow the theme, and both themes meet the WCAG AA contrast.
- **Settings → About** shows the version of devaim and says when a new release is out, with what changed. devaim checks at start and once a day with your `gh` sign-in, unless you turn the check off, and notifies each new version once. **Download and install** downloads the installer of your system, checks its size and opens it.
- A fourth project type, **Free project**, for any other work: a spike, a refactor, a chore or a question. It starts from an issue, a card or only a title, and its agent asks you what you want, with no fixed method.
- devaim runs on Ubuntu 24.04 (x64), with an AppImage and a `.deb` in each release. It installs the Google Cloud CLI and Ollama the Linux way, and keeps tokens in the system keyring.
- **Settings → Skills** sets the core skills of each project type, each used for the brief or as a review of feature projects. A skill comes from the project's repository, a GitHub folder or a Claude Code plugin. devaim checks the GitHub skills at start and every 6 hours, and downloads them again when they change.
- devaim ships its own skills, `investigation-fundamentals`, `feature-fundamentals` and `dri-fundamentals`: methods for the bug, DRI and feature types, in the `skills/` folder of its repository. The built-in skills can be turned off, not removed.
- Notifications when a scheduled run succeeds or is missed, when the agent marks an investigation as done, when the agent of a project finishes, and when a setup, a run or an agent fails. They show as system notifications when devaim is not in front, and behind a bell in the sidebar, with a switch per kind in **Settings → Notifications**.
- Vertex AI as the recommended model provider: install the Google Cloud CLI, sign in with your Google account and choose the project, with no key to copy. The agents, reviews and scheduled tasks get the project and region.
- Browser sign-in for ChatGPT, GitHub Copilot and OpenRouter. devaim runs the OpenRouter sign-in itself and saves the key it receives.
- **Get a key** and **Paste key from clipboard** for the providers that only give keys. The keys stay in the macOS keychain and devaim never shows them.
- **Details** on each fix of a bug investigation: the files to change, the steps, the tests and the trade-offs that the agent wrote, with **Implement this fix** at the bottom.

### Fixed

- The Markdown editors keep the last keystrokes when they close right after you type, for example on **Preview** or **Done editing**.
- The keyboard no longer stays stuck in a terminal: **Ctrl+Tab** leaves it for the next control, and **Ctrl+Shift+Tab** for the previous one. Tab and Escape still go to the program. This works in the Agent, Shell and Setup tabs, the review sessions and the terminals of **Settings**, and a line under a terminal shows these keys while it has the focus. The focus ring of a tab is no longer cut by the tab strip.
- In the **Review** tab, **Report** keeps the keyboard focus, and so does any button of the list when a review ends.
- When a built-in skill has not synced yet, the agent can read the copy shipped with the app.
- Primary buttons use a darker blue, so their white label reaches the WCAG AA contrast.
- The **Review** tab shows how many reviews it holds, and a scrollbar when they do not all fit.
- **Cancel** stops the download of a local model, with the mouse or the keyboard. A cancelled download leaves the list without an error, and a second **Download** of the same model keeps the running one.
- The status pills, the project type chips, the connector pills and the danger buttons on hover meet the WCAG AA contrast.
- A paused scheduled task keeps the WCAG AA contrast: it shows a dashed border instead of fading.
- The help page area is always a keyboard stop, named after the page for screen readers: Tab past the list of pages to reach it, then use the arrow keys to scroll.

### Changed

- The Anthropic card no longer suggests the Claude Pro or Max sign-in, which Anthropic does not allow in other tools.

## [0.1.0] - 2026-12-13

First release.

### Added

- Projects from a GitHub issue or a Trello card, each in its own git worktree with an OpenCode agent: bug investigation, DRI project and feature implementation.
- The issues and cards assigned to you, in the **New project** dialog.
- Nested folders to group the projects, with fold and unfold, drag and drop, and a **Move to…** menu.
- Per-project model, effort and auto mode, with a restart that keeps the conversation.
- Bug investigation: a dashboard with the confidence, the root cause, the possible fixes and the connectors, and a document editor for the investigation report.
- DRI project: a dashboard with the feature summary, the specs and the open questions; a copy of the Confluence page tree that you edit and push back after confirming; the Figma mockups, frame by frame.
- Feature implementation: a decisions round before the plan, the pull request stack, and four reviews: functional review, accessibility check, fresh review and UI regression hunt.
- Scheduled tasks, with missed runs and logs.
- Settings for accounts, model providers, local models with Ollama, MCP connectors, memories, agent history, languages and the repository.
- Recommended browser connectors for the agents: Playwright and Chrome DevTools.
- An import of memories, instructions, MCP servers, permissions, commands, subagents, plugin skills, effort and auto mode from Claude Code.
- English and French, for the app and for the agents.
- Help pages with walkthroughs and screenshots, in the app and in `docs/help`.
- A macOS DMG for Apple silicon. It is not signed or notarized yet.

[0.11.0]: ../../releases/tag/v0.11.0
[0.10.0]: ../../releases/tag/v0.10.0
[0.9.0]: ../../releases/tag/v0.9.0
[0.8.0]: ../../releases/tag/v0.8.0
[0.7.0]: ../../releases/tag/v0.7.0
[0.6.0]: ../../releases/tag/v0.6.0
[0.5.0]: ../../releases/tag/v0.5.0
[0.4.0]: ../../releases/tag/v0.4.0
[0.3.0]: ../../releases/tag/v0.3.0
[0.2.0]: ../../releases/tag/v0.2.0
[0.1.0]: ../../releases/tag/v0.1.0
