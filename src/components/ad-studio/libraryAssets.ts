import type { MediaAsset } from '@/hooks/useMediaLibrary';

export type LibraryFilter = 'all' | 'image' | 'video';

export type LibraryEffect =
  | { kind: 'none' }
  | { kind: 'product'; path: string; name: string }
  | { kind: 'start-frame'; url: string; name: string; addFile: boolean }
  | { kind: 'add-image'; url: string; name: string }
  | { kind: 'set-video'; url: string; name: string }
  | { kind: 'reference-video'; url: string; path: string; name: string }
  | { kind: 'character-image'; url: string; path: string; name: string };

export type LibraryUsePlan =
  | { ok: false; title: string; description: string }
  | { ok: true; title: string; description: string; effect: LibraryEffect };

const httpUrl = (url: string) => url.startsWith('http://') || url.startsWith('https://');

export function libraryAssetUrl(asset: Pick<MediaAsset, 'file_url' | 'thumbnail_url'>): string {
  const url = asset.file_url || asset.thumbnail_url || '';
  return httpUrl(url) ? url : '';
}

export function libraryAssetKind(asset: Pick<MediaAsset, 'type'>): 'image' | 'video' | null {
  if (asset.type === 'image' || asset.type === 'video') return asset.type;
  return null;
}

/** Badge text for a video tile. Uses duration metadata when the library stored it. */
export function videoBadgeLabel(asset: MediaAsset): string {
  const tagged = (asset.tags ?? []).find((tag) => /^\d+:\d{2}$/.test(tag));
  if (tagged) return tagged;
  const extra = asset as MediaAsset & { duration?: unknown; duration_seconds?: unknown };
  const raw = extra.duration ?? extra.duration_seconds;
  if (typeof raw === 'string' && /^\d+:\d{2}$/.test(raw)) return raw;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    const whole = Math.round(raw);
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
  }
  return 'Video';
}

function searchText(asset: MediaAsset): string {
  const extra = asset as MediaAsset & { prompt?: unknown; title?: unknown };
  const prompt = typeof extra.prompt === 'string' ? extra.prompt : '';
  const title = typeof extra.title === 'string' ? extra.title : '';
  return [asset.name, title, prompt, asset.folder, asset.mime_type, asset.source, ...(asset.tags ?? [])]
    .filter((part): part is string => typeof part === 'string' && part.length > 0)
    .join(' ')
    .toLowerCase();
}

/** Images and videos only, newest first, then filtered by tab and search. */
export function filterStudioLibrary(assets: MediaAsset[], filter: LibraryFilter, query: string): MediaAsset[] {
  const needle = query.trim().toLowerCase();
  return assets
    .filter((asset) => libraryAssetKind(asset) !== null)
    .filter((asset) => filter === 'all' || asset.type === filter)
    .filter((asset) => !needle || searchText(asset).includes(needle))
    .slice()
    .sort((a, b) => {
      const delta = Date.parse(b.created_at) - Date.parse(a.created_at);
      return Number.isFinite(delta) ? delta : 0;
    });
}

export function studioLibraryCount(assets: MediaAsset[] | undefined): number {
  if (!assets) return 0;
  return assets.filter((asset) => libraryAssetKind(asset) !== null).length;
}

/**
 * How "Use in Studio" should attach one library file.
 * Image mode with a character uses the product photo. Video mode uses a start
 * frame or a source video. The prompt, mode, and character are left alone.
 */
export function planLibraryUse(input: {
  asset: MediaAsset;
  mode: 'image' | 'video';
  characterSelected: boolean;
  hasApprovedFrame: boolean;
  photoCount: number;
  attachedUrls: string[];
  /** Copy motion attaches a library video as the reference clip. */
  copyMotion?: boolean;
}): LibraryUsePlan {
  const url = libraryAssetUrl(input.asset);
  const kind = libraryAssetKind(input.asset);
  const name = input.asset.name || (kind === 'video' ? 'Video' : 'Image');
  if (!kind || !url) {
    return { ok: false, title: 'That file cannot be used here', description: 'It has no preview yet.' };
  }
  if (input.attachedUrls.includes(url)) {
    return { ok: true, title: 'Already attached', description: name, effect: { kind: 'none' } };
  }

  if (input.copyMotion) {
    if (!input.asset.file_path) {
      return { ok: false, title: 'That file cannot be used here', description: 'It has no preview yet.' };
    }
    if (kind === 'video') {
      return {
        ok: true,
        title: 'Added as the reference video',
        description: name,
        effect: { kind: 'reference-video', url, path: input.asset.file_path, name },
      };
    }
    return {
      ok: true,
      title: 'Added as the character image',
      description: name,
      effect: { kind: 'character-image', url, path: input.asset.file_path, name },
    };
  }

  if (input.mode === 'video' && input.characterSelected) {
    if (kind === 'video') {
      return { ok: false, title: 'Choose an image', description: 'Character videos start from a still.' };
    }
    if (!input.hasApprovedFrame) {
      return {
        ok: true,
        title: 'Start frame set',
        description: name,
        effect: { kind: 'start-frame', url, name, addFile: input.photoCount < 4 },
      };
    }
    if (input.photoCount >= 4) {
      return { ok: false, title: 'Up to 4 photos', description: 'Remove one to add another.' };
    }
    return { ok: true, title: 'Reference added', description: name, effect: { kind: 'add-image', url, name } };
  }

  if (input.mode === 'video') {
    if (kind === 'video') {
      return { ok: true, title: 'Added as the start video', description: name, effect: { kind: 'set-video', url, name } };
    }
    if (input.photoCount >= 4) {
      return { ok: false, title: 'Up to 4 photos', description: 'Remove one to add another.' };
    }
    return {
      ok: true,
      title: input.photoCount === 0 ? 'Added as the start frame' : 'Added as a reference',
      description: name,
      effect: { kind: 'add-image', url, name },
    };
  }

  if (kind === 'image' && input.characterSelected && input.asset.file_path) {
    return {
      ok: true,
      title: 'Added as the product photo',
      description: name,
      effect: { kind: 'product', path: input.asset.file_path, name },
    };
  }
  if (kind === 'image') {
    if (input.photoCount >= 4) {
      return { ok: false, title: 'Up to 4 photos', description: 'Remove one to add another.' };
    }
    return { ok: true, title: 'Added as an image reference', description: name, effect: { kind: 'add-image', url, name } };
  }
  return {
    ok: true,
    title: 'Saved for Video',
    description: 'Your prompt is unchanged. Switch to Video to use this clip.',
    effect: { kind: 'set-video', url, name },
  };
}
