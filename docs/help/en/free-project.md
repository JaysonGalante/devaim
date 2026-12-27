# Free project

## Walkthrough: from a title to the work

1. **Create the project.** In **New project**, type a title and press Enter. You can also pick an issue or a card, then choose **Free project**.
2. **Say what you want.** In the **Agent** tab, the agent reads the issue, when there is one, and the code, then asks you what you want, one question at a time.
3. **Follow the work.** The **Changes** tab shows the files the agent changes. The **Git tree** tab shows your pull requests and the commits of the branch.

![The second step of the New project dialog, from a title only: only Free project can be chosen](../images/en/free-project.png)

## Issue

When the project starts from an issue or a card, the **Issue** tab shows it. **Refresh from source** loads it again. A project started from a title only has no **Issue** tab, and its header shows **No issue**.

## Changes

The **Changes** tab shows what changed: the files not committed yet, the whole branch, or one commit. Click a file to see its diff.

## Git tree

The **Git tree** tab shows your pull request stack, and the commits of this branch on top of the base branch.

## Good to know

- Only a free project can start from a title only. The other kinds need an issue or a card.
- devaim names the branch after the title, for example `main-spike-cache-board-stats` with the base branch `main`. The branch cannot be the base branch: if the title gives no branch name, for example with no Latin letter or digit, type a branch name.
- The brief has no fixed method: the agent asks you what you want before it changes anything.
- Choose the skills of free projects in **Settings → Skills**. There is no built-in skill.
- The agent never posts on GitHub or Trello by itself. It opens a pull request once you ask it to, in **Changes**.
