import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import type {
  AppSettings,
  DocumentType,
  ExtractedReceiptPayload,
  ExtractedTollRow,
  LLMProvider,
  ProcessReceiptResult,
} from '../../shared/types';
import { LLM_PROVIDER_PRESETS } from '../../shared/types';
import {
  computeTollFingerprint,
  normalizeDate,
  normalizePlate,
  normalizeTime,
  parseAmount,
} from '../services/parsers';
import { getExistingFingerprints } from '../services/tolls';
import {
  getReceiptById,
  getReceiptImageAbsolutePath,
  saveReceiptExtraction,
  updateReceiptStatus,
} from '../services/receipts';
import { getSettings } from '../services/settings';

export const DEFAULT_EXTRACTION_PROMPT = `You are a precision OCR & structured data extraction engine for car rental (Turo) toll invoices and receipts (such as FDOT Toll-by-Plate, SunPass, E-Pass, GMX, CFX, MDX, parking tickets, and toll booth receipts).

Carefully inspect the ENTIRE document image from top to bottom and extract EVERY header field and EVERY transaction row in the table. Do NOT skip any rows, even if consecutive rows look similar (same plaza/amount on different dates or times).

Return ONLY a valid JSON object matching this exact schema (no markdown, no explanation):
{
  "document_type": "toll_invoice" | "toll_receipt" | "parking_ticket" | "other",
  "issuer": "e.g. FDOT Toll-by-Plate, SunPass, E-Pass, GMX",
  "invoice_number": "string or empty",
  "account_number": "string or empty",
  "license_plate": "license plate from header (uppercase, no spaces) or empty",
  "state": "2-letter state code e.g. FL or empty",
  "invoice_date": "YYYY-MM-DD or empty",
  "due_date": "YYYY-MM-DD or empty",
  "previous_amount_due": number or null,
  "total_amount": number or null,
  "page_number": integer or null,
  "total_pages": integer or null,
  "transactions": [
    {
      "post_date": "YYYY-MM-DD or empty",
      "agency": "e.g. GMX, FDOT, CFX",
      "plaza": "full Description / Plaza Name exactly as printed",
      "lane": "lane code e.g. 63S, 50S or empty",
      "axle_count": integer or null,
      "transaction_date": "YYYY-MM-DD (from Date column — NOT Post Date!)",
      "transaction_time": "HH:MM:SS in 24-hour format (convert AM/PM accurately!)",
      "amount": number (e.g. 1.32, without $ sign),
      "transponder": "transponder or license plate for this row, fallback to header license_plate"
    }
  ]
}

CRITICAL ACCURACY RULES:
1. Read EVERY dollar amount digit-by-digit ($0.50 vs $0.56 vs $1.32 vs $3.00).
2. Use the actual toll transaction Date (not Post Date) for "transaction_date".
3. Convert 12-hour AM/PM times to 24-hour HH:MM:SS (e.g. "09:08:22 PM" -> "21:08:22", "12:15:00 AM" -> "00:15:00").
4. Convert 2-digit years like "01/14/25" to "2025-01-14".
5. If this is a single receipt without a table, return 1 transaction in "transactions".`;

