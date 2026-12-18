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
import { mountRendererApp } from './main.ts';
import { devaim } from './shared/api.ts';
import { getLanguage } from './shared/i18n.ts';

document.documentElement.dataset.platform = devaim.platform;

const root = document.getElementById('app');
if (root) startApp(root);

const vueRoot = document.getElementById('vue-app');
if (vueRoot) mountRendererApp(vueRoot, { language: getLanguage() });
