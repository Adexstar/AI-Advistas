import { type PlanSlug } from './lockedPlan';

export interface MediaStorageSnapshot {
  plan: PlanSlug;
  usedBytes: number;
  quotaBytes: number;
  full: boolean;
}

function finite(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.max(0, value);
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Math.max(0, Number(value));
  return null;
}

/** Maps `media_storage()` onto the meter. A missing quota is not a number we invent. */
export function mediaStorageFromRpc(data: unknown, fallbackPlan: PlanSlug = 'free'): MediaStorageSnapshot | null {
  if (!data || typeof data !== 'object') return null;
  const row = data as { plan?: unknown; usedBytes?: unknown; quotaBytes?: unknown; full?: unknown };
  const usedBytes = finite(row.usedBytes);
  const quotaBytes = finite(row.quotaBytes);
  if (usedBytes == null || quotaBytes == null) return null;
  const plan = row.plan === 'free' || row.plan === 'starter' || row.plan === 'pro' ? row.plan : fallbackPlan;
  return {
    plan,
    usedBytes,
    quotaBytes,
    full: row.full === true || usedBytes >= quotaBytes,
  };
}

export function isStorageFullPayload(data: unknown): boolean {
  return !!data && typeof data === 'object' && (data as { code?: unknown }).code === 'storage_full';
}

export function creditsReturnedOf(data: unknown): number {
  if (!data || typeof data !== 'object') return 0;
  const value = (data as { creditsReturned?: unknown }).creditsReturned;
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}
