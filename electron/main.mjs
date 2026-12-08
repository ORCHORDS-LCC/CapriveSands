import { app, BrowserWindow, globalShortcut, ipcMain, Menu, nativeImage, shell, Tray } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const RECOVERED_ROOT = path.resolve(PROJECT_ROOT, '.sandboxman', 'recovered');

let mainWindow = null;
let tray = null;
let serverUrl = 'http://127.0.0.1:3000';

async function startEmbeddedBackend() {
  process.env.ELECTRON_RUN = '1';
  process.env.ELECTRON_IMPORTED = '1';

  const port = process.env.NODE_ENV === 'development' ? 3000 : 34712;
  const { createSandmanServer } = await import('../server.ts');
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
