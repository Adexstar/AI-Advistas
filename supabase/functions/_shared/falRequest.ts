// Builds the fal request body for a quote. Resolution and sound are set
// explicitly. Reference videos are never included.

import { MESSAGES, type Quote } from './lockedPlan.ts';

export interface FalJobInput {
  prompt: string;
  images: string[];
  videoUrl?: string;
  speed?: 'turbo' | 'balanced';
  /** Character identity for Best image and reference routes, and Best Copy motion when orientation is video. */
  elements?: Array<{ frontalImageUrl: string; referenceImageUrls: string[] }>;
  /** Copy motion only. Image follows the camera. Video matches the full body motion. */
  characterOrientation?: 'image' | 'video';
  /** Copy motion only. Defaults to keeping the reference audio. */
  keepOriginalSound?: boolean;
  /** 16:9, 9:16, or 1:1. Sent only on routes that accept an aspect field. */
  aspectRatio?: string;
  /** Native soundtrack. Off unless the caller asked. Talking speech is a separate route. */
  generateAudio?: boolean;
}

const VIDEO_ASPECTS = new Set(['16:9', '9:16', '1:1']);

export function supportedVideoAspect(value: unknown): '16:9' | '9:16' | '1:1' | '' {
  const text = typeof value === 'string' ? value.trim() : '';
  return VIDEO_ASPECTS.has(text) ? text as '16:9' | '9:16' | '1:1' : '';
}

/** Fields the video route reads before it builds a provider body. */
export function videoJobOptions(body: Record<string, unknown>): { aspectRatio: '16:9' | '9:16' | '1:1' | ''; generateAudio: boolean } {
  return {
    aspectRatio: supportedVideoAspect(body.aspectRatio ?? body.aspect),
    generateAudio: body.generateAudio === true || body.generate_audio === true,
  };
}

const STABLE_480_MARK = /no warping, melting, squishing, or stretching/i;
const STABLE_480_LINE = 'Subtle, physically steady camera motion only. Preserve the exact silhouette, proportions, and any printed label. Natural light movement is fine. No warping, melting, squishing, or stretching. No baked-in text, subtitles, captions, or watermarks. No spoken voiceover.';

function withGood480Stability(prompt: string): string {
  if (STABLE_480_MARK.test(prompt)) return prompt;
  const body = prompt.trim();
  return body ? `${body}\n${STABLE_480_LINE}` : STABLE_480_LINE;
}

function aspectField(value: string | undefined): { aspect_ratio?: '16:9' | '9:16' | '1:1' } {
  const aspect = supportedVideoAspect(value);
  return aspect ? { aspect_ratio: aspect } : {};
}

/** Best Copy motion can carry a face element. The standard route cannot. */
const MOTION_ELEMENT_ENDPOINT = 'fal-ai/kling-video/v3/pro/motion-control';

export const MOTION_BODY_MESSAGE = MESSAGES.motionBody;

/** Extra angles sent with one character element. The frontal portrait is separate. */
const ELEMENT_REFERENCE_LIMIT = 3;

const ELEMENT_ENDPOINTS = new Set([
  'fal-ai/kling-video/v3/pro/image-to-video',
  'fal-ai/kling-video/o3/pro/reference-to-video',
]);

function characterElements(endpoint: string, job: FalJobInput): Array<{ frontal_image_url: string; reference_image_urls: string[] }> | undefined {
  if (endpoint.includes('motion-control')) {
    if (endpoint !== MOTION_ELEMENT_ENDPOINT || job.characterOrientation !== 'video') return undefined;
  } else if (!ELEMENT_ENDPOINTS.has(endpoint)) return undefined;
  const elements = (job.elements ?? []).flatMap((item) => {
    const frontal = item.frontalImageUrl;
    if (!frontal.startsWith('http')) return [];
    const reference_image_urls = [...new Set((item.referenceImageUrls ?? []).filter((url) => url.startsWith('http') && url !== frontal))].slice(0, ELEMENT_REFERENCE_LIMIT);
    return [{ frontal_image_url: frontal, reference_image_urls }];
  });
  return elements.length ? elements : undefined;
}

/** O3 reference and v3 image routes bind the first element as @Element1. */
function withElementMention(prompt: string): string {
  if (prompt.includes('@Element1')) return prompt;
  const body = prompt.trim();
  const line = 'The character is @Element1.';
  return body ? `${line}\n${body}` : line;
}

