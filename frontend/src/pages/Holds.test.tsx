import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../AuthContext';
import { heldUntil, timeLeft } from '../holds';
import { WishlistProvider } from '../WishlistContext';
import { HoldPage } from './HoldPage';
import { HoldsPage } from './HoldsPage';
import { RecordPage } from './RecordPage';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const account = { id: 1, username: 'collector-1', email: 'a@example.com', email_verified: true, sign_in_methods: ['password'] };
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 19);
const hold = (id: number, state: string, hoursLeft: number, extra: Record<string, unknown> = {}) => ({
  id, state, album: { id: 1, title: 'Rumours', artist: 'Fleetwood Mac', cover_url: null }, pressing_note: '180g reissue',
  store: { id: 1, name: 'Spin Cycle Records', area: 'Chelsea', phone: '(212) 555-0101', lat: 40.75, lng: -74 },
  price: 26, condition: 'New', held_until: iso(Date.now() + hoursLeft * 3_600_000 + 60_000), created_at: iso(Date.now() - 86_400_000),
  closed_at: null, listing_id: 3, still_listed: true, price_now: 26, wishlist_item_id: 7, copy_id: null, extensions_left: 11, ...extra });
const record = { listing_id: 3, album: { id: 1, title: 'Rumours', year: 1977, artist: 'Fleetwood Mac', cover_url: null },
  pressing: { id: 12, note: '180g reissue', label: 'Warner Bros.', format: 'LP' },
  store: { id: 1, name: 'Spin Cycle Records', area: 'Chelsea', address: null, phone: null, website: null, lat: 40.75, lng: -74 },
  price: 26, condition: 'New', quantity: 1, freshness: 'current', discogs_url: null };
const copy = { id: 5, album: { id: 1, title: 'Rumours', year: 1977, cover_url: null, artist: { id: 1, name: 'Fleetwood Mac' } },
  copy_number: 1, pressing: { id: 12, note: '180g reissue', label: null, format: 'LP' }, media_grade: null, sleeve_grade: null,
  price_paid: 26, bought_at: 'Spin Cycle Records', notes: null, added_at: '2026-12-15T12:00:00',
  removed_from_wishlist: true, album_on_wishlist: false };

type Reply = unknown | { status: number; body: unknown };
function api(routes: Record<string, (body?: unknown) => Reply>, signedIn = true) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input).split('?')[0];
    if (url === '/api/auth/me') return new Response(JSON.stringify(signedIn ? account : {}), { status: signedIn ? 200 : 401 });
    if (url === '/api/me/wishlist/albums') return new Response(JSON.stringify({ album_ids: [1] }));
    const reply = routes[`${init?.method ?? 'GET'} ${url}`]?.(init?.body ? JSON.parse(String(init.body)) : undefined);
    if (reply === undefined) return new Response('{}', { status: 404 });
    if (reply && typeof reply === 'object' && 'status' in reply) {
      const r = reply as { status: number; body: unknown };
      return new Response(JSON.stringify(r.body), { status: r.status });
    }
    return new Response(JSON.stringify(reply));
  });
}

function Where() { const l = useLocation(); return <p>At {l.pathname}</p>; }

function renderAt(path: string) {
  render(<MemoryRouter initialEntries={[path]}><AuthProvider><WishlistProvider><Routes>
    <Route path="/holds" element={<HoldsPage />} />
    <Route path="/holds/:id" element={<HoldPage />} />
    <Route path="/records/:id" element={<RecordPage />} />
    <Route path="*" element={<Where />} />
  </Routes></WishlistProvider></AuthProvider></MemoryRouter>);
}

describe('Holds times', () => {
  it('says which day, with the date, and how long is left', () => {
    const now = Date.parse('2026-12-17T12:00:00Z');
    expect(timeLeft('2026-12-18T16:00:00', now)).toBe('1 day 4 hr left');
    expect(timeLeft('2026-12-17T15:30:00', now)).toBe('3 hr left');
    expect(timeLeft('2026-12-17T12:20:00', now)).toBe('Under an hour left');
    const local = (iso: string) => new Date(iso).toISOString();  // the collector's own time zone
    expect(heldUntil(local('2026-12-18T18:00'))).toBe('Fri, Dec 18, 6 pm');
    expect(heldUntil(local('2027-01-01T18:30'))).toBe('Fri, Jan 1, 6:30 pm');
  });
});

