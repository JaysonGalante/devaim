# Check a pull request

**Scope:** what to check before you push a pull request of devaim, and how to review it. It covers the tiers of checks, the end-to-end tests, the planted mistakes, the review and the body of the pull request.

**Source of truth:** `.github/workflows/ci.yml`, `.github/workflows/pages.yml`, `.github/workflows/release-publish.yml`, `scripts/release/check-retried-tests.ts`, `scripts/release/list-retried-tests.ts`, `package.json` (`scripts`), `scripts/docs/docs.unit.test.ts`. When they disagree with this page, they win.

## Rules

- Find the tier of your pull request, and run its checks before the push ([Tiers](#tiers)).
- CI checks each pull request, but never runs the end-to-end tests. Only **Publish release** runs all of them ([What CI runs](#what-ci-runs)).
- Before a pull request that changes the app, run only the end-to-end files of the screens and features it changes ([End-to-end tests](#end-to-end-tests)).
- Check new code with planted mistakes: each one must make a test fail ([Planted mistakes](#planted-mistakes)).
- An independent reviewer reviews the final commit only. A new round follows only a finding of medium severity or more ([Review](#review)).
- Run the per-commit checks once, on the final history, right before the push ([Before the push](#before-the-push)).
- Ask the questions of a pull request together, with the recommended answer first ([Ask the maintainer](#ask-the-maintainer)).
- Open the body of the pull request with **Where to look** ([The body of the pull request](#the-body-of-the-pull-request)).
- Keep the scripts that run these checks out of the repository ([Scripts](#scripts)).

## What CI runs

| When                                                                                                       | Workflow            | What it runs                                                                                                                |
| ---------------------------------------------------------------------------------------------------------- | ------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Each pull request                                                                                          | **CI**              | `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm run build` and `npm test`, which includes the docs test   |
| A pull request that changes a file listed in `pages.yml`, such as `docs/`, `site/` or the texts of the app | **Pages**           | The build of the docs site, which fails on a dead link: its content, typecheck, unit tests and pages                        |
| Each release                                                                                               | **Publish release** | The installers, then every end-to-end test against the Linux `.deb`. One test that fails 6 times in a row stops the release |

Pull requests do not run the end-to-end tests: they are slow and expensive. CI does not run the browser checks of the docs site either. Run them by hand: in `site/`, `npm run build`, then `npm run check:browser` ([The docs site](../../site/README.md)).

## Tiers

The files that a pull request changes give its tier. A pull request that mixes tiers takes the tier with the most checks: App code, then No app code.

In every tier, a pull request that changes a rule, a convention or a workflow changes the doc that states it ([The docs](../index.md#rules)).

| Tier        | Files it changes                                                                                   |
| ----------- | -------------------------------------------------------------------------------------------------- |
| Docs only   | Only Markdown and images, such as `docs/`, the help, `README.md`, `AGENTS.md` and `ROADMAP.md`     |
| No app code | No file of the app, but files such as `site/`, `.github/workflows/`, `scripts/` or a configuration |
| App code    | `src/`, `test/`, `skills/`, or the dependencies in `package.json`                                  |

A skill of `skills/` is Markdown, but it is app code: the app ships it. A pull request with no app code can still break a build or a release, through a script or a workflow.

### Docs only

- Run the docs test, `node --test scripts/docs/docs.unit.test.ts`, and Prettier on the changed files.
- Check every claim about the app in the code. When the code and a doc disagree, the code wins.
- Change the English and the French help together. Look at a changed screenshot of the help in both languages, with its markers on the docs site ([The docs site](../../site/README.md#rules)).
- Run no per-commit checks, no `npm test`, no end-to-end tests and no planted mistakes.
- Ask for one review of the final commit, for the facts and the simple English. Skip it when the pull request adds or changes no claim about the app, as for a typo or a link.

### No app code

- Check each commit: `npm run typecheck`, `npm run lint`, `npm run format:check`, the docs test, and the checks of what the commit changes.
- For the docs site, these are its unit tests, its typecheck and its build ([The docs site](../../site/README.md)). Run its browser checks once, on the final commit.
- Check a package that has its own `package.json`, such as `site/`, with only its own `node_modules`, as its CI job does. The `node_modules` of the root can hide a missing dependency.
- Run `npm test` once, on the final commit.
- Plant mistakes in the new code, and ask for an independent review of the final commit.

### App code

- Check each commit: `npm run typecheck`, `npm run lint`, `npm run format:check` and `npm test`.
- Run the end-to-end files of the screens and features that the pull request changes.
- Plant mistakes in the new code, and ask for an independent review of the final commit.
- For a change of style, compare the computed styles of the changed screens on `main` and on the branch. Only the changes you meant may differ.

## End-to-end tests

The end-to-end tests run the real app in Electron, on a demo repository and fakes. Most files of `test/e2e/` cover one screen or one feature, such as `memories.e2e.test.ts` for **Settings → Memories**.

Before a pull request that changes the app, run only the files of the screens and features it changes:

```sh
npm run build
node --test --test-concurrency=1 --test-timeout=120000 test/e2e/memories.e2e.test.ts
```

- Run them alone. When other heavy checks share the processor, they get slow, and some fail on a timeout.
- **Publish release** runs every file before each release, and runs a failed test again ([Flaky tests in a release](#flaky-tests-in-a-release)).

### Flaky tests in a release

A flaky test fails, then passes, on the same code. One flaky test does not stop a release:

1. **Publish release** runs each failed test again, up to 5 times. The tests that passed do not run again.
2. When every test has passed, the release goes out.
3. A test that fails 6 times in a row leaves the version unpublished. Fix it in a new pull request: the next **Release** run then publishes the version ([Releases](git-flow-and-releases.md#releases)).
4. The summary of the run lists each test that passed only after a retry, with its file and the run where it passed. The same list shows as a warning on the run.

Read that list after each release, and open an issue for each test on it. A real fault of devaim that shows only sometimes can pass too.

- An error after the last test of a file fails the first run only: its tests have passed, so they do not run again. When no test is on the list, the summary says so. Then read the log.
- The end-to-end tests stop after 3 hours, with their retries, and the release with them. A test that times out while devaim starts can leave the app open. Its file then never ends, and no retry starts.
- `npm run test:e2e` runs each test once, so that you see a flaky test when you write it.
- The job needs Node 26.15.1 or later. An older one can count a test of `itParam` as passed when it fails each time.
- Node 26.15.1 can still do it in a file that has a suite inside a suite. The release then stops, and the log names the tests. Take the nested suites out of that file.

## Planted mistakes

A planted mistake is a small bug that you add on purpose, such as a reversed condition or a removed line. It shows whether the tests would catch that bug.

1. Plant one mistake at a time, in a separate worktree, in the new code of the pull request.
2. Run the tests that cover that code. At least one test must fail.
3. When no test fails, add or fix a test, then plant the mistake again.
4. Drop a plant that changes nothing that a user or a test could see.

Keep one control plant: a change with no effect, such as a new comment. No test may fail with it. It shows that the tests fail because of the plants, and not for another reason.

- After a fix, rerun only the plants of the code that changed, and the control.
- When only the browser checks of the docs site can catch a plant, run only the checks of its area. In `site/`, run `npm run build`, then `npm run check:browser -- --only <area>`.
- The full browser run happens once, on the final commit.
- Ask the reviewer to plant mistakes too, and to write code that gets past a new guard test. Each one that no test catches becomes a test, or a gap of the pull request.

## Review

The reviewer did not write the code: a person, or a coding agent in a new session. Give the reviewer a brief: the rules of the project, what to look for, and to report only, never to change anything.

- Review only the final commit, once your own checks pass. Do not review the states in between.
- Rate each finding by its real effect, with the table below.
- Fix every finding of medium severity or more. Then a new round reviews the new final commit.
- A round with no finding of medium severity or more is the last one.
- Fix a lower finding when the fix takes under 5 minutes, or when it has a visible effect. List the others under **Gaps**, in the body of the pull request.
- Check the fixes of lower findings with your own tests and plants, not with a new round.

| Severity   | Real effect                                                                                                                           |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| High       | It breaks the app, a release or `main`, loses data, or opens a security hole                                                          |
| Medium     | A real problem for a user or a developer. Examples: a wrong result, a failed build, a barrier to access, a check that misses mistakes |
| Low-medium | A real problem, but rare, or easy to work around                                                                                      |
| Low        | A small problem in an edge case                                                                                                       |
| Trivial    | No effect, such as a typo or a stale comment                                                                                          |

## Before the push

1. Fold each fix into the commit it belongs to: `git commit --fixup=<commit>`, then `git rebase --autosquash $(git merge-base HEAD origin/main)`. Without `-i`, the rebase opens no editor. It needs Git 2.44 or later.
2. Keep the merge base in that command. Without it, the rebase uses the upstream of your branch, usually `origin/main`. It then moves your branch onto the `origin/main` of your last fetch.
3. Run the per-commit checks of your tier once, on the final history. Check each commit in a temporary worktree, made with `git worktree add --detach`. Link the `node_modules` of the root into it, but give `site/` only its own.
4. Run `git fetch`, then check that `main` did not move: `git merge-base --is-ancestor origin/main HEAD` exits with 0.
5. If `main` moved, rebase onto it, and rerun the checks of what its new commits touch.

Before the merge, run `git fetch` again. If `main` moved after CI ran, rebase onto it and push again. CI then runs on the two changes together.

## Ask the maintainer

- Ask before you decide anything that the issue did not decide.
- Ask the independent questions together, in one form. Put the recommended answer first, and give each answer its consequences.
- A question that depends on the answer to another waits for that answer.
- Ask before you add an entry to `CHANGELOG.md`: the next **Release** run publishes it ([Releases](git-flow-and-releases.md#releases)).
- Ask before each merge. An approval never carries over to the next pull request.

## The body of the pull request

The maintainer reviews each pull request by hand before the merge. Help that review:

1. Open the body with **Where to look**: the few files or lines with the real risk. Add what the reviewer can skip, such as a lock file or a generated file.
2. Then give the summary, the decisions, the visible changes and the fixes found on the way.
3. Then the tests, with the planted mistakes and the review.
4. End with the gaps for later, and what was not done.

GitHub writes the body into the squash commit. So write it in simple English, with no sentence over 25 words ([How to write](../index.md#how-to-write)). No test checks it: check it yourself.

## Scripts

Write the scripts that run these checks for your own work, such as a plant runner or a loop over the commits. Put them in a temporary folder, not in the repository. The process is the rule: no developer should feel pushed to use a particular tool.
