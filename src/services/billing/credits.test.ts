import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { createLedger, historyLimit } from '../../../supabase/functions/_shared/creditLedger.ts';
import { StorageFullError, extensionFor, MAX_MEDIA_BYTES, outputUrls, persistOutputs } from '../../../supabase/functions/_shared/persistOutputs.ts';
import { ChargedError, falImageBody, falPollFailure, falRejectedSubmit, falStatusStep, falVideoBody, providerSnippet, videoJobOptions } from '../../../supabase/functions/_shared/falRequest.ts';
import { ENDPOINTS, FLUX_ENDPOINT, IDEOGRAM_ENDPOINT } from '../../../supabase/functions/_shared/falEndpoints.ts';
import { MESSAGES, chargeablePhotos, legalVideoChoice, planSlug, quoteImage, quoteVideo, refundNotice } from '../../../supabase/functions/_shared/lockedPlan.ts';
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
      return 'message' in quoted ? quoted.message : quoted.credits;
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
    const photo = 'https://cdn.example/a.jpg';
    const second = 'https://cdn.example/b.jpg';
    const turbo = falVideoBody(good, { prompt: 'A shoe turns.', images: [photo], aspectRatio: '9:16' });
    expect(turbo.resolution).toBe('480P');
    expect(turbo.prompt_expansion_mode).toBe('disabled');
    expect(turbo).not.toHaveProperty('reference_video_urls');
    expect(turbo).not.toHaveProperty('generate_audio');
    expect(turbo).not.toHaveProperty('audio');
    expect(turbo).not.toHaveProperty('aspect_ratio');
    expect(String(turbo.prompt)).toContain('A shoe turns.');
    expect(String(turbo.prompt)).toContain('No warping, melting, squishing, or stretching.');
    expect(String(turbo.prompt)).toMatch(/no spoken voiceover/i);
    const guided = 'Hold the bottle.\nNo warping, melting, squishing, or stretching.';
    expect(falVideoBody(good, { prompt: guided, images: [photo] }).prompt).toBe(guided);
    expect(falVideoBody(better, { prompt: 'A shoe turns.', images: [photo] }).resolution).toBe('768P');
    expect(falVideoBody(better, { prompt: 'A shoe turns.', images: [photo] }).prompt).toBe('A shoe turns.');
    const kling = falVideoBody(best, { prompt: 'A shoe turns.', images: [photo], aspectRatio: '9:16' });
    expect(kling.generate_audio).toBe(false);
    expect(kling).not.toHaveProperty('resolution');
    expect(kling).not.toHaveProperty('aspect_ratio');
    expect(falVideoBody(best, { prompt: 'A shoe turns.', images: [photo], generateAudio: true }).generate_audio).toBe(true);
    const refs = falVideoBody(reference, { prompt: 'Image 1 and Image 2.', images: [photo, second], aspectRatio: '9:16' });
    expect(refs.generate_audio).toBe(false);
    expect(refs.aspect_ratio).toBe('9:16');
    expect(refs).not.toHaveProperty('reference_video_urls');
    expect(JSON.stringify(refs)).not.toContain('video_url');
    const miniRef = falVideoBody(
      { ...good, endpoint: ENDPOINTS.reference.good },
      { prompt: 'Image 1 and Image 2.', images: [photo, second], aspectRatio: '1:1', generateAudio: true },
    );
    expect(miniRef.aspect_ratio).toBe('1:1');
    expect(miniRef).not.toHaveProperty('generate_audio');
    expect(miniRef).not.toHaveProperty('audio');
    const wan = falVideoBody(
      { ...reference, endpoint: ENDPOINTS.reference.better, resolution: '480p' },
      { prompt: 'Image 1 and Image 2.', images: [photo, second], aspectRatio: '9:16' },
    );
    expect(wan.audio).toBe(false);
    expect(wan.aspect_ratio).toBe('9:16');
    expect(wan).not.toHaveProperty('generate_audio');
    expect(falVideoBody(
      { ...reference, endpoint: ENDPOINTS.reference.better, resolution: '480p' },
      { prompt: 'Image 1 and Image 2.', images: [photo, second], generateAudio: true },
    ).audio).toBe(true);
    const grokQuote = quoteVideo({ plan: 'pro', tier: 'good', resolution: '480p', duration: 5, imageCount: 0, videoCount: 1, referenceVideoCount: 0 });
    const editQuote = quoteVideo({ plan: 'pro', tier: 'best', resolution: '480p', duration: 5, imageCount: 0, videoCount: 1, referenceVideoCount: 0 });
    if (!grokQuote.ok || !editQuote.ok) throw new Error('v2v quote');
    grokQuote.endpoint = ENDPOINTS.v2v.good;
    editQuote.endpoint = ENDPOINTS.v2v.best;
    const clip = 'https://cdn.example/in.mp4';
    const grok = falVideoBody(grokQuote, { prompt: 'Brighten the bottle.', images: [], videoUrl: clip, aspectRatio: '9:16' });
    expect(grok).toMatchObject({ prompt: 'Brighten the bottle.', video_url: clip, resolution: '480p' });
    expect(grok).not.toHaveProperty('generate_audio');
    expect(grok).not.toHaveProperty('audio');
    expect(grok).not.toHaveProperty('aspect_ratio');
    const edited = falVideoBody(editQuote, { prompt: 'Brighten the bottle.', images: [], videoUrl: clip, generateAudio: true });
    expect(edited).toMatchObject({ video_url: clip, keep_audio: true });
    expect(edited).not.toHaveProperty('generate_audio');
    expect(videoJobOptions({ aspectRatio: '9:16' })).toEqual({ aspectRatio: '9:16', generateAudio: false });
    expect(videoJobOptions({ aspect: '1:1', generate_audio: true })).toEqual({ aspectRatio: '1:1', generateAudio: true });
    expect(videoJobOptions({ aspectRatio: '4:5', audio: true })).toEqual({ aspectRatio: '', generateAudio: false });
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
      if (!endpoint || endpoint.includes('motion-control') || endpoint.includes('ai-avatar')) continue;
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

