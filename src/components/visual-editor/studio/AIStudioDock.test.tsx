import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { creditResetLabel, creditShortfallText, dailyResetLabel } from '@/components/ad-studio/CreateMediaPage';

const planState = vi.hoisted(() => ({
  current: 'pro',
  balance: { spentMonth: 48, monthlyAllowance: 2000, dailyCap: 400, plan: 'pro' } as null | { spentMonth: number; monthlyAllowance: number; dailyCap: number; spentDay?: number; remainingDay?: number; remainingMonth?: number; plan: string },
  refresh: vi.fn(),
}));
const invokeGeneration = vi.hoisted(() => vi.fn());
const characterState = vi.hoisted(() => ({ list: [] as Array<{ id: string; name: string; kind: 'person' | 'mascot' | 'product'; brandLabel: string | null; portraitUrl?: string | null }> }));
const uploadAttachment = vi.hoisted(() => vi.fn());

vi.mock('@/hooks/useCharacters', () => ({
  useCharacters: () => ({ data: characterState.list, isLoading: false, isError: false, refetch: vi.fn() }),
}));

vi.mock('@/hooks/usePlan', () => ({
  usePlan: () => ({ currentPlan: planState.current, loading: false, creditBalance: planState.balance, subscription: null, refresh: planState.refresh }),
}));

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 'user-1' }, session: null, loading: false }),
}));

vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }));

vi.mock('@/lib/adStudio/providers', () => ({
  useProviders: () => ({ data: { known: true, text: true, image: true, video: true, raw: { fal: true } } }),
}));

