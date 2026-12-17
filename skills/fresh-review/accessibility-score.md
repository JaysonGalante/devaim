# Accessibility score

How the designer scores the components to score against WCAG 2.2, levels A and AA, at the base and at the head of the PR. The score compares the two: it shows what the PR made better or worse.

## Steps

1. Read the component twice: at the base, with `git show <merge-base>:<path>`, and at the head. `<merge-base>` is `git merge-base origin/<baseRefName> origin/<headRefName>`: the tip of the base branch may hold changes that the PR does not have. A new component has no base: score the head only.
2. Mark each criterion of the list below, the same list both times: `pass`, `fail`, `n/a` when the component holds nothing the criterion applies to, or `?` when only the running app can tell. Before you mark a contrast criterion `?`, read the colours from the design-system token values. When the component leaves a criterion to a child component, such as a design-system button, read that child once to mark it.
3. Give the `file:line` of each `fail`.
4. The score is the number of `pass` out of the number of `pass` and `fail`, for example `18/20 (90%)`. `n/a` and `?` stay out of it.
5. Give the RGAA status, the French accessibility rules, at the base and at the head. RGAA 4.1.2 is built on WCAG 2.1 AA: count the same marks, but leave out 2.4.11, 2.5.7 and 2.5.8, which are new in WCAG 2.2. The status is the first of these that fits:
   - `Pass`: every counted criterion passes, and none is `?`.
   - `To confirm`: none fails, but some are `?`: the running app decides.
   - `Partial`: at least half pass. RGAA calls it "partiellement conforme".
   - `Fail`: fewer than half pass. RGAA calls it "non conforme".

   This status is an estimate from the code: an official RGAA status needs an audit of the running app.

## Criteria

| Criterion                           | Level | What to check in the code                                                                            |
| ----------------------------------- | ----- | ---------------------------------------------------------------------------------------------------- |
| 1.1.1 Non-text Content              | A     | Images and meaningful icons have a text alternative; decorative ones are hidden from screen readers  |
| 1.3.1 Info and Relationships        | A     | Headings, lists, tables and field labels use semantic elements or ARIA roles, not styles alone       |
| 1.3.2 Meaningful Sequence           | A     | The DOM order matches the visual order                                                               |
| 1.3.5 Identify Input Purpose        | AA    | Fields for the user's own data, such as name or email, have `autocomplete`                           |
| 1.4.1 Use of Color                  | A     | Colour is never the only sign of a state, an error or a link                                         |
| 1.4.3 Contrast (Minimum)            | AA    | Text against its background: 4.5:1, or 3:1 for large text                                            |
| 1.4.4 Resize Text                   | AA    | No fixed height or width that clips text at 200% zoom                                                |
| 1.4.10 Reflow                       | AA    | No fixed width that forces a horizontal scroll at 320 CSS px                                         |
| 1.4.11 Non-text Contrast            | AA    | Field borders, meaningful icons and focus rings: 3:1                                                 |
| 1.4.12 Text Spacing                 | AA    | No fixed height or `overflow: hidden` that clips text when spacing grows                             |
| 1.4.13 Content on Hover or Focus    | AA    | Tooltips and popovers close with Esc, can be hovered, and stay until closed                          |
| 2.1.1 Keyboard                      | A     | Every action works with the keyboard: native buttons and links, or `tabindex` with Enter and Space   |
| 2.1.2 No Keyboard Trap              | A     | Focus can always leave; a dialog closes with Esc and gives focus back                                |
| 2.2.1 Timing Adjustable             | A     | Content on a timer, such as a toast, can be kept, or is not the only way to get the message          |
| 2.4.3 Focus Order                   | A     | Tab order follows the reading order; no positive `tabindex`; focus moves into a dialog when it opens |
| 2.4.4 Link Purpose (In Context)     | A     | Link text says where it goes, alone or with its context                                              |
| 2.4.6 Headings and Labels           | AA    | Headings and labels describe their content                                                           |
| 2.4.7 Focus Visible                 | AA    | No `outline: none` without a visible replacement                                                     |
| 2.4.11 Focus Not Obscured (Minimum) | AA    | A sticky header, footer or overlay never fully hides the focused element                             |
| 2.5.3 Label in Name                 | A     | The accessible name contains the visible label                                                       |
| 2.5.7 Dragging Movements            | AA    | Every drag action has a single-pointer alternative, such as buttons                                  |
| 2.5.8 Target Size (Minimum)         | AA    | Click targets of at least 24 × 24 CSS px, or with enough space around them                           |
| 3.2.1 On Focus                      | A     | Focus alone never submits, navigates or opens something                                              |
| 3.2.2 On Input                      | A     | Changing a field never submits or navigates without warning                                          |
| 3.3.1 Error Identification          | A     | Errors are described in text, next to the field                                                      |
| 3.3.2 Labels or Instructions        | A     | Every field has a visible label, not only a placeholder                                              |
| 3.3.3 Error Suggestion              | AA    | The error text says how to fix the value, when the fix is known                                      |
| 4.1.2 Name, Role, Value             | A     | Custom controls expose their name, role and state, such as `aria-expanded` or `aria-checked`         |
| 4.1.3 Status Messages               | AA    | Toasts, counters and loading messages are announced, with `role="status"` or `aria-live`             |

## Report

Add a section "Accessibility score" to your report, in this order:

1. **In short**: one sentence on what the PR made worse and better, for example "The PR makes 2 components worse, with 3 new fails, and fixes none."
2. **How to read it**, verbatim:
   > Each component is checked against the WCAG 2.2 AA criteria that apply to it, before and after this PR. `15/18` means that 15 criteria pass and 3 fail. The percentage can drop only because the component gained elements, so read "What changed" first: it says what the PR made worse or better. "RGAA" is the French compliance status after the PR: `Pass` when every criterion passes, `To confirm` when none fails but some need the running app, `Partial` when at least half pass, `Fail` below half. It is an estimate from the code, not an RGAA audit. "To improve" lists each criterion that still fails, with its fix: each fix adds one point.
3. One table, with a row per component:

   | Component        | Before      | After        | RGAA               | What changed             | To improve                                                                          |
   | ---------------- | ----------- | ------------ | ------------------ | ------------------------ | ----------------------------------------------------------------------------------- |
   | `PathCard.vue`   | 19/20 (95%) | 20/20 (100%) | Pass (was Partial) | Better: keyboard (2.1.1) | —                                                                                   |
   | `NewPopover.vue` | new         | 15/18 (83%)  | Partial            | New component            | Close it with Esc (1.4.13); move focus into it (2.4.3); announce the result (4.1.3) |
   - **Before** and **After**: the score at the base and at the head.
   - **RGAA**: the status at the head. When it differs from the base, add the old one: `Partial (was Pass)`.
   - **What changed**: `Worse:` and each criterion that became `fail`, then `Better:` and each criterion that stopped being `fail`. Name each criterion in a few words, with its number. Write `No change` when neither happened, and `New component` for a new one. Leave out a move from `n/a` to `pass`: it only means that the component gained an element.
   - **To improve**: each criterion that fails at the head, as its fix in a few words with the criterion number. Put first the ones the PR made worse. Write `—` when nothing fails.

4. One line under the table, "Check on the running app:", with each criterion marked `?` at the head and its component. Skip the line when there is none.

Report each `fail` that the head has and the base did not as a finding, under accessibility, with the criterion number. A `fail` already there at the base is not a finding of this PR: it shows in "To improve" only.
