// =============================================================
//  preload.js — تنها پلِ بین main و renderer، فقط با contextBridge
//
//  هیچ دسترسی Node (require/process/fs/IPC خام) به renderer
//  داده نمی‌شود؛ فقط همین API محدود و صریح در دسترس است:
//    window.electronShell = {
//      isElectron, platform, appVersion,
//      getVersion(), checkForUpdates(), downloadUpdate(),
//      quitAndInstall(), openExternal(url), onUpdateEvent(cb)
//    }
//  در مرورگر/PWA این فایل اصلاً اجرا نمی‌شود و window.electronShell
//  تعریف‌نشده می‌ماند — js/shell-update.js دقیقاً با همین تشخیص
//  در مرورگر کاملاً بی‌اثر می‌ماند.
// =============================================================
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const UPDATE_CHANNEL = 'shell:update-event';

contextBridge.exposeInMainWorld('electronShell', {
  isElectron: true,
  platform: process.platform,
  appVersion: '', // در اولین بررسی از getVersion() پر می‌شود

  getVersion: () => ipcRenderer.invoke('shell:get-version'),
  checkForUpdates: () => ipcRenderer.invoke('shell:check-for-updates'),
  downloadUpdate: () => ipcRenderer.invoke('shell:download-update'),
  quitAndInstall: () => ipcRenderer.invoke('shell:quit-and-install'),

  // فقط http/https و فقط رشته — اعتبارسنجی نهایی هم در main است
  openExternal: (url) => {
    if (typeof url !== 'string') return Promise.resolve(false);
    let u;
    try {
      u = new URL(url);
    } catch (_) {
      return Promise.resolve(false);
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return Promise.resolve(false);
    return ipcRenderer.invoke('shell:open-external', u.href);
  },

  onUpdateEvent: (cb) => {
    if (typeof cb !== 'function') return () => {};
    const listener = (_event, payload) => {
      try {
        cb(payload);
      } catch (_) {}
    };
    ipcRenderer.on(UPDATE_CHANNEL, listener);
    return () => ipcRenderer.removeListener(UPDATE_CHANNEL, listener);
  },
});
