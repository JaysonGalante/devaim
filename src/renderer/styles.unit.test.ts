import { describe, expect, it } from 'vitest';
import { computeContrast } from '#e2e-support/contrast.ts';
import { DEVAIM_DARK } from '#shared/code-viewer-themes/devaim-themes.ts';
import { CODE_VIEWER_TOKEN_KEYS } from '#shared/contract';
import { type Palette, type PaletteName, parseStylesheetPalettes } from '#test-support/stylesheet-palettes.ts';
import {
  type StylesheetDeclaration,
  listInlineCustomProperties,
  listWindowCssFiles,
  listWindowStylesheetDeclarations,
  readRendererScripts,
} from '#test-support/window-stylesheets.ts';
import { TURN_MS } from './shared/ui/actions/use-whole-turn.ts';
import { buildCodeColors } from './shared/widgets/code/code-colors.ts';

type Rgba = [number, number, number, number];

interface Color {
  label: string;
  resolve(palette: Palette): Rgba;
}

const TEXT_CONTRAST = 4.5;
const NON_TEXT_CONTRAST = 3;
const TRANSPARENT: Color = { label: 'transparent', resolve: () => [0, 0, 0, 0] };
const SURFACES = tokens('--bg', '--bg-sidebar', '--bg-elevated', '--bg-hover', '--bg-input', '--bg-sunken');
const SELECTED_ROWS = tokens('--bg', '--bg-sidebar', '--bg-elevated').map((surface) => over(token('--accent-soft'), surface));
const PILL_SURFACES = [token('--bg'), token('--bg-elevated'), ...SELECTED_ROWS];
const INFO_BANNERS = tokens('--bg', '--bg-elevated').map((surface) => over(tint('--link', 14), surface));
const WARNING_BOXES = tokens('--bg', '--bg-elevated').map((surface) => over(tint('--warning', 10), surface));
// The rows of the Overview that need the user, at rest and under the pointer, in the tone of their pill.
const TINTED_ROWS = ['--warning', '--danger'].flatMap((tone) =>
  [7, 11].map((percent) => ({ tone, row: over(tint(tone, percent), token('--bg-elevated')) })),
);
const TONES = ['--success', '--warning', '--danger', '--link', '--type-bug', '--type-dri', '--type-feature', '--type-free'];
const TYPE_COLORS = ['--type-bug', '--type-dri', '--type-feature', '--type-free'];
const TERMINAL_COLORS = ['red', 'green', 'yellow', 'blue', 'magenta', 'cyan'].flatMap((color) => [
  `--terminal-${color}`,
  `--terminal-bright-${color}`,
]);

