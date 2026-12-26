import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, session, shell } from 'electron';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import type {
  AppSettings,
  CarInput,
  ExtractedReceiptPayload,
  FeedbackSubmission,
  ReceiptStatus,
  Toll,
  TollFilter,
  TripInput,
  TuroPagePayload,
} from '../shared/types';
import { closeDatabase, getDBContext, initDatabase } from './db/index';
import { getDashboardStats } from './services/dashboard';
import {
  createCar,
  deleteCar,
  importTranspondersFromCsv,
  listCars,
  updateCar,
} from './services/cars';
import {
  createTrip,
  deleteTrip,
  getTripById,
  importTripsFromTuroHtml,
  listTrips,
  previewTuroPage,
  syncFromTuroPage,
  updateTrip,
} from './services/trips';
import { deleteToll, importTollsFromCsv, listTolls, updateToll } from './services/tolls';
import { remapAllTolls } from './services/mapper';
import {
  commitReceiptToTolls,
  createReceiptFromBuffer,
  deleteReceipt,
  getReceiptById,
  getReceiptImageDataUrl,
  listReceipts,
  replaceReceiptImage,
  saveReceiptExtraction,
} from './services/receipts';
import { getSettings, saveSettings } from './services/settings';
import {
  buildFullJsonBackup,
  buildTollsCsv,
  generateTripTollPdf,
} from './services/exporter';
import { processReceiptWithLLM } from './llm/extractor';
import { dataUrlToBuffer, LocalScanServer } from './scan-server/index';
import { readBakedUpdateRepo, RemoteUpdater } from './services/updater';
import {
  buildGitHubIssueUrl,
  collectDiagnostics,
  formatFeedbackMarkdown,
} from './services/feedback';

app.setName('Turo Docs');

let mainWindow: BrowserWindow | null = null;
const scanServer = new LocalScanServer();
let updater: RemoteUpdater | null = null;

const isDev = !app.isPackaged && Boolean(process.env.VITE_DEV_SERVER_URL || process.argv.includes('--dev') || !app.isPackaged);

function resolveDataDir(): string {
  if (app.isPackaged) {
    return join(app.getPath('userData'), 'turo-docs-data');
  }
  return resolve(process.cwd(), 'data');
}

function logEvent(level: string, message: string): void {
  const line = `[${new Date().toISOString()}] [${level}] ${message}`;
  console.error(line);
  try {
    appendFileSync(join(resolveDataDir(), 'app.log'), line + '\n');
  } catch {
    // ignore if data dir not ready
  }
}

process.on('uncaughtException', (err) => {
  logEvent('UNCAUGHT', err.stack || err.message);
});

process.on('unhandledRejection', (reason) => {
  logEvent('UNHANDLED_REJECTION', reason instanceof Error ? reason.stack || reason.message : String(reason));
});

