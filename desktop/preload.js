// Exposes a minimal, explicit bridge to the Studio page (no Node.js APIs reach the page).
"use strict";
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("oumuaDesktop", {
  platform: process.platform,
  pickFolder: () => ipcRenderer.invoke("pick-folder"),
  notify: (message) => ipcRenderer.invoke("notify", String(message)),
});
