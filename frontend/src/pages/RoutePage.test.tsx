import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { route as sample } from '../../test/fake-api';
import { loadLocation } from '../location';
import { forgetPageData } from '../pageData';
import { leftOutLines, mapsUrl, routeSummary, titles, type CrateRoute, type RouteLeftOut, type RoutePlan } from '../route';
import { addToWishlist } from '../wishlist';
import { RoutePage } from './RoutePage';

// jsdom can't draw maps: the real one is checked in browsers (e2e/route.spec.ts).
vi.mock('../components/RouteMap', () => ({ RouteMap: ({ stops }: { stops: { name: string }[] }) => <div data-testid="map">{stops.map((s) => s.name).join('|')}</div> }));

const route = sample as unknown as CrateRoute;
const none: CrateRoute = { ...route, fewest: null, most: null };
type Answer = Response | Promise<Response>;
function api(answer: (url: URL) => Answer) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => answer(new URL(String(input), 'http://x')));
}
const Where = () => { const l = useLocation(); return <output data-testid="where">{l.pathname + l.search}</output>; };
const open = (path = '/wishlist/route') => render(<MemoryRouter initialEntries={[path]}><Where /><Routes>
  <Route path="/wishlist/route" element={<RoutePage />} /><Route path="*" element={null} /></Routes></MemoryRouter>);
const stops = () => screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);

beforeEach(() => { localStorage.clear(); forgetPageData(); });
afterEach(() => vi.restoreAllMocks());

