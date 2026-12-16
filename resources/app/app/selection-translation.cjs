const { app, BrowserWindow, clipboard, ipcMain, nativeTheme, screen } = require('electron');
const { join } = require('node:path');
const { watchDoubleCopy } = require('./copy-shortcut.cjs');
const { watchOutsideClick } = require('./translation-dismiss.cjs');

const { readSettingsSize, saveSettingsSize } = require('./settings-size.cjs');
const MAX_SELECTION_LENGTH = 6000;
const VIEW = 'selection-translation:view';
const COPY = 'selection-translation:copy';
const PIN = 'selection-translation:toggle-pin';
const PIN_CHANGED = 'selection-translation:pin-changed';
const TOPMOST_LEVEL = 'pop-up-menu';
const titleBarOverlay = () => nativeTheme.shouldUseDarkColors
  ? { height: 32, color: '#202124', symbolColor: '#ededed' }
  : { height: 32, color: '#f1f3f5', symbolColor: '#303238' };

function popupBounds(screen, pinned, file) {
  const point = screen.getCursorScreenPoint();
  const area = screen.getDisplayNearestPoint(point).workArea;
  const { width, height, minWidth, minHeight } = readSettingsSize(file, area,
    { width: 520, height: 390 }, { width: 260, height: 170 });
  const clamp = (x, y) => ({
    x: Math.max(area.x, Math.min(x, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(y, area.y + area.height - height)),
    width, height, minWidth, minHeight,
  });
  const near = clamp(point.x + 12, point.y + 18);
  const adjacent = pinned.flatMap((box) => [
    clamp(box.x - width - 12, near.y), clamp(box.x + box.width + 12, near.y),
    clamp(near.x, box.y - height - 12), clamp(near.x, box.y + box.height + 12),
  ]);
  return [near, ...adjacent].find((rect) => pinned.every((box) =>
    rect.x >= box.x + box.width || rect.x + width <= box.x ||
    rect.y >= box.y + box.height || rect.y + height <= box.y)) ?? near;
}

function startSelectionTranslation(core, labels, icon) {
  const sizeFile = join(app.getPath('userData'), 'translation-size.json');
  const popups = new Map();
  let latest = null;
  let pending = null;
  let stopped = false;
  let stopClicks = null;

  // showInactive() preserves the source application's selection, so blur alone
  // cannot detect the first click back in the source document.
  const syncClicks = () => {
    const needed = !stopped && [...popups.values()].some(p => !p.pinned && p.win.isVisible());
    if (!needed) {
      stopClicks?.();
      stopClicks = null;
    } else if (!stopClicks) {
      stopClicks = watchOutsideClick((target) => {
        for (const popup of popups.values()) {
          if (!popup.pinned && popup.win.isVisible() && popup.handle !== target) popup.win.destroy();
        }
      });
    }
  };

  const copy = async (event) => {
    const popup = popups.get(event.sender);
    if (!popup?.translation) return;
    const text = labels();
    let label = text.copied;
    try {
      await clipboard.writeText(popup.translation);
    } catch {
      label = text.copyFailed;
    }
    if (!popup.win.isDestroyed()) event.sender.send('selection-translation:copied', label);
  };

  const syncTheme = () => {
    for (const { win } of popups.values()) win.setTitleBarOverlay(titleBarOverlay());
  };

  const pin = (event) => {
    const popup = popups.get(event.sender);
    if (!popup) return;
    clearTimeout(popup.raiseTimer);
    popup.pinned = !popup.pinned;
    popup.win.setAlwaysOnTop(popup.pinned, TOPMOST_LEVEL);
    syncClicks();
    event.sender.send(PIN_CHANGED, popup.pinned);
  };

  const present = (popup) => {
    clearTimeout(popup.raiseTimer);
    // Raise above the PDF without taking focus away from its text selection.
    if (!popup.win.isVisible()) popup.win.showInactive();
    syncClicks();
    popup.win.setAlwaysOnTop(true, TOPMOST_LEVEL);
    popup.raiseTimer = setTimeout(() => {
      if (popup.win.isDestroyed() || popup.pinned) return;
      popup.win.setAlwaysOnTop(false);
      popup.win.moveTop();
    }, 500);
  };

  async function trigger(readCopiedText) {
    if (stopped || [...popups.values()].some(({ win }) => win.isFocused())) return;
    if (pending) {
      if (latest?.win.isVisible()) present(latest);
      return;
    }
    const token = pending = {};
    const text = labels();
    let popup;
    try {
      // Let the foreground app finish Ctrl+C before taking focus with the translation window.
      const copied = await readCopiedText().catch(() => '');
      if (stopped || copied === null) return;
      const selection = copied.trim();
      for (const old of popups.values()) {
        if (!old.pinned) old.win.destroy();
      }
      const pinned = [...popups.values()].map(({ win }) => win.getBounds());
      const bounds = popupBounds(screen, pinned, sizeFile);
      const win = new BrowserWindow({
        ...bounds, resizable: true,
        show: false, title: text.title, icon, skipTaskbar: true, autoHideMenuBar: true,
        minimizable: false, maximizable: false,
        titleBarStyle: 'hidden',
        titleBarOverlay: titleBarOverlay(),
        webPreferences: { sandbox: true, contextIsolation: true, preload: join(__dirname, 'selection-translation-preload.cjs') },
      });
      // Windows rounds the frame outward at fractional display scaling.
      win.setSize(bounds.width, bounds.height);
      const [width, height] = win.getSize();
      if (width !== bounds.width || height !== bounds.height) {
        win.setSize(Math.max(bounds.minWidth, 2*bounds.width-width),
          Math.max(bounds.minHeight, 2*bounds.height-height));
      }
      const contents = win.webContents;
      popup = { win, handle: Number(win.getNativeWindowHandle().readBigUInt64LE()), pinned: false, translation: '', raiseTimer: null };
      latest = popup;
      popups.set(contents, popup);
      win.setMenu(null);
      // 'resized' fires after a native resize gesture, not during popup placement.
      win.on('resized', () => {
        try {
          const [width, height] = win.getSize();
          saveSettingsSize(sizeFile, {width, height});
        }
        catch (error) { console.warn('Translation window size:', error); }
      });
      win.on('closed', () => {
        clearTimeout(popup.raiseTimer);
        popups.delete(contents);
        if (pending === token) pending = null;
        syncClicks();
        if (latest === popup) latest = null;
      });
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      win.webContents.on('will-navigate', (event) => event.preventDefault());
      await win.loadFile(join(__dirname, 'selection-translation.html'));
      if (win.isDestroyed()) return;

      const display = (message, kind) => contents.send(VIEW, {
        title: text.title, kind, message, copy: text.copy, pin: text.pin, unpin: text.unpin,
      });
      const invalid = !selection ? text.empty : selection.length > MAX_SELECTION_LENGTH ? text.tooLong : null;
      display(invalid ?? text.loading, invalid ? 'error' : 'loading');
      present(popup);
      if (invalid) {
        core.send({ type: 'companion:selection-translation-status', status: selection ? 'too_long' : 'empty' });
        return;
      }
      const result = await core.translateSelection(selection);
      if (win.isDestroyed()) return;
      if (result.text) {
        popup.translation = result.text;
        display(popup.translation, 'result');
      } else {
        display(text.errors[result.error] ?? text.errors.failed, 'error');
      }
    } catch (error) {
      if (popup && !popup.win.isDestroyed()) popup.win.destroy();
      console.warn('Selection translation popup:', error?.code ?? error?.name);
    } finally {
      if (pending === token) pending = null;
    }
  }

  const stopWatching = watchDoubleCopy(clipboard, (readCopiedText) => {
    void trigger(readCopiedText);
  });
  ipcMain.on(COPY, copy);
  ipcMain.on(PIN, pin);
  nativeTheme.on('updated', syncTheme);
  return () => {
    stopped = true;
    syncClicks();
    stopWatching();
    ipcMain.off(COPY, copy);
    ipcMain.off(PIN, pin);
    nativeTheme.off('updated', syncTheme);
    for (const popup of popups.values()) popup.win.destroy();
  };
}

module.exports = { startSelectionTranslation };
