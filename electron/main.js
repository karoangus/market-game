// =============================================================
//  main.js — پوستهٔ دسکتاپ ویندوز (Electron) برای «سوپرمارکت من»
//
//  برنامه «خودش» است و دست‌نخورده می‌ماند؛ این فایل فقط یک پنجره
//  می‌سازد و فایل‌های ریشهٔ رپو را از سرور HTTP محلیِ 127.0.0.1
//  (داخل server.js) سرو می‌کند — نه از file:// — تا Service
//  Worker، ماژول‌های ES، fetch و localStorage دقیقاً مثل PWA
//  رفتار کنند.
//
//  • پنجره: single-instance، پس‌زمینه هماهنگ با تم برنامه
//    (#0a141d = theme-color در index.html)، منوی حداقلی و
//    auto-hidden (فقط ویرایش + تازه‌سازی + ابزارهای توسعه).
//  • لینک‌های خارجی http/https در مرورگر سیستم باز می‌شوند.
//  • به‌روزرسانی: electron-updater با دانلود تفاضلی (Blockmap)؛
//    دانلود/نصب فقط با دکمه‌های داخل خودِ برنامه (shell-update.js).
// =============================================================
'use strict';

const path = require('node:path');
const { app, BrowserWindow, Menu, shell, ipcMain } = require('electron');
// 🐛 electron-updater باید در dependencies باشد تا داخل EXE بسته‌بندی شود
// (در devDependencies می‌ماند و موقع اجرا «Cannot find module» می‌دهد —
// نسخهٔ ۲٫۳٫۰ همین‌طور کرش می‌کرد). لودش اینجا دفاعی است: اگر به هر دلیلی
// نبود، بازی بالا می‌آید و فقط «دانلود مستقیم کم‌حجم» غیرفعال می‌شود؛
// دانلود کامل از صفحهٔ انتشارها همیشه در دسترس است.
let autoUpdater = null;
try {
  ({ autoUpdater } = require('electron-updater'));
} catch (err) {
  console.warn('[shell] electron-updater در دسترس نیست؛ آپدیت مستقیم غیرفعال است:', err.message);
}
const fs = require('node:fs');
const { createStaticServer, DEFAULT_PORT, listenWithFallback } = require('./server');

const APP_TITLE = 'سوپرمارکت من';
const THEME_BG = '#0a141d'; // هماهنگ با <meta name="theme-color"> بازی

let server = null;
let serverOrigin = '';
let mainWindow = null;

// ---------------- فقط یک نمونه ----------------
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

function sendUpdateEvent(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('shell:update-event', payload);
  }
}

// ---------------- electron-updater ----------------
if (autoUpdater) {
  autoUpdater.autoDownload = false; // دانلود با دکمهٔ «دانلود مستقیم» در برنامه
  autoUpdater.autoInstallOnAppQuit = false; // نصب فقط با دکمهٔ «نصب با ریستارت»

  autoUpdater.on('checking-for-update', () => sendUpdateEvent({ type: 'checking-for-update' }));
  autoUpdater.on('update-available', (info) =>
    sendUpdateEvent({ type: 'update-available', version: info && info.version })
  );
  autoUpdater.on('update-not-available', (info) =>
    sendUpdateEvent({ type: 'update-not-available', version: info && info.version })
  );
  autoUpdater.on('download-progress', (p) =>
    sendUpdateEvent({ type: 'download-progress', percent: p ? p.percent : 0 })
  );
  autoUpdater.on('update-downloaded', (info) =>
    sendUpdateEvent({ type: 'update-downloaded', version: info && info.version })
  );
  autoUpdater.on('error', (err) =>
    sendUpdateEvent({ type: 'error', message: err && err.message ? err.message : 'نامشخص' })
  );
}

