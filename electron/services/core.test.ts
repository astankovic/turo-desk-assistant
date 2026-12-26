import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeDatabase, initDatabase } from '../db/index';
import { createCar, importTranspondersFromCsv, listCars } from './cars';
import { createTrip, listTrips, syncFromTuroPage } from './trips';
import { importTollsFromCsv, listTolls } from './tolls';
import { commitReceiptToTolls, createReceiptFromBuffer, listReceipts } from './receipts';
import { parseExtractedJson } from '../llm/extractor';
import { buildTollsCsv, generateTripTollPdf } from './exporter';
import { normalizeDate, normalizePlate, normalizeTime } from './parsers';
import { LocalScanServer } from '../scan-server/index';

describe('Turo Docs Desktop Core Pipeline', () => {
  beforeEach(async () => {
    await initDatabase({ inMemory: true });
  });

  afterEach(() => {
    closeDatabase();
  });

  it('normalizes US dates, 12h times, and Florida plates', () => {
    expect(normalizeDate('01/14/25')).toBe('2025-01-14');
    expect(normalizeDate('5/13/2025')).toBe('2025-05-13');
    expect(normalizeTime('09:08:22 PM')).toBe('21:08:22');
    expect(normalizeTime('12:15:00 AM')).toBe('00:15:00');
    expect(normalizePlate('aw78bm-FL')).toBe('AW78BM');
  });

  it('parses LLM JSON for FDOT Toll-by-Plate invoice, saves tolls, deduplicates, and auto-maps to car & trip', async () => {
    createCar({
      name: '2023 Toyota Camry',
      make: 'Toyota',
      model: 'Camry',
      year: 2023,
      license_plate: 'AW78BM',
      state: 'FL',
      transponders: ['0451122334'],
    });

    const trip = createTrip({
      turo_trip_id: '55112233',
      car_name: 'Toyota Camry 2023',
      license_plate: 'AW78BM',
      guest_name: 'Maria Garcia',
      start_date: '2025-01-14',
      end_date: '2025-01-16',
    });

    const receipt = createReceiptFromBuffer({
      imageBuffer: Buffer.from([0xff, 0xd8, 0xff, 0xd9]),
      fileName: 'fdot-page3.jpg',
      source: 'phone_scan',
    });

    const mockLlmRaw = '```json\n' +
      JSON.stringify({
        document_type: 'toll_invoice',
        issuer: 'FDOT Toll-by-Plate',
        invoice_number: '1391904615',
        account_number: '119918131',
        license_plate: 'AW78BM',
        state: 'FL',
        invoice_date: '05/13/25',
        page_number: 3,
        total_pages: 7,
        transactions: [
          {
            post_date: '01/15/25',
            agency: 'GMX',
            plaza: 'SR836 WEST (17TH AVE MAINLINE)',
            lane: '63S',
            axle_count: 2,
            transaction_date: '01/14/25',
            transaction_time: '09:08:22 PM',
            amount: 1.32,
          },
          {
            post_date: '01/15/25',
            agency: 'GMX',
            plaza: 'SR836 WEST (57TH AVE RAMP)',
            lane: '53S',
            axle_count: 2,
            transaction_date: '01/14/25',
            transaction_time: '09:11:59 PM',
            amount: 0.56,
          },
        ],
      }) +
      '\n```';

    const extracted = parseExtractedJson(mockLlmRaw);
    expect(extracted.license_plate).toBe('AW78BM');
    expect(extracted.transactions).toHaveLength(2);
    expect(extracted.transactions[0].transaction_date).toBe('2025-01-14');
    expect(extracted.transactions[0].transaction_time).toBe('21:08:22');

    const commitRes = commitReceiptToTolls(receipt.id, extracted);
    expect(commitRes.savedCount).toBe(2);
    expect(commitRes.mappedToCar).toBe(2);
    expect(commitRes.mappedToTrip).toBe(2);

    const tolls = listTolls({ tripId: trip.id });
    expect(tolls).toHaveLength(2);
    expect(tolls[0].guest_name).toBe('Maria Garcia');

    // Generate PDF report for trip
    const pdfBytes = await generateTripTollPdf(trip.id, false);
    expect(Buffer.from(pdfBytes).subarray(0, 4).toString()).toBe('%PDF');

    // Export CSV
    const csv = buildTollsCsv({ tripId: trip.id });
    expect(csv).toContain('SR836 WEST (17TH AVE MAINLINE)');
    expect(csv).toContain('1.32');
  });

  it('syncs trips and auto-creates vehicles from embedded Turo browser page text (real Turo edge cases)', () => {
    const sampleTuroText = `
      June 2026
      Reimbursement requested
      Jun 4 - Jun 10
      Ford Explorer 2018
      Philippe #57881802
      RAIF40
      May 30 - Jun 8
      (Sanja's vehicle)
      Ford Focus 2018
      Ahndiya #57782673
      lisl36
      Jun 6 - Jun 6
      (Sanja's vehicle)
      FIAT 500 2013
      Călin cancelled on Jun 6
      FJCY99
      January 2026
      Dec 29 - Jan 2
      Tesla Model 3 2024
      Elena Novak #98765999
      FL99XY
    `;

    const res = syncFromTuroPage({
      url: 'https://turo.com/us/en/trips/history',
      html: '',
      text: sampleTuroText,
    });

    expect(res.tripsFound).toBe(4);
    expect(res.tripsImported).toBe(4);
    expect(res.carsCreated).toBe(4);

    const cars = listCars();
    expect(cars.map((c) => c.license_plate).sort()).toEqual(['FJCY99', 'FL99XY', 'LISL36', 'RAIF40']);

    const trips = listTrips();
    const philippe = trips.find((t) => t.turo_trip_id === '57881802');
    expect(philippe?.reimbursement_status).toBe('requested');

    const ahndiya = trips.find((t) => t.turo_trip_id === '57782673');
    expect(ahndiya?.license_plate).toBe('LISL36');
    expect(ahndiya?.notes).toContain('Sanja');

    const calin = trips.find((t) => t.guest_name === 'Călin');
    expect(calin?.status).toContain('cancelled');

    const crossYear = trips.find((t) => t.turo_trip_id === '98765999');
    expect(crossYear?.start_date).toBe('2025-12-29');
    expect(crossYear?.end_date).toBe('2026-01-02');
  });

  it('imports transponder-to-plate CSV and merges into cars', () => {
    createCar({ name: 'Ford Explorer 2018', license_plate: 'RAIF40' });
    const csv = 'transponder,plate\n068075901010,RAIF40\n068075851010,29EBVQ\n';
    const res = importTranspondersFromCsv(csv);
    expect(res.imported).toBe(2);

    const cars = listCars();
    expect(cars.find((c) => c.license_plate === 'RAIF40')?.transponders).toContain('068075901010');
    expect(cars.find((c) => c.license_plate === '29EBVQ')?.transponders).toContain('068075851010');
  });

  it('imports SunPass CSV tolls and skips duplicate rows', () => {
    const csv = [
      'POSTED DATE,TRANSACTION DATE,TRANSACTION TIME,TRANSACTION NUMBER,TRANSPONDER/LICENSE PLATE,AGENCY NAME,DESCRIPTION / PLAZA NAME,DEBIT(-)',
      '01/15/2025,01/14/2025,21:08:22,TX1001,AW78BM-FL,GMX,SR836 WEST,$1.32',
      '01/15/2025,01/14/2025,21:09:00,TX1002,AW78BM-FL,FDOT,PAYMENT & ADJUSTMENTS,$50.00',
    ].join('\n');

    const r1 = importTollsFromCsv(csv, 'sunpass.csv');
    expect(r1.imported).toBe(1);

    const r2 = importTollsFromCsv(csv, 'sunpass.csv');
    expect(r2.imported).toBe(0);
    expect(r2.skipped).toBe(1);
  });

  it('serves mobile scanner HTML with QR token and ingests uploaded cropped receipts', async () => {
    const server = new LocalScanServer();
    let receivedId = 0;
    server.setOnReceipt((r) => {
      receivedId = r.id;
    });

    const status = await server.start({ host: '127.0.0.1', port: 0, useHttps: false });
    try {
      expect(status.running).toBe(true);
      expect(status.protocol).toBe('http');
      expect(status.qrDataUrl).toContain('data:image/png;base64,');

      // Invalid token should be rejected with 403
      const badResp = await fetch(`http://127.0.0.1:${status.port}/scan?token=wrong`);
      expect(badResp.status).toBe(403);

      // Valid token serves mobile scanner page
      const goodResp = await fetch(status.url);
      expect(goodResp.status).toBe(200);
      const html = await goodResp.text();
      expect(html).toContain('Turo Docs Scanner');
      expect(html).toContain('warpReceipt');

      // Upload a cropped receipt JPEG
      const tinyJpg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString('base64');
      const uploadResp = await fetch(
        `http://127.0.0.1:${status.port}/api/upload?token=${status.token}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageDataUrl: `data:image/jpeg;base64,${tinyJpg}`,
            fileName: 'phone-scan-1.jpg',
          }),
        }
      );
      expect(uploadResp.status).toBe(200);
      const uploadJson = (await uploadResp.json()) as { ok: boolean; receiptId: number };
      expect(uploadJson.ok).toBe(true);
      expect(receivedId).toBe(uploadJson.receiptId);
      expect(listReceipts()).toHaveLength(1);
    } finally {
      await server.stop();
    }
  });
});
