import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { CharactersTab } from './CharactersTab';

const mira = {
  id: 'char-1',
  name: 'Mira Sol',
  brandLabel: 'Northwind',
  kind: 'person' as const,
  portraitUrl: 'https://cdn.example/mira.png',
};

describe('Characters tab', () => {
  it('shows the plan count, upgrade link, and a photo action', () => {
    const onArchive = vi.fn();
    render(
      <MemoryRouter>
        <CharactersTab characters={[mira]} plan="free" onCreate={vi.fn()} onArchive={onArchive} />
      </MemoryRouter>,
    );
    expect(screen.getByText('Mira Sol')).toBeInTheDocument();
    expect(screen.getByText('Northwind')).toBeInTheDocument();
    expect(screen.getByText('Person')).toBeInTheDocument();
    expect(screen.getByText('1 of 1')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Upgrade' })).toHaveAttribute('href', '/billing');
    expect(screen.getByRole('button', { name: 'Create Character' })).toBeDisabled();
    expect(screen.getByRole('link', { name: 'Create photo with character' })).toHaveAttribute('href', '/visual-editor?preset=instagramSquare&studio=1&character=char-1');
    expect(screen.getByRole('link', { name: 'Video with character' })).toHaveAttribute('href', '/visual-editor?preset=instagramSquare&studio=1&mode=video&character=char-1');
    expect(screen.getByRole('link', { name: 'Copy motion' })).toHaveAttribute('href', '/ad-studio?create=1&mode=video&motion=1&character=char-1');
    expect(screen.getByRole('link', { name: 'Make it talk' })).toHaveAttribute('href', '/ad-studio?create=1&mode=video&talking=1&character=char-1');
    fireEvent.click(screen.getByRole('button', { name: 'Archive Mira Sol' }));
    expect(onArchive).toHaveBeenCalledWith('char-1');
  });
});
