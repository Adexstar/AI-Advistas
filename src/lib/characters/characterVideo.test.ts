import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildDirectorPrompt } from '../../../supabase/functions/_shared/directorPrompt.ts';
import { ENDPOINTS } from '../../../supabase/functions/_shared/falEndpoints.ts';
import { falVideoBody } from '../../../supabase/functions/_shared/falRequest.ts';
import { acceptActiveCharacter, characterElements, prepareCharacterVideo, withIdentityNotes, CHARACTER_REFERENCE_LIMIT } from '../../../supabase/functions/_shared/characterVideo.ts';
import { PUBLIC_FIGURE_MESSAGE } from '../../../supabase/functions/_shared/characterGuard.ts';
import { quoteVideo } from '../../../supabase/functions/_shared/lockedPlan.ts';
import { characterVideoCreateUrl, characterVideoUrl } from './routes';
import { actionCreditsLabel, characterClipHold, framesForVideo, previewCreditsLabel, withCharacterId } from './videoFlow';

const USER = 'user-1';
const CHARACTER_ID = '11111111-1111-4111-8111-111111111111';
const START = 'https://cdn.example/frame.jpg';
const PORTRAIT = 'https://cdn.example/portrait.jpg';
const ANGLES = ['https://cdn.example/side.jpg', 'https://cdn.example/back.jpg', 'https://cdn.example/three.jpg', 'https://cdn.example/extra.jpg'];

function quote(tier: 'good' | 'better' | 'best', imageCount: number) {
  const quoted = quoteVideo({
    plan: tier === 'good' ? 'free' : 'pro',
    tier,
    resolution: '480p',
    duration: 5,
    imageCount,
    videoCount: 0,
    referenceVideoCount: 0,
  });
  if (!quoted.ok) throw new Error('quote');
  quoted.endpoint = tier === 'best'
    ? (imageCount >= 2 ? ENDPOINTS.reference.best : ENDPOINTS.i2v.best)
    : ENDPOINTS.i2v[tier];
  return quoted;
}

function row(over: Partial<Parameters<typeof acceptActiveCharacter>[1]> = {}) {
  return {
    id: CHARACTER_ID,
    user_id: USER,
    kind: 'person',
    name: 'Mira Sol',
    portrait_path: `${USER}/characters/${CHARACTER_ID}/portrait.png`,
    reference_paths: [`${USER}/characters/${CHARACTER_ID}/side.png`, 'user-2/back.png'],
    identity_notes: 'short dark hair, warm brown eyes',
    consent: { confirmed: true, source: 'generated' },
    hidden_at: null,
    ...over,
  };
}

