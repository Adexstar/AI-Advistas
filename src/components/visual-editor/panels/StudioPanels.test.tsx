import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const invokeGeneration = vi.hoisted(() => vi.fn());

vi.mock('@/services/billing/invokeGeneration', async () => {
  const actual = await vi.importActual<typeof import('@/services/billing/invokeGeneration')>('@/services/billing/invokeGeneration');
  return { ...actual, invokeGeneration };
});

vi.mock('@/services/templates/publishLibrary', () => ({
  loadLibraryTemplates: vi.fn(async () => []),
}));

vi.mock('@/hooks/usePlan', () => ({
  usePlan: () => ({ currentPlan: 'pro', loading: false, creditBalance: null, subscription: null, refresh: vi.fn() }),
}));

vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }));

import { generationDone } from '@/services/billing/invokeGeneration';
import { AIStudioPanel, TemplatesPanel } from './StudioPanels';

function renderTemplates() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <TemplatesPanel onUse={vi.fn()} />
    </QueryClientProvider>,
  );
}

function bodyAt(index: number) {
  return invokeGeneration.mock.calls[index][1] as Record<string, unknown>;
}

function expectPair(body: Record<string, unknown>, stable: string) {
  expect(body.scopeKey).toBe(body.idempotencyKey);
  expect(body.scopeKey).not.toBe(stable);
  expect(String(body.scopeKey).startsWith(`${stable}:`)).toBe(true);
}

async function generatePicture() {
  fireEvent.click(screen.getByRole('button', { name: 'Template filters' }));
  const item = await screen.findByRole('button', { name: 'Generate a picture' });
  fireEvent.click(item);
}

describe('template search generation', () => {
  beforeEach(() => {
    invokeGeneration.mockReset();
    generationDone('search-image:A red shoe on white marble');
  });

  it('sends a new scope for each picture and reuses it while that attempt is open', async () => {
    const prompt = 'A red shoe on white marble';
    const stable = `search-image:${prompt}`;
    invokeGeneration.mockResolvedValue({ data: null, error: null, pending: true });
    renderTemplates();
    fireEvent.change(screen.getByRole('textbox', { name: 'Search Instagram Post (4:5) templates' }), { target: { value: prompt } });
    await generatePicture();
    await waitFor(() => expect(invokeGeneration).toHaveBeenCalledTimes(1));
    expect(invokeGeneration.mock.calls[0][0]).toBe('generate-ad-image');
    expectPair(bodyAt(0), stable);

    await generatePicture();
    await waitFor(() => expect(invokeGeneration).toHaveBeenCalledTimes(2));
    expect(bodyAt(1).scopeKey).toBe(bodyAt(0).scopeKey);
    expect(bodyAt(1).idempotencyKey).toBe(bodyAt(0).idempotencyKey);

    invokeGeneration.mockResolvedValueOnce({ data: { imageUrl: 'https://cdn.example/out.png' }, error: null, pending: false });
    await generatePicture();
    await waitFor(() => expect(invokeGeneration).toHaveBeenCalledTimes(3));
    await generatePicture();
    await waitFor(() => expect(invokeGeneration).toHaveBeenCalledTimes(4));
    expectPair(bodyAt(3), stable);
    expect(bodyAt(3).scopeKey).not.toBe(bodyAt(0).scopeKey);
  });
});

describe('AI Studio panel generation', () => {
  beforeEach(() => {
    invokeGeneration.mockReset();
    generationDone('panel:images:A red shoe on white marble');
    generationDone('panel:videos:A red shoe on white marble');
  });

  it('explains a disabled Generate button and keeps session thumbs on a dark checker', async () => {
    invokeGeneration.mockResolvedValue({ data: { imageUrl: 'https://cdn.example/white.png' }, error: null, pending: false });
    render(<AIStudioPanel canvas={null} />);
    expect(screen.getByTestId('panel-artwork-hint')).toHaveTextContent(/Text tool/);
    expect(screen.getByTestId('panel-artwork-hint').textContent?.toLowerCase()).not.toMatch(/kling|veo|runway|openai|gemini|flux|seedream/);
    const create = screen.getByRole('button', { name: /Generate image/ });
    expect(create).toBeDisabled();
    expect(screen.getByTestId('panel-generate-hint')).toHaveTextContent('Enter at least 5 words describing the artwork.');
    fireEvent.change(screen.getByPlaceholderText('Enter 5+ words to describe...'), { target: { value: 'A red shoe on white marble' } });
    fireEvent.click(screen.getByRole('button', { name: /Generate image/ }));
    const thumbs = await screen.findAllByTestId('studio-session-thumb');
    expect(thumbs.length).toBeGreaterThan(0);
    expect(thumbs[0].className).toContain('bg-zinc-900');
    expect(thumbs[0].className).toContain('studio-session-thumb');
    expect(thumbs[0].querySelector('img')).toHaveAttribute('src', 'https://cdn.example/white.png');
  });

  it('sends a new image scope per attempt', async () => {
    const prompt = 'A red shoe on white marble';
    const stable = `panel:images:${prompt}`;
    invokeGeneration.mockResolvedValue({ data: { imageUrl: 'https://cdn.example/out.png' }, error: null, pending: false });
    render(<AIStudioPanel canvas={null} />);
    fireEvent.change(screen.getByPlaceholderText('Enter 5+ words to describe...'), { target: { value: prompt } });
    const create = () => screen.getByRole('button', { name: /Generate image/ });
    fireEvent.click(create());
    await waitFor(() => expect(invokeGeneration).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(create()).toBeEnabled());
    expect(invokeGeneration.mock.calls[0][0]).toBe('generate-ad-image');
    expectPair(bodyAt(0), stable);

    fireEvent.click(create());
    await waitFor(() => expect(invokeGeneration).toHaveBeenCalledTimes(2));
    expectPair(bodyAt(1), stable);
    expect(bodyAt(1).scopeKey).not.toBe(bodyAt(0).scopeKey);
  });

  it('sends a new video scope per attempt and reuses it while rendering', async () => {
    const prompt = 'A red shoe on white marble';
    const stable = `panel:videos:${prompt}`;
    const selected = { type: 'image', src: 'https://cdn.example/shoe.jpg', getSrc: () => 'https://cdn.example/shoe.jpg' };
    invokeGeneration.mockResolvedValueOnce({ data: { requestId: 'job-1' }, error: null, pending: true });
    render(<AIStudioPanel canvas={null} selected={selected} />);
    fireEvent.click(screen.getByRole('button', { name: 'Videos' }));
    fireEvent.change(screen.getByPlaceholderText('Enter 5+ words to describe...'), { target: { value: prompt } });
    const create = () => screen.getByRole('button', { name: /Generate video/ });
    fireEvent.click(create());
    await waitFor(() => expect(invokeGeneration).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(create()).toBeEnabled());
    expect(invokeGeneration.mock.calls[0][0]).toBe('generate-ad-video');
    expectPair(bodyAt(0), stable);
    expect(bodyAt(0).firstFrame).toBe('https://cdn.example/shoe.jpg');

    fireEvent.click(create());
    await waitFor(() => expect(invokeGeneration).toHaveBeenCalledTimes(2));
    expect(bodyAt(1).scopeKey).toBe(bodyAt(0).scopeKey);
  });
});
