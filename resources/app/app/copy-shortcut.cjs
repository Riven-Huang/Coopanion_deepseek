const koffi = require('koffi');
const { setTimeout: delay } = require('node:timers/promises');

const DOUBLE_COPY_MS = 900;
const COPY_TIMEOUT_MS = 1250;
const REATTACH_MS = 60_000;
const WH_KEYBOARD_LL = 13;
const WM_KEYDOWN = 0x0100;
const WM_SYSKEYDOWN = 0x0104;
const VK_C = 0x43;
const CONTROL_KEYS = [0x11, 0xa2, 0xa3];
const OTHER_MODIFIERS = [0x10, 0x12, 0x5b, 0x5c]; // Shift, Alt, and both Windows keys.
const LLKHF_LOWER_IL_INJECTED = 0x02;
const LLKHF_UP = 0x80;
const GA_ROOTOWNER = 3;

function watchDoubleCopy(clipboard, onDoubleCopy) {
  const user32 = koffi.load('user32.dll');
  const kernel32 = koffi.load('kernel32.dll');
  const hookProc = koffi.proto('__stdcall', 'CopyHookProc', 'intptr_t', ['int', 'uintptr_t', 'void *']);
  const keyboardEvent = koffi.struct({
    vkCode: 'uint32_t', scanCode: 'uint32_t', flags: 'uint32_t', time: 'uint32_t', extraInfo: 'uintptr_t',
  });
  const install = user32.func('SetWindowsHookExW', 'void *', ['int', koffi.pointer(hookProc), 'void *', 'uint32_t']);
  const uninstall = user32.func('bool UnhookWindowsHookEx(void *hook)');
  const next = user32.func('intptr_t CallNextHookEx(void *hook, int code, uintptr_t message, void *data)');
  const getModule = kernel32.func('void *GetModuleHandleW(void *name)');
  const getKeyState = user32.func('int16_t GetAsyncKeyState(int key)');
  const getForeground = user32.func('uintptr_t GetForegroundWindow()');
  const getAncestor = user32.func('uintptr_t GetAncestor(uintptr_t window, uint32_t flags)');
  const getSequence = user32.func('uint32_t GetClipboardSequenceNumber()');
  const getClipboardOwner = user32.func('uintptr_t GetClipboardOwner()');
  const getWindowThread = user32.func('uint32_t GetWindowThreadProcessId(uintptr_t window, _Out_ uint32_t *pid)');
  const familyOf = (window) => window && (getAncestor(window, GA_ROOTOWNER) || window);
  const activeFamily = () => familyOf(getForeground());
  const pressed = (key) => (getKeyState(key) & 0x8000) !== 0;
  const processOf = (window) => {
    const pid = [0];
    if (window) getWindowThread(window, pid);
    return pid[0];
  };

  async function readCopiedText({ window, source, sequence: firstSequence }, secondSequence) {
    const rootPid = processOf(window);
    const started = performance.now();
    do {
      if (activeFamily() !== window) return null;
      const sequence = getSequence();
      // Accept only a fresh copy made by the source application, never a prior clipboard item.
      // Some apps leave the clipboard alone when the second copy has identical content.
      if (sequence !== firstSequence && (sequence !== secondSequence || performance.now() - started >= 160)) {
        const owner = getClipboardOwner();
        const ownerPid = processOf(owner);
        if (ownerPid && (ownerPid === source || ownerPid === rootPid)) {
          const text = await clipboard.readText();
          // The reader may still be publishing formats. Retry empty reads until it finishes.
          if (text.trim() && getSequence() === sequence && getClipboardOwner() === owner && activeFamily() === window) return text;
        }
      }
      await delay(25);
    } while (performance.now() - started < COPY_TIMEOUT_MS);
    return '';
  }

  let firstCopy = null;
  let cHeld = false;
  const callback = koffi.register((code, message, data) => {
    if (code === 0) {
      const { vkCode, flags, time } = koffi.decode(data, keyboardEvent);
      if (!(flags & LLKHF_LOWER_IL_INJECTED)) {
        if (vkCode === VK_C) {
          if (flags & LLKHF_UP) {
            cHeld = false;
          } else if (!cHeld) {
            cHeld = true;
            const foreground = CONTROL_KEYS.some(pressed) && !OTHER_MODIFIERS.some(pressed) ? getForeground() : 0;
            const window = familyOf(foreground);
            if (window && firstCopy?.window === window && ((time - firstCopy.time) >>> 0) <= DOUBLE_COPY_MS) {
              const copy = firstCopy;
              firstCopy = null;
              const secondSequence = getSequence();
              // The source still needs to receive Ctrl+C and write to the clipboard.
              setImmediate(() => onDoubleCopy(() => readCopiedText(copy, secondSequence)));
            } else {
              firstCopy = window ? { window, time, observedAt: performance.now(), source: processOf(foreground), sequence: getSequence() } : null;
            }
          }
        } else if ((message === WM_KEYDOWN || message === WM_SYSKEYDOWN) && !CONTROL_KEYS.includes(vkCode)) {
          firstCopy = null;
        }
      }
    }
    return next(null, code, message, data);
  }, koffi.pointer(hookProc));
  const moduleHandle = getModule(null);
  let hook = install(WH_KEYBOARD_LL, callback, moduleHandle, 0);
  if (!hook) {
    koffi.unregister(callback);
    throw new Error('Could not install the double-copy shortcut');
  }
  // Windows can silently remove a timed-out low-level hook.
  const heartbeat = setInterval(() => {
    if ((cHeld && pressed(VK_C)) || (firstCopy && performance.now() - firstCopy.observedAt < DOUBLE_COPY_MS)) return;
    const replacement = install(WH_KEYBOARD_LL, callback, moduleHandle, 0);
    if (!replacement) return;
    uninstall(hook);
    hook = replacement;
    cHeld = false;
    firstCopy = null;
  }, REATTACH_MS);
  heartbeat.unref();
  return () => {
    clearInterval(heartbeat);
    if (uninstall(hook)) koffi.unregister(callback);
  };
}

module.exports = { watchDoubleCopy };
