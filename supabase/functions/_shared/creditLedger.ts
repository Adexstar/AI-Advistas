// In-memory twin of the credit ledger. Tests run this. The migration applies
// the same rules in Postgres. A hold is committed before the provider call
// and returned in full when the provider fails.

import {
  ALLOWANCES, MESSAGES, quoteCharacterImage, quoteCopy, quoteImage, quoteVideo,
  type ImageRequest, type PlanSlug, type Quote, type Tier, type VideoRequest,
} from './lockedPlan.ts';

export type LedgerStatus = 'pending' | 'success' | 'failed' | 'refunded';

export interface LedgerRow {
  id: string;
  userId: string;
  idempotencyKey: string;
  scopeKey: string | null;
  job: string;
  tier: string | null;
  mode: string;
  duration: number | null;
  resolution: string | null;
  quantity: number;
  width: number;
  height: number;
  credits: number;
  estimatedCost: number;
  actualCost: number | null;
  endpoint: string | null;
  providerJobId: string | null;
  statusUrl: string | null;
  responseUrl: string | null;
  status: LedgerStatus;
  result: unknown;
  error: string | null;
  errorCode: string | null;
  settledAt: Date | null;
  createdAt: Date;
  prompt: string | null;
  hiddenAt: Date | null;
  paths: string[];
}

export interface Account {
  userId: string;
  plan: PlanSlug;
  spentMonth: number;
  spentDay: number;
  monthKey: string;
  dayKey: string;
}

export interface BeginInput {
  userId: string;
  plan: PlanSlug;
  now?: Date;
  job: 'video' | 'image' | 'ad_copy' | 'character_image';
  video?: VideoRequest;
  image?: ImageRequest;
  character?: { tier: Tier };
  idempotencyKey: string;
  scopeKey?: string | null;
  /** When the hold was opened. Defaults to the wall clock, not the allowance clock. */
  createdAt?: Date;
  /** Stored on the row, clipped to 2000 characters. Omitted stays null. */
  prompt?: string | null;
}

export interface BeginOk {
  ok: true;
  replay: boolean;
  inFlight: boolean;
  ledgerId: string;
  status: LedgerStatus;
  credits: number;
  endpoint: string | null;
  estimatedCost: number;
  mode: string;
  duration: number | null;
  resolution: string | null;
  width: number;
  height: number;
  quantity: number;
  providerJobId: string | null;
  result: unknown;
  statusUrl: string | null;
  responseUrl: string | null;
  userId?: string;
  job?: string;
  tier?: string | null;
}

export interface BeginNo {
  ok: false;
  code: string;
  message: string;
}

export type BeginResult = BeginOk | BeginNo;

export interface HistoryRow {
  id: string;
  job: string;
  tier: string | null;
  mode: string;
  duration_seconds: number | null;
  resolution: string | null;
  width: number;
  height: number;
  credits: number;
  status: LedgerStatus;
  prompt: string | null;
  created_at: Date;
  result: Record<string, unknown> | null;
  error: string | null;
}

let sequence = 0;

export function clipPrompt(value: string | null | undefined): string | null {
  if (value == null) return null;
  return Array.from(value).slice(0, 2000).join('');
}

export function historyLimit(limit: number | null | undefined): number {
  // Omitted uses the SQL default of 24. An explicit null hits greatest(null, 1) = 1.
  if (limit === undefined) return 24;
  if (limit === null || !Number.isFinite(limit)) return limit === null ? 1 : 24;
  return Math.min(50, Math.max(1, Math.trunc(limit)));
}

function friendlyHistoryError(status: LedgerStatus, credits: number): string | null {
  if (status !== 'failed' && status !== 'refunded') return null;
  return `Generation failed. Your ${credits} credits were returned.`;
}

function safeHistoryResult(result: unknown): Record<string, unknown> | null {
  if (!result || typeof result !== 'object' || Array.isArray(result)) return null;
  const data = result as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  if (typeof data.videoUrl === 'string') out.videoUrl = data.videoUrl;
  if (typeof data.imageUrl === 'string') out.imageUrl = data.imageUrl;
  if (Array.isArray(data.images)) out.images = data.images.filter((item): item is string => typeof item === 'string');
  if (Array.isArray(data.paths)) out.paths = data.paths.filter((item): item is string => typeof item === 'string');
  return out;
}