describe('Crate-digging route (#56)', () => {
  it('AC-52 opens with the fewest stops, and switches to the most finds', async () => {
    api(() => Response.json(route));
    open();
    expect(await screen.findByText('2 shops · 8.7 mi · 3 of your 6 wishlist records')).toBeVisible();
    expect(stops()).toEqual(['Spin Cycle Records', 'Second Pressing']);
    await userEvent.click(screen.getByRole('button', { name: 'Most wishlist finds' }));
    expect(screen.getByText('3 shops · 21.7 mi · 4 of your 6 wishlist records')).toBeVisible();
    expect(stops()).toEqual(['Spin Cycle Records', 'Second Pressing', 'Groove Merchant']);
    expect(screen.getByTestId('map')).toHaveTextContent('Spin Cycle Records|Second Pressing|Groove Merchant');
    expect(screen.getByRole('button', { name: 'Most wishlist finds' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('where')).toHaveTextContent('/wishlist/route?stops=most');  // Back from a shop keeps it
    await userEvent.click(screen.getByRole('button', { name: 'Fewest stops' }));
    expect(stops()).toHaveLength(2);
  });

  it('AC-52 hides the choice when both visit the same shops, even from a link that asks for the most', async () => {
    api(() => Response.json({ ...route, most: route.fewest }));
    open('/wishlist/route?stops=most');
    expect(await screen.findByText(/^2 shops/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Fewest stops' })).toBeNull();
  });

  it('AC-53 shows what each shop has, and warns about old stock and closed shops', async () => {
    api(() => Response.json(route));
    open('/wishlist/route?stops=most');
    const [spin, second, groove] = (await screen.findAllByRole('listitem')).filter((li) => li.className === 'route-stop');
    expect(within(spin).getByText('$26 · New')).toBeVisible();
    expect(within(spin).getByRole('link', { name: 'Rumours' })).toHaveAttribute('href', '/records/1');
    expect(within(spin).getByRole('link', { name: 'Data provided by Discogs. Rumours' })).toHaveAttribute('href', 'https://www.discogs.com/sell/item/1');
    expect(within(spin).getByRole('link', { name: 'Call shop: Spin Cycle Records' })).toHaveAttribute('href', 'tel:+12125550101');
    expect(within(second).getByText('$18.50 · VG+')).toBeVisible();
    expect(within(second).queryByRole('link', { name: /Call/ })).toBeNull();  // no phone, and no hours claimed
    expect(within(second).getByText('5.5 mi from the last stop')).toBeVisible();
    expect(within(groove).getByText('Closed today')).toBeVisible();
    expect(within(groove).getByText('May be out of date. It may have sold.')).toBeVisible();
    expect(within(groove).getByRole('link', { name: 'Call to confirm: Groove Merchant' })).toBeVisible();
  });

  it('AC-53 Start in Maps carries every stop in order', async () => {
    api(() => Response.json(route));
    open('/wishlist/route?stops=most');
    const url = new URL((await screen.findByRole('link', { name: 'Start in Maps' })).getAttribute('href')!);
    expect(url.origin + url.pathname).toBe('https://www.google.com/maps/dir/');
    expect(Object.fromEntries(url.searchParams)).toEqual({ api: '1', travelmode: 'driving', waypoints: '40.76,-74|40.72,-73.95', destination: '40.82,-74.2' });
    expect(new URL(mapsUrl([{ lat: 1, lng: 2 }])).searchParams.has('waypoints')).toBe(false);
  });

  it('AC-55 an empty wishlist offers Search and no ZIP to fill in', async () => {
    api(() => Response.json({ ...none, wishlist_count: 0 }));
    open();
    expect(await screen.findByRole('heading', { name: 'Your wishlist is empty' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Find records' })).toHaveAttribute('href', '/search');
    expect(screen.queryByLabelText('Start ZIP')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Start in Maps' })).toBeNull();
  });

  it('AC-55 nothing in range offers the radius that reaches the nearest copy, and searches it', async () => {
    api((url) => Response.json(url.searchParams.get('radius') === '100' ? { ...route, radius_mi: 100 }
      : { ...none, nearest: { title: 'Blue', store_name: 'Far Out', distance_mi: 61.2, radius_mi: 100 } }));
    open();
    expect(await screen.findByRole('heading', { name: 'Nothing to dig for within 25 mi' })).toBeVisible();
    expect(screen.getByText(/The nearest is Blue at Far Out, 61.2 mi away/)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Search within 100 mi' }));  // not 50, which finds nothing
    expect(await screen.findByText(/^2 shops/)).toBeVisible();
    expect(screen.getByRole('button', { name: '100 mi' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('AC-55 nothing anywhere, or only copies reported missing today, makes no promises', async () => {
    api(() => Response.json({ ...none, missing: ['Blue'], nearest: { title: 'Low', store_name: 'Far', distance_mi: 130, radius_mi: null } }));
    open();
    expect(await screen.findByText('Reported missing from the shelf today: Blue.')).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Search within/ })).toBeNull();
    expect(screen.getByRole('link', { name: 'Back to your wishlist' })).toHaveAttribute('href', '/wishlist');
  });

  it("AC-56 a server error or no connection offers Try again, which works", async () => {
    let calls = 0;
    api(() => { calls += 1; if (calls === 1) return Promise.reject(new TypeError('offline')); return calls === 2 ? new Response('oops', { status: 500 }) : Response.json(route); });
    open();
    expect(await screen.findByRole('alert')).toHaveTextContent(/reach/i);
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(calls).toBe(2));
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(/^2 shops/)).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('AC-04 AC-56 a bad ZIP changes nothing, and an unknown one says so and can be corrected', async () => {
    const fetches = api((url) => url.searchParams.get('zip') === '99999' ? Response.json({ detail: 'Unknown ZIP code' }, { status: 404 }) : Response.json(route));
    open();
    await screen.findByText(/^2 shops/);
    const zip = screen.getByLabelText('Start ZIP');
    await userEvent.clear(zip); await userEvent.type(zip, '12{Enter}');
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a 5-digit ZIP code');
    expect(fetches).toHaveBeenCalledTimes(1);
    await userEvent.clear(zip); await userEvent.type(zip, '99999{Enter}');
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/ZIP/));
    expect(screen.queryByRole('link', { name: 'Start in Maps' })).toBeNull();  // never the old route under a new ZIP
    await userEvent.clear(zip); await userEvent.type(zip, '10011{Enter}');
    expect(await screen.findByText(/^2 shops/)).toBeVisible();
    expect(loadLocation()).toEqual({ zip: '10011', radius: 25 });
  });

  it('AC-56 a slow answer for the old radius never replaces the new one', async () => {
    let finishOld = (_: Response) => {};
    api((url) => url.searchParams.get('radius') === '25' ? new Promise((done) => { finishOld = done; })
      : Response.json({ ...route, radius_mi: 50, fewest: route.most }));
    open();
    await userEvent.click(screen.getByRole('button', { name: '50 mi' }));
    expect(await screen.findByText(/^3 shops/)).toBeVisible();
    finishOld(Response.json(route));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByText(/^3 shops/)).toBeVisible();
  });

  it('AC-56 coming back shows the last route at once, but not one planned before the wishlist changed', async () => {
    api((url) => url.pathname.endsWith('/route') ? Response.json(route) : Response.json({ id: 9 }, { status: 201 }));
    open().unmount();
    const first = open();
    await screen.findByText(/^2 shops/);
    first.unmount();
    api(() => new Promise(() => {}));  // nothing answers from here
    const again = open();
    expect(screen.getByText(/^2 shops/)).toBeVisible();
    again.unmount();
    api(() => Response.json({ id: 9 }, { status: 201 }));
    await addToWishlist(5);
    api(() => new Promise(() => {}));
    open();
    expect(screen.queryByText(/^2 shops/)).toBeNull();
    expect(screen.getByText('Planning your route…')).toBeInTheDocument();
  });
});

describe('route wording', () => {
  const left = (title: string, reason: RouteLeftOut['reason'], n = 1): RouteLeftOut =>
    ({ item_id: n, title, reason, store_name: reason === 'elsewhere' ? 'Groove' : null, distance_mi: reason === 'elsewhere' ? 21.4 : null });
  it('one of everything reads as one', () => {
    const plan = { ...route.fewest!, total_mi: 3.2, stops: [{ ...route.fewest!.stops[1] }] } as RoutePlan;
    expect(routeSummary(plan, 1)).toBe('1 shop · 3.2 mi · 1 of your 1 wishlist record');
    expect(titles(['Low'])).toBe('Low');
    expect(titles(['Low', 'Aja'])).toBe('Low and Aja');
  });
  it('a long wishlist stays short', () => {
    const many = Array.from({ length: 300 }, (_, i) => `R${i}`);
    expect(titles(many)).toBe('R0, R1, R2, R3, R4 and 295 more');
    expect(leftOutLines(many.map((t) => left(t, 'elsewhere')), 25)).toHaveLength(6);
  });
  it('AC-53 says why each record is left out', () => {
    expect(leftOutLines([left('Blonde', 'elsewhere'), left('Blue', 'missing'), left('Aja', 'out_of_stock')], 25)).toEqual([
      'Blonde is at Groove, 21.4 mi from your start.', 'Reported missing from the shelf today: Blue.',
      'No copy that fits what you want within 25 mi: Aja.']);
  });
});
