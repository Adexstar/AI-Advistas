import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { tiersFor } from '@/services/billing/lockedPlan';
import { BEST_LOCK_NOTE, BEST_UPGRADE_PATH, BestLockNote, bestTierLocked, fallbackTier } from './BestQualityLock';

describe('Best quality lock', () => {
  it('locks Best for Free and Starter, and leaves it open on Pro', () => {
    expect(tiersFor('free')).not.toContain('best');
    expect(tiersFor('starter')).not.toContain('best');
    expect(tiersFor('pro')).toContain('best');
    expect(bestTierLocked('free')).toBe(true);
    expect(bestTierLocked('starter')).toBe(true);
    expect(bestTierLocked('pro')).toBe(false);
  });

  it('falls back to Better when the plan allows it', () => {
    expect(fallbackTier('starter', 'best')).toBe('better');
    expect(fallbackTier('free', 'best')).toBe('good');
    expect(fallbackTier('pro', 'best')).toBe('best');
    expect(fallbackTier('starter', 'better')).toBe('better');
    expect(fallbackTier('free', 'good')).toBe('good');
  });

  it('shows the upgrade note without a dialog', () => {
    render(
      <MemoryRouter>
        <BestLockNote />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('best-lock-note')).toHaveTextContent(BEST_LOCK_NOTE);
    expect(screen.getByRole('link', { name: 'Upgrade' })).toHaveAttribute('href', BEST_UPGRADE_PATH);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
