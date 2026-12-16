const koffi = require('koffi');
const user = koffi.load('user32.dll');
const kernel = koffi.load('kernel32.dll');
const proc = koffi.proto('__stdcall', 'TranslationMouseProc', 'intptr_t', ['int','uintptr_t','void *']);
const install = user.func('SetWindowsHookExW','void *',['int',koffi.pointer(proc),'void *','uint32_t']);
const uninstall = user.func('bool UnhookWindowsHookEx(void *hook)');
const next = user.func('intptr_t CallNextHookEx(void *hook, int code, uintptr_t message, void *data)');
const moduleHandle = kernel.func('void *GetModuleHandleW(void *name)');
const point = koffi.struct({ x:'int32_t', y:'int32_t' });
const atPoint = user.func('WindowFromPoint','uintptr_t',[point]);
const ancestor = user.func('uintptr_t GetAncestor(uintptr_t hwnd, uint32_t flags)');
const down = new Set([0x201,0x204,0x207,0x20b]); // left, right, middle, X

function watchOutsideClick(onClick) {
  let active = true;
  function dispatch(position) {
    // Both APIs use physical coordinates, including on mixed-DPI displays.
    const target = ancestor(atPoint(position), 2); // GA_ROOT includes the title bar
    setImmediate(() => { if (active) onClick(target); });
  }
  const callback = koffi.register((code, message, data) => {
    if (code === 0 && down.has(message)) dispatch(koffi.decode(data, point));
    return next(null,code,message,data);
  }, koffi.pointer(proc));
  const hook = install(14,callback,moduleHandle(null),0); // WH_MOUSE_LL
  if (!hook) {
    koffi.unregister(callback);
    const state = user.func('int16_t GetAsyncKeyState(int key)');
    const cursor = user.func('GetCursorPos','bool',[koffi.out(koffi.pointer(point))]);
    const buttons = () => [1,2,4,5,6].reduce((mask,k)=>mask | ((state(k)&0x8000) ? 1<<k : 0),0);
    let last = buttons();
    const timer = setInterval(()=>{
      const now = buttons(), pos = {};
      if ((now & ~last) && cursor(pos)) dispatch(pos);
      last = now;
    },16);
    return () => { active=false; clearInterval(timer); };
  }
  return () => {
    active = false;
    if (uninstall(hook)) koffi.unregister(callback);
  };
}
module.exports = { watchOutsideClick };