const CONTRAST_RULES: Array<{ foregrounds: Color[]; backgrounds: Color[]; minimum: number; palettes?: PaletteName[] }> = [
  {
    foregrounds: tokens('--text', '--text-muted', '--accent-hover', '--link', '--link-hover'),
    backgrounds: [...SURFACES, ...SELECTED_ROWS],
    minimum: TEXT_CONTRAST,
  },
  {
    foregrounds: tokens('--danger', '--success', '--warning'),
    backgrounds: [...tokens('--bg', '--bg-elevated', '--bg-hover', '--bg-input'), over(token('--accent-soft'), token('--bg'))],
    minimum: TEXT_CONTRAST,
  },
  { foregrounds: tokens('--type-feature'), backgrounds: tokens('--bg-input'), minimum: TEXT_CONTRAST },
  { foregrounds: tokens('--text'), backgrounds: tokens('--bg-code', '--bg-code-inline'), minimum: TEXT_CONTRAST },
  ...TONES.map((tone) => ({
    foregrounds: [mix(token(tone), 60, token('--text-strong'))],
    backgrounds: PILL_SURFACES.map((surface) => over(tint(tone, 18), surface)),
    minimum: TEXT_CONTRAST,
  })),
  {
    foregrounds: [mix(token('--danger'), 60, token('--text-strong'))],
    backgrounds: [
      ...WARNING_BOXES,
      ...[...tokens('--bg', '--bg-elevated'), ...WARNING_BOXES].map((surface) => over(tint('--danger', 12), surface)),
    ],
    minimum: TEXT_CONTRAST,
  },
  {
    foregrounds: tokens('--text'),
    backgrounds: [over(tint('--danger', 14), token('--bg')), ...WARNING_BOXES],
    minimum: TEXT_CONTRAST,
  },
  {
    foregrounds: tokens('--text', '--link', '--link-hover'),
    backgrounds: INFO_BANNERS,
    minimum: TEXT_CONTRAST,
  },
  {
    foregrounds: tokens('--text-strong', '--text-muted'),
    backgrounds: TINTED_ROWS.map(({ row }) => row),
    minimum: TEXT_CONTRAST,
  },
  ...TINTED_ROWS.map(({ tone, row }) => ({
    foregrounds: [mix(token(tone), 60, token('--text-strong'))],
    backgrounds: [over(tint(tone, 18), row)],
    minimum: TEXT_CONTRAST,
  })),
  {
    foregrounds: tokens('--focus-ring-color', ...TYPE_COLORS),
    backgrounds: TINTED_ROWS.map(({ row }) => row),
    minimum: NON_TEXT_CONTRAST,
  },
  // The type that the labels of an issue suggest, on the row that the keyboard or the pointer is on.
  ...['--type-bug', '--type-feature'].map((type) => ({
    foregrounds: [mix(token(type), 60, token('--text-strong'))],
    backgrounds: [over(tint(type, 18), token('--bg-hover'))],
    minimum: TEXT_CONTRAST,
  })),
  // The counts on the corner of the icon buttons.
  { foregrounds: tokens('--bg'), backgrounds: tokens('--danger', '--warning'), minimum: TEXT_CONTRAST },
  { foregrounds: tokens('--on-accent'), backgrounds: tokens('--accent', '--accent-hover'), minimum: TEXT_CONTRAST },
  { foregrounds: tokens(...TERMINAL_COLORS), backgrounds: tokens('--bg'), minimum: TEXT_CONTRAST },
  { foregrounds: tokens('--text'), backgrounds: [over(token('--terminal-selection'), token('--bg'))], minimum: TEXT_CONTRAST },
  { foregrounds: tokens('--bg'), backgrounds: tokens('--text'), minimum: TEXT_CONTRAST },
  {
    foregrounds: tokens('--terminal-white', '--terminal-bright-white'),
    backgrounds: tokens('--bg'),
    minimum: TEXT_CONTRAST,
    palettes: ['dark'],
  },
  { foregrounds: tokens('--terminal-black', '--terminal-white'), backgrounds: tokens('--bg'), minimum: TEXT_CONTRAST, palettes: ['light'] },
  { foregrounds: tokens('--accent'), backgrounds: [...SURFACES, ...SELECTED_ROWS, ...INFO_BANNERS], minimum: NON_TEXT_CONTRAST },
  { foregrounds: tokens('--focus-ring-color'), backgrounds: [...SURFACES, ...SELECTED_ROWS], minimum: NON_TEXT_CONTRAST },
  // The icon button of the view on screen: its icon, and its border against the border of the buttons beside it.
  { foregrounds: tokens('--text-strong'), backgrounds: SELECTED_ROWS, minimum: TEXT_CONTRAST },
  { foregrounds: tokens('--accent'), backgrounds: tokens('--border-strong'), minimum: NON_TEXT_CONTRAST },
  { foregrounds: tokens('--border-input'), backgrounds: tokens('--bg', '--bg-elevated'), minimum: NON_TEXT_CONTRAST },
  {
    foregrounds: tokens(...TYPE_COLORS),
    backgrounds: [...tokens('--bg', '--bg-sidebar', '--bg-elevated'), ...SELECTED_ROWS],
    minimum: NON_TEXT_CONTRAST,
  },
  // The context that the model uses, against what is left of it, in the header of the Agent tab.
  { foregrounds: tokens('--text-muted', '--warning'), backgrounds: tokens('--border-strong'), minimum: NON_TEXT_CONTRAST },
  { foregrounds: tokens('--switch-knob'), backgrounds: tokens('--switch-track'), minimum: NON_TEXT_CONTRAST },
];

