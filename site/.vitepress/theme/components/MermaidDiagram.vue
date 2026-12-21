<!-- A ```mermaid block of the docs, drawn in the browser. Its boxes can link ("click <id> href ..."). Before the drawing,
and without JavaScript, the page shows the source of the diagram. -->
<!-- A diagram keeps its natural size, so its text stays readable. A diagram wider than the page scrolls, and the
keyboard reaches it: a diagram is a 2D layout, which WCAG 1.4.10 lets scroll both ways. -->
<script setup lang="ts">
import { useData } from 'vitepress';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import type { Language } from '../../../scripts/content-map.ts';
import { SITE_TEXTS } from '../../../scripts/site-texts.ts';

const props = defineProps<{ code: string }>();

const source = computed(() => decodeURIComponent(props.code));
const { isDark, lang } = useData();
const svg = ref('');
const failure = ref('');
const isScrolling = ref(false);
const name = ref('');
const container = ref<HTMLElement | null>(null);
const id = `mermaid-${useId().replace(/[^\w-]/g, '')}`;
let renderCount = 0;
// The page can get narrower or wider after the drawing: the scroll area follows.
const resizeObserver = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(updateScrolling);

async function render(): Promise<void> {
  renderCount += 1;
  const run = renderCount;
  try {
    const { default: mermaid } = await import('mermaid');
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: isDark.value ? 'dark' : 'default' });
    const result = await mermaid.render(`${id}-${String(run)}`, source.value);
    if (run !== renderCount) return;
    svg.value = result.svg;
    failure.value = '';
    await nextTick();
    if (!container.value) return;
    result.bindFunctions?.(container.value);
    describeDrawing(container.value);
  } catch (error) {
    failure.value = error instanceof Error ? error.message : String(error);
  }
}

// Mermaid draws an image (role="img") shrunk to the page, which hides the links of its boxes and makes its text tiny.
function describeDrawing(drawingArea: HTMLElement): void {
  const drawing = drawingArea.querySelector('svg');
  if (!drawing) return;
  const language: Language = lang.value.startsWith('fr') ? 'fr' : 'en';
  name.value = drawing.querySelector('title')?.textContent ?? SITE_TEXTS[language].diagram;
  if (!drawing.querySelector('title')) drawing.setAttribute('aria-label', name.value);
  const links = [...drawing.querySelectorAll<SVGAElement>('a')];
  if (links.length > 0) drawing.setAttribute('role', 'group');
  for (const link of links) link.setAttribute('aria-label', readBoxText(link));
  // Mermaid draws it at width 100%, with a max-width of its natural size: the natural width keeps its text readable.
  const naturalWidth = drawing.viewBox.baseVal.width;
  if (naturalWidth > 0) drawing.setAttribute('width', String(naturalWidth));
  updateScrolling();
  resizeObserver?.observe(drawingArea);
}

function updateScrolling(): void {
  const drawingArea = container.value;
  if (drawingArea) isScrolling.value = drawingArea.scrollWidth > drawingArea.clientWidth;
}

// The text of a box, with its lines apart: "Window, src/renderer", not "Windowsrc/renderer".
function readBoxText(link: SVGAElement): string {
  const label = link.querySelector<HTMLElement>('.nodeLabel');
  const lines = label ? label.innerText.split('\n') : [...link.querySelectorAll('tspan')].map((line) => line.textContent ?? '');
  return lines
    .map((line) => line.trim())
    .filter(Boolean)
    .join(', ');
}

onMounted(render);
onBeforeUnmount(() => {
  resizeObserver?.disconnect();
});
watch(isDark, render);
</script>

<template>
  <div class="mermaid-diagram">
    <div
      v-if="svg"
      ref="container"
      class="mermaid-diagram__drawing"
      :tabindex="isScrolling ? 0 : undefined"
      :role="isScrolling ? 'region' : undefined"
      :aria-label="isScrolling ? name : undefined"
      v-html="svg"
    />
    <pre v-else class="mermaid-diagram__source"><code>{{ source }}</code></pre>
    <p v-if="failure" class="mermaid-diagram__failure">{{ failure }}</p>
  </div>
</template>
