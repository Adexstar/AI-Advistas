// Request bodies for character sheets and reference edits.
// The caller passes the endpoint. This file does not choose a price.

import { UGC_LOOK_DIRECTION, type UgcLook } from './characterLooks.ts';

const SHEET_BRIEF = 'Studio character sheet, 16:9, neutral grey backdrop. Show a front full-body view, a side full-body view, a back full-body view, and face close-ups. Even soft lighting, no vignette, no faded edges, no text, no watermark.';

const PORTRAIT_BRIEF = 'Clean head-and-shoulders front portrait of the same character as the reference. Flat neutral grey backdrop, even lighting, sharp edges, no vignette, no fade, no text, no watermark.';

export function kindLine(kind: string): string {
  if (kind === 'mascot') return 'The character is an original mascot.';
  if (kind === 'product') return 'The character is a product hero.';
  return 'The character is a fictional person.';
}

export function buildSheetPrompt(input: { prompt: string; identityNotes: string; kind: string }): string {
  const notes = input.identityNotes.trim();
  const prompt = input.prompt.trim();
  return [
    SHEET_BRIEF,
    kindLine(input.kind),
    notes ? `Identity notes: ${notes}.` : '',
    prompt || 'Create a consistent original character from the reference photos.',
  ].filter(Boolean).join(' ');
}

export function buildPortraitPrompt(input: { identityNotes: string }): string {
  const notes = input.identityNotes.trim();
  return [PORTRAIT_BRIEF, notes ? `Identity notes: ${notes}.` : ''].filter(Boolean).join(' ');
}

export function buildStillPrompt(input: {
  prompt: string;
  identityNotes: string;
  look?: UgcLook | null;
  hasProduct: boolean;
}): string {
  const notes = input.identityNotes.trim();
  return [
    input.look ? UGC_LOOK_DIRECTION[input.look] : '',
    'Keep the character\'s face, hair, and identity consistent with the reference photos.',
    input.hasProduct ? 'Include the product from the product photo in the character\'s hand or scene. Keep the product recognizable and do not redesign the packaging.' : '',
    notes ? `Identity notes: ${notes}.` : '',
    input.prompt.trim(),
  ].filter(Boolean).join(' ');
}

export function aspectLabel(width: number, height: number): string {
  const ratio = height > 0 ? width / height : 1;
  if (ratio > 1.5) return '16:9';
  if (ratio > 1.15) return '4:3';
  if (ratio < 0.65) return '9:16';
  if (ratio < 0.9) return '3:4';
  return '1:1';
}

function httpUrls(urls: string[]): string[] {
  return [...new Set(urls.filter((url) => url.startsWith('http://') || url.startsWith('https://')))].slice(0, 6);
}

/** Text-to-character-sheet body. 1K, 16:9, neutral studio sheet. */
export function falCharacterSheetBody(prompt: string): Record<string, unknown> {
  const text = prompt.trim();
  if (!text) throw new Error('A prompt is required.');
  return {
    prompt: text,
    num_images: 1,
    aspect_ratio: '16:9',
    resolution: '1K',
    output_format: 'png',
  };
}

/**
 * Edit-model body. image_urls are the character portrait or sheet, extra
 * angles, and an optional product photo. A UGC look is prepended to the prompt.
 */
export function falCharacterEditBody(input: {
  endpoint: string;
  prompt: string;
  imageUrls: string[];
  look?: UgcLook | null;
  width?: number;
  height?: number;
  numImages?: number;
}): Record<string, unknown> {
  if (!input.endpoint) throw new Error('No generation route for this choice.');
  const imageUrls = httpUrls(input.imageUrls);
  if (imageUrls.length === 0) throw new Error('Add a character photo first.');
  const direction = input.look ? UGC_LOOK_DIRECTION[input.look] : '';
  const prompt = [direction, input.prompt.trim()].filter(Boolean).join(' ');
  if (!prompt) throw new Error('A prompt is required.');
  const width = Number.isFinite(input.width) && (input.width as number) > 0 ? Math.round(input.width as number) : 1024;
  const height = Number.isFinite(input.height) && (input.height as number) > 0 ? Math.round(input.height as number) : 1024;
  const numImages = Math.min(4, Math.max(1, Math.round(input.numImages ?? 1) || 1));
  if (input.endpoint.includes('nano-banana')) {
    return {
      prompt,
      image_urls: imageUrls,
      num_images: numImages,
      aspect_ratio: aspectLabel(width, height),
      resolution: '1K',
      output_format: 'png',
    };
  }
  if (input.endpoint.includes('seedream')) {
    return {
      prompt,
      image_urls: imageUrls,
      num_images: numImages,
      image_size: { width, height },
    };
  }
  return {
    prompt,
    image_urls: imageUrls,
    num_images: numImages,
    image_size: { width, height },
    enable_safety_checker: true,
    output_format: 'png',
  };
}

export function characterAssetPath(userId: string, characterId: string, role: 'sheet' | 'portrait', extension: string): string {
  const ext = extension.toLowerCase().replace(/[^a-z0-9]/g, '') || 'png';
  return `${userId}/characters/${characterId}/${role}.${ext}`;
}
