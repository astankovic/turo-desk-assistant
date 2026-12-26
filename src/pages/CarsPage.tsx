import React, { useState } from 'react';
import { Car as CarIcon, Edit3, FileSpreadsheet, Plus, Trash2, X } from 'lucide-react';
import type { Car, CarInput } from '@shared/types';

interface CarsPageProps {
  cars: Car[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const EMPTY_FORM = {
  name: '',
  make: '',
  model: '',
  year: '',
  license_plate: '',
  state: 'FL',
  transponders: '',
  notes: '',
};

export const CarsPage: React.FC<CarsPageProps> = ({ cars, onRefresh, onNotify }) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);

  const openNew = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEdit = (car: Car) => {
    setEditingId(car.id);
    setForm({
      name: car.name,
      make: car.make,
      model: car.model,
      year: car.year ? String(car.year) : '',
      license_plate: car.license_plate,
      state: car.state || 'FL',
      transponders: car.transponders.join(', '),
      notes: car.notes,
    });
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload: CarInput = {
      name: form.name.trim() || `${form.year} ${form.make} ${form.model}`.trim() || form.license_plate,
      make: form.make.trim(),
      model: form.model.trim(),
      year: form.year ? Number(form.year) : null,
      license_plate: form.license_plate.trim().toUpperCase(),
      state: form.state.trim().toUpperCase() || 'FL',
      transponders: form.transponders
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      notes: form.notes.trim(),
    };

    try {
      if (editingId) {
        await window.turoDocs.updateCar(editingId, payload);
        onNotify(`Updated ${payload.name} & refreshed mapping`);
      } else {
        await window.turoDocs.createCar(payload);
        onNotify(`Added ${payload.name} & refreshed mapping`);
      }
      setModalOpen(false);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleDelete = async (car: Car) => {
    if (!window.confirm(`Delete ${car.name} (${car.license_plate})?`)) return;
    await window.turoDocs.deleteCar(car.id);
    await onRefresh();
    onNotify(`Deleted ${car.name}`);
  };

  const handleImportTransponders = async () => {
    const res = await window.turoDocs.importTranspondersCsv();
    if (res.imported > 0 || res.skipped > 0) {
      await onRefresh();
      onNotify(res.message);
    }
  };

  return (
    <div className="space-y-3">
      {/* Compact Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-3 py-2">
        <div className="text-xs text-slate-600">
          <strong className="tabular-nums text-slate-900">{cars.length}</strong> vehicle(s) in fleet
          — plates &amp; SunPass transponders automatically match scanned tolls to trips.
        </div>
        <div className="flex items-center gap-1.5">
          <button
            onClick={handleImportTransponders}
            className="flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-[11.5px] font-medium text-slate-700 hover:bg-slate-50"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
            Import Transponders CSV
          </button>
          <button
            onClick={openNew}
            className="flex items-center gap-1 rounded bg-blue-700 px-2.5 py-1 text-[11.5px] font-medium text-white hover:bg-blue-800"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Vehicle
          </button>
        </div>
      </div>

      {/* Dense Fleet Table */}
      {cars.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-md border border-slate-200 bg-white py-14 text-center">
          <CarIcon className="mb-2 h-7 w-7 text-slate-300" />
          <p className="text-xs font-medium text-slate-700">No vehicles registered yet</p>
          <p className="mt-0.5 text-[11px] text-slate-400">
            Add vehicles manually, import a Transponder CSV, or sync them from{' '}
            <strong>Turo Browser</strong>.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-md border border-slate-200 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-3 py-2">Vehicle</th>
                <th className="px-2.5 py-2">License Plate</th>
                <th className="px-2.5 py-2">Transponders</th>
                <th className="px-2.5 py-2 text-right">Trips</th>
                <th className="px-2.5 py-2 text-right">Tolls</th>
                <th className="px-2.5 py-2">Notes</th>
                <th className="px-3 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {cars.map((car) => (
                <tr key={car.id} className="hover:bg-slate-50">
                  <td className="px-3 py-2">
                    <div className="font-medium text-slate-900">{car.name}</div>
                    <div className="text-[10.5px] text-slate-400">
                      {[car.year, car.make, car.model].filter(Boolean).join(' ') || '—'}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-2.5 py-2">
                    <span className="rounded border border-blue-200 bg-blue-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-blue-800">
                      {car.state} • {car.license_plate}
                    </span>
                  </td>
                  <td className="px-2.5 py-2">
                    {car.transponders.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {car.transponders.map((tr) => (
                          <span
                            key={tr}
                            className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10.5px] text-slate-700"
                          >
                            {tr}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-2.5 py-2 text-right font-mono tabular-nums text-slate-700">
                    {car.trip_count ?? 0}
                  </td>
                  <td className="whitespace-nowrap px-2.5 py-2 text-right font-mono tabular-nums">
                    <span className="font-semibold text-emerald-700">
                      ${(car.toll_total ?? 0).toFixed(2)}
                    </span>
                    <span className="ml-1 text-[10.5px] text-slate-400">
                      ({car.toll_count ?? 0})
                    </span>
                  </td>
                  <td className="max-w-[180px] truncate px-2.5 py-2 text-[11px] text-slate-500">
                    {car.notes || '—'}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button
                        onClick={() => openEdit(car)}
                        className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                        title="Edit"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => handleDelete(car)}
                        className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        title="Delete"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Compact Add/Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-md rounded-lg border border-slate-200 bg-white shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5">
              <h2 className="text-[13px] font-semibold text-slate-900">
                {editingId ? 'Edit Vehicle' : 'Add Vehicle'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-200/70"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5 p-4">
              <div className="col-span-2">
                <label className="mb-0.5 block text-[11px] font-medium text-slate-600">
                  Display Name *
                </label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="2023 Toyota Camry"
                  className="h-7 w-full rounded border border-slate-200 px-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-0.5 block text-[11px] font-medium text-slate-600">
                  License Plate *
                </label>
                <input
                  required
                  value={form.license_plate}
                  onChange={(e) => setForm({ ...form, license_plate: e.target.value.toUpperCase() })}
                  placeholder="AW78BM"
                  className="h-7 w-full rounded border border-slate-200 px-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-0.5 block text-[11px] font-medium text-slate-600">State</label>
                <input
                  value={form.state}
                  onChange={(e) => setForm({ ...form, state: e.target.value.toUpperCase() })}
                  maxLength={2}
                  className="h-7 w-full rounded border border-slate-200 px-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-0.5 block text-[11px] font-medium text-slate-600">Make</label>
                <input
                  value={form.make}
                  onChange={(e) => setForm({ ...form, make: e.target.value })}
                  className="h-7 w-full rounded border border-slate-200 px-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-0.5 block text-[11px] font-medium text-slate-600">Model</label>
                <input
                  value={form.model}
                  onChange={(e) => setForm({ ...form, model: e.target.value })}
                  className="h-7 w-full rounded border border-slate-200 px-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-0.5 block text-[11px] font-medium text-slate-600">Year</label>
                <input
                  type="number"
                  value={form.year}
                  onChange={(e) => setForm({ ...form, year: e.target.value })}
                  className="h-7 w-full rounded border border-slate-200 px-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-0.5 block text-[11px] font-medium text-slate-600">
                  Transponders (CSV)
                </label>
                <input
                  value={form.transponders}
                  onChange={(e) => setForm({ ...form, transponders: e.target.value })}
                  placeholder="068075901010"
                  className="h-7 w-full rounded border border-slate-200 px-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div className="col-span-2">
                <label className="mb-0.5 block text-[11px] font-medium text-slate-600">Notes</label>
                <input
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  className="h-7 w-full rounded border border-slate-200 px-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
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
                {editingId ? 'Save Changes' : 'Add Vehicle'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
