// Proceso principal de Electron para "Meet my data".
// Solo abre la ventana y expone diálogos de archivos (guardar / abrir) al renderer vía preload.
const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const os = require('node:os');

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
  wsWatch(win);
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


// ---- Carpeta compartida con la skill (MCP): <MEETMYDATA_HOME o ~/Meet my data>/proyectos | estilos ----
// La skill escribe ahí .mmd y .mmstyle; la app los lista y avisa cuando aparecen.
const WS_ROOT = process.env.MEETMYDATA_HOME || path.join(os.homedir(), 'Meet my data');
const WS_DIRS = { project: { dir: 'proyectos', ext: '.mmd' }, style: { dir: 'estilos', ext: '.mmstyle' } };

async function wsEnsure() {
  for (const k of Object.keys(WS_DIRS)) await fs.mkdir(path.join(WS_ROOT, WS_DIRS[k].dir), { recursive: true });
  return WS_ROOT;
}

/** Ruta absoluta segura dentro de proyectos/ o estilos/, con la extensión correcta; si no, error. */
function wsResolve(relPath) {
  const target = path.resolve(WS_ROOT, String(relPath || ''));
  for (const k of Object.keys(WS_DIRS)) {
    const base = path.resolve(WS_ROOT, WS_DIRS[k].dir) + path.sep;
    if (target.startsWith(base) && target.toLowerCase().endsWith(WS_DIRS[k].ext) && path.dirname(target) + path.sep === base) return target;
  }
  throw new Error('Ruta fuera de la carpeta de Meet my data: ' + relPath);
}

async function wsList() {
  await wsEnsure();
  const out = [];
  for (const kind of Object.keys(WS_DIRS)) {
    const { dir, ext } = WS_DIRS[kind];
    let names = [];
    try { names = await fs.readdir(path.join(WS_ROOT, dir)); } catch { names = []; }
    for (const name of names) {
      if (!name.toLowerCase().endsWith(ext)) continue;
      const filePath = path.join(WS_ROOT, dir, name);
      try {
        const st = await fs.stat(filePath);
        if (st.isFile()) out.push({ kind, name, relPath: `${dir}/${name}`, filePath, mtimeMs: st.mtimeMs, size: st.size });
      } catch { /* se borró mientras listábamos */ }
    }
  }
  return out.sort((a, b) => b.mtimeMs - a.mtimeMs);
}

ipcMain.handle('mmd:ws:root', () => wsEnsure());
ipcMain.handle('mmd:ws:list', () => wsList());
ipcMain.handle('mmd:ws:read', async (_e, relPath) => fs.readFile(wsResolve(relPath), 'utf8'));
ipcMain.handle('mmd:ws:write', async (_e, relPath, text) => {
  await wsEnsure();
  const target = wsResolve(relPath);
  await fs.writeFile(target, Buffer.from(String(text), 'utf8'));
  return target;
});
ipcMain.handle('mmd:ws:remove', async (_e, relPath) => fs.rm(wsResolve(relPath), { force: true }));

// Lee .mmd / .mmstyle por ruta absoluta (recientes, restaurar pestañas). Otras extensiones no.
ipcMain.handle('mmd:readPath', async (_e, filePath, as) => {
  const p = String(filePath || '');
  if (!/\.(mmd|mmstyle)$/i.test(p)) return { canceled: true };
  try {
    const buf = await fs.readFile(p);
    return { canceled: false, name: path.basename(p), filePath: p, text: as === 'base64' ? undefined : buf.toString('utf8'), base64: as === 'base64' ? buf.toString('base64') : undefined };
  } catch {
    return { canceled: true };
  }
});

let wsWatchers = [];
let wsTimer = null;
function wsWatch(win) {
  wsEnsure().then(() => {
    for (const k of Object.keys(WS_DIRS)) {
      try {
        wsWatchers.push(fsSync.watch(path.join(WS_ROOT, WS_DIRS[k].dir), () => {
          clearTimeout(wsTimer);
          wsTimer = setTimeout(async () => {
            if (!win.isDestroyed()) win.webContents.send('mmd:ws:changed', await wsList());
          }, 400);
        }));
      } catch { /* sin vigilancia: la app sigue funcionando, solo no avisa sola */ }
    }
  });
  win.on('closed', () => { wsWatchers.forEach((w) => w.close()); wsWatchers = []; });
}

app.whenReady().then(() => {
  // Sin menú nativo: así Ctrl+W / Ctrl+Tab / Alt+… llegan a la app (pestañas de proyectos) y Alt no
  // hace parpadear una barra de menú oculta. En Windows copiar/pegar/deshacer en campos de texto
  // siguen funcionando sin menú (los maneja Chromium).
  Menu.setApplicationMenu(null);
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