export function falVideoBody(quote: Quote, job: FalJobInput): Record<string, unknown> {
  const endpoint = quote.endpoint || '';
  const elements = characterElements(endpoint, job);
  const prompt = elements ? withElementMention(job.prompt) : job.prompt;
  if (endpoint.includes('image-to-video') && !(job.images || []).some((url) => url.startsWith('http'))) {
    throw new Error('Add a photo or a video. Text alone cannot generate a video.');
  }
  if (endpoint.includes('reference-to-video') && (job.images || []).filter((url) => url.startsWith('http')).length < 2) {
    throw new Error('Add a photo or a video. Text alone cannot generate a video.');
  }
  if (endpoint.includes('edit-video') || endpoint.includes('video-to-video')) {
    if (!job.videoUrl || !job.videoUrl.startsWith('http')) throw new Error('Add a photo or a video. Text alone cannot generate a video.');
  }
  const images = (job.images || []).filter((url) => url.startsWith('http')).slice(0, 4);
  const resolution = quote.resolution === '720p' ? '720p' : '480p';
  const duration = quote.duration ?? 5;

  if (endpoint.includes('motion-control')) {
    const image = images[0];
    if (!image) throw new Error('Add a photo or a video. Text alone cannot generate a video.');
    if (!job.videoUrl || !job.videoUrl.startsWith('http')) throw new Error('Add a photo or a video. Text alone cannot generate a video.');
    const orientation = job.characterOrientation === 'video' ? 'video' : 'image';
    const motionElements = characterElements(endpoint, { ...job, characterOrientation: orientation });
    const motionPrompt = motionElements ? withElementMention(prompt) : prompt;
    const body: Record<string, unknown> = {
      image_url: image,
      video_url: job.videoUrl,
      character_orientation: orientation,
      keep_original_sound: job.keepOriginalSound !== false,
    };
    if (motionPrompt.trim()) body.prompt = motionPrompt;
    if (motionElements) body.elements = motionElements;
    return body;
  }

  if (endpoint === 'minimax/h3-max-turbo/image-to-video' || endpoint === 'minimax/h3-max/image-to-video') {
    // These image routes take the frame from the photo. They have no aspect
    // field, no negative prompt, and no switch for generated speech.
    const steady = endpoint === 'minimax/h3-max-turbo/image-to-video' && resolution === '480p';
    return {
      prompt: steady ? withGood480Stability(prompt) : prompt,
      image_url: images[0],
      ...(images[1] ? { end_image_url: images[1] } : {}),
      duration,
      resolution: resolution === '720p' ? '768P' : '480P',
      prompt_expansion_mode: 'disabled',
    };
  }
  if (endpoint === 'minimax/h3-max-turbo/reference-to-video') {
    return {
      prompt,
      reference_image_urls: images,
      duration,
      resolution: resolution === '720p' ? '768P' : '480P',
      prompt_expansion_mode: 'disabled',
      ...aspectField(job.aspectRatio),
    };
  }
  if (endpoint === 'alibaba/wan-3.0/reference-to-video') {
    return {
      prompt,
      reference_image_urls: images,
      duration,
      resolution,
      audio: job.generateAudio === true,
      enable_prompt_expansion: false,
      ...aspectField(job.aspectRatio),
    };
  }
  if (endpoint === 'fal-ai/kling-video/v3/pro/image-to-video') {
    return {
      prompt,
      start_image_url: images[0],
      ...(images[1] ? { end_image_url: images[1] } : {}),
      ...(elements ? { elements } : {}),
      duration: String(duration),
      generate_audio: job.generateAudio === true,
    };
  }
  if (endpoint === 'fal-ai/kling-video/o3/pro/reference-to-video') {
    return {
      prompt,
      image_urls: images,
      ...(elements ? { elements } : {}),
      duration: String(duration),
      generate_audio: job.generateAudio === true,
      ...aspectField(job.aspectRatio),
    };
  }
  if (endpoint === 'xai/grok-imagine-video/edit-video') {
    return {
      prompt,
      video_url: job.videoUrl,
      resolution,
    };
  }
  if (endpoint.includes('video-to-video/edit')) {
    return {
      prompt,
      video_url: job.videoUrl,
      keep_audio: true,
    };
  }
  throw new Error('No generation route for this choice.');
}

export function falImageBody(quote: Quote, job: FalJobInput): Record<string, unknown> {
  const size = { width: quote.width, height: quote.height };
  if (quote.mode === 'ideogram') {
    return {
      prompt: job.prompt,
      image_size: size,
      rendering_speed: job.speed === 'balanced' ? 'BALANCED' : 'TURBO',
      expansion_model: 'None',
      num_images: quote.quantity,
    };
  }
  return {
    prompt: job.prompt,
    image_size: size,
    num_images: quote.quantity,
    num_inference_steps: 4,
    enable_safety_checker: true,
  };
}

export function queueUrl(endpoint: string, requestId?: string): { submit: string; status: string; result: string } {
  const base = `https://queue.fal.run/${endpoint}`;
  const request = requestId ? `${base}/requests/${encodeURIComponent(requestId)}` : '';
  return {
    submit: base,
    status: request ? `${request}/status` : '',
    result: request,
  };
}

export function readAsset(payload: unknown): { videoUrl?: string; images?: string[]; actualCost: number | null } {
  const data = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {};
  const video = data.video && typeof data.video === 'object' ? data.video as Record<string, unknown> : null;
  const videoUrl = typeof video?.url === 'string' ? video.url : typeof data.video_url === 'string' ? data.video_url : undefined;
  const images = Array.isArray(data.images)
    ? data.images.map((item) => (item && typeof item === 'object' ? (item as Record<string, unknown>).url : item)).filter((url): url is string => typeof url === 'string' && url.length > 0)
    : undefined;
  return { videoUrl, images, actualCost: numericCost(data) };
}

