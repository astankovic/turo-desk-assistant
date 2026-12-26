import React, { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  Car,
  FileSpreadsheet,
  FileText,
  Globe,
  QrCode,
  Receipt as ReceiptIcon,
  Upload,
} from 'lucide-react';
import type { DashboardStats, Receipt } from '@shared/types';

interface DashboardPageProps {
  stats: DashboardStats | null;
  onOpenScanModal: () => void;
  onNavigate: (tab: string) => void;
  onOpenReceipt: (receipt: Receipt) => void;
  onUploadReceipts: () => void;
  onImportTollsCsv: () => void;
  onImportTuroHtml: () => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  stats,
  onOpenScanModal,
  onNavigate,
  onOpenReceipt,
  onUploadReceipts,
  onImportTollsCsv,
  onImportTuroHtml,
}) => {
  const [thumbs, setThumbs] = useState<Record<number, string>>({});

  useEffect(() => {
    if (!stats?.recentReceipts) return;
    for (const r of stats.recentReceipts) {
      if (!thumbs[r.id]) {
        window.turoDocs.getReceiptImageDataUrl(r.id).then((url) => {
          if (url) setThumbs((p) => ({ ...p, [r.id]: url }));
        });
      }
    }
  }, [stats?.recentReceipts, thumbs]);

  return (
    <div className="space-y-4">
      {/* Compact 4-Column KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <button
          onClick={() => onNavigate('receipts')}
          className="rounded-md border border-slate-200 bg-white p-3.5 text-left transition hover:border-slate-300"
        >
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
            <span>Receipt Queue</span>
            <ArrowUpRight className="h-3.5 w-3.5 text-slate-400" />
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-mono text-xl font-semibold tabular-nums text-slate-900">
              {stats?.totalReceipts ?? 0}
            </span>
            <span className="text-[11px] text-slate-400">total</span>
          </div>
          <div className="mt-1.5 flex items-center gap-2 text-[11px]">
            <span className="rounded bg-blue-50 px-1.5 py-0.5 font-medium text-blue-700">
              {stats?.pendingReceipts ?? 0} pending
            </span>
            <span className="rounded bg-amber-50 px-1.5 py-0.5 font-medium text-amber-700">
              {stats?.extractedReceipts ?? 0} review
            </span>
          </div>
        </button>

        <button
          onClick={() => onNavigate('tolls')}
          className="rounded-md border border-slate-200 bg-white p-3.5 text-left transition hover:border-slate-300"
        >
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
            <span>Total Tolls Logged</span>
            <ArrowUpRight className="h-3.5 w-3.5 text-slate-400" />
          </div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-900">
            ${(stats?.totalTollAmount ?? 0).toFixed(2)}
          </div>
          <p className="mt-1.5 text-[11px] text-slate-500">
            {stats?.totalTolls ?? 0} rows • {stats?.mappedTollCount ?? 0} matched to trips
          </p>
        </button>

        <button
          onClick={() => onNavigate('tolls')}
          className="rounded-md border border-slate-200 bg-white p-3.5 text-left transition hover:border-slate-300"
        >
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
            <span>Unmapped Tolls</span>
            <ArrowUpRight className="h-3.5 w-3.5 text-slate-400" />
          </div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-amber-700">
            ${(stats?.unmappedTollAmount ?? 0).toFixed(2)}
          </div>
          <p className="mt-1.5 text-[11px] text-slate-500">
            {stats?.unmappedTollCount ?? 0} transaction(s) awaiting trip match
          </p>
        </button>

        <button
          onClick={() => onNavigate('trips')}
          className="rounded-md border border-slate-200 bg-white p-3.5 text-left transition hover:border-slate-300"
        >
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
            <span>Pending Reimbursement</span>
            <ArrowUpRight className="h-3.5 w-3.5 text-slate-400" />
          </div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-emerald-700">
            ${(stats?.pendingReimbursementAmount ?? 0).toFixed(2)}
          </div>
          <p className="mt-1.5 text-[11px] text-slate-500">
            {stats?.pendingReimbursementTrips ?? 0} trip(s) • {stats?.carCount ?? 0} cars /{' '}
            {stats?.tripCount ?? 0} trips
          </p>
        </button>
      </div>

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Recent Receipts Table */}
        <div className="overflow-hidden rounded-md border border-slate-200 bg-white lg:col-span-8">
          <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50/70 px-3.5 py-2">
            <h2 className="text-xs font-semibold text-slate-800">Recent Scanned Receipts</h2>
            <button
              onClick={() => onNavigate('receipts')}
              className="text-[11px] font-medium text-blue-700 hover:underline"
            >
              View all →
            </button>
          </div>

          {!stats?.recentReceipts.length ? (
            <div className="flex flex-col items-center justify-center py-10 text-center">
              <ReceiptIcon className="mb-1.5 h-6 w-6 text-slate-300" />
              <p className="text-xs font-medium text-slate-600">No receipts scanned yet</p>
              <p className="mt-0.5 text-[11px] text-slate-400">
                Use <strong>Scan Receipts</strong> in the top bar or import photos from your Mac.
              </p>
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50/40 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-3 py-1.5">Document</th>
                  <th className="px-2.5 py-1.5">Plate</th>
                  <th className="px-2.5 py-1.5">Invoice #</th>
                  <th className="px-2.5 py-1.5">Status</th>
                  <th className="px-2.5 py-1.5 text-right">Tolls</th>
                  <th className="px-3 py-1.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {stats.recentReceipts.map((r) => (
                  <tr
                    key={r.id}
                    onClick={() => onOpenReceipt(r)}
                    className="cursor-pointer hover:bg-slate-50"
                  >
                    <td className="px-3 py-1.5">
                      <div className="flex items-center gap-2.5">
                        {thumbs[r.id] ? (
                          <img
                            src={thumbs[r.id]}
                            alt={r.file_name}
                            className="h-8 w-6 rounded border border-slate-200 object-cover"
                          />
                        ) : (
                          <div className="flex h-8 w-6 items-center justify-center rounded border border-slate-200 bg-slate-50 text-slate-400">
                            <ReceiptIcon className="h-3 w-3" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="truncate font-medium text-slate-900">
                            {r.issuer || r.file_name}
                          </div>
                          <div className="text-[10.5px] text-slate-400">#{r.id} • {r.created_at}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-2.5 py-1.5 font-mono text-[11px] font-semibold text-slate-700">
                      {r.license_plate || '—'}
                    </td>
                    <td className="px-2.5 py-1.5 font-mono text-[11px] text-slate-500">
                      {r.invoice_number || '—'}
                    </td>
                    <td className="px-2.5 py-1.5">
                      <span
                        className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                          r.status === 'saved'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : r.status === 'extracted'
                              ? 'border-amber-200 bg-amber-50 text-amber-700'
                              : r.status === 'error'
                                ? 'border-rose-200 bg-rose-50 text-rose-700'
                                : 'border-blue-200 bg-blue-50 text-blue-700'
                        }`}
                      >
                        {r.status}
                      </span>
                    </td>
                    <td className="px-2.5 py-1.5 text-right font-mono tabular-nums text-slate-700">
                      {r.toll_count ? `$${(r.toll_sum ?? 0).toFixed(2)} (${r.toll_count})` : '—'}
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      <span className="text-[11px] font-medium text-blue-700">Open</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Compact Quick Workflow Actions */}
        <div className="overflow-hidden rounded-md border border-slate-200 bg-white lg:col-span-4">
          <div className="border-b border-slate-200 bg-slate-50/70 px-3.5 py-2">
            <h2 className="text-xs font-semibold text-slate-800">Workflow Shortcuts</h2>
          </div>
          <div className="divide-y divide-slate-100">
            <button
              onClick={onOpenScanModal}
              className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs text-slate-700 hover:bg-slate-50"
            >
              <span className="flex items-center gap-2.5 font-medium">
                <QrCode className="h-3.5 w-3.5 text-blue-700" />
                Scan Paper Mail via Phone QR
              </span>
              <ArrowUpRight className="h-3.5 w-3.5 text-slate-400" />
            </button>
            <button
              onClick={() => onNavigate('turo-browser')}
              className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs text-slate-700 hover:bg-slate-50"
            >
              <span className="flex items-center gap-2.5 font-medium">
                <Globe className="h-3.5 w-3.5 text-sky-600" />
                Open Turo Browser &amp; Sync Trips
              </span>
              <ArrowUpRight className="h-3.5 w-3.5 text-slate-400" />
            </button>
            <button
              onClick={onUploadReceipts}
              className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs text-slate-700 hover:bg-slate-50"
            >
              <span className="flex items-center gap-2.5 font-medium">
                <Upload className="h-3.5 w-3.5 text-slate-500" />
                Import Receipt Images from Mac
              </span>
              <ArrowUpRight className="h-3.5 w-3.5 text-slate-400" />
            </button>
            <button
              onClick={onImportTollsCsv}
              className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs text-slate-700 hover:bg-slate-50"
            >
              <span className="flex items-center gap-2.5 font-medium">
                <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
                Import SunPass / E-Pass CSV
              </span>
              <ArrowUpRight className="h-3.5 w-3.5 text-slate-400" />
            </button>
            <button
              onClick={onImportTuroHtml}
              className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs text-slate-700 hover:bg-slate-50"
            >
              <span className="flex items-center gap-2.5 font-medium">
                <FileText className="h-3.5 w-3.5 text-slate-500" />
                Import Saved Turo HTML
              </span>
              <ArrowUpRight className="h-3.5 w-3.5 text-slate-400" />
            </button>
            <button
              onClick={() => onNavigate('cars')}
              className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs text-slate-700 hover:bg-slate-50"
            >
              <span className="flex items-center gap-2.5 font-medium">
                <Car className="h-3.5 w-3.5 text-slate-500" />
                Manage Fleet &amp; Transponders
              </span>
              <ArrowUpRight className="h-3.5 w-3.5 text-slate-400" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
