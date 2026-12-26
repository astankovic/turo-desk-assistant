import { createHash } from 'node:crypto';
import { execute, queryAll, queryOne, runInTransaction } from '../db/index';
import type {
  ImportResult,
  Trip,
  TripInput,
  TuroPagePayload,
  TuroSyncPreview,
  TuroSyncResult,
} from '../../shared/types';
import {
  extractCarsFromTuroContent,
  normalizeDate,
  normalizePlate,
  parseTuroHtml,
} from './parsers';
import { remapAllTolls } from './mapper';

interface TripDbRow {
  id: number;
  turo_trip_id: string;
  car_id: number | null;
  car_name: string;
  license_plate: string;
  guest_name: string;
  start_date: string;
  end_date: string;
  status: string;
  source: Trip['source'];
  reimbursement_status: Trip['reimbursement_status'];
  notes: string;
  created_at: string;
  updated_at: string;
  toll_count?: number;
  toll_total?: number;
}

function hydrateTrip(row: TripDbRow): Trip {
  return {
    id: Number(row.id),
    turo_trip_id: row.turo_trip_id,
    car_id: row.car_id != null ? Number(row.car_id) : null,
    car_name: row.car_name || '',
    license_plate: row.license_plate || '',
    guest_name: row.guest_name || '',
    start_date: row.start_date,
    end_date: row.end_date,
    status: row.status || 'Completed',
    source: row.source,
    reimbursement_status: row.reimbursement_status || 'none',
    notes: row.notes || '',
    created_at: row.created_at,
    updated_at: row.updated_at,
    toll_count: Number(row.toll_count ?? 0),
    toll_total: Math.round(Number(row.toll_total ?? 0) * 100) / 100,
  };
}

export function listTrips(): Trip[] {
  const rows = queryAll<TripDbRow>(`
    SELECT tr.*,
      (SELECT COUNT(*) FROM tolls t WHERE t.trip_id = tr.id) AS toll_count,
      (SELECT COALESCE(SUM(t.amount), 0) FROM tolls t WHERE t.trip_id = tr.id) AS toll_total
    FROM trips tr
    ORDER BY tr.start_date DESC, tr.id DESC
  `);
  return rows.map(hydrateTrip);
}

export function getTripById(id: number): Trip | null {
  const row = queryOne<TripDbRow>(
    `SELECT tr.*,
      (SELECT COUNT(*) FROM tolls t WHERE t.trip_id = tr.id) AS toll_count,
      (SELECT COALESCE(SUM(t.amount), 0) FROM tolls t WHERE t.trip_id = tr.id) AS toll_total
    FROM trips tr WHERE tr.id = ?`,
    [id]
  );
  return row ? hydrateTrip(row) : null;
}

