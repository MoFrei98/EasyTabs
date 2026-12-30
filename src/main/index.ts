import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, net, protocol } from 'electron';
import { join, normalize, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { DiscardChoice, MenuCommand } from '../shared/ipc';
import { FileStore } from './files';
import { buildMenu } from './menu';

const RENDERER_ROOT = join(__dirname, '../renderer');
const GUITAR_PRO = ['gp', 'gpx', 'gp5', 'gp4', 'gp3'];
const TUX_GUITAR = ['tg'];

const files = new FileStore();
let mainWindow: BrowserWindow | null = null;
let documentDirty = false;

// alphaTab lädt Schrift, SoundFont und Worker per fetch. Das geht nicht über file://,
// deshalb liefert die App ihre eigenen Dateien über ein eigenes Protokoll aus.
protocol.registerSchemesAsPrivileged([
    { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }
]);

function serveRenderer(): void {
    protocol.handle('app', request => {
        const path = decodeURIComponent(new URL(request.url).pathname);
        const file = normalize(join(RENDERER_ROOT, path === '/' ? 'index.html' : path));
        if (!file.startsWith(RENDERER_ROOT + sep)) {
            return new Response('Nicht gefunden', { status: 404 });
        }
        return net.fetch(pathToFileURL(file).toString());
    });
}

function send(command: MenuCommand): void {
    mainWindow?.webContents.send('menu:command', command);
}

async function askToDiscard(window: BrowserWindow): Promise<DiscardChoice> {
    const { response } = await dialog.showMessageBox(window, {
        type: 'question',
        message: 'Änderungen speichern?',
        detail: 'Der Tab hat Änderungen, die noch nicht gespeichert sind.',
        buttons: ['Speichern', 'Nicht speichern', 'Abbrechen'],
        defaultId: 0,
        cancelId: 2,
        noLink: true
    });
    return (['save', 'discard', 'cancel'] as const)[response] ?? 'cancel';
}

function createWindow(): void {
    const window = new BrowserWindow({
        width: 1440,
        height: 900,
        minWidth: 1000,
        minHeight: 560,
        show: false,
        title: 'EasyTabs',
        backgroundColor: '#2c170d',
        webPreferences: {
            preload: join(__dirname, '../preload/index.js'),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true
        }
    });
    mainWindow = window;
    window.once('ready-to-show', () => window.show());
    window.on('page-title-updated', event => event.preventDefault());
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', event => event.preventDefault());

    window.on('close', event => {
        if (!documentDirty) {
            return;
        }
        event.preventDefault();
        void askToDiscard(window).then(choice => {
            if (choice === 'save') {
                send('save-and-close');
            } else if (choice === 'discard') {
                documentDirty = false;
                window.close();
            }
        });
    });
    window.on('closed', () => {
        mainWindow = null;
        documentDirty = false;
    });

    const devServer = process.env['ELECTRON_RENDERER_URL'];
    void window.loadURL(!app.isPackaged && devServer ? devServer : 'app://easytabs/');
}

function registerIpc(): void {
    ipcMain.handle('file:open', async () => {
        if (!mainWindow) {
            return null;
        }
        const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
            title: 'Tab öffnen',
            properties: ['openFile'],
            filters: [
                { name: 'Tabs', extensions: [...GUITAR_PRO, ...TUX_GUITAR] },
                { name: 'Guitar Pro', extensions: GUITAR_PRO },
                { name: 'TuxGuitar', extensions: TUX_GUITAR },
                { name: 'Alle Dateien', extensions: ['*'] }
            ]
        });
        return canceled || !filePaths[0] ? null : files.open(filePaths[0]);
    });

    ipcMain.handle('file:save', (_event, path: string, bytes: Uint8Array) => files.save(path, bytes));

    ipcMain.handle('file:save-as', async (_event, suggestedName: string, bytes: Uint8Array) => {
        if (!mainWindow) {
            return null;
        }
        const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
            title: 'Tab speichern',
            defaultPath: suggestedName,
            filters: [{ name: 'Guitar Pro 7/8', extensions: ['gp'] }]
        });
        return canceled || !filePath ? null : files.save(files.allow(filePath), bytes);
    });

    ipcMain.handle('document:confirm-discard', () => (mainWindow ? askToDiscard(mainWindow) : 'cancel'));

    ipcMain.on('document:state', (_event, state: { title: string; dirty: boolean }) => {
        documentDirty = state.dirty;
        mainWindow?.setTitle(`${state.dirty ? '• ' : ''}${state.title} – EasyTabs`);
    });

    ipcMain.on('window:close', () => mainWindow?.close());
}

void app.whenReady().then(() => {
    // Fensterrahmen und Menü passen damit zur dunklen Oberfläche.
    nativeTheme.themeSource = 'dark';
    serveRenderer();
    registerIpc();
    Menu.setApplicationMenu(buildMenu(send));
    createWindow();
});

app.on('window-all-closed', () => app.quit());
