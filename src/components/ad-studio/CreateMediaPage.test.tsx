import React from 'react';
import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { MESSAGES } from '@/services/billing/lockedPlan';
import { WORKSPACE_ROLES } from '@/lib/workspaceRoles';

const planState = vi.hoisted(() => ({
  current: 'pro',
  balance: null as null | { spentMonth: number; monthlyAllowance: number; dailyCap: number; spentDay?: number; remainingDay?: number; remainingMonth?: number; plan: string },
  refresh: vi.fn(),
}));
const invokeGeneration = vi.hoisted(() => vi.fn());
const characterState = vi.hoisted(() => ({ list: [] as Array<{ id: string; name: string; kind: 'person' | 'mascot' | 'product'; brandLabel: string | null; portraitUrl: string | null }> }));
const generationDone = vi.hoisted(() => vi.fn());
const remembered = vi.hoisted(() => ({ id: '' }));

vi.mock('@/hooks/useCharacters', () => ({
  useCharacters: () => ({ data: characterState.list, isLoading: false, isError: false, refetch: vi.fn() }),
}));

vi.mock('@/hooks/usePlan', () => ({
  usePlan: () => ({ currentPlan: planState.current, loading: false, creditBalance: planState.balance, subscription: null, refresh: planState.refresh }),
}));

vi.mock('@/lib/adStudio/providers', () => ({
  useProviders: () => ({ data: { known: true, text: true, image: true, video: true, raw: { fal: true } } }),
  fetchProviders: async () => ({ known: true, text: true, image: true, video: true, raw: { fal: true } }),
  summarizeProviders: () => ({ known: true, text: true, image: true, video: true, raw: { fal: true } }),
}));

vi.mock('@/services/billing/invokeGeneration', () => ({
  invokeGeneration,
  generationDone,
  generationAttempt: (scope: string) => ({ idempotencyKey: `${scope}:key`, scopeKey: `${scope}:key` }),
  generationRequestId: (data: { requestId?: string } | null) => data?.requestId || '',
  rememberedJob: () => remembered.id,
  rememberJob: vi.fn(),
  keepWatching: () => ({ continueWhile: () => true }),
}));

vi.mock('@/lib/adStudio/uploads', async () => {
  const actual = await vi.importActual<typeof import('@/lib/adStudio/uploads')>('@/lib/adStudio/uploads');
  return {
    ...actual,
    uploadAttachment: vi.fn(async (_userId: string, file: File, kind: string) => ({
      id: `uploaded-${file.name}`,
      kind,
      name: file.name,
      url: kind === 'video' ? 'https://cdn.example/clip.mp4' : `https://cdn.example/${file.name}`,
      path: 'path',
      mime: file.type,
    })),
  };
});

vi.mock('@/lib/adStudio/build', async () => {
  const actual = await vi.importActual<typeof import('@/lib/adStudio/build')>('@/lib/adStudio/build');
  return { ...actual, downloadDataUrl: vi.fn(async () => {}) };
});

vi.mock('@/lib/adStudio/styleStore', () => ({
  StyleStore: { list: async () => [] },
}));

const libraryState = vi.hoisted(() => ({
  assets: [] as Array<Record<string, unknown>>,
  isLoading: false,
  isError: false,
  refetch: vi.fn(),
}));

const readVideoDuration = vi.hoisted(() => vi.fn(async () => 6));
const readAudioDuration = vi.hoisted(() => vi.fn(async () => 10));

vi.mock('@/lib/adStudio/motion', async () => {
  const actual = await vi.importActual<typeof import('@/lib/adStudio/motion')>('@/lib/adStudio/motion');
  return { ...actual, readVideoDuration };
});

vi.mock('@/lib/adStudio/talking', async () => {
  const actual = await vi.importActual<typeof import('@/lib/adStudio/talking')>('@/lib/adStudio/talking');
  return { ...actual, readAudioDuration };
});

vi.mock('@/hooks/useMediaLibrary', () => ({
  useMediaAssets: () => ({
    data: libraryState.isLoading ? undefined : libraryState.assets,
    isLoading: libraryState.isLoading,
    isError: libraryState.isError,
    refetch: libraryState.refetch,
  }),
}));

import { CreateMediaPage, creditResetLabel, creditShortfallText, creditsFit, creditsMeterText, dailyCreditsText, dailyResetLabel } from './CreateMediaPage';
import { Toaster } from '@/components/ui/toaster';
import { uploadAttachment } from '@/lib/adStudio/uploads';
import { downloadDataUrl } from '@/lib/adStudio/build';
import { editorStartUrl, takePendingEditorUpload } from '@/lib/designHome';
import * as designHome from '@/lib/designHome';
import { useLocation } from 'react-router-dom';
import AdStudio from '@/pages/AdStudio';

