// Checks the built site in Chromium: the markers, the zoom, the languages, the links, the search, Coming soon and the
// design-system explorer.
// It also runs axe-core (WCAG 2.2 A and AA) on the main pages, in the light and dark themes.
// CI does not run it (user decision, #237). Run it by hand whenever you change the theme, a component or the build of the content.
// Usage, in site/: npm run build, then npm run check:browser [-- --only <areas>].
import { type ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { type Page, chromium } from 'playwright';
import { ANNOTATIONS, toNoteText } from '../annotations.ts';
import type { Language } from './content-map.ts';
import { REPOSITORY_ROOT, SITE_ROOT } from './paths.ts';
import { SITE_BASE } from './repository.ts';

const PORT = 4599;
const BASE = `http://localhost:${String(PORT)}${SITE_BASE}`;
const AXE = path.join(SITE_ROOT, 'node_modules', 'axe-core', 'axe.min.js');
const UI_DIRECTORY = path.join(REPOSITORY_ROOT, 'src', 'renderer', 'shared', 'ui');
const AXE_PAGES = [
  '',
  'fr/',
  'guide/getting-started',
  'fr/guide/bug-investigation',
  'technical/architecture',
  'technical/window/shell',
  'roadmap',
  'coming-soon',
  'design-system',
];

interface AxeResult {
  violations: { id: string; help: string; nodes: { target: string[] }[] }[];
}

const results: { name: string; ok: boolean; detail: string }[] = [];
const check = (name: string, ok: boolean, detail = '') => results.push({ name, ok, detail });

async function startPreview(): Promise<ChildProcess> {
  // Another preview on the port would serve another build, and the checks would pass on it.
  const isTaken = await fetch(BASE).then(
    () => true,
    () => false,
  );
  if (isTaken) throw new Error(`Something already answers on ${BASE}: another check of the site runs. Wait for it.`);
  const preview = spawn(
    process.execPath,
    [path.join(SITE_ROOT, 'node_modules', 'vitepress', 'bin', 'vitepress.js'), 'preview', '--port', String(PORT)],
    {
      cwd: SITE_ROOT,
      stdio: 'ignore',
    },
  );
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const isUp = await fetch(BASE).then(
      (response) => response.ok,
      () => false,
    );
    if (isUp) return preview;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  preview.kill();
  throw new Error(`The preview did not answer on ${BASE}: run npm run build first.`);
}

async function checkMarkersAndZoom(page: Page): Promise<void> {
  await page.goto(`${BASE}guide/getting-started`, { waitUntil: 'networkidle' });
  const marker = page.locator('.doc-image__number').first();
  await marker.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  check('Tab reaches a marker', await marker.evaluate((element) => element === document.activeElement));
  const tip = page.locator('.doc-image__marker').first().locator('.doc-image__tip');
  check('its note shows on focus', await tip.isVisible());
  await page.keyboard.press('Escape');
  check('Esc hides the note', !(await tip.isVisible()));
  await marker.blur();
  await page.locator('.doc-image__marker').nth(1).hover();
  check('a note shows on hover', await page.locator('.doc-image__marker').nth(1).locator('.doc-image__tip').isVisible());
  const describedBy = (await marker.getAttribute('aria-describedby')) ?? '';
  check('a marker is described by its note in the list', (await page.locator(`[id="${describedBy}"]`).count()) === 1, describedBy);
  const screenshot = page.locator('.doc-image__zoom img').first();
  await screenshot.scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  check(
    'the screenshots of the help load',
    await screenshot.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0),
  );
  await checkNotes(page);
  const zoom = page.locator('.doc-image__zoom').first();
  await zoom.click();
  check('the zoom has a name', ((await page.locator('dialog.doc-image__dialog[open]').getAttribute('aria-label')) ?? '') !== '');
  check('a click on an image opens the zoom', (await page.locator('dialog.doc-image__dialog[open]').count()) === 1);
  await page.keyboard.press('Escape');
  check('Esc closes the zoom', (await page.locator('dialog.doc-image__dialog[open]').count()) === 0);
  check('the focus goes back to the image', await zoom.evaluate((element) => element === document.activeElement));
}

// WCAG 1.4.13: a note stays while the pointer moves onto it, and Esc closes it from anywhere.
// A hover elsewhere does not take away the note of the focused marker. A click or a tap opens a note.
// No number covers an open note: each point of the note is the note itself (WCAG 1.4.13, hoverable).
async function checkNotesUncovered(page: Page): Promise<void> {
  const covered: string[] = [];
  for (const path of ['guide/getting-started', 'guide/dri-project', 'guide/feature-implementation']) {
    await page.goto(BASE + path, { waitUntil: 'networkidle' });
    const numbers = page.locator('.doc-image__number');
    for (let index = 0; index < (await numbers.count()); index += 1) {
      await numbers.nth(index).scrollIntoViewIfNeeded();
      // A pointer left over a marker would show that marker's note instead.
      await page.mouse.move(0, 0);
      await numbers.nth(index).focus();
      const hits = await page.locator('.doc-image__bubble:visible').evaluate((bubble) => {
        // Only a point inside the window can be tested.
        bubble.scrollIntoView({ block: 'nearest' });
        const box = bubble.getBoundingClientRect();
        let count = 0;
        for (let x = box.left + 2; x < box.right - 2; x += 4) {
          for (let y = box.top + 2; y < box.bottom - 2; y += 4) {
            if (!bubble.contains(document.elementFromPoint(x, y))) count += 1;
          }
        }
        return count;
      });
      if (hits > 0) covered.push(`${path} ${String(index + 1)}`);
    }
  }
  check('no number covers an open note', covered.length === 0, covered.join(', '));
}

