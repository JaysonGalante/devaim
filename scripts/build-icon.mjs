// Draws the icons of the packages from the two drawings of the logo. Run it after a change of one: npm run build:icon.
import fs from 'node:fs';
import path from 'node:path';
import { BrowserWindow, app } from 'electron';

const ROOT_FOLDER = path.join(import.meta.dirname, '..');
const DETAILED_LOGO = 'build/icon.svg';
const FLAT_LOGO = 'src/renderer/assets/logo.svg';
const MACOS_SIZE = 1024;
// The usual sizes of the icon theme of Linux, hicolor. It does not list 1024 px.
const LINUX_SIZES = [16, 24, 32, 48, 64, 128, 256, 512];
// Up to this size, the detailed drawing blurs.
const LARGEST_FLAT_SIZE = 32;

app
  .whenReady()
  .then(buildIcons)
  .then(() => app.quit())
  .catch((error) => {
    console.error(error);
    app.exit(1);
  });

async function buildIcons() {
  const window = new BrowserWindow({ show: false });
  await window.loadURL('about:blank');
  await writePng(window, { drawing: DETAILED_LOGO, size: MACOS_SIZE, file: 'build/icon.png' });
  for (const size of LINUX_SIZES) {
    const drawing = size <= LARGEST_FLAT_SIZE ? FLAT_LOGO : DETAILED_LOGO;
    await writePng(window, { drawing, size, file: `build/icons/${size}x${size}.png` });
  }
}

async function writePng(window, { drawing, size, file }) {
  const address = `data:image/svg+xml;base64,${fs.readFileSync(path.join(ROOT_FOLDER, drawing)).toString('base64')}`;
  const png = await window.webContents.executeJavaScript(`(${drawInPage})(${JSON.stringify(address)}, ${size})`).catch((error) => {
    throw new Error(`Cannot draw ${drawing} at ${size} px`, { cause: error });
  });
  const target = path.join(ROOT_FOLDER, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, png.slice(png.indexOf(',') + 1), 'base64');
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
