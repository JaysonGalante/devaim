# Skills of devaim

**Scope:** the built-in skills that devaim ships from `skills/`, where each comes from, and what their test checks.

**Source of truth:** `skills/`, `src/main/skills/domain/bundled-skills.unit.test.ts`, `src/main/skills/domain/core-skills.ts`. When they disagree with this page, they win.

## Rules

- Add folders to `skills/`; never rename or move one: older releases still sync some of them from GitHub.
- Keep each skill within its word budget, in `bundled-skills.unit.test.ts`, and lower the budget when a skill gets shorter.
- Write a skill that any agent understands: no internal name, no tool name of one MCP client, no slash command ([What the test checks](#what-the-test-checks)).
- Name what a skill needs, such as "the browser tool that you have", and say what to do without it.

## What devaim ships

`skills/` holds the eight built-in skills, one folder each, and the app ships them in `app.asar.unpacked/skills/`, where an agent can read them.

## Where each skill comes from

- The three fundamentals and `fresh-review` come with devaim: it reads them from the copy it ships, and they change when the app updates. devaim no longer syncs them from GitHub.
- At each start, devaim copies every shipped skill to `shipped-skills/` in its user data folder, and briefs and reviews name that copy: the path inside the app changes at each launch of the AppImage, or of a macOS app run from where it was downloaded.
- `investigate-bug`, `functional-review`, `accessibility-check` and `ui-regression-hunt` come from the project's repository, `.claude/skills/<name>`, when it holds them. Otherwise devaim uses the copy it ships, a generic version written for any repository.
- When a skill improves in another repository, a backlog issue says what to bring into the copy of devaim.

## What the test checks

- `src/main/skills/domain/bundled-skills.unit.test.ts` checks every skill of `skills/`: the [Agent Skills](https://agentskills.io/specification) format that OpenCode, Claude Code and other agents read, no internal name, no text that only one agent understands (an MCP tool name, a slash command), every file named in `SKILL.md`, and a word budget. A shipped skill names what it needs, such as "the browser tool that you have", says what to do without it, and leaves where to write its report to the brief or the review prompt of devaim.

## Copies of private skills in the history

The history of this repository holds copies of skills from private company repositories: `skills/mirrored/`, removed since, and `skills/fresh-review`, which was adapted from one of them. To go public, publish a new repository from a history without them (`git filter-repo --path skills/mirrored --path skills/fresh-review --invert-paths`), after replacing `skills/fresh-review/` with a public rewrite.
