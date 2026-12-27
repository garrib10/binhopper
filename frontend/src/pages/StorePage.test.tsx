import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../AuthContext';
import { forgetPageData } from '../pageData';
import { clock, todayLine, weekRows } from '../stores';
import { StorePage } from './StorePage';

const account = { id: 1, username: 'collector-1', email: 'collector@example.com', email_verified: true, sign_in_methods: ['password'] };
const record = (id: number, title: string, extra = {}) => ({ listing_id: id, album_id: id, title, artist: 'Fleetwood Mac', cover_url: null,
  pressing_note: 'LP', condition: 'VG+', price: 18, first_seen_at: new Date(Date.now() - 2 * 86_400_000).toISOString().replace('Z', ''), on_wishlist: false, ...extra });
const WEEK = [[['10:00', '20:00']], [['10:00', '20:00']], [['10:00', '20:00']], [['10:00', '20:00']], [['10:00', '20:00']], [['10:00', '20:00']], []];
const store = { id: 9, name: 'Spin Cycle Records', area: 'Chelsea', address: '12 W 18th St', phone: '(212) 555-0101', website: 'https://spincycle.example',
  lat: 40.75, lng: -74, distance_mi: 3.2, hours_week: WEEK, hours_text: 'Mo-Sa 10:00-20:00; Su off', stock_source: 'discogs', in_stock: 42,
  top_genres: ['Rock', 'Jazz', 'Soul'], new_arrivals: [record(1, 'Rumours'), record(2, 'Tusk', { on_wishlist: true })],
  wishlist_matches: [record(2, 'Tusk', { on_wishlist: true })], following: false };

afterEach(() => { cleanup(); vi.restoreAllMocks(); forgetPageData(); localStorage.clear(); });

function open(body: object, { signedIn = true } = {}) {
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    if (url === '/api/auth/me') return new Response(JSON.stringify(signedIn ? account : {}), { status: signedIn ? 200 : 401 });
    if (url.startsWith('/api/stores/9')) return new Response(JSON.stringify(body));
    if (url === '/api/me/follows/9') return new Response(null, { status: init?.method === 'POST' || init?.method === 'DELETE' ? 204 : 405 });
    return new Response('{}', { status: 404 });
  });
  render(<MemoryRouter initialEntries={['/stores/9']}><AuthProvider><Routes>
    <Route path="/stores/:id" element={<StorePage />} /></Routes></AuthProvider></MemoryRouter>);
  return fetch;
}

describe('Store profiles (#53)', () => {
  it('rule 1 + 2: name, distance, area, today, what it stocks, and ways to reach it', async () => {
    open(store);
    expect(await screen.findByRole('heading', { level: 1, name: 'Spin Cycle Records' })).toBeVisible();
    expect(screen.getByText(/^3\.2 mi · Chelsea · /)).toBeVisible();
    expect(screen.getByText('42 in stock · Rock, Jazz, Soul · Stock synced from Discogs')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Directions to Spin Cycle Records' })).toHaveAttribute('href', expect.stringContaining('destination=40.75,-74'));
    expect(screen.getByRole('link', { name: 'Call' })).toHaveAttribute('href', 'tel:2125550101');
    expect(screen.getByRole('link', { name: 'Website' })).toHaveAttribute('href', 'https://spincycle.example');
    expect(screen.getByText('Sunday')).toBeVisible();
  });

  it('AC-22 rule 3: new arrivals link to the hold-or-buy page; wishlist records are marked', async () => {
    open(store);
    const rumours = await screen.findByRole('link', { name: /Rumours/ });
    expect(rumours).toHaveAttribute('href', '/records/1');
    expect(rumours).toHaveTextContent('2 days ago');
    expect(screen.getByRole('link', { name: /Tusk/ })).toHaveTextContent('On your wishlist');
    await userEvent.click(screen.getByRole('button', { name: 'Wishlist matches (1)' }));
    expect(screen.queryByRole('link', { name: /Rumours/ })).toBeNull();
  });

  it('AC-23 rule 4: Follow toggles, says what following means, and saves', async () => {
    const fetch = open(store);
    await userEvent.click(await screen.findByRole('button', { name: 'Follow' }));
    expect(screen.getByRole('button', { name: 'Following' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText("You'll get new arrivals from this shop in your inbox.")).toBeVisible();
    expect(fetch).toHaveBeenCalledWith('/api/me/follows/9', expect.objectContaining({ method: 'POST' }));
    await userEvent.click(screen.getByRole('button', { name: 'Following' }));
    expect(fetch).toHaveBeenCalledWith('/api/me/follows/9', expect.objectContaining({ method: 'DELETE' }));
    expect(screen.getByRole('button', { name: 'Follow' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('AC-41 a shop you already follow opens without the message; it belongs to the tap (#248)', async () => {
    open({ ...store, following: true });
    expect(await screen.findByRole('button', { name: 'Following' })).toBeVisible();
    expect(screen.queryByText(/You'll get new arrivals/)).toBeNull();
  });

  it('signed out, Follow goes to sign in and comes back; no wishlist tab', async () => {
    open(store, { signedIn: false });
    expect(await screen.findByRole('link', { name: 'Follow' })).toHaveAttribute('href', '/sign-in?return_to=%2Fstores%2F9');
    expect(screen.queryByRole('button', { name: /Wishlist matches/ })).toBeNull();
    expect(screen.getByRole('heading', { name: 'New arrivals' })).toBeVisible();
  });

  it('rule 2: a shop with no online inventory makes no stock claim', async () => {
    open({ ...store, stock_source: 'none', in_stock: 0, top_genres: [], new_arrivals: [], wishlist_matches: [], hours_week: null, hours_text: 'Tu by appointment', website: null });
    expect(await screen.findByText('No online inventory. Call to check.')).toBeVisible();
    expect(screen.queryByText(/in stock/)).toBeNull();
    expect(screen.getByText('Tu by appointment')).toBeVisible();
  });
});

describe('Opening hours', () => {
  it('says what today looks like in the visitor\'s time', () => {
    const at = (day: number, time: string) => { const d = new Date(2026, 11, 14 + day); const [h, m] = time.split(':').map(Number); d.setHours(h, m); return d; };  // 14 Dec 2026 is a Monday
    expect(todayLine(WEEK, at(0, '12:00'))).toBe('Open until 8 pm');
    expect(todayLine(WEEK, at(0, '08:30'))).toBe('Opens at 10 am');
    expect(todayLine(WEEK, at(0, '21:00'))).toBe('Closed now');
    expect(todayLine(WEEK, at(6, '12:00'))).toBe('Closed today');
    expect(todayLine(null)).toBeNull();
  });

  it('formats times and the week', () => {
    expect([clock('00:00'), clock('09:30'), clock('12:00'), clock('17:45')]).toEqual(['12 am', '9:30 am', '12 pm', '5:45 pm']);
    expect(weekRows(WEEK)[6]).toEqual({ day: 'Sunday', hours: 'Closed' });
    expect(weekRows(WEEK)[0]).toEqual({ day: 'Monday', hours: '10 am–8 pm' });
  });
});
