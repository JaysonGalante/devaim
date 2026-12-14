# Feature implementation

## Walkthrough: from the decisions to the review

1. **Create the project.** In **New project**, pick the issue and choose **Feature implementation**.
2. **Answer the questions.** In the **Agent** tab, the agent asks you about each open decision, one at a time, with its recommended answer. Your answers go to the **Decisions** tab.
3. **Approve the plan.** The agent proposes a plan and waits for your go before it changes code.
4. **Follow the stack.** The **Git tree** tab shows your pull requests and their review status.
5. **Run the reviews.** In the **Review** tab, run each review, then read its report.

## Decisions

Before it plans, the agent asks you about each decision the issue leaves open: one question at a time, with its recommended answer. It writes each decision in `.devaim/decisions.md`, which the **Decisions** tab shows.

## Git tree

![The pull request stack of a feature](../images/en/git-tree.png)

The **Git tree** tab shows:

- your **pull request stack**: the pull requests built on top of each other, their draft and review status, and the branch of this project;
- the **commits** of the stack on top of the base branch, and how far this branch is ahead or behind.

## Reviews

![The four reviews of a feature](../images/en/review.png)

The **Review** tab runs one review per review skill of feature projects, each in its own OpenCode session. Choose them in **Settings → Skills**. By default, there are four:

| Review              | What it checks                                        |
| ------------------- | ----------------------------------------------------- |
| Functional review   | The change in the running app, as a user would        |
| Accessibility check | Each changed UI component, against WCAG 2.2 AA        |
| Fresh review        | The pull request, with fresh eyes                     |
| UI regression hunt  | The regressions the branch can cause on other screens |

Click **Run**, follow the session, then open the **Report**. A review needs its skill. Choose the skills of feature projects in **Settings → Skills**.

To let a review use a browser, add a browser connector first: see **Settings → Connectors**.
