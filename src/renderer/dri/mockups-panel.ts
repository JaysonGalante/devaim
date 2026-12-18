import { readFigmaLinks, readFigmaMockups } from '#renderer/design/index.ts';
import { devaim } from '#renderer/shared/api.ts';
import { buildButton, buildErrorText, buildMutedText, buildToolbar, h, setChildren, setText } from '#renderer/shared/dom.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import { windowData } from '#renderer/shared/window-data.ts';
import type { FigmaFrame, FigmaLink, FigmaMockups, Project } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';

export function createMockupsPanel(project: Project): Panel {
  let links: FigmaLink[] = [];
  let frames: FigmaFrame[] = [];
  let currentIndex = 0;
  let isFitted = true;
  let isLoaded = false;
  const linkSelect = h('select', {
    class: 'select',
    'aria-label': text('dri.mockups.fileLabel'),
    onChange: () => loadMockups(links[Number(linkSelect.value)]),
  });
  const counter = h('span', { class: 'muted', 'aria-live': 'polite' });
  const thumbnails = h('nav', { class: 'mockup-thumbnails', 'aria-label': text('dri.mockups.pagesLabel') });
  const stage = h('div', {
    class: 'mockup-stage',
    tabindex: '0',
    role: 'region',
    'aria-label': text('dri.mockups.title'),
    onKeydown: handleKeydown,
  });
  const content = h('div', { class: 'mockups-body' }, thumbnails, stage);
  const element = h(
    'div',
    { class: 'mockups-panel' },
    buildToolbar(
      text('dri.mockups.title'),
      linkSelect,
      counter,
      buildButton(text('common.refresh'), () => loadLinks(), { variant: 'quiet' }),
    ),
    content,
  );
  return {
    element,
    onShow: ({ isFocusKept = false } = {}) => {
      if (!isLoaded) loadLinks();
      if (!isFocusKept) stage.focus();
    },
  };

  async function loadLinks(): Promise<void> {
    isLoaded = true;
    links = await readFigmaLinks(windowData(), project.id);
    linkSelect.hidden = links.length < 2;
    setChildren(
      linkSelect,
      links.map((link, index) => h('option', { value: String(index) }, link.nodeId ? `${link.fileKey} · ${link.nodeId}` : link.fileKey)),
    );
    const firstLink = links[0];
    if (!firstLink) {
      setChildren(
        content,
        h('div', { class: 'empty-state' }, h('p', {}, text('dri.mockups.noLink')), buildMutedText(text('dri.mockups.noLinkHint'))),
      );
      return;
    }
    setChildren(content, thumbnails, stage);
    loadMockups(firstLink);
  }

  async function loadMockups(link: FigmaLink | undefined): Promise<void> {
    if (!link) return;
    setChildren(stage, buildMutedText(text('dri.mockups.loading')));
    setChildren(thumbnails);
    try {
      const mockups = await readFigmaMockups(windowData(), link);
      frames = mockups.frames;
      currentIndex = 0;
      renderThumbnails(mockups);
      renderStage();
    } catch (error) {
      setChildren(stage, buildErrorText(error));
    }
  }

  function renderThumbnails({ fileName }: FigmaMockups): void {
    const pages = Map.groupBy(frames, (frame) => frame.pageName);
    setChildren(
      thumbnails,
      h('p', { class: 'mockup-file' }, fileName),
      [...pages].map(([pageName, pageFrames]) =>
        h(
          'section',
          { class: 'mockup-page' },
          h('h4', { class: 'mockup-page-title' }, pageName),
          pageFrames.map((frame) => {
            const index = frames.indexOf(frame);
            return h(
              'button',
              {
                class: `mockup-thumbnail${index === currentIndex ? ' is-selected' : ''}`,
                type: 'button',
                'aria-current': index === currentIndex ? 'true' : null,
                onClick: () => showFrame(index),
              },
              frame.imageUrl ? h('img', { src: frame.imageUrl, alt: '', loading: 'lazy' }) : h('span', { class: 'mockup-missing' }),
              h('span', { class: 'mockup-thumbnail-name' }, frame.name),
            );
          }),
        ),
      ),
    );
  }

  function renderStage(): void {
    const frame = frames[currentIndex];
    setText(counter, frames.length > 0 ? text('dri.mockups.position', { current: currentIndex + 1, total: frames.length }) : '');
    if (!frame) {
      setChildren(stage, buildMutedText(text('dri.mockups.noFrame')));
      return;
    }
    setChildren(
      stage,
      h(
        'div',
        { class: 'mockup-stage-header' },
        buildButton('←', () => showFrame(currentIndex - 1), {
          variant: 'quiet',
          disabled: currentIndex === 0,
          title: text('dri.mockups.previous'),
          ariaLabel: text('dri.mockups.previous'),
        }),
        h('div', { class: 'mockup-title' }, h('strong', {}, frame.name), h('span', { class: 'muted' }, frame.pageName)),
        buildButton('→', () => showFrame(currentIndex + 1), {
          variant: 'quiet',
          disabled: currentIndex === frames.length - 1,
          title: text('dri.mockups.next'),
          ariaLabel: text('dri.mockups.next'),
        }),
        buildButton(
          isFitted ? text('dri.mockups.actualSize') : text('dri.mockups.fitToScreen'),
          () => {
            isFitted = !isFitted;
            renderStage();
          },
          { variant: 'quiet' },
        ),
        buildButton(text('dri.mockups.openInFigma'), () => devaim.openExternal(frame.url), { variant: 'quiet' }),
      ),
      h(
        'div',
        { class: `mockup-canvas${isFitted ? ' is-fitted' : ''}` },
        frame.imageUrl
          ? h('img', { src: frame.imageUrl, alt: frame.name, width: frame.width || null, height: frame.height || null })
          : buildMutedText(text('dri.mockups.frameNotRendered')),
      ),
    );
  }

  function showFrame(index: number): void {
    if (index < 0 || index >= frames.length) return;
    currentIndex = index;
    renderStage();
    thumbnails.querySelectorAll('.mockup-thumbnail').forEach((button, buttonIndex) => {
      button.classList.toggle('is-selected', buttonIndex === index);
      if (buttonIndex === index) (button as HTMLElement).scrollIntoView({ block: 'nearest' });
    });
    stage.focus();
  }

  function handleKeydown(event: KeyboardEvent): void {
    const step = ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 } as Record<string, number>)[event.key];
    if (!step) return;
    event.preventDefault();
    showFrame(currentIndex + step);
  }
}
