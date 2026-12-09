import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ENDPOINTS } from '../../../supabase/functions/_shared/falEndpoints.ts';
import { ChargedError, MOTION_BODY_MESSAGE, falRejectedSubmit, falVideoBody, motionBodyNotDetected } from '../../../supabase/functions/_shared/falRequest.ts';
import { MAX_MEDIA_BYTES } from '../../../supabase/functions/_shared/persistOutputs.ts';
import { MESSAGES, maxMotionSeconds, quoteVideo, roundMotionSeconds } from '../../../supabase/functions/_shared/lockedPlan.ts';
import { MAX_UPLOAD_BYTES } from './uploads';
import { motionLengthMessage, motionSizeProblem, quoteMotionClip, secondsFromLibraryAsset } from './motion';
import { planLibraryUse } from '@/components/ad-studio/libraryAssets';
import type { MediaAsset } from '@/hooks/useMediaLibrary';
import { createLedger } from '../../../supabase/functions/_shared/creditLedger.ts';
import { runCharged } from '../../../supabase/functions/_shared/runCharged.ts';

function quote(plan: 'free' | 'starter' | 'pro', tier: 'good' | 'better' | 'best', seconds: number, orientation: 'image' | 'video' = 'image') {
  return quoteVideo({
    plan,
    tier,
    resolution: '480p',
    duration: seconds,
    imageCount: 1,
    videoCount: 1,
    referenceVideoCount: 1,
    mode: 'motion',
    characterOrientation: orientation,
  });
}

describe('copy motion quotes', () => {
  it('prices Better at 10 credits a second and Best at 22, and refuses Free', () => {
    expect(quote('starter', 'better', 8)).toMatchObject({ ok: true, credits: 80, mode: 'motion', duration: 8 });
    expect(quote('starter', 'better', 8.4)).toMatchObject({ ok: true, credits: 80, duration: 8 });
    expect(quote('pro', 'better', 10, 'image')).toMatchObject({ ok: true, credits: 100, duration: 10 });
    expect(quote('pro', 'better', 30, 'video')).toMatchObject({ ok: true, credits: 300, duration: 30 });
    expect(quote('pro', 'best', 10, 'image')).toMatchObject({ ok: true, credits: 220, duration: 10 });
    expect(quote('pro', 'best', 30, 'video')).toMatchObject({ ok: true, credits: 660, duration: 30 });
    expect(quote('pro', 'best', 10.5, 'image')).toMatchObject({ ok: false, message: MESSAGES.tooLong });
    expect(quote('starter', 'better', 8.5)).toMatchObject({ ok: false, message: MESSAGES.tooLong });
    expect(quote('starter', 'better', 9, 'video')).toMatchObject({ ok: false, message: MESSAGES.tooLong });
    expect(quote('free', 'better', 5)).toMatchObject({ ok: false, message: MESSAGES.motionPlan });
    expect(quoteVideo({
      plan: 'pro', tier: 'better', resolution: '480p', duration: 5,
      imageCount: 1, videoCount: 0, referenceVideoCount: 0, mode: 'motion',
    })).toMatchObject({ ok: false, message: MESSAGES.motionStyle });
    expect(quote('starter', 'best', 5)).toMatchObject({ ok: false, message: 'Best is available on Pro.' });
    expect(quote('pro', 'good', 5)).toMatchObject({ ok: false, message: MESSAGES.motionQuality });
    expect(quote('pro', 'better', 0.2)).toMatchObject({ ok: false, message: MESSAGES.motionShort });
    expect(roundMotionSeconds(7.5)).toBe(8);
    expect(maxMotionSeconds('starter', 'better', 'video')).toBe(8);
    expect(maxMotionSeconds('pro', 'best', 'image')).toBe(10);
    expect(maxMotionSeconds('pro', 'best', 'video')).toBe(30);
    expect(maxMotionSeconds('free', 'better', 'video')).toBe(0);
  });

  it('still refuses a reference video on every mode except copy motion', () => {
    expect(quoteVideo({
      plan: 'pro',
      tier: 'good',
      resolution: '480p',
      duration: 5,
      imageCount: 1,
      videoCount: 1,
      referenceVideoCount: 1,
    })).toMatchObject({ ok: false, message: MESSAGES.referenceVideo });
    expect(quoteVideo({
      plan: 'pro',
      tier: 'better',
      resolution: '480p',
      duration: 5,
      imageCount: 0,
      videoCount: 1,
      referenceVideoCount: 0,
    })).toMatchObject({ ok: true, mode: 'v2v', credits: 85 });
  });

  it('stores the same rates and routes in the migration', () => {
    const sql = readFileSync('supabase/migrations/20261209223000_copy_motion.sql', 'utf8');
    expect(sql).toContain("('video.motion.better.480', 10");
    expect(sql).toContain("('video.motion.best.720', 22");
    expect(sql).toContain(ENDPOINTS.motion.better);
    expect(sql).toContain(ENDPOINTS.motion.best);
    expect(sql).toContain('Copy motion is available on Starter.');
    expect(sql).toContain('Reference videos are not available yet.');
    expect(sql.indexOf("= 'motion'")).toBeLessThan(sql.indexOf('Reference videos are not available yet.'));
  });
});

