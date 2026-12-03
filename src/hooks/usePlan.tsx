import { useState, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { ALLOWANCES, planSlug, type PlanSlug } from '@/services/billing/lockedPlan';
import { useAuth } from './useAuth';

interface Subscription {
  id: string;
  plan: string;
  status: string;
  current_period_end: string;
}

interface Usage {
  feature: string;
  usage_count: number;
  last_reset: string;
}

interface PlanLimits {
  ai_generations: number;
  active_campaigns: number;
  template_downloads: number;
}

/** Monthly credit allowance. Campaign and export counts are not plan limits. */
const PLAN_LIMITS: Record<PlanSlug, PlanLimits> = {
  free: {
    ai_generations: ALLOWANCES.free.month,
    active_campaigns: -1,
    template_downloads: -1,
  },
  starter: {
    ai_generations: ALLOWANCES.starter.month,
    active_campaigns: -1,
    template_downloads: -1,
  },
  pro: {
    ai_generations: ALLOWANCES.pro.month,
    active_campaigns: -1,
    template_downloads: -1,
  },
};

export interface CreditBalance {
  spentMonth: number;
  monthlyAllowance: number;
  dailyCap: number;
  spentDay: number;
  remainingDay: number;
  remainingMonth: number;
  plan: string;
}

interface CreditBalanceRpc {
  spentMonth?: unknown;
  monthlyAllowance?: unknown;
  dailyCap?: unknown;
  spentDay?: unknown;
  remainingDay?: unknown;
  remainingMonth?: unknown;
  plan?: unknown;
}

function finiteNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value);
  return null;
}

/** Maps `credit_balance()` onto the fields the meters read. Missing day fields fall back to the cap. */
export function creditBalanceFromRpc(data: CreditBalanceRpc | null | undefined): CreditBalance | null {
  const monthlyAllowance = finiteNumber(data?.monthlyAllowance);
  if (monthlyAllowance == null) return null;
  const spentMonth = finiteNumber(data?.spentMonth) ?? 0;
  const dailyCap = finiteNumber(data?.dailyCap) ?? 0;
  const spentDay = finiteNumber(data?.spentDay) ?? 0;
  const remainingMonth = finiteNumber(data?.remainingMonth) ?? Math.max(0, monthlyAllowance - spentMonth);
  const remainingDay = finiteNumber(data?.remainingDay) ?? Math.max(0, dailyCap - spentDay);
  return {
    spentMonth,
    monthlyAllowance,
    dailyCap,
    spentDay,
    remainingDay,
    remainingMonth,
    plan: typeof data?.plan === 'string' && data.plan ? data.plan : 'free',
  };
}

export const usePlan = () => {
  const { user } = useAuth();
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [usage, setUsage] = useState<Usage[]>([]);
  const [creditBalance, setCreditBalance] = useState<CreditBalance | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }

    fetchSubscription();
    fetchUsage();
    fetchCredits();
  }, [user]);

  const fetchSubscription = async () => {
    if (!user) return;

    try {
      const { data, error } = await supabase
        .from('subscriptions')
        .select('*')
        .eq('user_id', user.id)
        .maybeSingle();

      if (error) {
        console.error('Error fetching subscription:', error);
        return;
      }

      setSubscription(data);
    } catch (error) {
      console.error('Error fetching subscription:', error);
    }
  };

  const fetchUsage = async () => {
    if (!user) return;

    try {
      const { data, error } = await supabase
        .from('user_usage')
        .select('*')
        .eq('user_id', user.id);

      if (error) {
        console.error('Error fetching usage:', error);
        return;
      }

      setUsage(data || []);
    } catch (error) {
      console.error('Error fetching usage:', error);
    } finally {
      setLoading(false);
    }
  };

  const fetchCredits = async () => {
    try {
      const { data, error } = await (supabase as unknown as { rpc: (fn: string) => Promise<{ data: CreditBalanceRpc | null; error: { message: string } | null }> }).rpc('credit_balance');
      if (error) return;
      const next = creditBalanceFromRpc(data);
      if (next) setCreditBalance(next);
    } catch {
      /* The meter keeps its previous numbers until the migration is applied. */
    }
  };

  const getCurrentPlan = (): PlanSlug => {
    if (!subscription || subscription.status !== 'active') {
      return 'free';
    }

    const now = new Date();
    const periodEnd = new Date(subscription.current_period_end);
    if (now > periodEnd) {
      return 'free';
    }

    // An active enterprise row keeps Pro access. It is not a plan for sale.
    return planSlug(subscription.plan, true);
  };

  const getUsageForFeature = (feature: string): number => {
    const featureUsage = usage.find(u => u.feature === feature);
    return featureUsage?.usage_count || 0;
  };

  const canUse = (feature: keyof PlanLimits): boolean => {
    const currentPlan = getCurrentPlan();
    const limit = PLAN_LIMITS[currentPlan][feature];

    // Unlimited usage
    if (limit === -1) return true;

    const currentUsage = getUsageForFeature(feature);
    return currentUsage < limit;
  };

  const incrementUsage = async (_feature: keyof PlanLimits): Promise<boolean> => {
    // Credits are held on the server when a generation starts. The browser cannot add usage.
    return false;
  };

  const getLimitForFeature = (feature: keyof PlanLimits): number => {
    return PLAN_LIMITS[getCurrentPlan()][feature];
  };

  const getRemainingUsage = (feature: keyof PlanLimits): number => {
    const limit = getLimitForFeature(feature);
    if (limit === -1) return -1; // unlimited
    
    const used = getUsageForFeature(feature);
    return Math.max(0, limit - used);
  };

  return {
    subscription,
    usage,
    creditBalance,
    loading,
    currentPlan: getCurrentPlan(),
    canUse,
    incrementUsage,
    getUsageForFeature,
    getLimitForFeature,
    getRemainingUsage,
    isSubscribed: getCurrentPlan() !== 'free',
    refresh: () => {
      fetchSubscription();
      fetchUsage();
      fetchCredits();
    },
  };
};