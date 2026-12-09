import { useEffect, useState } from 'react';
import { signedMediaUrl } from '@/lib/mediaUrl';

export interface CharacterFrame {
  id: string;
  label: string;
  url: string;
}

interface FrameCharacter {
  id: string;
  portraitUrl?: string | null;
  referencePaths?: string[] | null;
}

/** Saved portrait, then up to three signed angle stills from the character's library. */
export function useCharacterFrames(character: FrameCharacter | null): CharacterFrame[] {
  const portraitUrl = character?.portraitUrl ?? '';
  const paths = (character?.referencePaths ?? []).filter((path) => typeof path === 'string' && path.length > 0).slice(0, 3);
  const pathKey = paths.join('|');
  const [frames, setFrames] = useState<CharacterFrame[]>([]);

  useEffect(() => {
    if (!character) {
      setFrames([]);
      return;
    }
    let cancel = false;
    const portrait = portraitUrl
      ? [{ id: `${character.id}:portrait`, label: 'Saved portrait', url: portraitUrl }]
      : [];
    setFrames(portrait);
    if (!paths.length) return () => { cancel = true; };
    void (async () => {
      const stills: CharacterFrame[] = [];
      for (const [index, path] of paths.entries()) {
        try {
          const url = await signedMediaUrl(path);
          if (url.startsWith('http')) stills.push({ id: path, label: `Saved still ${index + 1}`, url });
        } catch {
          // A missing angle is skipped. The portrait and a new preview still remain.
        }
      }
      if (!cancel) setFrames([...portrait, ...stills]);
    })();
    return () => { cancel = true; };
    // pathKey captures the path list. `paths` is a new array each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [character?.id, portraitUrl, pathKey]);

  return frames;
}
