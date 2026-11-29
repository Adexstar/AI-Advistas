// Provider call sits between a committed hold and a settle. Status polls
// never open a new hold. A missing key returns before the hold.

import { MESSAGES, type Quote } from './lockedPlan.ts';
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
  if (gate.replay && gate.status === 'refunded') {
    return { http: 200, providerCalls: 0, body: clientBody(gate, 'refunded', gate.result) };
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
    return finish(deps, gate, started);
  } catch (error) {
    const message = error instanceof Error ? error.message : MESSAGES.refunded;
    await deps.settle(gate.ledgerId, 'failed', { error: message });
    return { http: 502, providerCalls: 1, body: { error: MESSAGES.refunded, code: 'refunded', creditsRestored: gate.credits > 0, creditsCharged: 0 } };
  }
}

async function resume(deps: ChargeDeps, requestId: string, known?: BeginOk): Promise<ClientResult> {
  const gate = known ?? await deps.find(requestId);
  if (!gate) return { http: 404, providerCalls: 0, body: { error: 'That generation was not found.', creditsCharged: 0 } };
  if (gate.status === 'success') return { http: 200, providerCalls: 0, body: clientBody(gate, 'success', gate.result) };
  if (gate.status === 'refunded' || gate.status === 'failed') {
    return { http: 200, providerCalls: 0, body: { error: MESSAGES.refunded, code: 'refunded', creditsCharged: 0, status: 'refunded' } };
  }
  if (!deps.key()) {
    await deps.settle(gate.ledgerId, 'failed', { error: MESSAGES.notConfigured });
    return { http: 503, providerCalls: 0, body: { error: MESSAGES.notConfigured, code: 'not_configured', creditsRestored: gate.credits > 0, creditsCharged: 0 } };
  }
  return finish(deps, gate, { requestId, statusUrl: gate.statusUrl ?? undefined, responseUrl: gate.responseUrl ?? undefined });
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
    await deps.settle(gate.ledgerId, 'success', { result: polled.asset, actualCost: polled.actualCost ?? null });
    return { http: 200, providerCalls: 1, body: clientBody(gate, 'success', polled.asset, job.requestId) };
  }
  await deps.settle(gate.ledgerId, 'failed', { error: polled.error || 'no asset' });
  return { http: 502, providerCalls: 1, body: { error: MESSAGES.refunded, code: 'refunded', creditsRestored: gate.credits > 0, creditsCharged: 0 } };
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
