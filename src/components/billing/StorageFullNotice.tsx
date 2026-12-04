import { Link } from 'react-router-dom';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { refundNotice, storageFullNotice, type PlanSlug } from '@/services/billing/lockedPlan';

export const STORAGE_UPGRADE_PATH = '/billing';

/**
 * Shown when the library cannot take another file.
 * Light matches the media library cards. Dark matches the credit-limit notice.
 */
export function StorageFullNotice({
  plan,
  tone = 'light',
  creditsReturned = 0,
}: {
  plan: PlanSlug;
  tone?: 'light' | 'dark';
  creditsReturned?: number;
}) {
  const notice = storageFullNotice(plan);
  const dark = tone === 'dark';
  return (
    <div
      data-testid="storage-full"
      role="alert"
      className={cn(
        dark
          ? 'rounded-xl border border-white/10 bg-[#181822] px-4 py-3.5 text-center'
          : 'rounded-xl border border-border bg-muted/40 px-4 py-3.5',
      )}
    >
      <p className={cn('text-[13px] leading-snug', dark ? 'text-white/85' : 'text-sm leading-6 text-foreground')}>
        {notice.message}
      </p>
      {creditsReturned > 0 && (
        <p className={cn('mt-1 text-[12px] leading-snug', dark ? 'text-white/60' : 'text-muted-foreground')}>
          {refundNotice(creditsReturned)}
        </p>
      )}
      {notice.action && (
        <Link
          to={STORAGE_UPGRADE_PATH}
          className={cn(
            dark
              ? 'mt-1.5 inline-flex items-center justify-center text-[14px] font-medium text-[#c4b5fd] underline underline-offset-2 hover:text-white'
              : buttonVariants({ variant: 'outline', size: 'sm' }),
            !dark && 'mt-3',
          )}
        >
          {notice.action}
        </Link>
      )}
    </div>
  );
}
