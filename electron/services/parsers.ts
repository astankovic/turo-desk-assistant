import { createHash } from 'node:crypto';
import type { CarInput, TripInput } from '../../shared/types';

export function normalizePlate(raw: string | null | undefined): string {
  if (!raw) return '';
  let cleaned = raw.trim().toUpperCase();
  // Handle SunPass format like "AW78BM-FL" -> "AW78BM"
  if (/^[A-Z0-9]+-[A-Z]{2}$/.test(cleaned)) {
    cleaned = cleaned.split('-')[0];
  }
  return cleaned.replace(/\s+/g, '');
}

/**
 * Normalizes dates like "01/14/25", "1/14/2025", "2025-01-14" to ISO "YYYY-MM-DD".
 */
export function normalizeDate(raw: string | null | undefined): string {
  if (!raw) return '';
  const s = raw.trim();
  if (!s) return '';

  // Already YYYY-MM-DD
  const isoMatch = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  // MM/DD/YYYY or MM/DD/YY
  const usMatch = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (usMatch) {
    const [, m, d, yRaw] = usMatch;
    const year = yRaw.length === 2 ? `20${yRaw}` : yRaw;
    return `${year}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  // MM-DD-YYYY or MM-DD-YY
  const dashMatch = s.match(/^(\d{1,2})-(\d{1,2})-(\d{2,4})$/);
  if (dashMatch) {
    const [, m, d, yRaw] = dashMatch;
    const year = yRaw.length === 2 ? `20${yRaw}` : yRaw;
    return `${year}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  return s;
}

/**
 * Normalizes times like "09:08:22 PM", "9:08 PM", "21:08:22", "21:08" to "HH:MM:SS" (24h).
 */
export function normalizeTime(raw: string | null | undefined): string {
  if (!raw) return '';
  const s = raw.trim().toUpperCase();
  if (!s) return '';

  const ampm = s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)$/);
  if (ampm) {
    let hour = parseInt(ampm[1], 10);
    const min = ampm[2];
    const sec = ampm[3] || '00';
    const period = ampm[4];
    if (period === 'PM' && hour < 12) hour += 12;
    if (period === 'AM' && hour === 12) hour = 0;
    return `${String(hour).padStart(2, '0')}:${min}:${sec}`;
  }

  const h24 = s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (h24) {
    const hour = h24[1].padStart(2, '0');
    const min = h24[2];
    const sec = h24[3] || '00';
    return `${hour}:${min}:${sec}`;
  }

  return s;
}

export function parseAmount(raw: string | number | null | undefined): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? Math.round(raw * 100) / 100 : 0;
  if (!raw) return 0;
  const cleaned = String(raw).replace(/[$,\s]/g, '');
  const val = parseFloat(cleaned);
  return Number.isFinite(val) ? Math.round(val * 100) / 100 : 0;
}

/**
 * Deterministic fingerprint to prevent duplicate tolls across re-scanned pages or CSV imports.
 */
export function computeTollFingerprint(fields: {
  plateOrTransponder: string;
  transaction_date: string;
  transaction_time: string;
  plaza: string;
  amount: number;
  transaction_number?: string;
}): string {
  const txNum = (fields.transaction_number || '').trim();
  if (txNum && txNum !== '0' && !txNum.startsWith('IMG-')) {
    return createHash('sha256').update(`TXN|${txNum}`).digest('hex').slice(0, 24);
  }
  const key = [
    normalizePlate(fields.plateOrTransponder),
    normalizeDate(fields.transaction_date),
    normalizeTime(fields.transaction_time).slice(0, 5), // minute-level match so HH:MM vs HH:MM:SS matches
    (fields.plaza || '').trim().toUpperCase().replace(/\s+/g, ' '),
    parseAmount(fields.amount).toFixed(2),
  ].join('|');
  return createHash('sha256').update(key).digest('hex').slice(0, 24);
}

/**
 * RFC-4180 aware CSV parser (zero external deps).
 */
