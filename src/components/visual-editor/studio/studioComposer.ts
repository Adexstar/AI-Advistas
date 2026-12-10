// Rules for the AI Studio composer. Pricing stays in the locked plan.
// This module only decides which controls apply and which request body to send.

import { pixelsFor, quoteCreateImage, quoteCreateVideo } from '@/lib/adStudio/createMedia';
import {
  durationChoices, resolutionsFor, tiersFor,
  type PlanSlug, type Resolution, type Tier, type VideoMode,
} from '@/services/billing/lockedPlan';

type QuoteResult = ReturnType<typeof quoteCreateImage>;

export type StudioMode = 'image' | 'video';
export type ComposerAspect = '9:16' | '1:1' | '16:9';
export type ComposerDuration = 5 | 10;

export const COMPOSER_ASPECTS: ComposerAspect[] = ['9:16', '1:1', '16:9'];
export const COMPOSER_DURATIONS: ComposerDuration[] = [5, 10];
export const QUALITY_TIERS: Tier[] = ['good', 'better', 'best'];

export const VIDEO_HINT = 'Add a photo or video first. Text alone can’t make a video.';

export const QUALITY_COPY: Record<Tier, { title: string; detail: string }> = {
  good: { title: 'Good', detail: 'Fast' },
  better: { title: 'Better', detail: 'More detail' },
  best: { title: 'Best', detail: '720p' },
};

const ASPECT_RATIO: Record<ComposerAspect, number> = {
  '16:9': 16 / 9,
  '9:16': 9 / 16,
  '1:1': 1,
};

export interface StudioChip {
  id: string;
  label: string;
  mode: StudioMode;
  prompt: string;
}

export const STUDIO_CHIPS: StudioChip[] = [
  {
    id: 'animate',
    label: 'Animate my product photo',
    mode: 'video',
    prompt: 'A slow turn around the product, clean and simple.',
  },
  {
    id: 'showcase',
    label: 'Make a product showcase',
    mode: 'video',
    prompt: 'A short product showcase with a gentle push-in, clean and simple.',
  },
  {
    id: 'studio-photo',
    label: 'Studio product photo',
    mode: 'image',
    prompt: 'A clean product still, even daylight, no text.',
  },
  {
    id: 'background',
    label: 'Change photo background',
    mode: 'image',
    prompt: 'Keep the product exact and replace the background with a soft studio sweep, even daylight, no text.',
  },
];

export function chipsFor(mode: StudioMode): StudioChip[] {
  return STUDIO_CHIPS.filter((chip) => chip.mode === mode);
}

export function composerAspect(width: number, height: number): ComposerAspect {
  const ratio = width > 0 && height > 0 ? width / height : 1;
  return COMPOSER_ASPECTS.reduce((best, aspect) => (
    Math.abs(ASPECT_RATIO[aspect] - ratio) < Math.abs(ASPECT_RATIO[best] - ratio) ? aspect : best
  ), '1:1');
}

export interface VideoSettings {
  tier: Tier;
  resolution: Resolution;
  duration: number;
}

export function initialVideoSettings(): VideoSettings {
  return { tier: 'good', resolution: '480p', duration: 5 };
}

export type AttachmentKind = 'none' | 'photo' | 'photos' | 'video' | 'mixed';

export function attachmentKind(photoCount: number, hasVideo: boolean): AttachmentKind {
  if (hasVideo && photoCount >= 2) return 'mixed';
  if (hasVideo) return 'video';
  if (photoCount >= 2) return 'photos';
  if (photoCount === 1) return 'photo';
  return 'none';
}

function videoModeFor(kind: AttachmentKind): VideoMode {
  if (kind === 'video') return 'v2v';
  if (kind === 'photos') return 'reference';
  return 'i2v';
}