const THEMES_FILE = 'src/renderer/shared/ui/themes.scss';
const TOKEN_FILES = new Set([THEMES_FILE, 'src/renderer/shared/ui/tokens.scss']);
// The styles still written with raw sizes, and how many raw values: each area moved onto the tokens lowers its count
// (#110).
const RAW_SIZE_COUNTS = new Map([['src/renderer/styles.scss', 219]]);
// The classes that a library gives what it draws in a widget.
const LIBRARY_CLASS = /^(?:ProseMirror|cm-|crepe|milkdown|xterm)/;
// The classes that a component builds from a value, by what builds them, as the code never writes their names.
const BUILT_CLASSES = new Map([
  ['`button-${', ['button-danger-quiet', 'button-primary', 'button-quiet']],
  ['`code-${', CODE_VIEWER_TOKEN_KEYS.map((key) => `code-${key}`).sort()],
  ['`dialog-${', ['dialog-narrow', 'dialog-picture', 'dialog-steps', 'dialog-wide']],
  ['`${item.kind}-row`', ['folder-row']],
  ['`group-${', ['group-attention', 'group-ready', 'group-working']],
  ['`icon-button-${', ['icon-button-danger', 'icon-button-primary']],
  ['`is-${', ['is-hunk', 'is-meta']],
  ['`kind-${', ['kind-cli']],
  ['`status-${', ['status-A', 'status-D', 'status-M', 'status-U']],
  ['`tone-${', ['tone-danger', 'tone-neutral']],
  ['`type-${', ['type-bug', 'type-dri', 'type-feature', 'type-free']],
]);
const RAW_COLOR = /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/i;
const RAW_LENGTH = /(?<![\w.#-])-?(?:\d+\.?\d*|\.\d+)(?:[a-z]+|%)(?![\w-])/gi;
const RAW_NUMBER = /(?<![\w.#-])-?(?:\d+\.?\d*|\.\d+)(?:[a-z]+|%)?/gi;
const RAW_DURATION = /(?<![\w.#-])(?:\d+\.?\d*|\.\d+)m?s(?![\w-])/gi;
const RAW_FONT_FAMILY = /(?<![\w-])(?!(?:inherit|initial|unset|revert)\b)[a-z][\w-]*/gi;
const SCALED_PROPERTIES = [
  {
    property:
      /^(?:font-size|letter-spacing|(?:padding|margin)(?:-[a-z-]+)?|(?:row-|column-)?gap|border(?:-[a-z]+)*-radius|box-shadow|outline(?:-width|-offset)?)$/,
    rawValue: RAW_LENGTH,
  },
  { property: /^(?:font|font-weight|line-height|z-index)$/, rawValue: RAW_NUMBER },
  { property: /^font-family$/, rawValue: RAW_FONT_FAMILY },
  { property: /^(?:transition|animation)(?:-duration|-delay)?$/, rawValue: RAW_DURATION },
];
// Every use of the sky blue: a link, information or the focus (docs/window/design-system.md).
const SKY_BLUE = /var\(--(?:link(?:-hover)?|focus-ring-color)\)/;
const SKY_BLUE_USES = [
  '.banner { background: color-mix(in srgb, var(--link) 14%, transparent) }',
  '.combobox-option[aria-selected=true] { box-shadow: inset var(--border-width-thick) 0 0 var(--focus-ring-color) }',
  '.dark { --focus-ring-color: var(--link) }',
  '.disclosure-pill.is-quiet { color: var(--link) }',
  '.disclosure-pill.is-quiet:hover { color: var(--link-hover) }',
  '.doc-editor-root .milkdown .ProseMirror a { color: var(--link) }',
  '.doc-editor-root .milkdown .ProseMirror a:hover { color: var(--link-hover) }',
  '.doc-editor-root .milkdown :is(button, input):focus-visible { outline: var(--focus-ring-width) solid var(--focus-ring-color) }',
  '.link-button { color: var(--link) }',
  '.link-button:hover { color: var(--link-hover) }',
  '.markdown-body a { color: var(--link) }',
  '.markdown-body a:hover { color: var(--link-hover) }',
  '.mockup-stage:focus-visible, .mockup-canvas:focus-visible { outline: 2px solid var(--focus-ring-color) }',
  '.tone-accent { --tone: var(--link) }',
  ':focus-visible { outline: var(--focus-ring-width) solid var(--focus-ring-color) }',
  ':root { --focus-ring-color: var(--link) }',
  ':root:not(.dark) { --focus-ring-color: var(--link) }',
];
const GREEN = /var\(--accent(?:-hover)?\)/;
const TARGET_SIZE_TOKEN = /^--(?:target-size|control-height|icon-button-size)/;
const MINIMUM_TARGET_SIZE = 24;

const PALETTES = parseStylesheetPalettes();
const DECLARATIONS = listWindowStylesheetDeclarations();

describe('the colors of the stylesheet', () => {
  it.each(
    (Object.entries(PALETTES) as Array<[PaletteName, Palette]>).flatMap(([palette, tokenValues]) =>
      CONTRAST_RULES.filter((rule) => rule.palettes?.includes(palette) ?? true).flatMap(({ foregrounds, backgrounds, minimum }) =>
        foregrounds.flatMap((foreground) => backgrounds.map((background) => ({ palette, tokenValues, foreground, background, minimum }))),
      ),
    ),
  )('$palette: $foreground.label on $background.label reaches $minimum:1', ({ tokenValues, foreground, background, minimum }) => {
    const contrast = computeContrast(formatOpaque(foreground.resolve(tokenValues)), formatOpaque(background.resolve(tokenValues)));

    expect(contrast, `${contrast.toFixed(2)}:1`).toBeGreaterThanOrEqual(minimum);
  });
});

describe('the stylesheets of the window', () => {
  it('are written in SCSS', () => {
    expect(listWindowCssFiles()).toEqual([]);
  });

  it('write raw colors in the theme palettes only', () => {
    const rawColors = DECLARATIONS.filter(({ file, value }) => file !== THEMES_FILE && RAW_COLOR.test(neutralizeTokensAndStrings(value)));

    expect(rawColors.map(describeDeclaration)).toEqual([]);
  });

  it('take their type, space, radii, shadows, layers, focus rings and durations from the tokens', () => {
    const rawSizes = DECLARATIONS.filter(({ file }) => !TOKEN_FILES.has(file) && !RAW_SIZE_COUNTS.has(file)).filter(
      (declaration) => findRawSizes(declaration).length > 0,
    );

    expect(rawSizes.map(describeDeclaration)).toEqual([]);
  });

  it('keep the raw sizes of the styles not moved onto the tokens yet at their known count, never more', () => {
    const counts = [...RAW_SIZE_COUNTS.keys()].map((file) => [
      file,
      DECLARATIONS.filter((declaration) => declaration.file === file).flatMap(findRawSizes).length,
    ]);

    expect(Object.fromEntries(counts)).toEqual(Object.fromEntries(RAW_SIZE_COUNTS));
  });

  it('keep the sky blue for the links, the information and the focus', () => {
    expect(listRules(({ value }) => SKY_BLUE.test(value))).toEqual(SKY_BLUE_USES);
  });

  it('write a text in green only where it can be clicked', () => {
    const greenTexts = listRules(({ property, value }) => property === 'color' && GREEN.test(value));

    expect(greenTexts).toEqual([
      '.button.refresh-button.is-turning { color: var(--accent-hover) }',
      '.disclosure-summary { color: var(--accent-hover) }',
      '.folder-row.contains-selection .folder-name { color: var(--accent-hover) }',
      // The mark of the agent is the logo, not a text.
      '.mark-ring, .mark-arc, .mark-dot { color: var(--accent) }',
      '.refresh-button:hover:not(:disabled, [aria-disabled=true]) { color: var(--accent-hover) }',
      '.segment:has(:checked) { color: var(--accent-hover) }',
    ]);
  });

  it('draw the preview of a theme in the same colors as a diff', () => {
    const colors = listRules(({ file, property }) => file.endsWith('/ThemePreview.vue') && /^(?:color$|background)/.test(property));

    expect(colors).toEqual([
      '.is-added .preview-sign { color: var(--code-added-sign) }',
      '.is-added { background-color: var(--code-added) }',
      '.is-hunk { background-color: var(--code-hunk) }',
      '.is-hunk { color: var(--code-hunk-text) }',
      '.is-removed .preview-sign { color: var(--code-removed-sign) }',
      '.is-removed { background-color: var(--code-removed) }',
      '.preview-bar { background: var(--bg-elevated) }',
      '.preview-code { background: var(--code-background) }',
      '.preview-code { color: var(--code-text) }',
      '.preview-line:hover, .preview-code:not(:hover) .is-pointed { background-image: linear-gradient(var(--code-line), var(--code-line)) }',
      '.preview-lines { background: linear-gradient(to right, var(--code-gutter) 5ch, transparent 0) }',
      '.preview-number { color: var(--code-gutter-text) }',
    ]);
  });

  it('draw each word of a code in the color of its kind', () => {
    const colors = listRules(({ file }) => file === 'src/renderer/shared/widgets/_code.scss');

    expect(colors).toEqual(CODE_VIEWER_TOKEN_KEYS.map((key) => `.code-${key} { color: var(--code-${key}) }`).sort());
  });

  // The code gives its own scheme to its scroll bars (buildCodeColors()). What the window draws among its lines takes that of the window.
  it('give the comments of a diff the text and the scheme of the window, whatever the theme of the code', () => {
    expect(
      listRules(
        ({ file, selector, property }) => file.endsWith('/DiffGrid.vue') && selector === '.comment-row' && property.startsWith('color'),
      ),
    ).toEqual(['.comment-row { color-scheme: light dark }', '.comment-row { color: var(--text) }']);
  });

  it('draw a comment in no color of the code', () => {
    expect(listRules(({ file, value }) => file.endsWith('/DiffComment.vue') && value.includes('--code-'))).toEqual([]);
  });

  // buildCodeColors() raises each text over the backgrounds that it can be on. Its test checks the contrasts.
  it('draw the lines of a diff in the colors of the code only, each text over the backgrounds that it was checked with', () => {
    const listColors = (name: string) =>
      listRules(
        ({ file, selector, property }) =>
          file.endsWith(`/${name}`) && !['.comment-row', '.diff-note'].includes(selector) && /^(?:color$|background)/.test(property),
      );

    const colors = [...listColors('DiffGrid.vue'), ...listColors('DiffLines.vue'), ...new Set(listColors('_diff-line.scss'))];

    expect(colors).toEqual([
      '.diff-line:hover, .diff-line:focus-visible { background-image: linear-gradient(var(--code-line), var(--code-line)) }',
      '.diff-lines { background: linear-gradient(to right, var(--code-gutter) calc(2 * var(--diff-number-width)), transparent 0) }',
      '.diff-view { background: var(--code-background) }',
      '.diff-view { color: var(--code-text) }',
      '.diff-block { background: var(--code-background) }',
      '.diff-block { color: var(--code-text) }',
      '.diff-number, .diff-sign { color: var(--code-gutter-text) }',
      '.is-added .diff-sign { color: var(--code-added-sign) }',
      '.is-added { background-color: var(--code-added) }',
      '.is-hunk { background-color: var(--code-hunk) }',
      '.is-hunk { color: var(--code-hunk-text) }',
      '.is-meta { color: var(--code-note-text) }',
      '.is-removed .diff-sign { color: var(--code-removed-sign) }',
      '.is-removed { background-color: var(--code-removed) }',
    ]);
  });

  it('underline a link inside a sentence, which its color alone does not tell from the words around it', () => {
    expect(listRules(({ property }) => property.startsWith('text-decoration'))).toEqual([
      '.link-button:hover { text-decoration: underline }',
      'p .link-button { text-decoration: underline }',
    ]);
  });

  it('tell the folded folder that holds the open project by its weight too, not by its color alone', () => {
    const weights = listRules(
      ({ selector, property }) => selector.endsWith('.contains-selection .folder-name') && property === 'font-weight',
    );

    expect(weights).toEqual(['.folder-row.contains-selection .folder-name { font-weight: var(--font-weight-bold) }']);
  });

  it('draw the knob of a switch that is on like a label on the accent, as white does not show on the dark theme green', () => {
    const knob = DECLARATIONS.filter(({ selector, property }) => selector === '.switch:checked::after' && property === 'background');

    expect(knob.map(({ value }) => value)).toEqual(['var(--on-accent)']);
  });

  // The ring over the code is the color of the focus, raised over the theme of the code (code-colors.unit.test.ts).
  it('draw the focus in the color of the window, but over the code', () => {
    expect(listRules(({ file, property }) => file.endsWith('.vue') && property === '--focus-ring-color')).toEqual([
      '.diff-line { --focus-ring-color: var(--code-focus-ring) }',
      '.preview-code { --focus-ring-color: var(--code-focus-ring) }',
    ]);
  });

  it('draw no outline in another color than the focus, and hide none, but for a drop target and the stage, which rings itself', () => {
    const otherOutlines = listRules(
      ({ property, value }) => /^outline(?:-color)?$/.test(property) && !value.includes('var(--focus-ring-color)'),
    );

    expect(otherOutlines).toEqual([
      '.mockup-stage { outline: none }',
      '.tree-row.is-drop-target, .project-list.is-drop-target { outline: 2px dashed var(--accent) }',
    ]);
  });

  it('drag the window by its headers only, never by what the user clicks in or over them', () => {
    expect(listRules(({ property }) => property === '-webkit-app-region')).toEqual([
      '.dialog { -webkit-app-region: no-drag }',
      '.icon-button { -webkit-app-region: no-drag }',
      '.sidebar-actions { -webkit-app-region: no-drag }',
      '.sidebar-header { -webkit-app-region: drag }',
      '.start-failure .form-error { -webkit-app-region: no-drag }',
      '.welcome .button { -webkit-app-region: no-drag }',
      '.welcome { -webkit-app-region: drag }',
      '.workspace-actions { -webkit-app-region: no-drag }',
      '.workspace-header { -webkit-app-region: drag }',
      '.workspace-meta > * { -webkit-app-region: no-drag }',
      ':root:has(.menu, .popover) :is(.sidebar-header, .workspace-header, .welcome) { -webkit-app-region: no-drag }',
    ]);
  });

  it('leave room for the window buttons, beside the header of a view and above the sidebar', () => {
    const rules = listRules(({ property, value }) => property.startsWith('--window-buttons') || value.includes('var(--window-buttons'));

    expect(rules).toEqual([
      '.app-error > .banner { padding-right: calc(var(--space-4) + var(--window-buttons-right)) }',
      '.sidebar-header { padding: calc(14px + var(--window-buttons-top)) 14px 10px }',
      '.workspace-header { padding: var(--space-3) calc(var(--space-4) + var(--window-buttons-right)) var(--space-3) var(--space-4) }',
      ':root { --window-buttons-right: calc(100vw - env(titlebar-area-x, 0px) - env(titlebar-area-width, 100vw)) }',
      ':root { --window-buttons-top: min(env(titlebar-area-x, 0px), env(titlebar-area-height, 0px)) }',
    ]);
  });

  it('keep the space of the traffic lights for macOS, and the headers of two rows for the other systems', () => {
    expect(listRules(({ selector }) => selector.includes('data-platform'))).toEqual([
      ':root:not([data-platform=darwin]) .workspace-header { flex-wrap: wrap }',
      ':root:not([data-platform=darwin]) .workspace-heading { flex: 1 1 380px }',
      ':root[data-platform=darwin] .sidebar-header { padding-top: 44px }',
      ':root[data-platform=darwin] .workspace-header { padding-top: 34px }',
    ]);
  });

  it('turn the arrow of a refresh button once in the time that the button waits for it, and not at all with reduced motion', () => {
    const durations = DECLARATIONS.filter(({ property }) => property === '--duration-turn').map(({ value }) => value);

    expect([...new Set(durations)]).toEqual([`${String(TURN_MS)}ms`, '0s']);
  });

  it('count in red what waits behind the bell, and in its tone what waits behind another icon button', () => {
    expect(listRules(({ selector, property }) => selector === '.corner-count' && property === 'background')).toEqual([
      '.corner-count { background: var(--tone, var(--danger)) }',
    ]);
  });

  it('make the links of the Overview as easy to click as its buttons, over a row that opens something else', () => {
    expect(listRules(({ selector, property }) => selector === 'a.action' && property === 'min-height')).toEqual([
      'a.action { min-height: var(--target-size-min) }',
    ]);
  });

  it('give a red button in the warning box the red that its contrast was checked with', () => {
    expect(listRules(({ selector }) => selector === '.warning-card .button-danger-quiet')).toEqual([
      '.warning-card .button-danger-quiet { color: color-mix(in srgb, var(--danger) 60%, var(--text-strong)) }',
    ]);
  });

  it('mute a refresh button at rest, and draw it in full while it reads, although it is unavailable then', () => {
    const looks = listRules(
      ({ selector, property }) =>
        ['.refresh-button.button-quiet', '.button.refresh-button.is-turning'].includes(selector) && ['color', 'opacity'].includes(property),
    );

    expect(looks).toEqual([
      '.button.refresh-button.is-turning { color: var(--accent-hover) }',
      '.button.refresh-button.is-turning { opacity: 1 }',
      '.refresh-button.button-quiet { color: var(--text-muted) }',
    ]);
  });

  // A class is a word of the code here: a dead one that has the name of something else, such as card, goes unseen.
  it('style only the classes that the window draws, so that the styles of a component go with it', () => {
    const code = readRendererScripts();
    const words = new Set(code.match(/(?<![\w-])[a-z][\w-]*/gi));
    const classes = new Set(
      DECLARATIONS.flatMap(({ selector }) => [...selector.matchAll(/\.([a-z][\w-]*)/gi)].map(([, name = '']) => name)),
    );

    const unwritten = [...classes].filter((name) => !words.has(name) && !LIBRARY_CLASS.test(name));

    expect({ unwritten: unwritten.sort(), unbuilt: [...BUILT_CLASSES.keys()].filter((builder) => !code.includes(builder)) }).toEqual({
      unwritten: [...BUILT_CLASSES.values()].flat(),
      unbuilt: [],
    });
  });

  it('draw an icon button that deletes in red, and leave one that is busy faded, also under the pointer', () => {
    const looks = listRules(
      ({ selector, property }) =>
        /^\.icon-button(?:-danger|-primary:|:|\[)/.test(selector) && ['background', 'color', 'opacity'].includes(property),
    );

    expect(looks).toEqual([
      '.icon-button-danger { color: var(--danger) }',
      '.icon-button-danger:hover:not([aria-disabled=true]) { background: color-mix(in srgb, var(--danger) 12%, transparent) }',
      '.icon-button-danger:hover:not([aria-disabled=true]) { color: color-mix(in srgb, var(--danger) 60%, var(--text-strong)) }',
      '.icon-button-primary:hover:not([aria-disabled=true]) { background: var(--accent-hover) }',
      '.icon-button:hover:not([aria-disabled=true]) { background: var(--bg-hover) }',
      '.icon-button[aria-disabled=true] { opacity: 0.5 }',
    ]);
  });

  it('mark the icon button of the view on screen with a border too, also under the pointer, as its tint alone is too light', () => {
    const looks = listRules(
      ({ selector, property }) => selector.startsWith('.icon-button.is-selected') && ['border-color', 'background'].includes(property),
    );

    expect(looks).toEqual([
      '.icon-button.is-selected, .icon-button.is-selected:hover:not([aria-disabled=true]) { background: var(--accent-soft) }',
      '.icon-button.is-selected, .icon-button.is-selected:hover:not([aria-disabled=true]) { border-color: var(--accent) }',
    ]);
  });

  it('let the radio button of a list cover its line, without its own look, and draw its focus inside', () => {
    expect(listRules(({ selector }) => selector.startsWith('.radio-list-input'))).toEqual([
      '.radio-list-input { appearance: none }',
      '.radio-list-input { cursor: pointer }',
      '.radio-list-input { inset: 0 }',
      '.radio-list-input { margin: 0 }',
      '.radio-list-input { position: absolute }',
      '.radio-list-input:focus-visible { outline-offset: var(--focus-ring-offset-inset) }',
    ]);
  });

  it('let the header and the messages of the themes of the code take several lines', () => {
    expect(listRules(({ file, property }) => file.endsWith('/CodeViewerThemesView.vue') && /wrap$/.test(property))).toEqual([
      '.file-outcome { overflow-wrap: anywhere }',
      '.themes-header { flex-wrap: wrap }',
    ]);
  });

  it('draw the focus of the code of a color inside its field, and a field that holds no color in red', () => {
    expect(
      listRules(({ selector }) =>
        ['.color-field-code:focus-visible', ".color-field:has([aria-invalid='true'])", '.color-field:has([aria-invalid=true])'].includes(
          selector,
        ),
      ),
    ).toEqual([
      '.color-field-code:focus-visible { outline-offset: var(--focus-ring-offset-inset) }',
      '.color-field:has([aria-invalid=true]) { border-color: var(--danger) }',
    ]);
  });

  it('mark the option chosen in a list with a bar and a bold text too, as its tint alone is too light', () => {
    expect(listRules(({ selector }) => selector === '.radio-list-option:has(:checked)')).toEqual([
      '.radio-list-option:has(:checked) { background: var(--accent-soft) }',
      '.radio-list-option:has(:checked) { box-shadow: inset var(--border-width-thick) 0 0 var(--accent) }',
      '.radio-list-option:has(:checked) { font-weight: var(--font-weight-semibold) }',
    ]);
  });

  it('use only the custom properties that a stylesheet or the window code sets', () => {
    const known = new Set([
      ...DECLARATIONS.map(({ property }) => property),
      ...listInlineCustomProperties(),
      ...Object.keys(buildCodeColors(DEVAIM_DARK)),
    ]);

    const unknown = DECLARATIONS.flatMap((declaration) =>
      [...declaration.value.matchAll(/var\(\s*(--[\w-]+)/g)]
        .map(([, name = '']) => name)
        .filter((name) => !known.has(name))
        .map((name) => `${describeDeclaration(declaration)} (${name})`),
    );

    expect(unknown).toEqual([]);
  });
});

describe('the tokens', () => {
  it('keep every target and control size at 24 × 24 px or more, as WCAG 2.2 asks', () => {
    const sizes = DECLARATIONS.filter(({ file, property }) => TOKEN_FILES.has(file) && TARGET_SIZE_TOKEN.test(property));

    const tooSmall = sizes.filter(({ value }) => !value.endsWith('px') || parseFloat(value) < MINIMUM_TARGET_SIZE);

    expect({ hasSizes: sizes.length > 0, tooSmall: tooSmall.map(describeDeclaration) }).toEqual({ hasSizes: true, tooSmall: [] });
  });
});

function findRawSizes({ property, value }: StylesheetDeclaration): string[] {
  const rawValues = property.startsWith('--')
    ? [RAW_LENGTH]
    : SCALED_PROPERTIES.filter((candidate) => candidate.property.test(property)).map(({ rawValue }) => rawValue);
  const neutralized = neutralizeTokensAndStrings(value);
  return rawValues.flatMap((rawValue) => [...neutralized.matchAll(rawValue)].map(([raw]) => raw)).filter((raw) => parseFloat(raw) !== 0);
}

function neutralizeTokensAndStrings(value: string): string {
  return value
    .replace(/'[^']*'|"[^"]*"|url\([^)]*\)/g, ' quoted ')
    .replace(/var\(\s*--[\w-]+\s*\)/g, '')
    .replace(/var\(\s*--[\w-]+\s*,/g, '(');
}

// The rules that a stylesheet of the window writes, once each: several entries load the same partial.
function listRules(isListed: (declaration: StylesheetDeclaration) => boolean): string[] {
  const rules = DECLARATIONS.filter(isListed).map(({ selector, property, value }) => {
    return `${selector.replace(/\s+/g, ' ')} { ${property}: ${value} }`;
  });
  return [...new Set(rules)].sort();
}

function describeDeclaration({ file, line, property, value }: StylesheetDeclaration): string {
  return `${file}:${String(line)} ${property}: ${value}`;
}

function tokens(...names: string[]): Color[] {
  return names.map(token);
}

function token(name: string): Color {
  return {
    label: name,
    resolve(palette) {
      const value = palette[name];
      if (value === undefined) throw new Error(`The stylesheet has no ${name} token.`);
      const alias = /^var\((--[\w-]+)\)$/.exec(value)?.[1];
      return alias ? token(alias).resolve(palette) : parseColor(value);
    },
  };
}

function tint(name: string, percent: number): Color {
  return { ...mix(token(name), percent, TRANSPARENT), label: `${name} ${String(percent)}%` };
}

function mix(first: Color, percent: number, second: Color): Color {
  return {
    label: `mix(${first.label} ${String(percent)}%, ${second.label})`,
    resolve(palette) {
      const share = percent / 100;
      const [firstColor, secondColor] = [first.resolve(palette), second.resolve(palette)];
      const alpha = firstColor[3] * share + secondColor[3] * (1 - share);
      const mixChannel = (index: 0 | 1 | 2) =>
        alpha === 0 ? 0 : (firstColor[index] * firstColor[3] * share + secondColor[index] * secondColor[3] * (1 - share)) / alpha;
      return [mixChannel(0), mixChannel(1), mixChannel(2), alpha];
    },
  };
}

function over(layer: Color, base: Color): Color {
  return {
    label: `${layer.label} over ${base.label}`,
    resolve(palette) {
      const [layerColor, baseColor] = [layer.resolve(palette), base.resolve(palette)];
      const blendChannel = (index: 0 | 1 | 2) => layerColor[index] * layerColor[3] + baseColor[index] * (1 - layerColor[3]);
      return [blendChannel(0), blendChannel(1), blendChannel(2), baseColor[3]];
    },
  };
}

function parseColor(value: string): Rgba {
  const hex = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(value)?.[1];
  if (hex) {
    const digits = (hex.length === 3 ? hex.replace(/./g, '$&$&') : hex).match(/../g) ?? [];
    const [red = 0, green = 0, blue = 0] = digits.map((pair) => parseInt(pair, 16));
    return [red, green, blue, 1];
  }
  const rgba = /^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/.exec(value);
  if (rgba) return [Number(rgba[1]), Number(rgba[2]), Number(rgba[3]), rgba[4] === undefined ? 1 : Number(rgba[4])];
  throw new Error(`${value} is not a color the test can read.`);
}

function formatOpaque(color: Rgba): string {
  if (Math.abs(color[3] - 1) > 1e-9) throw new Error(`rgba(${color.join(', ')}) is not opaque.`);
  return `rgb(${color
    .slice(0, 3)
    .map((channel) => Math.round(channel))
    .join(', ')})`;
}
