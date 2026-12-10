// Talking UGC video. Prices stay in the locked plan. This module checks the
// portrait, script, and audio, then builds the speech and lip-sync bodies.
// Provider route ids stay in falEndpoints.ts and are never returned to the app.

import { CONSENT_MESSAGE, PUBLIC_FIGURE_MESSAGE, publicFigureFields } from './characterGuard.ts';
import { STOCK_TTS_ENDPOINT } from './falEndpoints.ts';
import { ChargedError, falStatusStep, queueUrl } from './falRequest.ts';
import { sanitizeSpokenText } from './spokenText.ts';
import {
  MAX_TALKING_AUDIO_BYTES, MAX_TALKING_NOTE_CHARS, MESSAGES, estimateTalkingSeconds, roundMotionSeconds,
  type Tier,
} from './lockedPlan.ts';

/** Friendly labels the app shows. The provider voice id stays on the server. */
export const STOCK_VOICES = {
  'warm-female': 'af_heart',
  'bright-female': 'af_bella',
  'clear-female': 'af_nicole',
  'soft-female': 'af_sarah',
  'confident-male': 'am_michael',
  'calm-male': 'am_adam',
  'warm-male': 'am_echo',
  'bright-male': 'am_liam',
} as const;

export type StockVoiceId = keyof typeof STOCK_VOICES;

const PROVIDER_VOICES = new Set<string>(Object.values(STOCK_VOICES));

export function providerVoiceId(voiceId: string): string | null {
  const key = voiceId.trim().toLowerCase();
  if (key in STOCK_VOICES) return STOCK_VOICES[key as StockVoiceId];
  return PROVIDER_VOICES.has(key) ? key : null;
}

export function isStockVoice(voiceId: string): boolean {
  return providerVoiceId(voiceId) != null;
}

export interface TalkingRequest {
  tier: Tier;
  duration: number;
  script: string;
  voiceId: string;
  audioPath: string;
  imagePath: string;
  characterId: string;
  prompt: string;
  portraitConsent: boolean;
  audioBytes: number;
}

export type TalkingRefusal = { ok: false; http: number; error: string; code: string };