/** The settings the sheet highlights and the quote uses, after plan locks. */
export function legalVideoSettings(plan: PlanSlug, settings: VideoSettings, kind: AttachmentKind): VideoSettings & { mode: VideoMode } {
  const tier = settings.tier;
  const resolution: Resolution = tier === 'best'
    ? '720p'
    : (resolutionsFor(plan).includes(settings.resolution) ? settings.resolution : '480p');
  const mode = videoModeFor(kind);
  const allowed = tiersFor(plan).includes(tier) ? durationChoices(plan, tier, mode) : [...COMPOSER_DURATIONS];
  const wanted = COMPOSER_DURATIONS.find((seconds) => seconds === settings.duration);
  const duration = wanted && allowed.includes(wanted) ? wanted : (allowed.includes(5) ? 5 : allowed[0] ?? 5);
  return { tier, resolution, duration, mode };
}

export function durationAvailable(plan: PlanSlug, tier: Tier, kind: AttachmentKind, seconds: number): boolean {
  if (!COMPOSER_DURATIONS.includes(seconds as ComposerDuration)) return false;
  if (!tiersFor(plan).includes(tier)) return true;
  return durationChoices(plan, tier, videoModeFor(kind)).includes(seconds);
}

/** Best offers 720p only. Other tiers offer the resolutions on this plan. */
export function resolutionChoices(plan: PlanSlug, tier: Tier): Resolution[] {
  if (tier === 'best') return ['720p'];
  return resolutionsFor(plan);
}

export function quoteStudio(input: {
  plan: PlanSlug;
  mode: StudioMode;
  aspect: ComposerAspect;
  settings: VideoSettings;
  photoCount: number;
  hasVideo: boolean;
}): QuoteResult {
  if (input.mode === 'image') return quoteCreateImage(input.plan, input.aspect, 1);
  const kind = attachmentKind(input.photoCount, input.hasVideo);
  const legal = legalVideoSettings(input.plan, input.settings, kind === 'mixed' ? 'video' : kind);
  if (kind === 'mixed') {
    return quoteCreateVideo(input.plan, legal.tier, legal.resolution, legal.duration, {
      imageCount: 0,
      videoCount: 0,
      referenceVideoCount: 1,
      photos: { references: [], first: '', last: '', imageCount: 0 },
      videoUrl: 'https://quote.local/clip.mp4',
    });
  }
  const preview = kind === 'none';
  return quoteCreateVideo(input.plan, legal.tier, legal.resolution, legal.duration, {
    imageCount: kind === 'video' ? 0 : (preview ? 1 : input.photoCount),
    videoCount: kind === 'video' ? 1 : 0,
    referenceVideoCount: 0,
    photos: { references: [], first: '', last: '', imageCount: kind === 'video' || preview ? 0 : input.photoCount },
    videoUrl: kind === 'video' ? 'https://quote.local/clip.mp4' : '',
  });
}

export function quoteCredits(result: { ok: boolean }): number | null {
  const credits = (result as { credits?: unknown }).credits;
  return result.ok && typeof credits === 'number' ? credits : null;
}

export function quoteMessageOf(result: { ok: boolean }, hidden: boolean): string {
  const message = (result as { message?: unknown }).message;
  if (result.ok || hidden || typeof message !== 'string') return '';
  return message;
}

export function generateLabel(credits: number | null, busy: boolean): string {
  if (busy) return 'Generating…';
  if (credits == null) return 'Generate';
  const unit = credits === 1 ? 'credit' : 'credits';
  return `Generate · ${credits} ${unit}`;
}

export const STUDIO_ARTWORK_HINT = 'Generates artwork and backgrounds. Headlines, sublines, and CTAs use the Text tool.';
export const STUDIO_TEXT_ACTION = 'Text tool';

