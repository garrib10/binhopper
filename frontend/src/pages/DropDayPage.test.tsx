import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dropDay, dropPlan, dropRoute } from '../../test/fake-api';
import { AuthProvider } from '../AuthContext';
import { DropDayCard } from '../components/DropDayCard';
import { countdown, daysTo, dayLabel, expectsLine, findReleases } from '../dropDay';
import { loadLocation } from '../location';
import { forgetPageData } from '../pageData';
import { DropDayPage } from './DropDayPage';
import { DropRoutePage } from './DropRoutePage';

vi.mock('../components/RouteMap', () => ({ RouteMap: ({ stops }: { stops: { name: string }[] }) => <div data-testid="map">{stops.map((s) => s.name).join('|')}</div> }));

const me = { id: 1, username: 'a', email: 'a@example.com', email_verified: true, sign_in_methods: ['password'], photo: null };
const gone = () => new Response(null, { status: 204 });
type Answer = Response | Promise<Response>;
interface Fake { me?: Answer; plan?: (url: URL) => Answer; route?: (url: URL) => Answer; day?: () => Answer; pick?: (method: string, id: number) => Answer }
function api({ me: who, plan, route, day, pick }: Fake = {}) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(String(input), 'http://x');
    if (url.pathname === '/api/auth/me') return who ?? Response.json(me);
    if (url.pathname === '/api/drop-day') return day?.() ?? Response.json({ drop_day: dropDay() });
    if (url.pathname === '/api/drop-day/plan') return plan?.(url) ?? Response.json(dropPlan);
    if (url.pathname === '/api/drop-day/route') return route?.(url) ?? Response.json(dropRoute);
    if (url.pathname.startsWith('/api/me/drop-day/picks/')) return pick?.(init?.method ?? 'GET', Number(url.pathname.split('/').pop())) ?? gone();
    return Response.json({}, { status: 404 });
  });
}
const signedOut = () => new Response('{}', { status: 401 });
const Where = () => { const l = useLocation(); return <output data-testid="where">{l.pathname + l.search}</output>; };
const open = (path = '/record-store-day') => render(<MemoryRouter initialEntries={[path]}><AuthProvider><Where /><Routes>
  <Route path="/record-store-day" element={<DropDayPage />} /><Route path="/record-store-day/route" element={<DropRoutePage />} />
  <Route path="/search" element={<DropDayCard />} /><Route path="*" element={null} /></Routes></AuthProvider></MemoryRouter>);
const desktop = () => vi.stubGlobal('matchMedia', (query: string) => ({ matches: /min-width/.test(query), media: query, addEventListener() {}, removeEventListener() {} }));
const asked = (fetch: ReturnType<typeof api>, path: string) => fetch.mock.calls.filter(([u]) => String(u).startsWith(path)).length;

