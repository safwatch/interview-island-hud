const { app, BrowserWindow, desktopCapturer, globalShortcut, ipcMain, screen, session } = require('electron');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const DIST_DIR = path.resolve(__dirname, '..', 'dist');
const BRIDGE_SCRIPT = path.resolve(__dirname, '..', 'scripts', 'openbot-bridge.mjs');
const BRIDGE_PORT = 4177;

let hudWindow = null;
let optionsWindow = null;
let bridgeChild = null;
let protectionEnabled = true;

function isPortListening(port) {
  return new Promise((resolve) => {
    const req = http.get(`http://127.0.0.1:${port}/v1/health`, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.setTimeout(900, () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function ensureBridgeRunning() {
  const alreadyUp = await isPortListening(BRIDGE_PORT);
  if (alreadyUp) return;
  bridgeChild = spawn(process.execPath, [BRIDGE_SCRIPT], {
    stdio: 'ignore',
    windowsHide: true,
  });
}

function createHudWindow() {
  const primary = screen.getPrimaryDisplay();
  const { width: screenW } = primary.workAreaSize;
  const winW = 620;
  const winH = 420;
  const startX = Math.round((screenW - winW) / 2);

  hudWindow = new BrowserWindow({
    width: winW,
    height: winH,
    minWidth: 420,
    minHeight: 160,
    x: startX,
    y: 0,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    alwaysOnTop: true,
    resizable: true,
    movable: true,
    hasShadow: true,
    skipTaskbar: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // Float above Zoom Desktop, Meet, and full-screen browser windows
  hudWindow.setAlwaysOnTop(true, 'screen-saver');
  hudWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  // Windows WDA_EXCLUDEFROMCAPTURE: invisible to Zoom screen-share & screen recorders
  hudWindow.setContentProtection(protectionEnabled);

  hudWindow.loadFile(path.join(DIST_DIR, 'hud.html'));

  hudWindow.on('closed', () => {
    hudWindow = null;
  });
}

function openOptionsWindow() {
  if (optionsWindow && !optionsWindow.isDestroyed()) {
    optionsWindow.focus();
    return;
  }
  optionsWindow = new BrowserWindow({
    width: 1020,
    height: 740,
    backgroundColor: '#09090b',
    title: 'Interview Island — Control Center',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  optionsWindow.loadFile(path.join(DIST_DIR, 'options.html'));
  optionsWindow.on('closed', () => {
    optionsWindow = null;
  });
}

// Custom pointer drag IPC (bypasses Windows Aero-snap clamp so window can go off-screen y < 0!)
ipcMain.on('hud:move-by', (_ev, { dx, dy }) => {
  if (!hudWindow || hudWindow.isDestroyed()) return;
  const [x, y] = hudWindow.getPosition();
  hudWindow.setPosition(Math.round(x + dx), Math.round(y + dy), false);
});

ipcMain.on('hud:nudge-y', (_ev, dy) => {
  if (!hudWindow || hudWindow.isDestroyed()) return;
  const [x, y] = hudWindow.getPosition();
  hudWindow.setPosition(x, Math.round(y + dy), false);
});

ipcMain.on('hud:center-top', (_ev, targetY) => {
  if (!hudWindow || hudWindow.isDestroyed()) return;
  const primary = screen.getPrimaryDisplay();
  const [winW] = hudWindow.getSize();
  const x = Math.round((primary.workAreaSize.width - winW) / 2);
  hudWindow.setPosition(x, Math.round(targetY), false);
});

ipcMain.handle('hud:set-protection', (_ev, enabled) => {
  protectionEnabled = Boolean(enabled);
  if (hudWindow && !hudWindow.isDestroyed()) {
    hudWindow.setContentProtection(protectionEnabled);
  }
  return protectionEnabled;
});

ipcMain.on('hud:set-ignore-mouse', (_ev, ignore) => {
  if (!hudWindow || hudWindow.isDestroyed()) return;
  hudWindow.setIgnoreMouseEvents(Boolean(ignore), { forward: true });
});

ipcMain.on('hud:hide', () => {
  if (hudWindow && !hudWindow.isDestroyed()) hudWindow.hide();
});

ipcMain.on('hud:close', () => {
  app.quit();
});

ipcMain.on('hud:open-options', () => {
  openOptionsWindow();
});

// Single instance: launching again (e.g. from Chrome popup) just shows the existing HUD
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (hudWindow && !hudWindow.isDestroyed()) {
      hudWindow.show();
      hudWindow.setAlwaysOnTop(true, 'screen-saver');
      hudWindow.focus();
    } else {
      createHudWindow();
    }
  });
}

app.whenReady().then(async () => {
  if (!gotLock) return;
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(permission === 'media' || permission === 'clipboard-read' || permission === 'display-capture');
  });
  session.defaultSession.setDisplayMediaRequestHandler((_request, callback) => {
    desktopCapturer
      .getSources({ types: ['screen'] })
      .then((sources) => {
        callback({ video: sources[0], audio: 'loopback' });
      })
      .catch(() => callback({}));
  });
  await ensureBridgeRunning();
  createHudWindow();

  // Global panic hide / show (works even while Zoom Desktop has focus!)
  globalShortcut.register('Alt+I', () => {
    if (!hudWindow || hudWindow.isDestroyed()) return;
    if (hudWindow.isVisible()) {
      hudWindow.hide();
    } else {
      hudWindow.showInactive();
      hudWindow.setAlwaysOnTop(true, 'screen-saver');
    }
  });

  // Global nudge up/down (push top half off-screen above monitor bezel or pull back down)
  globalShortcut.register('Alt+Up', () => {
    if (!hudWindow || hudWindow.isDestroyed()) return;
    const [x, y] = hudWindow.getPosition();
    hudWindow.setPosition(x, y - 28, false);
  });

  globalShortcut.register('Alt+Down', () => {
    if (!hudWindow || hudWindow.isDestroyed()) return;
    const [x, y] = hudWindow.getPosition();
    hudWindow.setPosition(x, y + 28, false);
  });
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (bridgeChild) {
    try {
      bridgeChild.kill();
    } catch {
      // ignore
    }
    bridgeChild = null;
  }
});

app.on('window-all-closed', () => {
  app.quit();
});
