import { describe, expect, it } from 'vitest';
import { ADVISTA_STYLES } from './styles';
import { MESSAGES } from '@/services/billing/lockedPlan';
import {
  canGenerate, choiceMode, creditsLine, generationPrompt, imageRequest, lengthsFor, mediaHold, mediaResult,
  quoteCreateImage, quoteCreateVideo, resolutionAllowed, tierCaption, tierLockMessage, videoRequest, videoSummary,
} from './createMedia';

const photo = 'https://cdn.example/photo.jpg';
const second = 'https://cdn.example/second.jpg';
const clip = 'https://cdn.example/clip.mp4';

describe('create media quotes', () => {
  it('prices images from the locked flux rate', () => {
    expect(quoteCreateImage('free', '4:5', 4)).toMatchObject({ ok: true, credits: 4, quantity: 4 });
    expect(quoteCreateImage('pro', '1:1', 1)).toMatchObject({ ok: true, credits: 1 });
    expect(quoteCreateImage('starter', '9:16', 2)).toMatchObject({ ok: true, credits: 2 });
    expect(creditsLine(1)).toBe('This uses 1 credit.');
    expect(creditsLine(4)).toBe('This uses 4 credits.');
  });

  it('sends Ad Studio pixel sizes and no reference photos', () => {
    const body = imageRequest({ prompt: 'A bottle on a table', style: ADVISTA_STYLES[0], ratio: '4:5', quantity: 4 });
    expect(body).toMatchObject({ width: 1080, height: 1350, count: 4, textInImage: false, product: 'A bottle on a table' });
    expect(body).not.toHaveProperty('references');
    expect(body.prompt).toContain('A bottle on a table');
    expect(body.prompt).toContain(ADVISTA_STYLES[0].direction);
    expect(imageRequest({ prompt: 'Wide', style: null, ratio: '16:9', quantity: 1 })).toMatchObject({ width: 1920, height: 1080 });
    expect(imageRequest({ prompt: 'Square', style: null, ratio: '1:1', quantity: 1 })).toMatchObject({ width: 1080, height: 1080 });
    expect(imageRequest({ prompt: 'Story', style: null, ratio: '9:16', quantity: 1 })).toMatchObject({ width: 1080, height: 1920 });
  });

  it('prices a Pro Good 5s clip at 30 credits for 720p and 20 for 480p', () => {
    const one = mediaHold([photo], null);
    expect(quoteCreateVideo('pro', 'good', '720p', 5, one)).toMatchObject({ ok: true, credits: 30, mode: 'i2v' });
    expect(quoteCreateVideo('pro', 'good', '480p', 5, one)).toMatchObject({ ok: true, credits: 20, mode: 'i2v' });
    expect(videoSummary('good', 5, '720p', one)).toBe('Good · 5s · 720p · one photo');
  });

  it('refuses text-only video and ignores blob urls', () => {
    const empty = mediaHold([], null);
    expect(quoteCreateVideo('pro', 'good', '720p', 5, empty).ok).toBe(false);
    expect(quoteCreateVideo('pro', 'good', '720p', 5, empty)).toMatchObject({ message: MESSAGES.noMedia });
    const blobs = mediaHold(['blob:local', 'data:image/png;base64,abc'], 'blob:clip');
    expect(blobs.imageCount).toBe(0);
    expect(blobs.videoCount).toBe(0);
    expect(quoteCreateVideo('free', 'good', '480p', 5, blobs)).toMatchObject({ message: MESSAGES.noMedia });
  });

  it('locks tiers, resolution, and length from the plan', () => {
    expect(tierLockMessage('free', 'best')).toBe('Best is available on Pro.');
    expect(tierLockMessage('starter', 'best')).toBe('Best is available on Pro.');
    expect(tierLockMessage('free', 'better')).toBe(MESSAGES.tier);
    expect(tierLockMessage('pro', 'best')).toBeNull();
    expect(resolutionAllowed('free', '720p')).toBe(false);
    expect(resolutionAllowed('starter', '720p')).toBe(true);
    expect(lengthsFor('free', 'good', 'i2v')).toEqual([5]);
    expect(lengthsFor('starter', 'good', 'i2v')).toEqual([5, 8, 10]);
    expect(lengthsFor('starter', 'better', 'i2v')).toEqual([5, 8]);
    expect(lengthsFor('pro', 'good', 'i2v')).toEqual([5, 8, 10, 12]);
    expect(lengthsFor('pro', 'better', 'i2v')).toEqual([5, 8, 10, 12]);
    expect(lengthsFor('pro', 'best', 'i2v')).toEqual([5, 8]);
    expect(lengthsFor('pro', 'good', 'v2v')).toEqual([5, 8]);
    expect(quoteCreateVideo('free', 'best', '480p', 5, mediaHold([photo], null)).ok).toBe(false);
    expect(quoteCreateVideo('free', 'good', '720p', 5, mediaHold([photo], null)).ok).toBe(false);
    expect(quoteCreateVideo('free', 'good', '480p', 8, mediaHold([photo], null)).ok).toBe(false);
    expect(quoteCreateVideo('starter', 'good', '480p', 12, mediaHold([photo], null)).ok).toBe(false);
    expect(quoteCreateVideo('pro', 'best', '720p', 8, mediaHold([photo], null))).toMatchObject({ ok: true, credits: 176 });
    expect(quoteCreateVideo('pro', 'best', '480p', 12, mediaHold([photo], null)).ok).toBe(false);
  });

  it('switches mode for one photo, several photos, or a video', () => {
    expect(choiceMode(mediaHold([photo], null))).toBe('i2v');
    const references = mediaHold([photo, second], null);
    expect(references.imageCount).toBe(2);
    expect(quoteCreateVideo('pro', 'good', '480p', 5, references)).toMatchObject({ ok: true, credits: 35, mode: 'reference' });
    expect(videoSummary('good', 5, '480p', references)).toBe('Good · 5s · 480p · 2 photos');
    const video = mediaHold([], clip);
    expect(quoteCreateVideo('pro', 'good', '480p', 5, video)).toMatchObject({ ok: true, credits: 40, mode: 'v2v' });
    expect(videoSummary('best', 8, '720p', video)).toBe('Best · 8s · one video');
    const mixed = mediaHold([photo, second], clip);
    expect(mixed.referenceVideoCount).toBe(1);
    expect(quoteCreateVideo('pro', 'good', '480p', 5, mixed)).toMatchObject({ message: MESSAGES.referenceVideo });
  });

  it('builds a video body the existing generate function already accepts', () => {
    const one = videoRequest({
      prompt: 'Slow push in',
      style: null,
      ratio: '9:16',
      tier: 'good',
      resolution: '720p',
      duration: 5,
      hold: mediaHold([photo], null),
    });
    expect(one).toMatchObject({ tier: 'good', resolution: '720p', duration: 5, firstFrame: photo, aspectRatio: '9:16' });
    expect(one.prompt).toContain('Frame 9:16.');
    expect(one).not.toHaveProperty('references');
    expect(String(one.prompt)).not.toMatch(/minimax|kling|fal-ai|wan|grok/i);

    const many = videoRequest({
      prompt: 'Match the bottle',
      style: ADVISTA_STYLES[1],
      ratio: '1:1',
      tier: 'better',
      resolution: '480p',
      duration: 8,
      hold: mediaHold([photo, second, 'blob:nope'], null),
    });
    expect(many.aspectRatio).toBe('1:1');
    expect(many.references).toEqual([photo, second]);
    expect(many.prompt).toContain(ADVISTA_STYLES[1].direction);
    expect(many.prompt).toContain('Frame 1:1.');

    const edited = videoRequest({
      prompt: 'Warmer light',
      style: null,
      ratio: '9:16',
      tier: 'good',
      resolution: '480p',
      duration: 5,
      hold: mediaHold([photo], clip),
    });
    expect(edited).toMatchObject({ videoUrl: clip });
    expect(edited).not.toHaveProperty('firstFrame');
    expect(edited).not.toHaveProperty('references');
  });

  it('describes plan caps without naming a model', () => {
    expect(tierCaption('pro', 'good', 'i2v')).toBe('Fast and capable. 480p or 720p.');
    expect(tierCaption('free', 'good', 'i2v')).toBe('Fast and capable. 480p · up to 5s.');
    expect(tierCaption('starter', 'better', 'i2v')).toBe('More detail. 480p or 720p · up to 8s.');
    expect(tierCaption('pro', 'best', 'i2v')).toBe('Highest quality. Up to 8s. No 480p or 720p choice.');
    expect(tierCaption('pro', 'good', 'v2v')).toBe('Fast and capable. 480p or 720p · up to 8s.');
    expect(generationPrompt('Hello', null)).toBe('Hello');
  });

  it('reads a finished image or video and refuses a generate that is not allowed', () => {
    expect(mediaResult('image', { images: ['https://cdn.example/a.png', 'https://cdn.example/b.png'] })).toEqual([
      'https://cdn.example/a.png',
      'https://cdn.example/b.png',
    ]);
    expect(mediaResult('image', { imageUrl: 'https://cdn.example/a.png' })).toEqual(['https://cdn.example/a.png']);
    expect(mediaResult('video', { videoUrl: 'https://cdn.example/a.mp4' })).toEqual(['https://cdn.example/a.mp4']);
    expect(mediaResult('video', { imageUrl: 'https://cdn.example/a.png' })).toEqual([]);
    expect(canGenerate({ prompt: '', uploading: false, quoteOk: true, falReady: true, busy: false })).toBe(false);
    expect(canGenerate({ prompt: 'A shoe', uploading: false, quoteOk: false, falReady: true, busy: false })).toBe(false);
    expect(canGenerate({ prompt: 'A shoe', uploading: true, quoteOk: true, falReady: true, busy: false })).toBe(false);
    expect(canGenerate({ prompt: 'A shoe', uploading: false, quoteOk: true, falReady: false, busy: false })).toBe(false);
    expect(canGenerate({ prompt: 'A shoe', uploading: false, quoteOk: true, falReady: null, busy: false })).toBe(true);
    expect(canGenerate({ prompt: 'A shoe', uploading: false, quoteOk: true, falReady: true, busy: true })).toBe(false);
  });
});
