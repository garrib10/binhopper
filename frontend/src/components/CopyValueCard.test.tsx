import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CopyDetail } from '../collection';
import { CopyValueCard } from './CopyValueCard';

const copy: CopyDetail = { id: 5, album: { id: 1, title: 'Kind of Blue', year: 1959, cover_url: null, artist: { id: 1, name: 'Miles Davis' } },
  pressing: { id: 11, note: '180g reissue', label: null, format: 'LP' }, copy_number: 1, media_grade: 'VG+', sleeve_grade: null, price_paid: 26,
  bought_at: null, notes: null, added_at: '2026-10-22T12:00:00', pressings: [], estimates: true };
const ok = { status: 'ok', amount: 32.5, media_grade: 'VG+', pressing_note: '180g reissue', discogs_url: 'https://www.discogs.com/release/501' };
const empty = { amount: null, media_grade: 'VG+', pressing_note: null, discogs_url: null };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe('Estimated value (#55)', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('AC-57 shows the estimate, what it is for, what you paid, and where it comes from', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => json(ok));
    render(<CopyValueCard copy={copy} />);
    expect(screen.getByRole('status')).toHaveTextContent('Checking Discogs…');
    expect(await screen.findByText('$32.50')).toBeVisible();
    expect(screen.getByRole('region', { name: 'Estimated value' })).toHaveTextContent(
      'Suggested price for the 180g reissue in VG+. You paid $26.00. Only you can see this.');
    const source = screen.getByRole('link', { name: 'Data provided by Discogs.' });
    expect(source).toHaveAttribute('href', ok.discogs_url);
    expect(source.getAttribute('rel')).not.toContain('nofollow');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith('/api/me/collection/5/value', expect.anything());
  });

  it('AC-57 leaves out "You paid" when no price was written down, and keeps a gift at $0', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => json(ok));
    const { rerender } = render(<CopyValueCard copy={{ ...copy, price_paid: null }} />);
    await screen.findByText('$32.50');
    expect(screen.queryByText(/You paid/)).not.toBeInTheDocument();
    rerender(<CopyValueCard copy={{ ...copy, price_paid: 0 }} />);
    expect(screen.getByText(/You paid \$0\.00\./)).toBeVisible();
  });

  it('AC-58 without a condition it asks for one, and never asks Discogs', () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => json(ok));
    render(<CopyValueCard copy={{ ...copy, media_grade: null }} />);
    expect(screen.getByRole('status')).toHaveTextContent('Add the media condition below and save to see an estimate.');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('AC-58 says when Discogs has no estimate, with nothing to retry and no price', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => json({ ...empty, status: 'none' }));
    render(<CopyValueCard copy={copy} />);
    expect(await screen.findByText('Discogs has no estimate for this pressing in VG+.')).toBeVisible();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByText(/\$/)).not.toBeInTheDocument();
  });

  it.each([
    ['Discogs is down', async () => json({ ...empty, status: 'unavailable' })],
    ['the server fails', async () => json({}, 500)],
    ['there is no connection', async () => { throw new TypeError('offline'); }],
    ['the answer is not JSON', async () => new Response('<html>', { status: 200 })],
  ])('AC-58 when %s it says so, and Try again works', async (_, answer) => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(answer);
    render(<CopyValueCard copy={copy} />);
    expect(await screen.findByText("Couldn't get an estimate right now.")).toBeVisible();
    expect(screen.queryByText(/\$/)).not.toBeInTheDocument();
    fetch.mockImplementation(async () => json(ok));
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('$32.50')).toBeVisible();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('AC-58 shows nothing when the server has no Discogs token', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => json({ ...empty, status: 'off' }));
    const { container } = render(<CopyValueCard copy={copy} />);
    await vi.waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it("AC-57 a late answer for the old condition never replaces the new one's", async () => {
    const replies: ((r: Response) => void)[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise((resolve) => { replies.push(resolve); }));
    const { rerender } = render(<CopyValueCard copy={copy} />);
    rerender(<CopyValueCard copy={{ ...copy, media_grade: 'NM' }} />);
    await act(async () => replies[1](json({ ...ok, amount: 48, media_grade: 'NM' })));
    await act(async () => replies[0](json(ok)));
    expect(screen.getByText('$48.00')).toBeVisible();
    expect(screen.queryByText('$32.50')).not.toBeInTheDocument();
  });

  it('AC-57 a page left open asks again before the price is six hours old', async () => {
    vi.useFakeTimers();
    let amount = 32.5;
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => json({ ...ok, amount }));
    const { unmount } = render(<CopyValueCard copy={copy} />);
    await act(() => vi.advanceTimersByTimeAsync(10));
    expect(screen.getByText('$32.50')).toBeVisible();
    amount = 40;
    await act(() => vi.advanceTimersByTimeAsync(5 * 60 * 60 * 1000));
    expect(screen.getByText('$40.00')).toBeVisible();
    unmount();
    await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
