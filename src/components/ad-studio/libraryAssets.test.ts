import { describe, expect, it } from 'vitest';
import type { MediaAsset } from '@/hooks/useMediaLibrary';
import { filterStudioLibrary, planLibraryUse, studioLibraryCount, videoBadgeLabel } from './libraryAssets';

function asset(overrides: Partial<MediaAsset>): MediaAsset {
  return {
    id: 'asset-1',
    user_id: 'user-1',
    name: 'file.png',
    type: 'image',
    file_path: 'user-1/file.png',
    file_url: 'https://cdn.example/file.png',
    thumbnail_url: null,
    file_size: 10,
    mime_type: 'image/png',
    folder: null,
    tags: [],
    source: 'upload',
    usage_count: 0,
    favorite: false,
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    ...overrides,
  };
}

describe('studio library filters', () => {
  const image = asset({ id: 'image', name: 'bottle.png', type: 'image', tags: ['marble prompt'], created_at: '2026-12-01T00:00:00Z' });
  const video = asset({ id: 'video', name: 'pan.mp4', type: 'video', tags: ['0:12'], created_at: '2026-12-09T00:00:00Z', file_url: 'https://cdn.example/pan.mp4' });
  const audio = asset({ id: 'audio', name: 'voice.mp3', type: 'audio', created_at: '2026-12-10T00:00:00Z' });

  it('keeps images and videos, newest first', () => {
    expect(filterStudioLibrary([image, audio, video], 'all', '').map((item) => item.id)).toEqual(['video', 'image']);
    expect(filterStudioLibrary([image, video], 'image', '').map((item) => item.id)).toEqual(['image']);
    expect(filterStudioLibrary([image, video], 'video', 'marble')).toEqual([]);
    expect(filterStudioLibrary([image, video], 'all', 'marble prompt').map((item) => item.id)).toEqual(['image']);
    expect(studioLibraryCount([image, audio, video])).toBe(2);
    expect(videoBadgeLabel(video)).toBe('0:12');
  });
});

describe('Use in Studio', () => {
  const image = asset({ name: 'bottle.png' });
  const clip = asset({ id: 'clip', name: 'pan.mp4', type: 'video', file_url: 'https://cdn.example/pan.mp4' });

  it('matches the active mode without asking to change the prompt', () => {
    expect(planLibraryUse({
      asset: image,
      mode: 'image',
      characterSelected: false,
      hasApprovedFrame: false,
      photoCount: 0,
      attachedUrls: [],
    })).toMatchObject({ ok: true, title: 'Added as an image reference', effect: { kind: 'add-image', url: 'https://cdn.example/file.png' } });

    expect(planLibraryUse({
      asset: image,
      mode: 'image',
      characterSelected: true,
      hasApprovedFrame: false,
      photoCount: 0,
      attachedUrls: [],
    })).toMatchObject({ ok: true, title: 'Added as the product photo', effect: { kind: 'product', path: 'user-1/file.png' } });

    expect(planLibraryUse({
      asset: image,
      mode: 'video',
      characterSelected: false,
      hasApprovedFrame: false,
      photoCount: 0,
      attachedUrls: [],
    })).toMatchObject({ ok: true, title: 'Added as the start frame' });

    expect(planLibraryUse({
      asset: clip,
      mode: 'video',
      characterSelected: false,
      hasApprovedFrame: false,
      photoCount: 0,
      attachedUrls: [],
    })).toMatchObject({ ok: true, title: 'Added as the start video', effect: { kind: 'set-video' } });

    expect(planLibraryUse({
      asset: clip,
      mode: 'video',
      characterSelected: true,
      hasApprovedFrame: false,
      photoCount: 0,
      attachedUrls: [],
    })).toMatchObject({ ok: false, title: 'Choose an image' });

    expect(planLibraryUse({
      asset: image,
      mode: 'video',
      characterSelected: false,
      hasApprovedFrame: false,
      photoCount: 4,
      attachedUrls: [],
    })).toMatchObject({ ok: false, title: 'Up to 4 photos' });
  });
});
