// OUMUA Studio Desktop — Electron main process.
// Starts the local workspace server (platform/local/main.js, run with Electron's bundled Node),
// opens a locked-down window on it and provides native folder pickers, menus and notifications.
"use strict";
const { app, BrowserWindow, Menu, dialog, ipcMain, Notification, safeStorage, session, shell } = require("electron");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { startServer, isAppUrl, isSafeExternal } = require("./lib/server.js");

const SITE = process.env.OUMUA_SITE_URL || "https://oumua-lang.vercel.app";
let server = null, win = null;

// Bundled toolchain + Studio front end (see "extraResources" in package.json); the repo when developing.
const RES = app.isPackaged ? path.join(process.resourcesPath, "oumua") : path.resolve(__dirname, "..");

/** A 32-byte key kept encrypted by the OS keychain (macOS Keychain, Windows DPAPI, libsecret). */
function secretKey() {
  if (!safeStorage.isEncryptionAvailable()) return undefined; // the server then stores the API key in a user-only file and says so
  const f = path.join(app.getPath("userData"), "keystore.bin");
  try { return safeStorage.decryptString(fs.readFileSync(f)); } catch { /* first run or unreadable */ }
  const key = crypto.randomBytes(32).toString("hex");
  fs.writeFileSync(f, safeStorage.encryptString(key), { mode: 0o600 });
  return key;
}

async function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 900, minHeight: 600, backgroundColor: "#08070D", title: "OUMUA Studio", show: false,
    icon: path.join(__dirname, "build", "icon.png"),
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, spellcheck: false },
  });
  win.once("ready-to-show", () => win.show());
  // Keep the window on the local server; open https links in the user's browser; block everything else.
  win.webContents.on("will-navigate", (e, url) => { if (!isAppUrl(url, server.url)) { e.preventDefault(); if (isSafeExternal(url)) shell.openExternal(url); } });
  win.webContents.setWindowOpenHandler(({ url }) => { if (isSafeExternal(url)) shell.openExternal(url); return { action: "deny" }; });
  await win.loadURL(server.authUrl);
}

function buildMenu() {
  const send = (cmd) => win?.webContents.executeJavaScript(`window.__studio && window.__studio.runCmd(${JSON.stringify(cmd)})`).catch(() => {});
  const isMac = process.platform === "darwin";
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(isMac ? [{ role: "appMenu" }] : []),
    { label: "File", submenu: [
      { label: "New Project…", accelerator: "CmdOrCtrl+Shift+N", click: () => send("newProject") },
      { label: "Open Folder…", accelerator: "CmdOrCtrl+O", click: () => send("openFolder") },
      { label: "Save All", accelerator: "CmdOrCtrl+S", click: () => send("save") },
      { type: "separator" },
      { label: "Settings", accelerator: "CmdOrCtrl+,", click: () => send("settings") },
      { label: "Connect OUMUA Account…", click: () => send("connect") },
      { type: "separator" }, isMac ? { role: "close" } : { role: "quit" },
    ] },
    { role: "editMenu" },
    { label: "View", submenu: [
      { label: "Command Palette", accelerator: "CmdOrCtrl+Shift+P", click: () => send("palette") },
      { label: "Terminal", accelerator: "Ctrl+`", click: () => send("newTerminal") },
      { label: "Source Control", click: () => send("gitPanel") },
      { label: "Cloud", click: () => send("cloudPanel") },
      { type: "separator" }, { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }, { role: "togglefullscreen" },
      ...(app.isPackaged ? [] : [{ role: "toggleDevTools" }]),
    ] },
    { label: "Run", submenu: [
      { label: "Run", accelerator: "CmdOrCtrl+Enter", click: () => send("run") },
      { label: "Debug", accelerator: "F5", click: () => send("debug") },
      { label: "Run Tests", click: () => send("test") },
      { label: "Profile", click: () => send("profile") },
      { label: "Deploy to Cloud", click: () => send("deploy") },
    ] },
    { role: "help", submenu: [
      { label: "Documentation", click: () => shell.openExternal(`${SITE}/docs/`) },
      { label: "Learning Center", click: () => shell.openExternal(`${SITE}/learn/`) },
      { label: "Community", click: () => shell.openExternal("https://github.com/sosmk/oumua/issues") },
      { label: "Welcome Tour", click: () => send("onboarding") },
      { label: "Check for Updates…", click: () => send("checkUpdates") },
    ] },
  ]));
}

ipcMain.handle("pick-folder", async () => {
  const r = await dialog.showOpenDialog(win, { title: "Open an OUMUA project folder", properties: ["openDirectory"] });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle("notify", (_e, message) => { if (Notification.isSupported()) new Notification({ title: "OUMUA Studio", body: String(message).slice(0, 200) }).show(); });

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(async () => {
    // No camera, microphone, geolocation, notifications-by-page etc.
    session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
    try {
      server = await startServer({
        nodePath: process.execPath, electronRunAsNode: true,
        serverScript: path.join(RES, "dist", "platform", "local", "main.js"),
        workspace: path.join(app.getPath("documents"), "OUMUA Projects"),
        dataDir: app.getPath("userData"),
        secretKey: secretKey(),
      });
    } catch (e) {
      dialog.showErrorBox("OUMUA Studio couldn't start", String(e && e.message || e));
      app.quit(); return;
    }
    buildMenu();
    await createWindow();
  });
  app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
  app.on("activate", () => { if (!win && server) createWindow(); });
  app.on("before-quit", () => server?.stop());
}
