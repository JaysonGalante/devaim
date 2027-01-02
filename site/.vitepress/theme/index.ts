import type { Theme } from 'vitepress';
import DefaultTheme from 'vitepress/theme';
import { findFrenchFallback } from '../../scripts/locale-paths.ts';
import { SITE_BASE } from '../../scripts/repository.ts';
import ComingSoon from './components/ComingSoon.vue';
import DesignSystemExplorer from './components/DesignSystemExplorer.vue';
import DocImage from './components/DocImage.vue';
import HomeLanding from './components/HomeLanding.vue';
import MermaidDiagram from './components/MermaidDiagram.vue';
import './style.css';

export default {
  extends: DefaultTheme,
  enhanceApp({ app, router }) {
    app.component('ComingSoon', ComingSoon);
    app.component('DesignSystemExplorer', DesignSystemExplorer);
    app.component('DocImage', DocImage);
    app.component('HomeLanding', HomeLanding);
    app.component('MermaidDiagram', MermaidDiagram);
    router.onBeforeRouteChange = (to) => {
      const fallback = findFrenchFallback(to, SITE_BASE);
      if (fallback === undefined) return;
      void router.go(fallback);
      return false;
    };
  },
} satisfies Theme;