async function createWindow(): Promise<void> {
  const iconPath = join(__dirname, 'icon.png');
  const appIcon = existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : undefined;
  if (process.platform === 'darwin' && app.dock && appIcon && !appIcon.isEmpty()) {
    app.dock.setIcon(appIcon);
  }

  mainWindow = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 1060,
    minHeight: 680,
    title: 'Turo Docs',
    icon: appIcon,
    backgroundColor: '#F5F6F8',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: { x: 14, y: 12 },
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webviewTag: true,
    },
  });

  // Try Vite dev server first in dev mode, fallback to built dist/index.html
  const devUrl = process.env.VITE_DEV_SERVER_URL || 'http://localhost:5189';
  const distIndex = resolve(__dirname, '../dist/index.html');

  if (isDev) {
    try {
      const check = await fetch(devUrl).catch(() => null);
      if (check && check.ok) {
        await mainWindow.loadURL(devUrl);
      } else {
        await mainWindow.loadFile(distIndex);
      }
    } catch {
      await mainWindow.loadFile(distIndex);
    }
  } else {
    await mainWindow.loadFile(distIndex);
  }

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    logEvent('RENDER_GONE', JSON.stringify(details));
  });

  mainWindow.webContents.on('console-message', (_event, level, message, line, sourceId) => {
    if (level >= 2) {
      logEvent(`RENDERER_L${level}`, `${message} (${sourceId}:${line})`);
    }
  });

  mainWindow.webContents.on('did-fail-load', (_event, code, desc, url) => {
    logEvent('DID_FAIL_LOAD', `${code} ${desc} ${url}`);
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpcHandlers(): void {
  // Dashboard
  ipcMain.handle('dashboard:stats', () => getDashboardStats());

  // Scan Server
  ipcMain.handle('scan:status', () => scanServer.getStatus());
  ipcMain.handle(
    'scan:start',
    async (_e, opts?: { host?: string; port?: number; useHttps?: boolean }) => {
      const settings = getSettings();
      return scanServer.start({
        host: opts?.host ?? settings.preferredInterface,
        port: opts?.port ?? settings.scanPort,
        useHttps: opts?.useHttps,
      });
    }
  );
  ipcMain.handle('scan:stop', () => scanServer.stop());
  ipcMain.handle('scan:rotate-token', () => scanServer.rotateToken());

  // Receipts
  ipcMain.handle('receipts:list', (_e, status?: ReceiptStatus | 'all') => listReceipts(status));
  ipcMain.handle('receipts:get', (_e, id: number) => getReceiptById(id));
  ipcMain.handle('receipts:image-data-url', (_e, id: number, variant?: 'cropped' | 'original') =>
    getReceiptImageDataUrl(id, variant)
  );
  ipcMain.handle('receipts:upload-dialog', async () => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      title: 'Import Receipt / Toll Invoice Images',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp'] }],
    });
    if (result.canceled || result.filePaths.length === 0) return [];
    const created = [];
    for (const fp of result.filePaths) {
      const buf = readFileSync(fp);
      const r = createReceiptFromBuffer({
        imageBuffer: buf,
        fileName: basename(fp),
        source: 'desktop_upload',
      });
      created.push(r);
    }
    return created;
  });
  ipcMain.handle(
    'receipts:import-data-url',
    (_e, input: { dataUrl: string; fileName: string; source?: 'phone_scan' | 'desktop_upload' }) => {
      const buf = dataUrlToBuffer(input.dataUrl);
      return createReceiptFromBuffer({
        imageBuffer: buf,
        fileName: input.fileName || `upload-${Date.now()}.jpg`,
        source: input.source || 'desktop_upload',
      });
    }
  );
  ipcMain.handle('receipts:process-llm', (_e, id: number) => processReceiptWithLLM(id));
  ipcMain.handle(
    'receipts:save-draft',
    (_e, id: number, payload: ExtractedReceiptPayload, notes?: string) =>
      saveReceiptExtraction(id, payload, { notes })
  );
  ipcMain.handle(
    'receipts:commit',
    (
      _e,
      id: number,
      payload: ExtractedReceiptPayload,
      options?: { skipDuplicates?: boolean; notes?: string }
    ) => commitReceiptToTolls(id, payload, options)
  );
  ipcMain.handle('receipts:delete', (_e, id: number, deleteTolls?: boolean) =>
    deleteReceipt(id, Boolean(deleteTolls))
  );
  ipcMain.handle('receipts:replace-image', (_e, id: number, croppedDataUrl: string) => {
    const buf = dataUrlToBuffer(croppedDataUrl);
    return replaceReceiptImage(id, buf);
  });

  // Tolls
  ipcMain.handle('tolls:list', (_e, filter?: TollFilter) => listTolls(filter));
  ipcMain.handle(
    'tolls:update',
    (
      _e,
      id: number,
      updates: Partial<
        Pick<
          Toll,
          | 'car_id'
          | 'trip_id'
          | 'amount'
          | 'plaza'
          | 'agency'
          | 'transaction_date'
          | 'transaction_time'
          | 'license_plate'
          | 'notes'
        >
      >
    ) => updateToll(id, updates)
  );
  ipcMain.handle('tolls:delete', (_e, id: number) => deleteToll(id));
  ipcMain.handle('tolls:import-csv-dialog', async () => {
    const res = await dialog.showOpenDialog(mainWindow!, {
      title: 'Import SunPass / E-Pass Toll CSV Files',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'CSV Files', extensions: ['csv'] }],
    });
    if (res.canceled || res.filePaths.length === 0) {
      return { imported: 0, skipped: 0, message: 'Cancelled' };
    }
    let imported = 0;
    let skipped = 0;
    for (const fp of res.filePaths) {
      const content = readFileSync(fp, 'utf-8');
      const r = importTollsFromCsv(content, basename(fp));
      imported += r.imported;
      skipped += r.skipped;
    }
    return {
      imported,
      skipped,
      message: `Imported ${imported} toll transactions from ${res.filePaths.length} file(s) (${skipped} duplicates skipped).`,
    };
  });
  ipcMain.handle('tolls:remap-all', () => remapAllTolls());

  // Cars
  ipcMain.handle('cars:list', () => listCars());
  ipcMain.handle('cars:create', (_e, input: CarInput) => createCar(input));
  ipcMain.handle('cars:update', (_e, id: number, input: Partial<CarInput>) =>
    updateCar(id, input)
  );
  ipcMain.handle('cars:delete', (_e, id: number) => deleteCar(id));
  ipcMain.handle('cars:import-transponders-csv', async () => {
    const res = await dialog.showOpenDialog(mainWindow!, {
      title: 'Import Transponder-to-Plate Mapping CSV',
      properties: ['openFile'],
      filters: [{ name: 'CSV Files', extensions: ['csv'] }],
    });
    if (res.canceled || res.filePaths.length === 0) {
      return { imported: 0, skipped: 0, message: 'Cancelled' };
    }
    const content = readFileSync(res.filePaths[0], 'utf-8');
    return importTranspondersFromCsv(content);
  });

  // Trips
  ipcMain.handle('trips:list', () => listTrips());
  ipcMain.handle('trips:create', (_e, input: TripInput) => createTrip(input));
  ipcMain.handle('trips:update', (_e, id: number, input: Partial<TripInput>) =>
    updateTrip(id, input)
  );
  ipcMain.handle('trips:delete', (_e, id: number) => deleteTrip(id));
  ipcMain.handle('trips:import-html-dialog', async () => {
    const res = await dialog.showOpenDialog(mainWindow!, {
      title: 'Import Turo Trip History HTML',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'HTML Files', extensions: ['html', 'htm'] }],
    });
    if (res.canceled || res.filePaths.length === 0) {
      return { imported: 0, skipped: 0, message: 'Cancelled' };
    }
    let imported = 0;
    let skipped = 0;
    for (const fp of res.filePaths) {
      const html = readFileSync(fp, 'utf-8');
      const r = importTripsFromTuroHtml(html);
      imported += r.imported;
      skipped += r.skipped;
    }
    return {
      imported,
      skipped,
      message: `Imported ${imported} trips (${skipped} already existed).`,
    };
  });
  ipcMain.handle('trips:get-tolls', (_e, tripId: number) => listTolls({ tripId }));

  // Embedded Turo Browser Sync
  ipcMain.handle('turo:preview-page', (_e, payload: TuroPagePayload) =>
    previewTuroPage(payload)
  );
  ipcMain.handle('turo:sync-page', (_e, payload: TuroPagePayload) =>
    syncFromTuroPage(payload)
  );
  ipcMain.handle('turo:clear-session', async () => {
    const turoSession = session.fromPartition('persist:turo');
    await turoSession.clearStorageData();
  });

  // Exports
  ipcMain.handle('export:trip-pdf', async (_e, tripId: number, includeReceipts: boolean) => {
    const trip = getTripById(tripId);
    if (!trip) throw new Error('Trip not found');
    const safePlate = (trip.license_plate || 'trip').replace(/[^A-Za-z0-9_-]/g, '');
    const defaultName = `Turo_Tolls_${safePlate}_${trip.turo_trip_id}_${trip.start_date}.pdf`;
    const saveRes = await dialog.showSaveDialog(mainWindow!, {
      title: 'Save Turo Toll Reimbursement PDF',
      defaultPath: defaultName,
      filters: [{ name: 'PDF Document', extensions: ['pdf'] }],
    });
    if (saveRes.canceled || !saveRes.filePath) return { saved: false };

    const pdfBytes = await generateTripTollPdf(tripId, includeReceipts);
    writeFileSync(saveRes.filePath, Buffer.from(pdfBytes));
    return { saved: true, path: saveRes.filePath };
  });

  ipcMain.handle('export:tolls-csv', async (_e, filter?: TollFilter) => {
    const saveRes = await dialog.showSaveDialog(mainWindow!, {
      title: 'Export Tolls CSV',
      defaultPath: `turo-tolls-${new Date().toISOString().slice(0, 10)}.csv`,
      filters: [{ name: 'CSV File', extensions: ['csv'] }],
    });
    if (saveRes.canceled || !saveRes.filePath) return { saved: false };
    writeFileSync(saveRes.filePath, buildTollsCsv(filter), 'utf-8');
    return { saved: true, path: saveRes.filePath };
  });

  ipcMain.handle('export:all-json', async () => {
    const saveRes = await dialog.showSaveDialog(mainWindow!, {
      title: 'Export Full JSON Backup',
      defaultPath: `turo-docs-backup-${new Date().toISOString().slice(0, 10)}.json`,
      filters: [{ name: 'JSON File', extensions: ['json'] }],
    });
    if (saveRes.canceled || !saveRes.filePath) return { saved: false };
    writeFileSync(saveRes.filePath, buildFullJsonBackup(), 'utf-8');
    return { saved: true, path: saveRes.filePath };
  });

  // Settings & System
  ipcMain.handle('settings:get', () => getSettings());
  ipcMain.handle('settings:save', (_e, updates: Partial<AppSettings>) => saveSettings(updates));
  ipcMain.handle('system:paths', () => {
    const { dbPath, scansDir } = getDBContext();
    return { dbPath, scansDir };
  });
  ipcMain.handle('system:open-data-folder', () => {
    const { scansDir } = getDBContext();
    shell.showItemInFolder(scansDir);
  });

  // Remote Updates (GitHub Releases)
  ipcMain.handle('updates:status', () => updater!.getStatus());
  ipcMain.handle('updates:check', () => updater!.checkForUpdates());
  ipcMain.handle('updates:download', () => updater!.downloadUpdate());
  ipcMain.handle('updates:install', () => updater!.installUpdate());
  ipcMain.handle('updates:open-release', () => updater!.openReleasePage());

  // Bug Report & Feature Request
  const getDiag = () =>
    collectDiagnostics({
      appVersion: app.getVersion(),
      isPackaged: app.isPackaged,
      dataDir: resolveDataDir(),
    });
  ipcMain.handle('feedback:diagnostics', () => getDiag());
  ipcMain.handle('feedback:format-report', (_e, submission: FeedbackSubmission) =>
    formatFeedbackMarkdown(submission, getDiag())
  );
  ipcMain.handle('feedback:open-issue', async (_e, submission: FeedbackSubmission) => {
    const url = buildGitHubIssueUrl(submission, getDiag());
    await shell.openExternal(url);
    return { url };
  });
}

