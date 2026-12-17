import { type Text, isText, text } from '#shared/i18n/text.ts';
import { formatError } from './format.ts';
import { trackLatestCall } from './latest-call.ts';
import { renderText } from './render-text.ts';
import type { Tone } from './ui/tones.ts';

export type { Tone } from './ui/tones.ts';

export type Child = Node | Text | string | number | null | undefined | false | Child[];

type Props = Record<string, unknown>;

const PROPERTY_NAMES = new Set(['value', 'checked', 'disabled', 'hidden', 'selected']);

export function h<Tag extends keyof HTMLElementTagNameMap>(
  tag: Tag,
  props: Props | null = {},
  ...children: Child[]
): HTMLElementTagNameMap[Tag] {
  const element = document.createElement(tag);
  element.append(...filterRenderable(children));
  for (const [name, value] of Object.entries(props ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    const content = isText(value) ? renderText(value) : value;
    if (name.startsWith('on') && typeof content === 'function')
      element.addEventListener(name.slice(2).toLowerCase(), content as EventListener);
    else if (name === 'class') element.className = String(content);
    else if (PROPERTY_NAMES.has(name)) Object.assign(element, { [name]: content });
    else element.setAttribute(name, content === true ? '' : String(content));
  }
  return element;
}

export function setChildren(element: Element, ...children: Child[]): void {
  element.replaceChildren(...filterRenderable(children));
}

export function setText(element: Element, content: Text | string): void {
  element.textContent = renderText(content);
}

export function updateText(element: Element, content: Text | string): void {
  const renderedContent = renderText(content);
  if (element.textContent !== renderedContent) element.textContent = renderedContent;
}

export function setAttributeText(element: Element, name: string, content: Text | string): void {
  element.setAttribute(name, renderText(content));
}

export function setChildrenKeepingFocus(element: HTMLElement, ...children: Child[]): void {
  const focused = document.activeElement;
  const focusKey = focused instanceof HTMLElement && element.contains(focused) ? focused.dataset.focusKey : undefined;
  const isFocusVisible = focused?.matches(':focus-visible') ?? false;
  setChildren(element, ...children);
  if (focusKey)
    element
      .querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(focusKey)}"]`)
      ?.focus({ preventScroll: true, focusVisible: isFocusVisible });
}

export function buildButton(
  label: Child,
  onClick: (event: MouseEvent) => void,
  {
    variant = 'default',
    size = 'small',
    disabled = false,
    title,
    ariaLabel,
    focusKey,
    type = 'button',
  }: {
    variant?: 'default' | 'primary' | 'quiet' | 'danger-quiet';
    size?: 'small' | 'regular';
    disabled?: boolean;
    title?: Text | string | null;
    ariaLabel?: Text | string;
    focusKey?: string;
    type?: 'button' | 'submit';
  } = {},
): HTMLButtonElement {
  const classes = ['button', variant !== 'default' && `button-${variant}`, size === 'small' && 'button-small'].filter(Boolean).join(' ');
  return h('button', { class: classes, type, disabled, title, 'aria-label': ariaLabel, 'data-focus-key': focusKey, onClick }, label);
}

export function buildPill(label: Child, tone?: Tone): HTMLSpanElement {
  return h('span', { class: tone ? `pill tone-${tone}` : 'pill' }, label);
}

export function buildCard(
  {
    title,
    titleId,
    count,
    actions = [],
    label,
  }: { title?: Child; titleId?: string; count?: Child; actions?: Child[]; label?: Text | string },
  ...children: Child[]
): HTMLElement {
  return h(
    'section',
    { class: 'card', 'aria-label': label },
    title
      ? h(
          'div',
          { class: 'card-header' },
          h(
            'h3',
            { class: 'card-title', id: titleId },
            title,
            count !== undefined && count !== null ? h('span', { class: 'card-count' }, count) : null,
          ),
          actions,
        )
      : null,
    children,
  );
}

export function buildViewHeader({
  title,
  description,
  actions = [],
}: {
  title: Child;
  description?: Child;
  actions?: Child[];
}): HTMLElement {
  return h(
    'header',
    { class: 'workspace-header' },
    h(
      'div',
      { class: 'workspace-heading' },
      h('h1', { class: 'workspace-title' }, title),
      description ? h('p', { class: 'muted' }, description) : null,
    ),
    h('div', { class: 'workspace-actions' }, actions),
  );
}

export function buildSwitch({
  id,
  label,
  hint,
  checked,
  onChange,
}: {
  id: string;
  label: Text | string;
  hint?: Text | string;
  checked: boolean;
  onChange(checked: boolean): void;
}): HTMLElement {
  return h(
    'div',
    { class: 'card switch-row' },
    h(
      'label',
      { for: id, class: 'connector-text' },
      h('span', { class: 'connector-name' }, label),
      hint ? h('span', { class: 'muted' }, hint) : null,
    ),
    h('input', {
      id,
      class: 'switch',
      type: 'checkbox',
      role: 'switch',
      checked,
      onChange: (event: Event) => onChange((event.target as HTMLInputElement).checked),
    }),
  );
}

export function buildToolbar(title: Child, ...actions: Child[]): HTMLDivElement {
  return h(
    'div',
    { class: 'panel-toolbar' },
    h('span', { class: 'panel-toolbar-title' }, title),
    h('div', { class: 'toolbar-actions' }, actions),
  );
}

export function buildMutedText(content: Child): HTMLParagraphElement {
  return h('p', { class: 'muted' }, content);
}

export function buildErrorText(error: unknown): HTMLParagraphElement {
  return h('p', { class: 'form-error', role: 'alert' }, formatError(error));
}

export async function renderLoaded<Data>(
  element: Element,
  load: () => Promise<Data>,
  render: (data: Data) => Child,
  loadingText: Child = text('shared.blocks.loading'),
): Promise<void> {
  const isLatestLoad = trackLatestCall(element);
  setChildren(element, buildMutedText(loadingText));
  element.setAttribute('aria-busy', 'true');
  try {
    const data = await load();
    if (isLatestLoad()) setChildren(element, render(data));
  } catch (error) {
    if (isLatestLoad()) setChildren(element, buildErrorText(error));
  } finally {
    if (isLatestLoad()) element.removeAttribute('aria-busy');
  }
}

function filterRenderable(children: Child[]): Array<Node | string> {
  return children
    .flat(Infinity as 1)
    .filter((child): child is Node | Text | string | number => child !== null && child !== undefined && child !== false)
    .map((child) => (child instanceof Node ? child : renderText(typeof child === 'number' ? String(child) : child)));
}
