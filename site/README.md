# The docs site

The site of devaim on GitHub Pages: https://jaysongalante.github.io/devaim/. It has 4 parts:

- the user guide, in English and French, from `docs/help/`;
- the technical docs, from `docs/`;
- Coming soon, from the Next and Later phases of `ROADMAP.md` and their issues on GitHub;
- the design-system explorer, from the stories of `src/renderer/shared/ui` ([The explorer](../docs/window/design-system.md#the-explorer)).

The guide and technical docs come from the repository's Markdown files. Only the landing page (`scripts/home-data.ts`) and site menus (`scripts/site-texts.ts`) live in `site/`.

## Commands

From the root of the repository:

```sh
npm ci --prefix site   # once: VitePress 1.6, Vite 6 and Mermaid, apart from the app
npm run docs:dev       # serves the site on your machine
npm run docs:build     # builds it into site/.vitepress/dist
```

VitePress 1.6 asks for Vite 5, which has no fix for a critical flaw of its dev server ([GHSA-p4f5-76q4-ffq7](https://github.com/advisories/GHSA-p4f5-76q4-ffq7)). So `overrides` in `site/package.json` sets Vite 6.4.6. Remove it once a stable VitePress asks for a fixed Vite.

In `site/`:

- `npm test` runs the unit tests, and `npm run typecheck` checks the types.
- `npm run check:browser` checks the built site in Chromium: the markers, the zoom, the languages, the links, the search, Coming soon and the explorer. Build the explorer first, with `npm run explorer:build` at the root. It also runs axe-core in both themes. It needs Chromium for Playwright, once: `npx playwright install chromium` in `site/`.
- `npm run check:browser -- --only notes,diagrams` runs only some areas: notes, nav, links, coming-soon, pages, diagrams, explorer, accessibility.
- CI does not run the browser checks. Run them after `npm run build`, whenever you change the theme, a component or the build of the content.

Coming soon reads GitHub. The build takes the token of `BOARD_TOKEN`, `GH_TOKEN` or `GITHUB_TOKEN`, or else the one of `gh auth login`.

## How a build goes

1. `scripts/build-content.ts` copies the pages and their images into `site/.content`, and writes `site/.generated`:
   - the map of the pages and the menus, in `manifest.json`;
   - the landing page data, in `home.json`;
   - the issues of Coming soon, in `coming-soon.json`.
2. VitePress builds `site/.content` with `.vitepress/config.mts`.
3. `.vitepress/markdown.ts` reads each link and image as GitHub reads it, from its file in the repository:
   - a link to a doc opens its page on the site;
   - a link to any other file opens it on GitHub;
   - a link to nothing, to a missing anchor, or out of the repository fails the build;
   - so does a relative link written in HTML, and a box link of a diagram to a missing file.

| File                                      | What it holds                                                                                                               |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `scripts/content-map.ts`                  | Which file becomes which page, and the order of the menus                                                                   |
| `scripts/links.ts`                        | Where a link or an image goes                                                                                               |
| `scripts/tree.ts`                         | The links of a folder tree, such as the one of `docs/architecture.md`                                                       |
| `scripts/roadmap.ts`, `scripts/github.ts` | The phases of `ROADMAP.md`, and their issues on GitHub                                                                      |
| `scripts/coming-soon-view.ts`             | What Coming soon shows: the state of an issue, the labels, the filters                                                      |
| `scripts/home-data.ts`                    | The landing page copy, showcase tabs, providers, roadmap picks and FAQ                                                      |
| `scripts/site-texts.ts`                   | The words of the site itself, such as its menus, in English and French                                                      |
| `annotations.ts`                          | The numbered markers of the help screenshots                                                                                |
| `.vitepress/theme/`                       | The colors of devaim, and the components: `HomeLanding`, `DocImage`, `MermaidDiagram`, `ComingSoon`, `DesignSystemExplorer` |

## Rules

- After new help screenshots (`npm run docs:images`, #164), check the place of each marker in both languages.
- A marker of `annotations.ts` sits on the corner of a box, or at the end that stays put in French. When the French window moves a part, give its place in `at.fr`.
- A note of a marker has 20 words at most, in English and French.
- A note writes the name of a button in bold, `**Sync now**`, with the exact label of the app, from `src/shared/i18n/locales/`. Its test asks each bold name to be one label, the same in both languages. No label of 2 words or more may be outside bold.
- The custom parts meet WCAG 2.2 AA in the light and dark themes.

## Publishing

`.github/workflows/pages.yml` builds the site:

- on each pull request that changes what it shows, without publishing it;
- on each push to `main`, once a day at 06:30 UTC, and by hand, and then publishes it.
