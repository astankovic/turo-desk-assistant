import React, { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, RefreshCw, Search, Trash2 } from 'lucide-react';
import type { Car, Toll, TollFilter, Trip } from '@shared/types';

interface TollsPageProps {
  tolls: Toll[];
  cars: Car[];
  trips: Trip[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export const TollsPage: React.FC<TollsPageProps> = ({
  tolls,
  cars,
  trips,
  onRefresh,
  onNotify,
}) => {
  const [search, setSearch] = useState('');
  const [carFilter, setCarFilter] = useState<string>('all');
  const [mappedFilter, setMappedFilter] = useState<'all' | 'mapped' | 'unmapped'>('all');
  const [remapping, setRemapping] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tolls.filter((t) => {
      if (carFilter !== 'all' && String(t.car_id ?? '') !== carFilter) return false;
      if (mappedFilter === 'mapped' && !t.trip_id) return false;
      if (mappedFilter === 'unmapped' && t.trip_id) return false;
      if (!q) return true;
      return (
        t.plaza.toLowerCase().includes(q) ||
        t.agency.toLowerCase().includes(q) ||
        t.license_plate.toLowerCase().includes(q) ||
        t.transponder.toLowerCase().includes(q) ||
        t.invoice_number.toLowerCase().includes(q) ||
        (t.guest_name || '').toLowerCase().includes(q) ||
        (t.car_name || '').toLowerCase().includes(q)
      );
    });
  }, [tolls, search, carFilter, mappedFilter]);

  const totalAmount = useMemo(
    () => Math.round(filtered.reduce((s, t) => s + t.amount, 0) * 100) / 100,
    [filtered]
  );

  const handleImportCsv = async () => {
    const res = await window.turoDocs.importTollsCsv();
    if (res.imported > 0 || res.skipped > 0) {
      await onRefresh();
      onNotify(res.message);
    }
  };

  const handleRemap = async () => {
    setRemapping(true);
    try {
      const res = await window.turoDocs.remapAllTolls();
      await onRefresh();
      onNotify(
        `Mapped ${res.mappedCar}/${res.total} tolls to cars and ${res.mappedTrip}/${res.total} to trips`
      );
    } finally {
      setRemapping(false);
    }
  };

  const handleExportCsv = async () => {
    const filter: TollFilter = {
      search: search || undefined,
      carId: carFilter !== 'all' ? Number(carFilter) : undefined,
      mapped: mappedFilter,
    };
    const res = await window.turoDocs.exportTollsCsv(filter);
    if (res.saved) onNotify(`Exported CSV to ${res.path}`);
  };

  const handleAssignTrip = async (tollId: number, tripIdStr: string) => {
    const tripId = tripIdStr ? Number(tripIdStr) : null;
    await window.turoDocs.updateToll(tollId, { trip_id: tripId });
    await onRefresh();
  };

  const handleDelete = async (id: number) => {
    if (!window.confirm('Delete this toll transaction?')) return;
    await window.turoDocs.deleteToll(id);
    await onRefresh();
  };

