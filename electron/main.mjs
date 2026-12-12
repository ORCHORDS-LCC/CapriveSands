import { app, BrowserWindow, globalShortcut, ipcMain, Menu, nativeImage, shell, Tray } from 'electron';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');

/**
 * WHERE THE APP KEEPS ITS DATA.
 *
 * A packaged app is launched from wherever the person started it - Finder
 * starts an app in `/` - so the working directory is not a place to keep
 * anything. The data goes to the app's own folder, and the server is told
 * where that is before it is loaded, because the server reads the folder when
 * it is loaded and not when it is used.
 */
const DATA_ROOT = path.join(app.getPath('userData'), '.sandboxman');
const RECOVERED_ROOT = path.join(DATA_ROOT, 'recovered');

let mainWindow = null;
let tray = null;
let serverUrl = 'http://127.0.0.1:3000';

async function startEmbeddedBackend() {
  process.env.ELECTRON_RUN = '1';
  process.env.ELECTRON_IMPORTED = '1';
  process.env.CAPRIVESANDS_DATA_DIR = DATA_ROOT;
  process.env.CAPRIVESANDS_STATIC_DIR = app.isPackaged
    ? path.join(app.getAppPath(), 'dist')
    : path.join(PROJECT_ROOT, 'dist');

  const port = process.env.NODE_ENV === 'development' ? 3000 : 34712;
  // The server is bundled to JavaScript (`npm run build:server`): a packaged
  // app ships no TypeScript loader, and node's own type stripping refuses the
  // parameter properties this server uses.
  const { createSandmanServer } = require('../dist-server/server.cjs');
  const { port: boundPort } = await createSandmanServer({
    port,
    host: '127.0.0.1',
    runtimeMode: 'electron',
  });
  serverUrl = `http://127.0.0.1:${boundPort}`;
}

function createWindow() {
  const iconPath = path.join(PROJECT_ROOT, 'public', 'sands-icon.svg');
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1080,
    minHeight: 700,
    backgroundColor: '#191B20',
    icon: iconPath,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    title: 'CapriveSands',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  // Harden navigation & popup handling
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    try {
      const parsed = new URL(targetUrl);
      const allowed = new URL(serverUrl);
      if (parsed.origin !== allowed.origin) {
        event.preventDefault();
      }
    } catch {
      event.preventDefault();
    }
  });

  mainWindow.loadURL(serverUrl);

  mainWindow.on('close', (event) => {
    if (!app.isQuitting && tray) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
}

function setupTray() {
  const iconPath = path.join(PROJECT_ROOT, 'public', 'sands-icon.svg');
  const icon = nativeImage.createFromPath(iconPath);
  tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon);
  tray.setToolTip('CapriveSands');

  const menu = Menu.buildFromTemplate([
    {
      label: 'Open CapriveSands',
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      },
    },
    {
      label: 'Terminate All Sandboxes',
      click: async () => {
        try {
          await fetch(`${serverUrl}/api/processes/terminate-all`, { method: 'POST' });
        } catch {
          // ignore
        }
      },
    },
    { type: 'separator' },
    {
      label: 'Quit CapriveSands',
      click: () => {
        app.isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(menu);
}

function registerIpc() {
  ipcMain.handle('caprivesands:reveal-path', async (_event, targetPath) => {
    if (typeof targetPath !== 'string' || targetPath.length === 0) {
      return false;
    }
    const resolved = path.resolve(targetPath);
    if (!resolved.startsWith(RECOVERED_ROOT + path.sep)) {
      return false;
    }
    shell.showItemInFolder(resolved);
    return true;
  });

  ipcMain.handle('caprivesands:get-desktop-info', async () => {
    return {
      isElectron: true,
      electronVersion: process.versions.electron,
      platform: process.platform,
      arch: process.arch,
    };
  });
}

app.whenReady().then(async () => {
  await startEmbeddedBackend();
  registerIpc();
  createWindow();
  setupTray();

  globalShortcut.register('CommandOrControl+Shift+X', async () => {
    try {
      await fetch(`${serverUrl}/api/processes/terminate-all`, { method: 'POST' });
    } catch {
      // ignore
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    } else if (mainWindow) {
      mainWindow.show();
    }
  });
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});
