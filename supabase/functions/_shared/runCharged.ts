// Provider call sits between a committed hold and a settle. Status polls
// never open a new hold. A missing key returns before the hold.

import { MESSAGES, refundNotice, type Quote } from './lockedPlan.ts';
import type { BeginOk, BeginResult } from './creditLedger.ts';
import { ChargedError, providerSnippet } from './falRequest.ts';
import { isStorageFullError } from './persistOutputs.ts';

export interface SettleExtra {
  result?: unknown;
  actualCost?: number | null;
  error?: string;
  errorCode?: string | null;
}

export interface ChargeDeps {
  key: () => string | null;
  begin: () => Promise<BeginResult> | BeginResult;
  attach: (ledgerId: string, job: { requestId: string; statusUrl?: string; responseUrl?: string }) => Promise<void> | void;
  settle: (ledgerId: string, outcome: 'success' | 'failed', extra?: SettleExtra) => Promise<void> | void;
  submit: (gate: BeginOk) => Promise<{ requestId: string; statusUrl?: string; responseUrl?: string }>;
  poll: (job: { requestId: string; statusUrl?: string; responseUrl?: string }) => Promise<{ state: 'pending' | 'success' | 'failed'; asset?: unknown; actualCost?: number | null; error?: string; errorCode?: string | null }>;
  find: (requestId: string) => Promise<BeginOk | null> | BeginOk | null;
  /** Copies provider URLs into storage. A storage_full throw is refunded. Other failures are not. */
  persist?: (gate: BeginOk, asset: unknown) => Promise<void> | void;
  /** Room for another saved file. Checked before the credit hold. */
  storage?: () => Promise<{ ok: true } | { ok: false; message: string }>;
}

export interface ClientResult {
  http: number;
  body: Record<string, unknown>;
  providerCalls: number;
}

export async function runCharged(deps: ChargeDeps, pollId?: string): Promise<ClientResult> {
  if (pollId) return resume(deps, pollId);
  if (!deps.key()) {
    return { http: 503, providerCalls: 0, body: { error: MESSAGES.notConfigured, code: 'not_configured', creditsCharged: 0 } };
  }
  if (deps.storage) {
    try {
      const room = await deps.storage();
      if ('message' in room) {
        return { http: 409, providerCalls: 0, body: { error: room.message, code: 'storage_full', creditsCharged: 0 } };
      }
    } catch {
      return { http: 503, providerCalls: 0, body: { error: MESSAGES.storageUnchecked, code: 'storage_unavailable', creditsCharged: 0 } };
    }
  }
  const gate = await deps.begin();
  if ('code' in gate) {
    const http = gate.code === 'insufficient_credits' ? 402 : gate.code === 'not_allowed' ? 400 : 503;
    return { http, providerCalls: 0, body: { error: gate.message, code: gate.code, creditsCharged: 0 } };
  }
  if (gate.replay && gate.status === 'success') {
    return { http: 200, providerCalls: 0, body: clientBody(gate, 'success', gate.result) };
  }
  if (gate.replay && (gate.status === 'refunded' || gate.status === 'failed')) {
    return released(gate);
  }
  if (gate.replay && gate.providerJobId) {
    return resume(deps, gate.providerJobId, gate);
  }
  if (gate.replay && gate.inFlight) {
    return { http: 202, providerCalls: 0, body: { status: 'in_flight', creditsCharged: gate.credits, code: 'in_flight' } };
  }
  const started = Date.now();
  try {
    const submitted = await deps.submit(gate);
    await deps.attach(gate.ledgerId, submitted);
    return await finish(deps, gate, submitted, started);
  } catch (error) {
    const failure = failureOf(error);
    return refund(deps, gate, failure.message, 1, 502, failure.errorCode, started);
  }
}

async function resume(deps: ChargeDeps, requestId: string, known?: BeginOk): Promise<ClientResult> {
  const gate = known ?? await deps.find(requestId);
  if (!gate) return { http: 404, providerCalls: 0, body: { error: 'That generation was not found.', creditsCharged: 0 } };
  if (gate.status === 'success') return { http: 200, providerCalls: 0, body: clientBody(gate, 'success', gate.result) };
  if (gate.status === 'refunded' || gate.status === 'failed') return released(gate);
  const started = Date.now();
  if (!deps.key()) return refund(deps, gate, MESSAGES.notConfigured, 0, 503, 'not_configured', started);
  try {
    return await finish(deps, gate, { requestId, statusUrl: gate.statusUrl ?? undefined, responseUrl: gate.responseUrl ?? undefined }, started);
  } catch (error) {
    const failure = failureOf(error);
    return refund(deps, gate, failure.message, 1, 502, failure.errorCode, started);
  }
}

async function finish(deps: ChargeDeps, gate: BeginOk, job: { requestId: string; statusUrl?: string; responseUrl?: string }, started: number): Promise<ClientResult> {
  const polled = await deps.poll(job);
  if (polled.state === 'pending') {
    return {
      http: 202,
      providerCalls: 1,
      body: { status: 'pending', requestId: job.requestId, taskUUID: job.requestId, creditsCharged: gate.credits },
    };
  }
  if (polled.state === 'success' && polled.asset) {
    if (deps.persist) {
      try {
        await deps.persist(gate, polled.asset);
      } catch (error) {
        if (isStorageFullError(error)) return storageRefund(deps, gate, messageOf(error), started);
        logGeneration(gate, 'success', 'persist_failed', started);
      }
    }
    const failed = await settleOrFail(deps, gate, 'success', { result: polled.asset, actualCost: polled.actualCost ?? null }, started);
    if (failed) return failed;
    return { http: 200, providerCalls: 1, body: clientBody(gate, 'success', polled.asset, job.requestId) };
  }
  const error = polled.error || 'no asset';
  const failed = await settleOrFail(deps, gate, 'failed', {
    error,
    errorCode: polled.errorCode ?? (error === 'no asset' ? 'no_asset' : null),
  }, started);
  if (failed) return failed;
  return { http: 502, providerCalls: 1, body: refundedBody(gate.credits) };
}

