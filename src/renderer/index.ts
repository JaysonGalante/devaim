import '@xterm/xterm/css/xterm.css';
import '@milkdown/crepe/theme/common/style.css';
import '@milkdown/crepe/theme/frame-dark.css';
import './styles.css';
import { startApp } from './app/app-shell.ts';
import { devaim } from './shared/api.ts';

document.documentElement.dataset.platform = devaim.platform;

const root = document.getElementById('app');
if (root) startApp(root);
