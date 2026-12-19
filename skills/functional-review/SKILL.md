---
name: functional-review
description: Review a change in the running app, as a user would. Start the app on the branch, log in as a suitable user, go through every case that the change touches in the browser or over the API, and report what works and what does not, with screenshots. Use to check a change before it merges.
---

# Functional review

Check the change on the running app, not only in the code.

## 1. List the cases

1. Read the changes: `git log --oneline <base>..HEAD` and `git diff --stat <base>...HEAD`, where `<base>` is the branch that the review compares with.
2. Read the issue or the pull request: what should users get?
3. Write the cases. Take each acceptance criterion of the issue as a case, then add each screen, action or API endpoint that the change touches and no criterion covers. For each case, list the states that matter, such as empty, one item, many items, an error, a user without the right, and the feature flag on and off.

Done when each case says the user, the setup and what they should see.

## 2. Start the app

1. Find how to run the app in the repository's instructions: `AGENTS.md`, `CLAUDE.md`, the README, or the scripts of the project, such as `package.json` or a Makefile.
2. Start it on the branch under review, in the background, and wait until it answers.
3. If the app needs a test environment, a container or a server that you cannot start alone, ask the user before you create or change one.

Done when the app answers.

## 3. Log in

1. Find a test user with the role that each case needs, in the seed data, the fixtures or the repository's instructions.
2. Log in in the browser, or over the API. Keep a session cookie or token in a file outside the repository.
3. If no test user or way to log in is documented, ask the user.

## 4. Go through each case

Use the browser tool that you have, such as a Playwright or a Chrome DevTools connector. Over the API, use `curl`.

For each case:

1. Reach the state: open the page, then act.
2. After each action, wait for something that only this action shows, such as a new heading or a new text. Never wait for a fixed time.
3. Check what shows: read the text, the attributes or the accessibility tree of the element. For a visual change, also take a screenshot, say what you expect to see, then look at it.
4. Read the console errors and the failed requests, before and after the case. A new error is a finding, even when the page looks right.
5. Note the result: **works**, **fails** (with the steps, the expected and the actual result), or **not tested** (with the reason).
6. Undo the data that you changed, when you can.

If you cannot drive a browser, check what you can over the API and in the code, and list the cases that need a person.

Done when every case has a result.

## Report

1. A one-line verdict: ready, or the number of failing cases.
2. One table, a row per case: first each acceptance criterion of the issue, in its words, then the other cases. Give each row its result and its evidence, such as a screenshot or a response. For a failure, add the `file:line` behind it when you found it.
3. The cases that you could not test, and why.

Save each screenshot where the review instructions say, or else in a folder named after this skill next to the report. Show each one as an image with a text that says what it shows and a link relative to the report, such as `![The renamed list](functional-review/renamed-list.png)`.

## Clean up, last

Once the report is written: stop the app and the browser that you started. Delete the other files that you created: keep only the report and its screenshots.
