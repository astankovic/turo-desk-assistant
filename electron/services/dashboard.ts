import { queryOne } from '../db/index';
import type { DashboardStats } from '../../shared/types';
import { listReceipts } from './receipts';

export function getDashboardStats(): DashboardStats {
  const receiptStats = queryOne<{
    total: number;
    pending: number;
    extracted: number;
    saved: number;
  }>(`
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN status IN ('pending', 'processing', 'error') THEN 1 ELSE 0 END) AS pending,
      SUM(CASE WHEN status = 'extracted' THEN 1 ELSE 0 END) AS extracted,
      SUM(CASE WHEN status = 'saved' THEN 1 ELSE 0 END) AS saved
    FROM receipts
  `);

  const tollStats = queryOne<{
    total_count: number;
    total_amount: number;
    mapped_count: number;
    mapped_amount: number;
    unmapped_count: number;
    unmapped_amount: number;
  }>(`
    SELECT
      COUNT(*) AS total_count,
      COALESCE(SUM(amount), 0) AS total_amount,
      SUM(CASE WHEN trip_id IS NOT NULL THEN 1 ELSE 0 END) AS mapped_count,
      COALESCE(SUM(CASE WHEN trip_id IS NOT NULL THEN amount ELSE 0 END), 0) AS mapped_amount,
      SUM(CASE WHEN trip_id IS NULL THEN 1 ELSE 0 END) AS unmapped_count,
      COALESCE(SUM(CASE WHEN trip_id IS NULL THEN amount ELSE 0 END), 0) AS unmapped_amount
    FROM tolls
  `);

  const carRow = queryOne<{ c: number }>('SELECT COUNT(*) AS c FROM cars');
  const tripRow = queryOne<{ c: number }>('SELECT COUNT(*) AS c FROM trips');

  const reimbStats = queryOne<{ trip_count: number; amount: number }>(`
    SELECT
      COUNT(DISTINCT tr.id) AS trip_count,
      COALESCE(SUM(t.amount), 0) AS amount
    FROM trips tr
    INNER JOIN tolls t ON t.trip_id = tr.id
    WHERE tr.reimbursement_status IN ('none', 'pending')
  `);

  return {
    totalReceipts: Number(receiptStats?.total ?? 0),
    pendingReceipts: Number(receiptStats?.pending ?? 0),
    extractedReceipts: Number(receiptStats?.extracted ?? 0),
    savedReceipts: Number(receiptStats?.saved ?? 0),
    totalTolls: Number(tollStats?.total_count ?? 0),
    totalTollAmount: Math.round(Number(tollStats?.total_amount ?? 0) * 100) / 100,
    mappedTollCount: Number(tollStats?.mapped_count ?? 0),
    mappedTollAmount: Math.round(Number(tollStats?.mapped_amount ?? 0) * 100) / 100,
    unmappedTollCount: Number(tollStats?.unmapped_count ?? 0),
    unmappedTollAmount: Math.round(Number(tollStats?.unmapped_amount ?? 0) * 100) / 100,
    carCount: Number(carRow?.c ?? 0),
    tripCount: Number(tripRow?.c ?? 0),
    pendingReimbursementTrips: Number(reimbStats?.trip_count ?? 0),
    pendingReimbursementAmount: Math.round(Number(reimbStats?.amount ?? 0) * 100) / 100,
    recentReceipts: listReceipts().slice(0, 6),
  };
}
