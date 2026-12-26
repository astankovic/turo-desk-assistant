import { execute, queryAll, queryOne, runInTransaction } from '../db/index';
import type { Car, CarInput, ImportResult } from '../../shared/types';
import { normalizePlate, parseTransponderCsv } from './parsers';
import { remapAllTolls } from './mapper';

interface CarDbRow {
  id: number;
  name: string;
  make: string;
  model: string;
  year: number | null;
  license_plate: string;
  state: string;
  transponders: string;
  notes: string;
  created_at: string;
  updated_at: string;
  toll_count?: number;
  toll_total?: number;
  trip_count?: number;
}

function hydrateCar(row: CarDbRow): Car {
  let transponders: string[] = [];
  try {
    transponders = JSON.parse(row.transponders || '[]');
  } catch {
    transponders = [];
  }
  return {
    id: Number(row.id),
    name: row.name,
    make: row.make || '',
    model: row.model || '',
    year: row.year != null ? Number(row.year) : null,
    license_plate: row.license_plate,
    state: row.state || 'FL',
    transponders,
    notes: row.notes || '',
    created_at: row.created_at,
    updated_at: row.updated_at,
    toll_count: Number(row.toll_count ?? 0),
    toll_total: Math.round(Number(row.toll_total ?? 0) * 100) / 100,
    trip_count: Number(row.trip_count ?? 0),
  };
}

export function listCars(): Car[] {
  const rows = queryAll<CarDbRow>(`
    SELECT c.*,
      (SELECT COUNT(*) FROM tolls t WHERE t.car_id = c.id) AS toll_count,
      (SELECT COALESCE(SUM(t.amount), 0) FROM tolls t WHERE t.car_id = c.id) AS toll_total,
      (SELECT COUNT(*) FROM trips tr WHERE tr.car_id = c.id OR UPPER(tr.license_plate) = UPPER(c.license_plate)) AS trip_count
    FROM cars c
    ORDER BY c.name ASC
  `);
  return rows.map(hydrateCar);
}

export function getCarById(id: number): Car | null {
  const row = queryOne<CarDbRow>(
    `SELECT c.*,
      (SELECT COUNT(*) FROM tolls t WHERE t.car_id = c.id) AS toll_count,
      (SELECT COALESCE(SUM(t.amount), 0) FROM tolls t WHERE t.car_id = c.id) AS toll_total,
      (SELECT COUNT(*) FROM trips tr WHERE tr.car_id = c.id OR UPPER(tr.license_plate) = UPPER(c.license_plate)) AS trip_count
    FROM cars c WHERE c.id = ?`,
    [id]
  );
  return row ? hydrateCar(row) : null;
}

export function createCar(input: CarInput): Car {
  const plate = normalizePlate(input.license_plate);
  if (!plate) throw new Error('License plate is required');
  const transponders = (input.transponders || [])
    .map((t) => t.trim())
    .filter(Boolean);

  const res = execute(
    `INSERT INTO cars (name, make, model, year, license_plate, state, transponders, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.name.trim() || plate,
      (input.make || '').trim(),
      (input.model || '').trim(),
      input.year ?? null,
      plate,
      (input.state || 'FL').trim().toUpperCase(),
      JSON.stringify(transponders),
      (input.notes || '').trim(),
    ]
  );

  remapAllTolls();
  return getCarById(res.lastInsertRowid)!;
}

export function updateCar(id: number, input: Partial<CarInput>): Car | null {
  const existing = getCarById(id);
  if (!existing) return null;

  const nextPlate = input.license_plate ? normalizePlate(input.license_plate) : existing.license_plate;
  const nextTransponders =
    input.transponders !== undefined
      ? input.transponders.map((t) => t.trim()).filter(Boolean)
      : existing.transponders;

  execute(
    `UPDATE cars SET
      name = ?, make = ?, model = ?, year = ?, license_plate = ?, state = ?, transponders = ?, notes = ?,
      updated_at = datetime('now')
     WHERE id = ?`,
    [
      input.name !== undefined ? input.name.trim() : existing.name,
      input.make !== undefined ? input.make.trim() : existing.make,
      input.model !== undefined ? input.model.trim() : existing.model,
      input.year !== undefined ? input.year : existing.year,
      nextPlate,
      input.state !== undefined ? input.state.trim().toUpperCase() : existing.state,
      JSON.stringify(nextTransponders),
      input.notes !== undefined ? input.notes.trim() : existing.notes,
      id,
    ]
  );

  remapAllTolls();
  return getCarById(id);
}

export function deleteCar(id: number): boolean {
  const res = execute('DELETE FROM cars WHERE id = ?', [id]);
  if (res.changes > 0) {
    remapAllTolls();
    return true;
  }
  return false;
}

export function importTranspondersFromCsv(csvContent: string): ImportResult {
  const rows = parseTransponderCsv(csvContent);
  const byPlate = new Map<string, Set<string>>();
  for (const r of rows) {
    if (!byPlate.has(r.license_plate)) byPlate.set(r.license_plate, new Set());
    byPlate.get(r.license_plate)!.add(r.transponder);
  }

  let imported = 0;
  let skipped = 0;

  runInTransaction(() => {
    for (const [plate, tagSet] of byPlate.entries()) {
      const existing = queryOne<CarDbRow>(
        'SELECT * FROM cars WHERE UPPER(license_plate) = UPPER(?)',
        [plate]
      );
      if (existing) {
        let currentTags: string[] = [];
        try {
          currentTags = JSON.parse(existing.transponders || '[]');
        } catch {
          currentTags = [];
        }
        const merged = Array.from(new Set([...currentTags, ...tagSet]));
        if (merged.length > currentTags.length) {
          execute(
            `UPDATE cars SET transponders = ?, updated_at = datetime('now') WHERE id = ?`,
            [JSON.stringify(merged), existing.id],
            { skipPersist: true }
          );
          imported++;
        } else {
          skipped++;
        }
      } else {
        execute(
          `INSERT INTO cars (name, license_plate, state, transponders, notes)
           VALUES (?, ?, 'FL', ?, 'Imported from transponder CSV')`,
          [plate, plate, JSON.stringify(Array.from(tagSet))],
          { skipPersist: true }
        );
        imported++;
      }
    }
  });

  if (imported > 0) {
    remapAllTolls();
  }

  return {
    imported,
    skipped,
    message: `Updated/created ${imported} vehicle(s) with transponder mappings (${skipped} unchanged).`,
  };
}