// ---------------- IPC (کانال‌های سفیدِ preload) ----------------
ipcMain.handle('shell:get-version', () => app.getVersion());
ipcMain.handle('shell:check-for-updates', async () => {
  if (!autoUpdater || !app.isPackaged) return false; // توسعه/نبودِ ماژول
  try {
    await autoUpdater.checkForUpdates();
    return true;
  } catch (_) {
    return false;
  }
});
ipcMain.handle('shell:download-update', async () => {
  if (!autoUpdater) {
    sendUpdateEvent({ type: 'error', message: 'دانلود مستقیم در این نسخه در دسترس نیست' });
    return false;
  }
  if (!app.isPackaged) {
    sendUpdateEvent({ type: 'error', message: 'دانلود مستقیم فقط در نسخهٔ نصب‌شده کار می‌کند' });
    return false;
  }
  try {
    await autoUpdater.downloadUpdate();
    return true;
  } catch (err) {
    sendUpdateEvent({
      type: 'error',
      message: err && err.message ? err.message : 'دانلود مستقیم ناموفق',
    });
    return false;
  }
});
ipcMain.handle('shell:quit-and-install', () => {
  if (!autoUpdater) return false;
  autoUpdater.quitAndInstall();
  return true;
});
ipcMain.handle('shell:open-external', (_event, url) => {
  if (typeof url !== 'string') return false;
  let u;
  try {
    u = new URL(url);
  } catch (_) {
    return false;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  shell.openExternal(u.href).catch(() => {});
  return true;
});

// ---------------- منوی حداقلی (auto-hidden) ----------------
function buildMenu() {
  const template = [
    {
      label: 'ویرایش',
      submenu: [
        { role: 'undo', label: 'واگرد' },
        { role: 'redo', label: 'بازآنجام' },
        { type: 'separator' },
        { role: 'cut', label: 'برش' },
        { role: 'copy', label: 'کپی' },
        { role: 'paste', label: 'چسباندن' },
        { role: 'selectAll', label: 'گزینش همه' },
      ],
    },
    {
      label: 'نما',
      submenu: [
        { role: 'reload', label: 'تازه‌سازی' },
        { type: 'separator' },
        { role: 'toggleDevTools', label: 'ابزارهای توسعه' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------------- پنجره ----------------
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    title: APP_TITLE,
    backgroundColor: THEME_BG,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once('ready-to-show', () => mainWindow.show());

  // لینک‌های خارجی (http/https) در مرورگر سیستم؛ پنجرهٔ داخلی نساز
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url).catch(() => {});
    return { action: 'deny' };
  });
  // ناوبری فقط روی سرور محلیِ خودمان؛ هر جای دیگر رفت، مرورگر سیستم
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (serverOrigin && url.startsWith(serverOrigin)) return;
    event.preventDefault();
    if (/^https?:\/\//i.test(url)) shell.openExternal(url).catch(() => {});
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.loadURL(serverOrigin + '/');
}

// ---------------- راه‌اندازی ----------------
app.whenReady().then(async () => {
  buildMenu();

  // فایل‌های برنامه از سرور محلیِ 127.0.0.1 — روی پورتِ ثابت/ذخیره‌شده،
  // نه تصادفی: origin ثابت یعنی localStorage (پیشرفت بازی) و کش Service
  // Worker بین اجراها حفظ می‌شود، وگرنه برنامه «یکبارمصرف» می‌شد.
  const root = app.getAppPath();
  const portFile = path.join(app.getPath('userData'), 'local-server-port.json');
  let storedPort = null;
  try {
    const parsed = JSON.parse(fs.readFileSync(portFile, 'utf8'));
    if (Number.isInteger(parsed.port)) storedPort = parsed.port;
  } catch (_) {}
  server = createStaticServer(root);
  const actualPort = await listenWithFallback(server, [storedPort, DEFAULT_PORT, 0]);
  serverOrigin = 'http://127.0.0.1:' + actualPort;
  try {
    fs.writeFileSync(portFile, JSON.stringify({ port: actualPort }));
  } catch (_) {}

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  if (server) server.close();
});
