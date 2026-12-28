# Overview

The **Overview** shows all your projects on one screen, by what you have to do with them. It follows the agents, the CI and the reviews by itself.

## Open it

Click the house at the bottom of the sidebar. The number on it says how many projects need your attention.

devaim opens on the screen that you saw last. It opens on the Overview the first time, and when the project that you saw last is gone. Once you delete the open project, the Overview takes its place.

## The three groups

| Group                    | What it holds                                                                                            |
| ------------------------ | -------------------------------------------------------------------------------------------------------- |
| **Needs your attention** | The projects that wait for you: a question, a failure, or an answer to read.                             |
| **Agent working**        | The projects whose setup, agent or review runs. You have nothing to do yet, even when the CI has failed. |
| **Ready / In review**    | The other ones: a pull request in review, an agent at rest, or work already merged.                      |

## What needs your attention

Each of these projects has one button, which opens it where you act:

| The project says           | Its button          | What it opens                              |
| -------------------------- | ------------------- | ------------------------------------------ |
| **Waits for you**          | **Respond**         | The **Agent** tab                          |
| **A review waits for you** | **Respond**         | The **Review** tab, on that review         |
| **Setup failed**           | **See the setup**   | The **Setup** terminal                     |
| **Agent failed**           | **See the error**   | The **Agent** tab                          |
| **CI failed**              | **Review failure**  | The **Changes** tab, on that branch        |
| **Changes requested**      | **Read the review** | The **Changes** tab, on that branch        |
| **Investigation done**     | **Pick a fix**      | The **Dashboard** of the bug investigation |
| **2 open questions**       | **Answer**          | The **Dashboard** of the DRI project       |
| **Agent finished**         | **Read the answer** | The **Agent** tab                          |

When several are true, the project says the first one of this table.

## Good to know

- Click anywhere else on a project to open it as you left it. **Open PR** opens its pull request in your browser.
- **All**, **Bugs**, **DRI**, **Features** and **Free** choose the kind of project that you see. The number on the house still counts them all.
- **Agent finished** goes away once you have seen the project. devaim must be the app in front.
- Once its pull request is merged, a project asks for nothing more. It goes to the end of the last group.
- devaim knows at once what the agents do. It reads git and GitHub every minute. The arrow at the top right reads them at once.
- The state of the pull requests needs the GitHub CLI, signed in. When it cannot read GitHub, a line says why. Without the GitHub CLI, the projects show without their pull requests.