async function checkNotes(page: Page): Promise<void> {
  const markers = page
    .locator('.doc-image', { has: page.locator('.doc-image__marker') })
    .first()
    .locator('.doc-image__marker');
  const tipOf = (index: number) => markers.nth(index).locator('.doc-image__tip');
  await page.locator('h1').first().click();
  await markers.nth(0).locator('button').hover();
  const bubble = await tipOf(0).locator('.doc-image__bubble').boundingBox();
  const start = await markers.nth(0).locator('button').boundingBox();
  if (bubble && start) {
    // 2 px at a time, so the pointer crosses any gap between the number and its note.
    const distance = Math.hypot(
      bubble.x + bubble.width / 2 - (start.x + start.width / 2),
      bubble.y + bubble.height / 2 - (start.y + start.height / 2),
    );
    await page.mouse.move(bubble.x + bubble.width / 2, bubble.y + bubble.height / 2, { steps: Math.ceil(distance / 2) });
  }
  check('a note stays while the pointer moves onto it', await tipOf(0).isVisible());
  await page.keyboard.press('Escape');
  check('Esc closes a note opened by hover, with the focus elsewhere', !(await tipOf(0).isVisible()));
  await page.mouse.move(0, 0);
  await markers.nth(0).locator('button').focus();
  await markers.nth(2).locator('button').hover();
  await page.mouse.move(0, 0);
  check('the note of the focused marker comes back after a hover elsewhere', await tipOf(0).isVisible());
  await page.locator('h1').first().click();
  await markers.nth(1).locator('button').click();
  await page.mouse.move(0, 0);
  check('a click opens a note, which stays when the pointer leaves', await tipOf(1).isVisible());
  await markers.nth(1).locator('button').click();
  await page.mouse.move(0, 0);
  check('a second click keeps the note open', await tipOf(1).isVisible());
  await page.keyboard.press('Tab');
  await page.mouse.move(0, 0);
  check('Tab after a click shows the note of the focused marker', (await tipOf(2).isVisible()) && !(await tipOf(1).isVisible()));
  await markers.nth(3).locator('button').hover();
  await page.keyboard.press('Escape');
  await page.mouse.move(0, 0);
  check('after Esc, a pointer that leaves brings no note back', (await page.locator('.doc-image__tip:visible').count()) === 0);
  check('a note is hidden from screen readers, which read the list', (await tipOf(0).getAttribute('aria-hidden')) === 'true');
  await page.locator('h1').first().click();
  await page.keyboard.press('Tab');
  for (
    let step = 0;
    step < 60 &&
    !(await markers
      .nth(0)
      .locator('button')
      .evaluate((element) => element === document.activeElement));
    step += 1
  ) {
    await page.keyboard.press('Tab');
  }
  const ring = await markers
    .nth(0)
    .locator('button')
    .evaluate((element) => getComputedStyle(element).outlineStyle);
  check('a marker shows a focus ring', ring !== 'none', ring);
}

// Compared with the files of the help: a page that docs/help/README.md forgets is also missing from the menu of the site.
async function checkGuideIndex(page: Page, language: Language): Promise<void> {
  const helpPages = fs.readdirSync(path.join(REPOSITORY_ROOT, 'docs', 'help', language)).filter((file) => file.endsWith('.md'));
  const guideLinks = await page.locator('.vp-doc li a').evaluateAll((links) => links.map((link) => link.getAttribute('href') ?? ''));
  const guidePages = guideLinks.map((href) => `${path.basename(href)}.md`);
  check(
    `the guide index lists each page of the guide (${language})`,
    guidePages.sort().join() === helpPages.sort().join(),
    guidePages.join(', '),
  );
}

