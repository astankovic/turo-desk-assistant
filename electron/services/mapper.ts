import { execute, queryAll, runInTransaction } from '../db/index';
import { normalizeDate, normalizePlate } from './parsers';

interface CarRow {
  id: number;
  license_plate: string;
  transponders: string;
}

interface TripRow {
  id: number;
  car_id: number | null;
  license_plate: string;
  start_date: string;
  end_date: string;
  status: string;
}

interface TollRow {
  id: number;
  transaction_date: string;
  transponder: string;
  license_plate: string;
  car_id: number | null;
  trip_id: number | null;
}

function addDaysIso(isoDate: string, days: number): string {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return isoDate;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days));
  return d.toISOString().slice(0, 10);
}

/**
 * Matches every toll to a Car (via license plate or transponder) and then to a Trip
 * whose date range covers the toll date (exact match first, then +1 day grace window).
 * Also links trips to cars by license plate when missing.
 */
export function remapAllTolls(): { total: number; mappedCar: number; mappedTrip: number } {
  const cars = queryAll<CarRow>('SELECT id, license_plate, transponders FROM cars');
  const plateToCarId = new Map<string, number>();
  const transponderToCarId = new Map<string, number>();

  for (const c of cars) {
    const normPlate = normalizePlate(c.license_plate);
    if (normPlate) plateToCarId.set(normPlate, c.id);
    try {
      const list = JSON.parse(c.transponders) as string[];
      for (const t of list) {
        const nt = t.trim().toUpperCase();
        if (nt) transponderToCarId.set(nt, c.id);
      }
    } catch {
      // ignore invalid JSON
    }
  }

  const trips = queryAll<TripRow>(
    'SELECT id, car_id, license_plate, start_date, end_date, status FROM trips'
  );

  // Sync trip.car_id from license_plate where possible
  const activeTrips = trips
    .filter((t) => !t.status.toLowerCase().includes('cancelled'))
    .map((t) => {
      const plate = normalizePlate(t.license_plate);
      const carId = t.car_id ?? (plate ? plateToCarId.get(plate) ?? null : null);
      return {
        ...t,
        resolvedCarId: carId,
        normPlate: plate,
        startIso: normalizeDate(t.start_date),
        endIso: normalizeDate(t.end_date),
        endGraceIso: addDaysIso(normalizeDate(t.end_date), 1),
      };
    });

  const tolls = queryAll<TollRow>(
    'SELECT id, transaction_date, transponder, license_plate, car_id, trip_id FROM tolls'
  );

  let mappedCar = 0;
  let mappedTrip = 0;

  runInTransaction(() => {
    // Update trips' car_id links
    for (const t of activeTrips) {
      if (t.resolvedCarId !== t.car_id) {
        execute('UPDATE trips SET car_id = ? WHERE id = ?', [t.resolvedCarId, t.id], {
          skipPersist: true,
        });
      }
    }

    for (const toll of tolls) {
      const normPlate = normalizePlate(toll.license_plate);
      const normTransponderRaw = (toll.transponder || '').trim().toUpperCase();
      const normTransponderPlate = normalizePlate(toll.transponder);

      let matchedCarId: number | null = null;
      if (normPlate && plateToCarId.has(normPlate)) {
        matchedCarId = plateToCarId.get(normPlate)!;
      } else if (normTransponderPlate && plateToCarId.has(normTransponderPlate)) {
        matchedCarId = plateToCarId.get(normTransponderPlate)!;
      } else if (normTransponderRaw && transponderToCarId.has(normTransponderRaw)) {
        matchedCarId = transponderToCarId.get(normTransponderRaw)!;
      }

      const tollDate = normalizeDate(toll.transaction_date);
      let matchedTripId: number | null = null;

      if (tollDate) {
        const candidateTrips = activeTrips.filter((t) => {
          if (matchedCarId && t.resolvedCarId === matchedCarId) return true;
          if (normPlate && t.normPlate && t.normPlate === normPlate) return true;
          if (normTransponderPlate && t.normPlate && t.normPlate === normTransponderPlate) return true;
          return false;
        });

        // Prefer exact [start_date, end_date] match
        const exact = candidateTrips.find(
          (t) => tollDate >= t.startIso && tollDate <= t.endIso
        );
        if (exact) {
          matchedTripId = exact.id;
        } else {
          // Fallback: +1 day grace window for late-night / next-morning posting
          const grace = candidateTrips.find(
            (t) => tollDate >= t.startIso && tollDate <= t.endGraceIso
          );
          if (grace) matchedTripId = grace.id;
        }
      }

      if (matchedCarId) mappedCar++;
      if (matchedTripId) mappedTrip++;

      if (matchedCarId !== toll.car_id || matchedTripId !== toll.trip_id) {
        execute(
          'UPDATE tolls SET car_id = ?, trip_id = ? WHERE id = ?',
          [matchedCarId, matchedTripId, toll.id],
          { skipPersist: true }
        );
      }
    }
  });

  return { total: tolls.length, mappedCar, mappedTrip };
}
