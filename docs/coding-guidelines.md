# Coding guidelines

**Scope:** how the code of devaim is written beyond its architecture: where the state of the window lives, the conventions of the Vue code, and the switches over a union.

**Source of truth:** `eslint.config.js`, `src/architecture.unit.test.ts`, `src/shared/errors.ts`. When they disagree with this page, they win.

## Rules

- Never keep data of the main process in a Pinia store: it lives in the Vue Query cache, and the store holds IDs and UI state ([Where state lives](#where-state-lives)).
- In the window, never write words in a template, nor in its `title`, `aria-label`, `placeholder`, `label` or `alt`: pass a text key ([Conventions of the Vue code](#conventions-of-the-vue-code)).
- Never name the function that `useText()` returns `renderText`: the architecture test reads that name as text rendering outside the brick.
- Never import Pinia, Vue Query, `application/` or a port in a presentational component: its `*View.vue` wires them.
- In the window, never build the page by hand outside `src/renderer/shared/widgets/`, with `createElement()`, `innerHTML` or `v-html`: lint refuses it ([Conventions of the Vue code](#conventions-of-the-vue-code)).
- In the window, never catch an error silently: it flows through `UserFacingError` to the error handler of the app or to the error state of its query.
- End a switch over every value of a union with `default: throw new UnreachableCaseError(value);` ([A switch over every value of a union](#a-switch-over-every-value-of-a-union)).

## Example

```vue
<!-- Good: text keys, for the content and for an attribute (memories/ui/MemoriesSection.vue) -->
<p class="muted"><AppText :text="text('settings.memories.intro')" /></p>
<ul class="memory-list" :aria-label="render(text('settings.memories.title'))"></ul>

<!-- Bad: words, which vue/no-bare-strings-in-template refuses -->
<p class="muted">Your memories stored in devaim, available to every project and every model.</p>
<ul class="memory-list" aria-label="Memories"></ul>
```

## Where state lives

| State                              | Tool                                          | Examples                                                   |
| ---------------------------------- | --------------------------------------------- | ---------------------------------------------------------- |
| Data owned by the main process     | TanStack Vue Query (`application/queries.ts`) | Projects, folders, settings, repositories, reviews, models |
| Window state shared across screens | Pinia setup store (`defineStore('id', ...)`)  | Collapsed folders, the split of a project                  |
| State local to one component       | `ref` / `reactive` or `defineModel`           | Dialog form fields, hover, open menu                       |
| Text of the user not saved yet     | A port of its context (`UnsavedTextStore`)    | The investigation or a report, until its file holds it     |
| Comments that wait for the agent   | A port of its context (`ReviewCommentStore`)  | The comments on the changes, until the agent has them      |
| When the user saw each project     | A port of its context (`SeenProjectStore`)    | An ended turn is news until the user opens the project     |
| Which projects minimize the header | A port of its context (`RunHeaderStore`)      | The header of the Agent tab, on one line                   |
| What the window remembers          | A port, `WindowPreferences` of `desktop/`     | Folded folders                                             |
| Navigation state                   | Vue Router, through `useNavigation()`         | Active project, settings section, help page                |

Pinia stores never duplicate server state: they hold IDs and UI state, expose `readonly` state plus getters and actions, and read main-process data through Vue Query. A store that must survive a restart keeps its state with `WindowPreferences`, as `projects/application/collapsed-folders.ts` does.

## Conventions of the Vue code

- **Single-file components**: `<script setup lang="ts">`, then `<template>`, then `<style scoped>` (`vue/block-order`), with typed `defineOptions` / `defineProps` / `defineEmits` / `defineSlots` first (`vue/define-macros-order`).
- **Naming**: multi-word `PascalCase` component names, `Base*` for `shared/ui`, `*View.vue` for route/panel containers, `use*` for single-use-case composables.
- **Component split**: presentational `*.vue` components receive props and emit events — they never import Pinia, Vue Query, `application/`, or ports. `*View.vue` containers wire composables to presentational components. Split components that exceed ~200 lines or do two jobs.
- **Folders of `ui/`**: the `ui/` folder of a context stays flat up to about 10 components. Beyond that, each feature gets a subfolder, such as `agents/ui/connectors/`. What several features, or another context, use stays at the root. Do not group by kind, such as `dialogs/`: one screen would be in several folders. `shared/ui` holds no screen, so it follows the groups of [its explorer](window/design-system.md#the-explorer).
- **Side effects and errors**: only `infrastructure/` touches `window.devaim`; `connect<Context>()` in `application/queries.ts` writes the events of the main process to the cache through the port, until the app unmounts; every other subscription and timer cleans up in `onScopeDispose`; errors flow through `UserFacingError` into the global `app.config.errorHandler` and Vue Query error states without silent catches.
- **Wordings**: a template passes text keys, never words. `<AppText :text="text('the.key')" />` shows a text; it renders no element, so attributes go on its parent. For an attribute such as `aria-label`, call `const render = useText()` in the script and bind `:aria-label="render(text('the.key'))"` (not `renderText`: the architecture test reads that name as text rendering outside the brick). Data, such as a brand name, is `rawText('GitHub')`. A date or a size is drawn in the window language from `useLanguage()`: `formatRelativeTime(isoDate, language)` gives "2 hours ago" and `formatFileSize(bytes, language)` "206 MB". `useRelativeTime()` keeps such a date right as time goes by. `vue/no-bare-strings-in-template` refuses letters in the content of a template, in its text attributes (`title`, `aria-label`, `placeholder`, `label`, `alt`…) and in the `text` of `<AppText>`. Symbols such as ✓ or → stay allowed.
- **No hand-built DOM**: Vue draws the page. Only `src/renderer/shared/widgets/`, which wraps xterm and Milkdown and sanitizes Markdown with DOMPurify, builds a part of it by hand. Elsewhere, lint refuses `createElement()`, `createElementNS()`, `createTextNode()`, `createDocumentFragment()`, `insertAdjacentHTML()`, `innerHTML` and `outerHTML`, on any object, in a script or a template. It refuses `v-html`, `:innerHTML` and `h('p', { innerHTML })` too. The tests may use them all.
- **Styles and accessibility**: use design-token CSS variables inside `<style scoped>` (no global selectors outside `shared/ui`); every interactive element needs a semantic role and accessible name, verified with Testing Library queries by role and `axe-core`.

## A switch over every value of a union

A `switch` over every value of a union ends with `default: throw new UnreachableCaseError(value);`, from `src/shared/errors.ts`. Its constructor takes `never`, so TypeScript refuses it while a value of the union has no case: `Argument of type '"missed"' is not assignable to parameter of type 'never'`. At run time, it says which value got through, such as a status that another version of devaim wrote.

Pass it what TypeScript narrows to `never` in the default: a local that holds the value switched on, a property path without optional chaining, or an object of a discriminated union switched on its tag, as `switch (lastCheck?.status)` passes `lastCheck`. TypeScript never narrows `undefined` out of an optional-chained path whose object may be missing, such as `task.lastRun?.status`: switch on a local instead. Nor does it narrow an object of a single type.

```ts
// Good: a local holding the value switched on (main/notifications/domain/notification.ts)
const status = task.lastRun?.status;
switch (status) {
  case 'succeeded':
    return {
      target,
      kind: 'scheduled-task',
      title: text('notifications.taskDone.title'),
      body: text('notifications.taskDone.body', { name }),
    };
  // … a case for each other status
  case 'running':
  case undefined:
    return null;
  default:
    throw new UnreachableCaseError(status);
}

// Bad: an optional-chained path whose object may be missing: tsc never narrows its undefined, and refuses the default:
// Argument of type 'undefined' is not assignable to parameter of type 'never'.
switch (task.lastRun?.status) {
  // … every case, undefined included
  default:
    throw new UnreachableCaseError(task.lastRun?.status);
}
```