async function checkPages(page: Page): Promise<void> {
  await page.goto(BASE, { waitUntil: 'networkidle' });
  check('the home wraps its content in a main landmark', (await page.locator('main.home-landing').count()) === 1);
  check('the home shows the markers of its screenshot', (await page.locator('.doc-image__number').count()) === 8);
  const downloadHref = (await page.locator('.home-hero .VPButton.brand').first().getAttribute('href')) ?? '';
  check('the primary button of the home links to the latest release', downloadHref.endsWith('/releases/latest'), downloadHref);
  const tabs = page.locator('.home-tabs [role="tab"]');
  const controlsOk = await tabs.evaluateAll((buttons) =>
    buttons.every((button) => {
      const panelId = button.getAttribute('aria-controls');
      return panelId !== null && document.getElementById(panelId)?.getAttribute('role') === 'tabpanel';
    }),
  );
  check('every showcase tab controls an existing tabpanel', controlsOk);
  const heroImage = page.locator('.home-window-frame:not([hidden]) img').first();
  const inactiveLazy = await page
    .locator('.home-window-frame[hidden] img')
    .evaluateAll((images) => images.length === 3 && images.every((img) => img.getAttribute('loading') === 'lazy'));
  check(
    'the hero showcase image loads eagerly while inactive tabs stay lazy',
    (await heroImage.getAttribute('loading')) === 'eager' &&
      (await heroImage.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0)) &&
      inactiveLazy,
  );
  const initialImage = (await heroImage.getAttribute('src')) ?? '';
  await tabs.nth(1).click();
  const clickedImage = (await page.locator('.home-window-frame:not([hidden]) img').first().getAttribute('src')) ?? '';
  check(
    'clicking a showcase tab switches its image and roving tabindex',
    clickedImage !== initialImage &&
      clickedImage.includes('overview.png') &&
      (await tabs.nth(1).getAttribute('tabindex')) === '0' &&
      (await tabs.nth(0).getAttribute('tabindex')) === '-1',
    clickedImage,
  );
  await tabs.nth(1).focus();
  await page.keyboard.press('ArrowRight');
  const keyboardImage = (await page.locator('.home-window-frame:not([hidden]) img').first().getAttribute('src')) ?? '';
  check(
    'arrow keys move selection and focus between showcase tabs',
    (await tabs.nth(2).getAttribute('aria-selected')) === 'true' &&
      (await tabs.nth(2).evaluate((element) => element === document.activeElement)) &&
      keyboardImage.includes('bug-dashboard.png'),
    keyboardImage,
  );
  await page.keyboard.press('Home');
  check(
    'Home returns selection and focus to the first showcase tab',
    (await tabs.nth(0).getAttribute('aria-selected')) === 'true' &&
      (await tabs.nth(0).evaluate((element) => element === document.activeElement)),
  );
  const workflowLabelsOk = await page.locator('.home-workflow').evaluateAll(
    (cards) =>
      cards.length === 4 &&
      cards.every((card) => {
        const title = card.querySelector('.home-workflow__title')?.textContent?.trim() ?? '';
        const label = card.querySelector('.home-workflow__link')?.getAttribute('aria-label') ?? '';
        return title !== '' && label.includes(title);
      }),
  );
  check('each workflow guide link names its workflow in aria-label', workflowLabelsOk);
  check(
    'the home lists the model providers, roadmap topics and FAQ',
    (await page.locator('.home-provider').count()) === 8 &&
      (await page.locator('.home-topic').count()) > 0 &&
      (await page.locator('.home-faq__item').count()) === 4,
  );
  const bentoImage = page.locator('.home-bento .doc-image__zoom img').first();
  await bentoImage.scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  check(
    'the bento overview image on the home loads',
    await bentoImage.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0),
  );
  const annotatedImage = page.locator('.home-annotated .doc-image__zoom img').first();
  await annotatedImage.scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  check(
    'the annotated bug dashboard on the home loads',
    await annotatedImage.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0),
  );
  await page.goto(`${BASE}fr/`, { waitUntil: 'networkidle' });
  check('French home marks English roadmap topics with lang="en"', (await page.locator('.home-topics').getAttribute('lang')) === 'en');
  await page.locator('.home-tabs [role="tab"]').nth(3).click();
  const frenchDri = page.locator('.home-window-frame:not([hidden]) img').first();
  await page.waitForTimeout(400);
  const frenchDriSrc = (await frenchDri.getAttribute('src')) ?? '';
  check(
    'the French home DRI tab loads the French DRI screenshot',
    frenchDriSrc.includes('/fr/dri-dashboard.png') &&
      (await frenchDri.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0)),
    frenchDriSrc,
  );
  const frenchAnnotated = page.locator('.home-annotated .doc-image__zoom img').first();
  await frenchAnnotated.scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  const frenchAnnotatedSrc = (await frenchAnnotated.getAttribute('src')) ?? '';
  check(
    'the French home shows the French annotated bug dashboard',
    frenchAnnotatedSrc.includes('/fr/bug-dashboard.png') &&
      (await frenchAnnotated.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0)),
    frenchAnnotatedSrc,
  );
  await page.goto(BASE, { waitUntil: 'networkidle' });
  const logo = page.locator('.VPNavBarTitle img').first();
  check('the logo loads', await logo.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0));
  const favicon = await page.locator('link[rel="icon"]').first().getAttribute('href');
  const faviconAnswer = await page.request.get(new URL(favicon ?? '', BASE).href);
  const faviconType = faviconAnswer.headers()['content-type'] ?? '';
  check(
    'the icon of the browser tab loads',
    faviconAnswer.ok() && faviconType.startsWith('image/svg+xml'),
    `${String(favicon)}: ${faviconType}`,
  );
  await page.goto(`${BASE}guide/`, { waitUntil: 'networkidle' });
  await checkGuideIndex(page, 'en');
  await page.goto(`${BASE}fr/guide/`, { waitUntil: 'networkidle' });
  await checkGuideIndex(page, 'fr');
  await page.goto(`${BASE}fr/guide/getting-started`, { waitUntil: 'networkidle' });
  const frenchNote = (await page.locator('.doc-image__note').first().textContent()) ?? '';
  check(
    'a French page lists the French notes',
    frenchNote.includes(toNoteText(ANNOTATIONS['new-project']?.[0]?.note.fr ?? '-')),
    frenchNote,
  );
  await page.goto(`${BASE}fr/guide/feature-implementation`, { waitUntil: 'networkidle' });
  const place = await page
    .locator('.doc-image', { has: page.locator('img[src*="/review.png"]') })
    .locator('.doc-image__marker')
    .nth(2)
    .getAttribute('style');
  check('a French screenshot takes the French place of a marker', (place ?? '').replace(/\s/g, '').includes('top:23.8%'), place ?? '');
  const frenchMarker = page
    .locator('.doc-image', { has: page.locator('img[src*="/review.png"]') })
    .locator('.doc-image__marker')
    .first();
  await frenchMarker.locator('button').focus();
  const frenchBubble = (await frenchMarker.locator('.doc-image__bubble').textContent()) ?? '';
  check('a French note shows in French', frenchBubble === toNoteText(ANNOTATIONS['review']?.[0]?.note.fr ?? '-'), frenchBubble);
  const boldName = (await frenchMarker.locator('.doc-image__bubble strong').first().textContent()) ?? '';
  check('a note shows the name of a button in bold', boldName === 'Paramètres', boldName);
  const listName =
    (await page
      .locator('.doc-image', { has: page.locator('img[src*="/review.png"]') })
      .locator('.doc-image__note strong')
      .first()
      .textContent()) ?? '';
  check('the list under the image shows the names in bold too', listName === 'Paramètres', listName);
  await page.setViewportSize({ width: 800, height: 900 });
  await page.goto(`${BASE}guide/getting-started`, { waitUntil: 'networkidle' });
  const outside: string[] = [];
  const numbers = page.locator('.doc-image__number');
  for (let index = 0; index < (await numbers.count()); index += 1) {
    await numbers.nth(index).focus();
    const box = await page.locator('.doc-image__bubble:visible').boundingBox();
    if (!box || box.x < 0 || box.x + box.width > 800) outside.push(String(index + 1));
  }
  check('every note stays inside a window of 800 px', outside.length === 0, `markers ${outside.join(', ')}`);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE}guide/getting-started`, { waitUntil: 'networkidle' });
  check(
    'a narrow screen hides the markers and keeps the list',
    !(await page.locator('.doc-image__marker').first().isVisible()) && (await page.locator('.doc-image__note').first().isVisible()),
  );
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  check('a narrow page does not scroll sideways', width <= 390, `${String(width)} px`);
  await page.setViewportSize({ width: 320, height: 800 });
  const smallest: string[] = [];
  for (const path of ['', 'coming-soon', 'guide/getting-started', 'technical/architecture', 'fr/']) {
    await page.goto(BASE + path, { waitUntil: 'networkidle' });
    const pageWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    if (pageWidth > 320) smallest.push(`${path}: ${String(pageWidth)} px`);
  }
  check('no page scrolls sideways at 320 px (WCAG 1.4.10)', smallest.length === 0, smallest.join(', '));
  await page.setViewportSize({ width: 1440, height: 900 });
}

// WCAG 2.5.8: markers are 24 px apart at least. Under 600 px of image, only the list shows.
async function checkMarkerSpacing(page: Page): Promise<void> {
  const problems: string[] = [];
  for (const width of [1440, 1280, 1152, 1024, 960, 900, 800, 720, 640, 600, 560, 480]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${BASE}guide/feature-implementation`, { waitUntil: 'networkidle' });
    const images = await page.locator('.doc-image', { has: page.locator('.doc-image__marker') }).evaluateAll((elements) =>
      elements.map((element) => {
        const imageWidth = element.getBoundingClientRect().width;
        const markers = [...element.querySelectorAll('.doc-image__marker')].filter((marker) => getComputedStyle(marker).display !== 'none');
        const centres = markers.map((marker) => {
          const box = marker.getBoundingClientRect();
          return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
        });
        let closest = Infinity;
        for (const [index, first] of centres.entries()) {
          for (const second of centres.slice(index + 1)) closest = Math.min(closest, Math.hypot(first.x - second.x, first.y - second.y));
        }
        return { imageWidth, shown: markers.length, closest };
      }),
    );
    for (const { imageWidth, shown, closest } of images) {
      if (imageWidth < 600 && shown > 0) problems.push(`${String(width)} px: markers on an image of ${imageWidth.toFixed(0)} px`);
      if (shown > 1 && closest < 24) problems.push(`${String(width)} px: markers ${closest.toFixed(1)} px apart`);
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  check('markers stay 24 px apart, and hide under 600 px of image', problems.length === 0, problems.slice(0, 3).join('; '));
}

