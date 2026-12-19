---
name: ui-regression-hunt
description: Hunt for regressions on every screen that a UI change reaches. List the screens that use the changed components, compare screenshots before and after the change on the running app, and check in the code the screens that the app cannot show. Use after a change to a shared component, a style or a design system.
---

# UI regression hunt

A change to a component reaches every screen that uses it, not only the screen of the ticket.

## 1. Keep the UI files

1. List the changed files: `git diff --name-only <base>...HEAD`, where `<base>` is the branch that the review compares with.
2. Keep each file that can change what a screen shows, how it looks, or how it reacts to the keyboard, the mouse or the focus: a component, a helper that it renders with, or a stylesheet.

If no file is left, or only the server changed, say so in the report and stop.

## 2. List the screens

1. For each kept file, find the files that use it: search its import path and its exported names with `git grep -n`. For a component registered globally, also search its tag name. For a stylesheet, search the classes and the variables that it changes.
2. Go up through the files that use those, until you reach a page, a route or a dialog that a user can open. Each one is a screen. Skip stories and tests.
3. Write one table: the component, the screen, how to reach it (a URL or the clicks), and the states that the change touches there, such as open and closed, or hover and focus.

A new component has no "before": check that each screen that uses it shows it as the change asks.

Done when every kept file has its screens, or a note that nothing uses it yet.

## 3. Note the risks of each screen

For each screen, read how it uses the component, and note what the change could break there:

- What wraps the component and reacts to its clicks, keys or focus, such as a form, a menu or a dialog.
- What removes or redraws it, such as a condition or a key.
- What the screen passes to it or overrides: properties, slots, styles.

## 4. Run "before" and "after"

1. Find how to run the app in the repository's instructions (`AGENTS.md`, `CLAUDE.md`, the README).
2. "Before" is the merge base: `git merge-base <base> HEAD`. Build it in a temporary worktree outside the repository: `git worktree add --detach <folder> <merge base>`. Never switch the branch of the current checkout.
3. "After" is the branch under review, in the current checkout.
4. Start both apps, on different ports, with the same user and the same data. If they cannot run at the same time, take every "before" screenshot first.
5. If the app needs a test environment, a container or a server that you cannot start alone, ask the user before you create or change one.

## 5. Take the screenshots

Use the browser tool that you have, such as a Playwright or a Chrome DevTools connector. For each screen and each state, on "before" then on "after":

1. Take a screenshot cropped to the component, with a small margin. Use the same window size, the same steps and the same crop on both sides.
2. Measure the component and its neighbours: their size and position with `getBoundingClientRect()`. A measure shows a change that a screenshot can hide.
3. When an action moves the focus, also note `document.activeElement`: a screenshot does not show a focus with no ring.
4. Reload the page between tests. Undo each data change before the next test.

When the change is behind a feature flag, also take the "after" screenshots with the flag off: they must match "before".

## 6. Compare

For each difference between a pair, check whether the change asks for it. A difference that nobody asked for is a regression: note the screen, the state, the two screenshots and the `file:line` behind it.

For each screen that you could not open, check in the code what could break there, using the risks of step 3.

Done when every screen has a result: no difference, an expected difference, a regression, or checked in the code only.

## Report

1. A one-line verdict: no regression found, or the number of regressions.
2. One table, a row per screen and state of step 2: the screen, the state, the "before" and "after" screenshots, and the result: no difference, expected, or regression. For a regression, add the `file:line` behind it.
3. For each screen checked in the code only, one line: what could break there, and why it does not.
4. "Found while looking": each bug that is older than the change, one line each.

Save each screenshot where the review instructions say, or else in a folder named after this skill next to the report. Show each one as an image with a text that says what it shows and a link relative to the report, such as `![The toolbar after the change](ui-regression-hunt/toolbar-after.png)`.

## Clean up, last

Once the report is written: stop both apps and the browser, and remove your temporary worktree: `git worktree remove <folder>`. If git refuses, check that `<folder>` is the worktree you made in step 4, not the current checkout, then add `--force`. Delete the other files that you created: keep only the report and its screenshots.