export function parseExtractedJson(rawText: string): ExtractedReceiptPayload {
  let text = rawText.trim();

  // Strip ```json ... ``` fences if present
  const fenceMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) {
    text = fenceMatch[1].trim();
  }

  // Fallback: slice between outermost { and }
  const firstBrace = text.indexOf('{');
  const lastBrace = text.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    text = text.slice(firstBrace, lastBrace + 1);
  }

  const parsed = JSON.parse(text) as Record<string, unknown>;
  const validTypes: DocumentType[] = ['toll_invoice', 'toll_receipt', 'parking_ticket', 'other'];
  const docType = validTypes.includes(parsed.document_type as DocumentType)
    ? (parsed.document_type as DocumentType)
    : 'toll_invoice';

  const headerPlate = normalizePlate(String(parsed.license_plate || ''));
  const rawTxList = Array.isArray(parsed.transactions) ? parsed.transactions : [];

  const transactions: ExtractedTollRow[] = rawTxList.map((item, idx) => {
    const r = (item || {}) as Record<string, unknown>;
    const txDate = normalizeDate(String(r.transaction_date || r.date || ''));
    const postDate = normalizeDate(String(r.post_date || txDate));
    const txTime = normalizeTime(String(r.transaction_time || r.time || ''));
    const plaza = String(r.plaza || r.description || '').trim();
    const agency = String(r.agency || '').trim();
    const lane = String(r.lane || '').trim();
    const transponder = String(r.transponder || headerPlate || '').trim();
    const amount = parseAmount(r.amount as string | number);
    const axleRaw = r.axle_count != null ? Number(r.axle_count) : null;
    const axle_count = axleRaw != null && Number.isFinite(axleRaw) ? axleRaw : null;

    const fingerprint = computeTollFingerprint({
      plateOrTransponder: transponder || headerPlate,
      transaction_date: txDate,
      transaction_time: txTime,
      plaza,
      amount,
    });

    return {
      rowKey: `row-${Date.now()}-${idx}`,
      post_date: postDate,
      agency,
      plaza,
      lane,
      axle_count,
      transaction_date: txDate,
      transaction_time: txTime,
      amount,
      transponder,
      fingerprint,
      is_duplicate: false,
    };
  });

  const numOrNull = (v: unknown): number | null => {
    if (v === null || v === undefined || v === '') return null;
    const n = parseAmount(v as string | number);
    return Number.isFinite(n) ? n : null;
  };
  const intOrNull = (v: unknown): number | null => {
    if (v === null || v === undefined || v === '') return null;
    const n = parseInt(String(v), 10);
    return Number.isFinite(n) ? n : null;
  };

  return {
    document_type: docType,
    issuer: String(parsed.issuer || '').trim(),
    invoice_number: String(parsed.invoice_number || '').trim(),
    account_number: String(parsed.account_number || '').trim(),
    license_plate: headerPlate,
    state: String(parsed.state || '').trim().toUpperCase(),
    invoice_date: normalizeDate(String(parsed.invoice_date || '')),
    due_date: normalizeDate(String(parsed.due_date || '')),
    previous_amount_due: numOrNull(parsed.previous_amount_due),
    total_amount: numOrNull(parsed.total_amount),
    page_number: intOrNull(parsed.page_number),
    total_pages: intOrNull(parsed.total_pages),
    transactions,
  };
}

async function callVisionApi(options: {
  provider: LLMProvider;
  model: string;
  apiKey: string;
  prompt: string;
  base64Image: string;
  mimeType: string;
}): Promise<string> {
  const { provider, model, apiKey, prompt, base64Image, mimeType } = options;
  const dataUrl = `data:${mimeType};base64,${base64Image}`;

  if (provider === 'openrouter' || provider === 'openai' || provider === 'xai') {
    const endpoint =
      provider === 'openrouter'
        ? 'https://openrouter.ai/api/v1/chat/completions'
        : provider === 'xai'
          ? 'https://api.x.ai/v1/chat/completions'
          : 'https://api.openai.com/v1/chat/completions';

    const headers: Record<string, string> = {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    };
    if (provider === 'openrouter') {
      headers['HTTP-Referer'] = 'https://turo-docs.local';
      headers['X-Title'] = 'Turo Docs Desktop';
    }

    const body: Record<string, unknown> = {
      model,
      temperature: 0,
      max_tokens: 8192,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            {
              type: 'image_url',
              image_url: { url: dataUrl, detail: 'high' },
            },
          ],
        },
      ],
    };

    if (provider === 'openai' || provider === 'openrouter') {
      body.response_format = { type: 'json_object' };
    }

    const resp = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });

    const json = (await resp.json()) as {
      choices?: { message?: { content?: string } }[];
      error?: { message?: string };
    };
    if (!resp.ok) {
      throw new Error(json.error?.message || `${provider} API error (HTTP ${resp.status})`);
    }
    const content = json.choices?.[0]?.message?.content;
    if (!content) throw new Error(`${provider} returned an empty response`);
    return content;
  }

  if (provider === 'anthropic') {
    const resp = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        max_tokens: 8192,
        temperature: 0,
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'image',
                source: {
                  type: 'base64',
                  media_type: mimeType,
                  data: base64Image,
                },
              },
              { type: 'text', text: prompt },
            ],
          },
        ],
      }),
    });

    const json = (await resp.json()) as {
      content?: { type: string; text?: string }[];
      error?: { message?: string };
    };
    if (!resp.ok) {
      throw new Error(json.error?.message || `Anthropic API error (HTTP ${resp.status})`);
    }
    const text = (json.content || [])
      .filter((b) => b.type === 'text' && b.text)
      .map((b) => b.text)
      .join('');
    if (!text) throw new Error('Anthropic returned an empty response');
    return text;
  }

  if (provider === 'gemini') {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: prompt },
              { inlineData: { mimeType, data: base64Image } },
            ],
          },
        ],
        generationConfig: {
          temperature: 0,
          responseMimeType: 'application/json',
        },
      }),
    });

    const json = (await resp.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
      error?: { message?: string };
    };
    if (!resp.ok) {
      throw new Error(json.error?.message || `Gemini API error (HTTP ${resp.status})`);
    }
    const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
    if (!text) throw new Error('Gemini returned an empty response');
    return text;
  }

  throw new Error(`Unsupported LLM provider: ${provider}`);
}

