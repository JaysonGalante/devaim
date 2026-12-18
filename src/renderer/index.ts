import '@xterm/xterm/css/xterm.css';
import '@milkdown/crepe/theme/common/style.css';
import './shared/widgets/crepe-theme.scss';
import './shared/ui/themes.scss';
import './shared/ui/tokens.scss';
import './shared/ui/base.scss';
import './shared/ui/patterns.scss';
import './shared/widgets/widgets.scss';
import './styles.scss';
import { startApp } from './app/app-shell.ts';
import { createRendererApp } from './main.ts';
import { connectIslands, connectWindowData } from './shared/window-data.ts';

const { app, data, islands } = createRendererApp();
connectWindowData(data);
connectIslands(islands.mount);
document.documentElement.lang = data.desktop.appLanguage;
document.documentElement.dataset.platform = data.desktop.platform;

const root = document.getElementById('app');
if (root) startApp(root);

const vueRoot = document.getElementById('vue-app');
if (vueRoot) app.mount(vueRoot);
