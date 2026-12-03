import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { tiersFor, type PlanSlug, type Tier } from '@/services/billing/lockedPlan';

export const BEST_LOCK_NOTE = 'Best is on Pro';
export const BEST_UPGRADE_PATH = '/billing';

/** True when this plan's allowed tiers do not include Best. */
export function bestTierLocked(plan: PlanSlug): boolean {
  return !tiersFor(plan).includes('best');
}

/**
 * If Best is outside the plan, move to Better when the plan allows it,
 * otherwise to the highest tier the plan config allows.
 */
export function fallbackTier(plan: PlanSlug, tier: Tier): Tier {
  if (tier !== 'best' || tiersFor(plan).includes('best')) return tier;
  const allowed = tiersFor(plan);
  if (allowed.includes('better')) return 'better';
  return allowed[allowed.length - 1] ?? 'good';
}

export function ProBadge({ tone = 'dark' }: { tone?: 'dark' | 'light' }) {
  return (
    <span
      className={cn(
        'inline-flex h-4 shrink-0 items-center rounded px-1 text-[9px] font-semibold uppercase tracking-wide',
        tone === 'light' ? 'bg-[#efeaff] text-[#6E56F5]' : 'bg-[#6E56F5] text-white',
      )}
    >
      Pro
    </span>
  );
}

export function BestLockNote({ tone = 'dark' }: { tone?: 'dark' | 'light' }) {
  return (
    <p
      data-testid="best-lock-note"
      className={cn(
        'text-[12px] leading-snug',
        tone === 'light' ? 'px-2 pt-1 text-neutral-500' : 'mt-2 px-0.5 text-[#a5aab5]',
      )}
    >
      {BEST_LOCK_NOTE}{' '}
      <Link
        to={BEST_UPGRADE_PATH}
        className={cn('font-semibold underline', tone === 'light' ? 'text-[#5c45f5]' : 'text-[#C8BEFF]')}
      >
        Upgrade
      </Link>
    </p>
  );
}
