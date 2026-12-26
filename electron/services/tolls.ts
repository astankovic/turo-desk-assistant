import type { SqlValue } from 'sql.js';
import { execute, queryAll, queryOne, runInTransaction } from '../db/index';
import type { ImportResult, Toll, TollFilter } from '../../shared/types';
import {
  computeTollFingerprint,
  normalizeDate,
  normalizePlate,
  normalizeTime,
  parseAmount,
  parseTollCsv,
} from './parsers';
import { remapAllTolls } from './mapper';

interface TollJoinedRow {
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
  source: Toll['source'];
  notes: string;
  created_at: string;
  car_name: string | null;
  guest_name: string | null;
  turo_trip_id: string | null;
  trip_start: string | null;
  trip_end: string | null;
}

function hydrateToll(r: TollJoinedRow): Toll {
  return {
    id: Number(r.id),
    receipt_id: r.receipt_id != null ? Number(r.receipt_id) : null,
    car_id: r.car_id != null ? Number(r.car_id) : null,
    trip_id: r.trip_id != null ? Number(r.trip_id) : null,
    transaction_number: r.transaction_number || '',
    fingerprint: r.fingerprint,
    post_date: r.post_date || '',
    transaction_date: r.transaction_date,
    transaction_time: r.transaction_time || '',
    agency: r.agency || '',
    plaza: r.plaza || '',
    lane: r.lane || '',
    axle_count: r.axle_count != null ? Number(r.axle_count) : null,
    transponder: r.transponder || '',
    license_plate: r.license_plate || '',
    invoice_number: r.invoice_number || '',
    amount: Math.round(Number(r.amount) * 100) / 100,
    source: r.source,
    notes: r.notes || '',
    created_at: r.created_at,
    car_name: r.car_name ?? null,
    guest_name: r.guest_name ?? null,
    turo_trip_id: r.turo_trip_id ?? null,
    trip_dates: r.trip_start && r.trip_end ? `${r.trip_start} → ${r.trip_end}` : null,
  };
}

