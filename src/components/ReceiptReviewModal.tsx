import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Crop,
  Loader2,
  Plus,
  RotateCw,
  Save,
  Sparkles,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  CommitReceiptResult,
  ExtractedReceiptPayload,
  ExtractedTollRow,
  Receipt,
} from '@shared/types';
import { DesktopCropPanel } from './DesktopCropPanel';

interface ReceiptReviewModalProps {
  receipt: Receipt | null;
  onClose: () => void;
  onUpdated: (message?: string) => void;
  autoRunLLM?: boolean;
}

const EMPTY_PAYLOAD: ExtractedReceiptPayload = {
  document_type: 'toll_invoice',
  issuer: '',
  invoice_number: '',
  account_number: '',
  license_plate: '',
  state: 'FL',
  invoice_date: '',
  due_date: '',
  previous_amount_due: null,
  total_amount: null,
  page_number: null,
  total_pages: null,
  transactions: [],
};

export const ReceiptReviewModal: React.FC<ReceiptReviewModalProps> = ({
  receipt,
  onClose,
  onUpdated,
  autoRunLLM = false,
}) => {
  const [currentReceipt, setCurrentReceipt] = useState<Receipt | null>(receipt);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [payload, setPayload] = useState<ExtractedReceiptPayload>(EMPTY_PAYLOAD);
  const [notes, setNotes] = useState('');
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [cropMode, setCropMode] = useState(false);
  const [originalUrl, setOriginalUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!receipt) return;
    setCurrentReceipt(receipt);
    setNotes(receipt.notes || '');
    setError(receipt.error_message || null);
    setZoom(1);
    setRotation(0);
    setCropMode(false);
    setOriginalUrl(null);

    if (receipt.extracted_json) {
      try {
        const parsed = JSON.parse(receipt.extracted_json) as ExtractedReceiptPayload;
        setPayload({
          ...EMPTY_PAYLOAD,
          ...parsed,
          transactions: (parsed.transactions || []).map((t, idx) => ({
            ...t,
            rowKey: t.rowKey || `row-${idx}-${Math.random().toString(36).slice(2, 6)}`,
          })),
        });
      } catch {
        setPayload(EMPTY_PAYLOAD);
      }
    } else {
      setPayload({
        ...EMPTY_PAYLOAD,
        issuer: receipt.issuer || '',
        invoice_number: receipt.invoice_number || '',
        account_number: receipt.account_number || '',
        license_plate: receipt.license_plate || '',
        state: receipt.state || 'FL',
        invoice_date: receipt.invoice_date || '',
        due_date: receipt.due_date || '',
        total_amount: receipt.total_amount,
        page_number: receipt.page_number,
        total_pages: receipt.total_pages,
      });
    }

    window.turoDocs.getReceiptImageDataUrl(receipt.id).then(setImageUrl);
  }, [receipt]);

  const handleProcessLLM = useCallback(
    async (id?: number) => {
      const targetId = id ?? currentReceipt?.id ?? receipt?.id;
      if (!targetId) return;
      setProcessing(true);
      setError(null);
      try {
        const res = await window.turoDocs.processReceiptWithLLM(targetId);
        setCurrentReceipt(res.receipt);
        setPayload({
          ...EMPTY_PAYLOAD,
          ...res.extracted,
          transactions: res.extracted.transactions.map((t, idx) => ({
            ...t,
            rowKey: t.rowKey || `row-${idx}-${Date.now()}`,
          })),
        });
        onUpdated(
          `Extracted ${res.extracted.transactions.length} row(s) via ${res.receipt.llm_provider}`
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setError(msg);
      } finally {
        setProcessing(false);
      }
    },
    [currentReceipt?.id, receipt?.id, onUpdated]
  );

  useEffect(() => {
    if (autoRunLLM && receipt && (receipt.status === 'pending' || receipt.status === 'error')) {
      void handleProcessLLM(receipt.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoRunLLM, receipt?.id]);

  const calculatedSum = useMemo(() => {
    return (
      Math.round(
        payload.transactions.reduce((acc, r) => acc + (Number(r.amount) || 0), 0) * 100
      ) / 100
    );
  }, [payload.transactions]);

  const duplicateCount = useMemo(
    () => payload.transactions.filter((r) => r.is_duplicate).length,
    [payload.transactions]
  );

  if (!receipt || !currentReceipt) return null;

  const handleSaveDraft = async () => {
    setSaving(true);
    setError(null);
    try {
      const updated = await window.turoDocs.saveReceiptDraft(currentReceipt.id, payload, notes);
      setCurrentReceipt(updated);
      onUpdated('Draft saved');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleCommitTolls = async () => {
    setSaving(true);
    setError(null);
    try {
      const res: CommitReceiptResult = await window.turoDocs.commitReceiptTolls(
        currentReceipt.id,
        payload,
        { skipDuplicates, notes }
      );
      setCurrentReceipt(res.receipt);
      onUpdated(
        `Saved ${res.savedCount} toll(s) (${res.mappedToTrip} matched to trips${
          res.skippedDuplicates ? `, ${res.skippedDuplicates} duplicates skipped` : ''
        })`
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const updateField = <K extends keyof ExtractedReceiptPayload>(
    key: K,
    value: ExtractedReceiptPayload[K]
  ) => {
    setPayload((prev) => ({ ...prev, [key]: value }));
  };

  const updateRow = (idx: number, patch: Partial<ExtractedTollRow>) => {
    setPayload((prev) => {
      const next = [...prev.transactions];
      next[idx] = { ...next[idx], ...patch };
      return { ...prev, transactions: next };
    });
  };

  const addRow = () => {
    const newRow: ExtractedTollRow = {
      rowKey: `manual-${Date.now()}`,
      post_date: payload.invoice_date || '',
      agency: payload.transactions[0]?.agency || 'FDOT',
      plaza: '',
      lane: '',
      axle_count: 2,
      transaction_date: payload.invoice_date || new Date().toISOString().slice(0, 10),
      transaction_time: '12:00:00',
      amount: 0,
      transponder: payload.license_plate || '',
      is_duplicate: false,
    };
    setPayload((prev) => ({ ...prev, transactions: [...prev.transactions, newRow] }));
  };

  const removeRow = (idx: number) => {
    setPayload((prev) => ({
      ...prev,
      transactions: prev.transactions.filter((_, i) => i !== idx),
    }));
  };

  const statusPill =
    currentReceipt.status === 'saved'
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
      : currentReceipt.status === 'extracted'
        ? 'bg-amber-50 text-amber-700 border-amber-200'
        : currentReceipt.status === 'error'
          ? 'bg-rose-50 text-rose-700 border-rose-200'
          : 'bg-blue-50 text-blue-700 border-blue-200';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-3 backdrop-blur-[2px]">
      <div className="flex h-[93vh] w-full max-w-[1440px] flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-2xl">
        {/* Compact Header */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5">
          <div className="flex items-center gap-2.5">
            <h2 className="text-[13px] font-semibold text-slate-900">
              Receipt #{currentReceipt.id}
            </h2>
            <span className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[11px] text-slate-600">
              {currentReceipt.file_name}
            </span>
            <span className={`rounded border px-2 py-0.5 text-[10px] font-semibold uppercase ${statusPill}`}>
              {currentReceipt.status}
            </span>
            {currentReceipt.llm_model && (
              <span className="text-[11px] text-slate-400">
                {currentReceipt.llm_provider} / {currentReceipt.llm_model}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => handleProcessLLM()}
              disabled={processing}
              className="flex items-center gap-1.5 rounded-md bg-blue-700 px-3 py-1 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50"
            >
              {processing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              {processing
                ? 'Extracting...'
                : payload.transactions.length > 0
                  ? 'Re-run LLM Vision'
                  : 'Extract with LLM'}
            </button>
            <button
              onClick={onClose}
              className="rounded p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Error banner */}
        {error && (
          <div className="flex items-center gap-2 border-b border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-800">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-600" />
            <span>{error}</span>
          </div>
        )}

        {/* Split Content */}
        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-12">
          {/* Left: macOS Preview-style Neutral Canvas */}
          <div className="flex min-h-0 flex-col border-b border-slate-200 bg-[#E8ECF1] lg:col-span-5 lg:border-b-0 lg:border-r">
            {cropMode && (originalUrl || imageUrl) ? (
              <DesktopCropPanel
                imageDataUrl={originalUrl || imageUrl!}
                onCancel={() => setCropMode(false)}
                onApply={async (croppedDataUrl) => {
                  const updated = await window.turoDocs.replaceReceiptImage(
                    currentReceipt.id,
                    croppedDataUrl
                  );
                  setCurrentReceipt(updated);
                  setImageUrl(croppedDataUrl);
                  setCropMode(false);
                  onUpdated('Receipt cropped & saved');
                }}
              />
            ) : (
              <>
                <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] text-slate-600">
                  <span className="font-medium">Document Image</span>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={async () => {
                        const orig = await window.turoDocs.getReceiptImageDataUrl(
                          currentReceipt.id,
                          'original'
                        );
                        setOriginalUrl(orig || imageUrl);
                        setCropMode(true);
                      }}
                      className="mr-1 flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-blue-700 hover:bg-slate-100"
                    >
                      <Crop className="h-3 w-3" />
                      Re-Crop
                    </button>
                    <button
                      onClick={() => setZoom((z) => Math.max(0.5, Math.round((z - 0.25) * 100) / 100))}
                      className="rounded p-1 hover:bg-slate-200/70"
                      title="Zoom out"
                    >
                      <ZoomOut className="h-3.5 w-3.5" />
                    </button>
                    <span className="w-10 text-center font-mono tabular-nums">
                      {Math.round(zoom * 100)}%
                    </span>
                    <button
                      onClick={() => setZoom((z) => Math.min(3.5, Math.round((z + 0.25) * 100) / 100))}
                      className="rounded p-1 hover:bg-slate-200/70"
                      title="Zoom in"
                    >
                      <ZoomIn className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => setZoom(1)}
                      className="rounded px-1.5 py-0.5 hover:bg-slate-200/70"
                    >
                      Fit
                    </button>
                    <button
                      onClick={() => setRotation((r) => (r + 90) % 360)}
                      className="rounded p-1 hover:bg-slate-200/70"
                      title="Rotate 90°"
                    >
                      <RotateCw className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <div className="flex-1 overflow-auto p-3">
                  {imageUrl ? (
                    <div className="flex min-h-full items-start justify-center">
                      <img
                        src={imageUrl}
                        alt={currentReceipt.file_name}
                        style={{
                          width: `${zoom * 100}%`,
                          maxWidth: zoom === 1 ? '100%' : 'none',
                          transform: `rotate(${rotation}deg)`,
                          transformOrigin: 'center top',
                        }}
                        className="rounded border border-slate-300 bg-white shadow-sm transition-transform duration-150"
                      />
                    </div>
                  ) : (
                    <div className="flex h-full items-center justify-center text-xs text-slate-500">
                      Loading receipt image...
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          {/* Right: Compact Accounting Form & Editable Grid */}
          <div className="flex min-h-0 flex-col bg-white lg:col-span-7">
            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {/* Compact Header Metadata */}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div>
                  <label className="mb-0.5 block text-[10.5px] font-medium text-slate-500">
                    License Plate
                  </label>
                  <input
                    value={payload.license_plate}
                    onChange={(e) => updateField('license_plate', e.target.value.toUpperCase())}
                    placeholder="AW78BM"
                    className="h-7 w-full rounded border border-slate-200 bg-white px-2 font-mono text-xs font-semibold text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-0.5 block text-[10.5px] font-medium text-slate-500">
                    Invoice #
                  </label>
                  <input
                    value={payload.invoice_number}
                    onChange={(e) => updateField('invoice_number', e.target.value)}
                    placeholder="1391904615"
                    className="h-7 w-full rounded border border-slate-200 bg-white px-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-0.5 block text-[10.5px] font-medium text-slate-500">
                    Issuer / Agency
                  </label>
                  <input
                    value={payload.issuer}
                    onChange={(e) => updateField('issuer', e.target.value)}
                    placeholder="FDOT Toll-by-Plate"
                    className="h-7 w-full rounded border border-slate-200 bg-white px-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-0.5 block text-[10.5px] font-medium text-slate-500">
                    Invoice Date
                  </label>
                  <input
                    type="date"
                    value={payload.invoice_date}
                    onChange={(e) => updateField('invoice_date', e.target.value)}
                    className="h-7 w-full rounded border border-slate-200 bg-white px-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-0.5 block text-[10.5px] font-medium text-slate-500">
                    Account #
                  </label>
                  <input
                    value={payload.account_number}
                    onChange={(e) => updateField('account_number', e.target.value)}
                    className="h-7 w-full rounded border border-slate-200 bg-white px-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-0.5 block text-[10.5px] font-medium text-slate-500">
                    State
                  </label>
                  <input
                    value={payload.state}
                    onChange={(e) => updateField('state', e.target.value.toUpperCase())}
                    maxLength={2}
                    className="h-7 w-full rounded border border-slate-200 bg-white px-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-0.5 block text-[10.5px] font-medium text-slate-500">
                    Page
                  </label>
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      value={payload.page_number ?? ''}
                      onChange={(e) =>
                        updateField('page_number', e.target.value ? Number(e.target.value) : null)
                      }
                      placeholder="1"
                      className="h-7 w-full rounded border border-slate-200 bg-white px-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                    <span className="text-xs text-slate-400">/</span>
                    <input
                      type="number"
                      value={payload.total_pages ?? ''}
                      onChange={(e) =>
                        updateField('total_pages', e.target.value ? Number(e.target.value) : null)
                      }
                      placeholder="7"
                      className="h-7 w-full rounded border border-slate-200 bg-white px-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-0.5 block text-[10.5px] font-medium text-slate-500">
                    Due Date
                  </label>
                  <input
                    type="date"
                    value={payload.due_date}
                    onChange={(e) => updateField('due_date', e.target.value)}
                    className="h-7 w-full rounded border border-slate-200 bg-white px-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              {/* Totals Summary Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs">
                <div className="flex items-center gap-4">
                  <span>
                    <span className="text-slate-500">Rows: </span>
                    <strong className="tabular-nums text-slate-900">
                      {payload.transactions.length}
                    </strong>
                  </span>
                  <span>
                    <span className="text-slate-500">Sum: </span>
                    <strong className="font-mono tabular-nums text-emerald-700">
                      ${calculatedSum.toFixed(2)}
                    </strong>
                  </span>
                  {payload.total_amount != null && (
                    <span>
                      <span className="text-slate-500">Printed Total: </span>
                      <strong className="font-mono tabular-nums text-slate-800">
                        ${payload.total_amount.toFixed(2)}
                      </strong>
                    </span>
                  )}
                  {duplicateCount > 0 && (
                    <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">
                      <AlertTriangle className="h-3 w-3" />
                      {duplicateCount} in DB
                    </span>
                  )}
                </div>
                <button
                  onClick={addRow}
                  className="flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                >
                  <Plus className="h-3 w-3" />
                  Add Row
                </button>
              </div>

              {/* Dense Spreadsheet Table */}
              {payload.transactions.length === 0 ? (
                <div className="rounded-md border border-dashed border-slate-300 bg-slate-50/50 py-10 text-center">
                  <Sparkles className="mx-auto mb-1.5 h-6 w-6 text-blue-600/70" />
                  <p className="text-xs font-medium text-slate-700">No toll rows extracted yet</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Click <strong>Extract with LLM</strong> above to parse every line item from this
                    document.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-md border border-slate-200">
                  <table className="w-full text-left text-[11.5px]">
                    <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="px-2 py-1.5">#</th>
                        <th className="px-1.5 py-1.5">Date</th>
                        <th className="px-1.5 py-1.5">Time</th>
                        <th className="px-1.5 py-1.5">Agency</th>
                        <th className="px-1.5 py-1.5">Plaza / Description</th>
                        <th className="px-1.5 py-1.5">Lane</th>
                        <th className="px-1.5 py-1.5 text-right">Amount</th>
                        <th className="px-1.5 py-1.5" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {payload.transactions.map((row, idx) => (
                        <tr
                          key={row.rowKey || idx}
                          className={
                            row.is_duplicate ? 'bg-amber-50/70' : 'hover:bg-slate-50/90'
                          }
                        >
                          <td className="px-2 py-1 font-mono text-[11px] text-slate-400">
                            {idx + 1}
                            {row.is_duplicate && (
                              <span title="Already exists in Tolls DB" className="ml-1 text-amber-600">
                                ●
                              </span>
                            )}
                          </td>
                          <td className="px-1 py-0.5">
                            <input
                              value={row.transaction_date}
                              onChange={(e) => updateRow(idx, { transaction_date: e.target.value })}
                              className="w-24 rounded border border-transparent bg-transparent px-1 py-0.5 font-mono text-slate-800 hover:border-slate-200 focus:border-blue-600 focus:bg-white focus:outline-none"
                            />
                          </td>
                          <td className="px-1 py-0.5">
                            <input
                              value={row.transaction_time}
                              onChange={(e) => updateRow(idx, { transaction_time: e.target.value })}
                              className="w-[74px] rounded border border-transparent bg-transparent px-1 py-0.5 font-mono text-slate-700 hover:border-slate-200 focus:border-blue-600 focus:bg-white focus:outline-none"
                            />
                          </td>
                          <td className="px-1 py-0.5">
                            <input
                              value={row.agency}
                              onChange={(e) => updateRow(idx, { agency: e.target.value })}
                              className="w-14 rounded border border-transparent bg-transparent px-1 py-0.5 text-slate-700 hover:border-slate-200 focus:border-blue-600 focus:bg-white focus:outline-none"
                            />
                          </td>
                          <td className="px-1 py-0.5">
                            <input
                              value={row.plaza}
                              onChange={(e) => updateRow(idx, { plaza: e.target.value })}
                              className="w-full min-w-[180px] rounded border border-transparent bg-transparent px-1 py-0.5 text-slate-800 hover:border-slate-200 focus:border-blue-600 focus:bg-white focus:outline-none"
                            />
                          </td>
                          <td className="px-1 py-0.5">
                            <input
                              value={row.lane}
                              onChange={(e) => updateRow(idx, { lane: e.target.value })}
                              className="w-12 rounded border border-transparent bg-transparent px-1 py-0.5 font-mono text-slate-600 hover:border-slate-200 focus:border-blue-600 focus:bg-white focus:outline-none"
                            />
                          </td>
                          <td className="px-1 py-0.5 text-right">
                            <input
                              type="number"
                              step="0.01"
                              value={row.amount}
                              onChange={(e) =>
                                updateRow(idx, { amount: parseFloat(e.target.value) || 0 })
                              }
                              className="w-16 rounded border border-transparent bg-transparent px-1 py-0.5 text-right font-mono font-semibold tabular-nums text-emerald-700 hover:border-slate-200 focus:border-blue-600 focus:bg-white focus:outline-none"
                            />
                          </td>
                          <td className="px-1 py-0.5 text-right">
                            <button
                              onClick={() => removeRow(idx)}
                              className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                              title="Remove row"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div>
                <label className="mb-0.5 block text-[10.5px] font-medium text-slate-500">
                  Document Notes
                </label>
                <input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional internal note..."
                  className="h-7 w-full rounded border border-slate-200 bg-white px-2.5 text-xs text-slate-800 focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>

            {/* Footer */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-4 py-2.5">
              <label className="flex items-center gap-1.5 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={skipDuplicates}
                  onChange={(e) => setSkipDuplicates(e.target.checked)}
                  className="rounded border-slate-300 text-blue-700"
                />
                Skip duplicates already in DB
              </label>

              <div className="flex items-center gap-2">
                <button
                  onClick={handleSaveDraft}
                  disabled={saving}
                  className="flex items-center gap-1 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  Save Draft
                </button>
                <button
                  onClick={handleCommitTolls}
                  disabled={saving || payload.transactions.length === 0}
                  className="flex items-center gap-1.5 rounded-md bg-emerald-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  {saving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  )}
                  Approve &amp; Save {payload.transactions.length} Toll(s)
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
