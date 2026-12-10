import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { blankSession } from './sessions';
import type { StudioPlan } from './plan';
import type { ProviderMap } from './providers';

const save = vi.hoisted(() => vi.fn(async (_user: string, input: { status?: string }) => ({ id: 'design-1', status: input.status })));
const invokeGeneration = vi.hoisted(() => vi.fn());

vi.mock('@/services/billing/invokeGeneration', async () => {
  const actual = await vi.importActual<typeof import('@/services/billing/invokeGeneration')>('@/services/billing/invokeGeneration');
  return { ...actual, invokeGeneration };
});
vi.mock('@/services/creative/CreativeService', async () => {
  const actual = await vi.importActual<typeof import('@/services/creative/CreativeService')>('@/services/creative/CreativeService');
  return { ...actual, CreativeService: { ...actual.CreativeService, save } };
});
vi.mock('./compose', () => ({
  composeAd: vi.fn(async () => ({
    pages: [{ objects: [] }],
    width: 1080,
    height: 1920,
    previews: ['data:image/png;base64,abc'],
    notes: [],
  })),
}));

import { buildAd, downloadDataUrl, reviewFilmImageCount, selectFilmPhotos } from './build';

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
      scopeKey: 'ad-studio:sess-1:video:a1',
      idempotencyKey: 'ad-studio:sess-1:video:a1',
      requestId: 'job-9',
    })]);
    const body = invokeGeneration.mock.calls[0][1] as Record<string, unknown>;
    expect(body.scopeKey).toBe(body.idempotencyKey);
    expect(body.scopeKey).not.toBe('ad-studio:sess-1:video');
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
      scopeKey: 'ad-studio:sess-1:image:s1:a1',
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

  it('does not finish a colour-block ad when the generation key is missing', async () => {
    const missing = { known: true, text: false, image: false, video: false, raw: {} };
    await expect(buildAd({
      userId: 'user-1',
      session: blankSession({ id: 'sess-1', formatId: 'story', prompt: 'shoes', length: 5 }),
      plan: plan([scene('s1'), scene('s2')]),
      brand: null,
      providers: missing,
      billingPlan: 'free',
      onProgress: () => undefined,
    })).rejects.toThrow(/not configured/i);
    expect(invokeGeneration).not.toHaveBeenCalled();
    expect(save.mock.calls.map((call) => call[1].status)).toEqual(['draft']);
  });

  it('does not finish a video when the provider says generation is not configured', async () => {
    invokeGeneration.mockResolvedValue({
      data: { error: 'Generation is not configured. Nothing was generated and no credits were used.' },
      error: 'Generation is not configured. Nothing was generated and no credits were used.',
      pending: false,
    });
    await expect(buildAd({
      userId: 'user-1',
      session: blankSession({ id: 'sess-1', formatId: 'story', prompt: 'shoes', length: 5 }),
      plan: plan([scene('s1', 'https://cdn.example/a.jpg')]),
      brand: null,
      providers,
      billingPlan: 'free',
      onProgress: () => undefined,
    })).rejects.toThrow(/not configured/i);
    expect(invokeGeneration.mock.calls[0][0]).toBe('generate-ad-video');
    expect(save.mock.calls.map((call) => call[1].status)).toEqual(['draft']);
  });

  it('mints a new scope for the next attempt and reuses a stored attempt', async () => {
    invokeGeneration.mockResolvedValue({ data: { requestId: 'job-2', pending: true }, error: null, pending: true });
    const second = await buildAd({
      userId: 'user-1',
      session: blankSession({ id: 'sess-1', formatId: 'story', prompt: 'shoes', length: 5, creditAttempt: 2 }),
      plan: plan([scene('s1', 'https://cdn.example/a.jpg')]),
      brand: null,
      providers,
      billingPlan: 'pro',
      onProgress: () => undefined,
    });
    expect(invokeGeneration.mock.calls[0][1]).toMatchObject({
      scopeKey: 'ad-studio:sess-1:video:a2',
      idempotencyKey: 'ad-studio:sess-1:video:a2',
    });
    expect(second.renderJobs[0].scopeKey).toBe(second.renderJobs[0].idempotencyKey);

    invokeGeneration.mockClear();
    invokeGeneration.mockResolvedValue({ data: { requestId: 'job-1', pending: true }, error: null, pending: true });
    await buildAd({
      userId: 'user-1',
      session: blankSession({
        id: 'sess-1',
        formatId: 'story',
        prompt: 'shoes',
        length: 5,
        creditAttempt: 9,
        renderJobs: [{ kind: 'video', scopeKey: 'ad-studio:sess-1:video', idempotencyKey: 'ad-studio:sess-1:video:a1' }],
      }),
      plan: plan([scene('s1', 'https://cdn.example/a.jpg')]),
      brand: null,
      providers,
      billingPlan: 'pro',
      onProgress: () => undefined,
    });
    expect(invokeGeneration.mock.calls[0][1]).toMatchObject({
      scopeKey: 'ad-studio:sess-1:video',
      idempotencyKey: 'ad-studio:sess-1:video:a1',
    });
  });

  it('sends a steady motion prompt and the frame aspect', async () => {
    invokeGeneration.mockResolvedValue({ data: { videoUrl: 'https://cdn.example/v.mp4' }, error: null, pending: false });
    const headline = 'Glow that shows up by Monday. Cold-pressed Vitamin C + hyaluronic acid. Zero stickiness.';
    await buildAd({
      userId: 'user-1',
      session: blankSession({ id: 'sess-serum', formatId: 'story', prompt: 'Vitamin C serum bottle', length: 5 }),
      plan: plan([{
        id: 's1',
        type: 'Hook',
        text: headline,
        duration: 5,
        visual: 'A serum bottle held still on marble',
        imageUrl: 'https://cdn.example/serum.jpg',
      }]),
      brand: null,
      providers,
      billingPlan: 'pro',
      onProgress: () => undefined,
    });
    const call = invokeGeneration.mock.calls.find((item) => item[0] === 'generate-ad-video');
    expect(call?.[0]).toBe('generate-ad-video');
    const body = call?.[1] as Record<string, unknown>;
    expect(body.aspectRatio).toBe('9:16');
    expect(body.tier).toBe('good');
    expect(body.resolution).toBe('480p');
    const prompt = String(body.prompt);
    expect(prompt).not.toContain(headline);
    expect(prompt).not.toContain('On-screen text');
    expect(prompt).not.toContain('Zero stickiness');
    expect(prompt).not.toContain('Vitamin C +');
    expect(prompt).toContain('A serum bottle held still on marble');
    expect(prompt).toContain('Single continuous smooth shot.');
    expect(prompt).toContain('No warping, melting, squishing, or stretching.');
    expect(prompt).toMatch(/no baked-in text/i);
    expect(prompt).toMatch(/no spoken words/i);
  });
});

