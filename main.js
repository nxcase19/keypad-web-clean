const { app, BrowserWindow, ipcMain, dialog } = require("electron");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");

let mainWindow;

function ensureDirSync(dirPath) {
  if (!fs.existsSync(dirPath)) fs.mkdirSync(dirPath, { recursive: true });
}

function readJsonSafe(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, "utf-8");
    return JSON.parse(raw);
  } catch (_) {
    return fallback;
  }
}

function atomicWriteJsonSync(filePath, obj) {
  const dir = path.dirname(filePath);
  ensureDirSync(dir);
  const tmpPath = filePath + ".tmp";
  fs.writeFileSync(tmpPath, JSON.stringify(obj, null, 2), "utf-8");
  fs.renameSync(tmpPath, filePath);
}

function getConfigPath() {
  return path.join(app.getPath("userData"), "config.json");
}
function getDraftDir() {
  return path.join(app.getPath("userData"), "drafts");
}
function getDraftPath(keyerId) {
  return path.join(getDraftDir(), `draft-${keyerId}.json`);
}

// Windows focus recovery: focus + micro-resize + blur/focus
function nudgeFocus(win) {
  if (!win || win.isDestroyed()) return;
  try {
    win.show();
    win.focus();

    const b = win.getBounds();
    win.setBounds({ ...b, width: b.width + 1 });
    win.setBounds(b);

    win.blur();
    win.focus();
  } catch (_) {}
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 980,
    minHeight: 660,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, "preload.js"),
    },
  });

  mainWindow.loadFile(path.join(__dirname, "renderer", "index.html"));
  mainWindow.on("closed", () => (mainWindow = null));
}

app.whenReady().then(() => {
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

// IPC
ipcMain.handle("config:get", async () => {
  const cfg = readJsonSafe(getConfigPath(), { keyerId: "" });
  return { ok: true, config: cfg };
});

ipcMain.handle("config:setKeyerId", async (_evt, keyerId) => {
  const clean = String(keyerId || "").trim();
  if (!/^\d{6}$/.test(clean)) return { ok: false, error: "keyerId ต้องเป็นตัวเลข 6 หลัก" };
  const cfg = { keyerId: clean, updatedAt: new Date().toISOString() };
  atomicWriteJsonSync(getConfigPath(), cfg);
  return { ok: true, config: cfg };
});

ipcMain.handle("draft:load", async (_evt, keyerId) => {
  const clean = String(keyerId || "").trim();
  if (!/^\d{6}$/.test(clean)) return { ok: false, error: "keyerId ไม่ถูกต้อง" };
  const draft = readJsonSafe(getDraftPath(clean), { keyerId: clean, items: [], lastSavedAt: "" });
  return { ok: true, draft };
});

ipcMain.handle("draft:save", async (_evt, keyerId, items) => {
  const clean = String(keyerId || "").trim();
  if (!/^\d{6}$/.test(clean)) return { ok: false, error: "keyerId ไม่ถูกต้อง" };
  const safeItems = Array.isArray(items) ? items : [];
  const payload = { keyerId: clean, items: safeItems, lastSavedAt: new Date().toISOString() };
  atomicWriteJsonSync(getDraftPath(clean), payload);
  return { ok: true };
});

ipcMain.handle("draft:clear", async (_evt, keyerId) => {
  const clean = String(keyerId || "").trim();
  if (!/^\d{6}$/.test(clean)) return { ok: false, error: "keyerId ไม่ถูกต้อง" };
  const fp = getDraftPath(clean);
  try { if (fs.existsSync(fp)) fs.unlinkSync(fp); } catch (_) {}
  return { ok: true };
});

ipcMain.handle("export:batch", async (_evt, payload) => {
  try {
    const keyerId = String(payload?.keyerId || "").trim();
    const items = Array.isArray(payload?.items) ? payload.items : [];

    if (!/^\d{6}$/.test(keyerId)) return { ok: false, error: "keyerId ไม่ถูกต้อง" };
    if (items.length === 0) return { ok: false, error: "ยังไม่มีรายการให้ Export" };

    const batchId = crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString("hex");
    const createdAt = new Date().toISOString();

    const totalAmount = items.reduce((s, it) => {
      if (it.type === "2d") return s + (Number(it.top) || 0) + (Number(it.bottom) || 0);
      if (it.type === "3d") return s + (Number(it.straight) || 0) + (Number(it.tod) || 0);
      return s;
    }, 0);

    const batch = { keyerId, batchId, createdAt, items, totalAmount, totalItems: items.length };

    const dt = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    const filename = `batch-${keyerId}-${dt.getFullYear()}${pad(dt.getMonth()+1)}${pad(dt.getDate())}-${pad(dt.getHours())}${pad(dt.getMinutes())}${pad(dt.getSeconds())}.json`;

    const res = await dialog.showSaveDialog(mainWindow, {
      title: "Export Batch JSON",
      defaultPath: filename,
      filters: [{ name: "JSON", extensions: ["json"] }],
    });

    nudgeFocus(mainWindow);

    if (res.canceled || !res.filePath) return { ok: false, canceled: true };

    atomicWriteJsonSync(res.filePath, batch);
    return { ok: true, filePath: res.filePath, batchMeta: { batchId, totalItems: items.length, totalAmount } };
  } catch (e) {
    return { ok: false, error: e?.message || "Export ล้มเหลว" };
  }
});