export function createTrip(input: TripInput): Trip {
  const start = normalizeDate(input.start_date);
  const end = normalizeDate(input.end_date);
  if (!start || !end) throw new Error('Start date and end date are required');

  const plate = normalizePlate(input.license_plate);
  const turoTripId =
    (input.turo_trip_id || '').trim() ||
    `MAN-${createHash('md5').update(`${start}|${end}|${plate}|${input.guest_name}|${Date.now()}`).digest('hex').slice(0, 8).toUpperCase()}`;

  const res = execute(
    `INSERT INTO trips (turo_trip_id, car_id, car_name, license_plate, guest_name, start_date, end_date, status, source, reimbursement_status, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      turoTripId,
      input.car_id ?? null,
      (input.car_name || '').trim(),
      plate,
      (input.guest_name || '').trim(),
      start,
      end,
      input.status || 'Completed',
      input.source || 'manual',
      input.reimbursement_status || 'none',
      (input.notes || '').trim(),
    ]
  );

  remapAllTolls();
  return getTripById(res.lastInsertRowid)!;
}

export function updateTrip(id: number, input: Partial<TripInput>): Trip | null {
  const existing = getTripById(id);
  if (!existing) return null;

  execute(
    `UPDATE trips SET
      turo_trip_id = ?, car_id = ?, car_name = ?, license_plate = ?, guest_name = ?,
      start_date = ?, end_date = ?, status = ?, reimbursement_status = ?, notes = ?,
      updated_at = datetime('now')
     WHERE id = ?`,
    [
      input.turo_trip_id !== undefined ? input.turo_trip_id.trim() : existing.turo_trip_id,
      input.car_id !== undefined ? input.car_id : existing.car_id,
      input.car_name !== undefined ? input.car_name.trim() : existing.car_name,
      input.license_plate !== undefined ? normalizePlate(input.license_plate) : existing.license_plate,
      input.guest_name !== undefined ? input.guest_name.trim() : existing.guest_name,
      input.start_date !== undefined ? normalizeDate(input.start_date) : existing.start_date,
      input.end_date !== undefined ? normalizeDate(input.end_date) : existing.end_date,
      input.status !== undefined ? input.status : existing.status,
      input.reimbursement_status !== undefined ? input.reimbursement_status : existing.reimbursement_status,
      input.notes !== undefined ? input.notes : existing.notes,
      id,
    ]
  );

  remapAllTolls();
  return getTripById(id);
}

export function deleteTrip(id: number): boolean {
  const res = execute('DELETE FROM trips WHERE id = ?', [id]);
  if (res.changes > 0) {
    remapAllTolls();
    return true;
  }
  return false;
}

export function importTripsFromTuroHtml(htmlContent: string): ImportResult {
  const parsed = parseTuroHtml(htmlContent);
  let imported = 0;
  let skipped = 0;

  runInTransaction(() => {
    for (const trip of parsed) {
      const existing = queryOne<{ id: number }>(
        'SELECT id FROM trips WHERE turo_trip_id = ?',
        [trip.turo_trip_id!]
      );
      if (existing) {
        skipped++;
        continue;
      }
      execute(
        `INSERT INTO trips (turo_trip_id, car_name, license_plate, guest_name, start_date, end_date, status, source, reimbursement_status, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'turo_html', ?, ?)`,
        [
          trip.turo_trip_id!,
          trip.car_name,
          normalizePlate(trip.license_plate),
          trip.guest_name,
          normalizeDate(trip.start_date),
          normalizeDate(trip.end_date),
          trip.status || 'Completed',
          trip.reimbursement_status || 'none',
          trip.notes || '',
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
    message: `Imported ${imported} trips (${skipped} already existed).`,
  };
}

export function previewTuroPage(payload: TuroPagePayload): TuroSyncPreview {
  const source = payload.text && payload.text.trim().length > 50 ? payload.text : payload.html;
  const trips = parseTuroHtml(source);
  const cars = extractCarsFromTuroContent(source, trips);
  return { trips, cars };
}

export function syncFromTuroPage(payload: TuroPagePayload): TuroSyncResult {
  const { trips, cars } = previewTuroPage(payload);
  let tripsImported = 0;
  let tripsSkipped = 0;
  let carsCreated = 0;

  runInTransaction(() => {
    // 1. Upsert any new cars discovered by license plate
    for (const car of cars) {
      const plate = normalizePlate(car.license_plate);
      if (!plate) continue;
      const existingCar = queryOne<{ id: number }>(
        'SELECT id FROM cars WHERE UPPER(license_plate) = UPPER(?)',
        [plate]
      );
      if (!existingCar) {
        execute(
          `INSERT INTO cars (name, make, model, year, license_plate, state, transponders, notes)
           VALUES (?, ?, ?, ?, ?, ?, '[]', ?)`,
          [
            car.name || plate,
            car.make || '',
            car.model || '',
            car.year ?? null,
            plate,
            (car.state || 'FL').toUpperCase(),
            car.notes || 'Synced from Turo Browser',
          ],
          { skipPersist: true }
        );
        carsCreated++;
      }
    }

    // 2. Insert any new trips discovered
    for (const trip of trips) {
      const existing = queryOne<{ id: number }>(
        'SELECT id FROM trips WHERE turo_trip_id = ?',
        [trip.turo_trip_id!]
      );
      if (existing) {
        tripsSkipped++;
        continue;
      }
      execute(
        `INSERT INTO trips (turo_trip_id, car_name, license_plate, guest_name, start_date, end_date, status, source, reimbursement_status, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'turo_html', ?, ?)`,
        [
          trip.turo_trip_id!,
          trip.car_name,
          normalizePlate(trip.license_plate),
          trip.guest_name,
          normalizeDate(trip.start_date),
          normalizeDate(trip.end_date),
          trip.status || 'Completed',
          trip.reimbursement_status || 'none',
          trip.notes || '',
        ],
        { skipPersist: true }
      );
      tripsImported++;
    }
  });

  const remap = remapAllTolls();

  return {
    tripsFound: trips.length,
    tripsImported,
    tripsSkipped,
    carsFound: cars.length,
    carsCreated,
    mappedCar: remap.mappedCar,
    mappedTrip: remap.mappedTrip,
    message: `Synced ${tripsImported} new trip(s) & ${carsCreated} new vehicle(s). ${remap.mappedTrip} total toll(s) mapped to trips.`,
  };
}
