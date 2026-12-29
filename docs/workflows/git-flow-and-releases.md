# Git flow and releases

**Scope:** how a change reaches `main`, and how `main` becomes a release.

**Source of truth:** `.githooks/pre-push`, `scripts/install-git-hooks.mjs`, `.github/workflows/`, `.github/rulesets/main.json`, `CLA.md`, `.github/cla-metadata.json`, `scripts/release/prepare.ts`, `scripts/release/board.ts`. When they disagree with this page, they win.

## Rules

- Never push to `main`: open a pull request, merged with a squash. The `pre-push` hook refuses the push, and the **Main guard** workflow opens an issue for a commit that skips a pull request ([Git flow](#git-flow)).
- A contributor signs the agreement before the merge of their first pull request ([The contributor agreement](#the-contributor-agreement)).
- An entry under **Unreleased** in `CHANGELOG.md` makes the next **Release** run, every two days, publish a version of `main` ([Releases](#releases)).
- Never bump the version in `package.json` by hand, but for a major version: **Release** bumps it.
- The workflows keep the **Release** field of the board up to date, with the `BOARD_TOKEN` secret ([The Release field of the board](#the-release-field-of-the-board)).

## Git flow

`main` only changes through a pull request, merged with a squash.

- `npm install` copies a `pre-push` hook into the clone that refuses a push to `main`, on every branch and worktree. `--no-verify` skips it.
- The **Main guard** workflow opens an issue when a commit pushed to `main` is not the squash commit GitHub made for a pull request merged into `main`, or when `main` is force-pushed. Merges done by the Automerge workflow do not start it.
- On GitHub Pro, block every change to `main` that skips a pull request with the ruleset in `.github/rulesets/main.json`: `gh api repos/JaysonGalante/devaim/rulesets --method POST --input .github/rulesets/main.json`. It asks for a pull request with no approval, so the automerge keeps working.

## The contributor agreement

Everyone but the maintainer signs the [Contributor License Agreement](../../CLA.md) before the merge of their first pull request. [CONTRIBUTING.md](../../CONTRIBUTING.md) explains it to them. The agreement lets the maintainer change the license of devaim later, or transfer devaim.

[CLA Assistant](https://cla-assistant.io) asks for the signature on the pull request, and sets the `license/cla` status.

- **Never merge a pull request while `license/cla` is not green.** GitHub does not block the merge, and the Automerge workflow reads only **CI**.
- CLA Assistant checks the author of each commit. When the author's email belongs to no GitHub account, it checks the committer instead. After you rebase the commits of someone, check their authors yourself.
- It does not check the people of a `Co-authored-by` line. Ask those to sign too, before the merge.
- A work marked "Not a Contribution" or "Submitted on behalf of a third party" is outside the agreement, even when `license/cla` is green. Check its license before the merge.
- CLA Assistant reads a public Gist, not the repository. The Gist holds a copy of `CLA.md`, and one of `.github/cla-metadata.json` in a file named `metadata`. That file asks for the name, the email and the company.
- When you change one of the two, raise the version in `CLA.md`, then update the Gist after the merge. Everyone then signs again, on their next pull request. Open the sign page after each update, and check that the form shows.
- Its allow list holds `JaysonGalante` and `github-actions[bot]`. The bot writes the commits of the release pull requests, and cannot sign.
- Export the signatures as CSV from time to time, with **All versions** selected. Keep them out of the repository, as they hold personal data. Look for empty names: CLA Assistant does not check them on its server.
- Never delete the Gist or link another one, and never rename or remove a field of the form. The export would lose signatures or columns.

## Releases

Every two days, the **Release** workflow checks the **Unreleased** section of `CHANGELOG.md`. When it has entries, it moves them under the next version (minor when something is added, patch for fixes only), bumps `package.json`, and opens or updates the `main-release` pull request with the `automerge` label, with the `SKILLS_SYNC_TOKEN` secret so that CI runs on it. A major version is bumped by hand.

Once the Automerge workflow merges it, it starts **Publish release**. That workflow builds the macOS and Linux installers, runs the project tests against the packaged Linux app, and publishes the GitHub release, tagged `v<version>`, with the changelog entries as notes. A failed end-to-end test runs again first, up to 5 times ([Flaky tests in a release](check-a-pull-request.md#flaky-tests-in-a-release)). If a release pull request merged without a release, the next **Release** run starts **Publish release** again.

- Run **Release** by hand from the Actions tab to release now, or with **dry_run** to see the next version and its notes.
- **Publish release** run by hand keeps **dry_run** on by default: it builds the installers of `main` and keeps them on the run. With **dry_run** off, it publishes the version of `main`, and rebuilds a version already tagged from its tag.

## The Release field of the board

The board has a **Release** field: the version that shipped each issue. Its **Releases** view groups the issues by it, newest first.

1. When an issue closes as completed after the last release, the **Board** workflow sets its release to "Not released yet".
2. When an issue reopens, or closes as not planned or duplicate, **Board** clears its release. An issue that is not on the board stays off it.
3. When **Publish release** publishes a version, its last job adds the version to the field. The versions stay newest first, after "Not released yet".
4. The same job moves to that version the issues closed as completed since the previous release, and before the released commit.
5. It moves those in "Not released yet", and those with no release. A workflow that closes an issue with its own token starts no other workflow, so **Board** can miss it.

An issue closed up to 30 seconds after a released commit ships with it. GitHub closes an issue 1 to 3 seconds after the commit that closes it. `scripts/release/board.ts` holds these rules, and `scripts/release/update-board.ts` runs them.

- Both workflows use the `BOARD_TOKEN` secret: a classic token with the `repo` and `project` scopes. The token of a workflow cannot reach a board owned by a user.
- When the token is missing or refused, the run stays green, and its summary shows a warning.
- To catch up a failed run, run **Board** by hand with a published version, such as `0.7.0`, or with an issue number. A late run still puts each issue in its own version.
- A single-select field holds at most 50 options. When the field is full, the job warns: delete the oldest versions in the settings of the board. Their issues lose their release.
