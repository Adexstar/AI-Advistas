// Character identity for an existing video job. The quote and the route stay
// the ones generate-ad-video already chose. This only checks ownership,
// prepends identity notes, and signs the portrait plus a few angle photos.

import { publicFigureFields, storedConsentProblem, type CharacterConsent, type CharacterKind } from './characterGuard.ts';
import { ownedMediaPath, type SavedCharacter } from './characterPreflight.ts';

/** Angle photos attached beside the clean front portrait. */
export const CHARACTER_REFERENCE_LIMIT = 3;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface CharacterElementInput {
  frontalImageUrl: string;
  referenceImageUrls: string[];
}

export interface CharacterRow {
  id: string;
  user_id: string;
  kind: string;
  name: string;
  portrait_path: string;
  reference_paths: string[] | null;
  identity_notes: string | null;
  consent: CharacterConsent | null;
  hidden_at: string | null;
}

export type CharacterRefusal = { ok: false; http: number; body: { error: string; code: string; creditsCharged: 0 } };

function fail(http: number, error: string, code: string): CharacterRefusal {
  return { ok: false, http, body: { error, code, creditsCharged: 0 } };
}

export function characterIdOf(body: Record<string, unknown>): string {
  const raw = typeof body.characterId === 'string'
    ? body.characterId
    : typeof body.character_id === 'string'
      ? body.character_id
      : '';
  const id = raw.trim();
  return UUID_RE.test(id) ? id : '';
}

/** One identity line in front of the existing prompt, including a director brief. */
export function withIdentityNotes(prompt: string, notes: string | null | undefined): string {
  const identity = (notes ?? '').replace(/\s+/g, ' ').trim();
  const body = prompt.trim();
  if (!identity) return body;
  const line = `Identity notes: ${identity}.`;
  if (!body || body === line || body.startsWith(`${line}\n`)) return body || line;
  return `${line}\n${body}`;
}

/**
 * A row is usable only when it belongs to this user and is not archived.
 * A missing row, another user's row, and a hidden row all look the same.
 */
export function acceptActiveCharacter(userId: string, row: CharacterRow | null): { ok: true; character: SavedCharacter } | CharacterRefusal {
  if (!row || row.user_id !== userId || row.hidden_at) {
    return fail(404, 'That character was not found.', 'not_found');
  }
  const kind: CharacterKind = row.kind === 'mascot' || row.kind === 'product' ? row.kind : 'person';
  const consentError = storedConsentProblem(kind, row.consent);
  if (consentError) return fail(400, consentError, 'not_allowed');
  const portrait = ownedMediaPath(userId, row.portrait_path);
  if (!portrait) return fail(400, 'Those photos are not in your library.', 'invalid');
  const figure = publicFigureFields([row.name, row.identity_notes]);
  if (figure) return fail(400, figure, 'not_allowed');
  const referencePaths = [...new Set((row.reference_paths ?? [])
    .map((path) => ownedMediaPath(userId, path))
    .filter((path): path is string => !!path && path !== portrait))].slice(0, CHARACTER_REFERENCE_LIMIT);
  return {
    ok: true,
    character: {
      id: row.id,
      kind,
      name: typeof row.name === 'string' ? row.name : '',
      portraitPath: portrait,
      referencePaths,
      identityNotes: typeof row.identity_notes === 'string' ? row.identity_notes : null,
      consent: row.consent,
      hiddenAt: null,
    },
  };
}

export function characterElements(portraitUrl: string, referenceUrls: string[]): CharacterElementInput[] {
  if (!portraitUrl.startsWith('http')) return [];
  const referenceImageUrls = [...new Set(referenceUrls.filter((url) => url.startsWith('http') && url !== portraitUrl))].slice(0, CHARACTER_REFERENCE_LIMIT);
  return [{ frontalImageUrl: portraitUrl, referenceImageUrls }];
}

export async function prepareCharacterVideo(input: {
  userId: string;
  characterId: string;
  prompt: string;
  load: (userId: string, characterId: string) => Promise<CharacterRow | null>;
  sign: (path: string) => Promise<string>;
}): Promise<{ ok: true; prompt: string; elements: CharacterElementInput[] } | CharacterRefusal> {
  if (!UUID_RE.test(input.characterId)) return fail(404, 'That character was not found.', 'not_found');
  const accepted = acceptActiveCharacter(input.userId, await input.load(input.userId, input.characterId));
  if (accepted.ok === false) return accepted;
  const figure = publicFigureFields([input.prompt, accepted.character.name, accepted.character.identityNotes]);
  if (figure) return fail(400, figure, 'not_allowed');
  let portraitUrl = '';
  try {
    portraitUrl = await input.sign(accepted.character.portraitPath);
  } catch {
    return fail(400, 'Those photos are not in your library.', 'invalid');
  }
  if (!portraitUrl.startsWith('http')) return fail(400, 'Those photos are not in your library.', 'invalid');
  const referenceUrls: string[] = [];
  for (const path of accepted.character.referencePaths) {
    try {
      const url = await input.sign(path);
      if (url.startsWith('http')) referenceUrls.push(url);
    } catch {
      // One missing angle does not block the approved start frame.
    }
  }
  return {
    ok: true,
    prompt: withIdentityNotes(input.prompt, accepted.character.identityNotes),
    elements: characterElements(portraitUrl, referenceUrls),
  };
}
