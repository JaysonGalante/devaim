const { app } = require('electron');

app.once('browser-window-created', (_event, window) => {
  window.webContents.once('did-start-loading', () => {
    globalThis.firstWindowBackground = window.getBackgroundColor();
  });
});
