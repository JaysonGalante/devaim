# Git flow and releases

**Scope:** how a change reaches `main`, and how `main` becomes a release.

**Source of truth:** `.githooks/pre-push`, `scripts/install-git-hooks.mjs`, `.github/workflows/`, `.github/rulesets/main.json`, `scripts/release/prepare.ts`. When they disagree with this page, they win.

## Rules

- Never push to `main`: open a pull request, merged with a squash. The `pre-push` hook refuses the push, and the **Main guard** workflow opens an issue for a commit that skips a pull request ([Git flow](#git-flow)).
- An entry under **Unreleased** in `CHANGELOG.md` makes the next **Release** run, every two days, publish a version of `main` ([Releases](#releases)).
- Never bump the version in `package.json` by hand, but for a major version: **Release** bumps it.

## Git flow

`main` only changes through a pull request, merged with a squash.

- `npm install` copies a `pre-push` hook into the clone that refuses a push to `main`, on every branch and worktree. `--no-verify` skips it.
- The **Main guard** workflow opens an issue when a commit pushed to `main` is not the squash commit GitHub made for a pull request merged into `main`, or when `main` is force-pushed. Merges done by the Automerge workflow do not start it.
- On GitHub Pro, block every change to `main` that skips a pull request with the ruleset in `.github/rulesets/main.json`: `gh api repos/JaysonGalante/devaim/rulesets --method POST --input .github/rulesets/main.json`. It asks for a pull request with no approval, so the automerge keeps working.

## Releases

Every two days, the **Release** workflow checks the **Unreleased** section of `CHANGELOG.md`. When it has entries, it moves them under the next version (minor when something is added, patch for fixes only), bumps `package.json`, and opens or updates the `main-release` pull request with the `automerge` label, with the `SKILLS_SYNC_TOKEN` secret so that CI runs on it. A major version is bumped by hand.

Once the Automerge workflow merges it, it starts **Publish release**. That workflow builds the macOS and Linux installers, runs the project tests against the packaged Linux app, and publishes the GitHub release, tagged `v<version>`, with the changelog entries as notes. If a release pull request merged without a release, the next **Release** run starts **Publish release** again.

- Run **Release** by hand from the Actions tab to release now, or with **dry_run** to see the next version and its notes.
- **Publish release** run by hand keeps **dry_run** on by default: it builds the installers of `main` and keeps them on the run. With **dry_run** off, it publishes the version of `main`, and rebuilds a version already tagged from its tag.
