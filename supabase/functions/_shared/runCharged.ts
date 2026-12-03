// Provider call sits between a committed hold and a settle. Status polls
// never open a new hold. A missing key returns before the hold.

import { MESSAGES, refundNotice, type Quote } from './lockedPlan.ts';
import type { BeginOk, BeginResult } from './creditLedger.ts';

export interface ChargeDeps {
  key: () => string | null;
  begin: () => Promise<BeginResult> | BeginResult;
  attach: (ledgerId: string, job: { requestId: string; statusUrl?: string; responseUrl?: string }) => Promise<void> | void;
  settle: (ledgerId: string, outcome: 'success' | 'failed', extra?: { result?: unknown; actualCost?: number | null; error?: string }) => Promise<void> | void;
  submit: (gate: BeginOk) => Promise<{ requestId: string; statusUrl?: string; responseUrl?: string }>;
  poll: (job: { requestId: string; statusUrl?: string; responseUrl?: string }) => Promise<{ state: 'pending' | 'success' | 'failed'; asset?: unknown; actualCost?: number | null; error?: string }>;
  find: (requestId: string) => Promise<BeginOk | null> | BeginOk | null;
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
  const gate = await deps.begin();
  if (!gate.ok) {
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
  try {
    const started = await deps.submit(gate);
    await deps.attach(gate.ledgerId, started);
    return await finish(deps, gate, started);
  } catch (error) {
    return refund(deps, gate, messageOf(error), 1);
  }
}

async function resume(deps: ChargeDeps, requestId: string, known?: BeginOk): Promise<ClientResult> {
  const gate = known ?? await deps.find(requestId);
  if (!gate) return { http: 404, providerCalls: 0, body: { error: 'That generation was not found.', creditsCharged: 0 } };
  if (gate.status === 'success') return { http: 200, providerCalls: 0, body: clientBody(gate, 'success', gate.result) };
  if (gate.status === 'refunded' || gate.status === 'failed') return released(gate);
  if (!deps.key()) return refund(deps, gate, MESSAGES.notConfigured, 0, 503);
  try {
    return await finish(deps, gate, { requestId, statusUrl: gate.statusUrl ?? undefined, responseUrl: gate.responseUrl ?? undefined });
  } catch (error) {
    return refund(deps, gate, messageOf(error), 1);
  }
}

async function finish(deps: ChargeDeps, gate: BeginOk, job: { requestId: string; statusUrl?: string; responseUrl?: string }): Promise<ClientResult> {
  const polled = await deps.poll(job);
  if (polled.state === 'pending') {
    return {
      http: 202,
      providerCalls: 1,
      body: { status: 'pending', requestId: job.requestId, taskUUID: job.requestId, creditsCharged: gate.credits },
    };
  }
  if (polled.state === 'success' && polled.asset) {
    const failed = await settleOrFail(deps, gate, 'success', { result: polled.asset, actualCost: polled.actualCost ?? null });
    if (failed) return failed;
    return { http: 200, providerCalls: 1, body: clientBody(gate, 'success', polled.asset, job.requestId) };
  }
  const failed = await settleOrFail(deps, gate, 'failed', { error: polled.error || 'no asset' });
  if (failed) return failed;
  return { http: 502, providerCalls: 1, body: refundedBody(gate.credits) };
}

function messageOf(error: unknown): string {
  return error instanceof Error && error.message ? error.message : MESSAGES.refunded;
}

function refundedBody(credits: number): Record<string, unknown> {
  return {
    error: refundNotice(credits),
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
  extra?: { result?: unknown; actualCost?: number | null; error?: string },
): Promise<ClientResult | null> {
  try {
    await deps.settle(gate.ledgerId, outcome, extra);
    return null;
  } catch (error) {
    const message = messageOf(error);
    console.error('settle_generation failed', { ledgerId: gate.ledgerId, outcome, message });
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

async function refund(deps: ChargeDeps, gate: BeginOk, reason: string, providerCalls: number, http = 502): Promise<ClientResult> {
  const failed = await settleOrFail(deps, gate, 'failed', { error: reason });
  if (failed) return { ...failed, providerCalls };
  return { http, providerCalls, body: refundedBody(gate.credits) };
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
