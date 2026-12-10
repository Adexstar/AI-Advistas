/** Opens Create in the visual editor with AI Studio and this character selected. */
export function characterPhotoUrl(characterId: string): string {
  const params = new URLSearchParams({
    preset: 'instagramSquare',
    studio: '1',
    character: characterId,
  });
  return `/visual-editor?${params.toString()}`;
}

/** Opens AI Studio in Video mode with this character selected. */
export function characterVideoUrl(characterId: string): string {
  const params = new URLSearchParams({
    preset: 'instagramSquare',
    studio: '1',
    mode: 'video',
    character: characterId,
  });
  return `/visual-editor?${params.toString()}`;
}

/** Opens Create in Video → Talking with this character selected. */
export function characterTalkingUrl(characterId: string): string {
  const params = new URLSearchParams({
    create: '1',
    mode: 'video',
    talking: '1',
    character: characterId,
  });
  return `/ad-studio?${params.toString()}`;
}

/** Opens Create in Video → Copy motion with this character selected. */
export function characterMotionUrl(characterId: string): string {
  const params = new URLSearchParams({
    create: '1',
    mode: 'video',
    motion: '1',
    character: characterId,
  });
  return `/ad-studio?${params.toString()}`;
}

/** Opens the Ad Studio create page in Video mode with this character selected. */
export function characterVideoCreateUrl(characterId: string): string {
  const params = new URLSearchParams({ create: '1', mode: 'video', character: characterId });
  return `/ad-studio?${params.toString()}`;
}

/** Opens the Ad Studio create page with this character selected. */
export function characterCreateUrl(characterId: string): string {
  const params = new URLSearchParams({ create: '1', character: characterId });
  return `/ad-studio?${params.toString()}`;
}
