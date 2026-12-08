import { describe, expect, it } from 'vitest';
import {
  MEDIA_STORAGE_BYTES,
  formatStorageAmount,
  formatStorageUsage,
  storageFullGenerationMessage,
  storageFullNotice,
  storageUpgradeLabel,
} from '../../../supabase/functions/_shared/lockedPlan.ts';
import { creditsReturnedOf, isStorageFullPayload, mediaStorageFromUsedBytes, sumStorageUsageBytes } from './storageQuota';

const GIBIBYTE = 1024 * 1024 * 1024;

describe('media storage quotas', () => {
  it('uses 5 GB, 15 GB, and 50 GB for Free, Starter, and Pro', () => {
    expect(MEDIA_STORAGE_BYTES).toEqual({
      free: 5 * GIBIBYTE,
      starter: 15 * GIBIBYTE,
      pro: 50 * GIBIBYTE,
    });
    expect(formatStorageAmount(MEDIA_STORAGE_BYTES.free)).toBe('5 GB');
    expect(formatStorageAmount(MEDIA_STORAGE_BYTES.starter)).toBe('15 GB');
    expect(formatStorageAmount(MEDIA_STORAGE_BYTES.pro)).toBe('50 GB');
    expect(formatStorageUsage(2.3 * GIBIBYTE, MEDIA_STORAGE_BYTES.starter)).toBe('2.3 GB of 15 GB used');
  });

  it('offers Upgrade on Free, Upgrade to Pro on Starter, and a delete message on Pro', () => {
    expect(storageUpgradeLabel('free')).toBe('Upgrade');
    expect(storageUpgradeLabel('starter')).toBe('Upgrade to Pro');
    expect(storageUpgradeLabel('pro')).toBeNull();
    expect(storageFullNotice('free')).toEqual({ message: 'Your 5 GB of media storage is full.', action: 'Upgrade' });
    expect(storageFullNotice('starter')).toEqual({ message: 'Your 15 GB of media storage is full.', action: 'Upgrade to Pro' });
    expect(storageFullNotice('pro')).toEqual({
      message: 'Your 50 GB of media storage is full. Delete files you no longer need to free up space.',
      action: null,
    });
    expect(storageFullGenerationMessage('starter')).toBe('Your 15 GB of media storage is full. Nothing was generated and no credits were used.');
  });

  it('sums direct and nested objects across Storage API pages', async () => {
    const root = Array.from({ length: 100 }, (_, index) => ({
      id: `object-${index}`,
      name: `file-${index}.jpg`,
      metadata: { size: '2' },
    }));
    root.push({ id: null, name: 'generations', metadata: null });
    const nested = [{ id: 'generated', name: 'video.mp4', metadata: { size: 7 } }];
    const list = async (path: string, options: { limit: number; offset: number }) => ({
      data: (path === 'user-1' ? root : nested).slice(options.offset, options.offset + options.limit),
      error: null,
    });

    await expect(sumStorageUsageBytes('user-1', list)).resolves.toBe(207);
    expect(mediaStorageFromUsedBytes(207, 'starter')).toEqual({
      plan: 'starter',
      usedBytes: 207,
      quotaBytes: MEDIA_STORAGE_BYTES.starter,
      full: false,
    });
    expect(isStorageFullPayload({ code: 'storage_full' })).toBe(true);
    expect(isStorageFullPayload({ code: 'refunded' })).toBe(false);
    expect(creditsReturnedOf({ creditsReturned: 20 })).toBe(20);
    expect(creditsReturnedOf({ creditsReturned: 0 })).toBe(0);
  });

  it('marks a plan full at the exact quota boundary', () => {
    expect(mediaStorageFromUsedBytes(MEDIA_STORAGE_BYTES.starter, 'starter').full).toBe(true);
    expect(mediaStorageFromUsedBytes(MEDIA_STORAGE_BYTES.starter - 1, 'starter').full).toBe(false);
    expect(isStorageFullPayload({ code: 'storage_full' })).toBe(true);
  });
});
