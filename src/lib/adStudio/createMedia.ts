// Create image / video page. Prices, locks, and photo counts come from the
// shared locked plan. The browser never decides what gets charged.

import { AD_FORMATS } from './formats';
import type { AdStyle } from './styles';
import {
  MESSAGES, chargeablePhotos, durationChoices, maxVideoSeconds, quoteImage, quoteVideo,
  resolutionsFor, tiersFor,
  type PlanSlug, type Resolution, type Tier, type VideoMode,
} from '@/services/billing/lockedPlan';

export const IMAGE_RATIOS = ['1:1', '4:5', '9:16', '16:9'] as const;
export const VIDEO_RATIOS = ['9:16', '1:1'] as const;
export const IMAGE_COUNT = [1, 2, 3, 4] as const;

export type ImageRatio = (typeof IMAGE_RATIOS)[number];
export type VideoRatio = (typeof VIDEO_RATIOS)[number];
export type MediaMode = 'image' | 'video';

export const IMAGE_SCOPE = 'create-media:image';
export const VIDEO_SCOPE = 'create-media:video';

export const IMAGE_SIZE_DETAIL: Record<ImageRatio, string> = {
  '1:1': 'Square',
  '4:5': 'Portrait, for feed posts',
  '9:16': 'Portrait, for stories and reels',
  '16:9': 'Landscape',
};

export const VIDEO_SIZE_DETAIL: Record<VideoRatio, string> = {
  '9:16': 'Portrait, for stories and reels',
  '1:1': 'Square',
};

export const RESOLUTION_DETAIL: Record<Resolution, string> = {
  '480p': 'Quickest, for drafts',
  '720p': 'HD',
};

const httpUrl = (url: string) => url.startsWith('http://') || url.startsWith('https://');

export function pixelsFor(ratio: string): { width: number; height: number } {
  for (const format of AD_FORMATS) {
    const size = format.sizes.find((item) => item.ratio === ratio);
    if (size) return { width: size.width, height: size.height };
  }
  return { width: 1080, height: 1080 };
}

export interface MediaHold {
  imageCount: number;
  videoCount: number;
  referenceVideoCount: number;
  photos: ReturnType<typeof chargeablePhotos>;
  videoUrl: string;
}

/**
 * The same counts handleCharged sends into the quote.
 * A blob or data URL is ignored. Two photos plus a video is a reference video,
 * which the plan rejects. One video alone is video-to-video.
 */
export function mediaHold(photoUrls: string[], videoUrl: string | null | undefined): MediaHold {
  const photos = chargeablePhotos({ references: photoUrls.filter(httpUrl) });
  const source = videoUrl && httpUrl(videoUrl) ? videoUrl : '';
  const rawImages = photos.imageCount;
  return {
    imageCount: source ? 0 : rawImages,
    videoCount: source && rawImages < 2 ? 1 : 0,
    referenceVideoCount: source && rawImages >= 2 ? 1 : 0,
    photos,
    videoUrl: source,
  };
}

/** Which length list to show. A video attachment follows the video-to-video cap. */
export function choiceMode(hold: MediaHold): VideoMode {
  if (hold.videoUrl) return 'v2v';
  if (hold.photos.imageCount >= 2) return 'reference';
  return 'i2v';
}

export function quoteCreateImage(plan: PlanSlug, ratio: ImageRatio, quantity: number) {
  const size = pixelsFor(ratio);
  return quoteImage({
    plan,
    textInImage: false,
    speed: 'turbo',
    width: size.width,
    height: size.height,
    quantity,
  });
}

export function quoteCreateVideo(
  plan: PlanSlug,
  tier: Tier,
  resolution: Resolution,
  duration: number,
  hold: MediaHold,
) {
  return quoteVideo({
    plan,
    tier,
    resolution,
    duration,
    imageCount: hold.imageCount,
    videoCount: hold.videoCount,
    referenceVideoCount: hold.referenceVideoCount,
  });
}

export function generationPrompt(text: string, style: AdStyle | null, frame?: string): string {
  const lines = [text.trim()];
  if (style?.direction.trim()) lines.push(style.direction.trim());
  if (frame) lines.push(`Frame ${frame}.`);
  return lines.filter(Boolean).join('\n');
}