export function createLedger() {
  const accounts = new Map<string, Account>();
  const rows: LedgerRow[] = [];

  function account(userId: string, plan: PlanSlug, now: Date): Account {
    const monthKey = utcKey(now, 'month');
    const dayKey = utcKey(now, 'day');
    let row = accounts.get(userId);
    if (!row) {
      row = { userId, plan, spentMonth: 0, spentDay: 0, monthKey, dayKey };
      accounts.set(userId, row);
      return row;
    }
    row.plan = plan;
    if (row.monthKey !== monthKey) {
      row.spentMonth = 0;
      row.monthKey = monthKey;
    }
    if (row.dayKey !== dayKey) {
      row.spentDay = 0;
      row.dayKey = dayKey;
    }
    return row;
  }

  function replay(row: LedgerRow): BeginOk {
    return {
      ok: true,
      replay: true,
      inFlight: row.status === 'pending' && !row.providerJobId,
      ledgerId: row.id,
      status: row.status,
      credits: row.credits,
      endpoint: row.endpoint,
      estimatedCost: row.estimatedCost,
      mode: row.mode,
      duration: row.duration,
      resolution: row.resolution as BeginOk['resolution'],
      width: row.width,
      height: row.height,
      quantity: row.quantity,
      providerJobId: row.providerJobId,
      result: row.result,
      statusUrl: row.statusUrl,
      responseUrl: row.responseUrl,
      userId: row.userId,
      job: row.job,
      tier: row.tier,
    };
  }

  function begin(input: BeginInput): BeginResult {
    if (!input.idempotencyKey) return { ok: false, code: 'invalid', message: MESSAGES.missingKey };
    const now = input.now ?? new Date();
    sweep(input.userId, now);
    const existing = rows.find((row) => row.userId === input.userId && row.idempotencyKey === input.idempotencyKey);
    if (existing) return replay(existing);
    if (input.scopeKey) {
      const open = rows.find((row) => row.userId === input.userId && row.scopeKey === input.scopeKey && (row.status === 'pending' || row.status === 'success'));
      if (open) return replay(open);
    }

    const quote = input.job === 'ad_copy'
      ? quoteCopy()
      : input.job === 'image'
        ? quoteImage(input.image || { plan: input.plan, textInImage: false, speed: 'turbo', width: 1024, height: 1024, quantity: 1 })
        : input.job === 'character_image'
          ? quoteCharacterImage({ plan: input.plan, tier: input.character?.tier ?? 'good' })
          : quoteVideo(input.video || { plan: input.plan, tier: 'good', resolution: '480p', duration: 5, imageCount: 0, videoCount: 0, referenceVideoCount: 0 });
    if ('message' in quote) return { ok: false, code: quote.code, message: quote.message };

    const holder = account(input.userId, input.plan, now);
    const limits = ALLOWANCES[input.plan];
    if (quote.credits > 0 && (holder.spentMonth + quote.credits > limits.month || holder.spentDay + quote.credits > limits.day)) {
      return { ok: false, code: 'insufficient_credits', message: MESSAGES.insufficient };
    }

    const row: LedgerRow = {
      id: `led_${++sequence}`,
      userId: input.userId,
      idempotencyKey: input.idempotencyKey,
      scopeKey: input.scopeKey ?? null,
      job: input.job,
      tier: quote.tier,
      mode: quote.mode,
      duration: quote.duration,
      resolution: quote.resolution,
      quantity: quote.quantity,
      width: quote.width,
      height: quote.height,
      credits: quote.credits,
      estimatedCost: quote.estimatedCost,
      actualCost: null,
      endpoint: quote.endpoint,
      providerJobId: null,
      statusUrl: null,
      responseUrl: null,
      status: 'pending',
      result: null,
      error: null,
      errorCode: null,
      settledAt: null,
      createdAt: input.createdAt ?? new Date(),
      prompt: clipPrompt(input.prompt),
      hiddenAt: null,
      paths: [],
    };
    rows.push(row);
    holder.spentMonth += quote.credits;
    holder.spentDay += quote.credits;
    return { ...replay(row), replay: false, inFlight: false };
  }

  function settle(ledgerId: string, outcome: 'success' | 'failed' | 'pending', extra: {
    providerJobId?: string | null;
    statusUrl?: string | null;
    responseUrl?: string | null;
    result?: unknown;
    actualCost?: number | null;
    error?: string | null;
    errorCode?: string | null;
    now?: Date;
  } = {}): LedgerRow | null {
    const row = rows.find((item) => item.id === ledgerId);
    if (!row) return null;
    if (outcome === 'pending') {
      if (row.status === 'pending') {
        if (extra.providerJobId) row.providerJobId = extra.providerJobId;
        if (extra.statusUrl) row.statusUrl = extra.statusUrl;
        if (extra.responseUrl) row.responseUrl = extra.responseUrl;
      }
      return row;
    }
    if (outcome === 'success') {
      const alreadySettled = row.status === 'success';
      if (row.status === 'refunded') {
        const holder = account(row.userId, accounts.get(row.userId)?.plan || 'free', extra.now ?? new Date());
        holder.spentMonth += row.credits;
        holder.spentDay += row.credits;
      }
      if (!alreadySettled) {
        row.status = 'success';
        row.errorCode = extra.errorCode ?? null;
        row.settledAt = extra.now ?? new Date();
      }
      if (extra.result !== undefined) {
        row.result = extra.result;
        if (extra.result && typeof extra.result === 'object' && !Array.isArray(extra.result) && 'paths' in extra.result) {
          const value = (extra.result as { paths?: unknown }).paths;
          row.paths = Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
        }
      }
      if (extra.actualCost !== undefined) row.actualCost = extra.actualCost;
      if (extra.providerJobId) row.providerJobId = extra.providerJobId;
      return row;
    }
    if (row.status === 'success') return row;
    if (row.status === 'pending') {
      const holder = account(row.userId, accounts.get(row.userId)?.plan || 'free', extra.now ?? new Date());
      holder.spentMonth = Math.max(0, holder.spentMonth - row.credits);
      holder.spentDay = Math.max(0, holder.spentDay - row.credits);
      row.status = 'refunded';
      row.error = extra.error ?? null;
      row.errorCode = extra.errorCode ?? null;
      row.settledAt = extra.now ?? new Date();
    }
    return row;
  }

  function byJob(userId: string, jobId: string): LedgerRow | undefined {
    sweep(userId, new Date());
    return rows.find((row) => row.userId === userId && row.providerJobId === jobId);
  }

  function stale(row: LedgerRow, now: Date): boolean {
    if (row.status !== 'pending') return false;
    const age = now.getTime() - row.createdAt.getTime();
    const minute = 60 * 1000;
    if (!row.providerJobId && age >= 5 * minute) return true;
    if ((row.job === 'image' || row.job === 'character_image') && age >= 10 * minute) return true;
    if (row.job === 'video' && age >= 30 * minute) return true;
    return false;
  }

  /** Refunds stale pending holds for one user. A second call does not refund again. */
  function sweep(userId: string | null, now = new Date()): number {
    let count = 0;
    for (const row of rows) {
      if (userId && row.userId !== userId) continue;
      if (!stale(row, now)) continue;
      settle(row.id, 'failed', { error: 'Generation timed out.', errorCode: 'timeout', now });
      if (row.status === 'refunded') count += 1;
    }
    return count;
  }

  function hide(userId: string, id: string, now = new Date()): void {
    const row = rows.find((item) => item.id === id && item.userId === userId);
    if (!row) return;
    row.hiddenAt = now;
  }

  function history(userId: string, options: { kind?: string | null; limit?: number | null; before?: Date | null } = {}): HistoryRow[] {
    const limit = historyLimit(options.limit);
    return rows
      .filter((row) => row.userId === userId)
      .filter((row) => row.job === 'image' || row.job === 'video' || row.job === 'character_image')
      .filter((row) => row.hiddenAt === null)
      .filter((row) => options.kind == null || row.job === options.kind)
      .filter((row) => !options.before || row.createdAt < options.before)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, limit)
      .map((row) => ({
        id: row.id,
        job: row.job,
        tier: row.tier,
        mode: row.mode,
        duration_seconds: row.duration,
        resolution: row.resolution,
        width: row.width,
        height: row.height,
        credits: row.credits,
        status: row.status,
        prompt: row.prompt,
        created_at: row.createdAt,
        result: safeHistoryResult(row.result),
        error: friendlyHistoryError(row.status, row.credits),
      }));
  }

  return { begin, settle, sweep, hide, history, account: (userId: string) => accounts.get(userId), rows, byJob };
}

export type CreditLedger = ReturnType<typeof createLedger>;

export function utcKey(now: Date, part: 'month' | 'day'): string {
  const iso = now.toISOString();
  return part === 'month' ? iso.slice(0, 7) : iso.slice(0, 10);
}

export function quoteOf(result: BeginOk): Quote {
  return {
    ok: true,
    credits: result.credits,
    estimatedCost: result.estimatedCost,
    endpoint: result.endpoint,
    mode: result.mode as Quote['mode'],
    tier: result.tier as Quote['tier'],
    duration: result.duration,
    resolution: result.resolution as Quote['resolution'],
    width: result.width,
    height: result.height,
    quantity: result.quantity,
  };
}
