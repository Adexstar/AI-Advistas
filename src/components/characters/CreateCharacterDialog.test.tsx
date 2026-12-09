import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { CreateCharacterDialog } from './CreateCharacterDialog';

vi.mock('@/services/billing/invokeGeneration', () => ({
  invokeGeneration: vi.fn(),
  generationAttempt: (scope: string) => ({ idempotencyKey: `${scope}:key`, scopeKey: `${scope}:key` }),
}));

vi.mock('@/lib/adStudio/uploads', () => ({
  uploadAttachment: vi.fn(),
}));

vi.mock('@/services/characters/api', () => ({
  saveCharacter: vi.fn(),
  removeCharacterFiles: vi.fn(),
}));

function renderDialog() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <CreateCharacterDialog
          open
          onOpenChange={vi.fn()}
          userId="user-1"
          plan="free"
          library={[{ id: 'photo-1', name: 'Me', path: 'user-1/me.png' }]}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Create character dialog', () => {
  it('asks for consent only when a real photo is used', () => {
    renderDialog();
    expect(screen.queryByRole('checkbox', { name: 'Consent' })).not.toBeInTheDocument();
    expect(screen.getByText('This uses 4 credits.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Media Library' }));
    expect(screen.getByRole('checkbox', { name: 'Consent' })).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Character name' }), { target: { value: 'Mira Sol' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Library photo' }), { target: { value: 'photo-1' } });
    expect(screen.getByRole('button', { name: 'Generate character' })).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Consent' }));
    fireEvent.click(screen.getByRole('radio', { name: 'This is me' }));
    expect(screen.getByRole('button', { name: 'Generate character' })).toBeEnabled();
  });
});
