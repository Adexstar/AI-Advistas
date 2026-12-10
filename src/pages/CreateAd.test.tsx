import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';

const state = vi.hoisted(() => ({
  campaign: null as Record<string, unknown> | null,
  inserts: [] as Record<string, unknown>[],
  updates: [] as Record<string, unknown>[],
  invoke: vi.fn(),
}));

const creatives = vi.hoisted(() => ({
  get: vi.fn(),
  list: vi.fn(async () => []),
  save: vi.fn(async () => ({ id: 'creative-1' })),
}));

const publishing = vi.hoisted(() => ({
  publish: vi.fn(),
}));

vi.mock('sonner', () => ({
  toast: { error: vi.fn(), success: vi.fn(), message: vi.fn() },
}));

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 'user-1' }, session: null, loading: false }),
}));

vi.mock('@/services/creative/CreativeService', () => ({
  CreativeService: creatives,
  creativeDocument: (json: unknown) => json,
}));

vi.mock('@/services/publishing', () => ({
  PublishingService: publishing,
}));

vi.mock('@/components/ad/CreateAdTemplatePicker', () => ({
  CreateAdTemplatePicker: () => null,
}));

vi.mock('@/components/ad/CreateAdMediaPicker', () => ({
  CreateAdMediaPicker: () => null,
}));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: () => {
      const op = { kind: 'select' };
      const builder: Record<string, unknown> = {};
      const chain = () => builder;
      builder.select = chain;
      builder.eq = chain;
      builder.order = chain;
      builder.insert = (payload: Record<string, unknown>) => {
        op.kind = 'insert';
        state.inserts.push(payload);
        return builder;
      };
      builder.update = (payload: Record<string, unknown>) => {
        op.kind = 'update';
        state.updates.push(payload);
        return builder;
      };
      builder.single = async () => {
        if (op.kind === 'insert') return { data: { id: 'campaign-new', ...state.inserts.at(-1) }, error: null };
        if (!state.campaign) return { data: null, error: { message: 'missing' } };
        return { data: state.campaign, error: null };
      };
      builder.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => {
        const result = op.kind === 'update'
          ? { data: [{ id: state.campaign?.id ?? 'campaign-new' }], error: null }
          : { data: [], error: null };
        return Promise.resolve(result).then(resolve, reject);
      };
      return builder;
    },
    functions: { invoke: state.invoke },
  },
}));

import CreateAd from './CreateAd';

const NOTE = 'Direct 1-click ad publishing is coming soon. Export your creative and copy to launch in your ad account — AdVista never charges your ad spend.';

function attachedCreative() {
  return {
    id: 'ad-1',
    name: 'Spring look',
    preview_url: 'https://cdn.example/spring.png',
    canvas_data: { objects: [] },
    content: {
      primaryText: 'Fresh for spring',
      headline: 'Spring edit',
      descriptionCopy: 'Shop the drop',
      cta: 'Shop Now',
      websiteUrl: 'https://shop.example',
      mediaUrl: 'https://cdn.example/spring.png',
    },
  };
}

function campaignRow(patch: Record<string, unknown> = {}) {
  return {
    id: 'campaign-1',
    user_id: 'user-1',
    name: 'Named Campaign',
    objective: 'traffic',
    platform: 'facebook,instagram',
    budget: 80,
    status: 'draft',
    start_date: '2026-06-01',
    end_date: null,
    settings: { budgetType: 'daily', runType: 'continuous' },
    target_audience: { location: 'Canada', age_min: 21, age_max: 45, gender: 'All', interests: 'Design' },
    ...patch,
  };
}

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <CreateAd />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function clickControl(name: string) {
  const buttons = screen.getAllByRole('button', { name });
  const withText = buttons.filter((button) => (button.textContent || '').includes(name));
  const target = withText.at(-1) ?? buttons.at(-1);
  if (!target) throw new Error(`Missing button ${name}`);
  fireEvent.click(target);
}