export async function processReceiptWithLLM(
  receiptId: number,
  overrideSettings?: AppSettings
): Promise<ProcessReceiptResult> {
  const receipt = getReceiptById(receiptId);
  if (!receipt) throw new Error(`Receipt #${receiptId} not found`);

  const settings = overrideSettings || getSettings();
  const provider = settings.llmProvider;
  const model = settings.llmModel || LLM_PROVIDER_PRESETS[provider].defaultModel;
  const apiKey = (settings.apiKeys[provider] || '').trim();

  if (!apiKey) {
    throw new Error(
      `No API key configured for ${LLM_PROVIDER_PRESETS[provider].label}. Add it in Settings first.`
    );
  }

  const imgPath = getReceiptImageAbsolutePath(receipt, 'cropped');
  if (!imgPath) {
    throw new Error(`Receipt image file not found on disk (${receipt.image_path})`);
  }

  const bytes = readFileSync(imgPath);
  const ext = extname(imgPath).toLowerCase();
  const mimeType =
    ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
  const base64Image = bytes.toString('base64');

  const prompt = settings.customPrompt?.trim()
    ? `${DEFAULT_EXTRACTION_PROMPT}\n\nAdditional user instructions:\n${settings.customPrompt.trim()}`
    : DEFAULT_EXTRACTION_PROMPT;

  updateReceiptStatus(receiptId, 'processing', null);

  try {
    const rawText = await callVisionApi({
      provider,
      model,
      apiKey,
      prompt,
      base64Image,
      mimeType,
    });

    const extracted = parseExtractedJson(rawText);

    // Annotate rows that already exist in DB so reviewer sees duplicate badges
    const fps = extracted.transactions
      .map((t) => t.fingerprint)
      .filter((fp): fp is string => Boolean(fp));
    const existingSet = getExistingFingerprints(fps);
    let duplicateCount = 0;
    for (const tx of extracted.transactions) {
      if (tx.fingerprint && existingSet.has(tx.fingerprint)) {
        tx.is_duplicate = true;
        duplicateCount++;
      }
    }

    const calculatedSum =
      Math.round(extracted.transactions.reduce((acc, t) => acc + t.amount, 0) * 100) / 100;

    const updatedReceipt = saveReceiptExtraction(receiptId, extracted, {
      provider,
      model,
      status: 'extracted',
    });

    return {
      receipt: updatedReceipt,
      extracted,
      duplicateCount,
      calculatedSum,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    updateReceiptStatus(receiptId, 'error', message);
    throw err;
  }
}
