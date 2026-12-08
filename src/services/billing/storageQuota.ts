import { MEDIA_STORAGE_BYTES, type PlanSlug } from './lockedPlan';

export interface MediaStorageSnapshot {
  plan: PlanSlug;
  usedBytes: number;
  quotaBytes: number;
  full: boolean;
}

export interface StorageListEntry {
  id?: string | null;
  name?: string;
  metadata?: unknown;
}

export type StorageListPage = {
  data: StorageListEntry[] | null;
  error: unknown;
};

export type StorageList = (
  path: string,
  options: { limit: number; offset: number },
) => Promise<StorageListPage>;

const STORAGE_LIST_PAGE_SIZE = 100;

function finite(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.max(0, value);
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Math.max(0, Number(value));
  return null;
}

/** Walks the signed-in owner's Storage folders and pages to count actual object bytes. */
export async function sumStorageUsageBytes(ownerPath: string, list: StorageList): Promise<number> {
  const pendingFolders = [ownerPath];
  const visitedFolders = new Set<string>();
  let usedBytes = 0;

  while (pendingFolders.length > 0) {
    const path = pendingFolders.pop();
    if (path === undefined || visitedFolders.has(path)) continue;
    visitedFolders.add(path);
    let offset = 0;

    while (true) {
      const { data, error } = await list(path, { limit: STORAGE_LIST_PAGE_SIZE, offset });
      if (error) throw error;
      const entries = data ?? [];

      for (const entry of entries) {
        if (entry.id === null) {
          const name = entry.name;
          if (!name || name === '.' || name === '..' || name.includes('/')) {
            throw new Error('Storage folder listing was incomplete.');
          }
          pendingFolders.push(`${path}/${name}`);
          continue;
        }

        if (typeof entry.id !== 'string') throw new Error('Storage object listing was incomplete.');
        const metadata = entry.metadata && typeof entry.metadata === 'object'
          ? entry.metadata as { size?: unknown }
          : null;
        const size = finite(metadata?.size);
        if (size === null) throw new Error('Storage object size was unavailable.');
        usedBytes += size;
      }

      if (entries.length < STORAGE_LIST_PAGE_SIZE) break;
      offset += STORAGE_LIST_PAGE_SIZE;
    }
  }

  return usedBytes;
}

export function mediaStorageFromUsedBytes(usedBytes: number, plan: PlanSlug): MediaStorageSnapshot {
  const normalizedUsedBytes = finite(usedBytes) ?? 0;
  const quotaBytes = MEDIA_STORAGE_BYTES[plan];
  return {
    plan,
    usedBytes: normalizedUsedBytes,
    quotaBytes,
    full: normalizedUsedBytes >= quotaBytes,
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
