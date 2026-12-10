import { describe, expect, it } from 'vitest';
import {
  STUDIO_ARTWORK_HINT, attachmentKind, canSendStudio, chipsFor, composerAspect, dockBlockReason, durationAvailable, generateLabel, quoteCredits,
  legalVideoSettings, quoteStudio, resolutionChoices, sessionEmptyCopy, studioImageBody, studioVideoBody, withReference,
  type StudioReference,
} from './studioComposer';

const photo = (id: string): StudioReference => ({
  id, kind: 'image', name: id, previewUrl: `blob:${id}`, url: `https://cdn.example/${id}.jpg`,
});

describe('AI Studio composer', () => {
  it('picks an aspect from the canvas and lists mode chips', () => {
    expect(composerAspect(1080, 1920)).toBe('9:16');
    expect(composerAspect(1920, 1080)).toBe('16:9');
    expect(composerAspect(1080, 1080)).toBe('1:1');
    expect(chipsFor('image').map((chip) => chip.label)).toEqual(['Studio product photo', 'Change photo background']);
    expect(chipsFor('video').map((chip) => chip.label)).toEqual(['Animate my product photo', 'Make a product showcase']);
    expect(chipsFor('video')[0].mode).toBe('video');
    expect(sessionEmptyCopy('video', true)).toBe('Videos you generate show up here.');
    expect(sessionEmptyCopy('video', false)).toContain('Add a photo or video');
  });

  it('prices image at 1 credit and video from the locked plan', () => {
    expect(quoteCredits(quoteStudio({ plan: 'pro', mode: 'image', aspect: '1:1', settings: { tier: 'good', resolution: '480p', duration: 5 }, photoCount: 0, hasVideo: false }))).toBe(1);
    expect(quoteCredits(quoteStudio({ plan: 'pro', mode: 'video', aspect: '9:16', settings: { tier: 'good', resolution: '480p', duration: 5 }, photoCount: 0, hasVideo: false }))).toBe(20);
    expect(quoteCredits(quoteStudio({ plan: 'pro', mode: 'video', aspect: '9:16', settings: { tier: 'good', resolution: '720p', duration: 5 }, photoCount: 1, hasVideo: false }))).toBe(30);
    expect(quoteCredits(quoteStudio({ plan: 'pro', mode: 'video', aspect: '9:16', settings: { tier: 'better', resolution: '480p', duration: 5 }, photoCount: 1, hasVideo: false }))).toBe(35);
    expect(quoteCredits(quoteStudio({ plan: 'pro', mode: 'video', aspect: '9:16', settings: { tier: 'better', resolution: '720p', duration: 5 }, photoCount: 1, hasVideo: false }))).toBe(55);
    expect(quoteCredits(quoteStudio({ plan: 'pro', mode: 'video', aspect: '9:16', settings: { tier: 'best', resolution: '480p', duration: 10 }, photoCount: 1, hasVideo: false }))).toBe(110);
    expect(quoteCredits(quoteStudio({ plan: 'pro', mode: 'video', aspect: '9:16', settings: { tier: 'good', resolution: '480p', duration: 5 }, photoCount: 0, hasVideo: true }))).toBe(40);
    expect(quoteStudio({ plan: 'pro', mode: 'video', aspect: '9:16', settings: { tier: 'good', resolution: '480p', duration: 5 }, photoCount: 2, hasVideo: true }).ok).toBe(false);
  });

  it('keeps Best on 720p and drops lengths the plan does not allow', () => {
    const legal = legalVideoSettings('pro', { tier: 'best', resolution: '480p', duration: 10 }, 'photo');
    expect(legal).toMatchObject({ tier: 'best', resolution: '720p', duration: 5 });
    expect(resolutionChoices('pro', 'best')).toEqual(['720p']);
    expect(resolutionChoices('pro', 'good')).toEqual(['480p', '720p']);
    expect(durationAvailable('pro', 'best', 'photo', 10)).toBe(false);
    expect(durationAvailable('pro', 'good', 'photo', 10)).toBe(true);
    expect(legalVideoSettings('free', { tier: 'best', resolution: '480p', duration: 10 }, 'none')).toMatchObject({ tier: 'best', resolution: '720p' });
    expect(quoteStudio({ plan: 'free', mode: 'video', aspect: '9:16', settings: { tier: 'best', resolution: '720p', duration: 5 }, photoCount: 1, hasVideo: false }).ok).toBe(false);
    expect(attachmentKind(2, true)).toBe('mixed');
  });

  it('sends a text-only image body and a referenced video body', () => {
    const image = studioImageBody('A bottle on linen', '1:1');
    expect(image).toMatchObject({ prompt: 'A bottle on linen', width: 1080, height: 1080, count: 1 });
    expect(image).not.toHaveProperty('references');
    expect(image).not.toHaveProperty('firstFrame');
    expect(image).not.toHaveProperty('videoUrl');
    expect(studioVideoBody({
      prompt: 'A slow turn',
      aspect: '9:16',
      settings: { tier: 'best', resolution: '720p', duration: 5 },
      photos: ['https://cdn.example/brush.jpg'],
      videoUrl: '',
    })).toEqual({
      prompt: 'A slow turn\nFrame 9:16.',
      product: 'A slow turn',
      duration: 5,
      tier: 'best',
      resolution: '720p',
      aspectRatio: '9:16',
      firstFrame: 'https://cdn.example/brush.jpg',
    });
    expect(studioVideoBody({
      prompt: 'Showcase',
      aspect: '1:1',
      settings: { tier: 'good', resolution: '480p', duration: 5 },
      photos: [],
      videoUrl: 'https://cdn.example/clip.mp4',
    })).toMatchObject({ videoUrl: 'https://cdn.example/clip.mp4' });
  });

  it('blocks video until a reference exists and caps photos at four', () => {
    expect(canSendStudio({ mode: 'video', prompt: 'Turn', busy: false, uploading: false, hasReference: false, quoteOk: true, falReady: true, overBudget: false })).toBe(false);
    expect(canSendStudio({ mode: 'image', prompt: 'Still', busy: false, uploading: false, hasReference: false, quoteOk: true, falReady: true, overBudget: false })).toBe(true);
    expect(canSendStudio({ mode: 'image', prompt: 'Still', busy: false, uploading: false, hasReference: false, quoteOk: true, falReady: false, overBudget: false })).toBe(false);
    expect(generateLabel(1, false)).toBe('Generate · 1 credit');
    expect(generateLabel(110, false)).toBe('Generate · 110 credits');
    const four = [photo('a'), photo('b'), photo('c'), photo('d')];
    expect(withReference(four, photo('e')).error).toMatch(/4 photos/);
    expect(withReference(four, { id: 'clip', kind: 'video', name: 'clip', previewUrl: '', url: 'https://cdn.example/clip.mp4' }).items.some((item) => item.kind === 'video')).toBe(true);
  });

  it('explains a disabled Generate button without naming a model', () => {
    const base = {
      busy: false,
      uploading: false,
      unavailable: false,
      overBudget: false,
      prompt: '',
      promptRequired: true,
      referenceNeeded: '',
      lengthMessage: '',
      planMessage: '',
      quoteOk: true,
      quoteMessage: '',
    };
    expect(dockBlockReason(base)).toBe('Enter a prompt describing the artwork.');
    expect(dockBlockReason({ ...base, overBudget: true, prompt: 'A glass bottle on marble' })).toBe('Not enough credits for this generation.');
    expect(dockBlockReason({ ...base, prompt: 'A glass bottle on marble', referenceNeeded: 'Add a photo or video first.' })).toBe('Add a photo or video first.');
    expect(dockBlockReason({ ...base, busy: true, prompt: 'A glass bottle on marble' })).toBe('Generating. Wait for this to finish.');
    expect(dockBlockReason({ ...base, prompt: 'A glass bottle on marble' })).toBe('');
    expect(STUDIO_ARTWORK_HINT.toLowerCase()).not.toMatch(/kling|veo|runway|openai|gemini|flux|seedream|endpoint/);
    expect(STUDIO_ARTWORK_HINT).toMatch(/Text tool/);
  });
});
