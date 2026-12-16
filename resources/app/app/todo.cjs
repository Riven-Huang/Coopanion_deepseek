const {BrowserWindow,ipcMain,screen} = require('electron');
const {readFileSync,rmSync}=require('node:fs');
const {saveSettingsSize}=require('./settings-size.cjs');
const {join} = require('node:path');
const {validDate,createStore,parseTask} = require('./todo-data.cjs');

function startTodo(root) {
  let store, busy=false, pinned=false;
  const win = new BrowserWindow({
    width:326,height:380,frame:false,show:false,transparent:true,
    resizable:false,movable:false,minimizable:false,skipTaskbar:true,alwaysOnTop:false,
    webPreferences:{preload:join(__dirname,'todo-preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false}
  });
  const file=join(root,'todo-size.json');
  const validSize=s=>Number.isInteger(s?.width) && Number.isInteger(s?.height);
  let height=230, manual=null, saveTimer;
  try {
    const saved=JSON.parse(readFileSync(file,'utf8'));
    if(validSize(saved)) manual=saved;
  } catch { /* No saved size: fit the list. */ }
  function save(){
    clearTimeout(saveTimer);
    saveTimer=null;
    try {
      if(manual) saveSettingsSize(file,manual);
      else rmSync(file,{force:true});
    } catch(error) { console.warn('Todo window size:',error); }
  }
  function position() {
    const area=screen.getPrimaryDisplay().workArea;
    const width=height===60 ? 174 : Math.min(area.width-16,Math.max(280,manual?.width??326));
    const h=height===60 ? 60 : Math.min(area.height-16,manual?Math.max(234,manual.height):height);
    win.setBounds({x:area.x+area.width-width-8,y:area.y+8,width,height:h});
  }
  screen.on('display-metrics-changed',position);
  screen.on('display-added',position);
  screen.on('display-removed',position);
  win.on('closed',()=>{
    for(const event of ['display-metrics-changed','display-added','display-removed']) screen.off(event,position);
    if(saveTimer) save();
    ipcMain.removeHandler('todo:request');
  });
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('will-navigate',e=>e.preventDefault());
  ipcMain.handle('todo:request',async(e,action,data)=>{
    if(e.sender!==win.webContents || e.senderFrame!==win.webContents.mainFrame) throw Error('Invalid sender');
    if(action==='pin'){
      pinned=!pinned;
      win.setAlwaysOnTop(pinned,'screen-saver');
      if(!pinned) alignWithDesktop?.(true);
      return pinned;
    }
    if(action==='manualSize'){
      if(height===60 || (data!==null && !validSize(data))) return;
      manual=data;
      position();
      if(manual){
        const {width,height}=win.getBounds();
        manual={width,height};
      }
      clearTimeout(saveTimer);
      saveTimer=setTimeout(save,180);
      return;
    }
    if(action==='size') {
      if(Number.isInteger(data)) {
        height=data===60 ? 60 : Math.min(630,Math.max(156,data));
        position();
      }
      return;
    }
    store ??= createStore(root);
    if(action!=='add') return {items:store(action,data)};
    const {text,day}=data;
    if(busy || typeof text!=='string' || !text.trim() || text.length>500 || (day!==null && !validDate(day))) throw Error('Invalid entry');
    busy=true;
    try {
      const task=await parseTask(root,text.trim());
      task.due ??= day;
      return {items:store('add',task),source:task.source};
    } finally { busy=false; }
  });
  position();
  let alignWithDesktop;
  if(process.platform==='win32'){
    try{
      const user32=require('koffi').load('user32.dll');
      const setPos=user32.func('SetWindowPos','int',['uintptr_t','uintptr_t','int','int','int','int','uint32_t']);
      const shell=user32.func('GetShellWindow','uintptr_t',[]);
      const getWindow=user32.func('GetWindow','uintptr_t',['uintptr_t','uint32_t']);
      const foreground=user32.func('GetForegroundWindow','uintptr_t',[]);
      const style=user32.func('GetWindowLongW','int',['uintptr_t','int']);
      const hwnd=Number(win.getNativeWindowHandle().readBigUInt64LE());
      // Show Desktop raises Explorer above ordinary windows. Stay immediately
      // above Explorer in both directions without taking focus or becoming topmost.
      alignWithDesktop=(force=false)=>{
        if(pinned || !win.isVisible() || (force!==true && foreground()===hwnd)) return;
        const desktop=shell();
        if(!desktop) return;
        const previous=getWindow(desktop,3); // GW_HWNDPREV
        if(previous===hwnd) return;
        const after=previous && !(style(previous,-20)&8) ? previous : 0;
        setPos(hwnd,after,0,0,0,0,0x213); // no move, resize, activation or owner reordering
      };
      const timer=setInterval(alignWithDesktop,200);
      win.on('closed',()=>clearInterval(timer));
      win.on('show',alignWithDesktop);
      win.on('blur',alignWithDesktop);
    }catch(error){console.warn('Todo window position:',error)}
  }
  win.once('ready-to-show',()=>win.showInactive());
  win.loadFile(join(__dirname,'todo.html'));
  return win;
}
module.exports={startTodo};
