# Feature implementation

## Walkthrough: from the decisions to the review

1. **Create the project.** In **New project**, pick the issue and choose **Feature implementation**.
2. **Answer the questions.** In the **Agent** tab, the agent asks you about each open decision, one at a time, with its recommended answer. Your answers go to the **Decisions** tab.
3. **Approve the plan.** In **Agent**, select **Build** before asking the agent to save the plan. Click **Review plan**, then **Approve and implement**. The steps show when you approved the plan and when the agent starts implementing it. A revised plan needs a new approval. If the run stops or fails, open the plan and click **Retry implementation request**.
4. **Follow the stack.** The **Git tree** tab shows your pull requests and their review status.
5. **Run the reviews.** In the **Review** tab, run each review, then read its report. Publish the report of the functional review on the issue.

The review shows the exact plan text below the preview. Approving a revised plan replaces an earlier request that is still queued. If the agent already received it, stop it or wait for it and its sub-agents to finish. To move the project while implementation is queued, take back the queued request first.

After reopening, a queued request may be waiting in an idle conversation. Open **Review plan** and click **Resume queued implementation** to start it.

## Decisions

Before it plans, the agent asks you about each decision the issue leaves open: one question at a time, with its recommended answer. It writes each decision in `.devaim/decisions.md`, which the **Decisions** tab shows.

## Git tree

![The pull request stack of a feature](../images/en/git-tree.png)

The **Git tree** tab shows:

- your **pull request stack** and every extra branch the agent tracks in `.devaim/branches.json` or moves its session to (`session.moved`), stacked or side by side, local or pushed, across any configured repository, with its pull request and review status;
- where the agent is currently working (**Agent here**) and any branch whose worktree was removed by hand (**Worktree gone**, with a **Remove from list** button);
- the **commits** of the stack on top of the base branch, and how far this branch is ahead or behind.

## Reviews

![The four reviews of a feature, and the report of the functional review with its screenshot](../images/en/review.png)

The **Review** tab runs one review per review skill of feature projects, each in its own OpenCode session. Choose them in **Settings → Skills**. By default, there are four:

| Review              | What it checks                                        |
| ------------------- | ----------------------------------------------------- |
| Functional review   | The change in the running app, as a user would        |
| Accessibility check | Each changed UI component, against WCAG 2.2 AA        |
| Fresh review        | The pull request, with fresh eyes                     |
| UI regression hunt  | The regressions the branch can cause on other screens |

Click **Run**, follow the session, then open the **Report**. A review is **Finished** once its agent and its sub-agents are. Its session stays open: write in it to go on, and the review runs again. **Run again** starts a new session. When the agent still works, devaim asks before it stops it. A review needs its skill. Choose the skills of feature projects in **Settings → Skills**.

To let a review use a browser, add a browser connector first: see **Settings → Connectors**.

### The report of the functional review

The report of the **Functional review** shows as a page, with the screenshots that the review saves in `.devaim/reviews/functional-review/`.

- **Edit** opens the report in the editor, and **Preview** shows the page again. Your changes are saved in `.devaim/reviews/functional-review.md`.
- **Publish on the issue** posts the report as a comment on the GitHub issue of the project. devaim first asks you to confirm, and names the issue and, when the report has screenshots, the `devaim-reviews` branch of the repository where it uploads them, so that GitHub shows them. The screenshots stay on that branch, even if the comment is edited or deleted.
- Then the tab links to the comment, and **Update the comment** replaces its text with the report. If the comment was deleted on GitHub, devaim says so and offers **Publish on the issue** again.
- An image that you paste or upload in the editor is saved in `.devaim/reviews/functional-review/`, so that it shows in the report and goes to GitHub with it.

![The confirmation before devaim publishes the report](../images/en/review-publish.png)

![The published report, with the link to the comment](../images/en/review-published.png)

Publishing needs the GitHub CLI, signed in. It is not offered for a Trello card or a project without an issue. The reviews never post anything themselves: only the button publishes.
