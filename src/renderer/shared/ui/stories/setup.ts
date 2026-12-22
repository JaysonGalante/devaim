// What each story of the explorer gets: the styles of the window, in the order of src/renderer/index.ts, and the i18n
// plugin, in English. styles.scss still holds patterns of the screens not moved to Vue, such as .connector-list.
// stories.scss lets the theme switch of the explorer choose the palette.
import { defineSetupVue3 } from '@histoire/plugin-vue';
import { defineComponent, h } from 'vue';
import { createI18n } from '../../i18n/index.ts';
import '../themes.scss';
import '../tokens.scss';
import '../base.scss';
import '../patterns.scss';
import '#renderer/styles.scss';
import './stories.scss';

// The canvas of each story: the background, the text color and the margins of the window, so both themes show.
const StoryCanvas = defineComponent(
  (_props, { slots }) =>
    () =>
      h('div', { class: 'story-canvas' }, slots.default?.()),
);

export const setupVue3 = defineSetupVue3(({ app, addWrapper }) => {
  app.use(createI18n('en'));
  addWrapper(StoryCanvas, { controls: false });
});
