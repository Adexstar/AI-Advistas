/** Opens Create in the visual editor with AI Studio and this character selected. */
export function characterPhotoUrl(characterId: string): string {
  const params = new URLSearchParams({
    preset: 'instagramSquare',
    studio: '1',
    character: characterId,
  });
  return `/visual-editor?${params.toString()}`;
}

/** Opens the Ad Studio create page with this character selected. */
export function characterCreateUrl(characterId: string): string {
  const params = new URLSearchParams({ create: '1', character: characterId });
  return `/ad-studio?${params.toString()}`;
}