describe('copy motion provider body', () => {
  const image = 'https://cdn.example/portrait.jpg';
  const video = 'https://cdn.example/move.mp4';
  const face = 'https://cdn.example/face.jpg';
  const angle = 'https://cdn.example/angle.jpg';

  function priced(tier: 'better' | 'best') {
    const quoted = quoteMotionClip(tier === 'better' ? 'starter' : 'pro', tier, 'video', 6);
    if (!quoted.ok) throw new Error('quote');
    quoted.endpoint = ENDPOINTS.motion[tier];
    return quoted;
  }

  it('builds the motion payload and attaches a face element only for Best when orientation is video', () => {
    const elements = [{ frontalImageUrl: face, referenceImageUrls: [angle] }];
    const noted = 'Identity notes: short dark hair, warm brown eyes.\nHold the bottle.';
    const bestVideo = falVideoBody(priced('best'), {
      prompt: noted,
      images: [image],
      videoUrl: video,
      elements,
      characterOrientation: 'video',
      keepOriginalSound: false,
    });
    expect(bestVideo).toMatchObject({
      image_url: image,
      video_url: video,
      character_orientation: 'video',
      keep_original_sound: false,
      elements: [{ frontal_image_url: face, reference_image_urls: [angle] }],
    });
    expect(bestVideo.prompt).toBe(`The character is @Element1.\n${noted}`);
    expect(bestVideo).not.toHaveProperty('duration');

    const bestImage = falVideoBody({ ...priced('best'), duration: 8 }, {
      prompt: noted,
      images: [image],
      videoUrl: video,
      elements,
      characterOrientation: 'image',
    });
    expect(bestImage.character_orientation).toBe('image');
    expect(bestImage.keep_original_sound).toBe(true);
    expect(bestImage).not.toHaveProperty('elements');
    expect(bestImage.prompt).toBe(noted);
    expect(JSON.stringify(bestImage)).not.toContain('@Element1');

    const better = falVideoBody(priced('better'), {
      prompt: '',
      images: [image],
      videoUrl: video,
      elements,
      characterOrientation: 'video',
    });
    expect(better).not.toHaveProperty('elements');
    expect(better).not.toHaveProperty('prompt');
    expect(better.character_orientation).toBe('video');
    expect(JSON.stringify(better)).not.toContain(ENDPOINTS.motion.better);
  });
});