// The nav bar fits from 768 px, where it replaces the menu button, in both languages.
async function checkNavWidth(page: Page): Promise<void> {
  const wide: string[] = [];
  for (const path of ['guide/projects', 'fr/guide/projects']) {
    for (let width = 768; width <= 960; width += 16) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(BASE + path, { waitUntil: 'networkidle' });
      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      if (scrollWidth > width) wide.push(`${path} at ${String(width)} px: ${String(scrollWidth)} px`);
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  check('no page scrolls sideways from 768 to 960 px', wide.length === 0, wide.slice(0, 3).join('; '));
}

async function openInTheme(page: Page, path: string, theme: 'light' | 'dark'): Promise<void> {
  await page.goto(BASE + path, { waitUntil: 'networkidle' });
  await page.evaluate((value) => {
    localStorage.setItem('vitepress-theme-appearance', value);
  }, theme);
  await page.reload({ waitUntil: 'networkidle' });
}

async function forgetTheme(page: Page): Promise<void> {
  await page.evaluate(() => {
    localStorage.removeItem('vitepress-theme-appearance');
  });
}

const COLORS = {
  light: {
    link: 'rgb(1, 95, 142)',
    linkHover: 'rgb(1, 78, 117)',
    openPage: 'rgb(14, 106, 67)',
    button: 'rgb(19, 122, 79)',
    buttonLabel: 'rgb(255, 255, 255)',
  },
  dark: {
    link: 'rgb(79, 185, 252)',
    linkHover: 'rgb(136, 206, 254)',
    openPage: 'rgb(74, 201, 148)',
    button: 'rgb(74, 201, 148)',
    buttonLabel: 'rgb(12, 61, 14)',
  },
};
const PAGE_LINK = '.vp-doc p a, .vp-doc li a';
const EXPLORER_LINK = '.design-system-explorer__fallback a';
const MAIN_BUTTON = '.VPButton.brand';
const TOP_LINK = '.VPLocalNavOutlineDropdown .top-link';

type StyleName =
  | 'accentColor'
  | 'color'
  | 'backgroundColor'
  | 'borderTopColor'
  | 'outline'
  | 'outlineOffset'
  | 'outlineStyle'
  | 'textDecorationLine';

function readStyle(page: Page, selector: string, property: StyleName): Promise<string> {
  return page
    .locator(selector)
    .first()
    .evaluate((element, name) => getComputedStyle(element)[name], property);
}

function checkAll(name: string, expected: string, actual: string[]): void {
  check(
    name,
    actual.every((value) => value === expected),
    actual.join(' / '),
  );
}

// The label of a button at rest, under the pointer, then pressed. The pointer leaves before the release, so no page opens.
async function readLabelColors(page: Page, selector: string): Promise<string[]> {
  const readSettledColor = async () => {
    await page.waitForTimeout(400);
    return readStyle(page, selector, 'color');
  };
  const atRest = await readSettledColor();
  await page.locator(selector).first().hover();
  const underPointer = await readSettledColor();
  await page.mouse.down();
  const pressed = await readSettledColor();
  await page.mouse.move(0, 0);
  await page.mouse.up();
  return [atRest, underPointer, pressed];
}

// Links take the sky blue of the app. The buttons, the choices, and the open page in the menus, take its green.
async function checkColors(page: Page): Promise<void> {
  for (const theme of ['light', 'dark'] as const) {
    const { link, linkHover, openPage, button, buttonLabel } = COLORS[theme];
    await openInTheme(page, '', theme);
    const card = await readStyle(page, '.home-workflow__link', 'color');
    checkAll(`the active showcase tab uses the green accent in the ${theme} theme`, openPage, [
      await readStyle(page, '.home-tab--active', 'borderTopColor'),
      await readStyle(page, '.home-tab--active', 'color'),
    ]);
    checkAll(`the main button of the home is green in the ${theme} theme`, button, [await readStyle(page, MAIN_BUTTON, 'backgroundColor')]);
    checkAll(
      `the label of the main button of the home has the color of the app in the ${theme} theme`,
      buttonLabel,
      await readLabelColors(page, MAIN_BUTTON),
    );

    await page.goto(`${BASE}coming-soon`, { waitUntil: 'networkidle' });
    const choices = ['.coming-soon__filters input[type="radio"]', '.coming-soon__filters input[type="checkbox"]'];
    checkAll(
      `the choices of Coming soon are green in the ${theme} theme`,
      button,
      await Promise.all(choices.map((choice) => readStyle(page, choice, 'accentColor'))),
    );

    await page.goto(`${BASE}design-system`, { waitUntil: 'networkidle' });
    const explorer = await readStyle(page, EXPLORER_LINK, 'color');
    checkAll(`the link of the explorer is underlined in the ${theme} theme`, 'underline', [
      await readStyle(page, EXPLORER_LINK, 'textDecorationLine'),
    ]);

    await page.goto(`${BASE}technical/architecture`, { waitUntil: 'networkidle' });
    const openPages = ['.VPSidebarItem.is-active > .item .link > .text', '.VPNavBarMenuLink.active'];
    checkAll(
      `the open page is green in the menus in the ${theme} theme`,
      openPage,
      await Promise.all(openPages.map((menu) => readStyle(page, menu, 'color'))),
    );
    const links = await Promise.all([PAGE_LINK, '.VPDocFooter .title', '.VPSkipLink'].map((place) => readStyle(page, place, 'color')));
    await page.locator(PAGE_LINK).first().hover();
    await page.waitForTimeout(400);
    checkAll(`a link changes under the pointer in the ${theme} theme`, linkHover, [await readStyle(page, PAGE_LINK, 'color')]);

    await page.setViewportSize({ width: 390, height: 800 });
    await page.locator('.VPLocalNavOutlineDropdown button').click();
    const top = await readStyle(page, TOP_LINK, 'color');
    await page.setViewportSize({ width: 1440, height: 900 });
    checkAll(`the links are sky blue in the ${theme} theme`, link, [card, explorer, ...links, top]);
  }
  await forgetTheme(page);
}

// The focus takes the color of the links, on the controls only, and inside those whose surroundings cut a ring.
async function checkFocusRings(page: Page): Promise<void> {
  const focus = async (selector: string, property: StyleName) => {
    // The Tab key first: the browser rings only what the keyboard focuses.
    await page.keyboard.press('Tab');
    await page.locator(selector).first().focus();
    return readStyle(page, ':focus', property);
  };
  for (const theme of ['light', 'dark'] as const) {
    const { link } = COLORS[theme];
    await openInTheme(page, '', theme);
    const homeControls = [await focus('.home-tab', 'outline'), await focus('.home-workflow__link', 'outline')];
    await page.goto(`${BASE}coming-soon`, { waitUntil: 'networkidle' });
    const fields = [await focus('.coming-soon__phases input', 'outline'), await focus('.coming-soon__label-filter select', 'outline')];
    await page.goto(`${BASE}technical/architecture`, { waitUntil: 'networkidle' });
    const others = [await focus('.VPSidebarItem.is-active > .item .link', 'outline'), await focus('.VPNavBarSearch button', 'outline')];
    checkAll(`a sky blue ring shows the focus in the ${theme} theme`, `2px solid ${link}`, [...homeControls, ...fields, ...others]);

    await page.keyboard.press('Control+k');
    checkAll(`the bar of the search field shows its focus in the ${theme} theme`, link, [
      await readStyle(page, '.VPLocalSearchBox .search-bar', 'borderTopColor'),
    ]);
    checkAll(`the search field has no second ring in the ${theme} theme`, 'none', [
      await readStyle(page, '.VPLocalSearchBox .search-input:focus', 'outlineStyle'),
    ]);
    await page.keyboard.press('Escape');
  }
  await forgetTheme(page);

  const inset = [await focus('.vp-doc pre', 'outlineOffset')];
  await page.setViewportSize({ width: 390, height: 800 });
  await page.locator('.VPLocalNavOutlineDropdown button').click();
  inset.push(await focus(TOP_LINK, 'outlineOffset'));
  await page.keyboard.press('Escape');
  await page.locator('.VPNavBarHamburger').click();
  inset.push(await focus('.VPNavScreenTranslations .title', 'outlineOffset'));
  await page.setViewportSize({ width: 1440, height: 900 });
  checkAll('the ring of a code block, of Return to top and of the languages on a phone is inside them', '-2px', inset);

  await page.goto('about:blank');
  await page.goto(`${BASE}technical/architecture#one-contract`, { waitUntil: 'networkidle' });
  const heading = '#one-contract:focus-visible';
  checkAll('the heading that a link opens shows no ring', 'none', [await readStyle(page, heading, 'outlineStyle')]);
}

// The dots of the kinds of project take the colors of the app in each theme.
async function checkHomeColors(page: Page): Promise<void> {
  const fills: string[] = [];
  for (const theme of ['light', 'dark'] as const) {
    await openInTheme(page, '', theme);
    fills.push(
      await page
        .locator('.project-type--bug')
        .first()
        .evaluate((dot) => getComputedStyle(dot).fill),
    );
  }
  await forgetTheme(page);
  check('the dots of the home follow the theme', fills[0] === 'rgb(192, 34, 43)' && fills[1] === 'rgb(236, 106, 98)', fills.join(' / '));
}

async function checkDiagram(page: Page): Promise<void> {
  const measureText = async (path: string) => {
    await page.goto(BASE + path, { waitUntil: 'networkidle' });
    await page.waitForTimeout(800);
    return page
      .locator('.mermaid-diagram svg')
      .first()
      .evaluate((svg: SVGSVGElement) => {
        const scale = svg.getBoundingClientRect().width / svg.viewBox.baseVal.width;
        const label = svg.querySelector('.nodeLabel') ?? svg.querySelector('text');
        return label ? Number.parseFloat(getComputedStyle(label).fontSize) * scale : 0;
      });
  };
  // The roadmap's diagram is wider than the page: it must scroll, not shrink.
  const roadmapText = await measureText('roadmap');
  check('the text of a wide diagram stays readable: 12 px or more', roadmapText >= 12, `${roadmapText.toFixed(1)} px`);
  const area = page.locator('.mermaid-diagram__drawing').first();
  const areaName = (await area.getAttribute('aria-label')) ?? '';
  check(
    'a wide diagram scrolls in a named area that the keyboard reaches',
    (await area.getAttribute('tabindex')) === '0' && (await area.getAttribute('role')) === 'region' && areaName !== '',
    areaName,
  );
  const textHeight = await measureText('technical/architecture');
  const drawing = page.locator('.mermaid-diagram svg').first();
  check('the text of a diagram is readable: 12 px or more', textHeight >= 12, `${textHeight.toFixed(1)} px`);
  check(
    'a diagram that fits adds no tab stop',
    (await page.locator('.mermaid-diagram__drawing').first().getAttribute('tabindex')) === null,
  );
  const linkName = (await drawing.locator('a').first().getAttribute('aria-label')) ?? '';
  check('a box link is named by its lines', linkName.includes(', '), linkName);
  const before = await drawing.getAttribute('id');
  await page.locator('.VPNavBarAppearance .VPSwitchAppearance').click();
  await page.waitForTimeout(1500);
  const after = await page.locator('.mermaid-diagram svg').first().getAttribute('id');
  check('a theme switch draws the diagram again', before !== after, `${before ?? ''} → ${after ?? ''}`);
  await page.locator('.VPNavBarAppearance .VPSwitchAppearance').click();
}

async function checkLanguages(page: Page): Promise<void> {
  const switchTo = async (label: string) => {
    await page.locator('.VPNavBarTranslations button').hover();
    await page.locator('.VPNavBarTranslations a', { hasText: label }).click();
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(400);
  };
  await page.goto(`${BASE}guide/projects`, { waitUntil: 'networkidle' });
  await switchTo('Français');
  check('the language switch keeps the page of the guide', page.url().endsWith(`${SITE_BASE}fr/guide/projects`), page.url());
  await switchTo('English');
  check('and back', page.url().endsWith(`${SITE_BASE}guide/projects`), page.url());
  await page.goto(`${BASE}technical/architecture`, { waitUntil: 'networkidle' });
  await switchTo('Français');
  check('an English-only page switches to the French home', page.url().endsWith(`${SITE_BASE}fr/`), page.url());
}

async function checkLinks(page: Page): Promise<void> {
  await page.goto(`${BASE}technical/`, { waitUntil: 'networkidle' });
  const hrefs = await page.locator('.vp-doc a').evaluateAll((links) => links.map((link) => link.getAttribute('href') ?? ''));
  check('a link to a doc opens its page on the site', hrefs.includes(`${SITE_BASE}technical/architecture`));
  check('a link to AGENTS.md opens it on GitHub', hrefs.includes('https://github.com/JaysonGalante/devaim/blob/main/AGENTS.md'));
  check('the help index opens the guide index', hrefs.includes(`${SITE_BASE}guide/`));
  await page.goto(`${BASE}technical/architecture`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  const treeLinks = await page.locator('.devaim-tree a').count();
  check('the folder tree links its folders', treeLinks > 10, `${String(treeLinks)} links`);
  const boxLinks = await page
    .locator('.mermaid-diagram svg a')
    .evaluateAll((links) => links.map((link) => link.getAttribute('href') ?? link.getAttribute('xlink:href') ?? ''));
  check(
    'each box of the diagram links to its folder',
    boxLinks.length === 6 && boxLinks.every((href) => href.startsWith('https://github.com/JaysonGalante/devaim/tree/main/src')),
    `${String(boxLinks.length)} links`,
  );
  const edit = await page.locator('.VPDocFooter .edit-link a').getAttribute('href');
  check(
    'Edit this page opens the file of the repository',
    edit === 'https://github.com/JaysonGalante/devaim/edit/main/docs/architecture.md',
    edit ?? '',
  );
}

async function checkSearch(page: Page): Promise<void> {
  const search = async (path: string, words: string) => {
    await page.goto(BASE + path, { waitUntil: 'networkidle' });
    await page.keyboard.press('Control+k');
    await page.locator('.VPLocalSearchBox input').fill(words);
    await page.waitForTimeout(800);
    return page.locator('.VPLocalSearchBox .result').evaluateAll((items) => items.map((item) => item.getAttribute('href') ?? ''));
  };
  await page.goto(`${BASE}fr/guide/troubleshooting`, { waitUntil: 'networkidle' });
  check('a French heading keeps its accents in its anchor, as on GitHub', (await page.locator('h1[id="dépannage"]').count()) === 1);
  const french = await search('fr/', 'Dépannage');
  check(
    'the search finds French pages',
    french.some((href) => href.includes('/fr/guide/troubleshooting')),
  );
  const technical = await search('', 'composition root');
  check(
    'the search finds the technical docs',
    technical.some((href) => href.includes('/technical/')),
  );
}

async function checkComingSoon(page: Page): Promise<void> {
  await page.goto(`${BASE}coming-soon`, { waitUntil: 'networkidle' });
  const count = async () => Number(((await page.locator('.coming-soon__count').textContent()) ?? '').split(' ')[0]);
  const all = await count();
  await page.getByLabel('Later', { exact: true }).check();
  const later = await count();
  const headings = await page.locator('.coming-soon__phase h2').allTextContents();
  check(
    'the phase filter keeps Later only',
    later > 0 && later < all && headings.every((text) => text.startsWith('Later')),
    `${String(all)} → ${String(later)}`,
  );
  await page.getByLabel('All', { exact: true }).check();
  await page.getByLabel('Only with mockups').check();
  const withMockups = await count();
  const cardsWithoutImages = await page.locator('.coming-soon__card:not(:has(.coming-soon__images))').count();
  check(
    '"Only with mockups" keeps the features with images',
    withMockups > 0 && withMockups < all && cardsWithoutImages === 0,
    `${String(withMockups)}`,
  );
  await page.getByLabel('Only with mockups').uncheck();
  const options = await page.locator('.coming-soon__label-filter option').allTextContents();
  check('the label filter lists no priority', options.length > 2 && !options.some((option) => /^P\d$/.test(option)), options.join(', '));
  await page.locator('.coming-soon__label-filter select').selectOption('accessibility');
  const accessibility = await count();
  check('the label filter keeps one label', accessibility >= 1 && accessibility < all, `${String(accessibility)}`);
  const statuses = await page.locator('.coming-soon__status').allTextContents();
  check('each issue shows its board state', statuses.length > 0 && !statuses.includes('Open'), [...new Set(statuses)].join(', '));
  await page.locator('.coming-soon__label-filter select').selectOption('all');
  check('the count is a status message', (await page.locator('.coming-soon__count').getAttribute('role')) === 'status');
  const iconsRow = page.locator('.coming-soon__card', { hasText: '#102' });
  check('a feature lists all its issues', (await iconsRow.locator('.coming-soon__number').count()) === 3);
  const image = page.locator('.coming-soon__images img').first();
  await image.scrollIntoViewIfNeeded();
  await page.waitForTimeout(1500);
  check('the images of an issue load', await image.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0));
}

async function checkAccessibility(theme: 'light' | 'dark'): Promise<void> {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: theme });
  await context.addInitScript((value) => {
    localStorage.setItem('vitepress-theme-appearance', value);
  }, theme);
  const page = await context.newPage();
  const violations = new Set<string>();
  const run = async (state: string, path: string) => {
    await page.addScriptTag({ path: AXE });
    const result = (await page.evaluate(() =>
      (window as unknown as { axe: { run(context: Document, options: object): Promise<unknown> } }).axe.run(document, {
        runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
      }),
    )) as AxeResult;
    for (const { id, nodes } of result.violations)
      for (const node of nodes) violations.add(`${id} on ${path || '/'} (${state}): ${node.target.join(' ')}`);
  };
  for (const path of AXE_PAGES) {
    await page.goto(BASE + path, { waitUntil: 'networkidle' });
    await page.waitForTimeout(500);
    await run('page', path);
    if ((await page.locator('.doc-image__number').count()) > 0) {
      await page.locator('.doc-image__number').first().focus();
      await run('a note', path);
      await page.keyboard.press('Escape');
    }
    if ((await page.locator('.doc-image__zoom').count()) > 0) {
      await page.locator('.doc-image__zoom').first().click();
      await page.waitForTimeout(300);
      await run('the zoom', path);
      await page.keyboard.press('Escape');
    }
  }
  check(`axe-core finds no violation in the ${theme} theme`, violations.size === 0, [...violations].slice(0, 5).join('; '));
  await browser.close();
}

