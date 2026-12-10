import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { WORKSPACE_ROLES } from '@/lib/workspaceRoles';

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({
    user: { id: 'user-1', email: 'ada@example.com', user_metadata: { display_name: 'Ada' } },
    session: null,
    loading: false,
    signOut: vi.fn(),
  }),
}));

vi.mock('@/hooks/useAdmin', () => ({
  useAdmin: () => ({ isAdmin: false, loading: false }),
}));

vi.mock('@/hooks/useDashboardData', () => ({
  useDashboardData: () => ({ loading: false, totals: { conversions: 0, roas: 0 }, campaigns: [] }),
}));

vi.mock('@/services/creative/CreativeService', () => ({
  CreativeService: {
    list: async () => [],
    rename: async () => {},
    remove: async () => {},
    duplicate: async () => ({ id: 'copy' }),
  },
}));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: () => ({
      select: () => Promise.resolve({ data: [], error: null }),
    }),
  },
}));

import DashboardLayout from './DashboardLayout';
import CreateHome from '@/pages/CreateHome';

const LEAK = /kling|veo|runway|openai|gemini|flux|seedream|nano-banana|endpoint/i;

describe('workspace roles', () => {
  it('shows Create, Ad Studio, and Visual Editor in the sidebar and page header', () => {
    render(
      <MemoryRouter initialEntries={['/ad-studio']}>
        <DashboardLayout />
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: 'Ad Studio' })).toBeInTheDocument();
    expect(screen.getAllByText(WORKSPACE_ROLES.adStudio.description).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole('link', { name: new RegExp(WORKSPACE_ROLES.create.description) })).toHaveAttribute('title', WORKSPACE_ROLES.create.description);
    expect(screen.getByRole('link', { name: new RegExp(WORKSPACE_ROLES.visualEditor.description) })).toHaveAttribute('title', WORKSPACE_ROLES.visualEditor.description);
    const copy = Object.values(WORKSPACE_ROLES).map((role) => `${role.title} ${role.description}`).join(' ');
    expect(copy).not.toMatch(LEAK);
    expect(screen.getByRole('navigation').textContent).not.toMatch(LEAK);
  });

  it('states the Create role on the Create hub', () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <CreateHome />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const role = screen.getByTestId('create-workspace-role');
    expect(role).toHaveTextContent(WORKSPACE_ROLES.create.description);
    expect(role.textContent).not.toMatch(LEAK);
  });
});
