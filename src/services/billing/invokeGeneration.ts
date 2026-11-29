import { supabase } from '@/integrations/supabase/client';
import { readEdgeError } from '@/services/edgeError';

const inflight = new Map<string, string>();

/** One key for a double-clicked scope. A finished scope gets a new key next time. */
export function generationKey(scope: string): string {
  const existing = inflight.get(scope);
  if (existing) return existing;
  const key = `${scope}:${crypto.randomUUID()}`;
  inflight.set(scope, key);
  return key;
}

export function generationDone(scope: string) {
  inflight.delete(scope);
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

/**
 * Starts a generation, then polls the same job until it finishes, the ledger
 * row is refunded, or the wait runs out. A status poll sends only the job id.
 */
export async function followGeneration(
  invoke: Invoke,
  body: Record<string, unknown>,
  options: {
    timeoutMs?: number;
    gapMs?: number;
    now?: () => number;
    sleep?: (ms: number) => Promise<void>;
    onPending?: () => void;
  } = {},
): Promise<GenerationResult> {
  const timeoutMs = options.timeoutMs ?? GENERATION_WAIT_MS;
  const gapMs = options.gapMs ?? GENERATION_GAP_MS;
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  const deadline = now() + timeoutMs;
  let next = body;
  let last: Record<string, unknown> | null = null;

  while (now() < deadline) {
    const result = await invoke(next);
    if (result.error) return { data: result.data, error: result.error, pending: false };
    last = result.data;
    if (isRefunded(last)) {
      return { data: last, error: failureText(last), pending: false };
    }
    if (isFinished(last)) return { data: last, error: null, pending: false };
    if (!isRunning(last)) return { data: last, error: null, pending: false };
    options.onPending?.();
    const requestId = jobId(last);
    if (requestId) next = { requestId };
    const remaining = deadline - now();
    if (remaining <= 0) break;
    await sleep(Math.min(gapMs, remaining));
  }

  return { data: last, error: null, pending: true };
}

export async function invokeGeneration(
  name: string,
  body: Record<string, unknown>,
  options?: { onPending?: () => void },
): Promise<GenerationResult> {
  return followGeneration(async (next) => {
    const { data, error } = await supabase.functions.invoke(name, { body: next });
    if (error) {
      return { data: (data as Record<string, unknown> | null) ?? null, error: await readEdgeError(error, 'Generation failed') };
    }
    return { data: (data as Record<string, unknown> | null) ?? null, error: null };
  }, body, options);
}

function jobId(data: Record<string, unknown> | null): string {
  if (!data) return '';
  if (typeof data.requestId === 'string' && data.requestId) return data.requestId;
  if (typeof data.taskUUID === 'string' && data.taskUUID) return data.taskUUID;
  return '';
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
  return data.status === 'refunded' || data.status === 'failed' || data.code === 'refunded';
}

function failureText(data: Record<string, unknown> | null): string {
  return typeof data?.error === 'string' && data.error ? data.error : 'The generation failed. Credits were returned.';
}
