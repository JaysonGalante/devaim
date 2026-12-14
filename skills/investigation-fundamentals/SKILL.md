---
name: investigation-fundamentals
description: Methods for a bug investigation. Use them with the investigation skill of the project to settle whether a behaviour is intended, trace its callers, size its impact from the data, read the data sources without falling into their traps, and report without noise.
---

# Investigation fundamentals

These methods come from past investigations. They decide the verdict, so apply them before you write it.

## 1. Settle whether the behaviour is intended

A behaviour that comes from an explicit rule (a filter, a guard, a condition) may be deliberate. Find the decision behind it before you call it a bug.

1. Run `git log -S '<the condition>' --reverse` with no date limit. The first commit is the origin. The last ones are often refactors.
2. Read the pull request, the issue and the epic of that first commit. Quote the sentence that states the rule.
3. Do the same for the feature that conflicts with the rule, if there is one.
4. Compare the date of each design document with these decisions. A document older than a later decision is out of date.
5. Pick a verdict: a regression, a deliberate rule, or two specs in conflict. A conflict needs a product decision, so say who must take it.

A sibling feature or a test that already does the same thing is evidence that it is deliberate.

## 2. Trace the callers

- Search every caller of the suspected function at the current head of the code (`git grep`), and follow each route to the code.
- Never copy a list of callers from the issue: issues go stale and other changes may have moved the callers.
- Before you test, write the table "case → route → does it reach the code?". Drop or label the cases that do not reach it.

## 3. Size the impact from the data, not from the report

- Start from the data that changed, not from the users who reported the problem: the report only shows who noticed.
- For a list that lost members, compare the list itself before and after the change. That gives the full impact in one step.
- The current state is not the past state. Read a value at a past instant from snapshots or archives, and read the exact change from the event history.

## 4. Read the data sources without falling into their traps

| Source                                                   | Trap                                                                                     | What to do                                                                                                        |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Logs                                                     | A wrong service or environment name returns nothing, which looks like a broken connector | Check the names. If a query returns nothing, run a broad query over the last minutes before you conclude anything |
| Logs                                                     | Retention is short                                                                       | For an old incident, find a recent occurrence of the same kind                                                    |
| Logs                                                     | A request log can be stamped when the request ends                                       | Correlate by request id, not by time. A trace id may hold the start time                                          |
| Warehouse event tables                                   | A query without the time filter scans everything and hangs                               | Filter on the time column first. If a query hangs, run `SELECT 1` to tell a slow query from a dead connection     |
| Warehouse event tables                                   | The data can lag by days                                                                 | Check the latest event time before you read an empty result as "nothing happened"                                 |
| Warehouse event tables                                   | A deletion may carry no payload                                                          | Do not filter deletions on payload fields                                                                         |
| Masked columns                                           | The mask applies before the filter                                                       | Do not filter on a masked column. Get the value from another source                                               |
| A column that is empty everywhere                        | It is likely a mapping gap, not missing data                                             | Check the whole table before you conclude                                                                         |
| Records deleted when their account or company is deleted | Their absence proves nothing                                                             | Prefer append-only records                                                                                        |

When the logs are gone, fields such as "last login" and "updated by" can show who acted. Under impersonation, they name the impersonated user, not the person who acted.

## 5. Propose fixes that fail loudly

For a state that should never happen, keep a clear error. A fallback that shows something plausible but wrong hides the next bug.

## 6. Report

- Give the verdict first, then the evidence: `file:line`, queries and their results.
- Use tables for anything that can be listed.
- Name teams in plain text. Do not @-mention a whole team: it notifies people who have no decision to make.
- Write in short sentences and common words.
- Post nothing on GitHub, Trello or anywhere else until the user says so.