describe('download', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('fetches a remote video and saves it, instead of opening the remote address', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, blob: async () => new Blob(['video']) }));
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:saved-video');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const clicks: Array<{ href: string; download: string }> = [];
    const realCreate = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
      const element = realCreate(tag);
      if (tag.toLowerCase() === 'a') {
        element.click = () => {
          const anchor = element as HTMLAnchorElement;
          clicks.push({ href: anchor.href, download: anchor.download });
        };
      }
      return element;
    });

    await downloadDataUrl('https://cdn.example/ad.mp4', 'shoe.mp4');

    expect(fetchMock).toHaveBeenCalledWith('https://cdn.example/ad.mp4');
    expect(clicks).toEqual([{ href: 'blob:saved-video', download: 'shoe.mp4' }]);
    expect(clicks[0].href).not.toContain('cdn.example');
  });

  it('saves a data URL without fetching it', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const clicks: string[] = [];
    const realCreate = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
      const element = realCreate(tag);
      if (tag.toLowerCase() === 'a') {
        element.click = () => clicks.push((element as HTMLAnchorElement).download);
      }
      return element;
    });

    await downloadDataUrl('data:image/jpeg;base64,abc', 'ad.jpg');

    expect(fetchMock).not.toHaveBeenCalled();
    expect(clicks).toEqual(['ad.jpg']);
  });
});
