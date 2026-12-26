import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { execute, getDBContext, queryAll, queryOne, runInTransaction } from '../db/index';
import type {
  CommitReceiptResult,
  ExtractedReceiptPayload,
  Receipt,
  ReceiptStatus,
} from '../../shared/types';
import {
  computeTollFingerprint,
  normalizeDate,
  normalizePlate,
  normalizeTime,
  parseAmount,
} from './parsers';
import { remapAllTolls } from './mapper';

interface ReceiptDbRow {
  id: number;
  batch_id: string | null;
  source: 'phone_scan' | 'desktop_upload';
  document_type: Receipt['document_type'];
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

function hydrateReceipt(r: ReceiptDbRow): Receipt {
  return {
    ...r,
    id: Number(r.id),
    previous_amount_due: r.previous_amount_due != null ? Number(r.previous_amount_due) : null,
    total_amount: r.total_amount != null ? Number(r.total_amount) : null,
    page_number: r.page_number != null ? Number(r.page_number) : null,
    total_pages: r.total_pages != null ? Number(r.total_pages) : null,
    toll_count: Number(r.toll_count ?? 0),
    toll_sum: Math.round(Number(r.toll_sum ?? 0) * 100) / 100,
  };
}

export function listReceipts(status?: ReceiptStatus | 'all'): Receipt[] {
  const where = status && status !== 'all' ? 'WHERE r.status = ?' : '';
  const params = status && status !== 'all' ? [status] : [];
  const rows = queryAll<ReceiptDbRow>(
    `SELECT r.*,
      (SELECT COUNT(*) FROM tolls t WHERE t.receipt_id = r.id) AS toll_count,
      (SELECT COALESCE(SUM(t.amount), 0) FROM tolls t WHERE t.receipt_id = r.id) AS toll_sum
     FROM receipts r
     ${where}
     ORDER BY r.created_at DESC, r.id DESC`,
    params
  );
  return rows.map(hydrateReceipt);
}

export function getReceiptById(id: number): Receipt | null {
  const row = queryOne<ReceiptDbRow>(
    `SELECT r.*,
      (SELECT COUNT(*) FROM tolls t WHERE t.receipt_id = r.id) AS toll_count,
      (SELECT COALESCE(SUM(t.amount), 0) FROM tolls t WHERE t.receipt_id = r.id) AS toll_sum
     FROM receipts r WHERE r.id = ?`,
    [id]
  );
  return row ? hydrateReceipt(row) : null;
}

export function createReceiptFromBuffer(input: {
  imageBuffer: Buffer;
  originalBuffer?: Buffer;
  fileName: string;
  source: 'phone_scan' | 'desktop_upload';
  batchId?: string | null;
}): Receipt {
  const { scansDir, inMemory } = getDBContext();
  const ext = (extname(input.fileName) || '.jpg').toLowerCase();
  const safeExt = ['.jpg', '.jpeg', '.png', '.webp'].includes(ext) ? ext : '.jpg';
  const idSlug = `${Date.now()}-${randomUUID().slice(0, 8)}`;
  const croppedRel = `${idSlug}${safeExt}`;
  let originalRel: string | null = null;

  if (!inMemory) {
    writeFileSync(join(scansDir, croppedRel), input.imageBuffer);
    if (input.originalBuffer) {
      originalRel = `${idSlug}-orig${safeExt}`;
      writeFileSync(join(scansDir, originalRel), input.originalBuffer);
    }
  }

  const res = execute(
    `INSERT INTO receipts (batch_id, source, file_name, image_path, original_image_path, status)
     VALUES (?, ?, ?, ?, ?, 'pending')`,
    [input.batchId ?? null, input.source, input.fileName, croppedRel, originalRel]
  );

  return getReceiptById(res.lastInsertRowid)!;
}

export function getReceiptImageAbsolutePath(
  receipt: Receipt,
  variant: 'cropped' | 'original' = 'cropped'
): string | null {
  const { scansDir, inMemory } = getDBContext();
  if (inMemory) return null;
  const rel = variant === 'original' && receipt.original_image_path
    ? receipt.original_image_path
    : receipt.image_path;
  if (!rel) return null;
  const abs = join(scansDir, rel);
  return existsSync(abs) ? abs : null;
}

export function getReceiptImageDataUrl(
  id: number,
  variant: 'cropped' | 'original' = 'cropped'
): string | null {
  const receipt = getReceiptById(id);
  if (!receipt) return null;
  const abs = getReceiptImageAbsolutePath(receipt, variant);
  if (!abs) return null;
  const buf = readFileSync(abs);
  const ext = extname(abs).toLowerCase();
  const mime =
    ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
  return `data:${mime};base64,${buf.toString('base64')}`;
}

export function updateReceiptStatus(
  id: number,
  status: ReceiptStatus,
  errorMessage: string | null = null
): Receipt | null {
  execute(
    `UPDATE receipts SET status = ?, error_message = ?, updated_at = datetime('now') WHERE id = ?`,
    [status, errorMessage, id]
  );
  return getReceiptById(id);
}

export function saveReceiptExtraction(
  id: number,
  payload: ExtractedReceiptPayload,
  meta?: { provider?: string; model?: string; status?: ReceiptStatus; notes?: string }
): Receipt {
  const existing = getReceiptById(id);
  if (!existing) throw new Error(`Receipt ${id} not found`);

  const nextStatus = meta?.status ?? (existing.status === 'saved' ? 'saved' : 'extracted');
  execute(
    `UPDATE receipts SET
      document_type = ?,
      issuer = ?,
      invoice_number = ?,
      account_number = ?,
      license_plate = ?,
      state = ?,
      invoice_date = ?,
      due_date = ?,
      previous_amount_due = ?,
      total_amount = ?,
      page_number = ?,
      total_pages = ?,
      extracted_json = ?,
      llm_provider = COALESCE(?, llm_provider),
      llm_model = COALESCE(?, llm_model),
      status = ?,
      error_message = NULL,
      notes = COALESCE(?, notes),
      updated_at = datetime('now')
     WHERE id = ?`,
    [
      payload.document_type || 'toll_invoice',
      payload.issuer || null,
      payload.invoice_number || null,
      payload.account_number || null,
      normalizePlate(payload.license_plate) || null,
      payload.state ? payload.state.toUpperCase() : null,
      normalizeDate(payload.invoice_date) || null,
      normalizeDate(payload.due_date) || null,
      payload.previous_amount_due,
      payload.total_amount,
      payload.page_number,
      payload.total_pages,
      JSON.stringify(payload),
      meta?.provider ?? null,
      meta?.model ?? null,
      nextStatus,
      meta?.notes !== undefined ? meta.notes : null,
      id,
    ]
  );

  return getReceiptById(id)!;
}

export function commitReceiptToTolls(
  id: number,
  payload: ExtractedReceiptPayload,
  options: { skipDuplicates?: boolean; notes?: string } = {}
): CommitReceiptResult {
  const skipDuplicates = options.skipDuplicates !== false;
  const plate = normalizePlate(payload.license_plate);
  let savedCount = 0;
  let skippedDuplicates = 0;

  runInTransaction(() => {
    // Save receipt metadata and extracted JSON snapshot
    execute(
      `UPDATE receipts SET
        document_type = ?, issuer = ?, invoice_number = ?, account_number = ?,
        license_plate = ?, state = ?, invoice_date = ?, due_date = ?,
        previous_amount_due = ?, total_amount = ?, page_number = ?, total_pages = ?,
        extracted_json = ?, status = 'saved', error_message = NULL,
        notes = COALESCE(?, notes), updated_at = datetime('now')
       WHERE id = ?`,
      [
        payload.document_type || 'toll_invoice',
        payload.issuer || null,
        payload.invoice_number || null,
        payload.account_number || null,
        plate || null,
        payload.state ? payload.state.toUpperCase() : null,
        normalizeDate(payload.invoice_date) || null,
        normalizeDate(payload.due_date) || null,
        payload.previous_amount_due,
        payload.total_amount,
        payload.page_number,
        payload.total_pages,
        JSON.stringify(payload),
        options.notes !== undefined ? options.notes : null,
        id,
      ],
      { skipPersist: true }
    );

    // Clear previous tolls linked specifically to this receipt so re-saving updates cleanly
    execute('DELETE FROM tolls WHERE receipt_id = ?', [id], { skipPersist: true });

    for (let idx = 0; idx < payload.transactions.length; idx++) {
      const tx = payload.transactions[idx];
      const txDate = normalizeDate(tx.transaction_date);
      if (!txDate) continue;
      const txTime = normalizeTime(tx.transaction_time);
      const amount = parseAmount(tx.amount);
      const rowPlate = normalizePlate(tx.transponder || plate);
      const baseFp = computeTollFingerprint({
        plateOrTransponder: rowPlate || plate,
        transaction_date: txDate,
        transaction_time: txTime,
        plaza: tx.plaza,
        amount,
      });

      const existing = queryOne<{ id: number }>(
        'SELECT id FROM tolls WHERE fingerprint = ?',
        [baseFp]
      );

      let finalFp = baseFp;
      if (existing) {
        if (skipDuplicates) {
          skippedDuplicates++;
          continue;
        }
        finalFp = `${baseFp}-r${id}-${idx}`;
      }

      execute(
        `INSERT INTO tolls (
          receipt_id, transaction_number, fingerprint, post_date, transaction_date, transaction_time,
          agency, plaza, lane, axle_count, transponder, license_plate, invoice_number, amount, source, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'receipt_scan', ?)`,
        [
          id,
          `SCAN-${id}-${idx + 1}`,
          finalFp,
          normalizeDate(tx.post_date) || txDate,
          txDate,
          txTime,
          (tx.agency || '').trim(),
          (tx.plaza || '').trim(),
          (tx.lane || '').trim(),
          tx.axle_count ?? null,
          (tx.transponder || plate || '').trim(),
          rowPlate || plate,
          (payload.invoice_number || '').trim(),
          amount,
          payload.issuer ? `Scanned from ${payload.issuer}` : 'Scanned receipt',
        ],
        { skipPersist: true }
      );
      savedCount++;
    }
  });

  // Auto-map tolls to cars & trips
  remapAllTolls();

  const mappedCounts = queryOne<{ mapped_car: number; mapped_trip: number }>(
    `SELECT
      SUM(CASE WHEN car_id IS NOT NULL THEN 1 ELSE 0 END) AS mapped_car,
      SUM(CASE WHEN trip_id IS NOT NULL THEN 1 ELSE 0 END) AS mapped_trip
     FROM tolls WHERE receipt_id = ?`,
    [id]
  );

  return {
    receipt: getReceiptById(id)!,
    savedCount,
    skippedDuplicates,
    mappedToCar: Number(mappedCounts?.mapped_car ?? 0),
    mappedToTrip: Number(mappedCounts?.mapped_trip ?? 0),
  };
}

export function replaceReceiptImage(id: number, newImageBuffer: Buffer): Receipt {
  const receipt = getReceiptById(id);
  if (!receipt) throw new Error(`Receipt ${id} not found`);

  const { scansDir, inMemory } = getDBContext();
  if (!inMemory) {
    // Preserve original before first desktop re-crop if not already saved
    if (!receipt.original_image_path) {
      const currentAbs = join(scansDir, receipt.image_path);
      if (existsSync(currentAbs)) {
        const origRel = receipt.image_path.replace(/(\.[^.]+)$/, '-orig$1');
        writeFileSync(join(scansDir, origRel), readFileSync(currentAbs));
        execute(
          `UPDATE receipts SET original_image_path = ?, updated_at = datetime('now') WHERE id = ?`,
          [origRel, id],
          { skipPersist: true }
        );
      }
    }
    const nextRel = `${Date.now()}-${randomUUID().slice(0, 8)}.jpg`;
    writeFileSync(join(scansDir, nextRel), newImageBuffer);
    execute(
      `UPDATE receipts SET image_path = ?, updated_at = datetime('now') WHERE id = ?`,
      [nextRel, id]
    );
  }
  return getReceiptById(id)!;
}

export function deleteReceipt(id: number, deleteTolls = false): boolean {
  const receipt = getReceiptById(id);
  if (!receipt) return false;

  const croppedPath = getReceiptImageAbsolutePath(receipt, 'cropped');
  const origPath = getReceiptImageAbsolutePath(receipt, 'original');

  runInTransaction(() => {
    if (deleteTolls) {
      execute('DELETE FROM tolls WHERE receipt_id = ?', [id], { skipPersist: true });
    }
    execute('DELETE FROM receipts WHERE id = ?', [id], { skipPersist: true });
  });

  for (const p of [croppedPath, origPath]) {
    if (p && existsSync(p)) {
      try {
        unlinkSync(p);
      } catch {
        // ignore fs cleanup error
      }
    }
  }
  return true;
}
