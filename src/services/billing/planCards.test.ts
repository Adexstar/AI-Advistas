import { describe, expect, it } from 'vitest';
import { ALLOWANCES, IMAGE_CREDITS, MEDIA_STORAGE_BYTES, VIDEO_CREDITS, formatStorageAmount } from '../../../supabase/functions/_shared/lockedPlan.ts';
import { PLAN_PRICES } from '../../../supabase/functions/_shared/reconcile.ts';
import { PLAN_CARDS } from './planCards';

describe('plan cards', () => {
  it('shows only the locked Free, Starter, and Pro offers', () => {
    expect(PLAN_CARDS.map((plan) => plan.planKey)).toEqual(['free', 'starter', 'pro']);
    expect(PLAN_CARDS.map((plan) => plan.price)).toEqual([0, 19, 49]);
    expect(PLAN_CARDS.map((plan) => [plan.credits, plan.dailyCap])).toEqual([
      [ALLOWANCES.free.month, ALLOWANCES.free.day],
      [ALLOWANCES.starter.month, ALLOWANCES.starter.day],
      [ALLOWANCES.pro.month, ALLOWANCES.pro.day],
    ]);
    expect(PLAN_PRICES.starter.amount).toBe(19);
    expect(PLAN_PRICES.pro.amount).toBe(49);
    expect(Object.keys(PLAN_PRICES)).toEqual(['starter', 'pro']);
    const text = JSON.stringify(PLAN_CARDS);
    expect(text).not.toMatch(/enterprise|agency|\$29|\$99|draft|unlimited|flux|ideogram|kling/i);
  });

  it('leads with the shared allowance and treats image and video counts as examples', () => {
    const videos = (month: number, perSecond: number) => Math.floor(month / (perSecond * 5));
    for (const plan of PLAN_CARDS) {
      expect(plan.features[0]).toBe(`${plan.credits.toLocaleString('en-GB')} credits a month`);
      expect(plan.features[1]).toBe(`${plan.dailyCap}-credit daily cap`);
      expect(plan.features.at(-1)).toBe('Ad copy does not use credits');
      const example = plan.features.find((feature) => feature.startsWith('Enough for'));
      expect(example).toBeTruthy();
      expect(example).toContain(`${Math.floor(plan.credits / IMAGE_CREDITS.flux).toLocaleString('en-GB')} typical images`);
      expect(example).toContain(`${videos(plan.credits, VIDEO_CREDITS.i2v.good['480p']).toLocaleString('en-GB')} Good videos`);
      expect(example).toMatch(/\bor\b/);
    }
    const starter = PLAN_CARDS.find((plan) => plan.planKey === 'starter');
    const free = PLAN_CARDS.find((plan) => plan.planKey === 'free');
    const pro = PLAN_CARDS.find((plan) => plan.planKey === 'pro');
    expect(starter?.popular).toBe(true);
    expect(starter?.features.join(' ')).toContain('Best is not included');
    expect(starter?.features.join(' ')).toContain(`${videos(ALLOWANCES.starter.month, VIDEO_CREDITS.i2v.better['480p'])} Better videos`);
    expect(free?.features.join(' ')).toContain('Good quality only');
    expect(free?.features[2]).toBe(`${formatStorageAmount(MEDIA_STORAGE_BYTES.free)} media storage`);
    expect(starter?.features[2]).toBe(`${formatStorageAmount(MEDIA_STORAGE_BYTES.starter)} media storage`);
    expect(pro?.features[2]).toBe(`${formatStorageAmount(MEDIA_STORAGE_BYTES.pro)} media storage`);
    expect(free?.features[2]).toBe('5 GB media storage');
    expect(starter?.features[2]).toBe('15 GB media storage');
    expect(pro?.features[2]).toBe('50 GB media storage');
    expect(free?.features.join(' ')).not.toMatch(/locked/);
    expect(pro?.features.join(' ')).toContain(`${videos(ALLOWANCES.pro.month, VIDEO_CREDITS.i2v.best['480p'])} Best videos`);
    expect(pro?.features.join(' ')).toContain('Good, Better and Best');
  });
});