  return (
    <div className="space-y-3">
      {/* Compact Unified Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-3 py-2">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative min-w-[210px] flex-1 max-w-xs">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search plate, plaza, invoice, guest..."
              className="h-7 w-full rounded border border-slate-200 bg-white pl-8 pr-2.5 text-xs text-slate-900 placeholder-slate-400 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <select
            value={carFilter}
            onChange={(e) => setCarFilter(e.target.value)}
            className="h-7 rounded border border-slate-200 bg-white px-2 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
          >
            <option value="all">All Vehicles</option>
            {cars.map((c) => (
              <option key={c.id} value={String(c.id)}>
                {c.name} ({c.license_plate})
              </option>
            ))}
          </select>
          <select
            value={mappedFilter}
            onChange={(e) => setMappedFilter(e.target.value as 'all' | 'mapped' | 'unmapped')}
            className="h-7 rounded border border-slate-200 bg-white px-2 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
          >
            <option value="all">All Statuses</option>
            <option value="mapped">Mapped to Trip</option>
            <option value="unmapped">Unmapped Only</option>
          </select>
          <div className="ml-1 text-xs text-slate-500">
            <strong className="tabular-nums text-slate-800">{filtered.length}</strong> rows •{' '}
            <strong className="font-mono tabular-nums text-emerald-700">
              ${totalAmount.toFixed(2)}
            </strong>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={handleRemap}
            disabled={remapping}
            className="flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-[11.5px] font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3 w-3 ${remapping ? 'animate-spin' : ''}`} />
            Auto-Map
          </button>
          <button
            onClick={handleImportCsv}
            className="flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-[11.5px] font-medium text-slate-700 hover:bg-slate-50"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
            Import CSV
          </button>
          <button
            onClick={handleExportCsv}
            className="flex items-center gap-1 rounded bg-blue-700 px-2.5 py-1 text-[11.5px] font-medium text-white hover:bg-blue-800"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {/* Dense Ledger Table */}
      <div className="overflow-x-auto rounded-md border border-slate-200 bg-white">
        <table className="w-full text-left text-[11.5px]">
          <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-3 py-2">Date</th>
              <th className="px-2 py-2">Time</th>
              <th className="px-2.5 py-2">Plate / Tag</th>
              <th className="px-2 py-2">Agency</th>
              <th className="px-2.5 py-2">Plaza / Description</th>
              <th className="px-2 py-2">Invoice #</th>
              <th className="px-2.5 py-2">Vehicle</th>
              <th className="px-2.5 py-2">Trip Assignment</th>
              <th className="px-2.5 py-2 text-right">Amount</th>
              <th className="px-2 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={10} className="px-4 py-12 text-center text-xs text-slate-400">
                  No toll transactions match your filter.
                </td>
              </tr>
            ) : (
              filtered.map((t) => (
                <tr key={t.id} className="hover:bg-slate-50">
                  <td className="whitespace-nowrap px-3 py-1.5 font-mono tabular-nums text-slate-800">
                    {t.transaction_date}
                  </td>
                  <td className="whitespace-nowrap px-2 py-1.5 font-mono tabular-nums text-slate-500">
                    {t.transaction_time}
                  </td>
                  <td className="whitespace-nowrap px-2.5 py-1.5 font-mono font-semibold text-blue-700">
                    {t.license_plate || t.transponder || '—'}
                  </td>
                  <td className="whitespace-nowrap px-2 py-1.5 text-slate-600">{t.agency || '—'}</td>
                  <td className="max-w-[230px] truncate px-2.5 py-1.5 text-slate-800" title={t.plaza}>
                    {t.plaza}
                  </td>
                  <td className="whitespace-nowrap px-2 py-1.5 font-mono text-slate-500">
                    {t.invoice_number || '—'}
                  </td>
                  <td className="whitespace-nowrap px-2.5 py-1.5 text-slate-700">
                    {t.car_name || <span className="text-slate-400">Unmatched</span>}
                  </td>
                  <td className="px-2.5 py-1">
                    <select
                      value={t.trip_id ? String(t.trip_id) : ''}
                      onChange={(e) => handleAssignTrip(t.id, e.target.value)}
                      className={`h-6 max-w-[195px] rounded border px-1.5 text-[11px] focus:outline-none ${
                        t.trip_id
                          ? 'border-emerald-200 bg-emerald-50 font-medium text-emerald-800'
                          : 'border-slate-200 bg-white text-slate-500'
                      }`}
                    >
                      <option value="">— Unmapped —</option>
                      {trips.map((tr) => (
                        <option key={tr.id} value={String(tr.id)}>
                          {tr.guest_name} ({tr.start_date} → {tr.end_date}) [{tr.license_plate}]
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="whitespace-nowrap px-2.5 py-1.5 text-right font-mono font-semibold tabular-nums text-slate-900">
                    ${t.amount.toFixed(2)}
                  </td>
                  <td className="px-2 py-1.5 text-right">
                    <button
                      onClick={() => handleDelete(t.id)}
                      className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
