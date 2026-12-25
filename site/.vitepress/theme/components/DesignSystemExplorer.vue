<!-- The design-system explorer: the Histoire build of the stories of shared/ui, which the Pages workflow puts under
explorer/ (docs/window/design-system.md#the-explorer). It fills the page under the nav bar. -->
<script setup lang="ts">
import { SITE_BASE } from '../../../scripts/repository.ts';

const src = `${SITE_BASE}explorer/`;
</script>

<template>
  <div class="design-system-explorer">
    <iframe :src="src" title="Design system explorer" />
    <p class="design-system-explorer__fallback">
      <a :href="src" target="_blank" rel="noopener">Open the explorer in a tab of its own</a>
    </p>
  </div>
</template>

<style scoped>
.design-system-explorer {
  display: flex;
  flex-direction: column;
  height: calc(100vh - var(--vp-nav-height) - 96px);
  min-height: 560px;
}

.design-system-explorer iframe {
  flex: 1;
  width: 100%;
  border: 1px solid var(--vp-c-divider);
  border-radius: 8px;
}

.design-system-explorer__fallback {
  margin: 8px 0 0;
  font-size: 14px;
}

.design-system-explorer__fallback a {
  color: var(--devaim-link);
  text-decoration: underline;
}

.design-system-explorer__fallback a:hover {
  color: var(--devaim-link-hover);
}
</style>
