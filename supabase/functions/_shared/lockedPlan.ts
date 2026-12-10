// Locked credit plan (29 Nov 2026). One table the UI, tests, and Edge Functions share.
// Users see Good / Better / Best, a length, a resolution, and a credit number.
// Endpoint ids stay on the server.

export type PlanSlug = 'free' | 'starter' | 'pro';
export type Tier = 'good' | 'better' | 'best';
export type VideoMode = 'i2v' | 'v2v' | 'reference' | 'motion' | 'talking';
export type CharacterOrientation = 'image' | 'video';
export type Resolution = '480p' | '720p';
export type ImageSpeed = 'turbo' | 'balanced';

export const ALLOWANCES: Record<PlanSlug, { month: number; day: number }> = {
  free: { month: 100, day: 40 },
  starter: { month: 500, day: 100 },
  pro: { month: 2000, day: 400 },
};

/** Binary gigabyte. The database quota function uses the same multiplier. */
const GIBIBYTE = 1024 * 1024 * 1024;

/**
 * Media library quota for each plan.
 * The database function is what uploads and generations enforce.
 * These numbers are the same values, for plan cards and the storage meter.
 */
export const MEDIA_STORAGE_BYTES: Record<PlanSlug, number> = {
  free: 5 * GIBIBYTE,
  starter: 15 * GIBIBYTE,
  pro: 50 * GIBIBYTE,
};

/** Credits per second. Kling tiers use one price for both resolutions. */
export const VIDEO_CREDITS: Record<VideoMode, Record<Tier, Record<Resolution, number>>> = {
  i2v: {
    good: { '480p': 4, '720p': 6 },
    better: { '480p': 7, '720p': 11 },
    best: { '480p': 22, '720p': 22 },
  },
  v2v: {
    good: { '480p': 8, '720p': 11 },
    better: { '480p': 17, '720p': 17 },
    best: { '480p': 22, '720p': 22 },
  },
  reference: {
    good: { '480p': 7, '720p': 11 },
    better: { '480p': 7, '720p': 13 },
    best: { '480p': 19, '720p': 19 },
  },
  /** Flat per-second rates. Good is not a Copy motion quality. */
  motion: {
    good: { '480p': 10, '720p': 10 },
    better: { '480p': 10, '720p': 10 },
    best: { '480p': 22, '720p': 22 },
  },
  /** Flat per-second rates. Good is not a Talking quality. */
  talking: {
    good: { '480p': 0, '720p': 0 },
    better: { '480p': 8, '720p': 8 },
    best: { '480p': 15, '720p': 15 },
  },
};

/** Spoken length estimate. Starter 225 characters is 15 seconds. Pro 450 characters is 30 seconds. */
export const TALKING_CHARS_PER_SECOND = 15;

/** Uploaded speech for a talking video. Longer files are refused before a hold. */
export const MAX_TALKING_AUDIO_BYTES = 15 * 1024 * 1024;

/** Optional expression note sent with a talking video. */
export const MAX_TALKING_NOTE_CHARS = 240;

export const IMAGE_CREDITS = {
  flux: 1,
  turboSquare: 1,
  turboLarge: 2,
  balancedSquare: 2,
  balancedTall: 3,
  balancedStory: 4,
} as const;

export const MESSAGES = {
  notConfigured: 'Generation is not configured. Nothing was generated and no credits were used.',
  creditsUnavailable: 'Could not check credits. Nothing was generated.',
  insufficient: 'Not enough credits.',
  noMedia: 'Add a photo or a video. Text alone cannot generate a video.',
  referenceVideo: 'Reference videos are not available yet.',
  motionPlan: 'Copy motion is available on Starter.',
  motionQuality: 'Copy motion uses Better or Best.',
  motionStyle: 'Choose how the motion should follow the reference.',
  motionShort: 'That reference video is too short.',
  motionBody: 'Make sure the reference video clearly shows the person\'s head and upper body — close-up face-only clips can\'t be tracked.',
  talkingPlan: 'Talking UGC videos start on Starter.',
  talkingQuality: 'Talking uses Better or Best.',
  talkingScript: 'That script is longer than this plan allows.',
  talkingMatch: 'That script does not match the selected length.',
  talkingShort: 'That audio is too short.',
  talkingVoice: 'Choose a stock voice.',
  talkingPortrait: 'Add a character portrait.',
  talkingSource: 'Write a script or upload audio.',
  talkingNote: 'Keep the delivery note shorter.',
  tooLong: 'That length is longer than this plan allows.',
  resolution: 'That resolution is not available on this plan.',
  tier: 'That quality is not available on this plan.',
  balanced: 'That image setting is available on paid plans.',
  refunded: 'The generation failed. Credits were returned.',
  missingKey: 'Missing idempotency key.',
  prompt: 'A prompt is required.',
  storageUnchecked: 'Could not check storage. Nothing was generated and no credits were used.',
} as const;

