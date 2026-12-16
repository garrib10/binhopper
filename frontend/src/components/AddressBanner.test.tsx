import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AddressBanner, otherAddress } from './AddressBanner';

afterEach(() => vi.restoreAllMocks());

function answer(appUrl: string) {
  return vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ app_url: appUrl })));
}

describe('Preview address banner (#180 B1)', () => {
  it('on a per-deployment address, says saving won\'t work and links to the same page at the real address', async () => {
    answer('https://binhopper.vercel.app');
    render(<MemoryRouter initialEntries={['/albums/1?tab=pressings']}><AddressBanner here="https://binhopper-abc123-owner.vercel.app/albums/1" /></MemoryRouter>);
    expect(await screen.findByText(/This is a preview address, so signing in and saving won't work here/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Open Binhopper' })).toHaveAttribute('href', 'https://binhopper.vercel.app/albums/1?tab=pressings');
  });

  it('stays hidden at the real address, and when the API gives no answer', async () => {
    const fetch = answer('https://binhopper.vercel.app/');
    const { unmount } = render(<MemoryRouter><AddressBanner here="https://binhopper.vercel.app/search" /></MemoryRouter>);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/app-address', expect.anything()));
    expect(screen.queryByText(/preview address/)).toBeNull();
    unmount();
    fetch.mockResolvedValue(new Response('{}', { status: 404 }));
    render(<MemoryRouter><AddressBanner here="https://binhopper-abc123-owner.vercel.app/" /></MemoryRouter>);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText(/preview address/)).toBeNull();
  });

  it('never asks on this computer (dev and tests)', () => {
    const fetch = vi.spyOn(globalThis, 'fetch');
    render(<MemoryRouter><AddressBanner here="http://localhost:5173/" /></MemoryRouter>);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('compares origins only', () => {
    expect(otherAddress('https://binhopper.vercel.app', 'https://binhopper.vercel.app/x?y=1')).toBeNull();
    expect(otherAddress('https://binhopper.vercel.app', 'https://binhopper-git-staging.vercel.app/')).toBe('https://binhopper.vercel.app');
    expect(otherAddress('not a url', 'https://x.test/')).toBeNull();
  });
});
