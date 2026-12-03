import { beforeEach, describe, expect, it, vi } from 'vitest';

const invokeGeneration = vi.hoisted(() => vi.fn());

vi.mock('@/services/billing/invokeGeneration', async () => {
  const actual = await vi.importActual<typeof import('@/services/billing/invokeGeneration')>('@/services/billing/invokeGeneration');
  return { ...actual, invokeGeneration };
});

import { generatePlan } from './generatePlan';

const input = {
  prompt: 'A shoe ad',
  formatId: 'story' as const,
  ratio: '9:16',
  length: 5,
  style: null,
  imageUrls: [],
};

describe('generatePlan attempt keys', () => {
  beforeEach(() => {
    invokeGeneration.mockReset();
    invokeGeneration.mockResolvedValue({ data: { prompt: 'not a plan' }, error: null, pending: false });
  });

  it('sends one key per attempt and a new key for the next attempt', async () => {
    await generatePlan(input, { sessionId: 'sess-1', attempt: 1 });
    await generatePlan(input, { sessionId: 'sess-1', attempt: 1 });
    await generatePlan(input, { sessionId: 'sess-1', attempt: 2 });

    const bodies = invokeGeneration.mock.calls.map((call) => call[1] as Record<string, unknown>);
    expect(invokeGeneration.mock.calls.every((call) => call[0] === 'enhance-prompt')).toBe(true);
    expect(bodies[0]).toMatchObject({
      idempotencyKey: 'ad-studio:sess-1:plan:a1',
      scopeKey: 'ad-studio:sess-1:plan:a1',
    });
    expect(bodies[1]).toMatchObject(bodies[0]);
    expect(bodies[2]).toMatchObject({
      idempotencyKey: 'ad-studio:sess-1:plan:a2',
      scopeKey: 'ad-studio:sess-1:plan:a2',
    });
    expect(bodies[2].scopeKey).not.toBe('ad-studio:sess-1:plan');
  });
});
