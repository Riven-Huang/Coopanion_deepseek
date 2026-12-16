const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('todo',(action,data)=>ipcRenderer.invoke('todo:request',action,data));
