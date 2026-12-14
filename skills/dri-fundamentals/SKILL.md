---
name: dri-fundamentals
description: Methods for owning a feature as its DRI. Use them to map the spec, settle what is intended, list the open questions with who can answer them, and raise the rollout points that specs often forget.
---

# DRI fundamentals

These methods help the DRI own a feature from the spec to the rollout.

## 1. Map the spec

- List every spec item with its status, filled, partial or missing, and where it is specified.
- Write the fields of the spec as tables, with a **Required** column. Write **Yes** and **No**.
- Check the date of each design document against the later decisions. A document older than a decision is out of date.

## 2. Settle what is intended

Before you call a behaviour a gap, find the decision behind it: run `git log -S '<the rule>' --reverse`, then read the first pull request, its issue and its epic. Two specs in conflict need a product decision: say who must take it.

## 3. List the open questions

- One question per line, with the person or team who can answer it.
- When it is unclear which page, document or artifact a request targets, ask before you change anything that others read.

## 4. Raise the rollout points

| Point              | Question to ask                                                                                                                 |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| Feature flag       | Does the flag only hide a screen (check it in the client), or must some users never get the data (check it in the backend too)? |
| Old clients        | Do installed mobile apps or API users read a field that changes? Keep it at the API boundary for them                           |
| Data and analytics | Do new fields need a change in the data pipelines, which may live in another repository?                                        |
| Accessibility      | Which level must the screens meet, for example WCAG 2.2 AA, or RGAA for the French public sector?                               |
| Wordings           | Are the translations and the help articles planned?                                                                             |
| Design             | Did the product designer validate the screens? Keep the validated version                                                       |

## 5. Rules

- Use tables for anything that can be listed, and short sentences with common words.
- Post nothing on GitHub, Trello or Confluence until the user says so.
