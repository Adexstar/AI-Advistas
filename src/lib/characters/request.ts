import type { UgcLook } from './looks';
import type { Tier } from '@/services/billing/lockedPlan';

/** Body for a character still. It carries no model id and no provider field. */
export function characterStillRequest(input: {
  characterId: string;
  prompt: string;
  tier: Tier;
  width: number;
  height: number;
  productImagePath?: string | null;
  ugcLook?: UgcLook | null;
}): Record<string, unknown> {
  const body: Record<string, unknown> = {
    action: 'generate_still',
    character_id: input.characterId,
    prompt: input.prompt.trim(),
    tier: input.tier,
    width: input.width,
    height: input.height,
  };
  if (input.productImagePath) body.product_image_path = input.productImagePath;
  if (input.ugcLook) body.ugc_look = input.ugcLook;
  return body;
}

export function characterSheetRequest(input: {
  characterId: string;
  name: string;
  kind: string;
  prompt: string;
  tier: Tier;
  identityNotes: string;
  imagePaths: string[];
  consent: Record<string, unknown>;
}): Record<string, unknown> {
  return {
    action: 'create_sheet',
    character_id: input.characterId,
    name: input.name.trim(),
    kind: input.kind,
    prompt: input.prompt.trim(),
    tier: input.tier,
    identity_notes: input.identityNotes.trim(),
    image_paths: input.imagePaths,
    consent: input.consent,
  };
}

/** Prefer the saved preview. Fall back to the provider image only for this session. */
export function characterPreviewUrls(data: Record<string, unknown> | null | undefined): string[] {
  if (!data) return [];
  const previews = data.previews && typeof data.previews === 'object' ? data.previews as Record<string, unknown> : {};
  const still = typeof previews.still === 'string' ? previews.still : '';
  if (still) return [still];
  const images = Array.isArray(data.images) ? data.images.filter((item): item is string => typeof item === 'string' && item.length > 0) : [];
  if (images.length) return images;
  return typeof data.imageUrl === 'string' && data.imageUrl ? [data.imageUrl] : [];
}
