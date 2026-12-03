import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const invokeGeneration = vi.hoisted(() => vi.fn());

vi.mock('@/services/billing/invokeGeneration', async () => {
  const actual = await vi.importActual<typeof import('@/services/billing/invokeGeneration')>('@/services/billing/invokeGeneration');
  return { ...actual, invokeGeneration };
});

vi.mock('@/hooks/usePlan', () => ({
  usePlan: () => ({ currentPlan: 'pro', loading: false, creditBalance: null, subscription: null, refresh: vi.fn() }),
}));

import { AdVideoFlow } from './AdVideoFlow';

function bodyAt(index: number) {
  return invokeGeneration.mock.calls[index][1] as Record<string, unknown>;
}

function expectPair(body: Record<string, unknown>, marker: string) {
  const key = String(body.scopeKey);
  const stable = key.slice(0, key.lastIndexOf(':'));
  expect(body.idempotencyKey).toBe(key);
  expect(key).not.toBe(stable);
  expect(stable.includes(marker)).toBe(true);
  return key;
}

function renderFlow(props: Partial<React.ComponentProps<typeof AdVideoFlow>> = {}) {
  return render(
    <AdVideoFlow
      configured={{}}
      onPlace={vi.fn()}
      referenceUrls={['https://cdn.example/shoe.jpg']}
      {...props}
    />,
  );
}

describe('Ad video flow attempt keys', () => {
  beforeEach(() => {
    localStorage.removeItem('advista.director.current');
    localStorage.removeItem('advista.director.plans');
    invokeGeneration.mockReset();
  });

  it('sends a new frame scope per attempt and reuses it while that frame is rendering', async () => {
    invokeGeneration.mockResolvedValue({ data: null, error: null, pending: true });
    renderFlow();
    fireEvent.click(screen.getByRole('button', { name: '3 shots' }));
    const frame = () => screen.getAllByRole('button', { name: 'Generate' })[0];
    fireEvent.click(frame());
    await waitFor(() => expect(invokeGeneration).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(frame()).toBeEnabled());
    expect(invokeGeneration.mock.calls[0][0]).toBe('generate-ad-image');
    const first = expectPair(bodyAt(0), ':frame:');

    fireEvent.click(frame());
    await waitFor(() => expect(invokeGeneration).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(frame()).toBeEnabled());
    expect(bodyAt(1).scopeKey).toBe(first);

    invokeGeneration.mockResolvedValueOnce({ data: { imageUrl: 'https://cdn.example/frame.png' }, error: null, pending: false });
    fireEvent.click(frame());
    await waitFor(() => expect(invokeGeneration).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(frame()).toBeEnabled());
    fireEvent.click(frame());
    await waitFor(() => expect(invokeGeneration).toHaveBeenCalledTimes(4));
    const next = expectPair(bodyAt(3), ':frame:');
    expect(next).not.toBe(first);
  });

  it('sends a new film scope per attempt and reuses it while the film is rendering', async () => {
    invokeGeneration.mockResolvedValue({ data: { requestId: 'job-1' }, error: null, pending: true });
    renderFlow();
    fireEvent.click(screen.getByRole('button', { name: '3 shots' }));
    const create = () => screen.getByTestId('ad-generate');
    fireEvent.click(create());
    await waitFor(() => expect(invokeGeneration).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(create()).toBeEnabled());
    expect(invokeGeneration.mock.calls[0][0]).toBe('generate-ad-video');
    const first = expectPair(bodyAt(0), ':film');

    fireEvent.click(create());
    await waitFor(() => expect(invokeGeneration).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(create()).toBeEnabled());
    expect(bodyAt(1).scopeKey).toBe(first);

    invokeGeneration.mockResolvedValueOnce({ data: { videoUrl: 'https://cdn.example/out.mp4' }, error: null, pending: false });
    fireEvent.click(create());
    await waitFor(() => expect(invokeGeneration).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(create()).toBeEnabled());
    fireEvent.click(create());
    await waitFor(() => expect(invokeGeneration).toHaveBeenCalledTimes(4));
    expect(expectPair(bodyAt(3), ':film')).not.toBe(first);
  });

  it('sends a distinct scope for each shot clip', async () => {
    invokeGeneration.mockResolvedValue({ data: { videoUrl: 'https://cdn.example/out.mp4' }, error: null, pending: false });
    renderFlow({ referenceUrls: [], selectedUrl: 'https://cdn.example/shoe.jpg' });
    fireEvent.click(screen.getByRole('button', { name: 'Canvas' }));
    fireEvent.click(screen.getByRole('button', { name: '3 shots' }));
    fireEvent.click(screen.getByRole('button', { name: 'A clip per shot' }));
    fireEvent.click(screen.getByTestId('ad-generate'));
    await waitFor(() => expect(invokeGeneration).toHaveBeenCalledTimes(3));
    const keys = invokeGeneration.mock.calls.map((call) => {
      expect(call[0]).toBe('generate-ad-video');
      return expectPair(call[1] as Record<string, unknown>, ':shot:');
    });
    expect(new Set(keys).size).toBe(keys.length);
  });
});