export function listTolls(filter: TollFilter = {}): Toll[] {
  const where: string[] = [];
  const params: SqlValue[] = [];

  if (filter.search && filter.search.trim()) {
    const q = `%${filter.search.trim().toLowerCase()}%`;
    where.push(
      `(LOWER(t.plaza) LIKE ? OR LOWER(t.agency) LIKE ? OR LOWER(t.license_plate) LIKE ? OR LOWER(t.transponder) LIKE ? OR LOWER(t.invoice_number) LIKE ? OR LOWER(COALESCE(tr.guest_name, '')) LIKE ?)`
    );
    params.push(q, q, q, q, q, q);
  }
  if (filter.carId !== undefined && filter.carId !== null) {
    where.push('t.car_id = ?');
    params.push(filter.carId);
  }
  if (filter.tripId !== undefined && filter.tripId !== null) {
    where.push('t.trip_id = ?');
    params.push(filter.tripId);
  }
  if (filter.receiptId !== undefined) {
    where.push('t.receipt_id = ?');
    params.push(filter.receiptId);
  }
  if (filter.mapped === 'mapped') {
    where.push('t.trip_id IS NOT NULL');
  } else if (filter.mapped === 'unmapped') {
    where.push('t.trip_id IS NULL');
  }
  if (filter.dateFrom) {
    where.push('t.transaction_date >= ?');
    params.push(normalizeDate(filter.dateFrom));
  }
  if (filter.dateTo) {
    where.push('t.transaction_date <= ?');
    params.push(normalizeDate(filter.dateTo));
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const rows = queryAll<TollJoinedRow>(
    `SELECT t.*,
      c.name AS car_name,
      tr.guest_name AS guest_name,
      tr.turo_trip_id AS turo_trip_id,
      tr.start_date AS trip_start,
      tr.end_date AS trip_end
     FROM tolls t
     LEFT JOIN cars c ON c.id = t.car_id
     LEFT JOIN trips tr ON tr.id = t.trip_id
     ${whereSql}
     ORDER BY t.transaction_date DESC, t.transaction_time DESC, t.id DESC`,
    params
  );

  return rows.map(hydrateToll);
}

export function getTollById(id: number): Toll | null {
  const row = queryOne<TollJoinedRow>(
    `SELECT t.*,
      c.name AS car_name,
      tr.guest_name AS guest_name,
      tr.turo_trip_id AS turo_trip_id,
      tr.start_date AS trip_start,
      tr.end_date AS trip_end
     FROM tolls t
     LEFT JOIN cars c ON c.id = t.car_id
     LEFT JOIN trips tr ON tr.id = t.trip_id
     WHERE t.id = ?`,
    [id]
  );
  return row ? hydrateToll(row) : null;
}

export function getExistingFingerprints(fingerprints: string[]): Set<string> {
  if (fingerprints.length === 0) return new Set();
  const placeholders = fingerprints.map(() => '?').join(', ');
  const rows = queryAll<{ fingerprint: string }>(
    `SELECT fingerprint FROM tolls WHERE fingerprint IN (${placeholders})`,
    fingerprints
  );
  return new Set(rows.map((r) => r.fingerprint));
}

export function updateToll(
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
): Toll | null {
  const existing = getTollById(id);
  if (!existing) return null;

  execute(
    `UPDATE tolls SET
      car_id = ?, trip_id = ?, amount = ?, plaza = ?, agency = ?,
      transaction_date = ?, transaction_time = ?, license_plate = ?, notes = ?
     WHERE id = ?`,
    [
      updates.car_id !== undefined ? updates.car_id : existing.car_id,
      updates.trip_id !== undefined ? updates.trip_id : existing.trip_id,
      updates.amount !== undefined ? parseAmount(updates.amount) : existing.amount,
      updates.plaza !== undefined ? updates.plaza.trim() : existing.plaza,
      updates.agency !== undefined ? updates.agency.trim() : existing.agency,
      updates.transaction_date !== undefined
        ? normalizeDate(updates.transaction_date)
        : existing.transaction_date,
      updates.transaction_time !== undefined
        ? normalizeTime(updates.transaction_time)
        : existing.transaction_time,
      updates.license_plate !== undefined
        ? normalizePlate(updates.license_plate)
        : existing.license_plate,
      updates.notes !== undefined ? updates.notes : existing.notes,
      id,
    ]
  );

  return getTollById(id);
}

export function deleteToll(id: number): boolean {
  const res = execute('DELETE FROM tolls WHERE id = ?', [id]);
  return res.changes > 0;
}

export function importTollsFromCsv(csvContent: string, fileName: string): ImportResult {
  const parsed = parseTollCsv(csvContent);
  let imported = 0;
  let skipped = 0;

  runInTransaction(() => {
    for (const row of parsed) {
      const fp = computeTollFingerprint({
        plateOrTransponder: row.license_plate || row.transponder,
        transaction_date: row.transaction_date,
        transaction_time: row.transaction_time,
        plaza: row.plaza,
        amount: row.amount,
        transaction_number: row.transaction_number,
      });

      const exists = queryOne<{ id: number }>('SELECT id FROM tolls WHERE fingerprint = ?', [fp]);
      if (exists) {
        skipped++;
        continue;
      }

      execute(
        `INSERT INTO tolls (
          transaction_number, fingerprint, post_date, transaction_date, transaction_time,
          agency, plaza, transponder, license_plate, amount, source, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'csv_import', ?)`,
        [
          row.transaction_number,
          fp,
          row.post_date,
          row.transaction_date,
          row.transaction_time,
          row.agency,
          row.plaza,
          row.transponder,
          row.license_plate,
          row.amount,
          `Imported from ${fileName}`,
        ],
        { skipPersist: true }
      );
      imported++;
    }
  });

  if (imported > 0) {
    remapAllTolls();
  }

  return {
    imported,
    skipped,
    message: `Imported ${imported} toll transactions (${skipped} duplicates skipped).`,
  };
}
