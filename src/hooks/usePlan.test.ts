import { describe, expect, it } from 'vitest';
import { creditBalanceFromRpc } from './usePlan';

describe('credit_balance mapping', () => {
  it('keeps the daily and monthly fields the RPC returns', () => {
    expect(creditBalanceFromRpc({
      plan: 'free',
      monthlyAllowance: 100,
      dailyCap: 40,
      spentMonth: 12,
      spentDay: 8,
      remainingMonth: 88,
      remainingDay: 32,
    })).toEqual({
      plan: 'free',
      monthlyAllowance: 100,
      dailyCap: 40,
      spentMonth: 12,
      spentDay: 8,
      remainingMonth: 88,
      remainingDay: 32,
    });
  });

  it('derives the remaining amounts when an older payload omits them', () => {
    expect(creditBalanceFromRpc({
      monthlyAllowance: 500,
      dailyCap: 100,
      spentMonth: 20,
      spentDay: 15,
    })).toMatchObject({
      plan: 'free',
      remainingMonth: 480,
      remainingDay: 85,
      dailyCap: 100,
    });
  });

  it('returns null until the monthly allowance is a number', () => {
    expect(creditBalanceFromRpc(null)).toBeNull();
    expect(creditBalanceFromRpc({})).toBeNull();
    expect(creditBalanceFromRpc({ spentMonth: 1, dailyCap: 40 })).toBeNull();
  });
});
