import type { FigmaFrame, FigmaLink, FigmaMockups } from '../../shared/contract/knowledge.ts';
import type { Project } from '../../shared/contract/projects.ts';
import { devaim } from '../shared/api.ts';
import { buildButton, buildErrorText, buildMutedText, buildToolbar, h, setChildren } from '../shared/dom.ts';
import { t } from '../shared/i18n.ts';
import type { Panel } from '../shared/panel.ts';

export function createMockupsPanel(project: Project): Panel {
  let links: FigmaLink[] = [];
  let frames: FigmaFrame[] = [];
  let currentIndex = 0;
  let isFitted = true;
  let isLoaded = false;
  const linkSelect = h('select', {
    class: 'select',
    'aria-label': t('Figma file'),
    onChange: () => loadMockups(links[Number(linkSelect.value)]),
  });
  const counter = h('span', { class: 'muted', 'aria-live': 'polite' });
  const thumbnails = h('nav', { class: 'mockup-thumbnails', 'aria-label': t('Mockup pages') });
  const stage = h('div', { class: 'mockup-stage', tabindex: '0', onKeydown: handleKeydown });
  const content = h('div', { class: 'mockups-body' }, thumbnails, stage);
  const element = h(
    'div',
    { class: 'mockups-panel' },
    buildToolbar(
      t('Mockups'),
      linkSelect,
      counter,
      buildButton(t('Refresh'), () => loadLinks(), { variant: 'quiet' }),
    ),
    content,
  );
  return {
    element,
    onShow: () => {
      if (!isLoaded) loadLinks();
      stage.focus();
    },
  };

  async function loadLinks(): Promise<void> {
    isLoaded = true;
    links = await devaim.listFigmaLinks(project.id);
    linkSelect.hidden = links.length < 2;
    setChildren(
      linkSelect,
      links.map((link, index) => h('option', { value: String(index) }, link.nodeId ? `${link.fileKey} · ${link.nodeId}` : link.fileKey)),
    );
    const firstLink = links[0];
    if (!firstLink) {
      setChildren(
        content,
        h(
          'div',
          { class: 'empty-state' },
          h('p', {}, t('No Figma link in the issue or the Confluence pages.')),
          buildMutedText(t('Add a Figma link to the issue or to a Confluence page, then refresh.')),
        ),
      );
      return;
    }
    setChildren(content, thumbnails, stage);
    loadMockups(firstLink);
  }

  async function loadMockups(link: FigmaLink | undefined): Promise<void> {
    if (!link) return;
    setChildren(stage, buildMutedText(t('Loading the mockups…')));
    setChildren(thumbnails);
    try {
      const mockups = await devaim.fetchFigmaMockups(link);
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
    counter.textContent = frames.length > 0 ? t('{current} / {total}', { current: currentIndex + 1, total: frames.length }) : '';
    if (!frame) {
      setChildren(stage, buildMutedText(t('This Figma file has no frame to show.')));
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
          title: t('Previous mockup'),
          ariaLabel: t('Previous mockup'),
        }),
        h('div', { class: 'mockup-title' }, h('strong', {}, frame.name), h('span', { class: 'muted' }, frame.pageName)),
        buildButton('→', () => showFrame(currentIndex + 1), {
          variant: 'quiet',
          disabled: currentIndex === frames.length - 1,
          title: t('Next mockup'),
          ariaLabel: t('Next mockup'),
        }),
        buildButton(
          isFitted ? t('Actual size') : t('Fit to screen'),
          () => {
            isFitted = !isFitted;
            renderStage();
          },
          { variant: 'quiet' },
        ),
        buildButton(t('Open in Figma'), () => devaim.openExternal(frame.url), { variant: 'quiet' }),
      ),
      h(
        'div',
        { class: `mockup-canvas${isFitted ? ' is-fitted' : ''}` },
        frame.imageUrl
          ? h('img', { src: frame.imageUrl, alt: frame.name, width: frame.width || null, height: frame.height || null })
          : buildMutedText(t('Figma did not render this frame.')),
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
