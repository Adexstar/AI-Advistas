// Preview-before-video helpers. Prices stay in the locked plan.
// This file does not name a model or a provider route.

import { mediaHold, type MediaHold } from '@/lib/adStudio/createMedia';

export function actionCreditsLabel(action: string, credits: number | null, busy = false): string {
  if (busy) return 'Generating…';
  const unit = credits === 1 ? 'credit' : 'credits';
  if (credits == null) return action;
  return `${action} · ${credits} ${unit}`;
}

export function previewCreditsLabel(credits: number | null): string {
  if (credits == null) return '';
  const unit = credits === 1 ? 'credit' : 'credits';
  return `Preview still uses ${credits} ${unit}.`;
}

/** The approved still first, then any extra photos, capped the same way as other video jobs. */
export function framesForVideo(frameUrl: string, extras: string[]): string[] {
  return [...new Set([frameUrl, ...extras].filter((url) => url.startsWith('http://') || url.startsWith('https://')))].slice(0, 4);
}

/**
 * Quote hold for a character clip. Before a frame is approved, the price is
 * one start frame so the button can show the video cost. That placeholder is
 * never sent.
 */
export function characterClipHold(frameUrl: string | null, extras: string[]): MediaHold {
  if (frameUrl && (frameUrl.startsWith('http://') || frameUrl.startsWith('https://'))) {
    return mediaHold(framesForVideo(frameUrl, extras), null);
  }
  return {
    imageCount: 1,
    videoCount: 0,
    referenceVideoCount: 0,
    photos: { references: [], first: '', last: '', imageCount: 1 },
    videoUrl: '',
  };
}

export function withCharacterId(body: Record<string, unknown>, characterId: string | null | undefined): Record<string, unknown> {
  if (!characterId) return body;
  return { ...body, characterId };
}