const PAGE_TITLE = 'Create an image or video';

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <CreateMediaPage userId="user-1" onClose={vi.fn()} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function renderTrackedPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <LocationProbe />
        <Toaster />
        <CreateMediaPage userId="user-1" onClose={vi.fn()} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Create image or video page', () => {
  beforeEach(() => {
    libraryState.assets = [];
    libraryState.isLoading = false;
    libraryState.isError = false;
    planState.current = 'pro';
    planState.balance = { spentMonth: 12, monthlyAllowance: 2000, dailyCap: 400, plan: 'pro' };
    remembered.id = '';
    characterState.list = [];
    invokeGeneration.mockReset();
    generationDone.mockReset();
    readVideoDuration.mockReset();
    readVideoDuration.mockResolvedValue(6);
    readAudioDuration.mockReset();
    readAudioDuration.mockResolvedValue(10);
    vi.mocked(uploadAttachment).mockClear();
    planState.refresh.mockReset();
    takePendingEditorUpload();
    invokeGeneration.mockResolvedValue({ data: { imageUrl: 'https://cdn.example/out.png', images: ['https://cdn.example/out.png'] }, error: null, pending: false });
  });

  it('matches the approved page and does not invent the removed controls', async () => {
    renderPage();
    expect(screen.getByRole('heading', { name: PAGE_TITLE })).toBeInTheDocument();
    expect(screen.queryByText(/or a video/i)).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Image' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Video' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Audio|Playground|Full ad/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Playground|Full ad|Start from a recipe|FLUX|Kling|MiniMax|fal-ai|Wan|Veo|Runway|Gemini/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Quality' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add a photo or a video' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'References' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /sound|speaker|audio/i })).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Describe an image' })).toHaveAttribute('placeholder', "Describe the image in your mind, and I'll bring it to life");
    expect(screen.getByRole('button', { name: 'Style' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Number of images' })).toHaveTextContent('1');
    expect(screen.getByRole('button', { name: 'Size' })).toHaveTextContent('4:5');
    expect(screen.getByRole('button', { name: 'Generate' })).toBeDisabled();
    expect(screen.getByTestId('media-credits')).toHaveTextContent('1% used · Consumes 1%');
    expect(screen.getByTestId('media-daily-credits')).toHaveTextContent('400 of 400 left today');
    expect(screen.getByTestId('media-daily-reset')).toHaveTextContent(dailyResetLabel());
    expect(screen.getByTestId('credit-meter')).toHaveAttribute('data-state', 'available');
    expect(screen.getByText(creditResetLabel())).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Size' }));
    expect(screen.getByRole('button', { name: /16:9/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^1:1/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /9:16/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close Size' }));

    fireEvent.click(screen.getByRole('button', { name: 'Number of images' }));
    fireEvent.click(screen.getByRole('button', { name: '4 images' }));
    expect(screen.getByTestId('media-credits')).toHaveTextContent('1% used · Consumes 1%');

    fireEvent.click(screen.getByRole('button', { name: 'Style' }));
    expect(screen.getByRole('button', { name: 'UGC' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Vivid' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'UGC' }));

    fireEvent.change(screen.getByRole('textbox', { name: 'Describe an image' }), { target: { value: 'A glass bottle' } });
    expect(screen.getByRole('button', { name: 'Generate' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }));
    expect(invokeGeneration).toHaveBeenCalledWith('generate-ad-image', expect.objectContaining({
      count: 4,
      width: 1080,
      height: 1350,
      textInImage: false,
      idempotencyKey: 'create-media:image:key',
      scopeKey: 'create-media:image:key',
    }), expect.anything());
    const body = invokeGeneration.mock.calls[0][1] as Record<string, unknown>;
    expect(body).not.toHaveProperty('references');
    expect(body.prompt).toEqual(expect.stringContaining('Handheld, first-person'));
    expect(await screen.findByRole('img', { name: 'Generated image' })).toHaveAttribute('src', 'https://cdn.example/out.png');
    expect(screen.getByRole('button', { name: 'Download' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Make another' })).toBeInTheDocument();
    expect(screen.queryByText(/Open in Visual Editor/i)).not.toBeInTheDocument();
  }, 30_000);

  it('says the credits were returned and refreshes the balance', async () => {
    invokeGeneration.mockResolvedValue({
      data: { status: 'refunded', code: 'refunded', creditsReturned: 1 },
      error: 'Generation failed. Your 1 credits were returned.',
      pending: false,
    });
    renderPage();
    fireEvent.change(screen.getByRole('textbox', { name: 'Describe an image' }), { target: { value: 'A glass bottle' } });
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Generation failed. Your 1 credits were returned.');
    expect(planState.refresh).toHaveBeenCalled();
    const body = invokeGeneration.mock.calls[0][1] as Record<string, unknown>;
    expect(body.scopeKey).toBe('create-media:image:key');
    expect(body.scopeKey).toBe(body.idempotencyKey);
  });

  it('refreshes the balance after a finished generation', async () => {
    renderPage();
    fireEvent.change(screen.getByRole('textbox', { name: 'Describe an image' }), { target: { value: 'A glass bottle' } });
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }));
    expect(await screen.findByRole('img', { name: 'Generated image' })).toBeInTheDocument();
    expect(planState.refresh).toHaveBeenCalled();

    planState.refresh.mockClear();
    invokeGeneration.mockResolvedValue({ data: null, error: 'Generation failed', pending: false });
    fireEvent.click(screen.getByRole('button', { name: 'Make another' }));
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Generation failed');
    expect(planState.refresh).toHaveBeenCalled();
  });

  it('leaves the balance alone while a generation is still rendering', async () => {
    invokeGeneration.mockResolvedValue({ data: { requestId: 'job-1' }, error: null, pending: true });
    renderPage();
    fireEvent.change(screen.getByRole('textbox', { name: 'Describe an image' }), { target: { value: 'A glass bottle' } });
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }));
    expect(await screen.findByText('Still rendering…')).toBeInTheDocument();
    expect(planState.refresh).not.toHaveBeenCalled();
  });

  it('blocks a video that has no photo and no video', () => {
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'Video' }));
    expect(screen.getByRole('heading', { name: 'References' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add another reference' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Quality' })).toHaveTextContent('Good');
    expect(screen.getByRole('button', { name: 'Quality' })).toHaveTextContent('Fast and capable. 480p or 720p.');
    expect(screen.getByRole('button', { name: 'Length' })).toHaveTextContent('5s');
    expect(screen.getByRole('button', { name: 'Resolution' })).toHaveTextContent('480p');
    expect(screen.getByRole('button', { name: 'Video size' })).toHaveTextContent('9:16');
    expect(screen.getByRole('textbox', { name: 'Describe the video' })).toHaveAttribute('placeholder', "Describe the video in your mind, and I'll bring it to life");
    expect(screen.getByTestId('media-note')).toHaveTextContent(MESSAGES.noMedia);
    expect(screen.getByTestId('media-credits')).not.toHaveTextContent(/This uses/);
    expect(screen.queryByTestId('credit-shortfall')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Generate' })).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox', { name: 'Describe the video' }), { target: { value: 'A slow pan' } });
    expect(screen.getByRole('button', { name: 'Generate' })).toBeDisabled();
    expect(invokeGeneration).not.toHaveBeenCalled();
  });

  it('quotes a photo video from the locked plan and sends the uploaded url', async () => {
    invokeGeneration.mockResolvedValue({ data: { videoUrl: 'https://cdn.example/out.mp4' }, error: null, pending: false });
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'Video' }));
    fireEvent.click(screen.getByRole('button', { name: 'Resolution' }));
    fireEvent.click(screen.getByRole('button', { name: /720p/ }));
    const input = document.querySelector('[data-testid="media-photo"]') as HTMLInputElement;
    const file = new File(['photo'], 'bottle.jpg', { type: 'image/jpeg' });
    fireEvent.change(input, { target: { files: [file] } });
    expect(await screen.findByText('1% used · Consumes 2%')).toBeInTheDocument();
    expect(await screen.findByRole('img', { name: 'bottle.jpg' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Video size' }));
    expect(screen.getByRole('button', { name: /^1:1/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /16:9/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /4:5/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Video size' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Describe the video' }), { target: { value: 'Bottle on a table' } });
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }));
    expect(invokeGeneration).toHaveBeenCalledWith('generate-ad-video', expect.objectContaining({
      tier: 'good',
      resolution: '720p',
      duration: 5,
      firstFrame: 'https://cdn.example/bottle.jpg',
    }), expect.anything());
    expect(invokeGeneration.mock.calls[0][1]).not.toHaveProperty('characterId');
    expect(await screen.findByLabelText('Generated video')).toBeInTheDocument();
  });

  it('locks Best, 720p, and long clips on Free', () => {
    planState.current = 'free';
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'Video' }));
    fireEvent.click(screen.getByRole('button', { name: 'Quality' }));
    const best = screen.getByRole('button', { name: /Best/ });
    expect(best).toHaveAttribute('aria-disabled', 'true');
    expect(best).toHaveTextContent('Pro');
    expect(screen.getByRole('button', { name: /Better/ })).toBeDisabled();
    expect(screen.getByText('Best is available on Pro.')).toBeInTheDocument();
    fireEvent.click(best);
    expect(screen.getByTestId('best-lock-note')).toHaveTextContent('Best is on Pro');
    expect(screen.getByRole('link', { name: 'Upgrade' })).toHaveAttribute('href', '/billing');
    expect(screen.getByRole('button', { name: 'Quality' })).toHaveTextContent('Good');
    fireEvent.click(screen.getByRole('button', { name: 'Quality' }));
    fireEvent.click(screen.getByRole('button', { name: 'Resolution' }));
    expect(screen.getByRole('button', { name: /720p/ })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Resolution' }));
    fireEvent.click(screen.getByRole('button', { name: 'Length' }));
    expect(screen.getByRole('button', { name: '5s' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '8s' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '12s' })).not.toBeInTheDocument();
  });

  it('hides the resolution choice on Best and keeps an illegal length visible', () => {
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'Video' }));
    fireEvent.click(screen.getByRole('button', { name: 'Length' }));
    fireEvent.click(screen.getByRole('button', { name: '12s' }));
    fireEvent.click(screen.getByRole('button', { name: 'Quality' }));
    fireEvent.click(screen.getByRole('button', { name: /^Best/ }));
    expect(screen.queryByRole('button', { name: 'Resolution' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Length' })).toHaveTextContent('12s');
  });

  it('turns Generate off and offers billing when the task costs more than the credits left', async () => {
    planState.current = 'starter';
    planState.balance = { spentMonth: 490, monthlyAllowance: 500, dailyCap: 100, plan: 'starter' };
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'Video' }));
    const input = document.querySelector('[data-testid="media-photo"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['photo'], 'bottle.jpg', { type: 'image/jpeg' })] } });
    expect(await screen.findByText('98% used · Consumes 4%')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Describe the video' }), { target: { value: 'A slow push in' } });
    expect(screen.getByRole('button', { name: 'Generate' })).toBeDisabled();
    expect(screen.getByTestId('credit-meter')).toHaveAttribute('data-state', 'blocked');
    expect(screen.getByTestId('media-daily-credits')).toHaveTextContent('100 of 100 left today');
    expect(screen.getByTestId('credit-shortfall')).toHaveTextContent('Not enough credits this month.');
    expect(screen.getByTestId('credit-shortfall')).not.toHaveTextContent(/today/);
    expect(screen.getByRole('link', { name: 'Get more AI' })).toHaveAttribute('href', '/billing');
    expect(invokeGeneration).not.toHaveBeenCalled();
  });

  it('does not invent a used count when the ledger balance has not loaded', () => {
    planState.balance = null;
    renderPage();
    expect(screen.getByTestId('media-credits')).toHaveTextContent('This uses 1');
    expect(screen.getByTestId('media-credits')).not.toHaveTextContent(/% used/);
    expect(screen.queryByTestId('credit-meter')).not.toBeInTheDocument();
    expect(screen.queryByTestId('media-daily-credits')).not.toBeInTheDocument();
    expect(screen.getByText(creditResetLabel())).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Describe an image' }), { target: { value: 'A glass bottle' } });
    expect(screen.getByRole('button', { name: 'Generate' })).toBeEnabled();
  });

  it('shows a storage failure and the size limit in the page alert', async () => {
    vi.mocked(uploadAttachment).mockRejectedValueOnce(new Error("Uploads aren't set up yet"));
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'Video' }));
    fireEvent.change(document.querySelector('[data-testid="media-photo"]') as HTMLInputElement, {
      target: { files: [new File(['photo'], 'bottle.jpg', { type: 'image/jpeg' })] },
    });
    expect(await screen.findByRole('alert')).toHaveTextContent("Uploads aren't set up yet");

    const huge = new File(['x'], 'huge.mp4', { type: 'video/mp4' });
    Object.defineProperty(huge, 'size', { value: 51 * 1024 * 1024 });
    fireEvent.change(document.querySelector('[data-testid="media-video"]') as HTMLInputElement, {
      target: { files: [huge] },
    });
    expect(await screen.findByText('huge.mp4 is larger than 50 MB.')).toBeInTheDocument();
  });

  it('formats the credit reset from the next UTC month', () => {
    expect(creditResetLabel(new Date('2026-11-30T23:30:00Z'))).toBe('Resets 1 Dec');
    expect(creditResetLabel(new Date('2026-12-01T00:00:00Z'))).toBe('Resets 1 Jan');
    expect(creditsFit(20, 10, 100)).toBe(false);
    expect(creditsFit(20, 100, 8)).toBe(false);
    expect(creditsFit(20, 480, 500)).toBe(true);
    expect(creditsFit(1, 12, 2000)).toBe(true);
    expect(creditsFit(0, 0, 0)).toBe(true);
    expect(creditsMeterText({ used: 12, allowance: 500, uses: 1 })).toBe('2% used · Consumes 1%');
    expect(creditsMeterText({ used: null, allowance: null, uses: 1 })).toBe('This uses 1');
    expect(creditsMeterText({ used: 12, allowance: 2000, uses: null })).toBe('1% used');
  });

  it('blocks Generate when today is used up and names the local reset', () => {
    planState.current = 'free';
    planState.balance = {
      spentMonth: 40,
      monthlyAllowance: 100,
      dailyCap: 40,
      spentDay: 40,
      remainingDay: 0,
      remainingMonth: 60,
      plan: 'free',
    };
    renderPage();
    expect(screen.getByTestId('media-daily-credits')).toHaveTextContent('0 of 40 left today');
    expect(screen.getByTestId('media-daily-reset')).toHaveTextContent(dailyResetLabel());
    fireEvent.change(screen.getByRole('textbox', { name: 'Describe an image' }), { target: { value: 'A glass bottle' } });
    expect(screen.getByRole('button', { name: 'Generate' })).toBeDisabled();
    expect(screen.getByTestId('credit-meter')).toHaveAttribute('data-state', 'blocked');
    const shortfall = screen.getByTestId('credit-shortfall');
    expect(shortfall).toHaveTextContent(creditShortfallText({ remainingMonth: 60, remainingDay: 0, dailyCap: 40 }));
    expect(shortfall).toHaveTextContent("You've used today's 40 credits.");
    expect(within(shortfall).getByRole('link', { name: 'Get more AI' })).toHaveAttribute('href', '/billing');
    expect(invokeGeneration).not.toHaveBeenCalled();
  });

  it('describes the daily line, the local reset, and which cap is blocking', () => {
    expect(dailyCreditsText(32, 40)).toBe('32 of 40 left today');
    expect(dailyCreditsText(0, 23)).toBe('0 of 23 left today');
    const now = new Date('2026-12-03T22:00:00Z');
    const reset = new Date(Date.UTC(2026, 11, 4));
    const time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
      .format(reset)
      .replace(/[\u202f\u00a0]/g, ' ');
    expect(dailyResetLabel(now)).toBe(`resets ${time}`);
    expect(creditShortfallText({ remainingMonth: 60, remainingDay: 0, dailyCap: 40, now })).toBe(`You've used today's 40 credits. More at ${time}.`);
    expect(creditShortfallText({ remainingMonth: 60, remainingDay: 8, dailyCap: 40, now })).toBe(`Only 8 of today's 40 credits are left. More at ${time}.`);
    expect(creditShortfallText({ remainingMonth: 0, remainingDay: 0, dailyCap: 40, now })).toBe('Not enough credits this month.');
    expect(creditShortfallText({ remainingMonth: 5, remainingDay: 40, dailyCap: 40, now })).toBe('Not enough credits this month.');
  });
});

