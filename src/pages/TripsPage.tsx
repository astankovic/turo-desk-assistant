import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Download,
  FileText,
  Globe,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { Car, ReimbursementStatus, Toll, Trip, TripInput } from '@shared/types';

interface TripsPageProps {
  trips: Trip[];
  cars: Car[];
  onRefresh: () => Promise<void>;
  onOpenTuroBrowser: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const REIMB_STYLES: Record<ReimbursementStatus, string> = {
  none: 'border-slate-200 bg-white text-slate-600',
  pending: 'border-amber-200 bg-amber-50 text-amber-800',
  requested: 'border-blue-200 bg-blue-50 text-blue-800',
  reimbursed: 'border-emerald-200 bg-emerald-50 text-emerald-800',
};

export const TripsPage: React.FC<TripsPageProps> = ({
  trips,
  cars,
  onRefresh,
  onOpenTuroBrowser,
  onNotify,
}) => {
  const [search, setSearch] = useState('');
  const [onlyWithTolls, setOnlyWithTolls] = useState(false);
  const [includeReceiptProof, setIncludeReceiptProof] = useState(true);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [tripTollsMap, setTripTollsMap] = useState<Record<number, Toll[]>>({});
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({
    turo_trip_id: '',
    car_id: '',
    car_name: '',
    license_plate: '',
    guest_name: '',
    start_date: '',
    end_date: '',
    notes: '',
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return trips.filter((tr) => {
      if (onlyWithTolls && !(tr.toll_count && tr.toll_count > 0)) return false;
      if (!q) return true;
      return (
        tr.guest_name.toLowerCase().includes(q) ||
        tr.car_name.toLowerCase().includes(q) ||
        tr.license_plate.toLowerCase().includes(q) ||
        tr.turo_trip_id.toLowerCase().includes(q)
      );
    });
  }, [trips, search, onlyWithTolls]);

  const toggleExpand = async (trip: Trip) => {
    if (expandedId === trip.id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(trip.id);
    const tolls = await window.turoDocs.getTripTolls(trip.id);
    setTripTollsMap((prev) => ({ ...prev, [trip.id]: tolls }));
  };

  const handleImportHtml = async () => {
    const res = await window.turoDocs.importTuroHtml();
    if (res.imported > 0 || res.skipped > 0) {
      await onRefresh();
      onNotify(res.message);
    }
  };

  const handleStatusChange = async (tripId: number, status: ReimbursementStatus) => {
    await window.turoDocs.updateTrip(tripId, { reimbursement_status: status });
    await onRefresh();
  };

  const handleExportPdf = async (trip: Trip) => {
    try {
      const res = await window.turoDocs.exportTripPdf(trip.id, includeReceiptProof);
      if (res.saved) onNotify(`Saved PDF to ${res.path}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleCreateTrip = async (e: React.FormEvent) => {
    e.preventDefault();
    const selectedCar = cars.find((c) => String(c.id) === form.car_id);
    const input: TripInput = {
      turo_trip_id: form.turo_trip_id.trim() || undefined,
      car_id: selectedCar ? selectedCar.id : null,
      car_name: form.car_name.trim() || selectedCar?.name || '',
      license_plate: (form.license_plate.trim() || selectedCar?.license_plate || '').toUpperCase(),
      guest_name: form.guest_name.trim(),
      start_date: form.start_date,
      end_date: form.end_date,
      source: 'manual',
      notes: form.notes.trim(),
    };
    try {
      await window.turoDocs.createTrip(input);
      setModalOpen(false);
      setForm({
        turo_trip_id: '',
        car_id: '',
        car_name: '',
        license_plate: '',
        guest_name: '',
        start_date: '',
        end_date: '',
        notes: '',
      });
      await onRefresh();
      onNotify('Trip added & tolls auto-mapped');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleDeleteTrip = async (trip: Trip) => {
    if (!window.confirm(`Delete trip #${trip.turo_trip_id} (${trip.guest_name})?`)) return;
    await window.turoDocs.deleteTrip(trip.id);
    await onRefresh();
    onNotify(`Deleted trip #${trip.turo_trip_id}`);
  };

  return (
    <div className="space-y-3">
      {/* Compact Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-3 py-2">
        <div className="flex flex-1 flex-wrap items-center gap-3">
          <div className="relative min-w-[210px] flex-1 max-w-xs">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search guest, trip #, vehicle, plate..."
              className="h-7 w-full rounded border border-slate-200 bg-white pl-8 pr-2.5 text-xs text-slate-900 placeholder-slate-400 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <label className="flex items-center gap-1.5 text-[11.5px] text-slate-600">
            <input
              type="checkbox"
              checked={onlyWithTolls}
              onChange={(e) => setOnlyWithTolls(e.target.checked)}
              className="rounded border-slate-300 text-blue-700"
            />
            With tolls only
          </label>
          <label className="flex items-center gap-1.5 text-[11.5px] text-slate-600">
            <input
              type="checkbox"
              checked={includeReceiptProof}
              onChange={(e) => setIncludeReceiptProof(e.target.checked)}
              className="rounded border-slate-300 text-blue-700"
            />
            Attach receipt proof to PDF
          </label>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={onOpenTuroBrowser}
            className="flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-[11.5px] font-medium text-slate-700 hover:bg-slate-50"
          >
            <Globe className="h-3.5 w-3.5 text-sky-600" />
            Sync Turo
          </button>
          <button
            onClick={handleImportHtml}
            className="flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-[11.5px] font-medium text-slate-700 hover:bg-slate-50"
          >
            <FileText className="h-3.5 w-3.5 text-slate-500" />
            Import HTML
          </button>
          <button
            onClick={() => setModalOpen(true)}
            className="flex items-center gap-1 rounded bg-blue-700 px-2.5 py-1 text-[11.5px] font-medium text-white hover:bg-blue-800"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Trip
          </button>
        </div>
      </div>

      {/* Dense Trips Table */}
      <div className="overflow-x-auto rounded-md border border-slate-200 bg-white">
        {filtered.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-400">
            No trips recorded. Use <strong>Sync Turo</strong> or <strong>Import HTML</strong> to load
            your Turo history.
          </div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="w-7 px-2 py-2" />
                <th className="px-2.5 py-2">Dates</th>
                <th className="px-2.5 py-2">Guest / Trip #</th>
                <th className="px-2.5 py-2">Vehicle</th>
                <th className="px-2.5 py-2">Plate</th>
                <th className="px-2.5 py-2 text-right">Tolls</th>
                <th className="px-2.5 py-2">Reimbursement</th>
                <th className="px-3 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((trip) => {
                const isExpanded = expandedId === trip.id;
                const matchedTolls = tripTollsMap[trip.id] || [];
                return (
                  <React.Fragment key={trip.id}>
                    <tr className="hover:bg-slate-50">
                      <td
                        onClick={() => toggleExpand(trip)}
                        className="cursor-pointer px-2 py-1.5 text-slate-400"
                      >
                        {isExpanded ? (
                          <ChevronDown className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5" />
                        )}
                      </td>
                      <td
                        onClick={() => toggleExpand(trip)}
                        className="cursor-pointer whitespace-nowrap px-2.5 py-1.5 font-mono text-[11px] tabular-nums text-slate-700"
                      >
                        {trip.start_date} → {trip.end_date}
                      </td>
                      <td
                        onClick={() => toggleExpand(trip)}
                        className="cursor-pointer px-2.5 py-1.5"
                      >
                        <div className="font-medium text-slate-900">
                          {trip.guest_name || 'Guest'}{' '}
                          <span className="font-mono text-[10.5px] font-normal text-slate-400">
                            #{trip.turo_trip_id}
                          </span>
                        </div>
                        {trip.status !== 'Completed' && (
                          <div className="text-[10.5px] text-amber-700">{trip.status}</div>
                        )}
                      </td>
                      <td className="px-2.5 py-1.5 text-slate-700">
                        <div>{trip.car_name}</div>
                        {trip.notes && (
                          <div className="text-[10.5px] text-slate-400">{trip.notes}</div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-1.5 font-mono text-[11px] font-semibold text-blue-700">
                        {trip.license_plate || '—'}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-1.5 text-right font-mono tabular-nums">
                        <span
                          className={
                            trip.toll_count
                              ? 'font-semibold text-emerald-700'
                              : 'text-slate-400'
                          }
                        >
                          ${(trip.toll_total ?? 0).toFixed(2)}
                        </span>
                        <span className="ml-1 text-[10.5px] text-slate-400">
                          ({trip.toll_count ?? 0})
                        </span>
                      </td>
                      <td className="px-2.5 py-1">
                        <select
                          value={trip.reimbursement_status}
                          onChange={(e) =>
                            handleStatusChange(trip.id, e.target.value as ReimbursementStatus)
                          }
                          className={`h-6 rounded border px-1.5 text-[11px] font-medium focus:outline-none ${
                            REIMB_STYLES[trip.reimbursement_status] || REIMB_STYLES.none
                          }`}
                        >
                          <option value="none">None</option>
                          <option value="pending">Pending</option>
                          <option value="requested">Requested</option>
                          <option value="reimbursed">Reimbursed</option>
                        </select>
                      </td>
                      <td className="whitespace-nowrap px-3 py-1.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            onClick={() => handleExportPdf(trip)}
                            disabled={!trip.toll_count}
                            className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                          >
                            <Download className="h-3 w-3" />
                            PDF
                          </button>
                          <button
                            onClick={() => handleDeleteTrip(trip)}
                            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr className="bg-slate-50/90">
                        <td colSpan={8} className="px-9 py-2.5">
                          {matchedTolls.length === 0 ? (
                            <span className="text-[11px] text-slate-400">
                              No tolls matched to this trip date window.
                            </span>
                          ) : (
                            <table className="w-full text-left text-[11px]">
                              <thead className="border-b border-slate-200 text-[10px] uppercase text-slate-400">
                                <tr>
                                  <th className="py-1">Date</th>
                                  <th className="py-1">Time</th>
                                  <th className="py-1">Agency</th>
                                  <th className="py-1">Plaza</th>
                                  <th className="py-1">Invoice #</th>
                                  <th className="py-1 text-right">Amount</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-200/70">
                                {matchedTolls.map((t) => (
                                  <tr key={t.id}>
                                    <td className="py-1 font-mono text-slate-700">
                                      {t.transaction_date}
                                    </td>
                                    <td className="py-1 font-mono text-slate-500">
                                      {t.transaction_time}
                                    </td>
                                    <td className="py-1 text-slate-600">{t.agency}</td>
                                    <td className="py-1 text-slate-800">{t.plaza}</td>
                                    <td className="py-1 font-mono text-slate-500">
                                      {t.invoice_number || '—'}
                                    </td>
                                    <td className="py-1 text-right font-mono font-semibold text-emerald-700">
                                      ${t.amount.toFixed(2)}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          )}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Compact Add Trip Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={handleCreateTrip}
            className="w-full max-w-md rounded-lg border border-slate-200 bg-white shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5">
              <h2 className="text-[13px] font-semibold text-slate-900">Add Manual Trip</h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-200/70"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5 p-4">
              <div>
                <label className="mb-0.5 block text-[11px] font-medium text-slate-600">
                  Guest Name *
                </label>
                <input
                  required
                  value={form.guest_name}
                  onChange={(e) => setForm({ ...form, guest_name: e.target.value })}
                  className="h-7 w-full rounded border border-slate-200 px-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-0.5 block text-[11px] font-medium text-slate-600">
                  Turo Trip #
                </label>
                <input
                  value={form.turo_trip_id}
                  onChange={(e) => setForm({ ...form, turo_trip_id: e.target.value })}
                  className="h-7 w-full rounded border border-slate-200 px-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-0.5 block text-[11px] font-medium text-slate-600">
                  Start Date *
                </label>
                <input
                  type="date"
                  required
                  value={form.start_date}
                  onChange={(e) => setForm({ ...form, start_date: e.target.value })}
                  className="h-7 w-full rounded border border-slate-200 px-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-0.5 block text-[11px] font-medium text-slate-600">
                  End Date *
                </label>
                <input
                  type="date"
                  required
                  value={form.end_date}
                  onChange={(e) => setForm({ ...form, end_date: e.target.value })}
                  className="h-7 w-full rounded border border-slate-200 px-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-0.5 block text-[11px] font-medium text-slate-600">
                  Vehicle
                </label>
                <select
                  value={form.car_id}
                  onChange={(e) => {
                    const car = cars.find((c) => String(c.id) === e.target.value);
                    setForm({
                      ...form,
                      car_id: e.target.value,
                      car_name: car?.name || form.car_name,
                      license_plate: car?.license_plate || form.license_plate,
                    });
                  }}
                  className="h-7 w-full rounded border border-slate-200 bg-white px-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                >
                  <option value="">Select vehicle...</option>
                  {cars.map((c) => (
                    <option key={c.id} value={String(c.id)}>
                      {c.name} ({c.license_plate})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-0.5 block text-[11px] font-medium text-slate-600">
                  License Plate *
                </label>
                <input
                  required
                  value={form.license_plate}
                  onChange={(e) => setForm({ ...form, license_plate: e.target.value.toUpperCase() })}
                  className="h-7 w-full rounded border border-slate-200 px-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-4 py-2.5">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded bg-blue-700 px-3 py-1 text-xs font-medium text-white hover:bg-blue-800"
              >
                Save Trip
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
