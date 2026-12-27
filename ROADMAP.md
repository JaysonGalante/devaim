# Roadmap

**Scope:** what devaim builds next, in three phases, from the open issues and from ideas seen in [OpenChamber](https://github.com/openchamber/openchamber) v2.11.1.

**Source of truth:** the [open issues](https://github.com/JaysonGalante/devaim/issues). When this file and an issue disagree, the issue wins: fix this file.

**Rules:**

- A phase starts once the gate before it is met.
- Every item has an issue. Open one before you add an item.
- When an issue closes, remove its row.

Last update: 2026-12-27.

## Overview

devaim finishes its foundation first. Then it makes the loop from ticket to pull request smarter. Then it drives more agents, in more places.

```mermaid
flowchart LR
    accTitle: The three phases of the roadmap
    accDescr: Now, the foundation, comes first. Next, the smarter loop, starts once #133 and #136 are done. Later, more agents, starts once #154 and #180 ship.
    now["<b>Now: Foundation</b><br/>Make it fast and correct"]
    gate1{"#133 and #136<br/>done"}
    next["<b>Next: Smarter loop</b><br/>Close the loop from ticket to PR"]
    gate2{"#154 and #180<br/>ship"}
    later["<b>Later: More agents</b><br/>More agents, more places"]
    now --> gate1 --> next --> gate2 --> later
```

devaim keeps its own edge: project types for bugs, DRI work and features, with Confluence, Figma and Trello connected.

## Now: Foundation

This phase finishes the work in progress and makes the app fast and correct. Every other phase builds on it.

| Issue                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | What                                              | Why now                                                              |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- | -------------------------------------------------------------------- |
| [#133](https://github.com/JaysonGalante/devaim/issues/133), [#177](https://github.com/JaysonGalante/devaim/issues/177)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Vue 3 migration, Step 4: the settings view        | Most open accessibility issues are in Settings                       |
| [#136](https://github.com/JaysonGalante/devaim/issues/136)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Start fewer OpenCode processes                    | The only P1 issue. Also move the pinned OpenCode from 2.5.1 to 2.6.x |
| [#110](https://github.com/JaysonGalante/devaim/issues/110)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | A real design system                              | The moved screens should all use the design tokens                   |
| [#216](https://github.com/JaysonGalante/devaim/issues/216)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Test each rule in one layer                       | Keeps the migration safe                                             |
| [#186](https://github.com/JaysonGalante/devaim/issues/186), [#131](https://github.com/JaysonGalante/devaim/issues/131), [#127](https://github.com/JaysonGalante/devaim/issues/127), [#121](https://github.com/JaysonGalante/devaim/issues/121)                                                                                                                                                                                                                                                                                                                                                                         | P2 bugs                                           | Users hit them every day                                             |
| [#163](https://github.com/JaysonGalante/devaim/issues/163), [#181](https://github.com/JaysonGalante/devaim/issues/181), [#190](https://github.com/JaysonGalante/devaim/issues/190), [#193](https://github.com/JaysonGalante/devaim/issues/193), [#199](https://github.com/JaysonGalante/devaim/issues/199), [#203](https://github.com/JaysonGalante/devaim/issues/203), [#208](https://github.com/JaysonGalante/devaim/issues/208), [#212](https://github.com/JaysonGalante/devaim/issues/212), [#219](https://github.com/JaysonGalante/devaim/issues/219), [#225](https://github.com/JaysonGalante/devaim/issues/225) | Accessibility in Settings and the Markdown editor | Fix each screen while it moves to Vue                                |
| [#206](https://github.com/JaysonGalante/devaim/issues/206), [#164](https://github.com/JaysonGalante/devaim/issues/164)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Simple-English docs and new help screenshots      | Do them after the screens stop changing                              |
| [#218](https://github.com/JaysonGalante/devaim/issues/218), [#220](https://github.com/JaysonGalante/devaim/issues/220), [#198](https://github.com/JaysonGalante/devaim/issues/198), [#143](https://github.com/JaysonGalante/devaim/issues/143)                                                                                                                                                                                                                                                                                                                                                                         | Small P3 bugs                                     | Quick fixes to take along                                            |

## Next: Smarter loop

This phase makes each project close the loop by itself: plan, code, review, fix, and report back to the ticket.

| Issue                                                      | What                                                                           | Idea from OpenChamber           |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------ | ------------------------------- |
| [#154](https://github.com/JaysonGalante/devaim/issues/154) | Review the changes and send comments to the agent from the Changes tab         | Yes                             |
| [#227](https://github.com/JaysonGalante/devaim/issues/227) | Send failing CI checks and PR review comments to the agent in one click        | Yes                             |
| [#228](https://github.com/JaysonGalante/devaim/issues/228) | A guided tour of a large diff, next to the four reviews                        | Changes walkthrough             |
| [#156](https://github.com/JaysonGalante/devaim/issues/156) | Approve the spec before a feature project writes code                          |                                 |
| [#229](https://github.com/JaysonGalante/devaim/issues/229) | Keep a bug investigation going until its confidence reaches a threshold        | Session goals                   |
| [#128](https://github.com/JaysonGalante/devaim/issues/128) | Publish the investigation as a comment on the issue                            |                                 |
| [#230](https://github.com/JaysonGalante/devaim/issues/230) | Show the tokens and the cost of each project and each provider                 | Usage tracking                  |
| [#85](https://github.com/JaysonGalante/devaim/issues/85)   | Choose a default model per project type                                        |                                 |
| [#213](https://github.com/JaysonGalante/devaim/issues/213) | Suggest a project type from the issue type or the labels                       |                                 |
| [#119](https://github.com/JaysonGalante/devaim/issues/119) | Let an agent create a project for an issue                                     |                                 |
| [#80](https://github.com/JaysonGalante/devaim/issues/80)   | Keep devaim running when its window is closed                                  | Background service              |
| [#126](https://github.com/JaysonGalante/devaim/issues/126) | Log out of connectors, and log in without a terminal                           |                                 |
| [#234](https://github.com/JaysonGalante/devaim/issues/234) | Quick prompts: ask the agent a question from a sidebar page, without a project | Agent chat, kept as a side door |

## Later: More agents

This phase grows devaim from one agent per ticket to several agents and machines. Most items need [#136](https://github.com/JaysonGalante/devaim/issues/136) and [#180](https://github.com/JaysonGalante/devaim/issues/180) first.

| Issue                                                                                                                                                                                                                                      | What                                                                | Idea from OpenChamber |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- | --------------------- |
| [#180](https://github.com/JaysonGalante/devaim/issues/180)                                                                                                                                                                                 | Drive the agent through the OpenCode API, in a native Vue Agent tab | Yes                   |
| [#157](https://github.com/JaysonGalante/devaim/issues/157)                                                                                                                                                                                 | Run a project on two models and keep the best run                   | Multi-run and Fusion  |
| [#155](https://github.com/JaysonGalante/devaim/issues/155)                                                                                                                                                                                 | Show every project on a Board, by state                             |                       |
| [#214](https://github.com/JaysonGalante/devaim/issues/214)                                                                                                                                                                                 | Sync the Board with the GitHub project of a repository              |                       |
| [#342](https://github.com/JaysonGalante/devaim/issues/342)                                                                                                                                                                                 | Support several code hosts, starting with GitLab                    |                       |
| [#158](https://github.com/JaysonGalante/devaim/issues/158)                                                                                                                                                                                 | Choose where the agent runs: this computer, a container or a server | Remote machines, SSH  |
| [#231](https://github.com/JaysonGalante/devaim/issues/231)                                                                                                                                                                                 | Show the running app next to the agent, and point at an element     | Preview               |
| [#232](https://github.com/JaysonGalante/devaim/issues/232)                                                                                                                                                                                 | A lead agent that gives each PR of the stack to its own agent       | Lead and Squads       |
| [#94](https://github.com/JaysonGalante/devaim/issues/94), [#102](https://github.com/JaysonGalante/devaim/issues/102), [#95](https://github.com/JaysonGalante/devaim/issues/95)                                                             | The Mockups link, a resizable Review tab, and icon buttons          |                       |
| [#112](https://github.com/JaysonGalante/devaim/issues/112), [#113](https://github.com/JaysonGalante/devaim/issues/113), [#114](https://github.com/JaysonGalante/devaim/issues/114)                                                         | Sign in to Figma, Trello and Confluence with OAuth                  |                       |
| [#89](https://github.com/JaysonGalante/devaim/issues/89), [#172](https://github.com/JaysonGalante/devaim/issues/172), [#207](https://github.com/JaysonGalante/devaim/issues/207), [#97](https://github.com/JaysonGalante/devaim/issues/97) | Split the locales, cache CI, warn on missing docs, fix a flaky test |                       |

## Not planned

devaim stays a desktop app built around tickets. These OpenChamber features do not fit that:

- Web, VS Code and mobile apps. Phone notifications ([#159](https://github.com/JaysonGalante/devaim/issues/159)) cover the mobile need.
- An encrypted relay, tunnels and LAN access to the window. [#158](https://github.com/JaysonGalante/devaim/issues/158) moves the agent, not the window.
- An extensions SDK and custom themes. The design system ([#110](https://github.com/JaysonGalante/devaim/issues/110)) comes first.
- Voice dictation.
