import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { createLedger } from '../../../supabase/functions/_shared/creditLedger.ts';
import { ChargedError, falImageBody, falPollFailure, falRejectedSubmit, falStatusStep, falVideoBody, providerSnippet } from '../../../supabase/functions/_shared/falRequest.ts';
import { ENDPOINTS, FLUX_ENDPOINT, IDEOGRAM_ENDPOINT } from '../../../supabase/functions/_shared/falEndpoints.ts';
import { chargeablePhotos, legalVideoChoice, planSlug, quoteImage, quoteVideo, refundNotice } from '../../../supabase/functions/_shared/lockedPlan.ts';
import { runCharged } from '../../../supabase/functions/_shared/runCharged.ts';
import type { BeginInput } from '../../../supabase/functions/_shared/creditLedger.ts';

const user = 'user-1';

function video(over: Partial<BeginInput['video']> = {}): BeginInput {
  return {
    userId: user,
    plan: 'free',
    job: 'video',
    idempotencyKey: 'once',
    video: {
      plan: 'free',
      tier: 'good',
      resolution: '480p',
      duration: 5,
      imageCount: 1,
      videoCount: 0,
      referenceVideoCount: 0,
      ...over,
    },
  };
}

describe('locked credit prices', () => {
  it('matches the per-second table', () => {
    const at = (plan: 'free' | 'starter' | 'pro', tier: 'good' | 'better' | 'best', resolution: '480p' | '720p', duration: number, imageCount = 1) => {
      const quoted = quoteVideo({ plan, tier, resolution, duration, imageCount, videoCount: 0, referenceVideoCount: 0 });
      return quoted.ok ? quoted.credits : quoted.message;
    };
    expect(at('free', 'good', '480p', 5)).toBe(20);
    expect(at('starter', 'good', '720p', 5)).toBe(30);
    expect(at('starter', 'better', '480p', 5)).toBe(35);
    expect(at('starter', 'better', '720p', 5)).toBe(55);
    expect(at('pro', 'best', '480p', 5)).toBe(110);
    expect(at('pro', 'best', '720p', 5)).toBe(110);
    expect(at('pro', 'best', '720p', 8)).toBe(176);
    const reference = quoteVideo({ plan: 'free', tier: 'good', resolution: '480p', duration: 5, imageCount: 2, videoCount: 0, referenceVideoCount: 0 });
    expect(reference.ok && reference.credits).toBe(35);
    expect(reference.ok && reference.mode).toBe('reference');
    expect(quoteVideo({ plan: 'pro', tier: 'good', resolution: '480p', duration: 5, imageCount: 0, videoCount: 1, referenceVideoCount: 0 })).toMatchObject({ ok: true, credits: 40, mode: 'v2v' });
    expect(quoteVideo({ plan: 'pro', tier: 'good', resolution: '480p', duration: 9, imageCount: 0, videoCount: 1, referenceVideoCount: 0 }).ok).toBe(false);
    expect(quoteVideo({ plan: 'free', tier: 'best', resolution: '480p', duration: 5, imageCount: 1, videoCount: 0, referenceVideoCount: 0 }).ok).toBe(false);
    expect(quoteVideo({ plan: 'starter', tier: 'best', resolution: '480p', duration: 5, imageCount: 1, videoCount: 0, referenceVideoCount: 0 }).ok).toBe(false);
    expect(quoteVideo({ plan: 'free', tier: 'good', resolution: '720p', duration: 5, imageCount: 1, videoCount: 0, referenceVideoCount: 0 }).ok).toBe(false);
    expect(quoteVideo({ plan: 'free', tier: 'good', resolution: '480p', duration: 6, imageCount: 1, videoCount: 0, referenceVideoCount: 0 }).ok).toBe(false);
    expect(quoteVideo({ plan: 'starter', tier: 'good', resolution: '480p', duration: 10, imageCount: 1, videoCount: 0, referenceVideoCount: 0 })).toMatchObject({ ok: true, credits: 40 });
    expect(quoteVideo({ plan: 'starter', tier: 'good', resolution: '480p', duration: 12, imageCount: 1, videoCount: 0, referenceVideoCount: 0 }).ok).toBe(false);
    expect(quoteVideo({ plan: 'starter', tier: 'better', resolution: '480p', duration: 8, imageCount: 1, videoCount: 0, referenceVideoCount: 0 })).toMatchObject({ ok: true, credits: 56 });
    expect(quoteVideo({ plan: 'pro', tier: 'good', resolution: '480p', duration: 12, imageCount: 1, videoCount: 0, referenceVideoCount: 0 })).toMatchObject({ ok: true, credits: 48 });
    expect(quoteVideo({ plan: 'pro', tier: 'best', resolution: '480p', duration: 12, imageCount: 1, videoCount: 0, referenceVideoCount: 0 }).ok).toBe(false);
    expect(quoteVideo({ plan: 'free', tier: 'good', resolution: '480p', duration: 5, imageCount: 0, videoCount: 0, referenceVideoCount: 0 }).ok).toBe(false);
    expect(quoteVideo({ plan: 'pro', tier: 'good', resolution: '480p', duration: 5, imageCount: 2, videoCount: 1, referenceVideoCount: 0 }).ok).toBe(false);
    expect(legalVideoChoice('free', { tier: 'good', resolution: '480p', duration: 15, imageCount: 1, videoCount: 0 }).duration).toBe(5);
    expect(legalVideoChoice('starter', { tier: 'good', resolution: '480p', duration: 15, imageCount: 1, videoCount: 0 }).duration).toBe(10);
    expect(legalVideoChoice('starter', { tier: 'better', resolution: '480p', duration: 15, imageCount: 1, videoCount: 0 }).duration).toBe(8);
    expect(legalVideoChoice('pro', { tier: 'good', resolution: '480p', duration: 15, imageCount: 1, videoCount: 0 }).duration).toBe(12);
    expect(legalVideoChoice('pro', { tier: 'better', resolution: '720p', duration: 15, imageCount: 1, videoCount: 0 }).duration).toBe(12);
    expect(legalVideoChoice('pro', { tier: 'best', resolution: '480p', duration: 15, imageCount: 1, videoCount: 0 }).duration).toBe(8);
    expect(legalVideoChoice('pro', { tier: 'good', resolution: '480p', duration: 15, imageCount: 0, videoCount: 1 }).duration).toBe(8);
    expect(legalVideoChoice('pro', { tier: 'good', resolution: '480p', duration: 3, imageCount: 1, videoCount: 0 }).duration).toBe(5);
    expect(legalVideoChoice('pro', { tier: 'good', resolution: '480p', duration: 9, imageCount: 1, videoCount: 0 }).duration).toBe(9);
    const ends = chargeablePhotos({ firstFrame: 'https://cdn.example/a.jpg', lastFrame: 'https://cdn.example/b.jpg' });
    const references = chargeablePhotos({ references: ['https://cdn.example/a.jpg', 'https://cdn.example/b.jpg', 'blob:local', 'https://cdn.example/a.jpg'] });
    expect(ends.imageCount).toBe(1);
    expect(references.imageCount).toBe(2);
    expect(chargeablePhotos({ firstFrame: 'blob:local' }).imageCount).toBe(0);
    expect(quoteVideo({ plan: 'free', tier: 'good', resolution: '480p', duration: 5, imageCount: ends.imageCount, videoCount: 0, referenceVideoCount: 0 })).toMatchObject({ ok: true, credits: 20, mode: 'i2v' });
    expect(quoteVideo({ plan: 'free', tier: 'good', resolution: '480p', duration: 5, imageCount: references.imageCount, videoCount: 0, referenceVideoCount: 0 })).toMatchObject({ ok: true, credits: 35, mode: 'reference' });
    expect(planSlug('enterprise', true)).toBe('pro');
    expect(planSlug('starter', true)).toBe('starter');
    expect(planSlug('pro', false)).toBe('free');
  });

  it('prices images from the locked sizes', () => {
    expect(quoteImage({ plan: 'free', textInImage: false, speed: 'turbo', width: 1080, height: 1920, quantity: 1 })).toMatchObject({ ok: true, credits: 1, width: 1080, height: 1920, endpoint: null });
    expect(quoteImage({ plan: 'free', textInImage: true, speed: 'turbo', width: 1024, height: 1024, quantity: 1 })).toMatchObject({ ok: true, credits: 1, endpoint: null });
    expect(FLUX_ENDPOINT).toBe('fal-ai/flux/schnell');
    expect(IDEOGRAM_ENDPOINT).toBe('ideogram/v4');
    expect(quoteImage({ plan: 'free', textInImage: true, speed: 'turbo', width: 1080, height: 1920, quantity: 1 })).toMatchObject({ ok: true, credits: 2 });
    expect(quoteImage({ plan: 'free', textInImage: true, speed: 'balanced', width: 1024, height: 1024, quantity: 1 }).ok).toBe(false);
    expect(quoteImage({ plan: 'pro', textInImage: true, speed: 'balanced', width: 1024, height: 1024, quantity: 1 })).toMatchObject({ credits: 2 });
    expect(quoteImage({ plan: 'pro', textInImage: true, speed: 'balanced', width: 1024, height: 1280, quantity: 1 })).toMatchObject({ credits: 3, width: 1024, height: 1280 });
    expect(quoteImage({ plan: 'pro', textInImage: true, speed: 'balanced', width: 1080, height: 1920, quantity: 1 })).toMatchObject({ credits: 4 });
  });

  it('sets resolution and sound explicitly and never sends a reference video', () => {
    const good = quoteVideo({ plan: 'free', tier: 'good', resolution: '480p', duration: 5, imageCount: 1, videoCount: 0, referenceVideoCount: 0 });
    const better = quoteVideo({ plan: 'starter', tier: 'better', resolution: '720p', duration: 5, imageCount: 1, videoCount: 0, referenceVideoCount: 0 });
    const best = quoteVideo({ plan: 'pro', tier: 'best', resolution: '480p', duration: 5, imageCount: 1, videoCount: 0, referenceVideoCount: 0 });
    const reference = quoteVideo({ plan: 'pro', tier: 'best', resolution: '720p', duration: 5, imageCount: 2, videoCount: 0, referenceVideoCount: 0 });
    if (!good.ok || !better.ok || !best.ok || !reference.ok) throw new Error('quote');
    expect(good.endpoint).toBeNull();
    good.endpoint = ENDPOINTS.i2v.good;
    better.endpoint = ENDPOINTS.i2v.better;
    best.endpoint = ENDPOINTS.i2v.best;
    reference.endpoint = ENDPOINTS.reference.best;
    const turbo = falVideoBody(good, { prompt: 'A shoe turns.', images: ['https://cdn.example/a.jpg'] });
    expect(turbo.resolution).toBe('480P');
    expect(turbo.prompt_expansion_mode).toBe('disabled');
    expect(turbo).not.toHaveProperty('reference_video_urls');
    expect(falVideoBody(better, { prompt: 'A shoe turns.', images: ['https://cdn.example/a.jpg'] }).resolution).toBe('768P');
    const kling = falVideoBody(best, { prompt: 'A shoe turns.', images: ['https://cdn.example/a.jpg'] });
    expect(kling.generate_audio).toBe(true);
    expect(kling).not.toHaveProperty('resolution');
    const refs = falVideoBody(reference, { prompt: 'Image 1 and Image 2.', images: ['https://cdn.example/a.jpg', 'https://cdn.example/b.jpg'] });
    expect(refs.generate_audio).toBe(true);
    expect(refs).not.toHaveProperty('reference_video_urls');
    expect(JSON.stringify(refs)).not.toContain('video_url');
    const picture = quoteImage({ plan: 'pro', textInImage: true, speed: 'turbo', width: 1024, height: 1024, quantity: 2 });
    if (!picture.ok) throw new Error('image');
    picture.endpoint = IDEOGRAM_ENDPOINT;
    expect(falImageBody(picture, { prompt: 'A label that reads Hello', images: [] })).toMatchObject({ expansion_model: 'None', rendering_speed: 'TURBO', num_images: 2 });
  });
});