describe('Create Ad wizard', () => {
  const urlApi = { createObjectURL: URL.createObjectURL, revokeObjectURL: URL.revokeObjectURL };

  afterEach(() => {
    URL.createObjectURL = urlApi.createObjectURL;
    URL.revokeObjectURL = urlApi.revokeObjectURL;
    vi.unstubAllGlobals();
  });

  beforeEach(() => {
    state.campaign = null;
    state.inserts = [];
    state.updates = [];
    state.invoke.mockReset();
    creatives.get.mockReset();
    creatives.list.mockReset();
    creatives.list.mockResolvedValue([]);
    creatives.save.mockClear();
    creatives.save.mockResolvedValue({ id: 'creative-1' });
    publishing.publish.mockReset();
    vi.mocked(toast.error).mockReset();
    vi.mocked(toast.success).mockReset();
    vi.mocked(toast.message).mockReset();
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      blob: async () => new Blob(['img'], { type: 'image/png' }),
    })));
    URL.createObjectURL = vi.fn(() => 'blob:creative');
    URL.revokeObjectURL = vi.fn();
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
  });

  it('opens an attached creative on step 1 and keeps its copy', async () => {
    creatives.get.mockResolvedValue(attachedCreative());
    renderAt('/create-ad?adId=ad-1&step=2');

    expect(await screen.findByText('Creative attached — ready in Step 2')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Campaign setup' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Creative' })).not.toBeInTheDocument();
    expect(screen.getByPlaceholderText('Summer Sale Campaign')).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Facebook' })).toHaveAttribute('aria-pressed', 'true');
    expect(publishing.publish).not.toHaveBeenCalled();

    fireEvent.change(screen.getByPlaceholderText('Summer Sale Campaign'), { target: { value: 'Spring Launch' } });
    clickControl('Continue');

    expect(await screen.findByRole('heading', { name: 'Creative' })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Headline')).toHaveValue('Spring edit');
    expect(document.querySelector('img[src="https://cdn.example/spring.png"]')).toBeTruthy();
    expect(screen.getByPlaceholderText('Write your ad copy…')).toHaveValue('Fresh for spring');
  });

  it('returns from the editor to step 2 only when the campaign is already named', async () => {
    state.campaign = campaignRow();
    creatives.list.mockResolvedValue([{
      id: 'cr-1',
      name: 'Named design',
      preview_url: 'https://cdn.example/named.png',
      canvas_data: null,
      content: { headline: 'Named headline', primaryText: 'Named body' },
    }]);
    const ready = renderAt('/create-ad?campaignId=campaign-1&step=2');

    expect(await screen.findByRole('heading', { name: 'Creative' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Campaign setup' })).not.toBeInTheDocument();
    expect(screen.getByPlaceholderText('Headline')).toHaveValue('Named headline');
    ready.unmount();

    state.campaign = campaignRow({ name: '   ', platform: 'facebook' });
    creatives.list.mockResolvedValue([]);
    renderAt('/create-ad?campaignId=campaign-1&step=2');

    expect(await screen.findByRole('heading', { name: 'Campaign setup' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Creative' })).not.toBeInTheDocument();
  });

  it('steps back from creative and keeps form state when the progress bar is used', async () => {
    renderAt('/create-ad');

    expect(screen.queryByRole('button', { name: 'Go to Creative' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText('Summer Sale Campaign'), { target: { value: 'Spring Launch' } });
    clickControl('Continue');

    expect(await screen.findByRole('heading', { name: 'Creative' })).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText('Headline'), { target: { value: 'Roof sale' } });
    clickControl('Back');

    expect(await screen.findByRole('heading', { name: 'Campaign setup' })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Summer Sale Campaign')).toHaveValue('Spring Launch');
    clickControl('Continue');

    expect(await screen.findByPlaceholderText('Headline')).toHaveValue('Roof sale');
    clickControl('Continue');
    expect(await screen.findByRole('heading', { name: 'Audience' })).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText('United States'), { target: { value: 'Austin' } });
    fireEvent.click(screen.getByRole('button', { name: 'Go to Setup' }));

    expect(await screen.findByRole('heading', { name: 'Campaign setup' })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Summer Sale Campaign')).toHaveValue('Spring Launch');
    expect(screen.queryByRole('button', { name: 'Go to Review' })).not.toBeInTheDocument();
    clickControl('Continue');
    expect(await screen.findByRole('heading', { name: 'Creative' })).toBeInTheDocument();
    clickControl('Continue');

    expect(await screen.findByPlaceholderText('United States')).toHaveValue('Austin');
    fireEvent.click(screen.getByRole('button', { name: 'Go to Creative' }));
    expect(await screen.findByPlaceholderText('Headline')).toHaveValue('Roof sale');
  });

  it('saves a launch pack without calling the publish endpoint', async () => {
    creatives.get.mockResolvedValue(attachedCreative());
    renderAt('/create-ad?adId=ad-1');

    expect(await screen.findByText('Creative attached — ready in Step 2')).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText('Summer Sale Campaign'), { target: { value: 'Spring Launch' } });
    fireEvent.click(screen.getByRole('button', { name: 'TikTok' }));
    clickControl('Continue');
    expect(await screen.findByRole('heading', { name: 'Creative' })).toBeInTheDocument();
    clickControl('Continue');
    expect(await screen.findByRole('heading', { name: 'Audience' })).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText('United States'), { target: { value: 'Austin' } });
    clickControl('Continue');
    expect(await screen.findByRole('heading', { name: 'Budget & schedule' })).toBeInTheDocument();
    clickControl('Continue');
    expect(await screen.findByRole('heading', { name: 'Review' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save campaign & get launch pack' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Publish campaign' })).not.toBeInTheDocument();

    clickControl('Save campaign & get launch pack');
    expect(toast.error).toHaveBeenCalledWith('Confirm you have rights to this media');
    expect(publishing.publish).not.toHaveBeenCalled();
    expect(state.invoke).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('checkbox', { name: /rights to this media/i }));
    clickControl('Save campaign & get launch pack');

    expect(await screen.findByRole('heading', { name: 'Launch pack' })).toBeInTheDocument();
    expect(screen.getByText(NOTE)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Meta Ads Manager' })).toHaveAttribute('href', 'https://adsmanager.facebook.com/');
    expect(screen.getByRole('link', { name: 'TikTok Ads Manager' })).toHaveAttribute('href', 'https://ads.tiktok.com/');
    expect(screen.queryByRole('link', { name: 'Google Ads' })).not.toBeInTheDocument();

    await waitFor(() => expect(state.inserts.length).toBeGreaterThan(0));
    expect(state.inserts[0]).toMatchObject({ name: 'Spring Launch', status: 'draft' });
    expect(String(state.inserts[0].platform)).toContain('tiktok');
    expect(state.updates.every((row) => row.status == null || row.status === 'draft')).toBe(true);
    expect(creatives.save).toHaveBeenCalled();
    expect(publishing.publish).not.toHaveBeenCalled();
    expect(state.invoke).not.toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith('Campaign saved');

    fireEvent.click(screen.getByRole('button', { name: 'Copy Headline' }));
    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith('Spring edit'));
    fireEvent.click(screen.getByRole('button', { name: 'Copy all ad copy' }));
    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith(expect.stringContaining('Primary text: Fresh for spring')));
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(expect.stringContaining('Destination URL: https://shop.example'));

    fireEvent.click(screen.getByRole('button', { name: 'Download creative' }));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('https://cdn.example/spring.png'));
  });

  it('sends an incomplete review back to the step that is missing', async () => {
    renderAt('/create-ad');
    fireEvent.click(screen.getByRole('button', { name: /Preview/ }));
    expect(await screen.findByRole('heading', { name: 'Review' })).toBeInTheDocument();
    clickControl('Save campaign & get launch pack');

    expect(await screen.findByRole('heading', { name: 'Campaign setup' })).toBeInTheDocument();
    expect(toast.error).toHaveBeenCalledWith('Campaign name is required');
    expect(publishing.publish).not.toHaveBeenCalled();
    expect(screen.queryByRole('heading', { name: 'Launch pack' })).not.toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText('Summer Sale Campaign'), { target: { value: 'Spring Launch' } });
    fireEvent.click(screen.getByRole('button', { name: /Preview/ }));
    expect(await screen.findByRole('heading', { name: 'Review' })).toBeInTheDocument();
    clickControl('Save campaign & get launch pack');

    expect(await screen.findByRole('heading', { name: 'Audience' })).toBeInTheDocument();
    expect(toast.error).toHaveBeenCalledWith('Please enter a target location');
    expect(publishing.publish).not.toHaveBeenCalled();
  });
});