function storageAmount(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const gibibyte = 1024 * 1024 * 1024;
  const mebibyte = 1024 * 1024;
  if (bytes >= gibibyte) return `${oneDecimal(bytes / gibibyte)} GB`;
  if (bytes >= mebibyte) return `${oneDecimal(bytes / mebibyte)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function oneDecimal(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1);
}

/** "5 GB", "2.3 GB", "800 MB". Quotas land on whole gigabytes. */
export function formatStorageAmount(bytes: number): string {
  return storageAmount(bytes);
}

/** "2.3 GB of 15 GB used". */
export function formatStorageUsage(usedBytes: number, quotaBytes: number): string {
  return `${storageAmount(usedBytes)} of ${storageAmount(quotaBytes)} used`;
}

/** Free offers Upgrade. Starter offers Upgrade to Pro. Pro has no upgrade. */
export function storageUpgradeLabel(plan: PlanSlug): 'Upgrade' | 'Upgrade to Pro' | null {
  if (plan === 'free') return 'Upgrade';
  if (plan === 'starter') return 'Upgrade to Pro';
  return null;
}

/** Copy for a library that cannot take another file. */
export function storageFullNotice(plan: PlanSlug): { message: string; action: 'Upgrade' | 'Upgrade to Pro' | null } {
  const amount = storageAmount(MEDIA_STORAGE_BYTES[plan]);
  if (plan === 'pro') {
    return {
      message: `Your ${amount} of media storage is full. Delete files you no longer need to free up space.`,
      action: null,
    };
  }
  return {
    message: `Your ${amount} of media storage is full.`,
    action: storageUpgradeLabel(plan),
  };
}

/** Refusal returned before a generation hold. No credits are taken. */
export function storageFullGenerationMessage(plan: PlanSlug): string {
  return `${storageFullNotice(plan).message} Nothing was generated and no credits were used.`;
}

/** Shown when a hold is returned. The number is the credits that were refunded. */
export function refundNotice(credits: number): string {
  const amount = Number.isFinite(credits) ? Math.max(0, Math.trunc(credits)) : 0;
  return `Generation failed. Your ${amount} credits were returned.`;
}

/** True when the response says a positive credit hold was returned. */
export function shouldRefreshCredits(
  data: { creditsReturned?: unknown; code?: unknown; status?: unknown } | null | undefined,
  error?: string | null,
): boolean {
  if (
    data
    && typeof data.creditsReturned === 'number'
    && data.creditsReturned > 0
    && (data.code === 'refunded' || data.status === 'refunded' || data.status === 'failed')
  ) {
    return true;
  }
  return typeof error === 'string' && /^Generation failed\. Your [1-9]\d* credits were returned\.$/.test(error);
}

export function planSlug(raw: string | null | undefined, active: boolean): PlanSlug {
  if (!active) return 'free';
  const slug = (raw || '').toLowerCase();
  if (slug === 'pro' || slug === 'enterprise') return 'pro';
  if (slug === 'starter') return 'starter';
  return 'free';
}

export function tiersFor(plan: PlanSlug): Tier[] {
  if (plan === 'free') return ['good'];
  if (plan === 'starter') return ['good', 'better'];
  return ['good', 'better', 'best'];
}

export function resolutionsFor(plan: PlanSlug): Resolution[] {
  return plan === 'free' ? ['480p'] : ['480p', '720p'];
}

export function maxVideoSeconds(plan: PlanSlug, tier: Tier, mode: VideoMode): number {
  if (mode === 'talking') return maxTalkingSeconds(plan, tier);
  if (mode === 'motion') return maxMotionSeconds(plan, tier, 'video');
  if (!tiersFor(plan).includes(tier)) return 0;
  const planMax = plan === 'free' ? 5 : plan === 'starter' ? (tier === 'good' ? 10 : 8) : (tier === 'best' ? 8 : 12);
  if (mode === 'v2v' && tier === 'good') return Math.min(planMax, 8);
  return planMax;
}

/**
 * Copy motion length cap in whole seconds.
 * Starter is 8s. Pro follows the camera up to 10s, or the full motion up to 30s.
 * Free and Good are not a Copy motion choice.
 */
export function maxMotionSeconds(plan: PlanSlug, tier: Tier, orientation: CharacterOrientation): number {
  if (plan === 'free' || tier === 'good' || !tiersFor(plan).includes(tier)) return 0;
  const cap = orientation === 'image' ? 10 : 30;
  if (plan === 'starter') return Math.min(8, cap);
  return cap;
}

/**
 * Talking video length cap in whole seconds.
 * Free is refused. Starter Better is 15 seconds. Pro Better and Best are 30 seconds.
 */
export function maxTalkingSeconds(plan: PlanSlug, tier: Tier): number {
  if (plan !== 'starter' && plan !== 'pro') return 0;
  if (tier !== 'better' && tier !== 'best') return 0;
  if (!tiersFor(plan).includes(tier)) return 0;
  return plan === 'starter' ? 15 : 30;
}

/** Starter 225 characters. Pro 450 characters. Free is not a talking plan. */
export function maxTalkingChars(plan: PlanSlug): number {
  if (plan === 'starter') return maxTalkingSeconds(plan, 'better') * TALKING_CHARS_PER_SECOND;
  if (plan === 'pro') return maxTalkingSeconds(plan, 'best') * TALKING_CHARS_PER_SECOND;
  return 0;
}

/** Whole seconds from a script, about 15 characters each. Empty text is 0. */
export function estimateTalkingSeconds(script: string): number {
  const chars = script.trim().length;
  if (chars <= 0) return 0;
  return Math.max(1, Math.ceil(chars / TALKING_CHARS_PER_SECOND));
}

/** Nearest whole second. Sub-second clips that round to 0 are not billable. */
export function roundMotionSeconds(duration: number): number | null {
  if (!Number.isFinite(duration) || duration <= 0) return null;
  const rounded = Math.round(duration);
  return rounded >= 1 ? rounded : null;
}

export function durationChoices(plan: PlanSlug, tier: Tier, mode: VideoMode): number[] {
  if (mode === 'talking') return [];
  const max = maxVideoSeconds(plan, tier, mode);
  return [5, 8, 10, 12].filter((seconds) => seconds <= max);
}

export interface Quote {
  ok: true;
  credits: number;
  estimatedCost: number;
  endpoint: string | null;
  mode: VideoMode | 'flux' | 'ideogram' | 'copy' | 'character_image';
  tier: Tier | null;
  duration: number | null;
  resolution: Resolution | null;
  width: number;
  height: number;
  quantity: number;
}

export interface QuoteError {
  ok: false;
  code: 'not_allowed' | 'invalid';
  message: string;
}

export type QuoteResult = Quote | QuoteError;

export interface VideoRequest {
  plan: PlanSlug;
  tier: Tier;
  resolution: Resolution;
  duration: number;
  imageCount: number;
  videoCount: number;
  referenceVideoCount: number;
  /** Set for Copy motion and Talking. Other jobs still choose a mode from the counts. */
  mode?: VideoMode;
  characterOrientation?: CharacterOrientation;
  /** Talking script. When set, the billed seconds are the character estimate. */
  script?: string;
}

const httpPhoto = (value: string | null | undefined) => (
  typeof value === 'string' && (value.startsWith('http://') || value.startsWith('https://')) ? value : ''
);

/**
 * The same photo count generate-ad-video sends to quote_request.
 * Two or more urls in the reference list are a reference job.
 * A first frame plus a different last frame stays one photo: the last frame is
 * only the end image, and it does not add a second credit.
 */
export function chargeablePhotos(input: {
  references?: Array<string | null | undefined>;
  firstFrame?: string | null;
  lastFrame?: string | null;
  imageUrl?: string | null;
}): { references: string[]; first: string; last: string; imageCount: number } {
  const references = [...new Set((input.references ?? []).map((url) => httpPhoto(url)).filter(Boolean))].slice(0, 4);
  const first = httpPhoto(input.firstFrame) || httpPhoto(input.imageUrl) || references[0] || '';
  const last = httpPhoto(input.lastFrame);
  if (references.length >= 2) return { references, first, last, imageCount: references.length };
  return { references, first, last, imageCount: first ? 1 : 0 };
}

export function chooseVideoMode(input: Pick<VideoRequest, 'imageCount' | 'videoCount' | 'referenceVideoCount'>): VideoMode | QuoteError {
  if (input.referenceVideoCount > 0) return { ok: false, code: 'not_allowed', message: MESSAGES.referenceVideo };
  if (input.videoCount > 0 && input.imageCount >= 2) return { ok: false, code: 'not_allowed', message: MESSAGES.referenceVideo };
  if (input.videoCount > 0) return 'v2v';
  if (input.imageCount >= 2) return 'reference';
  if (input.imageCount === 1) return 'i2v';
  return { ok: false, code: 'not_allowed', message: MESSAGES.noMedia };
}

function quoteMotion(input: VideoRequest): QuoteResult {
  if (input.plan === 'free') return { ok: false, code: 'not_allowed', message: MESSAGES.motionPlan };
  if (input.tier === 'good') return { ok: false, code: 'not_allowed', message: MESSAGES.motionQuality };
  if (!tiersFor(input.plan).includes(input.tier)) {
    return { ok: false, code: 'not_allowed', message: input.tier === 'best' ? 'Best is available on Pro.' : MESSAGES.tier };
  }
  const orientation = input.characterOrientation;
  if (orientation !== 'image' && orientation !== 'video') {
    return { ok: false, code: 'invalid', message: MESSAGES.motionStyle };
  }
  if (input.resolution !== '480p' && input.resolution !== '720p') {
    return { ok: false, code: 'not_allowed', message: MESSAGES.resolution };
  }
  const duration = roundMotionSeconds(input.duration);
  if (duration == null) return { ok: false, code: 'invalid', message: MESSAGES.motionShort };
  const max = maxMotionSeconds(input.plan, input.tier, orientation);
  if (duration > max) return { ok: false, code: 'not_allowed', message: MESSAGES.tooLong };
  const rate = VIDEO_CREDITS.motion[input.tier][input.resolution];
  return {
    ok: true,
    credits: rate * duration,
    estimatedCost: 0,
    endpoint: null,
    mode: 'motion',
    tier: input.tier,
    duration,
    resolution: input.resolution,
    width: 0,
    height: 0,
    quantity: 1,
  };
}

function quoteTalking(input: VideoRequest): QuoteResult {
  if (input.plan !== 'starter' && input.plan !== 'pro') {
    return { ok: false, code: 'not_allowed', message: MESSAGES.talkingPlan };
  }
  if (input.tier !== 'better' && input.tier !== 'best') {
    return { ok: false, code: 'not_allowed', message: MESSAGES.talkingQuality };
  }
  if (!tiersFor(input.plan).includes(input.tier)) {
    return { ok: false, code: 'not_allowed', message: input.tier === 'best' ? 'Best is available on Pro.' : MESSAGES.tier };
  }
  if (input.resolution !== '480p' && input.resolution !== '720p') {
    return { ok: false, code: 'not_allowed', message: MESSAGES.resolution };
  }
  const script = (input.script ?? '').trim();
  const maxChars = maxTalkingChars(input.plan);
  if (script.length > maxChars) return { ok: false, code: 'not_allowed', message: MESSAGES.talkingScript };
  let duration: number;
  if (script) {
    const estimate = estimateTalkingSeconds(script);
    const rounded = roundMotionSeconds(input.duration);
    if (rounded !== estimate) return { ok: false, code: 'invalid', message: MESSAGES.talkingMatch };
    duration = estimate;
  } else {
    const rounded = roundMotionSeconds(input.duration);
    if (rounded == null) return { ok: false, code: 'invalid', message: MESSAGES.talkingShort };
    duration = rounded;
  }
  const max = maxTalkingSeconds(input.plan, input.tier);
  if (duration > max) return { ok: false, code: 'not_allowed', message: MESSAGES.tooLong };
  const rate = VIDEO_CREDITS.talking[input.tier][input.resolution];
  return {
    ok: true,
    credits: rate * duration,
    estimatedCost: 0,
    endpoint: null,
    mode: 'talking',
    tier: input.tier,
    duration,
    resolution: input.resolution,
    width: 0,
    height: 0,
    quantity: 1,
  };
}

export function quoteVideo(input: VideoRequest): QuoteResult {
  if (input.mode === 'motion') return quoteMotion(input);
  if (input.mode === 'talking') return quoteTalking(input);
  const mode = chooseVideoMode(input);
  if (typeof mode !== 'string') return mode;
  if (!tiersFor(input.plan).includes(input.tier)) {
    return { ok: false, code: 'not_allowed', message: input.tier === 'best' ? 'Best is available on Pro.' : MESSAGES.tier };
  }
  if (!resolutionsFor(input.plan).includes(input.resolution)) {
    return { ok: false, code: 'not_allowed', message: MESSAGES.resolution };
  }
  const max = maxVideoSeconds(input.plan, input.tier, mode);
  const duration = input.duration;
  if (!Number.isInteger(duration) || duration < 5 || duration > max) {
    return { ok: false, code: 'not_allowed', message: MESSAGES.tooLong };
  }
  const rate = VIDEO_CREDITS[mode][input.tier][input.resolution];
  return {
    ok: true,
    credits: rate * duration,
    estimatedCost: 0,
    endpoint: null,
    mode,
    tier: input.tier,
    duration,
    resolution: input.resolution,
    width: 0,
    height: 0,
    quantity: 1,
  };
}

export interface ImageRequest {
  plan: PlanSlug;
  textInImage: boolean;
  speed: ImageSpeed;
  width: number;
  height: number;
  quantity: number;
}

export interface SnappedSize {
  width: number;
  height: number;
  bucket: 'square' | 'tall' | 'story';
}

/** The three sizes the locked image table prices. The outbound call uses this size. */
export function snapImageSize(width: number, height: number): SnappedSize {
  const w = Number.isFinite(width) && width > 0 ? width : 1024;
  const h = Number.isFinite(height) && height > 0 ? height : 1024;
  const aspect = h / w;
  if (aspect >= 1.5) return { width: 1080, height: 1920, bucket: 'story' };
  if (aspect > 1.15) return { width: 1024, height: 1280, bucket: 'tall' };
  return { width: 1024, height: 1024, bucket: 'square' };
}

export function quoteImage(input: ImageRequest): QuoteResult {
  const quantity = Math.min(4, Math.max(1, Math.round(input.quantity) || 1));
  const size = snapImageSize(input.width, input.height);
  if (!input.textInImage) {
    return {
      ok: true,
      credits: IMAGE_CREDITS.flux * quantity,
      estimatedCost: 0,
      endpoint: null,
      mode: 'flux',
      tier: null,
      duration: null,
      resolution: null,
      width: size.width,
      height: size.height,
      quantity,
    };
  }
  if (input.speed === 'balanced') {
    if (input.plan === 'free') return { ok: false, code: 'not_allowed', message: MESSAGES.balanced };
    const credits = size.bucket === 'square' ? IMAGE_CREDITS.balancedSquare : size.bucket === 'tall' ? IMAGE_CREDITS.balancedTall : IMAGE_CREDITS.balancedStory;
    return imageQuote(credits * quantity, size, quantity);
  }
  const credits = size.bucket === 'square' ? IMAGE_CREDITS.turboSquare : IMAGE_CREDITS.turboLarge;
  return imageQuote(credits * quantity, size, quantity);
}

function imageQuote(credits: number, size: SnappedSize, quantity: number): Quote {
  return {
    ok: true,
    credits,
    estimatedCost: 0,
    endpoint: null,
    mode: 'ideogram',
    tier: null,
    duration: null,
    resolution: null,
    width: size.width,
    height: size.height,
    quantity,
  };
}

/** Active characters. Free 1, Starter 3, Pro 10. The database trigger uses the same numbers. */
export const CHARACTER_LIMITS: Record<PlanSlug, number> = {
  free: 1,
  starter: 3,
  pro: 10,
};

/** Credits for one character sheet or character still. The database quote uses the same numbers. */
export const CHARACTER_IMAGE_CREDITS: Record<Tier, number> = {
  good: 4,
  better: 6,
  best: 11,
};

export const CHARACTER_SHEET_SIZE = { width: 1280, height: 720 } as const;

export function atCharacterLimit(activeCount: number, plan: PlanSlug): boolean {
  const count = Number.isFinite(activeCount) ? Math.max(0, Math.trunc(activeCount)) : 0;
  return count >= CHARACTER_LIMITS[plan];
}

export function clampCharacterEdge(value: number | undefined, fallback: number): number {
  const raw = Number.isFinite(value) && (value as number) > 0 ? Math.round(value as number) : fallback;
  return Math.min(2048, Math.max(256, raw));
}

export interface CharacterImageRequest {
  plan: PlanSlug;
  tier: Tier;
  /** Reference edit (photo or still). Text sheets use the fixed 16:9 size. */
  references?: boolean;
  width?: number;
  height?: number;
}

/** Browser quote. The endpoint stays on the server. Credits match private.quote_request. */
export function quoteCharacterImage(input: CharacterImageRequest): QuoteResult {
  if (!tiersFor(input.plan).includes(input.tier)) {
    return { ok: false, code: 'not_allowed', message: input.tier === 'best' ? 'Best is available on Pro.' : MESSAGES.tier };
  }
  const references = input.references === true;
  const width = references ? clampCharacterEdge(input.width, 1024) : CHARACTER_SHEET_SIZE.width;
  const height = references ? clampCharacterEdge(input.height, 1024) : CHARACTER_SHEET_SIZE.height;
  return {
    ok: true,
    credits: CHARACTER_IMAGE_CREDITS[input.tier],
    estimatedCost: 0,
    endpoint: null,
    mode: 'character_image',
    tier: input.tier,
    duration: null,
    resolution: null,
    width,
    height,
    quantity: 1,
  };
}

/** The same plan mapping as private.mapped_plan. Inactive or expired rows are Free. */
export function subscriptionPlan(
  row: { plan?: string | null; status?: string | null; current_period_end?: string | null } | null | undefined,
  now = Date.now(),
): PlanSlug {
  if (!row || row.status !== 'active' || !row.current_period_end) return 'free';
  const end = Date.parse(row.current_period_end);
  if (!Number.isFinite(end) || end < now) return 'free';
  return planSlug(row.plan, true);
}

export function quoteCopy(): Quote {
  return {
    ok: true,
    credits: 0,
    estimatedCost: 0,
    endpoint: null,
    mode: 'copy',
    tier: null,
    duration: null,
    resolution: null,
    width: 0,
    height: 0,
    quantity: 1,
  };
}

/** What the screen shows and what the request sends, after plan locks. */
export function legalVideoChoice(plan: PlanSlug, choice: { tier: Tier; resolution: Resolution; duration: number; imageCount: number; videoCount: number }): {
  tier: Tier;
  resolution: Resolution;
  duration: number;
  mode: VideoMode;
} {
  const tier = tiersFor(plan).includes(choice.tier) ? choice.tier : 'good';
  const resolution = resolutionsFor(plan).includes(choice.resolution) ? choice.resolution : '480p';
  const imageCount = choice.videoCount > 0 ? 0 : Math.min(4, Math.max(0, choice.imageCount));
  const videoCount = choice.videoCount > 0 ? 1 : 0;
  const mode = videoCount > 0 ? 'v2v' : imageCount >= 2 ? 'reference' : 'i2v';
  const max = maxVideoSeconds(plan, tier, mode);
  const ceiling = max >= 5 ? max : 5;
  const requested = Number.isFinite(choice.duration) ? Math.round(choice.duration) : 5;
  const duration = Math.min(ceiling, Math.max(5, requested));
  return { tier, resolution, duration, mode };
}