describe('credit ledger', () => {
  it('blocks a third free clip on the daily cap and does not call the provider', async () => {
    const ledger = createLedger();
    ledger.begin(video({ }));
    ledger.begin({ ...video(), idempotencyKey: 'second' });
    let calls = 0;
    const result = await runCharged({
      key: () => 'present',
      begin: () => ledger.begin({ ...video(), idempotencyKey: 'third' }),
      attach: () => undefined,
      settle: () => undefined,
      submit: async () => { calls += 1; return { requestId: 'no' }; },
      poll: async () => ({ state: 'success', asset: { videoUrl: 'https://cdn.example/v.mp4' } }),
      find: () => null,
    });
    expect(result.http).toBe(402);
    expect(calls).toBe(0);
    expect(ledger.account(user)?.spentDay).toBe(40);
    expect(ledger.account(user)?.spentMonth).toBe(40);
  });

  it('restores both buckets when the provider fails and keeps them when it succeeds', async () => {
    const ledger = createLedger();
    const held = ledger.begin(video());
    if (!held.ok) throw new Error('hold');
    await runCharged({
      key: () => 'present',
      begin: () => held,
      attach: () => undefined,
      settle: (id, outcome) => { ledger.settle(id, outcome, { error: 'down' }); },
      submit: async () => { throw new Error('down'); },
      poll: async () => ({ state: 'failed' }),
      find: () => null,
    });
    expect(ledger.account(user)?.spentMonth).toBe(0);
    expect(ledger.rows[0].status).toBe('refunded');

    const again = ledger.begin({ ...video(), idempotencyKey: 'paid' });
    if (!again.ok) throw new Error('again');
    await runCharged({
      key: () => 'present',
      begin: () => again,
      attach: (id, job) => { ledger.settle(id, 'pending', { providerJobId: job.requestId }); },
      settle: (id, outcome, extra) => { ledger.settle(id, outcome, extra); },
      submit: async () => ({ requestId: 'job-1' }),
      poll: async () => ({ state: 'success', asset: { videoUrl: 'https://cdn.example/v.mp4' }, actualCost: 0.12 }),
      find: () => null,
    });
    expect(ledger.account(user)?.spentMonth).toBe(20);
    expect(ledger.rows.find((row) => row.idempotencyKey === 'paid')?.status).toBe('success');
    expect(ledger.rows.find((row) => row.idempotencyKey === 'paid')?.actualCost).toBe(0.12);
  });

  it('does not debit twice for the same key, an in-flight retry, or a status poll', async () => {
    const ledger = createLedger();
    let submits = 0;
    const deps = {
      key: () => 'present',
      begin: () => ledger.begin(video()),
      attach: (id: string, job: { requestId: string }) => { ledger.settle(id, 'pending', { providerJobId: job.requestId }); },
      settle: (id: string, outcome: 'success' | 'failed', extra?: { result?: unknown }) => { ledger.settle(id, outcome, extra); },
      submit: async () => { submits += 1; return { requestId: 'job-9' }; },
      poll: async () => ({ state: 'pending' as const }),
      find: (id: string) => {
        const row = ledger.byJob(user, id);
        if (!row) return null;
        const replay = ledger.begin({ ...video(), idempotencyKey: row.idempotencyKey });
        return replay.ok ? replay : null;
      },
    };
    const first = await runCharged(deps);
    expect(first.body.status).toBe('pending');
    const second = await runCharged(deps);
    expect(submits).toBe(1);
    expect(second.providerCalls).toBe(1);
    expect(ledger.account(user)?.spentMonth).toBe(20);
    const poll = await runCharged({ ...deps, poll: async () => ({ state: 'success', asset: { videoUrl: 'https://cdn.example/v.mp4' } }) }, 'job-9');
    expect(poll.body.videoUrl).toBe('https://cdn.example/v.mp4');
    expect(ledger.account(user)?.spentMonth).toBe(20);
    expect(submits).toBe(1);
  });

  it('does not start a second provider call while the first hold has no job yet', async () => {
    const ledger = createLedger();
    ledger.begin({ ...video(), scopeKey: 'scene' });
    let submits = 0;
    const result = await runCharged({
      key: () => 'present',
      begin: () => ledger.begin({ ...video(), idempotencyKey: 'other', scopeKey: 'scene' }),
      attach: () => undefined,
      settle: () => undefined,
      submit: async () => { submits += 1; return { requestId: 'x' }; },
      poll: async () => ({ state: 'pending' }),
      find: () => null,
    });
    expect(result.body.status).toBe('in_flight');
    expect(submits).toBe(0);
    expect(ledger.account(user)?.spentMonth).toBe(20);
  });

  it('fails closed when the key is missing and does not hold credits', async () => {
    const ledger = createLedger();
    let begins = 0;
    const result = await runCharged({
      key: () => null,
      begin: () => { begins += 1; return ledger.begin(video()); },
      attach: () => undefined,
      settle: () => undefined,
      submit: async () => { throw new Error('called'); },
      poll: async () => ({ state: 'failed' }),
      find: () => null,
    });
    expect(result.http).toBe(503);
    expect(begins).toBe(0);
    expect(result.providerCalls).toBe(0);
    expect(ledger.account(user)).toBeUndefined();
    expect(result.body.error).toMatch(/not configured/i);
  });

  it('lets ad copy through when the balance is already used up', () => {
    const ledger = createLedger();
    ledger.begin(video());
    ledger.begin({ ...video(), idempotencyKey: 'second' });
    const copy = ledger.begin({ userId: user, plan: 'free', job: 'ad_copy', idempotencyKey: 'copy' });
    expect(copy.ok && copy.credits).toBe(0);
    expect(ledger.account(user)?.spentDay).toBe(40);
  });

  it('refunds when submit throws, when polling throws, and when fal returns 4xx or FAILED', async () => {
    const ledger = createLedger();
    const submitted = await runCharged({
      key: () => 'present',
      begin: () => ledger.begin(video()),
      attach: () => undefined,
      settle: (id, outcome, extra) => { ledger.settle(id, outcome, extra); },
      submit: async () => { throw new Error('down'); },
      poll: async () => ({ state: 'success', asset: { videoUrl: 'https://cdn.example/v.mp4' } }),
      find: () => null,
    });
    expect(submitted.http).toBe(502);
    expect(submitted.body.creditsReturned).toBe(20);
    expect(submitted.body.error).toBe(refundNotice(20));
    expect(ledger.account(user)?.spentMonth).toBe(0);

    const polled = await runCharged({
      key: () => 'present',
      begin: () => ledger.begin({ ...video(), idempotencyKey: 'poll-throw' }),
      attach: (id, job) => { ledger.settle(id, 'pending', { providerJobId: job.requestId }); },
      settle: (id, outcome, extra) => { ledger.settle(id, outcome, extra); },
      submit: async () => ({ requestId: 'job-throw' }),
      poll: async () => { throw new Error('socket hang up'); },
      find: () => null,
    });
    expect(polled.http).toBe(502);
    expect(polled.body.creditsReturned).toBe(20);
    expect(ledger.rows.find((row) => row.idempotencyKey === 'poll-throw')?.status).toBe('refunded');
    expect(ledger.account(user)?.spentMonth).toBe(0);

    expect(falPollFailure(422, { status: 'IN_PROGRESS' })).toEqual({ state: 'failed', error: 'provider 422', errorCode: 'submit_rejected' });
    expect(falStatusStep(200, { status: 'FAILED' })).toBe('failed');
    expect(falPollFailure(200, { status: 'FAILED' })).toEqual({ state: 'failed', error: 'failed', errorCode: 'provider_error' });
    expect(falPollFailure(503, {})).toEqual({ state: 'failed', error: 'provider', errorCode: 'provider_error' });
    expect(falStatusStep(200, { status: 'IN_QUEUE' })).toBe('pending');
    const rejected = falPollFailure(422, { status: 'IN_PROGRESS' });
    const status = await runCharged({
      key: () => 'present',
      begin: () => ledger.begin({ ...video(), idempotencyKey: 'status-4xx' }),
      attach: (id, job) => { ledger.settle(id, 'pending', { providerJobId: job.requestId }); },
      settle: (id, outcome, extra) => { ledger.settle(id, outcome, extra); },
      submit: async () => ({ requestId: 'job-4xx' }),
      poll: async () => rejected || { state: 'pending' },
      find: () => null,
    });
    expect(status.body.code).toBe('refunded');
    expect(status.body.creditsReturned).toBe(20);
    expect(ledger.rows.find((row) => row.idempotencyKey === 'status-4xx')?.status).toBe('refunded');
    const failed = falPollFailure(200, { status: 'FAILED' });
    const providerFailed = await runCharged({
      key: () => 'present',
      begin: () => ledger.begin({ ...video(), idempotencyKey: 'status-failed' }),
      attach: () => undefined,
      settle: (id, outcome, extra) => { ledger.settle(id, outcome, extra); },
      submit: async () => ({ requestId: 'job-failed' }),
      poll: async () => failed || { state: 'pending' },
      find: () => null,
    });
    expect(providerFailed.body.creditsReturned).toBe(20);
    expect(ledger.account(user)?.spentMonth).toBe(0);
  });

  it('logs a settle error and does not say the credits were returned', async () => {
    const ledger = createLedger();
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const result = await runCharged({
      key: () => 'present',
      begin: () => ledger.begin(video()),
      attach: () => undefined,
      settle: async () => { throw new Error('rpc down'); },
      submit: async () => { throw new Error('down'); },
      poll: async () => ({ state: 'failed', error: 'down' }),
      find: () => null,
    });
    expect(result.http).toBe(500);
    expect(result.body.code).toBe('settle_failed');
    expect(result.body.creditsReturned).toBe(0);
    expect(String(result.body.error)).not.toMatch(/were returned/);
    expect(ledger.account(user)?.spentMonth).toBe(20);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it('refunds stale holds once and does not replay a new attempt onto an old scope', () => {
    const ledger = createLedger();
    const opened = new Date('2026-12-03T12:00:00Z');
    const proVideo = (key: string) => ({
      ...video(),
      plan: 'pro' as const,
      idempotencyKey: key,
      createdAt: opened,
      now: opened,
      video: { ...video().video!, plan: 'pro' as const },
    });
    const image = ledger.begin({
      userId: user,
      plan: 'pro',
      job: 'image',
      idempotencyKey: 'img',
      createdAt: opened,
      now: opened,
      image: { plan: 'pro', textInImage: false, speed: 'turbo', width: 1024, height: 1024, quantity: 1 },
    });
    const clip = ledger.begin(proVideo('vid'));
    const bare = ledger.begin(proVideo('bare'));
    if (!image.ok || !clip.ok || !bare.ok) throw new Error('hold');
    ledger.settle(image.ledgerId, 'pending', { providerJobId: 'img-job' });
    ledger.settle(clip.ledgerId, 'pending', { providerJobId: 'vid-job' });

    expect(ledger.sweep(user, new Date('2026-12-03T12:04:00Z'))).toBe(0);
    expect(ledger.sweep(user, new Date('2026-12-03T12:05:00Z'))).toBe(1);
    const bareRow = ledger.rows.find((row) => row.idempotencyKey === 'bare');
    expect(bareRow?.status).toBe('refunded');
    expect(bareRow?.error).toBe('Generation timed out.');
    expect(bareRow?.errorCode).toBe('timeout');
    expect(bareRow?.settledAt).toEqual(new Date('2026-12-03T12:05:00Z'));
    expect(ledger.rows.find((row) => row.idempotencyKey === 'img')?.status).toBe('pending');
    expect(ledger.sweep(user, new Date('2026-12-03T12:10:00Z'))).toBe(1);
    expect(ledger.rows.find((row) => row.idempotencyKey === 'img')?.status).toBe('refunded');
    expect(ledger.rows.find((row) => row.idempotencyKey === 'vid')?.status).toBe('pending');
    expect(ledger.sweep(user, new Date('2026-12-03T12:30:00Z'))).toBe(1);
    expect(ledger.rows.find((row) => row.idempotencyKey === 'vid')?.status).toBe('refunded');
    const spent = ledger.account(user)?.spentMonth;
    expect(spent).toBe(0);
    const timedOut = ledger.rows.find((row) => row.idempotencyKey === 'vid');
    expect(timedOut?.errorCode).toBe('timeout');
    expect(timedOut?.settledAt).toEqual(new Date('2026-12-03T12:30:00Z'));
    expect(ledger.sweep(user, new Date('2026-12-03T13:00:00Z'))).toBe(0);
    expect(ledger.rows.find((row) => row.idempotencyKey === 'vid')?.settledAt).toEqual(timedOut?.settledAt);
    ledger.settle(clip.ledgerId, 'failed', { error: 'again', errorCode: 'provider_error', now: new Date('2026-12-03T13:00:00Z') });
    expect(ledger.account(user)?.spentMonth).toBe(spent);
    expect(ledger.rows.find((row) => row.idempotencyKey === 'vid')?.error).toBe('Generation timed out.');
    expect(ledger.rows.find((row) => row.idempotencyKey === 'vid')?.errorCode).toBe('timeout');

    const done = ledger.begin({ ...video(), idempotencyKey: 'done', scopeKey: 'create-media:video', now: opened });
    if (!done.ok) throw new Error('done');
    ledger.settle(done.ledgerId, 'success', { result: { videoUrl: 'https://cdn.example/old.mp4' } });
    const replay = ledger.begin({ ...video(), idempotencyKey: 'again', scopeKey: 'create-media:video', now: opened });
    expect(replay.ok && replay.replay && replay.ledgerId).toBe(done.ledgerId);
    const fresh = ledger.begin({ ...video(), idempotencyKey: 'fresh', scopeKey: 'create-media:video:fresh', now: opened });
    expect(fresh.ok && fresh.replay).toBe(false);
    expect(fresh.ok && fresh.ledgerId).not.toBe(done.ledgerId);
  });

  it('resets the daily bucket on the next UTC day and still enforces the month', () => {
    const ledger = createLedger();
    const day = new Date('2026-11-29T12:00:00Z');
    ledger.begin({ ...video(), now: day });
    ledger.begin({ ...video(), idempotencyKey: 'b', now: day });
    const next = ledger.begin({ ...video(), idempotencyKey: 'c', now: new Date('2026-11-30T00:00:00Z') });
    expect(next.ok).toBe(true);
    expect(ledger.account(user)?.spentDay).toBe(20);
    expect(ledger.account(user)?.spentMonth).toBe(60);
  });
});

describe('credit migration', () => {
  const sql = readFileSync('supabase/migrations/20261129103000_credit_ledger.sql', 'utf8');

  it('stores the locked allowances, rates, and endpoints and retires the old increment', () => {
    for (const value of ['100', '40', '500', '2000', '400']) {
      expect(sql).toContain(value);
    }
    for (const endpoint of Object.values(ENDPOINTS).flatMap((row) => Object.values(row))) {
      expect(sql).toContain(endpoint);
    }
    expect(sql).toContain('fal-ai/flux/schnell');
    expect(sql).toContain('ideogram/v4');
    expect(sql).toContain('FOR UPDATE');
    expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.begin_generation(uuid, jsonb) TO service_role');
    expect(sql).toContain('REVOKE ALL ON FUNCTION public.begin_generation(uuid, jsonb) FROM PUBLIC, anon, authenticated');
    expect(sql).toContain('REVOKE ALL ON FUNCTION public.consume_quota(text) FROM PUBLIC, anon, authenticated');
    expect(sql).not.toContain('usage_count = usage_count + 1');
    expect(sql).toContain("'replaced', true");
    expect(sql.slice(sql.indexOf('FUNCTION public.credit_ledger'))).not.toContain("'endpoint'");
  });

  it('refunds stale generations through settle_generation on balance, begin, and lookup', () => {
    const sweep = readFileSync('supabase/migrations/20261203220000_sweep_stale_generations.sql', 'utf8');
    expect(sweep).toContain('private.settle_generation');
    expect(sweep).not.toMatch(/FUNCTION\s+(private|public)\.refund/i);
    expect(sweep).toContain("interval '5 minutes'");
    expect(sweep).toContain("interval '10 minutes'");
    expect(sweep).toContain("interval '30 minutes'");
    expect(sweep).toContain('REVOKE ALL ON FUNCTION private.sweep_stale_generations(uuid) FROM PUBLIC, anon, authenticated');
    expect(sweep).toContain('credit_ledger_pending_created');
    expect(sweep).toContain('--   $$SELECT private.sweep_stale_generations(NULL)$$');
    const begin = sweep.slice(sweep.indexOf('FUNCTION private.begin_generation'), sweep.indexOf('FUNCTION private.lookup_generation'));
    expect(begin.indexOf('sweep_stale_generations(p_user_id)')).toBeGreaterThan(-1);
    expect(begin.indexOf('sweep_stale_generations(p_user_id)')).toBeLessThan(begin.indexOf('idempotency_key = v_key'));
    const lookup = sweep.slice(sweep.indexOf('FUNCTION private.lookup_generation'), sweep.indexOf('FUNCTION public.credit_balance'));
    expect(lookup).toContain('sweep_stale_generations(p_user_id)');
    expect(lookup).not.toContain('STABLE');
    const balance = sweep.slice(sweep.indexOf('FUNCTION public.credit_balance'));
    expect(balance.indexOf('sweep_stale_generations(v_uid)')).toBeLessThan(balance.indexOf('FOR UPDATE'));
  });

  it('adds error_code and settled_at without a second settle_generation overload', () => {
    const sql = readFileSync('supabase/migrations/20261204060658_generation_error_logging.sql', 'utf8');
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS error_code text');
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS settled_at timestamptz');
    expect(sql).toContain('p_error_code text DEFAULT NULL');
    expect(sql).toContain('DROP FUNCTION IF EXISTS private.settle_generation(uuid, uuid, text, text, jsonb, numeric, text, text, text)');
    expect(sql).toContain('DROP FUNCTION IF EXISTS public.settle_generation(uuid, uuid, text, text, jsonb, numeric, text, text, text)');
    expect(sql).toContain('REVOKE ALL ON FUNCTION private.settle_generation(uuid, uuid, text, text, jsonb, numeric, text, text, text, text) FROM PUBLIC, anon, authenticated');
    expect(sql).toContain('REVOKE ALL ON FUNCTION public.settle_generation(uuid, uuid, text, text, jsonb, numeric, text, text, text, text) FROM PUBLIC, anon, authenticated');
    expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.settle_generation(uuid, uuid, text, text, jsonb, numeric, text, text, text, text) TO service_role');
    expect(sql).toContain("'timeout'");
    expect(sql).toContain('error_code = p_error_code');
    expect(sql).toContain('settled_at = now()');
    expect(sql).toContain("CASE WHEN v_row.status = 'success' THEN settled_at ELSE now() END");
    const pending = sql.slice(sql.indexOf("p_status = 'pending'"), sql.indexOf("p_status = 'success'"));
    expect(pending).not.toContain('settled_at');
    expect(pending).not.toContain('error_code');
    const sweep = sql.slice(sql.indexOf('FUNCTION private.sweep_stale_generations'));
    expect(sweep).toContain("'Generation timed out.'");
    expect(sweep).toContain("'timeout'");
    expect(sweep).toContain("interval '5 minutes'");
    expect(sweep).toContain("interval '10 minutes'");
    expect(sweep).toContain("interval '30 minutes'");
    for (const file of ['generate-ad-image/index.ts', 'generate-ad-video/index.ts', 'generate-ideogram/index.ts']) {
      const source = readFileSync(`supabase/functions/${file}`, 'utf8');
      expect(source).toContain('console.error');
      expect(source).not.toContain('console.error(error');
      expect(source).not.toContain('FAL_KEY');
    }
    expect(readFileSync('src/integrations/supabase/types.ts', 'utf8')).toContain('p_error_code?: string');
    expect(readFileSync('supabase/functions/_shared/charge.ts', 'utf8')).toContain('p_error_code: extra?.errorCode');
  });
});

describe('generation error codes', () => {
  const prompt = 'UNIQUE-PROMPT-7b shoes on marble';

  function attempt(ledger: ReturnType<typeof createLedger>, key: string, over: Record<string, unknown> = {}) {
    return {
      key: () => 'present',
      begin: () => ledger.begin({ ...video(), idempotencyKey: key }),
      attach: (id: string, job: { requestId: string }) => { ledger.settle(id, 'pending', { providerJobId: job.requestId }); },
      settle: (id: string, outcome: 'success' | 'failed', extra?: { result?: unknown; actualCost?: number | null; error?: string | null; errorCode?: string | null }) => {
        ledger.settle(id, outcome, extra);
      },
      submit: async () => ({ requestId: `job-${key}` }),
      poll: async () => ({ state: 'success' as const, asset: { videoUrl: 'https://cdn.example/v.mp4' } }),
      find: () => null,
      ...over,
    };
  }

  it('stores a code for every failure, refunds once, and keeps the prompt and urls out of the snippet and the log', async () => {
    const ledger = createLedger();
    const logs: string[] = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((line?: unknown) => {
      logs.push(String(line));
    });
    const body = `https://fal.media/files/signed.png?token=SECRET&prompt=${encodeURIComponent(prompt)} ${prompt} Authorization: Key fal_live_abcdefghijklmnopqrstuvwxyz moderation blocked ${'x'.repeat(400)}`;
    const rejected = await falRejectedSubmit(new Response(body, { status: 422 }), prompt);
    expect(rejected.errorCode).toBe('submit_rejected');
    const snippet = rejected.message.slice('Generation failed (422): '.length);
    expect(snippet.length).toBeLessThanOrEqual(300);
    expect(snippet.length).toBe(300);
    expect(rejected.message).toContain('moderation blocked');
    expect(snippet).not.toContain(prompt);
    expect(snippet).not.toMatch(/https?:\/\//);
    expect(snippet).not.toContain('SECRET');
    expect(snippet).not.toContain('fal_live_');
    expect(await falRejectedSubmit(new Response('', { status: 422 }), prompt)).toMatchObject({
      message: 'Generation failed (422)',
      errorCode: 'submit_rejected',
    });
    expect((await falRejectedSubmit(new Response(`https://cdn.example/a.png?sig=${prompt}`, { status: 400 }), prompt)).message).toBe('Generation failed (400)');

    const submitted = await runCharged(attempt(ledger, 'reject', {
      submit: async () => { throw new ChargedError(rejected.message, rejected.errorCode); },
    }));
    expect(submitted.http).toBe(502);
    expect(submitted.body.code).toBe('refunded');
    expect(submitted.body).not.toHaveProperty('errorCode');
    expect(JSON.stringify(submitted.body)).not.toContain(prompt);
    expect(JSON.stringify(submitted.body)).not.toContain('submit_rejected');
    expect(JSON.stringify(submitted.body)).not.toContain('https://');
    const rejectedRow = ledger.rows.find((row) => row.idempotencyKey === 'reject');
    expect(rejectedRow?.status).toBe('refunded');
    expect(rejectedRow?.errorCode).toBe('submit_rejected');
    expect(rejectedRow?.error).toBe(rejected.message);
    expect(rejectedRow?.settledAt).toBeInstanceOf(Date);
    const settledAt = rejectedRow?.settledAt;
    expect(ledger.account(user)?.spentMonth).toBe(0);
    ledger.settle(rejectedRow!.id, 'failed', { error: 'again', errorCode: 'provider_error' });
    expect(rejectedRow?.errorCode).toBe('submit_rejected');
    expect(rejectedRow?.error).toBe(rejected.message);
    expect(rejectedRow?.settledAt).toEqual(settledAt);
    expect(ledger.account(user)?.spentMonth).toBe(0);

    const logged = logs.map((line) => JSON.parse(line)).find((item) => item.evt === 'generation');
    expect(logged).toMatchObject({
      evt: 'generation',
      ledgerId: rejectedRow?.id,
      userId: user,
      job: 'video',
      tier: 'good',
      status: 'failed',
      errorCode: 'submit_rejected',
    });
    expect(typeof logged.ms).toBe('number');
    expect(JSON.stringify(logs)).not.toContain(prompt);
    expect(JSON.stringify(logs)).not.toContain('https://');
    expect(JSON.stringify(logs)).not.toContain('fal_live_');
    expect(JSON.stringify(logs)).not.toContain('SECRET');

    for (const [status, code] of [[401, 'provider_auth'], [403, 'provider_auth'], [429, 'rate_limited'], [500, 'provider_error'], [404, 'submit_rejected']] as const) {
      const failure = await falRejectedSubmit(new Response('nope', { status }), prompt);
      expect(failure).toMatchObject({ errorCode: code, message: `Generation failed (${status}): nope` });
      await runCharged(attempt(ledger, `http-${status}`, {
        submit: async () => { throw new ChargedError(failure.message, failure.errorCode); },
      }));
      expect(ledger.rows.find((row) => row.idempotencyKey === `http-${status}`)).toMatchObject({
        status: 'refunded',
        errorCode: code,
        error: failure.message,
      });
    }

    expect(falPollFailure(401, {})).toEqual({ state: 'failed', error: 'provider 401', errorCode: 'provider_auth' });
    expect(falPollFailure(429, {})).toEqual({ state: 'failed', error: 'provider 429', errorCode: 'rate_limited' });
    expect(falPollFailure(404, {})).toEqual({ state: 'failed', error: 'provider 404', errorCode: 'submit_rejected' });
    const polls = [
      falPollFailure(404, {}),
      falPollFailure(401, {}),
      falPollFailure(429, {}),
      falPollFailure(503, {}),
      falPollFailure(200, { status: 'FAILED' }),
      { state: 'failed' as const, error: 'no asset', errorCode: 'no_asset' as const },
    ];
    for (const sample of polls) {
      if (!sample) throw new Error('poll');
      const key = `poll-${sample.errorCode}-${sample.error}`;
      await runCharged(attempt(ledger, key, { poll: async () => sample }));
      expect(ledger.rows.find((row) => row.idempotencyKey === key)).toMatchObject({
        status: 'refunded',
        error: sample.error,
        errorCode: sample.errorCode,
      });
    }

    await runCharged(attempt(ledger, 'network', {
      submit: async () => { throw new TypeError(`fetch failed https://queue.fal.run/fal-ai/flux/schnell?token=SECRET&prompt=${encodeURIComponent(prompt)}`); },
    }));
    const network = ledger.rows.find((row) => row.idempotencyKey === 'network');
    expect(network?.errorCode).toBe('network');
    expect(network?.status).toBe('refunded');
    expect(network?.error).not.toMatch(/https?:\/\//);
    expect(network?.error).not.toContain('SECRET');
    expect(network?.error).not.toContain(prompt);
    expect(network?.error).not.toContain('UNIQUE-PROMPT');

    const opened = ledger.begin({ ...video(), idempotencyKey: 'missing-key' });
    if (!opened.ok) throw new Error('hold');
    ledger.settle(opened.ledgerId, 'pending', { providerJobId: 'job-missing' });
    const missing = await runCharged({
      ...attempt(ledger, 'missing-key'),
      key: () => null,
      find: () => {
        const replay = ledger.begin({ ...video(), idempotencyKey: 'missing-key' });
        return replay.ok ? replay : null;
      },
    }, 'job-missing');
    expect(missing.http).toBe(503);
    expect(missing.providerCalls).toBe(0);
    expect(missing.body).not.toHaveProperty('errorCode');
    expect(JSON.stringify(missing.body)).not.toContain('not_configured');
    expect(ledger.rows.find((row) => row.idempotencyKey === 'missing-key')).toMatchObject({
      status: 'refunded',
      errorCode: 'not_configured',
    });
    expect(ledger.account(user)?.spentMonth).toBe(0);
    spy.mockRestore();
  });

  it('sets settled_at once on success and does not throw when logging fails', async () => {
    const ledger = createLedger();
    const logs: string[] = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((line?: unknown) => {
      logs.push(String(line));
    });
    const pending = await runCharged(attempt(ledger, 'still-open', {
      poll: async () => ({ state: 'pending' as const }),
    }));
    expect(pending.body.status).toBe('pending');
    expect(ledger.rows.find((row) => row.idempotencyKey === 'still-open')).toMatchObject({
      status: 'pending',
      errorCode: null,
      settledAt: null,
    });
    expect(logs.some((line) => line.includes('"evt":"generation"'))).toBe(false);

    const done = await runCharged(attempt(ledger, 'done'));
    expect(done.http).toBe(200);
    const row = ledger.rows.find((item) => item.idempotencyKey === 'done');
    expect(row?.status).toBe('success');
    expect(row?.errorCode).toBeNull();
    expect(row?.settledAt).toBeInstanceOf(Date);
    const firstSettled = row?.settledAt;
    ledger.settle(row!.id, 'success', { now: new Date('2026-12-05T00:00:00Z'), errorCode: 'provider_error' });
    expect(row?.settledAt).toEqual(firstSettled);
    expect(row?.errorCode).toBeNull();
    expect(ledger.account(user)?.spentMonth).toBe(40);
    const successLog = logs.map((line) => JSON.parse(line)).find((item) => item.status === 'success');
    expect(successLog).toMatchObject({ evt: 'generation', errorCode: null, job: 'video', tier: 'good', userId: user });
    spy.mockRestore();

    const quiet = createLedger();
    const broken = vi.spyOn(console, 'log').mockImplementation(() => { throw new Error('log broke'); });
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => { throw new Error('error broke'); });
    const settled = await runCharged(attempt(quiet, 'quiet'));
    expect(settled.http).toBe(200);
    expect(quiet.rows[0].status).toBe('success');
    const failedSettle = await runCharged(attempt(quiet, 'rpc', {
      settle: async () => { throw new Error('rpc down'); },
      submit: async () => { throw new Error('down'); },
    }));
    expect(failedSettle.http).toBe(500);
    expect(failedSettle.body.code).toBe('settle_failed');
    expect(failedSettle.body).not.toHaveProperty('errorCode');
    expect(JSON.stringify(failedSettle.body)).not.toContain('rpc down');
    expect(quiet.rows.find((item) => item.idempotencyKey === 'rpc')?.status).toBe('pending');
    broken.mockRestore();
    errorSpy.mockRestore();
  });
});
