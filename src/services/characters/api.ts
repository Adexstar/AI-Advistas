import { supabase } from '@/integrations/supabase/client';
import type { Json } from '@/integrations/supabase/types';
import { CONSENT_MESSAGE, type CharacterConsent, type CharacterKind } from '@/lib/characters/guard';
import { signedMediaUrl } from '@/lib/mediaUrl';

export interface CharacterRecord {
  id: string;
  name: string;
  brandLabel: string | null;
  kind: CharacterKind;
  portraitPath: string;
  portraitUrl: string | null;
  referencePaths: string[];
  identityNotes: string | null;
  consent: CharacterConsent;
  createdAt: string;
}

type CharacterRow = {
  id: string;
  name: string;
  brand_label: string | null;
  kind: string;
  portrait_path: string;
  reference_paths: string[] | null;
  identity_notes: string | null;
  consent: CharacterConsent | null;
  created_at: string;
};

function kindOf(value: string): CharacterKind {
  if (value === 'mascot' || value === 'product') return value;
  return 'person';
}

export function friendlyCharacterError(error: { message?: string; code?: string } | null | undefined, fallback: string): string {
  const message = error?.message ?? '';
  const code = error?.code ?? '';
  if (code === '42P01' || code === 'PGRST205' || /schema cache|does not exist|could not find the table/i.test(message)) {
    return fallback;
  }
  if (/active characters/i.test(message)) {
    const match = message.match(/This plan includes \d+ active characters\./);
    return match ? match[0] : 'This plan has no room for another character. Archive one to add another.';
  }
  if (/agreed to appear/i.test(message)) return CONSENT_MESSAGE;
  if (/stay in your library/i.test(message)) return 'Character photos must stay in your library.';
  if (/reassign/i.test(message)) return 'You cannot reassign a character.';
  return fallback;
}

function mapRow(row: CharacterRow, portraitUrl: string | null): CharacterRecord {
  return {
    id: row.id,
    name: row.name,
    brandLabel: row.brand_label,
    kind: kindOf(row.kind),
    portraitPath: row.portrait_path,
    portraitUrl,
    referencePaths: row.reference_paths ?? [],
    identityNotes: row.identity_notes,
    consent: row.consent ?? {},
    createdAt: row.created_at,
  };
}

export async function listCharacters(): Promise<CharacterRecord[]> {
  const { data, error } = await supabase
    .from('characters')
    .select('id, name, brand_label, kind, portrait_path, reference_paths, identity_notes, consent, created_at')
    .is('hidden_at', null)
    .order('created_at', { ascending: false });
  if (error) throw new Error(friendlyCharacterError(error, "Couldn't load characters."));
  const rows = (data ?? []) as CharacterRow[];
  return Promise.all(rows.map(async (row) => {
    const portraitUrl = await signedMediaUrl(row.portrait_path).catch(() => null);
    return mapRow(row, portraitUrl);
  }));
}

export async function saveCharacter(input: {
  id: string;
  name: string;
  brandLabel: string;
  kind: CharacterKind;
  portraitPath: string;
  referencePaths: string[];
  identityNotes: string;
  consent: CharacterConsent;
}): Promise<void> {
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) throw new Error('Sign in to save a character.');
  const { error } = await supabase.from('characters').insert({
    id: input.id,
    user_id: userData.user.id,
    name: input.name.trim(),
    brand_label: input.brandLabel.trim() || null,
    kind: input.kind,
    portrait_path: input.portraitPath,
    reference_paths: input.referencePaths,
    identity_notes: input.identityNotes.trim() || null,
    voice_id: null,
    consent: input.consent as Json,
  });
  if (error) throw new Error(friendlyCharacterError(error, "Couldn't save this character."));
}

export async function archiveCharacter(id: string): Promise<void> {
  const { error } = await supabase.from('characters').update({ hidden_at: new Date().toISOString() }).eq('id', id);
  if (error) throw new Error(friendlyCharacterError(error, "Couldn't archive this character."));
}

/** Removes generated sheet and portrait files. Library photos the person uploaded stay. */
export async function removeCharacterFiles(paths: string[]): Promise<void> {
  const owned = paths.filter((path) => path.includes('/characters/'));
  if (!owned.length) return;
  await supabase.storage.from('media-library').remove(owned);
}
