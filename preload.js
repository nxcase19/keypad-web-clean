const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("api", {
  getConfig: () => ipcRenderer.invoke("config:get"),
  setKeyerId: (keyerId) => ipcRenderer.invoke("config:setKeyerId", keyerId),

  loadDraft: (keyerId) => ipcRenderer.invoke("draft:load", keyerId),
  saveDraft: (keyerId, items) => ipcRenderer.invoke("draft:save", keyerId, items),
  clearDraft: (keyerId) => ipcRenderer.invoke("draft:clear", keyerId),

  exportBatch: (payload) => ipcRenderer.invoke("export:batch", payload),
});
