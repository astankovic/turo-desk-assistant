export type LLMProvider = 'openrouter' | 'openai' | 'anthropic' | 'xai' | 'gemini';

export interface ProviderPreset {
  id: LLMProvider;
  label: string;
  defaultModel: string;
  models: { id: string; label: string }[];
  apiKeyPlaceholder: string;
  docsUrl: string;
}

export const LLM_PROVIDER_PRESETS: Record<LLMProvider, ProviderPreset> = {
  openrouter: {
    id: 'openrouter',
    label: 'OpenRouter (Recommended)',
    defaultModel: 'google/gemini-2.5-flash',
    models: [
      { id: 'google/gemini-2.5-flash', label: 'Gemini 2.5 Flash (Fast & accurate OCR)' },
      { id: 'google/gemini-2.5-pro', label: 'Gemini 2.5 Pro (Highest accuracy)' },
      { id: 'anthropic/claude-sonnet-4', label: 'Claude Sonnet 4' },
      { id: 'openai/gpt-4o', label: 'GPT-4o' },
      { id: 'openai/gpt-4.1-mini', label: 'GPT-4.1 Mini' },
    ],
    apiKeyPlaceholder: 'sk-or-v1-...',
    docsUrl: 'https://openrouter.ai/keys',
  },
  openai: {
    id: 'openai',
    label: 'OpenAI',
    defaultModel: 'gpt-4o',
    models: [
      { id: 'gpt-4o', label: 'GPT-4o' },
      { id: 'gpt-4.1', label: 'GPT-4.1' },
      { id: 'gpt-4.1-mini', label: 'GPT-4.1 Mini' },
    ],
    apiKeyPlaceholder: 'sk-...',
    docsUrl: 'https://platform.openai.com/api-keys',
  },
  anthropic: {
    id: 'anthropic',
    label: 'Anthropic (Claude)',
    defaultModel: 'claude-sonnet-4-20250514',
    models: [
      { id: 'claude-sonnet-4-20250514', label: 'Claude Sonnet 4' },
      { id: 'claude-3-5-sonnet-20241022', label: 'Claude 3.5 Sonnet' },
    ],
    apiKeyPlaceholder: 'sk-ant-...',
    docsUrl: 'https://console.anthropic.com/',
  },
  xai: {
    id: 'xai',
    label: 'xAI (Grok)',
    defaultModel: 'grok-2-vision-1212',
    models: [
      { id: 'grok-2-vision-1212', label: 'Grok 2 Vision' },
      { id: 'grok-4-1-fast-non-reasoning', label: 'Grok 4.1 Fast' },
    ],
    apiKeyPlaceholder: 'xai-...',
    docsUrl: 'https://console.x.ai/',
  },
  gemini: {
    id: 'gemini',
    label: 'Google Gemini (Direct)',
    defaultModel: 'gemini-2.5-flash',
    models: [
      { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
      { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
    ],
    apiKeyPlaceholder: 'AIza...',
    docsUrl: 'https://aistudio.google.com/apikey',
  },
};

export interface AppSettings {
  llmProvider: LLMProvider;
  llmModel: string;
  apiKeys: Record<LLMProvider, string>;
  customPrompt: string;
  scanPort: number;
  preferredInterface: string;
  autoProcessOnScan: boolean;
  updateRepo: string;
  updateGithubToken: string;
  autoCheckUpdates: boolean;
}

export type UpdateStateStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'up_to_date'
  | 'downloading'
  | 'downloaded'
  | 'installing'
  | 'error';

export interface UpdateAssetInfo {
  name: string;
  url: string;
  size: number;
  kind: 'zip' | 'dmg';
}

export type FeedbackKind = 'bug' | 'feature';

export interface DiagnosticsSummary {
  appVersion: string;
  electronVersion: string;
  osPlatform: string;
  osRelease: string;
  arch: string;
  isPackaged: boolean;
  llmProvider: string;
  llmModel: string;
  counts: {
    receipts: number;
    tolls: number;
    cars: number;
    trips: number;
  };
  recentLogs: string;
}

export interface FeedbackSubmission {
  kind: FeedbackKind;
  title: string;
  description: string;
  steps?: string;
  includeDiagnostics: boolean;
}

export interface UpdateStatus {
  status: UpdateStateStatus;
  currentVersion: string;
  arch: string;
  isPackaged: boolean;
  repo: string;
  latestVersion?: string;
  releaseName?: string;
  releaseNotes?: string;
  releaseUrl?: string;
  publishedAt?: string;
  asset?: UpdateAssetInfo;
  progressPercent?: number;
  downloadedBytes?: number;
  totalBytes?: number;
  downloadedPath?: string;
  canInPlaceInstall?: boolean;
  error?: string;
  checkedAt?: string;
}

export type ReceiptStatus = 'pending' | 'processing' | 'extracted' | 'saved' | 'error';
export type DocumentType = 'toll_invoice' | 'toll_receipt' | 'parking_ticket' | 'other';

export interface ExtractedTollRow {
  rowKey?: string;
  post_date: string;
  agency: string;
  plaza: string;
  lane: string;
  axle_count: number | null;
  transaction_date: string;
  transaction_time: string;
  amount: number;
  transponder: string;
  fingerprint?: string;
  is_duplicate?: boolean;
}

export interface ExtractedReceiptPayload {
  document_type: DocumentType;
  issuer: string;
  invoice_number: string;
  account_number: string;
  license_plate: string;
  state: string;
  invoice_date: string;
  due_date: string;
  previous_amount_due: number | null;
  total_amount: number | null;
  page_number: number | null;
  total_pages: number | null;
  transactions: ExtractedTollRow[];
}

export interface Receipt {
  id: number;
  batch_id: string | null;
  source: 'phone_scan' | 'desktop_upload';
  document_type: DocumentType;
  file_name: string;
  image_path: string;
  original_image_path: string | null;
  status: ReceiptStatus;
  issuer: string | null;
  invoice_number: string | null;
  account_number: string | null;
  license_plate: string | null;
  state: string | null;
  invoice_date: string | null;
  due_date: string | null;
  previous_amount_due: number | null;
  total_amount: number | null;
  page_number: number | null;
  total_pages: number | null;
  extracted_json: string | null;
  llm_provider: string | null;
  llm_model: string | null;
  error_message: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  toll_count?: number;
  toll_sum?: number;
}

export interface Car {
  id: number;
  name: string;
  make: string;
  model: string;
  year: number | null;
  license_plate: string;
  state: string;
  transponders: string[];
  notes: string;
  created_at: string;
  updated_at: string;
  toll_count?: number;
  toll_total?: number;
  trip_count?: number;
}

export interface CarInput {
  name: string;
  make?: string;
  model?: string;
  year?: number | null;
  license_plate: string;
  state?: string;
  transponders?: string[];
  notes?: string;
}

export type ReimbursementStatus = 'none' | 'pending' | 'requested' | 'reimbursed';

export interface Trip {
  id: number;
  turo_trip_id: string;
  car_id: number | null;
  car_name: string;
  license_plate: string;
  guest_name: string;
  start_date: string;
  end_date: string;
  status: string;
  source: 'turo_html' | 'manual' | 'import';
  reimbursement_status: ReimbursementStatus;
  notes: string;
  created_at: string;
  updated_at: string;
  toll_count?: number;
  toll_total?: number;
}

export interface TripInput {
  turo_trip_id?: string;
  car_id?: number | null;
  car_name: string;
  license_plate: string;
  guest_name: string;
  start_date: string;
  end_date: string;
  status?: string;
  source?: Trip['source'];
  reimbursement_status?: ReimbursementStatus;
  notes?: string;
}

export interface Toll {
  id: number;
  receipt_id: number | null;
  car_id: number | null;
  trip_id: number | null;
  transaction_number: string;
  fingerprint: string;
  post_date: string;
  transaction_date: string;
  transaction_time: string;
  agency: string;
  plaza: string;
  lane: string;
  axle_count: number | null;
  transponder: string;
  license_plate: string;
  invoice_number: string;
  amount: number;
  source: 'receipt_scan' | 'csv_import' | 'manual';
  notes: string;
  created_at: string;
  car_name?: string | null;
  guest_name?: string | null;
  turo_trip_id?: string | null;
  trip_dates?: string | null;
}

export interface TollFilter {
  search?: string;
  carId?: number | null;
  tripId?: number | null;
  mapped?: 'all' | 'mapped' | 'unmapped';
  dateFrom?: string;
  dateTo?: string;
  receiptId?: number;
}

export interface DashboardStats {
  totalReceipts: number;
  pendingReceipts: number;
  extractedReceipts: number;
  savedReceipts: number;
  totalTolls: number;
  totalTollAmount: number;
  mappedTollAmount: number;
  unmappedTollAmount: number;
  mappedTollCount: number;
  unmappedTollCount: number;
  carCount: number;
  tripCount: number;
  pendingReimbursementTrips: number;
  pendingReimbursementAmount: number;
  recentReceipts: Receipt[];
}

export interface NetworkAddress {
  name: string;
  address: string;
  recommended: boolean;
}

export interface ScanServerStatus {
  running: boolean;
  protocol: 'https' | 'http';
  httpsAvailable: boolean;
  port: number;
  host: string;
  url: string;
  qrDataUrl: string;
  setupUrl: string;
  setupQrDataUrl: string;
  token: string;
  addresses: NetworkAddress[];
  receivedCount: number;
}

export interface ProcessReceiptResult {
  receipt: Receipt;
  extracted: ExtractedReceiptPayload;
  duplicateCount: number;
  calculatedSum: number;
}

export interface CommitReceiptResult {
  receipt: Receipt;
  savedCount: number;
  skippedDuplicates: number;
  mappedToCar: number;
  mappedToTrip: number;
}

export interface ImportResult {
  imported: number;
  skipped: number;
  message: string;
}

export interface TuroPagePayload {
  url: string;
  html: string;
  text: string;
}

export interface TuroSyncPreview {
  trips: TripInput[];
  cars: CarInput[];
}

export interface TuroSyncResult {
  tripsFound: number;
  tripsImported: number;
  tripsSkipped: number;
  carsFound: number;
  carsCreated: number;
  mappedCar: number;
  mappedTrip: number;
  message: string;
}

export interface TuroDocsAPI {
  // Dashboard
  getDashboardStats: () => Promise<DashboardStats>;

  // Scan server
  getScanServerStatus: () => Promise<ScanServerStatus>;
  startScanServer: (opts?: { host?: string; port?: number; useHttps?: boolean }) => Promise<ScanServerStatus>;
  stopScanServer: () => Promise<void>;
  rotateScanToken: () => Promise<ScanServerStatus>;
  onReceiptScanned: (callback: (receipt: Receipt) => void) => () => void;

  // Receipts
  listReceipts: (status?: ReceiptStatus | 'all') => Promise<Receipt[]>;
  getReceipt: (id: number) => Promise<Receipt | null>;
  getReceiptImageDataUrl: (id: number, variant?: 'cropped' | 'original') => Promise<string | null>;
  uploadReceiptFiles: () => Promise<Receipt[]>;
  importReceiptDataUrl: (input: {
    dataUrl: string;
    fileName: string;
    source?: 'phone_scan' | 'desktop_upload';
  }) => Promise<Receipt>;
  processReceiptWithLLM: (id: number) => Promise<ProcessReceiptResult>;
  saveReceiptDraft: (id: number, payload: ExtractedReceiptPayload, notes?: string) => Promise<Receipt>;
  commitReceiptTolls: (
    id: number,
    payload: ExtractedReceiptPayload,
    options?: { skipDuplicates?: boolean; notes?: string }
  ) => Promise<CommitReceiptResult>;
  deleteReceipt: (id: number, deleteTolls?: boolean) => Promise<boolean>;
  replaceReceiptImage: (id: number, croppedDataUrl: string) => Promise<Receipt>;

  // Tolls
  listTolls: (filter?: TollFilter) => Promise<Toll[]>;
  updateToll: (
    id: number,
    updates: Partial<Pick<Toll, 'car_id' | 'trip_id' | 'amount' | 'plaza' | 'agency' | 'transaction_date' | 'transaction_time' | 'license_plate' | 'notes'>>
  ) => Promise<Toll | null>;
  deleteToll: (id: number) => Promise<boolean>;
  importTollsCsv: () => Promise<ImportResult>;
  remapAllTolls: () => Promise<{ total: number; mappedCar: number; mappedTrip: number }>;

  // Cars
  listCars: () => Promise<Car[]>;
  createCar: (input: CarInput) => Promise<Car>;
  updateCar: (id: number, input: Partial<CarInput>) => Promise<Car | null>;
  deleteCar: (id: number) => Promise<boolean>;
  importTranspondersCsv: () => Promise<ImportResult>;

  // Trips
  listTrips: () => Promise<Trip[]>;
  createTrip: (input: TripInput) => Promise<Trip>;
  updateTrip: (id: number, input: Partial<TripInput>) => Promise<Trip | null>;
  deleteTrip: (id: number) => Promise<boolean>;
  importTuroHtml: () => Promise<ImportResult>;
  getTripTolls: (tripId: number) => Promise<Toll[]>;

  // Embedded Turo Browser Sync
  previewTuroPage: (payload: TuroPagePayload) => Promise<TuroSyncPreview>;
  syncTuroPage: (payload: TuroPagePayload) => Promise<TuroSyncResult>;
  clearTuroSession: () => Promise<void>;

  // Exports
  exportTripPdf: (tripId: number, includeReceipts: boolean) => Promise<{ saved: boolean; path?: string }>;
  exportTollsCsv: (filter?: TollFilter) => Promise<{ saved: boolean; path?: string }>;
  exportAllJson: () => Promise<{ saved: boolean; path?: string }>;

  // Settings & System
  getSettings: () => Promise<AppSettings>;
  saveSettings: (settings: Partial<AppSettings>) => Promise<AppSettings>;
  getAppPaths: () => Promise<{ dbPath: string; scansDir: string }>;
  openDataFolder: () => Promise<void>;

  // Remote Updates (GitHub Releases)
  getUpdateStatus: () => Promise<UpdateStatus>;
  checkForUpdates: () => Promise<UpdateStatus>;
  downloadUpdate: () => Promise<UpdateStatus>;
  installUpdate: () => Promise<{ ok: boolean; mode: 'in_place' | 'opened_dmg' | 'revealed'; message: string }>;
  openReleasePage: () => Promise<void>;
  onUpdateStatus: (callback: (status: UpdateStatus) => void) => () => void;

  // Bug Report & Feature Request
  getDiagnostics: () => Promise<DiagnosticsSummary>;
  openFeedbackIssue: (submission: FeedbackSubmission) => Promise<{ url: string }>;
  formatFeedbackReport: (submission: FeedbackSubmission) => Promise<string>;
  onOpenFeedback: (callback: () => void) => () => void;
}
