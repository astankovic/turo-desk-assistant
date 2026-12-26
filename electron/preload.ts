import { contextBridge, ipcRenderer } from 'electron';
import type { FeedbackSubmission, Receipt, TuroDocsAPI, UpdateStatus } from '../shared/types';

const api: TuroDocsAPI = {
  // Dashboard
  getDashboardStats: () => ipcRenderer.invoke('dashboard:stats'),

  // Scan server
  getScanServerStatus: () => ipcRenderer.invoke('scan:status'),
  startScanServer: (opts) => ipcRenderer.invoke('scan:start', opts),
  stopScanServer: () => ipcRenderer.invoke('scan:stop'),
  rotateScanToken: () => ipcRenderer.invoke('scan:rotate-token'),
  onReceiptScanned: (callback: (receipt: Receipt) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, receipt: Receipt) => callback(receipt);
    ipcRenderer.on('scan:receipt-received', handler);
    return () => {
      ipcRenderer.removeListener('scan:receipt-received', handler);
    };
  },

  // Receipts
  listReceipts: (status) => ipcRenderer.invoke('receipts:list', status),
  getReceipt: (id) => ipcRenderer.invoke('receipts:get', id),
  getReceiptImageDataUrl: (id, variant) =>
    ipcRenderer.invoke('receipts:image-data-url', id, variant),
  uploadReceiptFiles: () => ipcRenderer.invoke('receipts:upload-dialog'),
  importReceiptDataUrl: (input) => ipcRenderer.invoke('receipts:import-data-url', input),
  processReceiptWithLLM: (id) => ipcRenderer.invoke('receipts:process-llm', id),
  saveReceiptDraft: (id, payload, notes) =>
    ipcRenderer.invoke('receipts:save-draft', id, payload, notes),
  commitReceiptTolls: (id, payload, options) =>
    ipcRenderer.invoke('receipts:commit', id, payload, options),
  deleteReceipt: (id, deleteTolls) => ipcRenderer.invoke('receipts:delete', id, deleteTolls),
  replaceReceiptImage: (id, croppedDataUrl) =>
    ipcRenderer.invoke('receipts:replace-image', id, croppedDataUrl),

  // Tolls
  listTolls: (filter) => ipcRenderer.invoke('tolls:list', filter),
  updateToll: (id, updates) => ipcRenderer.invoke('tolls:update', id, updates),
  deleteToll: (id) => ipcRenderer.invoke('tolls:delete', id),
  importTollsCsv: () => ipcRenderer.invoke('tolls:import-csv-dialog'),
  remapAllTolls: () => ipcRenderer.invoke('tolls:remap-all'),

  // Cars
  listCars: () => ipcRenderer.invoke('cars:list'),
  createCar: (input) => ipcRenderer.invoke('cars:create', input),
  updateCar: (id, input) => ipcRenderer.invoke('cars:update', id, input),
  deleteCar: (id) => ipcRenderer.invoke('cars:delete', id),
  importTranspondersCsv: () => ipcRenderer.invoke('cars:import-transponders-csv'),

  // Trips
  listTrips: () => ipcRenderer.invoke('trips:list'),
  createTrip: (input) => ipcRenderer.invoke('trips:create', input),
  updateTrip: (id, input) => ipcRenderer.invoke('trips:update', id, input),
  deleteTrip: (id) => ipcRenderer.invoke('trips:delete', id),
  importTuroHtml: () => ipcRenderer.invoke('trips:import-html-dialog'),
  getTripTolls: (tripId) => ipcRenderer.invoke('trips:get-tolls', tripId),

  // Embedded Turo Browser Sync
  previewTuroPage: (payload) => ipcRenderer.invoke('turo:preview-page', payload),
  syncTuroPage: (payload) => ipcRenderer.invoke('turo:sync-page', payload),
  clearTuroSession: () => ipcRenderer.invoke('turo:clear-session'),

  // Exports
  exportTripPdf: (tripId, includeReceipts) =>
    ipcRenderer.invoke('export:trip-pdf', tripId, includeReceipts),
  exportTollsCsv: (filter) => ipcRenderer.invoke('export:tolls-csv', filter),
  exportAllJson: () => ipcRenderer.invoke('export:all-json'),

  // Settings & System
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (settings) => ipcRenderer.invoke('settings:save', settings),
  getAppPaths: () => ipcRenderer.invoke('system:paths'),
  openDataFolder: () => ipcRenderer.invoke('system:open-data-folder'),

  // Remote Updates
  getUpdateStatus: () => ipcRenderer.invoke('updates:status'),
  checkForUpdates: () => ipcRenderer.invoke('updates:check'),
  downloadUpdate: () => ipcRenderer.invoke('updates:download'),
  installUpdate: () => ipcRenderer.invoke('updates:install'),
  openReleasePage: () => ipcRenderer.invoke('updates:open-release'),
  onUpdateStatus: (callback: (status: UpdateStatus) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, status: UpdateStatus) => callback(status);
    ipcRenderer.on('updates:status-changed', handler);
    return () => {
      ipcRenderer.removeListener('updates:status-changed', handler);
    };
  },

  // Bug Report & Feature Request
  getDiagnostics: () => ipcRenderer.invoke('feedback:diagnostics'),
  openFeedbackIssue: (submission: FeedbackSubmission) =>
    ipcRenderer.invoke('feedback:open-issue', submission),
  formatFeedbackReport: (submission: FeedbackSubmission) =>
    ipcRenderer.invoke('feedback:format-report', submission),
  onOpenFeedback: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on('app:open-feedback', handler);
    return () => {
      ipcRenderer.removeListener('app:open-feedback', handler);
    };
  },
};

contextBridge.exposeInMainWorld('turoDocs', api);