/**
 * A fal status response. 4xx and 5xx are terminal. COMPLETED and FAILED are
 * terminal. Anything else is still running.
 */
export function falStatusStep(httpStatus: number, body: unknown): 'failed' | 'pending' | 'completed' {
  if (httpStatus >= 400) return 'failed';
  const status = body && typeof body === 'object' ? (body as { status?: unknown }).status : undefined;
  if (status === 'FAILED') return 'failed';
  if (status === 'COMPLETED') return 'completed';
  return 'pending';
}

export const GENERATION_ERROR_CODES = [
  'submit_rejected',
  'provider_auth',
  'rate_limited',
  'provider_error',
  'no_asset',
  'timeout',
  'network',
  'settle_failed',
  'not_configured',
] as const;

export type GenerationErrorCode = typeof GENERATION_ERROR_CODES[number];

/** Thrown by the provider call. The code stays on the server. */
export class ChargedError extends Error {
  errorCode: GenerationErrorCode;

  constructor(message: string, errorCode: GenerationErrorCode) {
    super(message);
    this.name = 'ChargedError';
    this.errorCode = errorCode;
  }
}

/**
 * 401 and 403 are an auth failure. 429 is rate limiting. Other 4xx,
 * including moderation and validation, were rejected. 5xx is the provider.
 */
export function httpErrorCode(status: number): GenerationErrorCode {
  if (status === 401 || status === 403) return 'provider_auth';
  if (status === 429) return 'rate_limited';
  if (status >= 500) return 'provider_error';
  return 'submit_rejected';
}

const URL_PATTERN = /\b(?:https?:\/\/|www\.)[^\s"'<>]+/gi;
const SECRET_PATTERN = /\b(?:bearer|api[_-]?key|authorization)\b\s*[:=]?\s*(?:key\s+)?[A-Za-z0-9_\-.]{8,}/gi;
const KEY_PREFIX_PATTERN = /\bkey\s+[A-Za-z0-9_\-.]{12,}/gi;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * At most 300 characters of a provider body. URLs, keys, and the prompt
 * are removed before the cut so a signed link cannot be stored in pieces.
 */
export function providerSnippet(raw: string, prompt?: string): string {
  let text = String(raw ?? '').slice(0, 4000);
  const needle = prompt?.trim() ?? '';
  if (needle.length >= 4) {
    text = text.replace(new RegExp(escapeRegExp(needle), 'gi'), '');
    const encoded = JSON.stringify(needle).slice(1, -1);
    if (encoded !== needle) text = text.replace(new RegExp(escapeRegExp(encoded), 'gi'), '');
  }
  text = text
    .replace(URL_PATTERN, '')
    .replace(SECRET_PATTERN, '')
    .replace(KEY_PREFIX_PATTERN, '');
  return text.replace(/\s+/g, ' ').trim().slice(0, 300);
}

/** A rejected fal submit. The message keeps the status and a short, clean body. */
export async function falRejectedSubmit(response: { status: number; text: () => Promise<string> }, prompt?: string): Promise<{ message: string; errorCode: GenerationErrorCode }> {
  let body = '';
  try {
    body = await response.text();
  } catch {
    body = '';
  }
  if (motionBodyNotDetected(response.status, body)) {
    return { message: MOTION_BODY_MESSAGE, errorCode: httpErrorCode(response.status) };
  }
  const snippet = providerSnippet(body, prompt);
  const message = snippet
    ? `Generation failed (${response.status}): ${snippet}`
    : `Generation failed (${response.status})`;
  return { message, errorCode: httpErrorCode(response.status) };
}

/** A 422 that says the reference clip has no trackable body. Other 422s stay generic. */
export function motionBodyNotDetected(status: number, body: string): boolean {
  if (status !== 422) return false;
  const text = body.toLowerCase();
  return text.includes('body not detected')
    || text.includes('body_not_detected')
    || text.includes('body-not-detected')
    || text.includes('no body detected')
    || text.includes('unable to detect the body')
    || text.includes('failed to detect the body')
    || text.includes('could not detect the body');
}

/** Terminal status polls become a failed provider result. Pending and completed return null. */
export function falPollFailure(httpStatus: number, body: unknown): { state: 'failed'; error: string; errorCode: GenerationErrorCode } | null {
  if (falStatusStep(httpStatus, body) !== 'failed') return null;
  if (httpStatus >= 500) return { state: 'failed', error: 'provider', errorCode: 'provider_error' };
  if (httpStatus >= 400) return { state: 'failed', error: `provider ${httpStatus}`, errorCode: httpErrorCode(httpStatus) };
  return { state: 'failed', error: 'failed', errorCode: 'provider_error' };
}

function numericCost(data: Record<string, unknown>): number | null {
  if (typeof data.cost === 'number') return data.cost;
  const billing = data.billing && typeof data.billing === 'object' ? data.billing as Record<string, unknown> : null;
  if (typeof billing?.cost === 'number') return billing.cost;
  return null;
}