function messageOf(error: unknown): string {
  return error instanceof Error && error.message ? error.message : MESSAGES.refunded;
}

function failureOf(error: unknown): { message: string; errorCode: string | null } {
  if (error instanceof ChargedError) return { message: error.message, errorCode: error.errorCode };
  if (isFetchThrow(error)) {
    const snippet = providerSnippet(error instanceof Error ? error.message : '');
    return { message: snippet || 'network', errorCode: 'network' };
  }
  if (error instanceof Error && error.message === MESSAGES.notConfigured) {
    return { message: error.message, errorCode: 'not_configured' };
  }
  return { message: messageOf(error), errorCode: null };
}

function isFetchThrow(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error.name === 'AbortError' || error.name === 'TimeoutError') return true;
  const text = `${error.name} ${error.message}`.toLowerCase();
  return text.includes('fetch') || text.includes('network') || text.includes('econn') || text.includes('enotfound') || text.includes('socket');
}

function logGeneration(gate: BeginOk, status: string, errorCode: string | null, started: number): void {
  try {
    console.log(JSON.stringify({
      evt: 'generation',
      ledgerId: gate.ledgerId,
      userId: gate.userId ?? null,
      job: gate.job ?? null,
      tier: gate.tier ?? null,
      status,
      errorCode,
      ms: Math.max(0, Date.now() - started),
    }));
  } catch {
    // A log must never block the refund or the success response.
  }
}

function refundedBody(credits: number, reason?: string): Record<string, unknown> {
  return {
    error: reason === MESSAGES.motionBody ? MESSAGES.motionBody : refundNotice(credits),
    code: 'refunded',
    status: 'refunded',
    creditsRestored: credits > 0,
    creditsReturned: credits,
    creditsCharged: 0,
  };
}

function released(gate: BeginOk): ClientResult {
  return { http: 200, providerCalls: 0, body: refundedBody(gate.credits) };
}

async function settleOrFail(
  deps: ChargeDeps,
  gate: BeginOk,
  outcome: 'success' | 'failed',
  extra: SettleExtra | undefined,
  started: number,
): Promise<ClientResult | null> {
  try {
    await deps.settle(gate.ledgerId, outcome, extra);
    logGeneration(gate, outcome, extra?.errorCode ?? null, started);
    return null;
  } catch (error) {
    const message = messageOf(error);
    try {
      console.error('settle_generation failed', { ledgerId: gate.ledgerId, outcome, message });
    } catch {
      // ignore
    }
    logGeneration(gate, outcome, 'settle_failed', started);
    return {
      http: 500,
      providerCalls: 1,
      body: {
        error: 'Generation failed. Credits could not be returned.',
        code: 'settle_failed',
        creditsCharged: gate.credits,
        creditsReturned: 0,
      },
    };
  }
}

async function storageRefund(deps: ChargeDeps, gate: BeginOk, reason: string, started: number): Promise<ClientResult> {
  const failed = await settleOrFail(deps, gate, 'failed', { error: reason, errorCode: 'storage_full' }, started);
  if (failed) return failed;
  const returned = refundNotice(gate.credits);
  return {
    http: 409,
    providerCalls: 1,
    body: {
      error: `${reason} ${returned}`.replace(/\s+/g, ' ').trim(),
      code: 'storage_full',
      status: 'refunded',
      creditsRestored: gate.credits > 0,
      creditsReturned: gate.credits,
      creditsCharged: 0,
    },
  };
}

async function refund(
  deps: ChargeDeps,
  gate: BeginOk,
  reason: string,
  providerCalls: number,
  http = 502,
  errorCode: string | null = null,
  started = Date.now(),
): Promise<ClientResult> {
  const failed = await settleOrFail(deps, gate, 'failed', { error: reason, errorCode }, started);
  if (failed) return { ...failed, providerCalls };
  return { http, providerCalls, body: refundedBody(gate.credits, reason) };
}

function clientBody(gate: BeginOk, status: string, asset: unknown, requestId?: string | null): Record<string, unknown> {
  const data = asset && typeof asset === 'object' ? asset as Record<string, unknown> : {};
  const videoUrl = typeof data.videoUrl === 'string' ? data.videoUrl : undefined;
  const images = Array.isArray(data.images) ? data.images : undefined;
  const imageUrl = typeof data.imageUrl === 'string' ? data.imageUrl : images && typeof images[0] === 'string' ? images[0] : undefined;
  const prompt = typeof data.prompt === 'string' ? data.prompt : undefined;
  return {
    status,
    success: status === 'success',
    pending: false,
    creditsCharged: gate.credits,
    ...(videoUrl ? { videoUrl } : {}),
    ...(imageUrl ? { imageUrl } : {}),
    ...(images ? { images } : {}),
    ...(prompt ? { prompt } : {}),
    ...(requestId ? { requestId, taskUUID: requestId } : {}),
  };
}

export function quoteEndpoint(quote: Quote): string | null {
  return quote.endpoint;
}
