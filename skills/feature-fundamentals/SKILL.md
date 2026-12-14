---
name: feature-fundamentals
description: Methods for implementing a feature. Use them to check what already exists, plan the pull requests and commits, write tests that fail on broken code, follow the code rules that reviewers expect, and handle reviews.
---

# Feature fundamentals

These methods come from past features and reviews. Apply them from the plan to the last review reply.

## 1. Before you code

- Search for an existing function that answers the same question. Search by concept and by signature, in the module that owns the data and in its neighbours. List the near misses and why each one does not fit. A ticket that names a new function does not prove that none exists.
- If the issue leaves decisions open, ask one question at a time, each with your recommended answer.
- If a later ticket will extend what you build and the extension is cheap, include it now. Say in the pull request that nothing uses it yet, and which ticket will.

## 2. Plan the pull requests and the commits

- One pull request per independent deliverable. Stack them when one needs another.
- Propose three ways to split the commits, with your recommendation.
- One concern per commit, built inside out: one function and its test per commit.
- Code that only passes a value along goes in its own commit.
- Never make a commit that only adds a parameter that nothing reads yet: put it with the code that reads it.

## 3. Tests that fail on broken code

- Assert on the stub call itself, with its exact arguments and its call count, not on arguments read back from the call.
- A test of a sort order, for example after a grouping, needs at least three items inserted in a scrambled order. Check that it fails without the sort, several times.
- To prove that a rewrite keeps the behaviour, run the old and the new code on the same seeded data and compare the whole state.

## 4. Code rules

| Situation                                    | Rule                                                                                                    |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| A feature flag only hides a screen           | Check the flag in the client. Check it in the backend only when some users must not get the data at all |
| A field that old clients still read          | Add it at the API boundary, in a deprecated object, not in the domain                                   |
| A state that should never happen             | Keep a clear error, not a quiet fallback                                                                |
| A join that only adds names to a page of ids | Keep one query. Do not split it in two just to respect the layers                                       |

## 5. Git and reviews

- Never rewrite the history of a reviewed pull request: add commits on top.
- Never force-push unless the user asks for it.
- Do not commit to a pull request that is ready for review unless the user asks.
- Answer a reviewer in the first person, and let them resolve their own thread.
- When a line will make a reviewer ask "why", answer with a comment on that line.
- Keep a screen that the product designer validated, even when a review bot suggests a change to it.
- Write for readers who are not native speakers: short sentences, common words, one idea per bullet. Use tables for anything that can be listed.
- Post nothing until the user says so.