beforeEach(() => { localStorage.clear(); forgetPageData(); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('Record Store Day (#57)', () => {
  it('AC-61 releases, shops and my list on a phone, one at a time', async () => {
    api(); open();
    expect(await screen.findByText('12 days to go · 2 on your list · 3 shops near you')).toBeVisible();
    expect(screen.getByText(`Record Store Day · ${dayLabel(dropDay().day)}`)).toBeVisible();
    expect(screen.getAllByRole('listitem')).toHaveLength(6);
    expect(screen.queryByText('Spin Cycle Records')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Shops' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/record-store-day?show=shops');
    const cards = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(cards[0]).toMatch(/Spin Cycle Records3.2 miDoors 7 am · Line wristbands at 6Expects 2 of your picks/);
    expect(cards[1]).toMatch(/Second Pressing.*Expects 1 of your picks/);
    expect(cards[2]).toMatch(/Groove Merchant.*Door time not shared yetStock not shared yet/);
    expect(screen.getByText(/Nothing is guaranteed until the day/)).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Call shop: Groove Merchant' })).toBeNull();  // no number
    expect(screen.getByRole('link', { name: 'Directions: Groove Merchant' })).toHaveAttribute('href', expect.stringContaining('google.com/maps'));
    await userEvent.click(screen.getByRole('button', { name: 'My list (2)' }));
    expect(screen.getByText('Expected at Spin Cycle Records and Second Pressing')).toBeVisible();
    expect(screen.getByText('Expected at Spin Cycle Records')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Plan my drop-day route' })).toHaveAttribute('href', '/record-store-day/route');
  });

  it('AC-61 desktop shows shops beside the releases, even from a phone link to Shops', async () => {
    desktop(); api(); open('/record-store-day?show=shops');
    expect(await screen.findByRole('heading', { name: 'Shops taking part' })).toBeVisible();
    expect(screen.getByText('Night Garden')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Shops' })).toBeNull();
    expect(screen.getByRole('button', { name: 'All releases' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'My list (2)' }));
    expect(screen.getByRole('heading', { name: 'Shops taking part' })).toBeVisible();
    expect(screen.queryByText('Porch Songs')).toBeNull();
  });

  it('AC-61 finds a release by artist or title, and says when nothing matches', async () => {
    api(); open();
    const box = await screen.findByLabelText('Find a release');
    await userEvent.type(box, 'garden lowlight');
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByText('1 release found')).toBeInTheDocument();
    await userEvent.clear(box); await userEvent.type(box, 'zzz');
    expect(screen.getByRole('heading', { name: 'No release matches “zzz”' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Show all releases' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(6);
  });

  it("AC-61 before the list is out it says so and points to the shops", async () => {
    api({ plan: () => Response.json({ ...dropPlan, drop_day: dropDay(38, 0), releases: [], picks: [] }) }); open();
    expect(await screen.findByText('38 days to go · 3 shops near you')).toBeVisible();
    expect(screen.getByRole('heading', { name: "The release list isn't out yet" })).toBeVisible();
    expect(screen.queryByRole('group', { name: 'Show' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'See shops near you' }));
    expect(screen.getByText('Spin Cycle Records')).toBeVisible();
  });

  it('AC-62 adds and removes at once, and saves it', async () => {
    const saved: string[] = [];
    api({ pick: (method, id) => { saved.push(`${method} ${id}`); return gone(); } }); open();
    const garden = await screen.findByRole('button', { name: 'Night Garden on my list' });
    expect(garden).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(garden);
    expect(garden).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(screen.getByRole('button', { name: 'Porch Songs on my list' }));
    expect(screen.getByRole('button', { name: 'My list (2)' })).toBeVisible();
    await waitFor(() => expect(saved).toEqual(['DELETE 1', 'POST 6']));
  });

  it('AC-62 quick taps on one record are saved in order, so the last one wins', async () => {
    const saved: string[] = [];
    let finish = () => {};
    api({ pick: (method) => { saved.push(method); return saved.length === 1 ? new Promise((r) => { finish = () => r(gone()); }) : gone(); } }); open();
    const button = await screen.findByRole('button', { name: 'Porch Songs on my list' });
    await userEvent.click(button); await userEvent.click(button);
    await waitFor(() => expect(saved).toEqual(['POST']));
    expect(button).toHaveAttribute('aria-pressed', 'false');
    await act(async () => finish());
    await waitFor(() => expect(saved).toEqual(['POST', 'DELETE']));
    expect(button).toHaveAttribute('aria-pressed', 'false');
  });

  it.each([[500, "Couldn't update your list. Try again."], [404, "Porch Songs isn't on the release list any more."]])(
    'AC-62 a failed save (%i) puts it back and says so', async (status, message) => {
      api({ pick: () => Response.json({ detail: 'x' }, { status }) }); open();
      const button = await screen.findByRole('button', { name: 'Porch Songs on my list' });
      await userEvent.click(button);
      expect(await screen.findByRole('alert')).toHaveTextContent(message);
      expect(button).toHaveAttribute('aria-pressed', 'false');
      expect(screen.getByRole('button', { name: 'My list (2)' })).toBeVisible();
    });

  it('AC-62 signed out: adding goes to sign-in and comes back, and My list says why', async () => {
    const fetch = api({ me: signedOut(), plan: () => Response.json({ ...dropPlan, picks: [] }) }); open();
    expect(await screen.findByRole('link', { name: 'Sign in to add Night Garden to your list' })).toHaveAttribute('href', '/sign-in?return_to=%2Frecord-store-day');
    await userEvent.click(screen.getByRole('button', { name: 'My list (0)' }));
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/sign-in?return_to=%2Frecord-store-day%3Fshow%3Dlist');
    expect(asked(fetch, '/api/me/')).toBe(0);
  });

  it('AC-62 an empty list says what to do', async () => {
    api({ plan: () => Response.json({ ...dropPlan, picks: [] }) }); open('/record-store-day?show=list');
    expect(await screen.findByRole('heading', { name: 'Nothing on your list yet' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'See the releases' }));
    expect(screen.getByText('Night Garden')).toBeVisible();
  });

  it('AC-61 no shop in range offers the radius that reaches the nearest one', async () => {
    const fetch = api({ plan: (url) => Response.json(url.searchParams.get('radius') === '100' ? dropPlan
      : { ...dropPlan, shops: [], nearest: { name: 'Far Out', distance_mi: 80.2, radius_mi: 100 } }) });
    open('/record-store-day?show=shops');
    expect(await screen.findByText('The nearest we know of is Far Out, 80.2 mi away.')).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Plan my drop-day route' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Search within 100 mi' }));
    expect(await screen.findByText('Spin Cycle Records')).toBeVisible();
    expect(loadLocation().radius).toBe(100);
    expect(asked(fetch, '/api/drop-day/plan')).toBe(2);
  });

  it('AC-60 between drop days, or once it is over here, the page says so', async () => {
    api({ plan: () => Response.json({ ...dropPlan, drop_day: null, releases: [], shops: [] }) });
    const first = open();
    expect(await screen.findByRole('heading', { name: 'No Record Store Day coming up' })).toBeVisible();
    first.unmount(); vi.restoreAllMocks(); forgetPageData();
    api({ plan: () => Response.json({ ...dropPlan, drop_day: dropDay(-1) }) }); open();
    expect(await screen.findByRole('heading', { name: 'No Record Store Day coming up' })).toBeVisible();
  });

  it('AC-61 a server error offers Try again; an unknown ZIP says so', async () => {
    let status = 500;
    api({ plan: () => status === 200 ? Response.json(dropPlan) : Response.json({ detail: 'Unknown ZIP code' }, { status }) });
    const first = open();
    expect(await screen.findByRole('alert')).toBeVisible();
    status = 200;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Night Garden')).toBeVisible();
    first.unmount(); forgetPageData(); status = 404; open();
    await screen.findByRole('alert');
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(screen.getByLabelText('ZIP code')).toBeVisible();  // to put it right
  });

  it('AC-61 an answer for the old radius never replaces the new one', async () => {
    const replies: Record<string, (r: Response) => void> = {};
    api({ plan: (url) => new Promise((resolve) => { replies[url.searchParams.get('radius')!] = resolve; }) });
    desktop(); open();
    await waitFor(() => expect(replies['25']).toBeDefined());
    await userEvent.click(screen.getByRole('button', { name: '50 mi' }));
    await waitFor(() => expect(replies['50']).toBeDefined());
    await act(async () => replies['50'](Response.json({ ...dropPlan, radius_mi: 50, shops: dropPlan.shops.slice(0, 1) })));
    await act(async () => replies['25'](Response.json(dropPlan)));
    expect(screen.getByText('12 days to go · 2 on your list · 1 shop near you')).toBeVisible();
  });
});

describe('Record Store Day route', () => {
  it('AC-63 lists the stops in order with doors and expected picks', async () => {
    api({ route: () => Response.json({ ...dropRoute, unplaced: ['Porch Songs'] }) }); open('/record-store-day/route');
    expect(await screen.findByText(/3 shops · 21.7 mi · 2 of your picks expected/)).toBeVisible();
    const stops = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(stops[0]).toMatch(/Spin Cycle Records3.2 mi from your startDoors 7 am.*Expects Night Garden and Demos & Detours/);
    expect(stops[2]).toMatch(/Groove Merchant13 mi from the last stopDoor time not shared yetStock not shared yet/);
    expect(screen.getByText('Porch Songs. Ask when you call.')).toBeVisible();
    expect(new URL(screen.getByRole('link', { name: 'Start in Maps' }).getAttribute('href')!).searchParams.get('waypoints')).toBe('40.76,-74|40.72,-73.95');
  });

  it('AC-63 nothing in range, no drop day, and errors', async () => {
    const cases: [Response, RegExp][] = [
      [Response.json({ ...dropRoute, stops: [], nearest: null }), /No shop taking part within 25 mi/],
      [Response.json({ ...dropRoute, drop_day: null, stops: [] }), /No Record Store Day coming up/]];
    for (const [answer, heading] of cases) {
      api({ route: () => answer });
      const page = open('/record-store-day/route');
      expect(await screen.findByRole('heading', { name: heading })).toBeVisible();
      expect(screen.queryByRole('link', { name: 'Start in Maps' })).toBeNull();
      page.unmount(); vi.restoreAllMocks(); forgetPageData();
    }
    let ok = false;
    api({ route: () => ok ? Response.json(dropRoute) : Response.json({}, { status: 503 }) }); open('/record-store-day/route');
    await screen.findByRole('alert');
    ok = true;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('link', { name: 'Start in Maps' })).toBeVisible();
  });
});

describe('The card on Search', () => {
  it.each([[12, 'Record Store Day is in 12 days'], [1, 'Record Store Day is tomorrow'], [0, 'Record Store Day is today']])('AC-60 %i days before', async (days, title) => {
    api({ day: () => Response.json({ drop_day: dropDay(days) }) }); open('/search');
    const card = await screen.findByRole('region', { name: title });
    expect(within(card).getByRole('link', { name: 'Plan your day' })).toHaveAttribute('href', '/record-store-day');
  });

  it('AC-60 shows nothing between drop days, after it, or when the server fails', async () => {
    for (const day of [() => Response.json({ drop_day: null }), () => Response.json({ drop_day: dropDay(-1) }), () => Response.json({}, { status: 500 })]) {
      const fetch = api({ day }); const page = open('/search');
      await waitFor(() => expect(asked(fetch, '/api/drop-day')).toBe(1));
      await act(async () => {});
      expect(screen.queryByText(/Record Store Day/)).toBeNull();
      page.unmount(); vi.restoreAllMocks();
    }
  });

  it('AC-60 is in place at once on the next visit, and leaves when the day was removed', async () => {
    api(); const page = open('/search');
    await screen.findByText('Record Store Day is in 12 days');
    page.unmount(); vi.restoreAllMocks();
    api({ day: () => Response.json({ drop_day: null }) }); open('/search');
    expect(screen.getByText('Record Store Day is in 12 days')).toBeVisible();  // before any answer
    await waitFor(() => expect(screen.queryByText(/Record Store Day is/)).toBeNull());
    expect(localStorage.getItem('binhopper.dropDay')).toBeNull();
  });

  it.each(['not json', '{}', '{"name":"X","day":"soon","releases":1}', 'null'])('AC-60 ignores damaged storage: %s', async (saved) => {
    localStorage.setItem('binhopper.dropDay', saved);
    const fetch = api({ day: () => Response.json({ drop_day: null }) }); open('/search');
    await waitFor(() => expect(asked(fetch, '/api/drop-day')).toBe(1));
    expect(screen.queryByText(/Plan your day/)).toBeNull();
  });
});

describe('Record Store Day helpers', () => {
  it('AC-60 counts calendar days, whatever the hour or a clock change', () => {
    expect(daysTo('2027-04-17', new Date(2027, 3, 17, 23, 59))).toBe(0);
    expect(daysTo('2027-04-17', new Date(2027, 3, 16, 23, 59))).toBe(1);
    expect(daysTo('2027-04-17', new Date(2027, 2, 6, 0, 1))).toBe(42);  // across the change to summer time
    expect(daysTo('2027-04-17', new Date(2027, 3, 18, 0, 1))).toBe(-1);
    expect([countdown(0), countdown(1), countdown(2)]).toEqual(['Today', '1 day to go', '2 days to go']);
    expect(dayLabel('2027-04-17')).toBe('Saturday, April 17');
  });

  it('AC-61 says only what a shop has told us', () => {
    expect(expectsLine({ expects: null }, [1])).toBe('Stock not shared yet');
    expect(expectsLine({ expects: [2] }, [1])).toBe("Hasn't said it expects your picks");
    expect(expectsLine({ expects: [1] }, [])).toBe('Expects 1 release on the list');
    expect(expectsLine({ expects: [] }, [])).toBe('Expects none of the releases on the list');
  });

  it('AC-61 finds names whatever the accents', () => {
    const list = [{ id: 1, artist: 'Björk', title: 'Début', format: null, details: null }];
    expect(findReleases(list, ' bjork  DEBUT ')).toHaveLength(1);
    expect(findReleases(list, 'bjork homogenic')).toHaveLength(0);
    expect(findReleases(list, '  ')).toHaveLength(1);
  });
});
