import { contextBridge, ipcRenderer } from 'electron';
import type { EasyTabsBridge, MenuCommand } from '../shared/ipc';

const bridge: EasyTabsBridge = {
    openFile: () => ipcRenderer.invoke('file:open'),
    openRecent: path => ipcRenderer.invoke('recent:open', path),
    recentFiles: () => ipcRenderer.invoke('recent:list'),
    rememberFile: path => ipcRenderer.send('recent:add', path),
    clearRecentFiles: () => ipcRenderer.send('recent:clear'),
    saveFile: (path, bytes) => ipcRenderer.invoke('file:save', path, bytes),
    saveFileAs: (suggestedName, bytes) => ipcRenderer.invoke('file:save-as', suggestedName, bytes),
    confirmDiscard: () => ipcRenderer.invoke('document:confirm-discard'),
    setDocumentState: state => ipcRenderer.send('document:state', state),
    closeWindow: () => ipcRenderer.send('window:close'),
    onMenuCommand: listener => {
        ipcRenderer.on('menu:command', (_event, command: MenuCommand) => listener(command));
    },
    onOpenRecent: listener => {
        ipcRenderer.on('menu:open-recent', (_event, path: string) => listener(path));
    }
};

contextBridge.exposeInMainWorld('easyTabs', bridge);
