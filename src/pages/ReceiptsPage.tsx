import React, { useEffect, useState } from 'react';
import {
  CheckSquare,
  Eye,
  LayoutGrid,
  List,
  Loader2,
  QrCode,
  Receipt as ReceiptIcon,
  Sparkles,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import type { Receipt, ReceiptStatus } from '@shared/types';

interface ReceiptsPageProps {
  receipts: Receipt[];
  onRefresh: () => Promise<void>;
  onOpenScanModal: () => void;
  onOpenReceipt: (receipt: Receipt, autoRun?: boolean) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const FILTERS: { id: ReceiptStatus | 'all'; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'pending', label: 'Pending' },
  { id: 'extracted', label: 'Needs Review' },
  { id: 'saved', label: 'Saved' },
  { id: 'error', label: 'Errors' },
];

export const ReceiptsPage: React.FC<ReceiptsPageProps> = ({
  receipts,
  onRefresh,
  onOpenScanModal,
  onOpenReceipt,
  onNotify,
}) => {
  const [statusFilter, setStatusFilter] = useState<ReceiptStatus | 'all'>('all');
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('table');
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [thumbs, setThumbs] = useState<Record<number, string>>({});
  const [batchProgress, setBatchProgress] = useState<{ current: number; total: number } | null>(
    null
  );
  const [dragOver, setDragOver] = useState(false);

  const filtered = receipts.filter((r) =>
    statusFilter === 'all' ? true : r.status === statusFilter
  );

  useEffect(() => {
    for (const r of filtered) {
      if (!thumbs[r.id]) {
        window.turoDocs.getReceiptImageDataUrl(r.id).then((url) => {
          if (url) setThumbs((p) => ({ ...p, [r.id]: url }));
        });
      }
    }
  }, [filtered, thumbs]);

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === filtered.length && filtered.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filtered.map((r) => r.id)));
    }
  };

  const handleUploadDialog = async () => {
    const added = await window.turoDocs.uploadReceiptFiles();
    if (added.length > 0) {
      await onRefresh();
      onNotify(`Imported ${added.length} receipt image(s)`);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const files = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith('image/'));
    if (files.length === 0) return;

    let count = 0;
    for (const file of files) {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      await window.turoDocs.importReceiptDataUrl({
        dataUrl,
        fileName: file.name,
        source: 'desktop_upload',
      });
      count++;
    }
    await onRefresh();
    onNotify(`Dropped ${count} receipt image(s) into queue`);
  };

  const handleBatchProcess = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setBatchProgress({ current: 0, total: ids.length });
    let ok = 0;
    let fail = 0;

    for (let i = 0; i < ids.length; i++) {
      setBatchProgress({ current: i + 1, total: ids.length });
      try {
        await window.turoDocs.processReceiptWithLLM(ids[i]);
        ok++;
      } catch {
        fail++;
      }
      await onRefresh();
    }

    setBatchProgress(null);
    setSelectedIds(new Set());
    onNotify(
      `Batch LLM finished: ${ok} extracted${fail ? `, ${fail} failed` : ''}`,
      fail > 0 && ok === 0 ? 'error' : 'success'
    );
  };

  const handleDelete = async (r: Receipt) => {
    if (!window.confirm(`Delete Receipt #${r.id} (${r.file_name})?`)) return;
    await window.turoDocs.deleteReceipt(r.id, false);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(r.id);
      return next;
    });
    await onRefresh();
    onNotify(`Deleted receipt #${r.id}`);
  };

  const getRowCount = (r: Receipt) => {
    if (r.toll_count) return r.toll_count;
    if (r.extracted_json) {
      try {
        const parsed = JSON.parse(r.extracted_json) as { transactions?: unknown[] };
        return parsed.transactions?.length || 0;
      } catch {
        return 0;
      }
    }
    return 0;
  };

  const badgeClass = (status: ReceiptStatus) =>
    status === 'saved'
      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
      : status === 'extracted'
        ? 'border-amber-200 bg-amber-50 text-amber-700'
        : status === 'error'
          ? 'border-rose-200 bg-rose-50 text-rose-700'
          : 'border-blue-200 bg-blue-50 text-blue-700';

  return (
    <div
      className="space-y-3"
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={handleDrop}
    >
      {/* Compact Single-Row Filter & Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-3 py-2">
        <div className="flex flex-wrap items-center gap-1">
          {FILTERS.map((f) => {
            const count =
              f.id === 'all'
                ? receipts.length
                : receipts.filter((r) => r.status === f.id).length;
            return (
              <button
                key={f.id}
                onClick={() => setStatusFilter(f.id)}
                className={`rounded px-2.5 py-1 text-[11.5px] font-medium transition ${
                  statusFilter === f.id
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {f.label} <span className="ml-0.5 font-mono text-[10.5px] opacity-75">({count})</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5">
          {selectedIds.size > 0 && (
            <button
              onClick={handleBatchProcess}
              disabled={Boolean(batchProgress)}
              className="flex items-center gap-1 rounded bg-amber-600 px-2.5 py-1 text-[11.5px] font-medium text-white hover:bg-amber-700 disabled:opacity-50"
            >
              {batchProgress ? (
                <>
                  <Loader2 className="h-3 w-3 animate-spin" />
                  {batchProgress.current}/{batchProgress.total}
                </>
              ) : (
                <>
                  <Sparkles className="h-3 w-3" />
                  Extract {selectedIds.size} Selected
                </>
              )}
            </button>
          )}
          <button
            onClick={handleUploadDialog}
            className="flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-[11.5px] font-medium text-slate-700 hover:bg-slate-50"
          >
            <Upload className="h-3.5 w-3.5 text-slate-500" />
            Import
          </button>
          <button
            onClick={onOpenScanModal}
            className="flex items-center gap-1 rounded bg-blue-700 px-2.5 py-1 text-[11.5px] font-medium text-white hover:bg-blue-800"
          >
            <QrCode className="h-3.5 w-3.5" />
            Scan QR
          </button>
          <div className="ml-1 flex rounded border border-slate-200 p-0.5">
            <button
              onClick={() => setViewMode('table')}
              className={`rounded p-1 ${
                viewMode === 'table' ? 'bg-slate-100 text-slate-900' : 'text-slate-400 hover:text-slate-700'
              }`}
              title="Compact table view"
            >
              <List className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => setViewMode('grid')}
              className={`rounded p-1 ${
                viewMode === 'grid' ? 'bg-slate-100 text-slate-900' : 'text-slate-400 hover:text-slate-700'
              }`}
              title="Thumbnail grid view"
            >
              <LayoutGrid className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {dragOver && (
        <div className="rounded-md border-2 border-dashed border-blue-500 bg-blue-50 py-6 text-center text-xs font-semibold text-blue-700">
          Drop receipt images here to add to queue
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-md border border-slate-200 bg-white py-14 text-center">
          <ReceiptIcon className="mb-2 h-7 w-7 text-slate-300" />
          <p className="text-xs font-medium text-slate-700">No receipts in this view</p>
          <p className="mt-0.5 text-[11px] text-slate-400">
            Scan a paper toll invoice via QR or drag &amp; drop photos directly into this window.
          </p>
        </div>
      ) : viewMode === 'table' ? (
        /* High-Density Business Table View */
        <div className="overflow-x-auto rounded-md border border-slate-200 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="w-8 px-2.5 py-2">
                  <button onClick={toggleSelectAll} className="text-slate-400 hover:text-slate-700">
                    {selectedIds.size === filtered.length && filtered.length > 0 ? (
                      <CheckSquare className="h-3.5 w-3.5 text-blue-700" />
                    ) : (
                      <Square className="h-3.5 w-3.5" />
                    )}
                  </button>
                </th>
                <th className="px-2 py-2">Document</th>
                <th className="px-2.5 py-2">Plate</th>
                <th className="px-2.5 py-2">Invoice #</th>
                <th className="px-2.5 py-2">Page</th>
                <th className="px-2.5 py-2">Status</th>
                <th className="px-2.5 py-2 text-right">Rows / Sum</th>
                <th className="px-2.5 py-2">Added</th>
                <th className="px-3 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((r) => {
                const isSelected = selectedIds.has(r.id);
                const rowCount = getRowCount(r);
                return (
                  <tr
                    key={r.id}
                    className={isSelected ? 'bg-blue-50/60' : 'hover:bg-slate-50'}
                  >
                    <td className="px-2.5 py-1.5">
                      <button onClick={() => toggleSelect(r.id)}>
                        {isSelected ? (
                          <CheckSquare className="h-3.5 w-3.5 text-blue-700" />
                        ) : (
                          <Square className="h-3.5 w-3.5 text-slate-300 hover:text-slate-500" />
                        )}
                      </button>
                    </td>
                    <td className="px-2 py-1.5">
                      <div
                        onClick={() => onOpenReceipt(r, false)}
                        className="flex cursor-pointer items-center gap-2.5"
                      >
                        {thumbs[r.id] ? (
                          <img
                            src={thumbs[r.id]}
                            alt={r.file_name}
                            className="h-9 w-7 rounded border border-slate-200 object-cover"
                          />
                        ) : (
                          <div className="flex h-9 w-7 items-center justify-center rounded border border-slate-200 bg-slate-50 text-slate-400">
                            <ReceiptIcon className="h-3.5 w-3.5" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="truncate font-medium text-slate-900">
                            {r.issuer || r.file_name}
                          </div>
                          <div className="truncate text-[10.5px] text-slate-400">
                            #{r.id} • {r.source === 'phone_scan' ? 'Phone QR' : 'Mac Import'}
                            {r.error_message && (
                              <span className="ml-1.5 text-rose-600">— {r.error_message}</span>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-1.5 font-mono text-[11px] font-semibold text-slate-800">
                      {r.license_plate || '—'}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-1.5 font-mono text-[11px] text-slate-600">
                      {r.invoice_number || '—'}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-1.5 font-mono text-[11px] text-slate-500">
                      {r.page_number ? `${r.page_number}${r.total_pages ? `/${r.total_pages}` : ''}` : '—'}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-1.5">
                      <span
                        className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${badgeClass(
                          r.status
                        )}`}
                      >
                        {r.status}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-1.5 text-right font-mono tabular-nums text-slate-700">
                      {rowCount > 0 ? (
                        <span>
                          {rowCount} {r.toll_sum ? `• $${r.toll_sum.toFixed(2)}` : 'rows'}
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-1.5 font-mono text-[11px] text-slate-500">
                      {r.created_at.slice(0, 16)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        {r.status === 'pending' || r.status === 'error' ? (
                          <button
                            onClick={() => onOpenReceipt(r, true)}
                            className="inline-flex items-center gap-1 rounded bg-blue-700 px-2 py-1 text-[11px] font-medium text-white hover:bg-blue-800"
                          >
                            <Sparkles className="h-3 w-3" />
                            Extract
                          </button>
                        ) : (
                          <button
                            onClick={() => onOpenReceipt(r, false)}
                            className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                          >
                            <Eye className="h-3 w-3" />
                            {r.status === 'extracted' ? 'Review' : 'Open'}
                          </button>
                        )}
                        <button
                          onClick={() => handleDelete(r)}
                          className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          title="Delete"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        /* Compact Thumbnail Grid View */
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
          {filtered.map((r) => {
            const isSelected = selectedIds.has(r.id);
            return (
              <div
                key={r.id}
                className={`flex flex-col overflow-hidden rounded-md border bg-white ${
                  isSelected ? 'border-blue-600 ring-1 ring-blue-600/20' : 'border-slate-200'
                }`}
              >
                <div className="relative flex h-36 items-center justify-center bg-[#E8ECF1]">
                  {thumbs[r.id] ? (
                    <img
                      src={thumbs[r.id]}
                      alt={r.file_name}
                      onClick={() => onOpenReceipt(r, false)}
                      className="h-full w-full cursor-pointer object-cover object-top"
                    />
                  ) : (
                    <ReceiptIcon className="h-7 w-7 text-slate-400" />
                  )}
                  <button
                    onClick={() => toggleSelect(r.id)}
                    className="absolute left-2 top-2 rounded bg-white/90 p-1 shadow-xs"
                  >
                    {isSelected ? (
                      <CheckSquare className="h-3.5 w-3.5 text-blue-700" />
                    ) : (
                      <Square className="h-3.5 w-3.5 text-slate-400" />
                    )}
                  </button>
                  <span
                    className={`absolute right-2 top-2 rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${badgeClass(
                      r.status
                    )}`}
                  >
                    {r.status}
                  </span>
                </div>
                <div className="p-2.5 text-xs">
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate font-semibold text-slate-900">
                      {r.issuer || r.file_name}
                    </span>
                    <span className="font-mono text-[10.5px] text-slate-400">#{r.id}</span>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                    <span className="font-mono font-medium text-slate-700">
                      {r.license_plate || 'No plate'}
                    </span>
                    <span>{getRowCount(r)} rows</span>
                  </div>
                  <div className="mt-2.5 flex items-center gap-1.5">
                    <button
                      onClick={() =>
                        onOpenReceipt(r, r.status === 'pending' || r.status === 'error')
                      }
                      className="flex-1 rounded bg-blue-700 py-1 text-[11px] font-medium text-white hover:bg-blue-800"
                    >
                      {r.status === 'pending' || r.status === 'error' ? 'Extract' : 'Open'}
                    </button>
                    <button
                      onClick={() => handleDelete(r)}
                      className="rounded border border-slate-200 p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