export function parseCsvRows(content: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  const text = content.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r') {
      continue;
    } else if (ch === '\n') {
      row.push(cell.trim());
      if (row.some((v) => v !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    if (row.some((v) => v !== '')) rows.push(row);
  }

  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.trim());
  return rows.slice(1).map((r) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = r[idx] ?? '';
    });
    return obj;
  });
}

export interface ParsedCsvToll {
  post_date: string;
  transaction_date: string;
  transaction_time: string;
  transaction_number: string;
  transponder: string;
  license_plate: string;
  agency: string;
  plaza: string;
  amount: number;
}

/**
 * Parses SunPass / E-Pass / FDOT transaction CSV exports.
 */
export function parseTollCsv(csvContent: string): ParsedCsvToll[] {
  const rows = parseCsvRows(csvContent);
  const tolls: ParsedCsvToll[] = [];

  for (const row of rows) {
    const plaza =
      row['DESCRIPTION / PLAZA NAME'] ||
      row['DESCRIPTION'] ||
      row['PLAZA'] ||
      row['Plaza'] ||
      '';
    if (plaza.toUpperCase() === 'PAYMENT & ADJUSTMENTS') continue;

    const txDate = normalizeDate(
      row['TRANSACTION DATE'] || row['DATE'] || row['Date'] || row['Transaction Date']
    );
    if (!txDate) continue;

    const txTime = normalizeTime(
      row['TRANSACTION TIME'] || row['TIME'] || row['Time'] || row['Transaction Time']
    );
    const postDate = normalizeDate(row['POSTED DATE'] || row['POST DATE'] || txDate);
    const rawTransponder =
      row['TRANSPONDER/LICENSE PLATE'] ||
      row['TRANSPONDER'] ||
      row['LICENSE PLATE'] ||
      row['Transponder'] ||
      '';
    const rawAmount = row['DEBIT(-)'] || row['AMOUNT'] || row['Amount'] || '0';
    const amount = parseAmount(rawAmount);
    if (amount <= 0) continue;

    const plate = normalizePlate(rawTransponder);

    tolls.push({
      post_date: postDate,
      transaction_date: txDate,
      transaction_time: txTime,
      transaction_number: (row['TRANSACTION NUMBER'] || row['Transaction Number'] || '').trim(),
      transponder: rawTransponder.trim(),
      license_plate: /^[A-Z0-9]{4,8}$/.test(plate) && !/^\d{8,}$/.test(plate) ? plate : '',
      agency: (row['AGENCY NAME'] || row['AGENCY'] || row['Agency'] || '').trim(),
      plaza: plaza.trim(),
      amount,
    });
  }

  return tolls;
}

/**
 * Parses Turo Trip History HTML exports (compatible with turo-tracker HTML files).
 */
