// Proceso principal de Electron para "Meet my data".
// Solo abre la ventana y expone diálogos de archivos (guardar / abrir) al renderer vía preload.
const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');

const DEV_URL = process.env.MMD_DEV_URL; // p. ej. http://localhost:5173 en desarrollo

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    title: 'Meet my data',
    backgroundColor: '#f4f4f5',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.setMenuBarVisibility(false);
  // Enlaces externos se abren en el navegador, nunca dentro de la app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
  if (DEV_URL) win.loadURL(DEV_URL);
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
}

function toBuffer(payload) {
  // payload: { text?: string, base64?: string }
  if (typeof payload.text === 'string') return Buffer.from(payload.text, 'utf8');
  if (typeof payload.base64 === 'string') return Buffer.from(payload.base64, 'base64');
  throw new Error('payload sin text ni base64');
}

// Guarda un archivo principal y, opcionalmente, archivos extra junto a él (rutas relativas).
ipcMain.handle('mmd:saveFiles', async (event, req) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  // "Guardar" sobre un archivo ya guardado: escribe directo, sin diálogo.
  const res = typeof req.targetPath === 'string' && req.targetPath
    ? { canceled: false, filePath: req.targetPath }
    : await dialog.showSaveDialog(win, { defaultPath: req.defaultName, filters: req.filters });
  if (res.canceled || !res.filePath) return { canceled: true };
  await fs.writeFile(res.filePath, toBuffer(req.main));
  const written = [res.filePath];
  const dir = path.dirname(res.filePath);
  for (const extra of req.extras || []) {
    // Evita escapar de la carpeta elegida.
    const target = path.resolve(dir, extra.relPath);
    if (!target.startsWith(path.resolve(dir))) continue;
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, toBuffer(extra));
    written.push(target);
  }
  return { canceled: false, filePath: res.filePath, written };
});

// Abre un archivo y lo devuelve como texto o base64.
ipcMain.handle('mmd:openFile', async (event, req) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const res = await dialog.showOpenDialog(win, {
    filters: req.filters,
    properties: ['openFile'],
  });
  if (res.canceled || res.filePaths.length === 0) return { canceled: true };
  const filePath = res.filePaths[0];
  const buf = await fs.readFile(filePath);
  return {
    canceled: false,
    name: path.basename(filePath),
    filePath,
    text: req.as === 'text' ? buf.toString('utf8') : undefined,
    base64: req.as === 'base64' ? buf.toString('base64') : undefined,
  };
});

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
