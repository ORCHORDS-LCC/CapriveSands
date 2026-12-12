import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeImage, shell, Tray } from 'electron';
import { createRequire } from 'node:module';
import { readFileSync, realpathSync, statSync } from 'node:fs';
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

/**
 * THE APP ICON.
 *
 * It is the PNG, not the SVG: Electron's `nativeImage` reads PNG and JPEG,
 * and an SVG comes back EMPTY - the tray was drawn with no icon at all, and
 * the window icon on Windows and Linux was nothing. MEASURED 2026-12-12:
 * `nativeImage.createFromPath('public/sands-icon.svg')` answers
 * `{ empty: true, size: { width: 0, height: 0 } }`.
 *
 * The PNG lives in `public/`, and the renderer build copies `public/` into
 * `dist/`, so the packaged app has it inside its own archive and the path
 * is the same in both runs: the app's own folder.
 */
const ICON_PATH = path.join(app.getAppPath(), 'dist', 'sands-icon.png');

/**
 * THE TRAY ICON.
 *
 * The menu bar draws small images, and a big one is not drawn at all, so the
 * tray has its own mark. It is a TEMPLATE image - black on transparent - so
 * macOS paints it in the menu bar's own colour and it stays readable in light
 * and in dark. The path names the one-times image; Electron picks the
 * `@2x` one next to it on a retina display.
 */
const TRAY_ICON_PATH = path.join(app.getAppPath(), 'dist', 'tray-icon.png');

/**
 * THE ICON, AS AN IMAGE.
 *
 * The bytes are read through Node's `fs`, which Electron patches to read
 * inside the app's asar archive, and the image is made from the buffer.
 * MEASURED 2026-12-12: `nativeImage.createFromPath` reads the same file out
 * of the archive as well.
 */
function loadIcon() {
  try {
    return nativeImage.createFromBuffer(readFileSync(ICON_PATH));
  } catch {
    return nativeImage.createEmpty();
  }
}

function loadTrayIcon() {
  try {
    const image = nativeImage.createFromPath(TRAY_ICON_PATH);
    if (image.isEmpty()) {
      return nativeImage.createEmpty();
    }
    image.setTemplateImage(true);
    return image;
  } catch {
    return nativeImage.createEmpty();
  }
}

let mainWindow = null;
let tray = null;
let serverUrl = 'http://127.0.0.1:3000';
let settings = { hotkeyTerminateAll: 'Ctrl+Shift+X', minimizeToTray: true };
let registeredHotkey = null;

async function terminateAllSandboxes() {
  try {
    await fetch(`${serverUrl}/api/processes/terminate-all`, { method: 'POST' });
  } catch {
    // ignore
  }
}

/**
 * THE TERMINATE-ALL SHORTCUT.
 *
 * The accelerator comes from the settings, so the shortcut in the settings is
 * the shortcut the app takes. `Ctrl` in the setting means the command key on
 * macOS and the control key everywhere else - the same meaning the console
 * gives it - so it is written as `CommandOrControl` here.
 *
 * An accelerator the system will not take falls back to the default one rather
 * than leaving the app with no shortcut.
 */
function toElectronAccelerator(accelerator) {
  return accelerator
    .split('+')
    .map((part) => {
      const trimmed = part.trim();
      const lower = trimmed.toLowerCase();
      if (lower === 'ctrl' || lower === 'control' || lower === 'commandorcontrol' || lower === 'cmdorctrl') {
        return 'CommandOrControl';
      }
      if (lower === 'cmd' || lower === 'command') return 'Command';
      if (lower === 'option' || lower === 'alt') return 'Alt';
      if (lower === 'super' || lower === 'meta' || lower === 'win') return 'Super';
      if (lower === 'shift') return 'Shift';
      return trimmed.length === 1 ? trimmed.toUpperCase() : trimmed;
    })
    .join('+');
}

function registerTerminateHotkey(accelerator) {
  const wanted =
    typeof accelerator === 'string' && accelerator.trim() ? toElectronAccelerator(accelerator.trim()) : '';
  // The registered shortcut is kept as the accelerator the system was given,
  // because that is the name `unregister` answers to.
  if (registeredHotkey === wanted) return;
  if (registeredHotkey) {
    globalShortcut.unregister(registeredHotkey);
    registeredHotkey = null;
  }
  if (wanted) {
    if (globalShortcut.register(wanted, terminateAllSandboxes)) {
      registeredHotkey = wanted;
      return;
    }
    console.log(`[caprivesands] the shortcut "${wanted}" was refused; using the default one.`);
  }
  if (globalShortcut.register('CommandOrControl+Shift+X', terminateAllSandboxes)) {
    registeredHotkey = 'CommandOrControl+Shift+X';
  }
}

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
  try {
    const { port: boundPort, engine } = await createSandmanServer({
      port,
      host: '127.0.0.1',
      runtimeMode: 'electron',
    });
    serverUrl = `http://127.0.0.1:${boundPort}`;
    // The settings decide the shortcut and what closing the window does, and
    // the engine that holds them runs in this process.
    settings = engine.getGlobalSettings();
    engine.onSettingsChanged((next) => {
      settings = next;
      registerTerminateHotkey(next.hotkeyTerminateAll);
    });
    registerTerminateHotkey(settings.hotkeyTerminateAll);
  } catch (error) {
    // MEASURED 2026-12-12: a second copy of the app answered nothing and sat
    // there with an unhandled rejection ("EADDRINUSE: address already in use
    // 127.0.0.1:34712"), and the window loaded a port nobody was serving.
    dialog.showErrorBox(
      'CapriveSands could not start',
      `The console's own server could not listen on port ${port}.\n\n${error.message}\n\nAnother copy of CapriveSands is probably already running.`,
    );
    app.exit(1);
  }
}

