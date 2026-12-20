# Add a wording

**Scope:** the steps to add a text that the app shows, in English and French, and what keeps the code free of words.

**Source of truth:** `src/shared/i18n/locales/en.json`, `src/shared/i18n/locales/fr.json`, `src/shared/i18n/locales/locales.unit.test.ts`, `src/shared/i18n/text.ts`, `src/architecture.unit.test.ts`. When they disagree with this page, they win.

## Rules

- Never write words in code: pass `text('the.key', params)`, return it, or throw `UserFacingError('the.key', params)`.
- Never turn a text into a string outside the building blocks of step 7, call `t()`, or read a locale file outside `src/shared/i18n/`: the architecture test refuses each.
- Add each key to both `en.json` and `fr.json`, in sorted order, with the same `{placeholders}`.
- In French, put a no-break space, written `\u00a0`, before `?`, `!`, `:` and `%`, and inside `« »`.
- Pass data, such as an issue title, a path or a brand name, as a plain string or `rawText(value)`, never as a key.

## Example

```json
// Good (fr.json): a no-break space before the question mark
"projects.branches.deleteExtrasConfirmMany": "Supprimer {count} autres worktrees et branches suivis par ce projet\u00a0?"

// Bad: a plain space, which locales.unit.test.ts refuses
"projects.branches.deleteExtrasConfirmMany": "Supprimer {count} autres worktrees et branches suivis par ce projet ?"
```

## Steps

To add a wording:

1. Name its key after where it shows, `<area>.<subArea>.<name>`, such as `settings.localModels.download`. A wording shown in three or more places goes to `common.`. The last segment says what the text is for (`title`, `…Hint`, `…Label`, `…Confirm`), not the sentence.
2. Add the key to both `en.json` and `fr.json`, in sorted order. A unit test checks that both files have the same keys, sorted.
3. Keep the same `{placeholders}` in both texts. The test checks them too.
4. In French, put a no-break space (U+00A0, written `\u00a0`) before `?`, `!`, `:` and `%`, and inside `« »`. The test checks it.
5. Pass `text('the.key', params)` to the building blocks of the window (`h()`, `buildButton()`, `setText()`…, and `<AppText>` or `useText()` in a Vue component), return it from the main process and the domain, or throw `UserFacingError('the.key', params)`. Never turn it into a string: the building blocks render it in the user's language. A param can be a text too, such as a translated label in a sentence.
6. Text that comes from data, such as an issue title, a model name, a path or a brand name, is a plain string or `rawText(value)`, so it is never looked up as a key. `joinTexts(items, separator)` joins texts and data into one text.
7. Only the brick renders a text, through the building blocks listed in `src/architecture.unit.test.ts`: `render-text.ts`, `dom.ts`, `filter-by-query.ts`, the Markdown editor and `shared/i18n/` (for the Vue components) in the window, the desktop notifier, the confirmation dialog and the run logs in the main process. The prompts for the model are in English, through `renderEnglish()`. The test fails on a `t()` call, on a locale file read outside the brick, and on any other file that renders a text.