describe('generation history', () => {
  function attempt(ledger: ReturnType<typeof createLedger>, key: string, over: Record<string, unknown> = {}) {
    return {
      key: () => 'present',
      begin: () => ledger.begin({ ...video(), idempotencyKey: key, prompt: 'A red shoe on marble' }),
      attach: (id: string, job: { requestId: string }) => { ledger.settle(id, 'pending', { providerJobId: job.requestId }); },
      settle: (id: string, outcome: 'success' | 'failed', extra?: { result?: unknown; actualCost?: number | null; error?: string | null; errorCode?: string | null }) => {
        ledger.settle(id, outcome, extra);
      },
      submit: async () => ({ requestId: `job-${key}` }),
      poll: async () => ({ state: 'success' as const, asset: { videoUrl: 'https://cdn.example/v.mp4', imageUrl: 'https://cdn.example/v.mp4' } }),
      find: () => null,
      ...over,
    };
  }

  function responseFor(contentType: string, length: number | null, bytes = new Uint8Array([1, 2, 3, 4])): Response {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    });
    const headers = new Headers({ 'content-type': contentType });
    if (length !== null) headers.set('content-length', String(length));
    return { ok: true, headers, body: stream } as Response;
  }

  it('stores the prompt and truncates it to 2000 characters', () => {
    const stored = (prompt?: string | null) => {
      const ledger = createLedger();
      const opened = ledger.begin({
        ...video(),
        idempotencyKey: 'once',
        ...(prompt !== undefined ? { prompt } : {}),
      });
      expect(opened.ok).toBe(true);
      return ledger.rows[0].prompt;
    };
    const long = `${'shoe '.repeat(500)}tail`;
    expect(Array.from(long).length).toBeGreaterThan(2000);
    expect(stored(long)).toBe(Array.from(long).slice(0, 2000).join(''));
    expect(Array.from(stored(long) || '').length).toBe(2000);
    expect(stored('A red shoe')).toBe('A red shoe');
    expect(stored()).toBeNull();
    expect(stored(null)).toBeNull();
    expect(stored('')).toBe('');
    const sql = readFileSync('supabase/migrations/20261204063903_generation_history.sql', 'utf8');
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS prompt text');
    expect(sql).toContain("left(p_request->>'prompt', 2000)");
    const charge = readFileSync('supabase/functions/_shared/charge.ts', 'utf8');
    const request = charge.slice(charge.indexOf('const request = {'), charge.indexOf('if (!pollId && !prompt)'));
    expect(request).toContain('prompt,');
    const sweep = readFileSync('supabase/migrations/20261203220000_sweep_stale_generations.sql', 'utf8');
    const signature = 'private.begin_generation(p_user_id uuid, p_request jsonb)';
    const sourceOf = (file: string) => {
      const start = file.indexOf(`CREATE OR REPLACE FUNCTION ${signature}`);
      const end = file.indexOf('\n$$;', start);
      return file.slice(start, end + '\n$$;'.length);
    };
    const stripped = sourceOf(sql).replace(', prompt', '').replace(", left(p_request->>'prompt', 2000)", '');
    expect(stripped).toBe(sourceOf(sweep));
    expect(sql).toContain('REVOKE ALL ON FUNCTION private.begin_generation(uuid, jsonb) FROM PUBLIC, anon, authenticated');
    expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.begin_generation(uuid, jsonb) TO service_role');
  });

  it('calls persist after success and stores paths without changing the browser payload', async () => {
    const ledger = createLedger();
    const uploads: { path: string; body: unknown; contentType: string; sizeBytes: number }[] = [];
    const result = await runCharged(attempt(ledger, 'saved', {
      persist: async (gate: { ledgerId: string; userId?: string }, asset: unknown) => {
        const media = responseFor('video/mp4', 4);
        await persistOutputs(asset, {
          userId: gate.userId || user,
          ledgerId: gate.ledgerId,
          download: async () => media,
          upload: async (path, body, contentType, sizeBytes) => { uploads.push({ path, body, contentType, sizeBytes }); },
          settle: async (stored) => { ledger.settle(gate.ledgerId, 'success', { result: stored }); },
          log: () => { throw new Error('persist should succeed'); },
        });
      },
    }));
    const row = ledger.rows.find((item) => item.idempotencyKey === 'saved');
    expect(result.http).toBe(200);
    expect(result.body).toMatchObject({ status: 'success', videoUrl: 'https://cdn.example/v.mp4' });
    expect(result.body).not.toHaveProperty('paths');
    expect(uploads).toHaveLength(1);
    expect(uploads[0].contentType).toBe('video/mp4');
    expect(uploads[0].sizeBytes).toBe(4);
    expect(uploads[0].body).toBeInstanceOf(ReadableStream);
    expect(uploads[0].path).toBe(`${user}/generations/${row?.id}-0.mp4`);
    expect(row?.paths).toEqual([uploads[0].path]);
    expect(row?.result).toMatchObject({ videoUrl: 'https://cdn.example/v.mp4', paths: [uploads[0].path] });
    expect(row?.status).toBe('success');
    expect(ledger.account(user)?.spentMonth).toBe(20);
    expect(outputUrls({ videoUrl: 'https://cdn.example/v.mp4', imageUrl: 'https://cdn.example/a.png', images: ['https://cdn.example/a.png', 'https://cdn.example/b.png'] })).toEqual([
      'https://cdn.example/v.mp4',
      'https://cdn.example/a.png',
      'https://cdn.example/b.png',
    ]);
    expect(extensionFor('image/jpeg; charset=binary')).toBe('jpg');
    expect(extensionFor('image/png')).toBe('png');
  });

  it('still returns success and does not refund when persist throws or a copy fails', async () => {
    const ledger = createLedger();
    const logs: string[] = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((line?: unknown) => { logs.push(String(line)); });
    const thrown = await runCharged(attempt(ledger, 'boom', {
      persist: async () => { throw new Error('copy failed https://fal.media/secret?token=abc'); },
    }));
    expect(thrown.http).toBe(200);
    expect(thrown.body).toMatchObject({ status: 'success', videoUrl: 'https://cdn.example/v.mp4', creditsCharged: 20 });
    expect(thrown.body).not.toHaveProperty('paths');
    expect(thrown.body).not.toHaveProperty('code');
    const row = ledger.rows.find((item) => item.idempotencyKey === 'boom');
    expect(row?.status).toBe('success');
    expect(row?.paths).toEqual([]);
    expect(ledger.account(user)?.spentMonth).toBe(20);
    const failure = logs.map((line) => JSON.parse(line)).find((item) => item.errorCode === 'persist_failed');
    expect(failure).toMatchObject({ evt: 'generation', status: 'success', errorCode: 'persist_failed', ledgerId: row?.id, userId: user, job: 'video' });
    expect(JSON.stringify(logs)).not.toContain('fal.media');
    expect(JSON.stringify(logs)).not.toContain('secret');
    spy.mockRestore();

    const quiet = createLedger();
    let settled = false;
    let logged = 0;
    await expect(persistOutputs(
      { videoUrl: 'https://cdn.example/v.mp4', endpoint: 'fal-ai/kling-video/v3/pro/image-to-video', actualCost: 9 },
      {
        userId: user,
        ledgerId: 'led_x',
        download: async () => { throw new Error('https://fal.media/secret'); },
        upload: async () => { throw new Error('upload'); },
        settle: async () => { settled = true; },
        log: () => { logged += 1; },
      },
    )).resolves.toBeUndefined();
    expect(settled).toBe(false);
    expect(logged).toBe(1);
    expect(quiet.rows).toHaveLength(0);

    let uploaded = false;
    let skipped = 0;
    await persistOutputs({ videoUrl: 'https://cdn.example/huge.mp4' }, {
      userId: user,
      ledgerId: 'led_y',
      download: async () => responseFor('video/mp4', MAX_MEDIA_BYTES + 1),
      upload: async () => { uploaded = true; },
      settle: async () => { settled = true; },
      log: () => { skipped += 1; },
    });
    expect(uploaded).toBe(false);
    expect(settled).toBe(false);
    expect(skipped).toBe(1);
    expect(MAX_MEDIA_BYTES).toBe(52428800);
  });

  it('lets a quota refusal escape so the hold can be refunded', async () => {
    await expect(persistOutputs({ videoUrl: 'https://cdn.example/v.mp4' }, {
      userId: user,
      ledgerId: 'led_full',
      download: async () => responseFor('video/mp4', 4),
      upload: async () => { throw new StorageFullError(); },
      settle: async () => { throw new Error('must not settle'); },
      log: () => { throw new Error('must not log as persist_failed'); },
    })).rejects.toBeInstanceOf(StorageFullError);
  });

  it('refuses a full library before opening a credit hold', async () => {
    const ledger = createLedger();
    let began = 0;
    const result = await runCharged(attempt(ledger, 'full', {
      storage: async () => ({ ok: false, message: 'Your 5 GB of media storage is full. Nothing was generated and no credits were used.' }),
      begin: () => {
        began += 1;
        return ledger.begin({ ...video(), idempotencyKey: 'full', prompt: 'A red shoe on marble' });
      },
    }));
    expect(result.http).toBe(409);
    expect(result.providerCalls).toBe(0);
    expect(result.body).toMatchObject({
      code: 'storage_full',
      creditsCharged: 0,
      error: 'Your 5 GB of media storage is full. Nothing was generated and no credits were used.',
    });
    expect(began).toBe(0);
    expect(ledger.rows).toHaveLength(0);
  });

  it('takes no credits when storage cannot be checked', async () => {
    const ledger = createLedger();
    const result = await runCharged(attempt(ledger, 'unchecked', {
      storage: async () => { throw new Error('media_storage missing'); },
    }));
    expect(result.http).toBe(503);
    expect(result.providerCalls).toBe(0);
    expect(result.body).toMatchObject({ code: 'storage_unavailable', creditsCharged: 0, error: MESSAGES.storageUnchecked });
    expect(ledger.rows).toHaveLength(0);
  });

  it('refunds the hold when saving the file hits the quota', async () => {
    const ledger = createLedger();
    const result = await runCharged(attempt(ledger, 'quota', {
      persist: async () => { throw new StorageFullError(); },
    }));
    expect(result.http).toBe(409);
    expect(result.providerCalls).toBe(1);
    expect(result.body).toMatchObject({
      code: 'storage_full',
      status: 'refunded',
      creditsCharged: 0,
      creditsReturned: 20,
    });
    expect(result.body.error).toContain('Your media storage is full.');
    expect(result.body.error).toContain('Your 20 credits were returned.');
    const row = ledger.rows.find((item) => item.idempotencyKey === 'quota');
    expect(row?.status).toBe('refunded');
    expect(row?.errorCode).toBe('storage_full');
    expect(ledger.account(user)?.spentMonth).toBe(0);
  });

  it('keeps the first settle when success is recorded again', () => {
    const ledger = createLedger();
    const opened = ledger.begin({ ...video(), idempotencyKey: 'twice', prompt: 'A red shoe' });
    if (!opened.ok) throw new Error('hold');
    const when = new Date('2026-12-04T00:00:00Z');
    ledger.settle(opened.ledgerId, 'success', {
      result: { videoUrl: 'https://cdn.example/v.mp4' },
      actualCost: 0.25,
      now: when,
    });
    const spent = ledger.account(user)?.spentMonth;
    const row = ledger.rows[0];
    ledger.settle(opened.ledgerId, 'success', {
      result: { videoUrl: 'https://cdn.example/v.mp4', paths: [`${user}/generations/${row.id}-0.mp4`] },
      now: new Date('2026-12-05T00:00:00Z'),
      errorCode: 'persist_failed',
    });
    expect(ledger.account(user)?.spentMonth).toBe(spent);
    expect(row.status).toBe('success');
    expect(row.settledAt).toEqual(when);
    expect(row.errorCode).toBeNull();
    expect(row.actualCost).toBe(0.25);
    expect(row.paths).toEqual([`${user}/generations/${row.id}-0.mp4`]);
    expect(row.credits).toBe(20);
  });

  it('matches history rules and hides only the caller row', () => {
    const ledger = createLedger();
    const other = 'user-b';
    const first = ledger.begin({
      ...video(),
      idempotencyKey: 'older',
      prompt: 'first clip',
      createdAt: new Date('2026-12-01T00:00:00Z'),
    });
    const second = ledger.begin({
      ...video(),
      idempotencyKey: 'newer',
      prompt: 'second clip',
      createdAt: new Date('2026-12-03T00:00:00Z'),
    });
    if (!first.ok || !second.ok) throw new Error('hold');
    ledger.settle(first.ledgerId, 'failed', { error: 'raw fal-ai/kling https://cdn.example/secret', errorCode: 'provider_error' });
    ledger.settle(second.ledgerId, 'success', {
      result: {
        videoUrl: 'https://cdn.example/v.mp4',
        endpoint: 'fal-ai/kling-video/v3/pro/image-to-video',
        actual_cost: 1.5,
        estimated_cost: 2,
        error: 'raw provider text',
        paths: [`${user}/generations/${second.ledgerId}-0.mp4`],
      },
    });
    ledger.begin({
      userId: user,
      plan: 'free',
      job: 'image',
      idempotencyKey: 'poster',
      prompt: 'a poster',
      createdAt: new Date('2026-12-02T00:00:00Z'),
      image: { plan: 'free', textInImage: false, speed: 'turbo', width: 1024, height: 1024, quantity: 1 },
    });
    ledger.begin({ userId: user, plan: 'free', job: 'ad_copy', idempotencyKey: 'copy', prompt: 'headline' });
    const theirs = ledger.begin({ ...video(), userId: other, idempotencyKey: 'theirs', prompt: 'other person' });
    if (!theirs.ok) throw new Error('hold');

    const page = ledger.history(user);
    expect(page.map((item) => item.prompt)).toEqual(['second clip', 'a poster', 'first clip']);
    expect(page.map((item) => item.job)).toEqual(['video', 'image', 'video']);
    expect(ledger.history(other).map((item) => item.id)).toEqual([theirs.ledgerId]);
    expect(ledger.history(user, { kind: 'image' }).map((item) => item.job)).toEqual(['image']);
    expect(ledger.history(user, { before: new Date('2026-12-03T00:00:00Z') }).map((item) => item.prompt)).toEqual(['a poster', 'first clip']);
    expect(ledger.history(user, { limit: 1 })).toHaveLength(1);
    expect(ledger.history(user, { limit: 0 })).toHaveLength(1);
    expect(ledger.history(user, { limit: 100 })).toHaveLength(3);
    expect(historyLimit(undefined)).toBe(24);
    expect(historyLimit(null)).toBe(1);
    expect(historyLimit(0)).toBe(1);
    expect(historyLimit(100)).toBe(50);

    const failed = page.find((item) => item.prompt === 'first clip');
    expect(failed?.error).toBe('Generation failed. Your 20 credits were returned.');
    expect(failed?.status).toBe('refunded');
    const saved = page.find((item) => item.prompt === 'second clip');
    expect(saved?.error).toBeNull();
    expect(saved?.result).toEqual({
      videoUrl: 'https://cdn.example/v.mp4',
      paths: [`${user}/generations/${second.ledgerId}-0.mp4`],
    });
    const dumped = JSON.stringify(ledger.history(user));
    for (const secret of ['endpoint', 'actual_cost', 'estimated_cost', 'errorCode', 'providerJobId', 'statusUrl', 'responseUrl', 'fal-ai', 'kling', 'secret', 'provider_error', 'raw provider']) {
      expect(dumped).not.toContain(secret);
    }

    const target = ledger.rows.find((row) => row.id === first.ledgerId);
    ledger.hide(other, first.ledgerId);
    expect(target?.hiddenAt).toBeNull();
    expect(ledger.history(user).some((item) => item.id === first.ledgerId)).toBe(true);
    const hiddenAt = new Date('2026-12-04T01:00:00Z');
    ledger.hide(user, first.ledgerId, hiddenAt);
    expect(target?.hiddenAt).toEqual(hiddenAt);
    expect(ledger.rows.find((row) => row.id === first.ledgerId)).toBe(target);
    expect(ledger.history(user).some((item) => item.id === first.ledgerId)).toBe(false);
    expect(ledger.history(other)).toHaveLength(1);
  });

  it('keeps provider endpoints, costs, and raw errors out of generation_history', () => {
    const sql = readFileSync('supabase/migrations/20261204063903_generation_history.sql', 'utf8');
    const history = sql.slice(sql.indexOf('FUNCTION public.generation_history'), sql.indexOf('FUNCTION public.hide_generation'));
    for (const secret of ['endpoint', 'error_code', 'provider_job_id', 'status_url', 'response_url', 'actual_cost', 'estimated_cost', 'fal-ai', 'kling', 'ideogram', 'minimax', 'ledger.error']) {
      expect(history).not.toContain(secret);
    }
    expect(history).toContain('auth.uid()');
    expect(history).toContain('SECURITY DEFINER');
    expect(history).toContain('SET search_path = private, public');
    expect(history).toContain("ledger.job IN ('image', 'video')");
    expect(history).toContain('ledger.hidden_at IS NULL');
    expect(history).toContain('ORDER BY ledger.created_at DESC');
    expect(history).toContain('least(greatest(p_limit, 1), 50)');
    expect(history).toContain("'Generation failed. Your ' || ledger.credits::text || ' credits were returned.'");
    expect(history).toContain('REVOKE ALL ON FUNCTION public.generation_history(text, integer, timestamptz) FROM PUBLIC, anon');
    expect(history).toContain('GRANT EXECUTE ON FUNCTION public.generation_history(text, integer, timestamptz) TO authenticated');
    const hide = sql.slice(sql.indexOf('FUNCTION public.hide_generation'));
    expect(hide).toContain('SET hidden_at = now()');
    expect(hide).toContain('user_id = v_uid');
    expect(hide).not.toMatch(/DELETE/i);
    expect(hide).toContain('REVOKE ALL ON FUNCTION public.hide_generation(uuid) FROM PUBLIC, anon');
    expect(hide).toContain('GRANT EXECUTE ON FUNCTION public.hide_generation(uuid) TO authenticated');
    expect(sql).not.toContain('FUNCTION public.credit_ledger');
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS hidden_at timestamptz');
    const types = readFileSync('src/integrations/supabase/types.ts', 'utf8');
    expect(types).toContain('generation_history:');
    expect(types).toContain('hide_generation:');
    expect(types).toContain('p_kind?: string');
    expect(types).toContain('p_limit?: number');
    expect(types).toContain('p_before?: string');
    expect(types).toContain('p_id: string');
    expect(types).toContain('prompt: string | null');
    expect(readFileSync('supabase/functions/_shared/charge.ts', 'utf8')).toContain('persist: (gate, asset) => persistGeneration');
    expect(readFileSync('supabase/functions/_shared/runCharged.ts', 'utf8')).toContain("logGeneration(gate, 'success', 'persist_failed', started)");
  });
});
