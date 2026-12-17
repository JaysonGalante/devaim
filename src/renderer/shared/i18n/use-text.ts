import { hasInjectionContext, inject } from 'vue';
import { TEXT_RENDERER, type TextRenderer } from './text-renderer.ts';

export function useText(): TextRenderer {
  if (!hasInjectionContext()) throw new Error('Call useText() in setup(): it reads the renderer that the i18n plugin provides.');
  const render = inject(TEXT_RENDERER, null);
  if (!render) throw new Error('useText() needs the i18n plugin: install createI18n(language) on the app.');
  return render;
}
