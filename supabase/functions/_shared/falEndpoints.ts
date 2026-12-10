// Server-side route table. The browser quote does not include these ids.

import type { Resolution, Tier, VideoMode } from './lockedPlan.ts';

export const ENDPOINTS: Record<VideoMode, Record<Tier, string>> = {
  i2v: {
    good: 'minimax/h3-max-turbo/image-to-video',
    better: 'minimax/h3-max/image-to-video',
    best: 'fal-ai/kling-video/v3/pro/image-to-video',
  },
  v2v: {
    good: 'xai/grok-imagine-video/edit-video',
    better: 'fal-ai/kling-video/o3/standard/video-to-video/edit',
    best: 'fal-ai/kling-video/o3/pro/video-to-video/edit',
  },
  reference: {
    good: 'minimax/h3-max-turbo/reference-to-video',
    better: 'alibaba/wan-3.0/reference-to-video',
    best: 'fal-ai/kling-video/o3/pro/reference-to-video',
  },
  motion: {
    good: '',
    better: 'fal-ai/kling-video/v2.6/standard/motion-control',
    best: 'fal-ai/kling-video/v3/pro/motion-control',
  },
  talking: {
    good: '',
    better: 'fal-ai/kling-video/ai-avatar/v2/standard',
    best: 'fal-ai/kling-video/ai-avatar/v2/pro',
  },
};

/** Stock speech for Talking. The browser sends a friendly voice id, never this route. */
export const STOCK_TTS_ENDPOINT = 'fal-ai/kokoro/american-english';

/** List cost in USD per second. Stored by the migration, not shipped to the browser. */
export const VIDEO_COST: Record<VideoMode, Record<Tier, Record<Resolution, number>>> = {
  i2v: {
    good: { '480p': 0.025, '720p': 0.04 },
    better: { '480p': 0.05, '720p': 0.08 },
    best: { '480p': 0.168, '720p': 0.168 },
  },
  v2v: {
    good: { '480p': 0.06, '720p': 0.08 },
    better: { '480p': 0.126, '720p': 0.126 },
    best: { '480p': 0.168, '720p': 0.168 },
  },
  reference: {
    good: { '480p': 0.05, '720p': 0.08 },
    better: { '480p': 0.05, '720p': 0.1 },
    best: { '480p': 0.14, '720p': 0.14 },
  },
  motion: {
    good: { '480p': 0, '720p': 0 },
    better: { '480p': 0, '720p': 0 },
    best: { '480p': 0, '720p': 0 },
  },
  talking: {
    good: { '480p': 0, '720p': 0 },
    better: { '480p': 0, '720p': 0 },
    best: { '480p': 0, '720p': 0 },
  },
};

/** Text-to-character-sheet. Swap the id here and in credit_config together. */
export const CHARACTER_SHEET_ENDPOINT = 'fal-ai/nano-banana-2';

/** Multi-reference edits: character stills, photo-to-sheet, and the clean portrait. */
export const CHARACTER_EDIT_ENDPOINTS: Record<Tier, string> = {
  good: 'fal-ai/flux-2/edit',
  better: 'fal-ai/bytedance/seedream/v4.5/edit',
  best: 'fal-ai/nano-banana-2/edit',
};

export const FLUX_ENDPOINT = 'fal-ai/flux/schnell';
/** Live Ideogram V4 id. The plan text said fal-ai/ideogram/v4; fal's page is ideogram/v4. */
export const IDEOGRAM_ENDPOINT = 'ideogram/v4';
