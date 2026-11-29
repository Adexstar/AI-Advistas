import { describe, expect, it } from 'vitest';
import { followGeneration } from './invokeGeneration';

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
