import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { MESSAGES } from '@/services/billing/lockedPlan';

const planState = vi.hoisted(() => ({ current: 'pro' }));
const invokeGeneration = vi.hoisted(() => vi.fn());
const generationDone = vi.hoisted(() => vi.fn());
const remembered = vi.hoisted(() => ({ id: '' }));

vi.mock('@/hooks/usePlan', () => ({
  usePlan: () => ({ currentPlan: planState.current, loading: false }),
}));

vi.mock('@/lib/adStudio/providers', () => ({
  useProviders: () => ({ data: { known: true, text: true, image: true, video: true, raw: { fal: true } } }),
  fetchProviders: async () => ({ known: true, text: true, image: true, video: true, raw: { fal: true } }),
  summarizeProviders: () => ({ known: true, text: true, image: true, video: true, raw: { fal: true } }),
}));

vi.mock('@/services/billing/invokeGeneration', () => ({
  invokeGeneration,
  generationDone,
  generationKey: (scope: string) => `${scope}:key`,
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

import { CreateMediaPage } from './CreateMediaPage';
import AdStudio from '@/pages/AdStudio';

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <CreateMediaPage userId="user-1" onClose={vi.fn()} />
    </QueryClientProvider>,
  );
}

describe('Create image or video page', () => {
  beforeEach(() => {
    planState.current = 'pro';
    remembered.id = '';
    invokeGeneration.mockReset();
    generationDone.mockReset();
    invokeGeneration.mockResolvedValue({ data: { imageUrl: 'https://cdn.example/out.png', images: ['https://cdn.example/out.png'] }, error: null, pending: false });
  });

  it('matches the approved page and does not invent the removed controls', async () => {
    renderPage();
    expect(screen.getByRole('heading', { name: /Create an image/ })).toHaveTextContent('or a video.');
    expect(screen.getByRole('tab', { name: 'Image' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Video' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Audio|Playground|Full ad/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Playground|Full ad|Start from a recipe|FLUX|Kling|MiniMax|fal-ai/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Quality' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add a photo or a video' })).not.toBeInTheDocument();
    expect(screen.getByTestId('media-credits')).toHaveTextContent('This uses 1 credit.');

    fireEvent.click(screen.getByRole('button', { name: 'Number of images' }));
    fireEvent.click(screen.getByRole('button', { name: '4 images' }));
    expect(screen.getByTestId('media-credits')).toHaveTextContent('This uses 4 credits.');

    fireEvent.click(screen.getByRole('button', { name: 'Style' }));
    expect(screen.getByRole('button', { name: 'UGC' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Vivid' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'UGC' }));

    fireEvent.change(screen.getByRole('textbox', { name: 'Describe an image' }), { target: { value: 'A glass bottle' } });
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }));
    expect(invokeGeneration).toHaveBeenCalledWith('generate-ad-image', expect.objectContaining({
      count: 4,
      width: 1080,
      height: 1350,
      textInImage: false,
      idempotencyKey: 'create-media:image:key',
      scopeKey: 'create-media:image',
    }), expect.anything());
    const body = invokeGeneration.mock.calls[0][1] as Record<string, unknown>;
    expect(body).not.toHaveProperty('references');
    expect(body.prompt).toEqual(expect.stringContaining('Handheld, first-person'));
    expect(await screen.findByRole('img', { name: 'Generated image' })).toHaveAttribute('src', 'https://cdn.example/out.png');
    expect(screen.getByRole('button', { name: 'Download' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Make another' })).toBeInTheDocument();
    expect(screen.queryByText(/Open in Visual Editor/i)).not.toBeInTheDocument();
  });

  it('blocks a video that has no photo and no video', () => {
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'Video' }));
    expect(screen.getByTestId('media-note')).toHaveTextContent(MESSAGES.noMedia);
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
    expect(await screen.findByTestId('media-credits')).toHaveTextContent('This uses 30 credits.');
    expect(screen.getByTestId('media-summary')).toHaveTextContent('Good · 5s · 720p · one photo');
    fireEvent.change(screen.getByRole('textbox', { name: 'Describe the video' }), { target: { value: 'Bottle on a table' } });
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }));
    expect(invokeGeneration).toHaveBeenCalledWith('generate-ad-video', expect.objectContaining({
      tier: 'good',
      resolution: '720p',
      duration: 5,
      firstFrame: 'https://cdn.example/bottle.jpg',
    }), expect.anything());
    expect(await screen.findByLabelText('Generated video')).toBeInTheDocument();
  });

  it('locks Best, 720p, and long clips on Free', () => {
    planState.current = 'free';
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'Video' }));
    fireEvent.click(screen.getByRole('button', { name: 'Quality' }));
    expect(screen.getByRole('button', { name: /Best/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Better/ })).toBeDisabled();
    expect(screen.getByText('Best is available on Pro.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close Quality' }));
    fireEvent.click(screen.getByRole('button', { name: 'Resolution' }));
    expect(screen.getByRole('button', { name: /720p/ })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Close Resolution' }));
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
    expect(screen.getByRole('button', { name: 'Add files' })).toBeInTheDocument();
    expect(screen.getByText('A vertical video built from scenes on the timeline.')).toBeInTheDocument();
    const button = screen.getByRole('button', { name: 'Create image or video' });
    expect(button.compareDocumentPosition(screen.getByText('A vertical video built from scenes on the timeline.')) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(0);
    fireEvent.click(button);
    const page = screen.getByTestId('create-media-page');
    expect(within(page).getByRole('heading', { name: /Create an image/ })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /What ad are we making today/ })).not.toBeInTheDocument();
    fireEvent.click(within(page).getByRole('button', { name: 'Close' }));
    expect(screen.getByRole('heading', { name: /What ad are we making today/ })).toBeInTheDocument();
  });
});
