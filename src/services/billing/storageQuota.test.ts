import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  MEDIA_STORAGE_BYTES,
  formatStorageAmount,
  formatStorageUsage,
  storageFullGenerationMessage,
  storageFullNotice,
  storageUpgradeLabel,
} from '../../../supabase/functions/_shared/lockedPlan.ts';
import { creditsReturnedOf, isStorageFullPayload, mediaStorageFromRpc } from './storageQuota';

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

  it('reads the media_storage payload and the storage_full code', () => {
    expect(mediaStorageFromRpc({
      plan: 'starter',
      usedBytes: '16106127360',
      quotaBytes: 16106127360,
      full: true,
    })).toEqual({ plan: 'starter', usedBytes: 16106127360, quotaBytes: 16106127360, full: true });
    expect(mediaStorageFromRpc({ plan: 'nope', usedBytes: 1, quotaBytes: 5 * GIBIBYTE }, 'free')?.plan).toBe('free');
    expect(mediaStorageFromRpc({ usedBytes: 1 })).toBeNull();
    expect(isStorageFullPayload({ code: 'storage_full' })).toBe(true);
    expect(isStorageFullPayload({ code: 'refunded' })).toBe(false);
    expect(creditsReturnedOf({ creditsReturned: 20 })).toBe(20);
    expect(creditsReturnedOf({ creditsReturned: 0 })).toBe(0);
  });

  it('matches the database quota and leaves the existing media-library policies in place', () => {
    const sql = readFileSync('supabase/migrations/20261204111556_media_storage_quota.sql', 'utf8');
    expect(sql).toContain('private.mapped_plan(p_user_id)');
    expect(sql).toContain('5368709120');
    expect(sql).toContain('16106127360');
    expect(sql).toContain('53687091200');
    expect(sql).toContain("RAISE EXCEPTION 'storage_full'");
    expect(sql).toContain('media_library_storage_quota');
    expect(sql).toContain("bucket_id = 'media-library'");
    expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.media_storage(uuid) TO authenticated, service_role');
    expect(sql).not.toContain('DROP POLICY');
    expect(sql).not.toContain('1 GB');
    expect(sql).not.toContain('10 GB');
    const charge = readFileSync('supabase/functions/_shared/charge.ts', 'utf8');
    expect(charge).toContain('storage: () => storageRoom(userId)');
    expect(charge).toContain('admin.rpc("media_storage"');
    expect(readFileSync('src/integrations/supabase/types.ts', 'utf8')).toContain('media_storage:');
  });
});