describe('Record page: I asked them to hold it (Holds rule 1)', () => {
  it('AC-29 records a hold for the length the shop agreed and opens Holds', async () => {
    const fetch = api({ 'GET /api/listings/3': () => record, 'POST /api/me/holds': () => ({ status: 201, body: hold(9, 'held', 72) }),
      'GET /api/me/holds': () => ({ waiting: [hold(9, 'held', 72)], past: [] }) });
    renderAt('/records/3');
    await userEvent.click(await screen.findByRole('button', { name: 'I asked them to hold it' }));
    const lengths = screen.getByRole('group', { name: 'How long will Spin Cycle Records hold it?' });
    expect(within(lengths).getByRole('button', { name: '2 days' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(within(lengths).getByRole('button', { name: '3 days' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save hold' }));
    expect(await screen.findByText("Hold saved. We'll remind you the day before it ends.")).toBeVisible();
    const call = fetch.mock.calls.find(([url, init]) => url === '/api/me/holds' && init?.method === 'POST');
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({ listing_id: 3, hours: 72 });
  });

  it('says so when this copy is already held', async () => {
    api({ 'GET /api/listings/3': () => record,
      'POST /api/me/holds': () => ({ status: 409, body: { detail: 'You already have a hold on this copy' } }) });
    renderAt('/records/3');
    await userEvent.click(await screen.findByRole('button', { name: 'I asked them to hold it' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save hold' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('You already have a hold on this copy');
    expect(screen.getByRole('link', { name: 'See your holds' })).toHaveAttribute('href', '/holds');
  });

  it('a server fault keeps the chosen length to try again; "Not yet" closes the form (#305)', async () => {
    api({ 'GET /api/listings/3': () => record, 'POST /api/me/holds': () => ({ status: 500, body: { detail: 'stack trace' } }) });
    renderAt('/records/3');
    await userEvent.click(await screen.findByRole('button', { name: 'I asked them to hold it' }));
    await userEvent.click(screen.getByRole('button', { name: '1 day' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save hold' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't save. Try again.");
    expect(screen.getByRole('button', { name: '1 day' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Not yet' }));
    expect(screen.getByRole('button', { name: 'I asked them to hold it' })).toBeVisible();
  });

  it('asks a signed-out visitor to sign in', async () => {
    api({ 'GET /api/listings/3': () => record }, false);
    renderAt('/records/3');
    expect(await screen.findByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/sign-in?return_to=%2Frecords%2F3');
    expect(screen.queryByRole('button', { name: 'I asked them to hold it' })).toBeNull();
  });
});

describe('Holds page (Holds rules 3, 4 and 6)', () => {
  const list = () => ({ waiting: [hold(1, 'held', 28)], past: [
    hold(2, 'expired', -30, { album: { id: 2, title: 'Tusk', artist: 'Fleetwood Mac', cover_url: null } }),
    hold(3, 'picked_up', -200, { closed_at: '2026-10-10T15:00:00', copy_id: 5 }),
    hold(4, 'cancelled', -300, { closed_at: '2026-10-01T15:00:00', album: { id: 3, title: 'Mirage', artist: 'Fleetwood Mac', cover_url: null } })] });

  it('AC-29 shows what is waiting with its time left, and the past with links', async () => {
    api({ 'GET /api/me/holds': list });
    renderAt('/holds');
    const card = await screen.findByRole('article', { name: /Rumours · 180g reissue/ });
    expect(within(card).getByText(/Spin Cycle Records · \$26\.00 at counter · New/)).toBeVisible();
    expect(within(card).getByText(/^1 day 4 hr left|· 1 day 4 hr left/)).toBeVisible();
    expect(within(card).getByRole('link', { name: 'Call' })).toHaveAttribute('href', 'tel:2125550101');
    const past = screen.getByRole('region', { name: 'Past' });
    expect(within(past).getByRole('link', { name: /Tusk · hold expired/ })).toHaveAttribute('href', '/holds/2');
    expect(within(past).getByRole('link', { name: /Rumours · picked up/ })).toHaveAttribute('href', '/collection/5');
    expect(within(past).getByText('Mirage · cancelled')).toBeVisible();
  });

  it('AC-30 extends a day, and cancel asks first', async () => {
    const fetch = api({ 'GET /api/me/holds': list, 'POST /api/me/holds/1/extend': () => hold(1, 'held', 52, { extensions_left: 10 }),
      'POST /api/me/holds/1/cancel': () => hold(1, 'cancelled', 52) });
    renderAt('/holds');
    await userEvent.click(await screen.findByRole('button', { name: 'Extend a day (11 left)' }));
    expect(await screen.findByText(/2 days 4 hr left/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Extend a day (10 left)' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(fetch.mock.calls.some(([url]) => url === '/api/me/holds/1/cancel')).toBe(false);
    await userEvent.click(screen.getByRole('button', { name: 'Cancel hold' }));
    expect(await screen.findByText(/Hold cancelled/)).toBeVisible();
  });

  it('AC-30 no Extend once two weeks are used up; a refusal says why (#249)', async () => {
    const refusal = 'A hold can last up to two weeks from when you made it. Ask the shop if you need longer.';
    api({ 'GET /api/me/holds': () => ({ waiting: [hold(1, 'held', 28, { extensions_left: 1 }), hold(4, 'held', 40, { extensions_left: 0 })], past: [] }),
      'POST /api/me/holds/1/extend': () => ({ status: 422, body: { detail: refusal } }) });
    renderAt('/holds');
    await userEvent.click(await screen.findByRole('button', { name: 'Extend a day (1 left)' }));  // used up in another tab
    expect(await screen.findByRole('alert')).toHaveTextContent(refusal);
    expect(screen.getAllByRole('button', { name: /Extend a day/ })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Cancel' })).toHaveLength(2);
  });

  it('AC-31 "I picked it up" adds the copy, asking first when it would be a second one', async () => {
    let calls = 0;
    const fetch = api({ 'GET /api/me/holds': list, 'POST /api/me/holds/1/picked-up': () => (++calls === 1
      ? { status: 409, body: { detail: { message: 'You already own this pressing', copies: 1 } } }
      : { hold: hold(1, 'picked_up', 28, { copy_id: 5 }), copy }) });
    renderAt('/holds');
    await userEvent.click(await screen.findByRole('button', { name: 'I picked it up' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('You already own this pressing');
    await userEvent.click(screen.getByRole('button', { name: 'I picked it up: add as 2nd copy' }));
    expect(await screen.findByText(/Picked up · added to your collection and off your wishlist/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Add its condition' })).toHaveAttribute('href', '/collection/5');
    const last = fetch.mock.calls.filter(([url]) => url === '/api/me/holds/1/picked-up').at(-1);
    expect(JSON.parse(String(last?.[1]?.body))).toEqual({ another_copy: true });
  });

  it('shows the saved notice and an empty state', async () => {
    api({ 'GET /api/me/holds': () => ({ waiting: [], past: [] }) });
    render(<MemoryRouter initialEntries={[{ pathname: '/holds', state: { saved: 9 } }]}><AuthProvider><WishlistProvider>
      <Routes><Route path="/holds" element={<HoldsPage />} /></Routes></WishlistProvider></AuthProvider></MemoryRouter>);
    expect(await screen.findByRole('status')).toHaveTextContent("Hold saved. We'll remind you the day before it ends.");
    expect(screen.getByText(/No holds right now/)).toBeVisible();
  });
});

describe('Hold expired (Holds rule 5)', () => {
  it('AC-30 holds it again for 48 hours while the shop still lists it, at the price now', async () => {
    const fetch = api({ 'GET /api/me/holds/2': () => hold(2, 'expired', -30, { price_now: 22 }),
      'POST /api/me/holds/2/again': () => hold(2, 'held', 48), 'GET /api/me/holds': () => ({ waiting: [hold(2, 'held', 48)], past: [] }) });
    renderAt('/holds/2');
    expect(await screen.findByText('Hold expired')).toBeVisible();
    expect(screen.getByText('Good news: Spin Cycle Records still lists it.')).toBeVisible();
    const again = screen.getByRole('button', { name: /Hold it again/ });
    expect(again).toHaveTextContent('Another 48 hours · now $22.00');
    expect(screen.getByRole('link', { name: 'See other shops with it' })).toHaveAttribute('href', '/albums/1/stores');
    expect(screen.getByRole('link', { name: 'Not now, just alert me later' })).toHaveAttribute('href', '/wishlist/7/alert');
    await userEvent.click(again);
    expect(await screen.findByText("Hold saved. We'll remind you the day before it ends.")).toBeVisible();
    expect(fetch).toHaveBeenCalledWith('/api/me/holds/2/again', expect.objectContaining({ method: 'POST' }));
  });

  it('offers other shops when it is no longer listed', async () => {
    api({ 'GET /api/me/holds/2': () => hold(2, 'expired', -30, { still_listed: false, price_now: null, wishlist_item_id: null }) });
    renderAt('/holds/2');
    expect(await screen.findByText('Spin Cycle Records no longer lists it. It may have sold.')).toBeVisible();
    expect(screen.queryByRole('button', { name: /Hold it again/ })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Not now, just alert me later' })).toBeNull();
  });

  it.each([[409, 'This copy is already on hold', 'This copy is already on hold'], [500, 'stack trace', "Couldn't save. Try again."]])(
    'holding again fails with %i: says why and stays here (#305)', async (status, detail, shown) => {
      const fetch = api({ 'GET /api/me/holds/2': () => hold(2, 'expired', -30), 'POST /api/me/holds/2/again': () => ({ status, body: { detail } }) });
      renderAt('/holds/2');
      await userEvent.click(await screen.findByRole('button', { name: /Hold it again/ }));
      expect(await screen.findByText(shown)).toBeVisible();
      expect(screen.getByRole('button', { name: /Hold it again/ })).toBeEnabled();
      expect(fetch.mock.calls.filter(([url]) => url === '/api/me/holds/2')).toHaveLength(2);  // and checks the hold again
    });

  it('a hold that could not load can be tried again (#305)', async () => {
    let up = false;
    api({ 'GET /api/me/holds/2': () => up ? hold(2, 'expired', -30) : { status: 500, body: {} } });
    renderAt('/holds/2');
    const retry = await screen.findByRole('button', { name: /Try again/ });
    up = true;
    await userEvent.click(retry);
    expect(await screen.findByText('Hold expired')).toBeVisible();
  });

  it("says when a hold isn't yours", async () => {
    api({});
    renderAt('/holds/99');
    expect(await screen.findByText("That hold isn't one of yours.")).toBeVisible();
  });
});
