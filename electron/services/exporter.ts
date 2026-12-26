import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { Toll, TollFilter } from '../../shared/types';
import { listCars } from './cars';
import { getTripById, listTrips } from './trips';
import { listTolls } from './tolls';
import { getReceiptById, getReceiptImageAbsolutePath, listReceipts } from './receipts';

function csvEscape(value: string | number | null | undefined): string {
  const s = value == null ? '' : String(value);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildTollsCsv(filter: TollFilter = {}): string {
  const tolls = listTolls(filter);
  const headers = [
    'Transaction Date',
    'Transaction Time',
    'Post Date',
    'License Plate',
    'Transponder',
    'Agency',
    'Plaza / Description',
    'Lane',
    'Invoice #',
    'Amount ($)',
    'Car',
    'Guest',
    'Turo Trip #',
    'Source',
  ];

  const lines = [headers.map(csvEscape).join(',')];
  for (const t of tolls) {
    lines.push(
      [
        t.transaction_date,
        t.transaction_time,
        t.post_date,
        t.license_plate,
        t.transponder,
        t.agency,
        t.plaza,
        t.lane,
        t.invoice_number,
        t.amount.toFixed(2),
        t.car_name || '',
        t.guest_name || '',
        t.turo_trip_id || '',
        t.source,
      ]
        .map(csvEscape)
        .join(',')
    );
  }
  return lines.join('\n');
}

export function buildFullJsonBackup(): string {
  return JSON.stringify(
    {
      exported_at: new Date().toISOString(),
      version: 1,
      cars: listCars(),
      trips: listTrips(),
      tolls: listTolls(),
      receipts: listReceipts(),
    },
    null,
    2
  );
}

/**
 * Generates a Turo-ready Toll Reimbursement PDF for a specific trip.
 * Optionally embeds all unique scanned receipt pages linked to those tolls!
 */
export async function generateTripTollPdf(
  tripId: number,
  includeReceiptImages = true
): Promise<Uint8Array> {
  const trip = getTripById(tripId);
  if (!trip) throw new Error(`Trip ${tripId} not found`);

  const tolls: Toll[] = listTolls({ tripId }).sort((a, b) =>
    `${a.transaction_date} ${a.transaction_time}`.localeCompare(
      `${b.transaction_date} ${b.transaction_time}`
    )
  );

  const pdfDoc = await PDFDocument.create();
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const PAGE_W = 612; // US Letter
  const PAGE_H = 792;
  const MARGIN = 44;

  let page = pdfDoc.addPage([PAGE_W, PAGE_H]);
  let y = PAGE_H - MARGIN;

  const drawText = (
    text: string,
    x: number,
    yPos: number,
    size = 10,
    bold = false,
    color = rgb(0.12, 0.14, 0.2)
  ) => {
    page.drawText(text, {
      x,
      y: yPos,
      size,
      font: bold ? fontBold : fontRegular,
      color,
    });
  };

  // Header Banner
  page.drawRectangle({
    x: MARGIN,
    y: y - 46,
    width: PAGE_W - MARGIN * 2,
    height: 46,
    color: rgb(0.16, 0.2, 0.38),
  });
  drawText('TURO TOLL REIMBURSEMENT STATEMENT', MARGIN + 16, y - 22, 14, true, rgb(1, 1, 1));
  drawText(
    `Trip #${trip.turo_trip_id}  •  Generated ${new Date().toISOString().slice(0, 10)}`,
    MARGIN + 16,
    y - 38,
    9,
    false,
    rgb(0.82, 0.86, 0.98)
  );
  y -= 66;

  // Trip Details Card
  const totalAmount = tolls.reduce((acc, t) => acc + t.amount, 0);
  const infoRows: [string, string][] = [
    ['Guest:', trip.guest_name || 'N/A'],
    ['Vehicle:', trip.car_name || 'N/A'],
    ['License Plate:', trip.license_plate || 'N/A'],
    ['Trip Dates:', `${trip.start_date} to ${trip.end_date}`],
    ['Toll Count:', `${tolls.length} transaction(s)`],
    ['Total Due:', `$${totalAmount.toFixed(2)}`],
  ];

  for (let i = 0; i < infoRows.length; i += 2) {
    const [l1, v1] = infoRows[i];
    const pair2 = infoRows[i + 1];
    drawText(l1, MARGIN, y, 9.5, true, rgb(0.35, 0.4, 0.5));
    drawText(v1, MARGIN + 82, y, 10, false);
    if (pair2) {
      drawText(pair2[0], MARGIN + 275, y, 9.5, true, rgb(0.35, 0.4, 0.5));
      drawText(
        pair2[1],
        MARGIN + 355,
        y,
        pair2[0] === 'Total Due:' ? 11 : 10,
        pair2[0] === 'Total Due:'
      );
    }
    y -= 17;
  }

  y -= 12;

  // Table Header
  const drawTableHeader = () => {
    page.drawRectangle({
      x: MARGIN,
      y: y - 18,
      width: PAGE_W - MARGIN * 2,
      height: 20,
      color: rgb(0.92, 0.94, 0.97),
    });
    drawText('Date', MARGIN + 6, y - 12, 8.5, true);
    drawText('Time', MARGIN + 72, y - 12, 8.5, true);
    drawText('Agency', MARGIN + 128, y - 12, 8.5, true);
    drawText('Toll Plaza / Description', MARGIN + 180, y - 12, 8.5, true);
    drawText('Invoice #', MARGIN + 390, y - 12, 8.5, true);
    drawText('Amount', MARGIN + 474, y - 12, 8.5, true);
    y -= 24;
  };

  drawTableHeader();

  if (tolls.length === 0) {
    drawText('No toll transactions matched to this trip.', MARGIN + 6, y - 6, 10, false, rgb(0.45, 0.48, 0.55));
    y -= 24;
  } else {
    for (let i = 0; i < tolls.length; i++) {
      const t = tolls[i];
      if (y < MARGIN + 55) {
        page = pdfDoc.addPage([PAGE_W, PAGE_H]);
        y = PAGE_H - MARGIN;
        drawTableHeader();
      }
      if (i % 2 === 1) {
        page.drawRectangle({
          x: MARGIN,
          y: y - 14,
          width: PAGE_W - MARGIN * 2,
          height: 18,
          color: rgb(0.97, 0.98, 0.99),
        });
      }
      const plazaTrunc = t.plaza.length > 38 ? `${t.plaza.slice(0, 35)}...` : t.plaza;
      drawText(t.transaction_date, MARGIN + 6, y - 9, 8.5);
      drawText(t.transaction_time.slice(0, 8), MARGIN + 72, y - 9, 8.5);
      drawText(t.agency.slice(0, 10), MARGIN + 128, y - 9, 8.5);
      drawText(plazaTrunc, MARGIN + 180, y - 9, 8.5);
      drawText((t.invoice_number || '').slice(0, 14), MARGIN + 390, y - 9, 8.5);
      drawText(`$${t.amount.toFixed(2)}`, MARGIN + 474, y - 9, 8.5, true);
      y -= 18;
    }

    // Total row
    y -= 4;
    page.drawLine({
      start: { x: MARGIN, y: y + 10 },
      end: { x: PAGE_W - MARGIN, y: y + 10 },
      thickness: 1,
      color: rgb(0.2, 0.25, 0.4),
    });
    drawText('TOTAL TOLL CHARGES', MARGIN + 330, y - 4, 10, true);
    drawText(`$${totalAmount.toFixed(2)}`, MARGIN + 470, y - 4, 11, true, rgb(0.12, 0.35, 0.2));
  }

  // Embed unique scanned receipt images as supporting proof pages
  if (includeReceiptImages) {
    const receiptIds = Array.from(
      new Set(tolls.map((t) => t.receipt_id).filter((rid): rid is number => rid != null))
    );

    for (const rid of receiptIds) {
      const receipt = getReceiptById(rid);
      if (!receipt) continue;
      const imgPath = getReceiptImageAbsolutePath(receipt, 'cropped');
      if (!imgPath) continue;

      try {
        const bytes = readFileSync(imgPath);
        const ext = extname(imgPath).toLowerCase();
        const embedded =
          ext === '.png' ? await pdfDoc.embedPng(bytes) : await pdfDoc.embedJpg(bytes);

        const imgPage = pdfDoc.addPage([PAGE_W, PAGE_H]);
        const caption = `Supporting Document: ${receipt.issuer || 'Toll Invoice'}${
          receipt.invoice_number ? `  •  Invoice #${receipt.invoice_number}` : ''
        }${receipt.page_number ? `  •  Page ${receipt.page_number}` : ''}`;

        imgPage.drawText(caption, {
          x: MARGIN,
          y: PAGE_H - MARGIN + 8,
          size: 9,
          font: fontBold,
          color: rgb(0.25, 0.3, 0.4),
        });

        const maxW = PAGE_W - MARGIN * 2;
        const maxH = PAGE_H - MARGIN * 2 - 20;
        const scale = Math.min(maxW / embedded.width, maxH / embedded.height);
        const drawW = embedded.width * scale;
        const drawH = embedded.height * scale;

        imgPage.drawImage(embedded, {
          x: (PAGE_W - drawW) / 2,
          y: PAGE_H - MARGIN - 12 - drawH,
          width: drawW,
          height: drawH,
        });
      } catch {
        // skip unreadable image without failing whole PDF
      }
    }
  }

  return pdfDoc.save();
}
