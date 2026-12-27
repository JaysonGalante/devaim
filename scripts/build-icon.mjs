// Draws the icon of the packages from build/icon.svg. Run it after a change of that file: npm run build:icon.
import fs from 'node:fs';
import path from 'node:path';
import { BrowserWindow, app } from 'electron';

const ICON_SIZE = 1024;
const BUILD_FOLDER = path.join(import.meta.dirname, '..', 'build');

app
  .whenReady()
  .then(buildIcon)
  .then(() => app.quit())
  .catch((error) => {
    console.error(error);
    app.exit(1);
  });

async function buildIcon() {
  const window = new BrowserWindow({ show: false });
  await window.loadURL('about:blank');
  fs.writeFileSync(path.join(BUILD_FOLDER, 'icon.png'), await drawPng(window, path.join(BUILD_FOLDER, 'icon.svg'), ICON_SIZE));
}

async function drawPng(window, svgPath, size) {
  const address = `data:image/svg+xml;base64,${fs.readFileSync(svgPath).toString('base64')}`;
  const png = await window.webContents.executeJavaScript(`(${drawInPage})(${JSON.stringify(address)}, ${size})`);
  return Buffer.from(png.slice(png.indexOf(',') + 1), 'base64');
}

// Runs in the page. A canvas keeps the exact colors of the file: a picture of the window takes those of the screen.
async function drawInPage(address, size) {
  const image = new Image(size, size);
  image.src = address;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  canvas.getContext('2d').drawImage(image, 0, 0, size, size);
  return canvas.toDataURL('image/png');
}