describe('copy motion provider errors', () => {
  it('maps a 422 body-not-detected failure to a tracking message and refunds the hold', async () => {
    const body = '{"detail":"Body not detected in the reference video","type":"body_not_detected"}';
    expect(motionBodyNotDetected(422, body)).toBe(true);
    expect(motionBodyNotDetected(400, body)).toBe(false);
    const rejected = await falRejectedSubmit(new Response(body, { status: 422 }), 'Hold the bottle');
    expect(rejected).toEqual({ message: MOTION_BODY_MESSAGE, errorCode: 'submit_rejected' });
    expect(rejected.message).not.toMatch(/fal|kling|endpoint|body_not_detected/i);

    const ledger = createLedger();
    const result = await runCharged({
      key: () => 'present',
      begin: () => ledger.begin({
        userId: 'user-1',
        plan: 'pro',
        idempotencyKey: 'motion-422',
        job: 'video',
        video: {
          plan: 'pro',
          tier: 'better',
          resolution: '480p',
          duration: 6,
          imageCount: 1,
          videoCount: 0,
          referenceVideoCount: 0,
          mode: 'motion',
          characterOrientation: 'image',
        },
      }),
      attach: () => {},
      settle: (id, outcome, extra) => { ledger.settle(id, outcome, extra); },
      submit: async () => { throw new ChargedError(rejected.message, rejected.errorCode); },
      poll: async () => ({ state: 'failed' as const, error: 'no' }),
      find: () => null,
    });
    expect(result.http).toBe(502);
    expect(result.body).toMatchObject({ code: 'refunded', creditsReturned: 60, error: MOTION_BODY_MESSAGE });
    expect(ledger.account('user-1')?.spentMonth).toBe(0);
  });
});

describe('copy motion client checks', () => {
  it('uses the same file cap as stored media and reads a library length', () => {
    expect(MAX_UPLOAD_BYTES).toBe(MAX_MEDIA_BYTES);
    expect(motionSizeProblem(MAX_MEDIA_BYTES + 1, 'pan.mp4')).toMatch(/larger than 50 MB/);
    expect(motionSizeProblem(MAX_MEDIA_BYTES, 'pan.mp4')).toBeNull();
    expect(motionLengthMessage('starter', 'better', 'video', 12)).toBe('Starter can copy up to 8 seconds.');
    expect(motionLengthMessage('pro', 'best', 'image', 8)).toBeNull();
    expect(secondsFromLibraryAsset({ tags: ['0:08'] })).toBe(8);
    expect(quoteMotionClip('pro', 'better', 'image', 8)).toMatchObject({ ok: true, credits: 80 });
    expect(quoteMotionClip('pro', 'best', 'video', 8)).toMatchObject({ ok: true, credits: 176 });
  });

  it('attaches a library video as the reference clip only in copy motion', () => {
    const clip = {
      id: 'clip',
      user_id: 'user-1',
      name: 'pan.mp4',
      type: 'video',
      file_path: 'user-1/pan.mp4',
      file_url: 'https://cdn.example/pan.mp4',
      thumbnail_url: null,
      file_size: 20,
      mime_type: 'video/mp4',
      folder: null,
      tags: ['0:08'],
      source: 'upload',
      usage_count: 0,
      favorite: false,
      created_at: '2026-12-09T00:00:00Z',
      updated_at: '2026-12-09T00:00:00Z',
    } satisfies MediaAsset;
    expect(planLibraryUse({
      asset: clip,
      mode: 'video',
      characterSelected: true,
      hasApprovedFrame: false,
      photoCount: 0,
      attachedUrls: [],
      copyMotion: true,
    })).toMatchObject({
      ok: true,
      title: 'Added as the reference video',
      effect: { kind: 'reference-video', url: 'https://cdn.example/pan.mp4', path: 'user-1/pan.mp4' },
    });
    expect(planLibraryUse({
      asset: clip,
      mode: 'video',
      characterSelected: true,
      hasApprovedFrame: false,
      photoCount: 0,
      attachedUrls: [],
    })).toMatchObject({ ok: false, title: 'Choose an image' });
  });
});
