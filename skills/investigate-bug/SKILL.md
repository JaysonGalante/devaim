---
name: investigate-bug
description: Investigate a bug report end to end. Read the report, look for duplicates and earlier fixes, find the code path and the change that caused it, check the data and logs you can reach, then give a verdict with a confidence and the fixes. Use for a bug investigation or a root-cause analysis.
---

# Investigate a bug

Work through the steps in order. Each step ends with what you need before you go on. Write your findings into the report as you go, where the brief or the user says.

## 1. Read the report

1. Read the issue, its comments and its images.
2. Note the expected and the actual behaviour, the steps to reproduce, the error messages, the environment, and the users, accounts, ids and dates involved.
3. List what is missing to reproduce it.

Done when you can state the bug in one sentence: who does what, what they expect, what they get.

## 2. Look for duplicates and earlier work

1. Search the issues with two or three key terms of the title, then with a fragment of the error message: `gh issue list --state all --limit 10 --search "<terms>"`.
2. Search the pull requests on the same area: `gh pr list --state all --limit 10 --search "<terms>"`.
3. For each close match, check: the same symptom? The same cause? Was a fix merged, or closed without merging? An abandoned fix is a strong clue.

Done when you have the related issues and pull requests, or "none found".

## 3. Find the intended behaviour

1. Look for a spec or a design document on the feature: the documentation folders of the repository, and the documents that the issue links to.
2. If the behaviour comes from an explicit rule, such as a filter, a guard or a condition, find the commit that added it: `git log -S '<the condition>' --reverse`. Read its pull request and its issue: the rule may be deliberate.
3. A document older than a later decision is out of date.

Done when you can say what the code should do and where that is written, or that nothing says it.

## 4. Find the code path

1. Search the code for the error message, the screen, the route or the names in the report: `git grep -n "<text>"`.
2. Follow the path from its entry point, such as a route, a screen or a job, to the code that gives the wrong result. Read the code: do not trust names.
3. Note the feature flags, settings and permissions on the path: the bug may show for some accounts only.
4. Compare the code with the intended behaviour. Each gap is a candidate root cause.

Done when you have one or more candidate root causes, each with its `file:line`.

## 5. Find when it started

1. List the recent changes to the files on the path: `git log --since="8 weeks ago" --oneline -- <files>`.
2. Read the diff of each suspect commit, and find its pull request: `gh pr list --state merged --search "<commit hash>"`.
3. Check the data migrations and scripts that ran in the same period.

Done when you name the change that caused the bug, or say why it is not a regression.

## 6. Check the data and the logs

Use only the tools you have in this session: a database or log connector, or a command that the repository's instructions describe (`AGENTS.md`, `CLAUDE.md`, the README). Never guess a value that you could not read.

1. For each candidate root cause, write what data would confirm it or rule it out.
2. Query for it, read-only, with the narrowest filter: one account, one record, a short time range around the incident.
3. Read a past state from the history or from snapshots, not from the current state.
4. When you cannot reach a source, say which one, and what it would have shown.

Skip this step only for a bug with no data and no server side, such as a layout bug, and say why.

Done when each candidate root cause is confirmed, ruled out, or marked "not verifiable" with the reason.

## 7. Reproduce

Reproduce the bug when you can do it without changing the code: in the running app, with the existing tests, or with a read-only query. Mark each step of the reproduction as verified or unverified.

Done when every step is marked.

## 8. Decide

1. Pick the verdict:
   - **Bug**: the code does not do what it should.
   - **Not a bug**: it works as intended, or it comes from a setting, a user mistake or a feature request.
   - **Need more info**: the report and the evidence cannot settle it.
2. Give a confidence from 0 to 100:

   | Confidence | When                                              |
   | ---------- | ------------------------------------------------- |
   | 90 to 100  | The code and the data both confirm the verdict    |
   | 70 to 89   | The code is clear, the data is missing or unclear |
   | 50 to 69   | A plausible cause with little evidence            |
   | Below 50   | Not narrowed down: say what would settle it       |

3. Check each claim that the verdict rests on:
   - **Code**: you read the file and the line yourself, and this case reaches that code.
   - **Data**: you ran the query yourself, with field names checked against the schema, in the right time zone.
   - **Cause**: you listed the other explanations and ruled each one out.
   - **Sources that disagree**: a contradiction to resolve, not a conclusion.
4. If a claim is weak, dig further, narrow the claim, or state the doubt and its reason.

Done when every claim of the verdict has its evidence.

## 9. Propose what to do

- **Bug**: one to three fixes. For each one: the files to change, what changes, the test that fails without the fix, the effort and the risk. Prefer a fix that fails loudly to a fallback that hides a wrong state.
- **Not a bug**: what to tell the reporter, and whether the documentation or the product should make the behaviour clearer.
- **Need more info**: the exact questions to ask the reporter.

## Report

If the report file already has sections, keep them and fill each one. Otherwise, use this order:

1. The verdict and the confidence, with one or two sentences on why.
2. The related issues and pull requests, and a possible duplicate.
3. The root cause: the evidence with `file:line`, the queries and their results, the change that caused it.
4. The reproduction: each step, marked verified or unverified, then the expected and the actual result.
5. What to do, as in step 9.
6. The open questions, each with who can answer it.

Never invent a reproduction step. Write user and team handles in backquotes, such as `` `@name` ``, so that nobody is notified. Post nothing anywhere unless the user asks.
