// Checks that run before a credit hold. A refusal here never calls the provider.

import { buildPortraitPrompt, buildSheetPrompt, buildStillPrompt } from './characterFal.ts';
import { isUgcLook, type UgcLook } from './characterLooks.ts';
import {
  consentProblem, isCharacterKind, publicFigureFields, storedConsentProblem,
  type CharacterConsent, type CharacterKind,
} from './characterGuard.ts';
import { MESSAGES, quoteCharacterImage, type PlanSlug, type Tier } from './lockedPlan.ts';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface SavedCharacter {
  id: string;
  kind: CharacterKind;
  name: string;
  portraitPath: string;
  referencePaths: string[];
  identityNotes: string | null;
  consent: CharacterConsent | null;
  hiddenAt: string | null;
}

export interface CharacterPlan {
  action: 'create_sheet' | 'generate_still';
  characterId: string;
  tier: Tier;
  references: boolean;
  width: number;
  height: number;
  firstPrompt: string;
  portraitPrompt: string | null;
  look: UgcLook | null;
  imagePaths: string[];
  sourcePaths: string[];
  ledgerRequest: Record<string, unknown>;
}

export type PreflightResult =
  | { ok: true; plan: CharacterPlan }
  | { ok: false; http: number; body: { error: string; code: string; creditsCharged: 0 } };

function fail(http: number, error: string, code: string): PreflightResult {
  return { ok: false, http, body: { error, code, creditsCharged: 0 } };
}

export function ownedMediaPath(userId: string, value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const path = value.trim().replace(/^\/+/, '');
  if (!path.startsWith(`${userId}/`)) return null;
  if (path.includes('..') || path.includes('\\') || path.includes('\0')) return null;
  return path;
}

function text(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, max);
}

function tierOf(value: unknown): Tier {
  const raw = typeof value === 'string' ? value.toLowerCase() : '';
  if (raw === 'better' || raw === 'best' || raw === 'good') return raw;
  return 'good';
}

