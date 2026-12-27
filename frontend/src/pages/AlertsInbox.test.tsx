import { cleanup, render, screen, waitFor, within as inside } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { when } from '../alerts';
import { AlertPage } from './AlertPage';
import { InboxPage } from './InboxPage';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const inbox = { unread: 1, items: [
  { id: 7, kind: 'stock', title: 'Blue is in stock nearby', body: 'Second Pressing · 3.0 mi · $29 · NM', link: '/albums/4/stores', created_at: '2026-12-15T11:48:00', read: false },
  { id: 8, kind: 'store', title: 'Spin Cycle Records: 2 new arrivals', body: '1 on your wishlist', link: '/stores/9', created_at: '2026-12-14T12:00:00', read: true }] };
const item = { id: 3, album: { id: 4, title: 'Blue', year: 1971, cover_url: null, artist: { id: 2, name: 'Joni Mitchell' } },
  pressing_id: null, pressing_note: null, max_price: null, min_condition: null, alert_on: false, alert_radius_mi: null, pressings: [],
  store_count: 0, nearest: null, cheapest: null, nearest_outside_mi: null };

function Where() { const l = useLocation(); return <p>At {l.pathname} {JSON.stringify(l.state)}</p>; }

function api(routes: Record<string, (init?: RequestInit) => unknown>) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const key = `${init?.method ?? 'GET'} ${String(input).split('?')[0]}`;
    const body = routes[key]?.(init);
    return body === undefined ? new Response('{}', { status: 404 }) : new Response(JSON.stringify(body));
  });
}

function renderAt(path: string) {
  render(<MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/inbox" element={<InboxPage />} />
    <Route path="/wishlist/:itemId/alert" element={<AlertPage />} />
    <Route path="*" element={<Where />} />
  </Routes></MemoryRouter>);
}

describe('Inbox (#51 rule 3)', () => {
  it('lists news newest first, marks unread, and Mark all read clears the count', async () => {
    const fetch = api({ 'GET /api/me/notifications': () => inbox, 'POST /api/me/notifications/read': () => ({ unread: 0 }) });
    renderAt('/inbox');
    expect(await screen.findByText('1 new')).toBeVisible();
    const links = screen.getAllByRole('link');
    expect(links[0]).toHaveTextContent('Blue is in stock nearby');
    expect(links[0]).toHaveTextContent('New.');
    expect(links[1]).not.toHaveTextContent('New.');
    await userEvent.click(screen.getByRole('button', { name: 'Mark all read' }));
    expect(screen.getByText('All caught up')).toBeVisible();
    expect(fetch).toHaveBeenCalledWith('/api/me/notifications/read', expect.objectContaining({ method: 'POST' }));
  });

  it('opening one marks it read and goes where it points', async () => {
    const fetch = api({ 'GET /api/me/notifications': () => inbox, 'POST /api/me/notifications/7/read': () => ({ unread: 0 }) });
    renderAt('/inbox');
    await userEvent.click(await screen.findByRole('link', { name: /Blue is in stock nearby/ }));
    expect(screen.getByText(/At \/albums\/4\/stores/)).toBeVisible();
    expect(fetch).toHaveBeenCalledWith('/api/me/notifications/7/read', expect.objectContaining({ method: 'POST' }));
  });

  it('has an empty state that says how to get news', async () => {
    api({ 'GET /api/me/notifications': () => ({ unread: 0, items: [] }) });
    renderAt('/inbox');
    expect(await screen.findByRole('heading', { name: 'Nothing yet' })).toBeVisible();
  });

  it('says when, briefly', () => {
    const now = Date.parse('2026-12-15T12:00:00Z');
    expect([when('2026-12-15T11:48:00', now), when('2026-12-15T09:00:00', now), when('2026-12-14T10:00:00', now), when('2026-12-03T10:00:00', now)])
      .toEqual(['12 min ago', '3 hr ago', 'Yesterday', 'Dec 3']);
  });
});

describe('Alert me (#51 rule 1)', () => {
  it('AC-25 reads back as a sentence and saves price, distance and condition', async () => {
    let saved: unknown;
    api({ 'GET /api/me/wishlist': () => ({ items: [item] }), 'GET /api/me/settings': () => ({ home_zip: '10011' }),
      'POST /api/me/wishlist/3/alert': (init) => { saved = JSON.parse(String(init?.body)); return { on: true }; } });
    renderAt('/wishlist/3/alert');
    expect(await screen.findByText(/Tell me when/)).toHaveTextContent('Tell me when Blue is in stock within 25 mi of 10011 for under $30, in VG+ or better.');
    await userEvent.click(screen.getByRole('button', { name: '$40' }));
    await userEvent.click(within('Distance').getByRole('button', { name: 'Any' }));
    await userEvent.click(within('Minimum condition').getByRole('button', { name: 'NM' }));
    expect(screen.getByText(/Tell me when/)).toHaveTextContent('within any distance of 10011 for under $40, in NM or better.');
    await userEvent.click(screen.getByRole('button', { name: 'Save alert' }));
    await waitFor(() => expect(saved).toEqual({ on: true, max_price: 40, radius_mi: null, min_condition: 'NM' }));
    expect(await screen.findByText(/At \/wishlist/)).toHaveTextContent('Alert on for Blue');
  });

  it('asks for a home ZIP first', async () => {
    api({ 'GET /api/me/wishlist': () => ({ items: [item] }), 'GET /api/me/settings': () => ({ home_zip: null }) });
    renderAt('/wishlist/3/alert');
    expect(await screen.findByRole('link', { name: 'Set your home ZIP' })).toHaveAttribute('href', '/you/settings');
    expect(screen.queryByRole('button', { name: 'Save alert' })).toBeNull();
  });

  it('an alert that is on can be turned off', async () => {
    let saved: unknown;
    api({ 'GET /api/me/wishlist': () => ({ items: [{ ...item, alert_on: true, alert_radius_mi: 50, max_price: 35, min_condition: 'VG' }] }),
      'GET /api/me/settings': () => ({ home_zip: '10011' }),
      'POST /api/me/wishlist/3/alert': (init) => { saved = JSON.parse(String(init?.body)); return { on: false }; } });
    renderAt('/wishlist/3/alert');
    expect(await screen.findByRole('button', { name: '$35' })).toHaveAttribute('aria-pressed', 'true');   // its own price stays a choice
    await userEvent.click(screen.getByRole('button', { name: 'Turn off alert' }));
    await waitFor(() => expect(saved).toEqual({ on: false, max_price: 35, radius_mi: 50, min_condition: 'VG' }));
  });
});

function within(legend: string) { return inside(screen.getByRole('group', { name: legend })); }