describe('Ad Studio composer', () => {
  it('keeps the composer and adds the create button under the formats', () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <AdStudio />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(screen.getByRole('heading', { name: /What ad are we making today/ })).toBeInTheDocument();
    expect(screen.getByTestId('ad-studio-workspace-role')).toHaveTextContent(WORKSPACE_ROLES.adStudio.description);
    expect(screen.getByTestId('ad-studio-workspace-role').textContent?.toLowerCase()).not.toMatch(/kling|veo|runway|openai|gemini|flux|seedream|endpoint/);
    expect(screen.getByRole('button', { name: 'Add files' })).toBeInTheDocument();
    expect(screen.getByText('A vertical video built from scenes on the timeline.')).toBeInTheDocument();
    const button = screen.getByRole('button', { name: 'Create image or video' });
    expect(button.compareDocumentPosition(screen.getByText('A vertical video built from scenes on the timeline.')) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(0);
    fireEvent.click(button);
    const page = screen.getByTestId('create-media-page');
    expect(within(page).getByRole('heading', { name: PAGE_TITLE })).toBeInTheDocument();
    expect(within(page).getByTestId('create-media-role')).toHaveTextContent(WORKSPACE_ROLES.create.description);
    expect(screen.queryByRole('heading', { name: /What ad are we making today/ })).not.toBeInTheDocument();
    fireEvent.click(within(page).getByRole('button', { name: 'Close' }));
    expect(screen.getByRole('heading', { name: /What ad are we making today/ })).toBeInTheDocument();
  });
});

