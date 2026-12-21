# devaim: instructions for coding agents

devaim is an Electron desktop app in TypeScript: a main process, a preload, and a window that moves screen by screen from hand-built DOM to Vue 3 (#133). This file holds only what holds everywhere. Find the docs of your task in [docs/index.md](docs/index.md), and read them before you change code.

## Commands

Node 26. `npm install` also installs the git hook that refuses a push to `main`. Every command is in the [README](README.md#develop).

| Command             | What it checks                                                                                                                                  |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run typecheck` | Strict TypeScript and the Vue templates (`vue-tsc --noEmit`)                                                                                    |
| `npm run lint`      | ESLint, on the code of the window moved to Vue, with its boundaries                                                                             |
| `npm run format`    | Prettier, Markdown included                                                                                                                     |
| `npm test`          | The unit and the integration tests, with the architecture test                                                                                  |
| `npm run test:e2e`  | The app in Electron, on a demo repository and fakes, in about 5 minutes. Pull requests do not run it; **Publish release** runs it on the `.deb` |

Each commit must pass `npm run typecheck`, `npm run lint`, `npm run format:check` and `npm test` on its own. CI runs them on each pull request, with the build. The tier of the pull request says when to run them.

In a session of OpenCode, run the tests without its `OPENCODE_*` variables: an integration test of the providers fails with `OPENCODE_DISABLE_FREE_MODELS`. `env $(env | grep -o '^OPENCODE[A-Z_]*' | sed 's/^/-u /') npm test` drops them.

## Rules that hold everywhere

Lint, in `eslint.config.js`, and the architecture test, `src/architecture.unit.test.ts`, enforce most of these rules.

- `main` changes only through a pull request, merged with a squash: never push to it ([Git flow and releases](docs/workflows/git-flow-and-releases.md)).
- Every call between the processes is in the contract, `src/shared/contract/devaim-api.ts`, imported from `#shared/contract` ([One contract](docs/architecture.md#one-contract)).
- An import that leaves its context uses an alias, such as `#shared/*`, `#main/*` or `#renderer/*`; one inside its context stays relative ([Imports by alias](docs/architecture.md#imports-by-alias)).
- Code passes text keys, never words: `text('the.key')`, `rawText(value)` for data, `UserFacingError('the.key')` for an error, each key in both `en.json` and `fr.json` ([Add a wording](docs/workflows/add-a-wording.md)).
- In the window, only the adapters, `<context>/infrastructure/`, and `src/renderer/main.ts` touch `window.devaim` ([Data from the main process](docs/window/data-from-main-process.md)).
- A Vue screen draws its controls with the `Base*` components of `shared/ui`, and a terminal or Markdown with the widgets of `shared/widgets` ([Design system](docs/window/design-system.md), [Widgets](docs/window/widgets.md)).
- A switch over every value of a union ends with `default: throw new UnreachableCaseError(value);` ([Coding guidelines](docs/coding-guidelines.md#a-switch-over-every-value-of-a-union)).
- A test follows Arrange, Act, Assert, with its data from `test/support/generators/` ([Tests](docs/testing.md)).
- A pull request that changes a rule, a convention or a workflow changes the doc that states it ([The docs](docs/index.md#rules)).
- Before a push, run the checks of the pull request's tier ([Check a pull request](docs/workflows/check-a-pull-request.md)).
