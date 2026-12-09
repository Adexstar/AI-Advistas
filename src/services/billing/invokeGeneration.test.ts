import { describe, expect, it } from 'vitest';
import { MESSAGES } from '@/services/billing/lockedPlan';
import { attemptKeys, followGeneration, generationAttempt, generationDone, rememberJob, rememberedJob, resumeBody } from './invokeGeneration';

describe('followGeneration', () => {
  it('keeps polling the same job id until the video is ready', async () => {
    const bodies: Record<string, unknown>[] = [];
    let calls = 0;
    const clock = { t: 0 };
    const result = await followGeneration(async (body) => {
      bodies.push(body);
      calls += 1;
      if (calls < 4) return { data: { status: 'pending', requestId: 'job-1', creditsCharged: 20 }, error: null };
      return { data: { status: 'success', videoUrl: 'https://cdn.example/v.mp4', creditsCharged: 20 }, error: null };
    }, { prompt: 'A shoe', idempotencyKey: 'once', tier: 'good' }, {
      timeoutMs: 60_000,
      gapMs: 1000,
      now: () => clock.t,
      sleep: async (ms) => { clock.t += ms; },
    });

    expect(result.pending).toBe(false);
    expect(result.error).toBeNull();
    expect(result.data?.videoUrl).toBe('https://cdn.example/v.mp4');
    expect(bodies[0]).toMatchObject({ idempotencyKey: 'once' });
    expect(bodies.slice(1)).toEqual([{ requestId: 'job-1' }, { requestId: 'job-1' }, { requestId: 'job-1' }]);
  });

  it('stays pending when the wait ends and does not call the job a failure', async () => {
    const clock = { t: 0 };
    let calls = 0;
    const result = await followGeneration(async () => {
      calls += 1;
      return { data: { status: 'pending', requestId: 'job-2' }, error: null };
    }, { prompt: 'A shoe', idempotencyKey: 'once' }, {
      timeoutMs: 10_000,
      gapMs: 3000,
      now: () => clock.t,
      sleep: async (ms) => { clock.t += ms; },
    });

    expect(result.pending).toBe(true);
    expect(result.error).toBeNull();
    expect(result.data?.status).toBe('pending');
    expect(calls).toBeGreaterThan(1);
  });

  it('keeps polling the same request after the wait while the screen is still open', async () => {
    const bodies: Record<string, unknown>[] = [];
    const clock = { t: 0 };
    let calls = 0;
    const result = await followGeneration(async (body) => {
      bodies.push(body);
      calls += 1;
      if (calls < 6) return { data: { status: 'pending', requestId: 'job-7' }, error: null };
      return { data: { status: 'success', videoUrl: 'https://cdn.example/v.mp4' }, error: null };
    }, { prompt: 'A shoe', idempotencyKey: 'once', scopeKey: 'scope-1' }, {
      timeoutMs: 5_000,
      gapMs: 1_000,
      now: () => clock.t,
      sleep: async (ms) => { clock.t += ms; },
      continueWhile: () => true,
    });

    expect(result.pending).toBe(false);
    expect(result.error).toBeNull();
    expect(result.data?.videoUrl).toBe('https://cdn.example/v.mp4');
    expect(clock.t).toBeGreaterThanOrEqual(5_000);
    expect(bodies.slice(1).every((body) => Object.keys(body).length === 1 && body.requestId === 'job-7')).toBe(true);
  });

  it('stops when the screen closes and does not call the wait a failure', async () => {
    const bodies: Record<string, unknown>[] = [];
    let calls = 0;
    const clock = { t: 0 };
    const result = await followGeneration(async (body) => {
      bodies.push(body);
      calls += 1;
      return { data: { status: 'pending', requestId: 'job-8' }, error: null };
    }, { prompt: 'A shoe', idempotencyKey: 'once' }, {
      timeoutMs: 60_000,
      gapMs: 1_000,
      now: () => clock.t,
      sleep: async (ms) => { clock.t += ms; },
      continueWhile: () => calls < 2,
    });

    expect(result.pending).toBe(true);
    expect(result.error).toBeNull();
    expect(calls).toBe(2);
    expect(bodies[1]).toEqual({ requestId: 'job-8' });
  });

  it('sends only the stored job id on the next check', () => {
    rememberJob('editor:film', 'job-9');
    expect(resumeBody('editor:film', { prompt: 'A shoe', idempotencyKey: 'new', scopeKey: 'editor:film' })).toEqual({ requestId: 'job-9' });
    generationDone('editor:film');
    expect(rememberedJob('editor:film')).toBe('');
    expect(resumeBody('editor:film', { prompt: 'A shoe', scopeKey: 'editor:film' })).toMatchObject({ prompt: 'A shoe', scopeKey: 'editor:film' });
  });

  it('uses the same string for a numbered attempt and a new string for the next one', () => {
    expect(attemptKeys('ad-studio:s:video', 'a1')).toEqual({
      idempotencyKey: 'ad-studio:s:video:a1',
      scopeKey: 'ad-studio:s:video:a1',
    });
    expect(attemptKeys('ad-studio:s:video', 'a2').scopeKey).toBe('ad-studio:s:video:a2');
    expect(attemptKeys('ad-studio:s:video', 'a2').scopeKey).not.toBe('ad-studio:s:video');
  });

  it('keeps one attempt key and mints a new scope after that attempt finishes', () => {
    const first = generationAttempt('create-media:video');
    expect(generationAttempt('create-media:video')).toEqual(first);
    expect(first.scopeKey).toBe(first.idempotencyKey);
    expect(first.scopeKey).not.toBe('create-media:video');
    generationDone('create-media:video');
    const next = generationAttempt('create-media:video');
    expect(next.scopeKey).not.toBe(first.scopeKey);
    expect(next.scopeKey.startsWith('create-media:video:')).toBe(true);
    generationDone('create-media:video');
  });

  it('stops polling once a stuck row is refunded and names the credits', async () => {
    let calls = 0;
    const result = await followGeneration(async () => {
      calls += 1;
      if (calls === 1) return { data: { status: 'in_flight', creditsCharged: 20 }, error: null };
      return { data: { status: 'refunded', code: 'refunded', creditsReturned: 20, error: 'old' }, error: null };
    }, { prompt: 'A shoe', idempotencyKey: 'once', scopeKey: 'create-media:video' }, {
      timeoutMs: 60_000,
      gapMs: 1000,
      now: () => 0,
      sleep: async () => undefined,
    });

    expect(calls).toBe(2);
    expect(result.pending).toBe(false);
    expect(result.error).toBe('Generation failed. Your 20 credits were returned.');
  });

  it('keeps the storage-full sentence instead of rewriting it as a credit refund', async () => {
    const message = 'Your 5 GB of media storage is full. Nothing was generated and no credits were used.';
    const result = await followGeneration(async () => ({
      data: { code: 'storage_full', status: 'refunded', creditsReturned: 20, creditsCharged: 0, error: message },
      error: null,
    }), { prompt: 'A shoe', idempotencyKey: 'once' }, { timeoutMs: 60_000, now: () => 0, sleep: async () => undefined });

    expect(result.pending).toBe(false);
    expect(result.error).toBe(message);
    expect(result.error).not.toBe('Generation failed. Your 20 credits were returned.');
  });

  it('keeps the copy-motion tracking message when the hold is returned', async () => {
    const result = await followGeneration(async () => ({
      data: {
        status: 'refunded',
        code: 'refunded',
        creditsReturned: 60,
        error: MESSAGES.motionBody,
      },
      error: null,
    }), { prompt: 'Hold the bottle', idempotencyKey: 'once' }, { timeoutMs: 60_000, now: () => 0, sleep: async () => undefined });

    expect(result.pending).toBe(false);
    expect(result.error).toBe(MESSAGES.motionBody);
    expect(result.error).not.toMatch(/fal|kling|endpoint/i);
  });

  it('stops when the ledger row is refunded', async () => {
    let calls = 0;
    const result = await followGeneration(async () => {
      calls += 1;
      return { data: { status: 'refunded', code: 'refunded', error: 'The generation failed. Credits were returned.' }, error: null };
    }, { requestId: 'job-3' }, { timeoutMs: 60_000, now: () => 0, sleep: async () => undefined });

    expect(calls).toBe(1);
    expect(result.pending).toBe(false);
    expect(result.error).toBe('The generation failed. Credits were returned.');
  });

  it('does not poll again after the provider rejects the request', async () => {
    let calls = 0;
    const result = await followGeneration(async () => {
      calls += 1;
      return { data: null, error: 'Not enough credits.' };
    }, { prompt: 'A shoe' }, { timeoutMs: 60_000, now: () => 0, sleep: async () => undefined });

    expect(calls).toBe(1);
    expect(result.pending).toBe(false);
    expect(result.error).toBe('Not enough credits.');
  });
});
