import { supabase } from '@/integrations/supabase/client';
import { randomUUID } from '@/lib/randomId';
import { messageFromBody, readEdgePayload } from '@/services/edgeError';
import { MESSAGES, refundNotice } from '@/services/billing/lockedPlan';

const inflight = new Map<string, string>();

/** One string for both ledger keys. The same `attempt` is the same hold. */
export function attemptKeys(scope: string, attempt: string): { idempotencyKey: string; scopeKey: string } {
  const key = `${scope}:${attempt}`;
  return { idempotencyKey: key, scopeKey: key };
}

/**
 * One pair for a double-clicked scope. The same attempt reuses both keys.
 * A finished scope gets a new pair, so a previous success is not replayed.
 */
export function generationAttempt(scope: string): { idempotencyKey: string; scopeKey: string } {
  const existing = inflight.get(scope);
  if (existing) return { idempotencyKey: existing, scopeKey: existing };
  const { idempotencyKey } = attemptKeys(scope, randomUUID());
  inflight.set(scope, idempotencyKey);
  return { idempotencyKey, scopeKey: idempotencyKey };
}

const watchedJobs = new Map<string, string>();

export function generationDone(scope: string) {
  inflight.delete(scope);
  watchedJobs.delete(scope);
}

/** Remember a job id for this scope so a later check sends only that id. */
export function rememberJob(scope: string, requestId: string) {
  if (scope && requestId) watchedJobs.set(scope, requestId);
}

export function rememberedJob(scope: string): string {
  return watchedJobs.get(scope) || '';
}

export function generationRequestId(data: Record<string, unknown> | null | undefined): string {
  if (!data) return '';
  if (typeof data.requestId === 'string' && data.requestId) return data.requestId;
  if (typeof data.taskUUID === 'string' && data.taskUUID) return data.taskUUID;
  return '';
}

export const GENERATION_WAIT_MS = 8 * 60 * 1000;
export const GENERATION_GAP_MS = 3000;

export interface GenerationResult {
  data: Record<string, unknown> | null;
  error: string | null;
  /** True only when the wait ended and the job was still running. The hold is still open. */
  pending: boolean;
}

type Invoke = (body: Record<string, unknown>) => Promise<{ data: Record<string, unknown> | null; error: string | null }>;

export interface FollowOptions {
  timeoutMs?: number;
  gapMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  onPending?: (data: Record<string, unknown> | null) => void;
  /**
   * While this returns true, a quiet job is still followed after the wait.
   * The same request id is polled. Leaving the screen returns pending, not a failure.
   */
  continueWhile?: () => boolean;
}

/**
 * Starts a generation, then polls the same job until it finishes or the ledger
 * row is refunded. A status poll sends only the job id. The wait is not a failure:
 * while the screen is still open, polling continues.
 */
export async function followGeneration(
  invoke: Invoke,
  body: Record<string, unknown>,
  options: FollowOptions = {},
): Promise<GenerationResult> {
  const timeoutMs = options.timeoutMs ?? GENERATION_WAIT_MS;
  const gapMs = options.gapMs ?? GENERATION_GAP_MS;
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  let deadline = now() + timeoutMs;
  let next = body;
  let last: Record<string, unknown> | null = null;

  while (true) {
    if (now() >= deadline) {
      if (options.continueWhile?.()) deadline = now() + timeoutMs;
      else break;
    }
    const result = await invoke(next);
    if (result.error) return { data: result.data, error: result.error, pending: false };
    last = result.data;
    if (isRefunded(last)) {
      return { data: last, error: failureText(last), pending: false };
    }
    if (isFinished(last)) return { data: last, error: null, pending: false };
    if (!isRunning(last)) return { data: last, error: null, pending: false };
    options.onPending?.(last);
    const requestId = jobId(last);
    if (requestId) next = { requestId };
    if (options.continueWhile && !options.continueWhile()) break;
    let remaining = deadline - now();
    if (remaining <= 0) {
      if (options.continueWhile?.()) {
        deadline = now() + timeoutMs;
        remaining = timeoutMs;
      } else break;
    }
    await sleep(Math.min(gapMs, remaining));
  }

  return { data: last, error: null, pending: true };
}

/** Body for a repeat check: the stored job id alone, or the original request with its key and scope. */
export function resumeBody(scope: string, fresh: Record<string, unknown>): Record<string, unknown> {
  const requestId = rememberedJob(scope);
  return requestId ? { requestId } : fresh;
}

/** Keep a mounted screen on the same job, and store the id as soon as it arrives. */
export function keepWatching(scope: string, continueWhile: () => boolean, onPending?: () => void): Pick<FollowOptions, 'continueWhile' | 'onPending'> {
  return {
    continueWhile,
    onPending: (data) => {
      const id = generationRequestId(data);
      if (id) rememberJob(scope, id);
      onPending?.();
    },
  };
}

export async function invokeGeneration(
  name: string,
  body: Record<string, unknown>,
  options?: Pick<FollowOptions, 'onPending' | 'continueWhile'>,
): Promise<GenerationResult> {
  return followGeneration(async (next) => {
    const { data, error } = await supabase.functions.invoke(name, { body: next });
    if (error) {
      const payload = await readEdgePayload(error);
      const record = payload ?? (data && typeof data === 'object' ? data as Record<string, unknown> : null);
      return { data: record, error: refundText(record) || messageFromBody(record, 'Generation failed') };
    }
    return { data: (data as Record<string, unknown> | null) ?? null, error: null };
  }, body, options);
}

function jobId(data: Record<string, unknown> | null): string {
  return generationRequestId(data);
}

function isRunning(data: Record<string, unknown> | null): boolean {
  if (!data) return false;
  return data.status === 'in_flight' || data.status === 'pending' || data.pending === true;
}

function isFinished(data: Record<string, unknown> | null): boolean {
  if (!data) return false;
  if (data.status === 'success') return true;
  return typeof data.videoUrl === 'string' || typeof data.imageUrl === 'string' || typeof data.prompt === 'string';
}

function isRefunded(data: Record<string, unknown> | null): boolean {
  if (!data) return false;
  if (data.code === 'storage_full') return true;
  return data.status === 'refunded' || data.status === 'failed' || data.code === 'refunded';
}

function failureText(data: Record<string, unknown> | null): string {
  const notice = refundText(data);
  if (notice) return notice;
  return typeof data?.error === 'string' && data.error ? data.error : 'The generation failed. Credits were returned.';
}

function refundText(data: Record<string, unknown> | null): string | null {
  if (!data || data.code === 'storage_full') return null;
  if (data.error === MESSAGES.motionBody) return MESSAGES.motionBody;
  if (typeof data.creditsReturned !== 'number' || !Number.isFinite(data.creditsReturned)) return null;
  if (data.code !== 'refunded' && data.status !== 'refunded' && data.status !== 'failed') return null;
  return refundNotice(data.creditsReturned);
}
