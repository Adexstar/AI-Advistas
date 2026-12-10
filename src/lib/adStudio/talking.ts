// Talking UGC video. Prices stay in the locked plan. This module checks the
// script or uploaded audio and builds the request the video route charges.
// Stock voice labels stay friendly. Provider voice ids stay on the server.

import {
  MAX_TALKING_AUDIO_BYTES, MESSAGES, estimateTalkingSeconds, maxTalkingChars, maxTalkingSeconds, quoteVideo, roundMotionSeconds,
  type PlanSlug, type Tier,
} from '@/services/billing/lockedPlan';

export { sanitizeSpokenText } from '../../../supabase/functions/_shared/spokenText.ts';

export const TALKING_TIP = 'A clean, well-lit head-and-shoulders portrait gives the best lip sync.';
export const TALKING_DISCLOSURE = 'Realistic people in these videos are AI-generated.';
export const TALKING_STARTER_CAP = 'Starter talking videos can run up to 15 seconds.';
export const TALKING_AUDIO_TYPE = 'Use an MP3, WAV, or M4A file.';

export const STOCK_VOICES: { id: string; label: string }[] = [
  { id: 'warm-female', label: 'Warm Female' },
  { id: 'bright-female', label: 'Bright Female' },
  { id: 'clear-female', label: 'Clear Female' },
  { id: 'soft-female', label: 'Soft Female' },
  { id: 'confident-male', label: 'Confident Male' },
  { id: 'calm-male', label: 'Calm Male' },
  { id: 'warm-male', label: 'Warm Male' },
  { id: 'bright-male', label: 'Bright Male' },
];

export const DEFAULT_STOCK_VOICE = STOCK_VOICES[0].id;

export type TalkingSource = 'script' | 'audio';

export interface TalkingClip {
  name: string;
  url: string;
  path: string;
  seconds: number;
  bytes: number;
}

export interface TalkingStill {
  name: string;
  url: string;
  path: string;
}

const AUDIO_EXTENSION = /\.(mp3|wav|m4a)$/i;
const AUDIO_TYPES = new Set([
  'audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav', 'audio/wave',
  'audio/mp4', 'audio/x-m4a', 'audio/m4a', 'audio/aac',
]);

export function talkingTier(plan: PlanSlug, tier: Tier): Tier {
  if (tier === 'best' && plan === 'pro') return 'best';
  return 'better';
}

export function quoteTalking(plan: PlanSlug, tier: Tier, seconds: number, script = '') {
  const quality = talkingTier(plan, tier);
  const spoken = script.trim();
  return quoteVideo({
    plan,
    tier: quality,
    resolution: '480p',
    duration: spoken ? estimateTalkingSeconds(spoken) : seconds,
    imageCount: 1,
    videoCount: 0,
    referenceVideoCount: 0,
    mode: 'talking',
    script: spoken,
  });
}

export function talkingScriptMessage(plan: PlanSlug, script: string): string | null {
  if (script.trim().length <= maxTalkingChars(plan)) return null;
  return MESSAGES.talkingScript;
}

export function talkingLengthMessage(plan: PlanSlug, tier: Tier, seconds: number): string | null {
  const rounded = roundMotionSeconds(seconds);
  if (rounded == null) return MESSAGES.talkingShort;
  const max = maxTalkingSeconds(plan, talkingTier(plan, tier));
  if (max > 0 && rounded <= max) return null;
  if (plan === 'starter') return TALKING_STARTER_CAP;
  if (max > 0) return `Talking videos can run up to ${max} seconds.`;
  return MESSAGES.tooLong;
}

export function talkingAudioFileProblem(file: { name: string; type: string; size: number }): string | null {
  const type = (file.type || '').toLowerCase();
  const named = AUDIO_EXTENSION.test(file.name);
  const typed = AUDIO_TYPES.has(type) || (type.startsWith('audio/') && named);
  if (!typed && !named) return TALKING_AUDIO_TYPE;
  if (Number.isFinite(file.size) && file.size > MAX_TALKING_AUDIO_BYTES) return `${file.name} is larger than 15 MB.`;
  return null;
}

export function readAudioDuration(file: Blob): Promise<number> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const audio = document.createElement('audio');
    const finish = (error?: Error, seconds?: number) => {
      URL.revokeObjectURL(url);
      audio.removeAttribute('src');
      audio.load();
      if (error || seconds == null) reject(error ?? new Error('Could not read the audio length.'));
      else resolve(seconds);
    };
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => {
      const seconds = audio.duration;
      if (!Number.isFinite(seconds) || seconds <= 0) finish(new Error('Could not read the audio length.'));
      else finish(undefined, seconds);
    };
    audio.onerror = () => finish(new Error('Could not read the audio length.'));
    audio.src = url;
  });
}

export function talkingVideoRequest(input: {
  tier: Tier;
  note: string;
  characterId?: string;
  image?: TalkingStill | null;
  portraitConsent: boolean;
  source: TalkingSource;
  script: string;
  voiceId: string;
  audio?: TalkingClip | null;
}): Record<string, unknown> {
  const script = input.source === 'script' ? input.script.trim() : '';
  const duration = script ? estimateTalkingSeconds(script) : (roundMotionSeconds(input.audio?.seconds ?? 0) ?? 0);
  const note = input.note.trim();
  const body: Record<string, unknown> = {
    mode: 'talking',
    prompt: note,
    product: note,
    tier: input.tier,
    resolution: '480p',
    duration,
    portraitConsent: input.portraitConsent,
  };
  if (input.characterId) body.characterId = input.characterId;
  if (!input.characterId && input.image?.path) {
    body.imagePath = input.image.path;
    body.imageUrl = input.image.url;
  }
  if (script) {
    body.script = script;
    body.voiceId = input.voiceId;
  } else if (input.audio?.path) {
    body.audioPath = input.audio.path;
    body.audioUrl = input.audio.url;
    body.audioBytes = input.audio.bytes;
  }
  return body;
}

export function canSendTalking(input: {
  plan: PlanSlug;
  busy: boolean;
  uploading: boolean;
  hasPortrait: boolean;
  consentOk: boolean;
  quoteOk: boolean;
  lengthOk: boolean;
  falReady: boolean | null;
  overBudget: boolean;
}): boolean {
  if (input.plan === 'free' || input.busy || input.uploading || input.overBudget) return false;
  if (!input.quoteOk || !input.lengthOk || !input.hasPortrait || !input.consentOk) return false;
  if (input.falReady === false) return false;
  return true;
}
