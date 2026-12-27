import '@xterm/xterm/css/xterm.css';
import '@milkdown/crepe/theme/common/style.css';
import './shared/widgets/crepe-theme.scss';
import './shared/ui/themes.scss';
import './shared/ui/tokens.scss';
import './shared/ui/base.scss';
import './shared/ui/patterns.scss';
import './shared/widgets/widgets.scss';
import './styles.scss';
import { createRendererApp } from './main.ts';

const { app, data } = createRendererApp();
document.documentElement.lang = data.desktop.appLanguage;
document.documentElement.dataset.platform = data.desktop.platform;

app.mount('#app');