vi.mock('@/services/billing/invokeGeneration', () => ({
  invokeGeneration,
  generationDone: vi.fn(),
  generationAttempt: (scope: string) => ({ idempotencyKey: `${scope}:key`, scopeKey: `${scope}:key` }),
  resumeBody: (_scope: string, fresh: Record<string, unknown>) => fresh,
  keepWatching: () => ({ continueWhile: () => true }),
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

vi.mock('@/lib/adStudio/uploads', async () => {
  const actual = await vi.importActual<typeof import('@/lib/adStudio/uploads')>('@/lib/adStudio/uploads');
  return { ...actual, uploadAttachment };
});

import { AIStudioDock } from './AIStudioDock';

function renderDock(props: { initialCharacterId?: string; initialMode?: 'image' | 'video'; initialMotion?: boolean; initialTalking?: boolean; onOpenText?: () => void } = {}) {
  return render(
    <MemoryRouter>
      <AIStudioDock
        canvasWidth={1080}
        canvasHeight={1080}
        onAddImage={vi.fn()}
        onAddVideo={vi.fn()}
        onClose={vi.fn()}
        {...props}
      />
    </MemoryRouter>,
  );
}

async function chooseVideo() {
  fireEvent.click(screen.getByRole('button', { name: 'Generation mode' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Video' }));
}

describe('AI Studio dock', () => {
  beforeEach(() => {
    planState.current = 'pro';
    planState.balance = { spentMonth: 48, monthlyAllowance: 2000, dailyCap: 400, plan: 'pro' };
    characterState.list = [];
    invokeGeneration.mockReset();
    planState.refresh.mockReset();
    invokeGeneration.mockResolvedValue({ data: { imageUrl: 'https://cdn.example/out.png', images: ['https://cdn.example/out.png'] }, error: null, pending: false });
    readVideoDuration.mockReset();
    readVideoDuration.mockResolvedValue(6);
    uploadAttachment.mockReset();
    uploadAttachment.mockImplementation(async (_userId: string, file: File, kind: string) => ({
      id: 'uploaded',
      kind,
      name: file.name,
      url: kind === 'video' ? 'https://cdn.example/clip.mp4' : 'https://cdn.example/brush.jpg',
      path: 'path',
      mime: file.type,
    }));
    vi.stubGlobal('URL', { ...URL, createObjectURL: () => 'blob:brush', revokeObjectURL: () => {} });
  });

  it('renders the image composer without references or model names', () => {
    renderDock();
    const dock = screen.getByTestId('ai-studio-dock');
    expect(screen.getByRole('heading', { name: 'AI Studio' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Studio product photo' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add a photo or video' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('studio-photo-input')).not.toBeInTheDocument();
    expect(screen.getByTestId('studio-create')).toHaveTextContent('Generate · 1 credit');
    expect(screen.getByTestId('studio-credits')).toHaveTextContent('2% used · Consumes 1%');
    expect(screen.getByTestId('studio-daily-credits')).toHaveTextContent('400 of 400 left today');
    expect(screen.getByTestId('studio-daily-reset')).toHaveTextContent(dailyResetLabel());
    expect(screen.getByText(creditResetLabel())).toBeInTheDocument();
    expect(dock.textContent?.toLowerCase()).not.toMatch(/kling|veo|runway|fal|endpoint|\bauto\b/);
  });

  it('points headlines to the Text tool and explains a disabled Generate button', () => {
    const onOpenText = vi.fn();
    renderDock({ onOpenText });
    const hint = screen.getByTestId('studio-artwork-hint');
    expect(hint).toHaveTextContent('Generates artwork and backgrounds');
    expect(hint).toHaveTextContent('Text tool');
    expect(hint.textContent?.toLowerCase()).not.toMatch(/kling|veo|runway|openai|gemini|flux|seedream|endpoint/);
    fireEvent.click(screen.getByTestId('studio-open-text'));
    expect(onOpenText).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('studio-create')).toBeDisabled();
    expect(screen.getByTestId('studio-create')).toHaveAttribute('title', 'Enter a prompt describing the artwork.');
    expect(screen.getByTestId('studio-generate-hint')).toHaveTextContent('Enter a prompt describing the artwork.');
  });

  it('explains insufficient credits on the Generate button', () => {
    planState.balance = {
      spentMonth: 2000,
      monthlyAllowance: 2000,
      dailyCap: 400,
      spentDay: 0,
      remainingDay: 400,
      remainingMonth: 0,
      plan: 'pro',
    };
    renderDock();
    fireEvent.click(screen.getByRole('button', { name: 'Studio product photo' }));
    expect(screen.getByTestId('studio-create')).toBeDisabled();
    expect(screen.getByTestId('studio-generate-hint')).toHaveTextContent('Not enough credits for this generation.');
    expect(screen.getByTestId('studio-credit-shortfall')).toHaveTextContent('Not enough credits this month.');
  });

  it('keeps session artwork on a dark checkerboard', async () => {
    renderDock();
    fireEvent.click(screen.getByRole('button', { name: 'Studio product photo' }));
    fireEvent.click(screen.getByTestId('studio-create'));
    const thumb = await screen.findByTestId('studio-session-thumb');
    expect(thumb.className).toContain('bg-zinc-900');
    expect(thumb.className).toContain('studio-session-thumb');
    expect(thumb.className).toContain('border');
    expect(thumb.querySelector('img')).toHaveAttribute('src', 'https://cdn.example/out.png');
  });

  it('fills the prompt from a chip and generates a text-only image', async () => {
    renderDock();
    fireEvent.click(screen.getByRole('button', { name: 'Studio product photo' }));
    expect(screen.getByLabelText('Prompt')).toHaveValue('A clean product still, even daylight, no text.');
    fireEvent.click(screen.getByTestId('studio-create'));
    expect(invokeGeneration).toHaveBeenCalledWith('generate-ad-image', expect.objectContaining({
      prompt: 'A clean product still, even daylight, no text.',
      count: 1,
      width: 1080,
      height: 1080,
    }), expect.anything());
    const body = invokeGeneration.mock.calls[0][1] as Record<string, unknown>;
    expect(body.scopeKey).toBe(body.idempotencyKey);
    expect(body.scopeKey).not.toBe('editor-image:A clean product still, even daylight, no text.:1');
    expect(body.references).toBeUndefined();
    expect(body.firstFrame).toBeUndefined();
    expect(body.videoUrl).toBeUndefined();
    expect(await screen.findByRole('button', { name: 'Add to canvas' })).toBeInTheDocument();
  });

  it('says the credits were returned and refreshes the balance', async () => {
    invokeGeneration.mockResolvedValue({
      data: { status: 'refunded', code: 'refunded', creditsReturned: 1 },
      error: 'Generation failed. Your 1 credits were returned.',
      pending: false,
    });
    renderDock();
    fireEvent.click(screen.getByRole('button', { name: 'Studio product photo' }));
    fireEvent.click(screen.getByTestId('studio-create'));
    expect(await screen.findByTestId('studio-error')).toHaveTextContent('Generation failed. Your 1 credits were returned.');
    expect(planState.refresh).toHaveBeenCalled();
  });

  it('refreshes the balance after a successful image and after a failure', async () => {
    renderDock();
    fireEvent.click(screen.getByRole('button', { name: 'Studio product photo' }));
    fireEvent.click(screen.getByTestId('studio-create'));
    expect(await screen.findByRole('button', { name: 'Add to canvas' })).toBeInTheDocument();
    expect(planState.refresh).toHaveBeenCalled();

    planState.refresh.mockClear();
    invokeGeneration.mockResolvedValue({ data: null, error: 'Generation failed', pending: false });
    fireEvent.click(screen.getByTestId('studio-create'));
    expect(await screen.findByTestId('studio-error')).toHaveTextContent('Generation failed');
    expect(planState.refresh).toHaveBeenCalled();
  });

  it('leaves the balance alone while an image is still rendering', async () => {
    invokeGeneration.mockResolvedValue({ data: null, error: null, pending: true });
    renderDock();
    fireEvent.click(screen.getByRole('button', { name: 'Studio product photo' }));
    fireEvent.click(screen.getByTestId('studio-create'));
    expect(await screen.findByText('Still rendering…')).toBeInTheDocument();
    expect(planState.refresh).not.toHaveBeenCalled();
  });

  it('blocks Generate when today is used up and links to billing', () => {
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
    renderDock();
    fireEvent.click(screen.getByRole('button', { name: 'Studio product photo' }));
    expect(screen.getByTestId('studio-daily-credits')).toHaveTextContent('0 of 40 left today');
    expect(screen.getByTestId('studio-daily-reset')).toHaveTextContent(dailyResetLabel());
    expect(screen.getByTestId('studio-create')).toBeDisabled();
    const shortfall = screen.getByTestId('studio-credit-shortfall');
    expect(shortfall).toHaveTextContent(creditShortfallText({ remainingMonth: 60, remainingDay: 0, dailyCap: 40 }));
    expect(shortfall).toHaveTextContent("You've used today's 40 credits.");
    expect(screen.getByRole('link', { name: 'Get more' })).toHaveAttribute('href', '/billing');
    expect(invokeGeneration).not.toHaveBeenCalled();
  });

  it('blocks Generate for the month while today still has room', () => {
    planState.balance = {
      spentMonth: 2000,
      monthlyAllowance: 2000,
      dailyCap: 400,
      spentDay: 0,
      remainingDay: 400,
      remainingMonth: 0,
      plan: 'pro',
    };
    renderDock();
    fireEvent.click(screen.getByRole('button', { name: 'Studio product photo' }));
    expect(screen.getByTestId('studio-daily-credits')).toHaveTextContent('400 of 400 left today');
    expect(screen.getByTestId('studio-create')).toBeDisabled();
    const shortfall = screen.getByTestId('studio-credit-shortfall');
    expect(shortfall).toHaveTextContent('Not enough credits this month.');
    expect(shortfall).not.toHaveTextContent(/today/);
    expect(screen.getByRole('link', { name: 'Get more' })).toHaveAttribute('href', '/billing');
    expect(invokeGeneration).not.toHaveBeenCalled();
  });

  it('blocks video until a reference is added, then prices Best at 720p', async () => {
    renderDock();
    await chooseVideo();
    expect(screen.getByTestId('studio-video-hint')).toHaveTextContent('Add a photo or video first');
    expect(screen.getByTestId('studio-create')).toBeDisabled();
    expect(screen.getByTestId('studio-create')).toHaveTextContent('Generate · 20 credits');
    expect(screen.getByRole('button', { name: 'Add a photo or video' })).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('studio-settings'));
    expect(screen.getByRole('button', { name: /Good/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Better/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Best/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Auto/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Best/ }));
    expect(screen.getByRole('button', { name: '720p' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('button', { name: '480p' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '10s' })).toBeDisabled();
    expect(screen.getByTestId('studio-create')).toHaveTextContent('Generate · 110 credits');

    fireEvent.change(screen.getByTestId('studio-photo-input'), {
      target: { files: [new File(['png'], 'brush.png', { type: 'image/png' })] },
    });
    expect(await screen.findByTestId('studio-reference')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Animate my product photo' }));
    await waitFor(() => expect(screen.getByTestId('studio-create')).toBeEnabled());
    expect(screen.queryByTestId('studio-video-hint')).not.toBeInTheDocument();

    invokeGeneration.mockResolvedValueOnce({ data: { videoUrl: 'https://cdn.example/out.mp4' }, error: null, pending: false });
    fireEvent.click(screen.getByTestId('studio-create'));
    expect(invokeGeneration).toHaveBeenCalledWith('generate-ad-video', expect.objectContaining({
      tier: 'best',
      resolution: '720p',
      duration: 5,
      firstFrame: 'https://cdn.example/brush.jpg',
    }), expect.anything());
    const body = invokeGeneration.mock.calls[0][1] as Record<string, unknown>;
    expect(body.videoUrl).toBeUndefined();
    expect(body).not.toHaveProperty('audio');
    expect(body).not.toHaveProperty('characterId');

    fireEvent.click(screen.getByRole('button', { name: 'Remove brush.png' }));
    expect(screen.queryByTestId('studio-reference')).not.toBeInTheDocument();
    expect(screen.getByTestId('studio-video-hint')).toBeInTheDocument();
    expect(screen.getByTestId('studio-create')).toBeDisabled();
  });

  it('locks Best on Free and Starter and keeps Good selected', async () => {
    for (const plan of ['free', 'starter'] as const) {
      planState.current = plan;
      planState.balance = { spentMonth: 0, monthlyAllowance: plan === 'free' ? 100 : 500, dailyCap: 40, plan };
      const view = renderDock();
      await chooseVideo();
      fireEvent.click(screen.getByTestId('studio-settings'));
      const best = screen.getByRole('button', { name: /Best/ });
      expect(best).toHaveAttribute('aria-disabled', 'true');
      expect(best).toHaveTextContent('Pro');
      expect(best).toHaveAttribute('aria-pressed', 'false');
      fireEvent.click(best);
      expect(screen.getByTestId('best-lock-note')).toHaveTextContent('Best is on Pro');
      expect(screen.getByRole('link', { name: 'Upgrade' })).toHaveAttribute('href', '/billing');
      expect(screen.getByRole('button', { name: /Good/ })).toHaveAttribute('aria-pressed', 'true');
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      view.unmount();
    }
  });

  it('shows an upload failure and the size limit in the studio alert', async () => {
    uploadAttachment.mockRejectedValueOnce(new Error("Uploads aren't set up yet"));
    renderDock();
    await chooseVideo();
    fireEvent.change(screen.getByTestId('studio-photo-input'), {
      target: { files: [new File(['png'], 'brush.png', { type: 'image/png' })] },
    });
    expect(await screen.findByTestId('studio-error')).toHaveTextContent("Uploads aren't set up yet");

    const huge = new File(['x'], 'huge.png', { type: 'image/png' });
    Object.defineProperty(huge, 'size', { value: 51 * 1024 * 1024 });
    fireEvent.change(screen.getByTestId('studio-photo-input'), { target: { files: [huge] } });
    expect(await screen.findByText('huge.png is larger than 50 MB.')).toBeInTheDocument();
    expect(uploadAttachment).toHaveBeenCalledTimes(1);
  });

  it('shows only aspect ratio while image settings are open', () => {
    renderDock();
    fireEvent.click(screen.getByTestId('studio-settings'));
    expect(screen.getByText('Aspect ratio')).toBeInTheDocument();
    expect(screen.queryByText('Quality')).not.toBeInTheDocument();
    expect(screen.queryByText('Duration')).not.toBeInTheDocument();
    expect(screen.queryByText('Resolution')).not.toBeInTheDocument();
    expect(screen.queryByText('Created in this session')).not.toBeInTheDocument();
  });

  it('prices a character still in image mode', () => {
    characterState.list = [{ id: 'char-1', name: 'Mira Sol', kind: 'person', brandLabel: 'Northwind' }];
    renderDock();
    fireEvent.change(screen.getByRole('combobox', { name: 'Character' }), { target: { value: 'char-1' } });
    expect(screen.getByText('This uses 4 credits.')).toBeInTheDocument();
    expect(screen.getByText('Realistic people in these photos are AI-generated.')).toBeInTheDocument();
    expect(screen.getByTestId('studio-create')).toHaveTextContent('Generate · 4 credits');
    fireEvent.change(screen.getByLabelText('Prompt'), { target: { value: 'Holding the bottle' } });
    fireEvent.click(screen.getByTestId('studio-create'));
    expect(invokeGeneration).toHaveBeenCalledWith('generate-character', expect.objectContaining({
      action: 'generate_still',
      character_id: 'char-1',
      scopeKey: 'editor-character:char-1:key',
    }), expect.anything());
    const dock = screen.getByTestId('ai-studio-dock');
    expect(dock.textContent?.toLowerCase()).not.toMatch(/kling|veo|runway|fal|endpoint|\bauto\b/);
  });

  it('animates an approved character frame from video mode', async () => {
    characterState.list = [{ id: 'char-1', name: 'Mira Sol', kind: 'person', brandLabel: 'Northwind', portraitUrl: 'https://cdn.example/mira.png' }];
    renderDock({ initialCharacterId: 'char-1', initialMode: 'video' });
    const steps = await screen.findByRole('region', { name: 'Preview before video' });
    expect(steps).toHaveTextContent('Step 1 — First frame');
    expect(screen.getByText('Preview still uses 4 credits.')).toBeInTheDocument();
    expect(screen.getByText('Realistic people in these photos are AI-generated.')).toBeInTheDocument();
    expect(steps.textContent?.toLowerCase()).not.toMatch(/kling|veo|fal-ai|minimax|endpoint/);
    expect(screen.queryByTestId('studio-video-hint')).not.toBeInTheDocument();
    expect(screen.getByTestId('studio-create')).toBeDisabled();
    expect(screen.getByTestId('studio-create')).toHaveTextContent('Generate · 20 credits');
    fireEvent.change(screen.getByLabelText('Prompt'), { target: { value: 'A slow turn toward the window' } });
    fireEvent.click(screen.getByRole('button', { name: 'Saved portrait' }));
    expect(screen.getByTestId('studio-create')).toBeEnabled();
    invokeGeneration.mockResolvedValueOnce({ data: { videoUrl: 'https://cdn.example/out.mp4' }, error: null, pending: false });
    fireEvent.click(screen.getByTestId('studio-create'));
    expect(invokeGeneration).toHaveBeenCalledWith('generate-ad-video', expect.objectContaining({
      characterId: 'char-1',
      firstFrame: 'https://cdn.example/mira.png',
      tier: 'good',
      duration: 5,
    }), expect.anything());
    expect(JSON.stringify(invokeGeneration.mock.calls[0][1])).not.toMatch(/kling|fal-ai|minimax|veo|endpoint/i);
  });

  it('locks copy motion on Free and prices a starter clip before upload', async () => {
    planState.current = 'free';
    planState.balance = { spentMonth: 0, monthlyAllowance: 100, dailyCap: 40, plan: 'free' };
    const locked = renderDock({ initialMode: 'video', initialMotion: true });
    const panel = screen.getByRole('region', { name: 'Copy motion' });
    expect(screen.getByRole('tab', { name: 'Copy motion' })).toHaveAttribute('aria-selected', 'true');
    expect(panel).toHaveTextContent('Copy motion starts on Starter.');
    expect(within(panel).getByRole('link', { name: 'Upgrade' })).toHaveAttribute('href', '/billing');
    expect(screen.getByTestId('studio-create')).toBeDisabled();
    locked.unmount();

    planState.current = 'starter';
    planState.balance = { spentMonth: 0, monthlyAllowance: 500, dailyCap: 150, plan: 'starter' };
    characterState.list = [{ id: 'char-1', name: 'Mira Sol', kind: 'person', brandLabel: null, portraitUrl: 'https://cdn.example/mira.png' }];
    renderDock({ initialMode: 'video' });
    fireEvent.click(screen.getByRole('tab', { name: 'Copy motion' }));
    expect(screen.getByRole('region', { name: 'Copy motion' })).toHaveTextContent('Starter can copy up to 8 seconds.');
    readVideoDuration.mockResolvedValueOnce(12);
    fireEvent.change(screen.getByLabelText('Reference video'), {
      target: { files: [new File(['clip'], 'long.mp4', { type: 'video/mp4' })] },
    });
    expect(await screen.findByTestId('studio-error')).toHaveTextContent('Starter can copy up to 8 seconds.');
    expect(uploadAttachment).not.toHaveBeenCalled();

    fireEvent.change(screen.getByRole('combobox', { name: 'Character' }), { target: { value: 'char-1' } });
    readVideoDuration.mockResolvedValueOnce(6);
    fireEvent.change(screen.getByLabelText('Reference video'), {
      target: { files: [new File(['clip'], 'move.mp4', { type: 'video/mp4' })] },
    });
    expect(await screen.findByTestId('studio-create')).toHaveTextContent('Generate · 60 credits');
    expect(screen.getByTestId('studio-create')).toBeEnabled();
    fireEvent.click(screen.getByTestId('studio-create'));
    expect(invokeGeneration).toHaveBeenCalledWith('generate-ad-video', expect.objectContaining({
      mode: 'motion',
      tier: 'better',
      duration: 6,
      characterOrientation: 'image',
      keepOriginalSound: true,
      characterId: 'char-1',
      videoPath: 'path',
    }), expect.anything());
  });

  it('locks talking on Free and prices a starter script', async () => {
    planState.current = 'free';
    planState.balance = { spentMonth: 0, monthlyAllowance: 100, dailyCap: 40, plan: 'free' };
    const locked = renderDock({ initialMode: 'video', initialTalking: true });
    const panel = screen.getByRole('region', { name: 'Talking' });
    expect(screen.getByRole('tab', { name: 'Talking' })).toHaveAttribute('aria-selected', 'true');
    expect(panel).toHaveTextContent('Talking UGC videos start on Starter.');
    expect(within(panel).getByRole('link', { name: 'Upgrade' })).toHaveAttribute('href', '/billing');
    expect(screen.getByTestId('studio-create')).toBeDisabled();
    expect(panel.textContent).not.toMatch(/kokoro|kling|fal-ai|avatar/i);
    locked.unmount();

    planState.current = 'starter';
    planState.balance = { spentMonth: 0, monthlyAllowance: 500, dailyCap: 150, plan: 'starter' };
    characterState.list = [{ id: 'char-1', name: 'Mira Sol', kind: 'person', brandLabel: null, portraitUrl: 'https://cdn.example/mira.png' }];
    renderDock({ initialMode: 'video' });
    fireEvent.click(screen.getByRole('tab', { name: 'Talking' }));
    expect(screen.getByRole('region', { name: 'Talking' })).toHaveTextContent('Starter talking videos can run up to 15 seconds.');
    fireEvent.change(screen.getByRole('combobox', { name: 'Character' }), { target: { value: 'char-1' } });
    fireEvent.click(screen.getByRole('tab', { name: 'Upload audio' }));
    expect(screen.queryByRole('textbox', { name: 'Script' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Write script' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Script' }), { target: { value: 'a'.repeat(30) } });
    expect(screen.getByTestId('studio-create')).toHaveTextContent('Generate · 16 credits');
    expect(screen.getByTestId('studio-create')).toBeEnabled();
    fireEvent.click(screen.getByTestId('studio-create'));
    expect(invokeGeneration).toHaveBeenCalledWith('generate-ad-video', expect.objectContaining({
      mode: 'talking',
      tier: 'better',
      duration: 2,
      voiceId: 'warm-female',
      characterId: 'char-1',
    }), expect.anything());
  });
});