describe('character picker', () => {
  it('prices a character still and leaves text-only image generation alone', () => {
    planState.current = 'pro';
    planState.balance = { spentMonth: 12, monthlyAllowance: 2000, dailyCap: 400, plan: 'pro' };
    invokeGeneration.mockResolvedValue({ data: { imageUrl: 'https://cdn.example/out.png', previews: { still: 'https://cdn.example/still.png' } }, error: null, pending: false });
    characterState.list = [{ id: 'char-1', name: 'Mira Sol', kind: 'person', brandLabel: 'Northwind', portraitUrl: null }];
    renderPage();
    expect(screen.queryByRole('button', { name: 'Quality' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox', { name: 'Character' }), { target: { value: 'char-1' } });
    expect(screen.getByText('This uses 4 credits.')).toBeInTheDocument();
    expect(screen.getByText('Realistic people in these photos are AI-generated.')).toBeInTheDocument();
    expect(screen.getByLabelText('Product photo')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Number of images' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Describe an image' }), { target: { value: 'Holding the bottle' } });
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }));
    expect(invokeGeneration).toHaveBeenCalledWith('generate-character', expect.objectContaining({
      action: 'generate_still',
      character_id: 'char-1',
      tier: 'good',
      scopeKey: 'create-character:char-1:key',
    }), expect.anything());
    expect(JSON.stringify(invokeGeneration.mock.calls[0][1])).not.toMatch(/fal-ai|nano-banana|seedream|flux-2|endpoint/);
  });

  it('previews a still before animating the selected character', async () => {
    planState.current = 'pro';
    planState.balance = { spentMonth: 12, monthlyAllowance: 2000, dailyCap: 400, plan: 'pro' };
    invokeGeneration.mockReset();
    characterState.list = [{
      id: 'char-1',
      name: 'Mira Sol',
      kind: 'person',
      brandLabel: 'Northwind',
      portraitUrl: 'https://cdn.example/mira.png',
    }];
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'Video' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Character' }), { target: { value: 'char-1' } });
    const steps = screen.getByRole('region', { name: 'Preview before video' });
    expect(steps).toHaveTextContent('Step 1 — First frame');
    expect(steps).toHaveTextContent('Step 2 — Animate');
    expect(screen.getByText('Preview still uses 4 credits.')).toBeInTheDocument();
    expect(screen.getByText('Realistic people in these photos are AI-generated.')).toBeInTheDocument();
    expect(steps.textContent).not.toMatch(/kling|fal-ai|minimax|veo|endpoint/i);
    expect(screen.getByRole('button', { name: 'Generate preview · 4 credits' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Generate · 20 credits' })).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox', { name: 'Describe the video' }), { target: { value: 'Holding the bottle at a window' } });
    expect(screen.getByRole('button', { name: 'Generate preview · 4 credits' })).toBeEnabled();

    invokeGeneration.mockResolvedValueOnce({ data: { previews: { still: 'https://cdn.example/still.png' } }, error: null, pending: false });
    fireEvent.click(screen.getByRole('button', { name: 'Generate preview · 4 credits' }));
    expect(invokeGeneration).toHaveBeenCalledWith('generate-character', expect.objectContaining({
      action: 'generate_still',
      character_id: 'char-1',
      tier: 'good',
    }), expect.anything());
    expect(await screen.findByRole('img', { name: 'First frame preview' })).toHaveAttribute('src', 'https://cdn.example/still.png');
    fireEvent.click(screen.getByRole('button', { name: 'Use this frame' }));
    expect(screen.getByRole('button', { name: 'Generate · 20 credits' })).toBeEnabled();

    invokeGeneration.mockResolvedValueOnce({ data: { videoUrl: 'https://cdn.example/out.mp4' }, error: null, pending: false });
    fireEvent.click(screen.getByRole('button', { name: 'Generate · 20 credits' }));
    const videoCall = invokeGeneration.mock.calls.at(-1);
    expect(videoCall?.[0]).toBe('generate-ad-video');
    expect(videoCall?.[1]).toMatchObject({
      characterId: 'char-1',
      firstFrame: 'https://cdn.example/still.png',
      tier: 'good',
      duration: 5,
    });
    expect(videoCall?.[1]).not.toHaveProperty('references');
    expect(JSON.stringify(videoCall?.[1])).not.toMatch(/kling|fal-ai|minimax|veo|endpoint/i);
    expect(await screen.findByLabelText('Generated video')).toBeInTheDocument();
  });

  it('locks copy motion on the free plan', () => {
    planState.current = 'free';
    planState.balance = { spentMonth: 0, monthlyAllowance: 100, dailyCap: 40, plan: 'free' };
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'Video' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Copy motion' }));
    const panel = screen.getByRole('region', { name: 'Copy motion' });
    expect(panel).toHaveTextContent('Copy motion starts on Starter.');
    expect(within(panel).getByRole('link', { name: 'Upgrade' })).toHaveAttribute('href', '/billing');
    expect(screen.getByRole('button', { name: 'Generate' })).toBeDisabled();
    expect(within(panel).queryByRole('button', { name: 'Better' })).not.toBeInTheDocument();
    expect(panel.textContent).not.toMatch(/kling|fal-ai|endpoint/i);
  });

  it('stops a starter clip over 8 seconds and prices a 6 second copy at 60 credits', async () => {
    planState.current = 'starter';
    planState.balance = { spentMonth: 0, monthlyAllowance: 500, dailyCap: 150, plan: 'starter' };
    characterState.list = [{ id: 'char-1', name: 'Mira Sol', kind: 'person', brandLabel: null, portraitUrl: 'https://cdn.example/mira.png' }];
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'Video' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Copy motion' }));
    const panel = screen.getByRole('region', { name: 'Copy motion' });
    expect(panel).toHaveTextContent('Starter can copy up to 8 seconds.');
    expect(panel).toHaveTextContent('The person\'s head and upper body must be visible in the reference video.');
    expect(panel).toHaveTextContent('Realistic people in these videos are AI-generated.');

    readVideoDuration.mockResolvedValueOnce(12);
    fireEvent.change(within(panel).getByLabelText('Reference video'), {
      target: { files: [new File(['clip'], 'long.mp4', { type: 'video/mp4' })] },
    });
    expect(await screen.findByRole('alert')).toHaveTextContent('Starter can copy up to 8 seconds.');
    expect(uploadAttachment).not.toHaveBeenCalled();

    fireEvent.change(screen.getByRole('combobox', { name: 'Character' }), { target: { value: 'char-1' } });
    readVideoDuration.mockResolvedValueOnce(6);
    fireEvent.change(within(panel).getByLabelText('Reference video'), {
      target: { files: [new File(['clip'], 'move.mp4', { type: 'video/mp4' })] },
    });
    const generate = await screen.findByRole('button', { name: 'Generate · 60 credits' });
    expect(generate).toBeEnabled();
    expect(uploadAttachment).toHaveBeenCalledTimes(1);
    fireEvent.click(within(panel).getByRole('switch', { name: /Keep original sound/ }));
    fireEvent.click(generate);
    expect(invokeGeneration).toHaveBeenCalledWith('generate-ad-video', expect.objectContaining({
      mode: 'motion',
      tier: 'better',
      duration: 6,
      characterOrientation: 'image',
      keepOriginalSound: false,
      characterId: 'char-1',
      videoPath: 'path',
      resolution: '480p',
    }), expect.anything());
    expect(JSON.stringify(invokeGeneration.mock.calls.at(-1)?.[1])).not.toMatch(/kling|fal-ai|endpoint/i);
  });

  it('locks talking on the free plan and prices a starter script or upload', async () => {
    planState.current = 'free';
    planState.balance = { spentMonth: 0, monthlyAllowance: 100, dailyCap: 40, plan: 'free' };
    const locked = renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'Video' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Talking' }));
    const panel = screen.getByRole('region', { name: 'Talking' });
    expect(panel).toHaveTextContent('Talking UGC videos start on Starter.');
    expect(within(panel).getByRole('link', { name: 'Upgrade' })).toHaveAttribute('href', '/billing');
    expect(screen.getByRole('button', { name: 'Generate' })).toBeDisabled();
    expect(within(panel).queryByRole('button', { name: 'Better' })).not.toBeInTheDocument();
    expect(panel.textContent).not.toMatch(/kokoro|kling|fal-ai|avatar|af_heart/i);
    locked.unmount();

    planState.current = 'starter';
    planState.balance = { spentMonth: 0, monthlyAllowance: 500, dailyCap: 150, plan: 'starter' };
    characterState.list = [{ id: 'char-1', name: 'Mira Sol', kind: 'person', brandLabel: null, portraitUrl: 'https://cdn.example/mira.png' }];
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'Video' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Talking' }));
    const talking = screen.getByRole('region', { name: 'Talking' });
    expect(talking).toHaveTextContent('Starter talking videos can run up to 15 seconds.');
    expect(talking).toHaveTextContent('A clean, well-lit head-and-shoulders portrait gives the best lip sync.');
    expect(talking).toHaveTextContent('Realistic people in these videos are AI-generated.');
    fireEvent.change(screen.getByRole('combobox', { name: 'Character' }), { target: { value: 'char-1' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Script' }), { target: { value: 'a'.repeat(226) } });
    expect(talking).toHaveTextContent('That script is longer than this plan allows.');
    expect(screen.getByRole('button', { name: 'Generate' })).toBeDisabled();

    fireEvent.change(screen.getByRole('textbox', { name: 'Script' }), { target: { value: 'a'.repeat(30) } });
    expect(screen.getByTestId('talking-script-count')).toHaveTextContent('30 / 225 characters · about 2 seconds');
    const scriptGenerate = screen.getByRole('button', { name: 'Generate · 16 credits' });
    expect(scriptGenerate).toBeEnabled();
    fireEvent.change(screen.getByRole('textbox', { name: 'Delivery note' }), { target: { value: 'Warm natural smile' } });
    invokeGeneration.mockResolvedValueOnce({ data: { videoUrl: 'https://cdn.example/talk.mp4' }, error: null, pending: false });
    fireEvent.click(scriptGenerate);
    expect(invokeGeneration).toHaveBeenCalledWith('generate-ad-video', expect.objectContaining({
      mode: 'talking',
      tier: 'better',
      duration: 2,
      script: 'a'.repeat(30),
      voiceId: 'warm-female',
      characterId: 'char-1',
      prompt: 'Warm natural smile',
      resolution: '480p',
    }), expect.anything());
    expect(JSON.stringify(invokeGeneration.mock.calls.at(-1)?.[1])).not.toMatch(/kokoro|kling|fal-ai|af_heart|am_michael/);
    expect(await screen.findByLabelText('Generated video')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Make another' }));

    fireEvent.click(screen.getByRole('tab', { name: 'Upload audio' }));
    expect(screen.queryByRole('textbox', { name: 'Script' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Audio file')).toBeInTheDocument();
    readAudioDuration.mockResolvedValueOnce(20);
    const audioUploads = () => vi.mocked(uploadAttachment).mock.calls.filter((call) => call[2] === 'audio');
    const audioUploadsBefore = audioUploads().length;
    fireEvent.change(screen.getByLabelText('Audio file'), {
      target: { files: [new File(['audio'], 'long.mp3', { type: 'audio/mpeg' })] },
    });
    expect(await screen.findByRole('alert')).toHaveTextContent('Starter talking videos can run up to 15 seconds.');
    expect(readAudioDuration).toHaveBeenCalled();
    expect(audioUploads().length).toBe(audioUploadsBefore);

    readAudioDuration.mockResolvedValueOnce(10);
    fireEvent.change(screen.getByLabelText('Audio file'), {
      target: { files: [new File(['audio'], 'line.mp3', { type: 'audio/mpeg' })] },
    });
    const audioGenerate = await screen.findByRole('button', { name: 'Generate · 80 credits' });
    expect(audioGenerate).toBeEnabled();
    const uploaded = screen.getByRole('region', { name: 'Talking' });
    expect(uploaded).toHaveTextContent('line.mp3');
    expect(uploaded).toHaveTextContent('10s');
    invokeGeneration.mockResolvedValueOnce({ data: { videoUrl: 'https://cdn.example/talk.mp4' }, error: null, pending: false });
    fireEvent.click(audioGenerate);
    expect(invokeGeneration).toHaveBeenLastCalledWith('generate-ad-video', expect.objectContaining({
      mode: 'talking',
      tier: 'better',
      duration: 10,
      audioPath: 'path',
      audioBytes: 5,
      characterId: 'char-1',
    }), expect.anything());
    expect(invokeGeneration.mock.calls.at(-1)?.[1]).not.toHaveProperty('script');
    expect(await screen.findByLabelText('Generated video')).toBeInTheDocument();
  });
});

describe('Edit as Ad', () => {
  beforeEach(() => {
    libraryState.assets = [];
    libraryState.isLoading = false;
    libraryState.isError = false;
    planState.current = 'pro';
    planState.balance = { spentMonth: 12, monthlyAllowance: 2000, dailyCap: 400, plan: 'pro' };
    remembered.id = '';
    characterState.list = [];
    invokeGeneration.mockReset();
    generationDone.mockReset();
    vi.mocked(uploadAttachment).mockClear();
    takePendingEditorUpload();
    invokeGeneration.mockResolvedValue({
      data: { imageUrl: 'https://cdn.example/out.png', images: ['https://cdn.example/out.png'] },
      error: null,
      pending: false,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function generateImage() {
    fireEvent.change(screen.getByRole('textbox', { name: 'Describe an image' }), { target: { value: 'A glass bottle' } });
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }));
    await screen.findByRole('button', { name: 'Edit as Ad' });
  }

  it('opens a photo result in the editor', async () => {
    renderTrackedPage();
    fireEvent.click(screen.getByRole('button', { name: 'Size' }));
    fireEvent.click(screen.getByRole('button', { name: /^1:1/ }));
    await generateImage();
    expect(invokeGeneration).toHaveBeenCalledWith('generate-ad-image', expect.objectContaining({
      width: 1080,
      height: 1080,
    }), expect.anything());

    const edit = screen.getByRole('button', { name: 'Edit as Ad' });
    const download = screen.getByRole('button', { name: 'Download' });
    const another = screen.getByRole('button', { name: 'Make another' });
    expect(edit).toHaveClass('w-full');
    expect(edit.className).toContain('bg-[#5c45f5]');
    expect(edit.compareDocumentPosition(download) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(download.compareDocumentPosition(another) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    let finish: (value: Response) => void = () => {};
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(
      () => new Promise((resolve) => { finish = resolve; }),
    );
    const setPending = vi.spyOn(designHome, 'setPendingEditorUpload');

    fireEvent.click(edit);
    expect(await screen.findByRole('button', { name: 'Opening editor…' })).toBeDisabled();

    finish({
      ok: true,
      blob: async () => new Blob(['img'], { type: '' }),
    } as Response);

    await screen.findByText(/preset=instagramSquare/);
    expect(screen.getByTestId('studio-location').textContent).toBe(editorStartUrl({
      preset: 'instagramSquare',
      mode: 'photo',
      upload: true,
    }));
    expect(fetchMock).toHaveBeenCalledWith('https://cdn.example/out.png');
    expect(setPending).toHaveBeenCalledTimes(1);
    const pending = takePendingEditorUpload();
    expect(setPending.mock.calls[0][0]).toBe(pending);
    expect(pending?.type).toBe('image/png');
    expect(pending?.name).toBe('image.png');
  });

  it('opens a video result in the editor', async () => {
    invokeGeneration.mockResolvedValue({ data: { videoUrl: 'https://cdn.example/out.mp4' }, error: null, pending: false });
    renderTrackedPage();
    fireEvent.click(screen.getByRole('tab', { name: 'Video' }));
    fireEvent.click(screen.getByRole('button', { name: 'Video size' }));
    fireEvent.click(screen.getByRole('button', { name: /^1:1/ }));
    const input = document.querySelector('[data-testid="media-photo"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['photo'], 'bottle.jpg', { type: 'image/jpeg' })] } });
    expect(await screen.findByRole('img', { name: 'bottle.jpg' })).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Describe the video' }), { target: { value: 'Bottle on a table' } });
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }));
    expect(await screen.findByLabelText('Generated video')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit as Ad' })).toBeInTheDocument();

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      blob: async () => new Blob(['vid'], { type: '' }),
    } as Response);
    const setPending = vi.spyOn(designHome, 'setPendingEditorUpload');
    fireEvent.click(screen.getByRole('button', { name: 'Edit as Ad' }));

    await screen.findByText(/mode=video/);
    expect(screen.getByTestId('studio-location').textContent).toBe(editorStartUrl({
      preset: 'instagramSquare',
      mode: 'video',
      upload: true,
    }));
    expect(fetchMock).toHaveBeenCalledWith('https://cdn.example/out.mp4');
    expect(setPending).toHaveBeenCalledTimes(1);
    const pending = takePendingEditorUpload();
    expect(pending?.type).toBe('video/mp4');
    expect(pending?.name).toBe('video.mp4');
  });

  it('edits the generated image the user selects', async () => {
    invokeGeneration.mockResolvedValue({
      data: { images: ['https://cdn.example/one.png', 'https://cdn.example/two.png'] },
      error: null,
      pending: false,
    });
    renderTrackedPage();
    await generateImage();
    const first = screen.getByRole('button', { name: 'Generated image 1' });
    const second = screen.getByRole('button', { name: 'Generated image 2' });
    expect(first).toHaveAttribute('aria-pressed', 'true');
    expect(second).toHaveAttribute('aria-pressed', 'false');
    expect(first.className).toContain('ring-[#5c45f5]');
    fireEvent.click(second);
    expect(first).toHaveAttribute('aria-pressed', 'false');
    expect(second).toHaveAttribute('aria-pressed', 'true');
    expect(second.className).toContain('ring-[#5c45f5]');

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      blob: async () => new Blob(['img'], { type: 'image/png' }),
    } as Response);
    const setPending = vi.spyOn(designHome, 'setPendingEditorUpload');
    fireEvent.click(screen.getByRole('button', { name: 'Edit as Ad' }));

    await screen.findByText(/upload=1/);
    expect(fetchMock).toHaveBeenCalledWith('https://cdn.example/two.png');
    expect(setPending).toHaveBeenCalledTimes(1);
    expect(takePendingEditorUpload()?.type).toBe('image/png');
    expect(screen.getByTestId('studio-location').textContent).toBe(editorStartUrl({
      preset: 'instagramPortrait',
      mode: 'photo',
      upload: true,
    }));
  });

  it('shows an error toast when the generated file cannot be opened', async () => {
    renderTrackedPage();
    await generateImage();
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('The file could not be opened.'));
    const setPending = vi.spyOn(designHome, 'setPendingEditorUpload');
    fireEvent.click(screen.getByRole('button', { name: 'Edit as Ad' }));

    expect(await screen.findByText('Could not open in the editor')).toBeInTheDocument();
    expect(screen.getByText('Could not open in the editor').closest('.destructive')).toBeTruthy();
    expect(screen.getByTestId('studio-location').textContent).toBe('/');
    expect(setPending).not.toHaveBeenCalled();
    expect(takePendingEditorUpload()).toBeNull();
    expect(screen.getByRole('button', { name: 'Edit as Ad' })).toBeEnabled();
    expect(screen.queryByText(/\b(kling|veo|runway|gemini|fal-ai|minimax|wan)\b/i)).not.toBeInTheDocument();
  });
});

function libraryFile(overrides: Record<string, unknown>) {
  return {
    user_id: 'user-1',
    file_path: 'user-1/file.png',
    file_url: 'https://cdn.example/file.png',
    thumbnail_url: null,
    file_size: 1200,
    mime_type: 'image/png',
    folder: null,
    tags: [],
    source: 'upload',
    usage_count: 0,
    favorite: false,
    updated_at: '2026-12-01T00:00:00Z',
    ...overrides,
  };
}

function LocationProbe() {
  const location = useLocation();
  return <span data-testid="studio-location">{location.pathname}{location.search}</span>;
}

function renderLibraryPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <LocationProbe />
        <Toaster />
        <CreateMediaPage userId="user-1" onClose={vi.fn()} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Ad Studio library drawer', () => {
  beforeEach(() => {
    planState.current = 'pro';
    planState.balance = { spentMonth: 12, monthlyAllowance: 2000, dailyCap: 400, plan: 'pro' };
    remembered.id = '';
    characterState.list = [];
    libraryState.isLoading = false;
    libraryState.isError = false;
    libraryState.refetch.mockReset();
    libraryState.assets = [
      libraryFile({
        id: 'old-image',
        name: 'bottle.png',
        type: 'image',
        file_url: 'https://cdn.example/bottle.png',
        thumbnail_url: 'https://cdn.example/bottle-thumb.png',
        file_path: 'user-1/bottle.png',
        tags: ['marble counter prompt'],
        created_at: '2026-12-01T00:00:00Z',
      }),
      libraryFile({
        id: 'new-video',
        name: 'pan.mp4',
        type: 'video',
        file_url: 'https://cdn.example/pan.mp4',
        thumbnail_url: null,
        mime_type: 'video/mp4',
        tags: ['0:08'],
        created_at: '2026-12-08T00:00:00Z',
      }),
    ];
    invokeGeneration.mockReset();
    vi.mocked(downloadDataUrl).mockClear();
    invokeGeneration.mockResolvedValue({ data: { videoUrl: 'https://cdn.example/out.mp4' }, error: null, pending: false });
  });

  it('opens the library from Ad Studio and filters All, Images, and Videos', () => {
    renderLibraryPage();
    const trigger = screen.getByRole('button', { name: /Library/ });
    expect(trigger).toHaveTextContent('2');
    fireEvent.click(trigger);

    const drawer = screen.getByRole('dialog', { name: 'Library' });
    const names = within(drawer).getAllByTestId('library-asset-name').map((item) => item.textContent);
    expect(names).toEqual(['pan.mp4', 'bottle.png']);
    expect(within(drawer).getByText('0:08')).toBeInTheDocument();
    expect(within(drawer).getAllByRole('link', { name: 'Open full Media Library' })[0]).toHaveAttribute('href', '/media-library');

    fireEvent.click(within(drawer).getByRole('tab', { name: 'Images' }));
    expect(within(drawer).getAllByTestId('library-asset-name').map((item) => item.textContent)).toEqual(['bottle.png']);
    expect(within(drawer).queryByText('pan.mp4')).not.toBeInTheDocument();

    fireEvent.click(within(drawer).getByRole('tab', { name: 'Videos' }));
    expect(within(drawer).getAllByTestId('library-asset-name').map((item) => item.textContent)).toEqual(['pan.mp4']);

    fireEvent.click(within(drawer).getByRole('tab', { name: 'All' }));
    fireEvent.change(within(drawer).getByRole('textbox', { name: 'Search library' }), { target: { value: 'marble counter' } });
    expect(within(drawer).getAllByTestId('library-asset-name').map((item) => item.textContent)).toEqual(['bottle.png']);
  });

  it('previews an image and a video without leaving Ad Studio', () => {
    renderLibraryPage();
    fireEvent.click(screen.getByRole('button', { name: /Library/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Preview bottle.png' }));
    const imagePreview = screen.getByRole('dialog', { name: 'bottle.png' });
    expect(within(imagePreview).getByRole('img', { name: 'bottle.png' })).toHaveAttribute('src', 'https://cdn.example/bottle.png');
    fireEvent.click(within(imagePreview).getByRole('button', { name: 'Close' }));
    expect(screen.getByRole('dialog', { name: 'Library' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'bottle.png' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Preview pan.mp4' }));
    const videoPreview = screen.getByRole('dialog', { name: 'pan.mp4' });
    const playback = within(videoPreview).getByLabelText('Preview pan.mp4');
    expect(playback.tagName).toBe('VIDEO');
    expect(playback).toHaveAttribute('controls');
    expect(document.querySelector('[data-testid="ad-studio-library-drawer"]')).toBeTruthy();
    expect(screen.getByTestId('studio-location')).toHaveTextContent('/');
  });

  it('uses a library image in Studio without clearing the prompt', async () => {
    renderLibraryPage();
    const prompt = screen.getByRole('textbox', { name: 'Describe an image' });
    fireEvent.change(prompt, { target: { value: 'A glass bottle on marble' } });
    fireEvent.click(screen.getByRole('button', { name: /Library/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Use bottle.png in Studio' }));

    expect(screen.getByRole('textbox', { name: 'Describe an image' })).toHaveValue('A glass bottle on marble');
    expect(screen.getByRole('tab', { name: 'Image' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('combobox', { name: 'Character' })).toHaveValue('');
    expect(screen.queryByRole('dialog', { name: 'Library' })).not.toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'bottle.png' })).toBeInTheDocument();
    expect(await screen.findByText('Added as an image reference')).toBeInTheDocument();
  });

  it('attaches a library image as the video start frame and keeps the prompt', async () => {
    renderLibraryPage();
    fireEvent.click(screen.getByRole('tab', { name: 'Video' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Describe the video' }), { target: { value: 'Slow pan across the bottle' } });
    fireEvent.click(screen.getByRole('button', { name: /Library/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Use bottle.png in Studio' }));

    expect(screen.getByRole('textbox', { name: 'Describe the video' })).toHaveValue('Slow pan across the bottle');
    expect(screen.getByRole('tab', { name: 'Video' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('img', { name: 'bottle.png' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Library' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Generate' }));
    expect(invokeGeneration).toHaveBeenCalledWith('generate-ad-video', expect.objectContaining({
      firstFrame: 'https://cdn.example/bottle.png',
    }), expect.anything());
    const body = invokeGeneration.mock.calls[0][1] as { prompt: string };
    expect(body.prompt).toContain('Slow pan across the bottle');
    expect(await screen.findByLabelText('Generated video')).toBeInTheDocument();
  });

  it('downloads a file and opens it in the editor', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      blob: async () => new Blob(['img'], { type: 'image/png' }),
    } as Response);
    renderLibraryPage();
    fireEvent.click(screen.getByRole('button', { name: /Library/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Download bottle.png' }));
    expect(downloadDataUrl).toHaveBeenCalledWith('https://cdn.example/bottle.png', 'bottle.png');

    fireEvent.click(screen.getByRole('button', { name: 'Open bottle.png in Editor' }));
    await screen.findByText(/visual-editor/);
    expect(screen.getByTestId('studio-location')).toHaveTextContent('/visual-editor?preset=instagramPortrait&upload=1');
    const pending = takePendingEditorUpload();
    expect(pending?.name).toBe('bottle.png');
    expect(pending?.type).toBe('image/png');
    fetchMock.mockRestore();
  });

  it('shows a shimmer while the library loads and an empty state when it is empty', () => {
    libraryState.isLoading = true;
    libraryState.assets = [];
    const view = renderLibraryPage();
    fireEvent.click(screen.getByRole('button', { name: 'Library' }));
    const loading = screen.getByTestId('library-loading');
    expect(loading.querySelector('.adv-shimmer')).toBeTruthy();
    expect(screen.queryByTestId('library-asset-name')).not.toBeInTheDocument();

    view.unmount();
    libraryState.isLoading = false;
    libraryState.assets = [];
    renderLibraryPage();
    fireEvent.click(screen.getByRole('button', { name: 'Library' }));
    expect(screen.getByText('No images or videos yet')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Open full Media Library' }).length).toBeGreaterThan(0);
  });

  it('attaches a library video as the copy-motion reference and prices Best at 22 credits a second', () => {
    characterState.list = [{ id: 'char-1', name: 'Mira Sol', kind: 'person', brandLabel: null, portraitUrl: 'https://cdn.example/mira.png' }];
    renderLibraryPage();
    fireEvent.click(screen.getByRole('tab', { name: 'Video' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Copy motion' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Character' }), { target: { value: 'char-1' } });
    const panel = screen.getByRole('region', { name: 'Copy motion' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Library' }));
    fireEvent.click(screen.getByRole('button', { name: 'Use pan.mp4 in Studio' }));
    expect(panel).toHaveTextContent('pan.mp4');
    expect(panel).toHaveTextContent('8s');
    expect(screen.getByRole('button', { name: 'Generate · 80 credits' })).toBeEnabled();
    fireEvent.click(within(panel).getByRole('button', { name: 'Best' }));
    expect(screen.getByRole('button', { name: 'Generate · 176 credits' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Generate · 176 credits' }));
    expect(invokeGeneration).toHaveBeenCalledWith('generate-ad-video', expect.objectContaining({
      mode: 'motion',
      tier: 'best',
      duration: 8,
      characterOrientation: 'image',
      keepOriginalSound: true,
      videoPath: 'user-1/file.png',
      videoUrl: 'https://cdn.example/pan.mp4',
    }), expect.anything());
  });
});