function numberOf(value: unknown): number | undefined {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && /^[0-9]+$/.test(value) ? Number(value) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function consentOf(value: unknown): CharacterConsent {
  if (!value || typeof value !== 'object') return {};
  const row = value as Record<string, unknown>;
  return {
    confirmed: row.confirmed === true,
    source: typeof row.source === 'string' ? row.source : undefined,
    confirmed_at: typeof row.confirmed_at === 'string' ? row.confirmed_at : undefined,
  };
}

function pathsOf(userId: string, value: unknown): { paths: string[] } | { error: string } {
  if (value == null || value === '') return { paths: [] };
  const list = Array.isArray(value) ? value : [value];
  const paths: string[] = [];
  for (const item of list) {
    if (item == null || item === '') continue;
    const path = ownedMediaPath(userId, item);
    if (!path) return { error: 'Those photos are not in your library.' };
    if (!paths.includes(path)) paths.push(path);
  }
  return { paths: paths.slice(0, 6) };
}

function ledger(
  body: Record<string, unknown>,
  idempotencyKey: string,
  tier: Tier,
  references: boolean,
  width: number,
  height: number,
  prompt: string,
): Record<string, unknown> {
  const scopeKey = text(body.scopeKey, 200);
  return {
    job: 'character_image',
    mode: 'character_image',
    tier,
    imageCount: references ? 1 : 0,
    source: references ? 'edit' : 'text',
    width,
    height,
    quantity: 1,
    idempotencyKey,
    ...(scopeKey ? { scopeKey } : {}),
    prompt,
  };
}

export function characterPreflight(input: {
  userId: string;
  plan: PlanSlug;
  body: Record<string, unknown>;
  character?: SavedCharacter | null;
  characterId?: string;
}): PreflightResult {
  const action = input.body.action;
  if (action !== 'create_sheet' && action !== 'generate_still') {
    return fail(400, 'That choice is not available.', 'invalid');
  }
  const idempotencyKey = text(input.body.idempotencyKey, 200);
  if (!idempotencyKey) return fail(400, MESSAGES.missingKey, 'invalid');
  const tier = tierOf(input.body.tier);
  const lookRaw = input.body.ugc_look ?? input.body.ugcLook ?? null;
  if (lookRaw != null && lookRaw !== '' && !isUgcLook(lookRaw)) {
    return fail(400, 'That look is not available.', 'invalid');
  }
  const look = isUgcLook(lookRaw) ? lookRaw : null;
  const prompt = text(input.body.prompt ?? input.body.product, 2000);
  const notes = text(input.body.identity_notes ?? input.body.identityNotes, 800);
  const name = text(input.body.name, 80);

  if (action === 'generate_still') {
    if (!input.character) return fail(404, 'That character was not found.', 'not_found');
    if (input.character.hiddenAt) return fail(400, 'That character is archived.', 'not_allowed');
    const consentError = storedConsentProblem(input.character.kind, input.character.consent);
    if (consentError) return fail(400, consentError, 'not_allowed');
    if (!prompt) return fail(400, MESSAGES.prompt, 'invalid');
    const figure = publicFigureFields([prompt, notes, input.character.name, input.character.identityNotes]);
    if (figure) return fail(400, figure, 'not_allowed');
    const product = pathsOf(input.userId, input.body.product_image_path ?? input.body.productImagePath);
    if ('error' in product) return fail(400, product.error, 'invalid');
    const portrait = ownedMediaPath(input.userId, input.character.portraitPath);
    if (!portrait) return fail(400, 'Those photos are not in your library.', 'invalid');
    const refs = pathsOf(input.userId, input.character.referencePaths);
    if ('error' in refs) return fail(400, refs.error, 'invalid');
    const imagePaths = [...new Set([portrait, ...refs.paths, ...product.paths])].slice(0, 6);
    const quoted = quoteCharacterImage({
      plan: input.plan,
      tier,
      references: true,
      width: numberOf(input.body.width),
      height: numberOf(input.body.height),
    });
    if (quoted.ok === false) return fail(400, quoted.message, quoted.code);
    const identity = notes || input.character.identityNotes || '';
    return {
      ok: true,
      plan: {
        action,
        characterId: input.character.id,
        tier,
        references: true,
        width: quoted.width,
        height: quoted.height,
        firstPrompt: buildStillPrompt({
          prompt,
          identityNotes: identity,
          look,
          hasProduct: product.paths.length > 0,
        }),
        portraitPrompt: null,
        look,
        imagePaths,
        sourcePaths: [],
        ledgerRequest: ledger(input.body, idempotencyKey, tier, true, quoted.width, quoted.height, prompt),
      },
    };
  }

  const kind = isCharacterKind(input.body.kind) ? input.body.kind : null;
  if (!kind) return fail(400, 'Choose a character type.', 'invalid');
  const uploaded = pathsOf(input.userId, input.body.image_paths ?? input.body.imagePaths);
  if ('error' in uploaded) return fail(400, uploaded.error, 'invalid');
  const references = uploaded.paths.length > 0;
  if (!references && !prompt) return fail(400, MESSAGES.prompt, 'invalid');
  const figure = publicFigureFields([prompt, notes, name]);
  if (figure) return fail(400, figure, 'not_allowed');
  const consentError = consentProblem({ kind, uploaded: references, consent: consentOf(input.body.consent) });
  if (consentError) return fail(400, consentError, 'not_allowed');
  const quoted = quoteCharacterImage({ plan: input.plan, tier, references: false });
  if (quoted.ok === false) return fail(400, quoted.message, quoted.code);
  const characterId = typeof input.characterId === 'string' && UUID_RE.test(input.characterId)
    ? input.characterId
    : typeof input.body.character_id === 'string' && UUID_RE.test(input.body.character_id)
      ? input.body.character_id
      : '';
  if (!characterId) return fail(400, 'That choice is not available.', 'invalid');
  return {
    ok: true,
    plan: {
      action,
      characterId,
      tier,
      references,
      width: quoted.width,
      height: quoted.height,
      firstPrompt: buildSheetPrompt({ prompt, identityNotes: notes, kind }),
      portraitPrompt: buildPortraitPrompt({ identityNotes: notes }),
      look: null,
      imagePaths: uploaded.paths,
      sourcePaths: uploaded.paths,
      ledgerRequest: ledger(input.body, idempotencyKey, tier, references, quoted.width, quoted.height, prompt || name),
    },
  };
}