function installApplicationMenu(): void {
  const isMac = process.platform === 'darwin';
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: 'Turo Docs',
            submenu: [
              { role: 'about' as const, label: 'About Turo Docs' },
              {
                label: 'Check for Updates...',
                click: () => {
                  void updater?.checkForUpdates();
                },
              },
              {
                label: 'Report Bug / Request Feature...',
                click: () => {
                  if (mainWindow && !mainWindow.isDestroyed()) {
                    mainWindow.webContents.send('app:open-feedback');
                  }
                },
              },
              { type: 'separator' as const },
              { role: 'services' as const },
              { type: 'separator' as const },
              { role: 'hide' as const, label: 'Hide Turo Docs' },
              { role: 'hideOthers' as const },
              { role: 'unhide' as const },
              { type: 'separator' as const },
              { role: 'quit' as const, label: 'Quit Turo Docs' },
            ],
          },
        ]
      : []),
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        ...(isMac ? [{ role: 'front' as const }] : [{ role: 'close' as const }]),
      ],
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'Report Bug / Request Feature...',
          click: () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.send('app:open-feedback');
            }
          },
        },
        {
          label: 'Check for Updates...',
          click: () => {
            void updater?.checkForUpdates();
          },
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.whenReady().then(async () => {
  await initDatabase({ dataDir: resolveDataDir() });

  updater = new RemoteUpdater({
    currentVersion: app.getVersion(),
    isPackaged: app.isPackaged,
    execPath: process.execPath,
    tempDir: app.getPath('temp'),
    defaultRepo: readBakedUpdateRepo(),
    quitApp: () => app.quit(),
    openPath: (p) => shell.openPath(p),
    showItemInFolder: (p) => shell.showItemInFolder(p),
    openExternal: (url) => shell.openExternal(url),
  });

  updater.onStatus((status) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('updates:status-changed', status);
    }
  });

  // Configure persistent browser partition for embedded Turo webview with clean Chrome UA
  const turoSession = session.fromPartition('persist:turo');
  turoSession.setUserAgent(
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
  );

  // Push newly scanned phone receipts immediately to the renderer (and auto-process if enabled)
  scanServer.setOnReceipt((receipt) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('scan:receipt-received', receipt);
    }
    const settings = getSettings();
    if (settings.autoProcessOnScan) {
      void processReceiptWithLLM(receipt.id)
        .then((res) => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('scan:receipt-received', res.receipt);
          }
        })
        .catch(() => {
          // Error is stored on receipt row
        });
    }
  });

  installApplicationMenu();
  registerIpcHandlers();
  await createWindow();

  // Check for remote updates shortly after launch if enabled & repo configured
  setTimeout(() => {
    const cfg = getSettings();
    const effective = updater?.getEffectiveConfig();
    if (cfg.autoCheckUpdates && effective?.repo) {
      void updater?.checkForUpdates();
    }
  }, 4000);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createWindow();
    }
  });
});

app.on('before-quit', async () => {
  await scanServer.stop();
  closeDatabase();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
