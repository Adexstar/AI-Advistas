// Copy motion. Prices stay in the locked plan. This module only checks the
// reference clip and builds the request the video route already charges.

import { MAX_UPLOAD_BYTES, fileTooLargeMessage } from '@/lib/adStudio/uploads';
import {
  MESSAGES, maxMotionSeconds, quoteVideo, roundMotionSeconds,
  type CharacterOrientation, type PlanSlug, type Tier,
} from '@/services/billing/lockedPlan';

export type VideoStyle = 'standard' | 'motion' | 'talking';

export const MOTION_TIP = 'The person\'s head and upper body must be visible in the reference video.';
export const MOTION_DISCLOSURE = 'Realistic people in these videos are AI-generated.';
export const MOTION_STARTER = 'Copy motion starts on Starter.';
export const MOTION_STARTER_CAP = 'Starter can copy up to 8 seconds.';

export const MOTION_STYLES: { id: CharacterOrientation; label: string }[] = [
  { id: 'image', label: 'Follow camera (up to 10s)' },
  { id: 'video', label: 'Match full motion (up to 30s)' },
];

export interface MotionClip {
  name: string;
  url: string;
  path: string;
  seconds: number;
}

export interface MotionStill {
  name: string;
  url: string;
  path: string;
}

export function motionTier(plan: PlanSlug, tier: Tier): Tier {
  if (tier === 'best' && plan === 'pro') return 'best';
  return 'better';
}

export function quoteMotionClip(plan: PlanSlug, tier: Tier, orientation: CharacterOrientation, seconds: number) {
  return quoteVideo({
    plan,
    tier: motionTier(plan, tier),
    resolution: '480p',
    duration: seconds,
    imageCount: 1,
    videoCount: 0,
    referenceVideoCount: 0,
    mode: 'motion',
    characterOrientation: orientation,
  });
}

export function motionSizeProblem(bytes: number, name: string): string | null {
  if (!Number.isFinite(bytes) || bytes < 0) return null;
  if (bytes > MAX_UPLOAD_BYTES) return fileTooLargeMessage(name);
  return null;
}

/** Shown before upload when the clip is outside the plan cap. */
export function motionLengthMessage(plan: PlanSlug, tier: Tier, orientation: CharacterOrientation, seconds: number): string | null {
  const rounded = roundMotionSeconds(seconds);
  if (rounded == null) return MESSAGES.motionShort;
  const max = maxMotionSeconds(plan, motionTier(plan, tier), orientation);
  if (rounded <= max) return null;
  if (plan === 'starter') return MOTION_STARTER_CAP;
  if (orientation === 'image') return `Follow camera can copy up to ${max} seconds.`;
  return `Match full motion can copy up to ${max} seconds.`;
}

export function secondsFromClock(label: string): number | null {
  const match = /^(\d+):(\d{2})$/.exec(label.trim());
  if (!match) return null;
  const seconds = Number(match[1]) * 60 + Number(match[2]);
  return seconds > 0 ? seconds : null;
}

export function secondsFromLibraryAsset(asset: {
  tags?: string[] | null;
  duration?: unknown;
  duration_seconds?: unknown;
}): number | null {
  const tagged = (asset.tags ?? []).map((tag) => secondsFromClock(tag)).find((value) => value != null);
  if (tagged != null) return tagged;
  const raw = asset.duration ?? asset.duration_seconds;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return raw;
  if (typeof raw === 'string') {
    const clock = secondsFromClock(raw);
    if (clock != null) return clock;
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return null;
}

export function readVideoDuration(file: Blob): Promise<number> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    const finish = (error?: Error, seconds?: number) => {
      URL.revokeObjectURL(url);
      video.removeAttribute('src');
      video.load();
      if (error || seconds == null) reject(error ?? new Error('Could not read the video length.'));
      else resolve(seconds);
    };
    video.preload = 'metadata';
    video.onloadedmetadata = () => {
      const seconds = video.duration;
      if (!Number.isFinite(seconds) || seconds <= 0) finish(new Error('Could not read the video length.'));
      else finish(undefined, seconds);
    };
    video.onerror = () => finish(new Error('Could not read the video length.'));
    video.src = url;
  });
}

export function motionVideoRequest(input: {
  prompt: string;
  tier: Tier;
  orientation: CharacterOrientation;
  seconds: number;
  keepSound: boolean;
  characterId?: string;
  image?: MotionStill | null;
  video: MotionClip;
}): Record<string, unknown> {
  const duration = roundMotionSeconds(input.seconds) ?? input.seconds;
  const body: Record<string, unknown> = {
    mode: 'motion',
    prompt: input.prompt.trim(),
    product: input.prompt.trim(),
    tier: input.tier,
    resolution: '480p',
    duration,
    characterOrientation: input.orientation,
    keepOriginalSound: input.keepSound,
    videoPath: input.video.path,
    videoUrl: input.video.url,
  };
  if (input.characterId) body.characterId = input.characterId;
  if (input.image?.path) {
    body.imagePath = input.image.path;
    body.imageUrl = input.image.url;
  }
  return body;
}

export function canSendMotion(input: {
  plan: PlanSlug;
  busy: boolean;
  uploading: boolean;
  hasCharacter: boolean;
  hasImage: boolean;
  hasVideo: boolean;
  quoteOk: boolean;
  lengthOk: boolean;
  falReady: boolean | null;
  overBudget: boolean;
}): boolean {
  if (input.plan === 'free' || input.busy || input.uploading || input.overBudget) return false;
  if (!input.quoteOk || !input.lengthOk || !input.hasVideo) return false;
  if (input.falReady === false) return false;
  return input.hasCharacter || input.hasImage;
}