function refuse(http: number, error: string, code: string): TalkingRefusal {
  return { ok: false, http, error, code };
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function bytesOf(value: unknown): number {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : 0;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

/**
 * Structural checks before a credit hold. Plan caps are quoted with the
 * duration and script this returns, so a long script cannot be billed short.
 * An uploaded audio file wins over a script when both are present.
 */
export function inspectTalkingRequest(body: Record<string, unknown>): { ok: true } & TalkingRequest | TalkingRefusal {
  const tierRaw = textOf(body.tier).toLowerCase();
  const tier: Tier = tierRaw === 'best' || tierRaw === 'good' || tierRaw === 'better' ? tierRaw : 'better';
  const prompt = textOf(body.prompt || body.product);
  if (prompt.length > MAX_TALKING_NOTE_CHARS) return refuse(400, MESSAGES.talkingNote, 'invalid');
  const audioPath = textOf(body.audioPath || body.audio_path);
  const script = audioPath ? '' : textOf(body.script);
  const voiceId = textOf(body.voiceId || body.voice_id);
  const imagePath = textOf(body.imagePath || body.characterImagePath);
  const characterId = textOf(body.characterId || body.character_id);
  const portraitConsent = body.portraitConsent === true || body.consentConfirmed === true;
  const audioBytes = bytesOf(body.audioBytes ?? body.audio_bytes);
  const figure = publicFigureFields([script, prompt]);
  if (figure) return refuse(400, figure, 'not_allowed');
  if (!characterId && !imagePath) return refuse(400, MESSAGES.talkingPortrait, 'invalid');
  if (!characterId && imagePath && !portraitConsent) return refuse(400, CONSENT_MESSAGE, 'not_allowed');
  if (!script && !audioPath) return refuse(400, MESSAGES.talkingSource, 'not_allowed');
  if (script && !isStockVoice(voiceId)) return refuse(400, MESSAGES.talkingVoice, 'invalid');
  if (audioPath && audioBytes > MAX_TALKING_AUDIO_BYTES) {
    return refuse(400, 'That audio file is larger than 15 MB.', 'not_allowed');
  }
  const duration = script
    ? estimateTalkingSeconds(script)
    : (roundMotionSeconds(typeof body.duration === 'number' ? body.duration : Number(body.duration)) ?? 0);
  if (!script && duration < 1) return refuse(400, MESSAGES.talkingShort, 'invalid');
  return {
    ok: true,
    tier,
    duration,
    script,
    voiceId,
    audioPath,
    imagePath,
    characterId,
    prompt,
    portraitConsent,
    audioBytes,
  };
}

/** Speech request. The voice id is the provider id, not the label shown in the app. */
export function stockSpeechBody(script: string, voiceId: string): { prompt: string; voice: string; speed: number } {
  const voice = providerVoiceId(voiceId);
  if (!voice) throw new Error(MESSAGES.talkingVoice);
  const prompt = sanitizeSpokenText(script);
  if (!prompt) throw new Error(MESSAGES.talkingSource);
  return { prompt, voice, speed: 1 };
}

export function readSpeechAudio(payload: unknown): string {
  const data = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {};
  const nested = data.data && typeof data.data === 'object' ? data.data as Record<string, unknown> : null;
  const audio = (data.audio && typeof data.audio === 'object' ? data.audio : nested?.audio) as Record<string, unknown> | undefined;
  const url = typeof audio?.url === 'string'
    ? audio.url
    : typeof data.audio_url === 'string'
      ? data.audio_url
      : '';
  if (!url.startsWith('http')) throw new Error('The voice could not be prepared.');
  return url;
}

/** Lip-sync body: portrait, speech, and an optional delivery note. */
export function talkingAvatarBody(input: { imageUrl: string; audioUrl: string; prompt?: string }): Record<string, unknown> {
  if (!input.imageUrl.startsWith('http')) throw new Error(MESSAGES.talkingPortrait);
  if (!input.audioUrl.startsWith('http')) throw new Error(MESSAGES.talkingSource);
  const body: Record<string, unknown> = {
    image_url: input.imageUrl,
    audio_url: input.audioUrl,
  };
  const prompt = (input.prompt ?? '').replace(/\s+/g, ' ').trim();
  if (prompt) body.prompt = prompt.slice(0, MAX_TALKING_NOTE_CHARS);
  return body;
}

const VOICE_FAILED = 'The voice could not be prepared.';

/**
 * Runs stock speech after a credit hold. Tests pass fetchImpl.
 * A failure throws ChargedError so the hold is returned.
 */
export async function prepareTalkingSpeech(input: {
  script: string;
  voiceId: string;
  key: string;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  attempts?: number;
}): Promise<string> {
  const fetchFn = input.fetchImpl ?? fetch;
  const sleep = input.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  const attempts = input.attempts ?? 12;
  const speech = stockSpeechBody(input.script, input.voiceId);
  let response: Response;
  try {
    response = await fetchFn(queueUrl(STOCK_TTS_ENDPOINT).submit, {
      method: 'POST',
      headers: { Authorization: `Key ${input.key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(speech),
    });
  } catch {
    throw new ChargedError(VOICE_FAILED, 'network');
  }
  if (!response.ok) throw new ChargedError(VOICE_FAILED, 'submit_rejected');
  const payload = await response.json().catch(() => ({} as Record<string, unknown>));
  const requestId = typeof payload?.request_id === 'string' ? payload.request_id : '';
  if (!requestId) throw new ChargedError(VOICE_FAILED, 'provider_error');
  const statusUrl = typeof payload.status_url === 'string' ? payload.status_url : queueUrl(STOCK_TTS_ENDPOINT, requestId).status;
  const responseUrl = typeof payload.response_url === 'string' ? payload.response_url : queueUrl(STOCK_TTS_ENDPOINT, requestId).result;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (attempt > 0) await sleep(800);
    let statusResponse: Response;
    try {
      statusResponse = await fetchFn(statusUrl, { headers: { Authorization: `Key ${input.key}` } });
    } catch {
      throw new ChargedError(VOICE_FAILED, 'network');
    }
    const status = statusResponse.status >= 400 ? {} : await statusResponse.json().catch(() => ({}));
    const step = falStatusStep(statusResponse.status, status);
    if (step === 'failed') throw new ChargedError(VOICE_FAILED, 'provider_error');
    if (step !== 'completed') continue;
    let resultResponse: Response;
    try {
      resultResponse = await fetchFn(responseUrl, { headers: { Authorization: `Key ${input.key}` } });
    } catch {
      throw new ChargedError(VOICE_FAILED, 'network');
    }
    if (!resultResponse.ok) throw new ChargedError(VOICE_FAILED, 'no_asset');
    const result = await resultResponse.json().catch(() => ({}));
    return readSpeechAudio(result);
  }
  throw new ChargedError(VOICE_FAILED, 'timeout');
}

export { PUBLIC_FIGURE_MESSAGE };
