import initSqlJs, { type Database, type SqlValue } from 'sql.js';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

export const SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS cars (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    make TEXT NOT NULL DEFAULT '',
    model TEXT NOT NULL DEFAULT '',
    year INTEGER,
    license_plate TEXT NOT NULL UNIQUE,
    state TEXT NOT NULL DEFAULT 'FL',
    transponders TEXT NOT NULL DEFAULT '[]',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS trips (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    turo_trip_id TEXT NOT NULL UNIQUE,
    car_id INTEGER REFERENCES cars(id) ON DELETE SET NULL,
    car_name TEXT NOT NULL DEFAULT '',
    license_plate TEXT NOT NULL DEFAULT '',
    guest_name TEXT NOT NULL DEFAULT '',
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'Completed',
    source TEXT NOT NULL DEFAULT 'manual' CHECK(source IN ('turo_html', 'manual', 'import')),
    reimbursement_status TEXT NOT NULL DEFAULT 'none' CHECK(reimbursement_status IN ('none', 'pending', 'requested', 'reimbursed')),
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS receipts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    batch_id TEXT,
    source TEXT NOT NULL DEFAULT 'phone_scan' CHECK(source IN ('phone_scan', 'desktop_upload')),
    document_type TEXT NOT NULL DEFAULT 'toll_invoice' CHECK(document_type IN ('toll_invoice', 'toll_receipt', 'parking_ticket', 'other')),
    file_name TEXT NOT NULL,
    image_path TEXT NOT NULL,
    original_image_path TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'processing', 'extracted', 'saved', 'error')),
    issuer TEXT,
    invoice_number TEXT,
    account_number TEXT,
    license_plate TEXT,
    state TEXT,
    invoice_date TEXT,
    due_date TEXT,
    previous_amount_due REAL,
    total_amount REAL,
    page_number INTEGER,
    total_pages INTEGER,
    extracted_json TEXT,
    llm_provider TEXT,
    llm_model TEXT,
    error_message TEXT,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS tolls (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    receipt_id INTEGER REFERENCES receipts(id) ON DELETE SET NULL,
    car_id INTEGER REFERENCES cars(id) ON DELETE SET NULL,
    trip_id INTEGER REFERENCES trips(id) ON DELETE SET NULL,
    transaction_number TEXT NOT NULL DEFAULT '',
    fingerprint TEXT NOT NULL UNIQUE,
    post_date TEXT NOT NULL DEFAULT '',
    transaction_date TEXT NOT NULL,
    transaction_time TEXT NOT NULL DEFAULT '',
    agency TEXT NOT NULL DEFAULT '',
    plaza TEXT NOT NULL DEFAULT '',
    lane TEXT NOT NULL DEFAULT '',
    axle_count INTEGER,
    transponder TEXT NOT NULL DEFAULT '',
    license_plate TEXT NOT NULL DEFAULT '',
    invoice_number TEXT NOT NULL DEFAULT '',
    amount REAL NOT NULL DEFAULT 0,
    source TEXT NOT NULL DEFAULT 'receipt_scan' CHECK(source IN ('receipt_scan', 'csv_import', 'manual')),
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_tolls_date ON tolls(transaction_date);
  CREATE INDEX IF NOT EXISTS idx_tolls_car ON tolls(car_id);
  CREATE INDEX IF NOT EXISTS idx_tolls_trip ON tolls(trip_id);
  CREATE INDEX IF NOT EXISTS idx_tolls_receipt ON tolls(receipt_id);
  CREATE INDEX IF NOT EXISTS idx_trips_dates ON trips(start_date, end_date);
  CREATE INDEX IF NOT EXISTS idx_trips_plate ON trips(license_plate);
`;

export interface DBContext {
  db: Database;
  dbPath: string;
  scansDir: string;
  inMemory: boolean;
}

let ctx: DBContext | null = null;

function findWasmFile(): string | undefined {
  const candidates = [
    join(__dirname, 'sql-wasm.wasm'),
    resolve(process.cwd(), 'dist-electron/sql-wasm.wasm'),
    resolve(process.cwd(), 'node_modules/sql.js/dist/sql-wasm.wasm'),
    resolve(process.cwd(), 'desktop/node_modules/sql.js/dist/sql-wasm.wasm'),
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return undefined;
}

export async function initDatabase(options: {
  dataDir?: string;
  inMemory?: boolean;
}): Promise<DBContext> {
  if (ctx) return ctx;

  const wasmPath = findWasmFile();
  const SQL = await initSqlJs(
    wasmPath
      ? {
          locateFile: () => wasmPath,
        }
      : undefined
  );

  const inMemory = Boolean(options.inMemory);
  const dataDir = options.dataDir || resolve(process.cwd(), 'data');
  const dbPath = inMemory ? ':memory:' : join(dataDir, 'turo-docs.sqlite');
  const scansDir = join(dataDir, 'scans');

  if (!inMemory) {
    mkdirSync(dataDir, { recursive: true });
    mkdirSync(scansDir, { recursive: true });
  }

  let db: Database;
  if (!inMemory && existsSync(dbPath)) {
    const fileBuf = readFileSync(dbPath);
    db = new SQL.Database(fileBuf);
  } else {
    db = new SQL.Database();
  }

  db.run('PRAGMA foreign_keys = ON;');
  db.run(SCHEMA_SQL);

  ctx = { db, dbPath, scansDir, inMemory };
  persistDatabase();
  return ctx;
}

export function getDBContext(): DBContext {
  if (!ctx) throw new Error('Database not initialized. Call initDatabase() first.');
  return ctx;
}

export function persistDatabase(): void {
  if (!ctx || ctx.inMemory) return;
  const data = ctx.db.export();
  const tmpPath = `${ctx.dbPath}.tmp`;
  mkdirSync(dirname(ctx.dbPath), { recursive: true });
  writeFileSync(tmpPath, Buffer.from(data));
  renameSync(tmpPath, ctx.dbPath);
}

export function closeDatabase(): void {
  if (!ctx) return;
  persistDatabase();
  ctx.db.close();
  ctx = null;
}

export function queryAll<T = Record<string, unknown>>(
  sql: string,
  params: SqlValue[] = []
): T[] {
  const { db } = getDBContext();
  const stmt = db.prepare(sql);
  try {
    stmt.bind(params);
    const rows: T[] = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject() as T);
    }
    return rows;
  } finally {
    stmt.free();
  }
}

export function queryOne<T = Record<string, unknown>>(
  sql: string,
  params: SqlValue[] = []
): T | null {
  const rows = queryAll<T>(sql, params);
  return rows.length > 0 ? rows[0] : null;
}

export function execute(
  sql: string,
  params: SqlValue[] = [],
  options: { skipPersist?: boolean } = {}
): { lastInsertRowid: number; changes: number } {
  const { db } = getDBContext();
  db.run(sql, params);
  const idRow = queryOne<{ id: number }>('SELECT last_insert_rowid() as id');
  const changesRow = queryOne<{ c: number }>('SELECT changes() as c');
  if (!options.skipPersist) {
    persistDatabase();
  }
  return {
    lastInsertRowid: Number(idRow?.id ?? 0),
    changes: Number(changesRow?.c ?? 0),
  };
}

export function runInTransaction<T>(fn: () => T): T {
  const { db } = getDBContext();
  db.run('BEGIN TRANSACTION;');
  try {
    const result = fn();
    db.run('COMMIT;');
    persistDatabase();
    return result;
  } catch (err) {
    try {
      db.run('ROLLBACK;');
    } catch {
      // ignore rollback errors
    }
    throw err;
  }
}
