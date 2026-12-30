# Tests

**Scope:** the kinds of tests of devaim, where they live, what runs them, and how a test is written. The commands are in the [README](../README.md#develop).

**Source of truth:** `package.json` (`scripts`), `vitest.config.ts`, `test/support/`, `test/e2e/support/`, `src/architecture.unit.test.ts`. When they disagree with this page, they win.

## Rules

- Write each test as Arrange, Act, Assert, with a blank line between the sections ([How a test is written](#how-a-test-is-written)).
- When a test covers several scenarios, start each scenario block with a short comment that says what it checks.
- Use `itParam` for cases that differ only by their data, and the `generate…` functions of `test/support/generators/` for the data.
- Find what the window shows by its role and its accessible name, never by a CSS class of devaim: the architecture test refuses those classes in the end-to-end tests.
- In an end-to-end test, look for a text inside its card, or among the visible ones, with `filter({ visible: true })`. A section shown before stays in the page, hidden, and `getByText()` finds its texts too.
- Check each Vue component with `axe-core`.
- Run the end-to-end tests on the demo repository and the fakes: they never read your accounts or send data anywhere.
- Create OpenCode in an integration test with `createTestOpencode()`, which ends its helper server after the test. A server left running keeps the test file from ending.
- Keep the fake OpenCode true to the bundled one. `opencode-api-spec.integration.test.ts` checks each call of `OpencodeServerApi` against the API spec that the bundled OpenCode serves. A new call needs its own case there, or the typecheck fails. It checks each event that the fake one sends too. When a bump of `@opencode/cli` fails the test, change the fake.
- Test what an agent does with a message or a permission on the bundled OpenCode, with the model of `startStubModel()`, which answers from this computer. Give its `environment` to OpenCode too. Otherwise a slow start can pick a free model online, and the test sends its prompt there.
- Test what OpenCode keeps in memory, such as the config of a folder, on the fake and on the bundled one, with `OPENCODE_PROGRAMS` of `test/support/opencode-home.ts`.

## Kinds of tests

| Kind        | Where                                         | Runs                                                                        |
| ----------- | --------------------------------------------- | --------------------------------------------------------------------------- |
| Unit (main) | `*.unit.test.ts` outside `src/renderer/`      | `node --test`: domain & architecture rules, using `test/support` generators |
| Unit (UI)   | `src/renderer/**/*.unit.test.ts`              | Vitest (`happy-dom`), `@testing-library/vue`, `@pinia/testing`, `axe-core`  |
| Integration | `*.integration.test.ts`, next to the use case | Use cases with real git, files and HTTP clients, on fake services           |
| End to end  | `test/e2e/*.e2e.test.ts`                      | The real app through Playwright, in development or packaged mode            |

## How a test is written

Tests follow Arrange, Act, Assert, with a blank line between the sections. Cases that differ only by their data use `itParam`. Test data comes from the `generate…` functions in `test/support/generators/`.