export function parseTuroHtml(htmlContent: string): TripInput[] {
  // Strip script/style blocks, turn tags into newlines
  const text = htmlContent
    .replace(/<script[\s\S]*?<\/script>/gi, '\n')
    .replace(/<style[\s\S]*?<\/style>/gi, '\n')
    .replace(/<[^>]+>/g, '\n')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"');

  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const monthNames =
    'January|February|March|April|May|June|July|August|September|October|November|December';
  const yearPattern = new RegExp(`^(${monthNames})\\s+(\\d{4})$`);
  const datePattern = /^(\w{3})\s+(\d{1,2})(?:,\s*(\d{4}))?\s*[-–—]\s*(\w{3})\s+(\d{1,2})(?:,\s*(\d{4}))?$/;
  const carEndYearPattern = /^([A-Za-z-]+)\s+([\w\s.-]+?)\s+((?:19|20)\d{2})$/;
  const carStartYearPattern = /^((?:19|20)\d{2})\s+([A-Za-z-]+)\s+([\w\s.-]+)$/;
  const guestPattern = /^([^#]+?)\s+#(\d{5,})$/;
  const platePattern = /^(?:([A-Za-z]{2})\s*#?\s*)?([A-Za-z0-9]{5,8})$/;
  const cancelPattern = /^(.+?)\s+cancelled\s+on\s+(\w{3}\s+\d{1,2})$/i;
  const ownerNotePattern = /^\((.+?vehicle)\)$/i;
  const reimbursementPattern = /^Reimbursement\s+requested$/i;

  const monthMap: Record<string, number> = {
    Jan: 1,
    Feb: 2,
    Mar: 3,
    Apr: 4,
    May: 5,
    Jun: 6,
    Jul: 7,
    Aug: 8,
    Sep: 9,
    Oct: 10,
    Nov: 11,
    Dec: 12,
  };
  const fullMonthMap: Record<string, number> = {
    January: 1,
    February: 2,
    March: 3,
    April: 4,
    May: 5,
    June: 6,
    July: 7,
    August: 8,
    September: 9,
    October: 10,
    November: 11,
    December: 12,
  };

  let currentYear = new Date().getFullYear();
  let currentMonth = new Date().getMonth() + 1;
  let pendingReimbursement = false;
  let current: Partial<TripInput> | null = null;
  const trips: TripInput[] = [];

  const flushCurrent = () => {
    if (current && current.start_date && current.end_date) {
      const tripId =
        current.turo_trip_id ||
        createHash('md5')
          .update(
            `${current.start_date}|${current.end_date}|${current.car_name}|${current.guest_name}|${current.license_plate}`
          )
          .digest('hex')
          .slice(0, 12);
      trips.push({
        turo_trip_id: tripId,
        car_name: current.car_name || 'Unknown Vehicle',
        license_plate: normalizePlate(current.license_plate || ''),
        guest_name: current.guest_name || 'Unknown Guest',
        start_date: current.start_date,
        end_date: current.end_date,
        status: current.status || 'Completed',
        source: 'turo_html',
        reimbursement_status: current.reimbursement_status || 'none',
        notes: current.notes || '',
      });
    }
  };

  for (const line of lines) {
    const ym = line.match(yearPattern);
    if (ym) {
      currentMonth = fullMonthMap[ym[1]] || currentMonth;
      currentYear = parseInt(ym[2], 10);
      continue;
    }

    // Turo renders "Reimbursement requested" directly ABOVE the trip's date line!
    if (reimbursementPattern.test(line)) {
      if (current && !current.car_name) {
        current.reimbursement_status = 'requested';
      } else {
        pendingReimbursement = true;
      }
      continue;
    }

    const dm = line.match(datePattern);
    if (dm) {
      flushCurrent();
      const startM = monthMap[dm[1]] || 1;
      const startD = parseInt(dm[2], 10);
      const endM = monthMap[dm[4]] || 1;
      const endD = parseInt(dm[5], 10);

      let startY = dm[3] ? parseInt(dm[3], 10) : currentYear;
      let endY = dm[6] ? parseInt(dm[6], 10) : currentYear;

      if (!dm[3] && !dm[6]) {
        if (endM < startM) {
          // Cross-year trip: e.g. Dec 29 - Jan 2 under January 2026 -> 2025-12-29 to 2026-01-02
          if (currentMonth <= 3 && startM >= 10) {
            startY = currentYear - 1;
            endY = currentYear;
          } else {
            startY = currentYear;
            endY = currentYear + 1;
          }
        } else if (currentMonth === 1 && startM === 12 && endM === 12) {
          startY = currentYear - 1;
          endY = currentYear - 1;
        }
      }

      current = {
        start_date: `${startY}-${String(startM).padStart(2, '0')}-${String(startD).padStart(2, '0')}`,
        end_date: `${endY}-${String(endM).padStart(2, '0')}-${String(endD).padStart(2, '0')}`,
        status: 'Completed',
        reimbursement_status: pendingReimbursement ? 'requested' : 'none',
        notes: '',
      };
      pendingReimbursement = false;
      continue;
    }

    if (!current) continue;

    if (ownerNotePattern.test(line)) {
      current.notes = line.replace(/^\(|\)$/g, '').trim();
      continue;
    }

    const gm = line.match(guestPattern);
    if (gm && !current.turo_trip_id) {
      current.guest_name = gm[1].trim();
      current.turo_trip_id = gm[2].trim();
      continue;
    }

    const cmCancel = line.match(cancelPattern);
    if (cmCancel) {
      current.status = line;
      if (!current.guest_name) {
        current.guest_name = cmCancel[1].trim();
      }
      continue;
    }

    if (!current.car_name && (carEndYearPattern.test(line) || carStartYearPattern.test(line))) {
      current.car_name = line;
      continue;
    }

    const pm = line.match(platePattern);
    if (
      pm &&
      !current.license_plate &&
      /[A-Za-z]/.test(pm[2]) &&
      /\d/.test(pm[2])
    ) {
      current.license_plate = pm[2].toUpperCase();
      continue;
    }
  }

  flushCurrent();
  return trips;
}

export interface ParsedTransponderRow {
  transponder: string;
  license_plate: string;
}

export function parseTransponderCsv(csvContent: string): ParsedTransponderRow[] {
  const rows = parseCsvRows(csvContent);
  const result: ParsedTransponderRow[] = [];
  for (const r of rows) {
    const transponder = (r.transponder || r.Transponder || r.TRANSPONDER || '').trim();
    const plate = normalizePlate(r.plate || r.license_plate || r.Plate || r.PLATE || '');
    if (transponder && plate) {
      result.push({ transponder, license_plate: plate });
    }
  }
  return result;
}

/**
 * Extracts vehicle/listing entries (make, model, year, license_plate) from either
 * Turo's Vehicles/Listings page or Trips History page.
 */
export function extractCarsFromTuroContent(content: string, parsedTrips: TripInput[] = []): CarInput[] {
  const byPlate = new Map<string, CarInput>();

  const parseCarLabel = (label: string): { make: string; model: string; year: number | null } => {
    const startYear = label.match(/^((?:19|20)\d{2})\s+([A-Za-z-]+)\s+(.+)$/);
    if (startYear) {
      return { year: Number(startYear[1]), make: startYear[2], model: startYear[3].trim() };
    }
    const endYear = label.match(/^([A-Za-z-]+)\s+(.+?)\s+((?:19|20)\d{2})$/);
    if (endYear) {
      return { make: endYear[1], model: endYear[2].trim(), year: Number(endYear[3]) };
    }
    return { make: '', model: label, year: null };
  };

  // 1. Derive cars directly from parsed trips that include license_plate
  for (const trip of parsedTrips) {
    const plate = normalizePlate(trip.license_plate);
    if (!plate || byPlate.has(plate)) continue;
    const { make, model, year } = parseCarLabel(trip.car_name);
    byPlate.set(plate, {
      name: trip.car_name || plate,
      make,
      model,
      year,
      license_plate: plate,
      state: 'FL',
      transponders: [],
      notes: 'Synced from Turo',
    });
  }

  // 2. Scan raw text/HTML for Turo Vehicles / Listings cards (car name near plate)
  const text = content
    .replace(/<script[\s\S]*?<\/script>/gi, '\n')
    .replace(/<style[\s\S]*?<\/style>/gi, '\n')
    .replace(/<[^>]+>/g, '\n');

  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const carLineRe = /^(?:(?:19|20)\d{2}\s+[A-Za-z-]+\s+[\w\s.-]+|[A-Za-z-]+\s+[\w\s.-]+?\s+(?:19|20)\d{2})$/;
  const plateLineRe = /^(?:([A-Z]{2})\s*#?\s*)?([A-Z0-9]{5,8})$/;

  let lastCarLine = '';
  let lastCarIdx = -10;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (carLineRe.test(line) && line.length <= 48) {
      lastCarLine = line;
      lastCarIdx = i;
      continue;
    }
    if (i - lastCarIdx <= 6 && lastCarLine) {
      const pm = line.match(plateLineRe);
      if (pm && /[A-Z]/.test(pm[2]) && /\d/.test(pm[2])) {
        const plate = normalizePlate(pm[2]);
        if (plate && !byPlate.has(plate)) {
          const { make, model, year } = parseCarLabel(lastCarLine);
          byPlate.set(plate, {
            name: lastCarLine,
            make,
            model,
            year,
            license_plate: plate,
            state: pm[1] || 'FL',
            transponders: [],
            notes: 'Synced from Turo Listings',
          });
        }
      }
    }
  }

  return Array.from(byPlate.values());
}