/** Short reason for a disabled Generate button. Empty when generation can start. */
export function dockBlockReason(input: {
  busy: boolean;
  uploading: boolean;
  unavailable: boolean;
  unavailableMessage?: string;
  overBudget: boolean;
  prompt: string;
  promptRequired: boolean;
  referenceNeeded: string;
  lengthMessage: string;
  planMessage: string;
  quoteOk: boolean;
  quoteMessage: string;
}): string {
  if (input.busy) return 'Generating. Wait for this to finish.';
  if (input.uploading) return 'Wait for the upload to finish.';
  if (input.planMessage) return input.planMessage;
  if (input.unavailable) return input.unavailableMessage || 'Generation is not available right now.';
  if (input.overBudget) return 'Not enough credits for this generation.';
  if (input.promptRequired && !input.prompt.trim()) return 'Enter a prompt describing the artwork.';
  if (input.referenceNeeded) return input.referenceNeeded;
  if (input.lengthMessage) return input.lengthMessage;
  if (!input.quoteOk) return input.quoteMessage.trim() || 'These settings cannot generate yet.';
  return '';
}

export function canSendStudio(input: {
  mode: StudioMode;
  prompt: string;
  busy: boolean;
  uploading: boolean;
  hasReference: boolean;
  quoteOk: boolean;
  /** null while the provider check has not answered. */
  falReady: boolean | null;
  overBudget: boolean;
}): boolean {
  if (input.busy || input.uploading || !input.prompt.trim() || !input.quoteOk || input.overBudget) return false;
  if (input.falReady === false) return false;
  if (input.mode === 'video' && !input.hasReference) return false;
  return true;
}

/** Image generation is text-only. The body carries no reference fields. */
export function studioImageBody(prompt: string, aspect: ComposerAspect): Record<string, unknown> {
  const size = pixelsFor(aspect);
  return {
    prompt: prompt.trim(),
    product: prompt.trim(),
    width: size.width,
    height: size.height,
    count: 1,
  };
}

export function studioVideoBody(input: {
  prompt: string;
  aspect: ComposerAspect;
  settings: VideoSettings;
  photos: string[];
  videoUrl: string;
}): Record<string, unknown> {
  const photos = input.photos.filter((url) => url.startsWith('http')).slice(0, 4);
  const videoUrl = input.videoUrl.startsWith('http') ? input.videoUrl : '';
  const body: Record<string, unknown> = {
    prompt: [input.prompt.trim(), `Frame ${input.aspect}.`].filter(Boolean).join('\n'),
    product: input.prompt.trim(),
    duration: input.settings.duration,
    tier: input.settings.tier,
    resolution: input.settings.resolution,
    aspectRatio: input.aspect,
  };
  if (videoUrl && photos.length < 2) body.videoUrl = videoUrl;
  else if (photos.length >= 2) body.references = photos;
  else if (photos[0]) body.firstFrame = photos[0];
  return body;
}

export interface StudioReference {
  id: string;
  kind: 'image' | 'video';
  name: string;
  previewUrl: string;
  /** http(s) once the upload has finished. Empty until then. */
  url: string;
}

export function referenceHold(references: StudioReference[]): { photos: string[]; videoUrl: string; uploading: boolean } {
  const photos = references.filter((item) => item.kind === 'image' && item.url.startsWith('http')).map((item) => item.url);
  const video = references.find((item) => item.kind === 'video' && item.url.startsWith('http'));
  return {
    photos,
    videoUrl: video?.url ?? '',
    uploading: references.some((item) => !item.url.startsWith('http')),
  };
}

/** One video replaces the previous video. Photos stop at four. */
export function withReference(current: StudioReference[], incoming: StudioReference): { items: StudioReference[]; error: string } {
  if (incoming.kind === 'video') {
    return { items: [...current.filter((item) => item.kind !== 'video'), incoming], error: '' };
  }
  const images = current.filter((item) => item.kind === 'image');
  if (images.length >= 4) return { items: current, error: 'Up to 4 photos. Remove one to add another.' };
  return { items: [...current, incoming], error: '' };
}

export function sessionEmptyCopy(mode: StudioMode, hasReference = false): string {
  if (mode === 'video') {
    return hasReference
      ? 'Videos you generate show up here.'
      : 'Videos you generate show up here. Add a photo or video to start.';
  }
  return 'Images you generate show up here. Each picture is 1 credit.';
}