export function imageRequest(input: {
  prompt: string;
  style: AdStyle | null;
  ratio: ImageRatio;
  quantity: number;
}): Record<string, unknown> {
  const size = pixelsFor(input.ratio);
  return {
    prompt: generationPrompt(input.prompt, input.style),
    product: input.prompt.trim(),
    width: size.width,
    height: size.height,
    count: input.quantity,
    textInImage: false,
  };
}

export function videoRequest(input: {
  prompt: string;
  style: AdStyle | null;
  ratio: VideoRatio;
  tier: Tier;
  resolution: Resolution;
  duration: number;
  hold: MediaHold;
}): Record<string, unknown> {
  const body: Record<string, unknown> = {
    prompt: generationPrompt(input.prompt, input.style, input.ratio),
    product: input.prompt.trim(),
    duration: input.duration,
    tier: input.tier,
    resolution: input.resolution,
    aspectRatio: input.ratio,
  };
  if (input.hold.videoCount === 1 && input.hold.videoUrl) body.videoUrl = input.hold.videoUrl;
  else if (input.hold.photos.imageCount >= 2) body.references = input.hold.photos.references;
  else if (input.hold.photos.first) body.firstFrame = input.hold.photos.first;
  return body;
}

export function quoteError(result: { ok: boolean }): string {
  if (result.ok) return '';
  const message = (result as { message?: unknown }).message;
  return typeof message === 'string' ? message : '';
}

export function creditsLine(credits: number): string {
  return `This uses ${credits} ${credits === 1 ? 'credit' : 'credits'}.`;
}

export function videoSummary(tier: Tier, duration: number, resolution: Resolution, hold: MediaHold): string {
  const name = tier.charAt(0).toUpperCase() + tier.slice(1);
  const parts = [name, `${duration}s`];
  if (tier !== 'best') parts.push(resolution);
  if (hold.videoUrl) parts.push('one video');
  else if (hold.photos.imageCount <= 1) parts.push('one photo');
  else parts.push(`${hold.photos.imageCount} photos`);
  return parts.join(' · ');
}

/** Quality sheet copy. Lengths and resolutions come from the locked plan. */
export function tierCaption(plan: PlanSlug, tier: Tier, mode: VideoMode): string {
  if (tier === 'best') return 'Highest quality. Up to 8s. No 480p or 720p choice.';
  const both = resolutionsFor(plan).includes('720p');
  const res = both ? '480p or 720p' : '480p';
  const max = maxVideoSeconds(plan, tier, mode);
  if (tier === 'good' && both && max >= 12) return `Fast and capable. ${res}.`;
  if (tier === 'good') return `Fast and capable. ${res} · up to ${max}s.`;
  return `More detail. ${res} · up to ${max}s.`;
}

/** The message quoteVideo returns when this tier is outside the plan. */
export function tierLockMessage(plan: PlanSlug, tier: Tier): string | null {
  if (tiersFor(plan).includes(tier)) return null;
  const quoted = quoteVideo({
    plan,
    tier,
    resolution: '480p',
    duration: 5,
    imageCount: 1,
    videoCount: 0,
    referenceVideoCount: 0,
  });
  if (quoted.ok) return null;
  return 'message' in quoted ? quoted.message : null;
}

export function lengthsFor(plan: PlanSlug, tier: Tier, mode: VideoMode): number[] {
  return durationChoices(plan, tier, mode);
}

export function resolutionAllowed(plan: PlanSlug, resolution: Resolution): boolean {
  return resolutionsFor(plan).includes(resolution);
}

export function mediaResult(kind: MediaMode, data: Record<string, unknown> | null | undefined): string[] {
  if (!data) return [];
  if (kind === 'video') return typeof data.videoUrl === 'string' && data.videoUrl ? [data.videoUrl] : [];
  const images = Array.isArray(data.images)
    ? data.images.filter((item): item is string => typeof item === 'string' && item.length > 0)
    : [];
  if (images.length) return images;
  return typeof data.imageUrl === 'string' && data.imageUrl ? [data.imageUrl] : [];
}

export function canGenerate(input: {
  prompt: string;
  uploading: boolean;
  quoteOk: boolean;
  /** null while the provider check has not answered. false when fal is not set. */
  falReady: boolean | null;
  busy: boolean;
}): boolean {
  if (input.busy || input.uploading || !input.prompt.trim() || !input.quoteOk) return false;
  return input.falReady !== false;
}
