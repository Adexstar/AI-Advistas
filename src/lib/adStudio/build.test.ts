import { beforeEach, describe, expect, it, vi } from 'vitest';
import { blankSession } from './sessions';
import type { StudioPlan } from './plan';
import type { ProviderMap } from './providers';

const save = vi.hoisted(() => vi.fn(async (_user: string, input: { status?: string }) => ({ id: 'design-1', status: input.status })));
const invokeGeneration = vi.hoisted(() => vi.fn());

vi.mock('@/services/billing/invokeGeneration', () => ({ invokeGeneration }));
vi.mock('@/services/creative/CreativeService', async () => {
  const actual = await vi.importActual<typeof import('@/services/creative/CreativeService')>('@/services/creative/CreativeService');
  return { ...actual, CreativeService: { ...actual.CreativeService, save } };
});

import { buildAd, reviewFilmImageCount, selectFilmPhotos } from './build';

const providers: ProviderMap = { known: false, text: false, image: false, video: false, raw: {} };

function plan(scenes: StudioPlan['scenes']): StudioPlan {
  return {
    title: 'Shoe ad',
    description: 'A shoe',
    formatId: 'story',
    ratio: '9:16',
    kind: 'video',
    scenes,
    source: 'template',
    edited: false,
  };
}

function scene(id: string, imageUrl?: string): StudioPlan['scenes'][number] {
  return { id, type: 'Hook', text: 'Hi', duration: 5, visual: 'A shoe', imageUrl };
}

function labelsOf() {
  const labels: string[] = [];
  return { labels, onProgress: (_percent: number, label: string) => { labels.push(label); } };
}

describe('film price on review', () => {
  it('uses one generated scene picture when nothing was uploaded, and references only for two uploads', () => {
    expect(reviewFilmImageCount([], [], true)).toBe(1);
    expect(selectFilmPhotos([], ['https://cdn.example/scene-1.jpg', 'https://cdn.example/scene-2.jpg']).imageCount).toBe(1);
    expect(reviewFilmImageCount([], ['https://cdn.example/scene-1.jpg', 'https://cdn.example/scene-2.jpg'], true)).toBe(1);
    expect(reviewFilmImageCount(['https://cdn.example/a.jpg', 'https://cdn.example/b.jpg'], [], true)).toBe(2);
    expect(selectFilmPhotos(['https://cdn.example/a.jpg', 'blob:local'], []).imageCount).toBe(1);
  });
});

describe('build stays unfinished while a job is still rendering', () => {
  beforeEach(() => {
    save.mockClear();
    invokeGeneration.mockReset();
  });

  it('does not finish the design when the video is still pending', async () => {
    invokeGeneration.mockResolvedValue({ data: { requestId: 'job-9', pending: true }, error: null, pending: true });
    const progress = labelsOf();
    const output = await buildAd({
      userId: 'user-1',
      session: blankSession({ id: 'sess-1', formatId: 'story', prompt: 'shoes', length: 5 }),
      plan: plan([scene('s1', 'https://cdn.example/a.jpg'), scene('s2', 'https://cdn.example/b.jpg')]),
      brand: null,
      providers,
      billingPlan: 'pro',
      onProgress: progress.onProgress,
    });
    expect(output.pending).toBe(true);
    expect(output.result).toBeNull();
    expect(output.renderJobs).toEqual([expect.objectContaining({
      kind: 'video',
      scopeKey: 'ad-studio:sess-1:video',
      idempotencyKey: 'ad-studio:sess-1:video:a1',
      requestId: 'job-9',
    })]);
    expect(save.mock.calls.map((call) => call[1].status)).toEqual(['draft']);
    expect(progress.labels).toContain('Still rendering…');
    expect(progress.labels).not.toContain('Done');
  });

  it('polls the same video job and does not open a second hold', async () => {
    invokeGeneration.mockResolvedValue({ data: { requestId: 'job-9', pending: true }, error: null, pending: true });
    const session = blankSession({
      id: 'sess-1',
      formatId: 'story',
      prompt: 'shoes',
      length: 5,
      creditAttempt: 4,
      status: 'building',
      renderJobs: [{ kind: 'video', scopeKey: 'ad-studio:sess-1:video', idempotencyKey: 'ad-studio:sess-1:video:a1', requestId: 'job-9' }],
    });
    const output = await buildAd({
      userId: 'user-1',
      session,
      plan: plan([scene('s1', 'https://cdn.example/a.jpg')]),
      brand: null,
      providers,
      billingPlan: 'pro',
      onProgress: () => undefined,
    });
    expect(invokeGeneration).toHaveBeenCalledTimes(1);
    expect(invokeGeneration.mock.calls[0][0]).toBe('generate-ad-video');
    expect(invokeGeneration.mock.calls[0][1]).toEqual({ requestId: 'job-9' });
    expect(output.pending).toBe(true);
    expect(output.result).toBeNull();
    expect(save.mock.calls.map((call) => call[1].status)).toEqual(['draft']);
  });

  it('does not finish or start the next scene while a scene picture is still pending', async () => {
    invokeGeneration.mockResolvedValue({ data: { requestId: 'pic-1', pending: true }, error: null, pending: true });
    const progress = labelsOf();
    const output = await buildAd({
      userId: 'user-1',
      session: blankSession({ id: 'sess-1', formatId: 'story', prompt: 'shoes', length: 5 }),
      plan: plan([scene('s1'), scene('s2')]),
      brand: null,
      providers,
      billingPlan: 'pro',
      onProgress: progress.onProgress,
    });
    expect(invokeGeneration).toHaveBeenCalledTimes(1);
    expect(invokeGeneration.mock.calls[0][0]).toBe('generate-ad-image');
    expect(invokeGeneration.mock.calls[0][1]).toMatchObject({
      scopeKey: 'ad-studio:sess-1:image:s1',
      idempotencyKey: 'ad-studio:sess-1:image:s1:a1',
    });
    expect(output.pending).toBe(true);
    expect(output.result).toBeNull();
    expect(output.renderJobs).toEqual([expect.objectContaining({ kind: 'image', sceneId: 's1', requestId: 'pic-1' })]);
    expect(output.plan.scenes.map((item) => item.id)).toEqual(['s1', 's2']);
    expect(save.mock.calls.map((call) => call[1].status)).toEqual(['draft']);
    expect(progress.labels).not.toContain('Done');
  });

  it('resumes a scene picture with a status poll and the same scope', async () => {
    invokeGeneration.mockResolvedValue({ data: { requestId: 'pic-1', pending: true }, error: null, pending: true });
    const session = blankSession({
      id: 'sess-1',
      formatId: 'story',
      prompt: 'shoes',
      length: 5,
      creditAttempt: 3,
      renderJobs: [{
        kind: 'image',
        sceneId: 's1',
        scopeKey: 'ad-studio:sess-1:image:s1',
        idempotencyKey: 'ad-studio:sess-1:image:s1:a1',
        requestId: 'pic-1',
      }],
    });
    await buildAd({
      userId: 'user-1',
      session,
      plan: plan([scene('s1'), scene('s2')]),
      brand: null,
      providers,
      billingPlan: 'pro',
      onProgress: () => undefined,
    });
    expect(invokeGeneration.mock.calls[0][1]).toEqual({ requestId: 'pic-1' });
    expect(save.mock.calls.map((call) => call[1].status)).toEqual(['draft']);
  });
});
