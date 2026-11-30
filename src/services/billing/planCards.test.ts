import { describe, expect, it } from 'vitest';
import { ALLOWANCES } from '../../../supabase/functions/_shared/lockedPlan.ts';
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
});