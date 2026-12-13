import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BrowserWindow, app } from 'electron';

const ICON_SIZE = 1024;
const rootDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const svg = fs.readFileSync(path.join(rootDir, 'build', 'icon.svg'), 'utf8');

app.whenReady().then(renderIcon);

async function renderIcon() {
  const window = new BrowserWindow({
    width: ICON_SIZE,
    height: ICON_SIZE,
    show: false,
    frame: false,
    transparent: true,
    useContentSize: true,
  });
  await window.loadURL(
    `data:text/html,<body style="margin:0;background:transparent"><img width="${ICON_SIZE}" height="${ICON_SIZE}" src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}"></body>`,
  );
  const image = await window.webContents.capturePage();
  fs.writeFileSync(path.join(rootDir, 'build', 'icon.png'), image.resize({ width: ICON_SIZE, height: ICON_SIZE, quality: 'best' }).toPNG());
  app.quit();
}