describe('character video route', () => {
  it('attaches elements on Best image and reference routes and leaves every other route unchanged', () => {
    const best = quote('best', 1);
    const reference = quote('best', 2);
    const good = quote('good', 1);
    const plain = falVideoBody(best, { prompt: 'A shoe turns.', images: [START] });
    expect(plain).not.toHaveProperty('elements');
    expect(plain.prompt).toBe('A shoe turns.');
    expect(plain).toMatchObject({ start_image_url: START, generate_audio: false });

    const kling = falVideoBody(best, {
      prompt: 'A shoe turns.',
      images: [START],
      elements: [{ frontalImageUrl: PORTRAIT, referenceImageUrls: ANGLES }],
    });
    expect(kling.prompt).toBe('The character is @Element1.\nA shoe turns.');
    expect(kling.start_image_url).toBe(START);
    expect(kling.elements).toEqual([{
      frontal_image_url: PORTRAIT,
      reference_image_urls: ANGLES.slice(0, CHARACTER_REFERENCE_LIMIT),
    }]);
    expect(kling).not.toHaveProperty('image_urls');

    const noted = 'Identity notes: short dark hair.\nCategory: generic. Duration 5s. Frame 9:16.';
    const again = falVideoBody(best, {
      prompt: noted,
      images: [START, 'https://cdn.example/end.jpg'],
      elements: [{ frontalImageUrl: PORTRAIT, referenceImageUrls: [PORTRAIT, ANGLES[0]] }],
    });
    expect(String(again.prompt).startsWith('The character is @Element1.\nIdentity notes:')).toBe(true);
    expect(again.prompt).toContain('Category: generic.');
    expect(again.end_image_url).toBe('https://cdn.example/end.jpg');
    expect((again.elements as Array<{ reference_image_urls: string[] }>)[0].reference_image_urls).toEqual([ANGLES[0]]);

    const refs = falVideoBody(reference, {
      prompt: '@Element1 walks in.\nImage 1 and Image 2.',
      images: [START, 'https://cdn.example/b.jpg'],
      elements: [{ frontalImageUrl: PORTRAIT, referenceImageUrls: [ANGLES[0]] }],
    });
    expect(refs.prompt).toBe('@Element1 walks in.\nImage 1 and Image 2.');
    expect(refs.image_urls).toEqual([START, 'https://cdn.example/b.jpg']);
    expect(refs.elements).toEqual([{ frontal_image_url: PORTRAIT, reference_image_urls: [ANGLES[0]] }]);
    expect(refs.generate_audio).toBe(false);

    const turbo = falVideoBody(good, {
      prompt: 'A shoe turns.',
      images: [START],
      elements: [{ frontalImageUrl: PORTRAIT, referenceImageUrls: [ANGLES[0]] }],
    });
    expect(turbo).not.toHaveProperty('elements');
    expect(String(turbo.prompt).startsWith('A shoe turns.')).toBe(true);
    expect(turbo.prompt).toContain('No warping, melting');
    expect(turbo).not.toHaveProperty('generate_audio');
    expect(JSON.stringify(turbo)).not.toContain('@Element1');
    expect(JSON.stringify(turbo)).not.toContain(PORTRAIT);
    expect(falVideoBody(good, { prompt: 'A shoe turns.', images: [START] })).toMatchObject({
      image_url: START,
      resolution: '480P',
      prompt_expansion_mode: 'disabled',
    });
  });

  it('checks ownership, prepends identity notes, and keeps a director brief intact', async () => {
    expect(acceptActiveCharacter(USER, null).ok).toBe(false);
    expect(acceptActiveCharacter(USER, row({ user_id: 'user-2' })).ok).toBe(false);
    expect(acceptActiveCharacter(USER, row({ hidden_at: '2026-12-01T00:00:00Z' })).ok).toBe(false);
    const owned = acceptActiveCharacter(USER, row());
    expect(owned.ok).toBe(true);
    if (owned.ok) {
      expect(owned.character.portraitPath).toBe(`${USER}/characters/${CHARACTER_ID}/portrait.png`);
      expect(owned.character.referencePaths).toEqual([`${USER}/characters/${CHARACTER_ID}/side.png`]);
    }
    const unowned = acceptActiveCharacter(USER, row({ portrait_path: 'user-2/portrait.png' }));
    expect(unowned.ok).toBe(false);
    if (unowned.ok === false) expect(unowned.body.error).toBe('Those photos are not in your library.');

    const director = buildDirectorPrompt({ mode: 'video', category: 'generic', prompt: 'the bottle on the table', duration: 5, aspect: '9:16' });
    const prepared = await prepareCharacterVideo({
      userId: USER,
      characterId: CHARACTER_ID,
      prompt: director,
      load: async () => row(),
      sign: async (path) => `https://signed.example/${encodeURIComponent(path)}`,
    });
    expect(prepared.ok).toBe(true);
    if (prepared.ok) {
      expect(prepared.prompt.startsWith('Identity notes: short dark hair, warm brown eyes.\n')).toBe(true);
      expect(prepared.prompt).toContain('Category: generic. Duration 5s. Frame 9:16.');
      expect(prepared.prompt).toContain('Shots:');
      expect(prepared.prompt).toContain(director);
      expect(prepared.elements).toEqual([{
        frontalImageUrl: `https://signed.example/${encodeURIComponent(`${USER}/characters/${CHARACTER_ID}/portrait.png`)}`,
        referenceImageUrls: [`https://signed.example/${encodeURIComponent(`${USER}/characters/${CHARACTER_ID}/side.png`)}`],
      }]);
      expect(prepared.prompt).not.toContain('@Element1');
    }

    const named = await prepareCharacterVideo({
      userId: USER,
      characterId: CHARACTER_ID,
      prompt: 'Make it look like Taylor Swift',
      load: async () => row({ identity_notes: null }),
      sign: async () => PORTRAIT,
    });
    expect(named.ok).toBe(false);
    if (named.ok === false) expect(named.body.error).toBe(PUBLIC_FIGURE_MESSAGE);

    const missing = await prepareCharacterVideo({
      userId: USER,
      characterId: CHARACTER_ID,
      prompt: 'A slow turn',
      load: async () => null,
      sign: async () => PORTRAIT,
    });
    expect(missing.ok).toBe(false);
    if (missing.ok === false) expect(missing.http).toBe(404);

    const skippedAngle = await prepareCharacterVideo({
      userId: USER,
      characterId: CHARACTER_ID,
      prompt: 'A slow turn',
      load: async () => row({ identity_notes: '   ' }),
      sign: async (path) => {
        if (path.endsWith('side.png')) throw new Error('missing');
        return PORTRAIT;
      },
    });
    expect(skippedAngle.ok).toBe(true);
    if (skippedAngle.ok) {
      expect(skippedAngle.prompt).toBe('A slow turn');
      expect(skippedAngle.elements[0].referenceImageUrls).toEqual([]);
    }
    expect(withIdentityNotes('A slow turn', '')).toBe('A slow turn');
    expect(characterElements('not-a-url', [ANGLES[0]])).toEqual([]);

    const charge = readFileSync('supabase/functions/_shared/charge.ts', 'utf8');
    expect(charge).toContain('.eq("user_id", userId)');
    expect(charge).toContain('.is("hidden_at", null)');
    expect(charge).toContain('createSignedUrl(owned, 60 * 60)');
    expect(charge).not.toMatch(/characterId,/);
  });
});

describe('character video client', () => {
  it('opens video mode with the character and prices the still separately from the clip', () => {
    expect(characterVideoUrl(CHARACTER_ID)).toBe(`/visual-editor?preset=instagramSquare&studio=1&mode=video&character=${CHARACTER_ID}`);
    expect(characterVideoCreateUrl(CHARACTER_ID)).toBe(`/ad-studio?create=1&mode=video&character=${CHARACTER_ID}`);
    expect(actionCreditsLabel('Generate', 20)).toBe('Generate · 20 credits');
    expect(actionCreditsLabel('Generate preview', 4)).toBe('Generate preview · 4 credits');
    expect(previewCreditsLabel(11)).toBe('Preview still uses 11 credits.');
    expect(framesForVideo(START, [START, 'blob:local', ANGLES[0]])).toEqual([START, ANGLES[0]]);
    expect(characterClipHold(null, []).imageCount).toBe(1);
    expect(characterClipHold(START, [ANGLES[0]]).imageCount).toBe(2);
    expect(withCharacterId({ prompt: 'Turn' }, '')).toEqual({ prompt: 'Turn' });
    expect(withCharacterId({ prompt: 'Turn' }, CHARACTER_ID)).toEqual({ prompt: 'Turn', characterId: CHARACTER_ID });
    const ui = readFileSync('src/components/characters/CharacterVideoSteps.tsx', 'utf8');
    expect(ui).not.toMatch(/kling|fal-ai|minimax|veo|endpoint/i);
  });
});
