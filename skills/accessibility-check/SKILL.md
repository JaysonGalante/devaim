---
name: accessibility-check
description: Score the UI components that a change touches against 29 criteria of WCAG 2.2, levels A and AA, on the running app. Say which fails the change brings and which were already there, with screenshots and fixes. Use to check the accessibility of a UI change.
---

# Accessibility check

## 1. List the components to score

1. List the changed files: `git diff --name-only --diff-filter=d <base>...HEAD`, where `<base>` is the branch that the review compares with.
2. Keep each UI component file, such as `.vue`, `.jsx`, `.tsx`, `.svelte` or a template, whose diff changes what it shows, how it looks, or how it reacts to the keyboard, the mouse or the focus.
3. Skip moves and renames, and a file that only passes new props or events to a child component.
4. For each component, note a page where it shows, and each state that the change touches, such as a popup open or an error shown.

If no component is left, say so in the report and stop.

## 2. Start the app and log in

Find how to run the app and log in, in the repository's instructions (`AGENTS.md`, `CLAUDE.md`, the README). Start it on the branch under review. Use a user who can see each component. If the app needs a test environment that you cannot start alone, ask the user first. Use the browser tool that you have, such as a Playwright or a Chrome DevTools connector.

If you cannot run the app, score from the code: mark `?` each criterion that only the running app can tell, such as contrast or zoom.

## 3. Score each component

Score every element of the component, not only the lines that the change touches: fails that were already there go in the report as old.

For each component and each state:

1. Reach the state on the page.
2. Mark each criterion of the table below, and only those: `pass`, `fail`, `n/a` when the component has nothing that the criterion applies to, or `?` when you could not test it.
3. For each `fail`, take a screenshot cropped to the element, and find the `file:line` behind it.
4. Reload the page after each test that changes it.

The score is the number of `pass` out of `pass` and `fail`, such as `18/20 (90%)`. `n/a` and `?` stay out.

Done when every criterion has a mark for every component.

## 4. Tell new fails from old ones

For each `fail`, read the component at the merge base: `git show "$(git merge-base <base> HEAD):<path>"`. The fail is **new** when the change added the code behind it, and **old** when that code was already there. A new component has only new fails.

## Criteria

| Criterion                           | Level | How to test it on the page                                                                                                     |
| ----------------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------ |
| 1.1.1 Non-text Content              | A     | Each image and meaningful icon has a text alternative (`alt`, `aria-label`); decorative ones have `alt=""` or `aria-hidden`    |
| 1.3.1 Info and Relationships        | A     | Headings, lists, tables and field labels are real elements (`h2`, `ul`, `th`, `label`) or have an ARIA role                    |
| 1.3.2 Meaningful Sequence           | A     | The DOM order gives the same reading order as the screen                                                                       |
| 1.3.5 Identify Input Purpose        | AA    | Fields for the user's own data, such as name or email, have `autocomplete`                                                     |
| 1.4.1 Use of Color                  | A     | With `filter: grayscale(1)` on the page, each state, error and link is still clear                                             |
| 1.4.3 Contrast (Minimum)            | AA    | Text against its background, with the script below: 4.5:1, or 3:1 for large text. Leave out disabled controls and logos        |
| 1.4.4 Resize Text                   | AA    | At a 640 CSS px wide window (200% zoom), no text is cut or hidden                                                              |
| 1.4.10 Reflow                       | AA    | At a 320 CSS px wide window (400% zoom), no horizontal scroll and nothing cut                                                  |
| 1.4.11 Non-text Contrast            | AA    | Field borders, meaningful icons and the focus ring against their background: 3:1. Leave out disabled controls                  |
| 1.4.12 Text Spacing                 | AA    | With the text spacing style below, no text is cut and none overlaps                                                            |
| 1.4.13 Content on Hover or Focus    | AA    | A tooltip or popover closes with Esc, stays when the pointer moves onto it, and stays until it is closed                       |
| 2.1.1 Keyboard                      | A     | Every action works with Tab, Enter, Space and the arrow keys                                                                   |
| 2.1.2 No Keyboard Trap              | A     | The focus can always leave the component, with Tab, or with Esc or a close button in a dialog                                  |
| 2.2.1 Timing Adjustable             | A     | A message on a timer, such as a toast, can be kept, or is also shown elsewhere                                                 |
| 2.4.3 Focus Order                   | A     | Tab follows the reading order; the focus moves into a dialog when it opens and back to its opener when it closes               |
| 2.4.4 Link Purpose (In Context)     | A     | Each link text says where it goes, alone or with its sentence                                                                  |
| 2.4.6 Headings and Labels           | AA    | Headings and labels describe their content                                                                                     |
| 2.4.7 Focus Visible                 | AA    | Each control reached with the keyboard shows a visible focus ring                                                              |
| 2.4.11 Focus Not Obscured (Minimum) | AA    | A sticky header, footer or overlay never fully hides the focused element                                                       |
| 2.5.3 Label in Name                 | A     | The accessible name contains the visible label                                                                                 |
| 2.5.7 Dragging Movements            | AA    | Each drag action also works with clicks                                                                                        |
| 2.5.8 Target Size (Minimum)         | AA    | Each click target is at least 24 × 24 CSS px (`getBoundingClientRect()`), or has that much space around it                     |
| 3.2.1 On Focus                      | A     | Focusing an element never submits, navigates or opens something                                                                |
| 3.2.2 On Input                      | A     | Changing a field never submits or navigates without warning                                                                    |
| 3.3.1 Error Identification          | A     | A wrong value shows an error in text, next to the field                                                                        |
| 3.3.2 Labels or Instructions        | A     | Each field has a visible label, not only a placeholder                                                                         |
| 3.3.3 Error Suggestion              | AA    | The error says how to fix the value, when the fix is known                                                                     |
| 4.1.2 Name, Role, Value             | A     | Each custom control has a name, a role and a state, such as `aria-expanded` or `aria-checked`, and the state changes when used |
| 4.1.3 Status Messages               | AA    | Toasts, counts and loading messages are inside `role="status"` or `aria-live`                                                  |