/**
 * THE WINDOW HAS NO CHROME OF ITS OWN.
 *
 * The console draws its own bar - the brand, the six menus, the run button -
 * and macOS was drawing a second one over the top of it: the traffic lights
 * sat on the brand's letters, and the system menu bar floated at the top of
 * the screen with a second copy of File/Edit/View. MEASURED 2026-12-12:
 * with `titleBarStyle: 'hiddenInset'` the lights were drawn over the word
 * "CapriveSands" in the window's own header.
 *
 * So the window is frameless and the application menu is empty, and the
 * window is moved by dragging the app's own bar. The app keeps its dock
 * icon: an empty application menu is enough to clear the screen's menu bar,
 * and `LSUIElement` would have taken the dock icon with it.
 */
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1080,
    minHeight: 700,
    backgroundColor: '#191B20',
    icon: loadIcon(),
    frame: false,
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
    if (app.isQuitting) return;
    // "Minimize to System Tray on Close" decides this: with it on, the window
    // hides and the app keeps running in the tray; with it off, closing the
    // window ends the app.
    if (settings.minimizeToTray && tray) {
      event.preventDefault();
      mainWindow.hide();
      return;
    }
    app.isQuitting = true;
    app.quit();
  });
}

function setupTray() {
  const icon = loadTrayIcon();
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
      label: 'Close Window',
      click: () => {
        // The window has no chrome of its own, so this is where it is closed -
        // and the close is what the "minimize to tray" setting decides: the
        // window hides and the app keeps running, or the app ends.
        if (mainWindow) mainWindow.close();
      },
    },
    {
      label: 'Terminate All Sandboxes',
      click: terminateAllSandboxes,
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

/** THE PATH A LINK REALLY NAMES, when the path exists. */
function realPathOrNull(targetPath) {
  try {
    return realpathSync(targetPath);
  } catch {
    return null;
  }
}

/** IS THIS A DIRECTORY? A path that is gone is not one. */
function isDirectory(targetPath) {
  try {
    return statSync(targetPath).isDirectory();
  } catch {
    return false;
  }
}

/**
 * THE FOLDERS THE APP MAY OPEN.
 *
 * Its own folder, and the folder the recovery is sent to - the .ini can point
 * the recovery somewhere else, and a recovered file the console cannot show is
 * a file the person cannot get to.
 */
function allowedRoots() {
  const roots = [DATA_ROOT];
  const recovery = settings?.defaultRecoveryFolder;
  if (typeof recovery === 'string' && path.isAbsolute(recovery)) {
    roots.push(recovery);
  }
  return roots.map((root) => realPathOrNull(root) ?? root);
}

function registerIpc() {
  ipcMain.handle('caprivesands:reveal-path', async (_event, targetPath) => {
    if (typeof targetPath !== 'string' || targetPath.length === 0) {
      return false;
    }
    const resolved = path.resolve(targetPath);
    // The app's own folder and the recovery folder, and nothing else. A link
    // inside them that points out of them is refused too - the path that is
    // opened is the path the link really names.
    const real = realPathOrNull(resolved) ?? resolved;
    const allowed = allowedRoots().some(
      (root) => real === root || real.startsWith(root + path.sep),
    );
    if (!allowed) {
      return false;
    }
    // A directory is opened; a file is shown in the folder that holds it.
    if (isDirectory(real)) {
      const failure = await shell.openPath(real);
      return failure === '';
    }
    shell.showItemInFolder(real);
    return true;
  });

  ipcMain.handle('caprivesands:quit', async () => {
    app.isQuitting = true;
    app.quit();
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
  // The console has its own menus, drawn in its own window, so the app's
  // application menu is emptied out of the screen's menu bar.
  //
  // The menu is not empty-empty: when macOS activates the app itself (the
  // app is launched from the Dock or the Finder), Electron puts its default
  // menu back if the application menu holds nothing, and the screen's menu
  // bar grows a second copy of File/Edit/View. MEASURED 2026-12-12: launched
  // from a terminal the bar was empty, launched from the Finder it showed
  // "CapriveSands File Edit View Window". One hidden item is enough to keep
  // the bar clear.
  Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu', visible: false }]));
  await startEmbeddedBackend();
  registerIpc();
  createWindow();
  setupTray();
  app.focus({ steal: true });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    } else if (mainWindow) {
      mainWindow.show();
    }
  });
});

// A quit that comes from anywhere - the system's quit event, the tray, the
// console's own menu - ends the app. MEASURED 2026-12-12: without this the
// window's close handler hid the window instead, so the app could not be quit
// at all while "minimize to tray" was on.
app.on('before-quit', () => {
  app.isQuitting = true;
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});
