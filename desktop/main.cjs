const { app, BrowserWindow, Menu, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { buildSetupHtml } = require('./setup-page.cjs');

// 读取内置默认地址
let defaultAppUrl = '';
try {
  const bundled = JSON.parse(fs.readFileSync(path.join(__dirname, 'app-config.json'), 'utf8'));
  defaultAppUrl = (bundled.appUrl || '').trim();
} catch (_) {
  defaultAppUrl = '';
}

function settingsPath() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function readSettings() {
  try {
    return JSON.parse(fs.readFileSync(settingsPath(), 'utf8'));
  } catch (_) {
    return {};
  }
}

function writeSettings(next) {
  const merged = Object.assign({}, readSettings(), next);
  fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
  fs.writeFileSync(settingsPath(), JSON.stringify(merged, null, 2), 'utf8');
}

function resolveAppUrl() {
  if (process.env.TODO_APP_URL) return process.env.TODO_APP_URL.replace(/\/+$/, '');
  const local = readSettings().appUrl;
  if (local) return local.replace(/\/+$/, '');
  return defaultAppUrl.replace(/\/+$/, '');
}

let mainWindow = null;

function loadTarget(win) {
  const url = resolveAppUrl();
  if (url && /^https?:\/\//i.test(url)) {
    win.loadURL(url).catch(() => {
      win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(buildSetupHtml(url)));
    });
  } else {
    win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(buildSetupHtml('')));
  }
}

function createWindow() {
  const isMac = process.platform === 'darwin';
  mainWindow = new BrowserWindow({
    width: 480,
    height: 800,
    minWidth: 360,
    minHeight: 560,
    title: '今日待办',
    backgroundColor: '#f3f5fb',
    titleBarStyle: isMac ? 'hiddenInset' : 'default',
    trafficLightPosition: isMac ? { x: 16, y: 16 } : undefined,
    autoHideMenuBar: !isMac,
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false
    }
  });

  // 同步网页标题中的未办数量到 macOS Dock 角标
  mainWindow.webContents.on('page-title-updated', (_e, title) => {
    if (!isMac || !app.dock) return;
    const match = /^\((\d+)\)/.exec(title || '');
    app.dock.setBadge(match ? String(Math.min(999, Number(match[1]))) : '');
  });

  // 外部链接交给系统浏览器；OAuth 跳转保留在当前窗口内以保证 sessionStorage PKCE 不丢失
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('did-fail-load', (_event, errorCode) => {
    if (errorCode === -3) return; // ERR_ABORTED（跳转取消）忽略
  });

  loadTarget(mainWindow);

  mainWindow.on('close', (e) => {
    if (isMac && !app.isQuiting) {
      e.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function buildMenu() {
  const template = [
    ...(process.platform === 'darwin'
      ? [{
          label: app.name,
          submenu: [
            { role: 'about', label: '关于今日待办' },
            { type: 'separator' },
            { role: 'hide', label: '隐藏' },
            { role: 'hideOthers', label: '隐藏其他' },
            { role: 'unhide', label: '显示全部' },
            { type: 'separator' },
            { role: 'quit', label: '退出今日待办' }
          ]
        }]
      : []),
    { role: 'editMenu', label: '编辑' },
    {
      label: '视图',
      submenu: [
        { label: '刷新数据', accelerator: 'CmdOrCtrl+R', click: () => mainWindow && mainWindow.webContents.reload() },
        { label: '回到首页', click: () => mainWindow && loadTarget(mainWindow) },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '全屏' },
        {
          label: '切换服务器地址…',
          click: async () => {
            if (!mainWindow) return;
            const current = resolveAppUrl();
            // 打开内置设置页供输入新地址
            mainWindow.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(buildSetupHtml(current)));
          }
        },
        { type: 'separator' },
        { label: '打开网页版', click: () => { const u = resolveAppUrl(); if (u) shell.openExternal(u); } }
      ]
    },
    {
      label: '窗口',
      submenu: [
        { role: 'minimize', label: '最小化' },
        { role: 'close', label: '关闭窗口' }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  ipcMain.handle('settings:set-server-url', (_event, url) => {
    if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
      writeSettings({ appUrl: url });
      return true;
    }
    return false;
  });

  app.whenReady().then(() => {
    if (process.platform === 'darwin' && app.dock) {
      try { app.dock.setIcon(path.join(__dirname, 'build', 'icon.png')); } catch (_) {}
    }
    buildMenu();
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
      else if (mainWindow) mainWindow.show();
    });
  });

  app.on('before-quit', () => {
    app.isQuiting = true;
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