## Tools on the page

- **Keyboard**: press each key, then read `document.activeElement` to follow the focus.
- **Zoom**: resize the window until `window.innerWidth` is 640, then 320. Do not use CSS `zoom`: the page keeps its desktop layout. If you cannot resize the window, mark 1.4.4 and 1.4.10 `?`.
- **Text spacing**: add this style to the page:

  ```css
  * {
    line-height: 1.5 !important;
    letter-spacing: 0.12em !important;
    word-spacing: 0.16em !important;
  }
  p {
    margin-bottom: 2em !important;
  }
  ```

- **Contrast**: run this script in the page, then `contrast(element)`. It reads any CSS colour and blends semi-transparent ones over the layers below; it ignores background images, gradients and `opacity`:

  ```js
  const pixel = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const parse = (c) => {
    pixel.clearRect(0, 0, 1, 1);
    pixel.fillStyle = c;
    pixel.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = pixel.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  };
  const blend = ([r, g, b, a], under) => [r, g, b].map((v, i) => v * a + under[i] * (1 - a));
  const lum = (rgb) =>
    rgb
      .map((v) => v / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const contrast = (el) => {
    const layers = [];
    for (let node = el; node; node = node.parentElement) {
      const color = parse(getComputedStyle(node).backgroundColor);
      if (color[3] > 0) layers.push(color);
      if (color[3] === 1) break;
    }
    const background = layers.reduceRight((under, layer) => blend(layer, under), [255, 255, 255]);
    const [a, b] = [lum(blend(parse(getComputedStyle(el).color), background)), lum(background)].sort((x, y) => y - x);
    return (a + 0.05) / (b + 0.05);
  };
  ```

## Report

1. One sentence: how many new fails the change brings, in which components, and how many old fails remain.
2. One table, a row per component: the component, its score, the new fails and the old fails, each as criterion numbers.
3. For each fail, new ones first: the criterion, the component, what fails, the screenshot with a text that says what it shows, the `file:line`, and the fix in a few words.
4. One line "Could not test:", with each criterion marked `?` and its component. Skip it when there is none.
5. The marks of each component, in four lines: `pass`, `fail`, `n/a` and `?`, each with its criterion numbers, all 29 in total.

Save each screenshot where the review instructions say, or else in a folder named after this skill next to the report. Show each one as an image with a text that says what it shows and a link relative to the report, such as `![The popover, still open after Esc](accessibility-check/popover-esc.png)`.

## Clean up, last

Once the report is written: stop the app and the browser that you started. Delete the other files that you created: keep only the report and its screenshots.
