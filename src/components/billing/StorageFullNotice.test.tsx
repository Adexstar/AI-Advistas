import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { STORAGE_UPGRADE_PATH, StorageFullNotice } from './StorageFullNotice';

function show(plan: 'free' | 'starter' | 'pro', creditsReturned = 0) {
  return render(
    <MemoryRouter>
      <StorageFullNotice plan={plan} creditsReturned={creditsReturned} />
    </MemoryRouter>,
  );
}

describe('storage full notice', () => {
  it('links Free to Upgrade and Starter to Upgrade to Pro', () => {
    const free = show('free');
    expect(screen.getByTestId('storage-full')).toHaveTextContent('Your 5 GB of media storage is full.');
    expect(screen.getByRole('link', { name: 'Upgrade' })).toHaveAttribute('href', STORAGE_UPGRADE_PATH);
    free.unmount();

    show('starter', 20);
    expect(screen.getByTestId('storage-full')).toHaveTextContent('Your 15 GB of media storage is full.');
    expect(screen.getByRole('link', { name: 'Upgrade to Pro' })).toHaveAttribute('href', '/billing');
    expect(screen.getByTestId('storage-full')).toHaveTextContent('Your 20 credits were returned.');
  });

  it('asks Pro to free up space and offers no upgrade', () => {
    show('pro');
    expect(screen.getByTestId('storage-full')).toHaveTextContent('Your 50 GB of media storage is full. Delete files you no longer need to free up space.');
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});