// The design-system explorer: the page embeds the Histoire build, which lists every story of shared/ui and draws each
// one with the styles and the texts of the window. It needs npm run explorer:build, at the root, after the build.
async function checkExplorer(page: Page): Promise<void> {
  // Every story file of shared/ui is in the explorer, and every variant draws with no error on the page.
  const storyFiles = fs.readdirSync(UI_DIRECTORY, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.story.vue'));
  const listing = (await (await fetch(`${BASE}explorer/histoire.json`)).json()) as {
    stories: { id: string; title: string; variants: { id: string; title: string }[] }[];
  };
  check(
    'the explorer has a story for each story file of shared/ui',
    listing.stories.length === storyFiles.length,
    `${String(listing.stories.length)} stories for ${String(storyFiles.length)} files`,
  );
  const failures: string[] = [];
  for (const story of listing.stories) {
    for (const variant of story.variants) {
      const errors: string[] = [];
      const onError = (error: Error) => errors.push(error.message.split('\n')[0] ?? '');
      page.on('pageerror', onError);
      await page.goto(`${BASE}explorer/__sandbox.html?storyId=${story.id}&variantId=${variant.id}`, { waitUntil: 'networkidle' });
      page.off('pageerror', onError);
      if (errors.length > 0) failures.push(`${story.title} / ${variant.title}: ${errors[0] ?? ''}`);
    }
  }
  check('every variant of the explorer draws with no error', failures.length === 0, failures.slice(0, 3).join('; '));

  // The variants of BaseButton: the second button is the primary one, whose label is the text key common.save.
  const story = 'src-renderer-shared-ui-actions-basebutton-story-vue';
  await page.goto(`${BASE}explorer/__sandbox.html?storyId=${story}&variantId=${story}-1`, { waitUntil: 'networkidle' });
  const primary = page.getByRole('button', { name: 'Save' }).nth(1);
  await primary.waitFor({ timeout: 15000 });
  // The color of the accent token, as the browser computes it, against the background of the primary button.
  const { background, accent } = await primary.evaluate((button) => {
    const probe = document.body.appendChild(document.createElement('span'));
    probe.style.color = 'var(--accent)';
    const color = getComputedStyle(probe).color;
    probe.remove();
    return { background: getComputedStyle(button).backgroundColor, accent: color };
  });
  check('a story draws a component with the texts and the tokens of the window', background === accent, `${background} for ${accent}`);

  // BaseCheckboxList draws .connector-list, which styles.scss still holds: the explorer loads it, and the story takes
  // the whole width of the preview, not the first column of the shell of the window.
  const list = 'src-renderer-shared-ui-forms-basecheckboxlist-story-vue';
  await page.goto(`${BASE}explorer/__sandbox.html?storyId=${list}&variantId=${list}-0`, { waitUntil: 'networkidle' });
  const connectors = page.locator('.connector-list');
  await connectors.waitFor({ timeout: 15000 });
  const { listStyle, width } = await connectors.evaluate((element) => ({
    listStyle: getComputedStyle(element).listStyleType,
    width: element.getBoundingClientRect().width,
  }));
  check(
    'a story takes the screen styles of the window, over the whole preview',
    listStyle === 'none' && width > 600,
    `list-style ${listStyle}, ${String(Math.round(width))} px`,
  );

  // The theme switch of the explorer, clicked as a reader would: the preview takes the other palette of the window.
  await page.goto(`${BASE}explorer/#/story/${story}?variantId=${story}-0`, { waitUntil: 'networkidle' });
  const preview = page.frameLocator('iframe[src*="__sandbox.html"]').first();
  const readBackground = () =>
    preview
      .locator('.story-canvas')
      .first()
      .evaluate((canvas) => getComputedStyle(canvas).backgroundColor);
  const before = await readBackground();
  await page.getByRole('button', { name: 'Toggle dark mode' }).click();
  await page.waitForTimeout(500);
  const after = await readBackground();
  check('the theme switch of the explorer changes the palette of the story', before !== after, `${before} → ${after}`);
}

// The checks by area. --only notes,diagrams runs only those areas: a planted mistake needs only the checks of its area.
const AREAS: Record<string, ((page: Page) => Promise<void>)[]> = {
  notes: [checkMarkersAndZoom, checkNotesUncovered, checkMarkerSpacing],
  nav: [checkNavWidth, checkLanguages],
  links: [checkLinks, checkSearch],
  'coming-soon': [checkComingSoon],
  pages: [checkPages, checkHomeColors, checkColors, checkFocusRings],
  diagrams: [checkDiagram],
  explorer: [checkExplorer],
};
const onlyIndex = process.argv.indexOf('--only');
const chosen = onlyIndex === -1 ? [...Object.keys(AREAS), 'accessibility'] : (process.argv[onlyIndex + 1] ?? '').split(',');
const unknown = chosen.filter((area) => area !== 'accessibility' && !(area in AREAS));
if (unknown.length > 0)
  throw new Error(`Unknown areas: ${unknown.join(', ')}. The areas: ${Object.keys(AREAS).join(', ')}, accessibility.`);

const preview = await startPreview();
try {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  for (const group of chosen.flatMap((area) => AREAS[area] ?? [])) {
    // A group that throws fails, and the others still run.
    await group(page).catch((error: unknown) => {
      check(`${group.name} ran to its end`, false, error instanceof Error ? error.message.split('\n')[0] : String(error));
    });
  }
  await browser.close();
  if (chosen.includes('accessibility')) {
    await checkAccessibility('light');
    await checkAccessibility('dark');
  }
} finally {
  preview.kill();
}
for (const { name, ok, detail } of results) console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail && !ok ? ` (${detail})` : ''}`);
const failures = results.filter(({ ok }) => !ok).length;
console.log(`${String(results.length - failures)} of ${String(results.length)} pass`);
process.exitCode = failures === 0 ? 0 : 1;
