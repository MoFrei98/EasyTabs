import { contextBridge, ipcRenderer } from 'electron';
import type { EasyTabsBridge, MenuCommand } from '../shared/ipc';

const bridge: EasyTabsBridge = {
    openFile: () => ipcRenderer.invoke('file:open'),
    saveFile: (path, bytes) => ipcRenderer.invoke('file:save', path, bytes),
    saveFileAs: (suggestedName, bytes) => ipcRenderer.invoke('file:save-as', suggestedName, bytes),
    confirmDiscard: () => ipcRenderer.invoke('document:confirm-discard'),
    setDocumentState: state => ipcRenderer.send('document:state', state),
    closeWindow: () => ipcRenderer.send('window:close'),
    onMenuCommand: listener => {
        ipcRenderer.on('menu:command', (_event, command: MenuCommand) => listener(command));
    }
};

contextBridge.exposeInMainWorld('easyTabs', bridge);
