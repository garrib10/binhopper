import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '../App';
import { suggest } from '../components/SearchFilters';
import { forgetPageData } from '../pageData';
import { resultCount } from './SearchPage';

const album = { id: 1, title: 'Rumours', artist: { id: 1, name: 'Fleetwood Mac' }, year: 1977,
  format: 'LP', cover_url: null, label: 'Warner Bros.', store_count: 3, lowest_price: 26, nearest_outside_mi: null,
  discogs_url: 'https://www.discogs.com/master/1' };
const catalog = { first_year: 1955, genres: [{ name: 'Rock', albums: 9, styles: ['Shoegaze', 'Pop Rock'] }, { name: 'Brass & Military', albums: 1, styles: [] }] };
type Answer = Record<string, unknown> | ((params: URLSearchParams) => Record<string, unknown>);

beforeEach(() => { vi.useFakeTimers({ now: new Date('2026-12-27T12:00:00') }); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); localStorage.clear(); forgetPageData(); });

function Where() { const { pathname, search } = useLocation(); return <output data-testid="where">{pathname + decodeURIComponent(search)}</output>; }
const where = () => screen.getByTestId('where').textContent;
async function advance(ms = 0) { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); }
async function open(path = '/search', { answer = { albums: [album], artists: [] } as Answer, desktop = false } = {}) {
  if (desktop) vi.stubGlobal('matchMedia', (query: string) => ({ matches: /min-width/.test(query), media: query, addEventListener() {}, removeEventListener() {} }));
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = new URL(String(input), 'http://test');
    if (url.pathname === '/api/genres') return Response.json(catalog);
    if (url.pathname === '/api/search') return Response.json(typeof answer === 'function' ? answer(url.searchParams) : answer);
    return Response.json({}, { status: 401 });
  });
  render(<MemoryRouter initialEntries={[path]}><AppShell /><Where /></MemoryRouter>);
  await advance();
  const searches = () => fetch.mock.calls.map(([url]) => new URL(String(url), 'http://test')).filter((u) => u.pathname === '/api/search').map((u) => u.searchParams);
  return { fetch, searches, last: () => searches().at(-1)! };
}
const type = (text: string) => fireEvent.change(screen.getByLabelText('Search records'), { target: { value: text } });
const press = async (name: string | RegExp) => { fireEvent.click(screen.getByRole('button', { name })); await advance(); };
const toggle = () => screen.getByRole('button', { name: /^(Show|Hide) filters/ });

it('AC-12 sends nothing for 1 character and debounces until typing pauses', async () => {
  const { searches, last } = await open();
  const before = searches().length;
  type('R'); await advance(500);
  expect(searches()).toHaveLength(before);
  expect(screen.getByText('Type at least 2 characters to search artist, album or label.')).toBeVisible();
  type('Ru'); await advance(299);
  expect(searches()).toHaveLength(before);
  type('Rum'); await advance(300);
  expect(searches()).toHaveLength(before + 1);
  expect(last().get('q')).toBe('Rum');
  expect(screen.getByText('Rumours')).toBeVisible();
});

describe('AC-48 one page, filters only when asked for', () => {
  it.each([['phone', false], ['desktop', true]])('opens with popular records nearby and the filters hidden (%s)', async (_, desktop) => {
    const { last } = await open('/search', { desktop });
    expect(screen.getByRole('heading', { level: 1, name: 'Find a record' })).toBeVisible();
    expect(screen.getByText('Popular and in stock near you')).toBeVisible();
    expect(screen.getByRole('link', { name: /Rumours.*Fleetwood Mac/ })).toBeVisible();
    expect([last().has('q'), last().get('zip'), last().get('radius'), last().get('type')]).toEqual([false, '10011', '25', 'all']);
    expect(toggle()).toHaveTextContent('Show filters');
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByLabelText('From')).toBeNull();
    type('rumours'); await advance(300);
    expect(screen.getByRole('heading', { level: 1, name: 'Results for “rumours”' })).toBeVisible();
    expect(screen.queryByLabelText('From')).toBeNull();  // searching doesn't open them
  });

  it('on desktop they open beside the results and stay open while changing them', async () => {
    const { last } = await open('/search', { desktop: true });
    await press('Show filters');
    expect(toggle()).toHaveTextContent('Hide filters');
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
    const panel = screen.getByRole('complementary', { name: 'Filters' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Rock' })); await advance();
    fireEvent.click(within(panel).getByLabelText('LP')); await advance();
    expect([last().getAll('genre'), last().get('lp')]).toEqual([['Rock'], 'true']);
    expect(screen.getByLabelText('LP')).toBeChecked();
    expect(screen.getByRole('button', { name: 'Clear all (2)' })).toBeVisible();
  });

  it('on phones they open in a sheet that says how many albums it will show', async () => {
    await open('/search?genre=Rock');
    await press('Show filters (1)');
    const sheet = screen.getByRole('dialog', { name: 'Filters' });
    expect(within(sheet).getByRole('group', { name: 'Sort' })).toBeVisible();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Show 1 album' })); await advance();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(toggle()).toHaveTextContent('Show filters (1)');
  });
});

describe('AC-49 filters', () => {
  const FULL = '/search?q=love&genre=Rock&year_from=1970&year_to=1979&in_stock_nearby=true&max_price=30&min_condition=VG%2B';
  it('hiding them keeps them on: a count, and one button each to take it off', async () => {
    const { last } = await open(FULL, { desktop: true });
    expect(toggle()).toHaveTextContent('Show filters (5)');
    const chips = screen.getByRole('list', { name: 'Filters that are on' });
    expect(within(chips).getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual(
      ['Remove Rock', 'Remove 1970s', 'Remove In stock nearby', 'Remove Up to $30', 'Remove Used: VG+ or better', 'Clear all (5)']);
    expect([last().get('max_price'), last().get('min_condition'), last().get('year_from')]).toEqual(['30', 'VG+', '1970']);
    await press('Remove 1970s');
    expect(where()).toBe('/search?q=love&genre=Rock&in_stock_nearby=true&max_price=30&min_condition=VG+');
    expect(toggle()).toHaveFocus();
  });

  it('Clear all takes every filter off, genres and years too, and keeps the words', async () => {
    const { last } = await open(FULL);
    await press('Clear all (5)');
    expect(where()).toBe('/search?q=love');
    expect([...last().keys()].sort()).toEqual(['q', 'radius', 'type', 'zip']);
    expect(screen.queryByRole('button', { name: /^Clear all/ })).toBeNull();
    expect(toggle()).toHaveFocus();
  });

  it('years: a decade fills both, backwards years swap, Any means no limit', async () => {
    const { last } = await open('/search', { desktop: true });
    await press('Show filters');
    await press('1990s');
    expect([screen.getByLabelText('From'), screen.getByLabelText('To')].map((s) => (s as HTMLSelectElement).value)).toEqual(['1990', '1999']);
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '1977' } }); await advance();
    expect([last().get('year_from'), last().get('year_to')]).toEqual(['1977', '1990']);
    expect(screen.getByRole('heading', { level: 1, name: '1977–1990' })).toBeVisible();
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '' } }); await advance();
    expect(screen.getByRole('heading', { level: 1, name: 'Up to 1990' })).toBeVisible();
    expect(last().has('year_from')).toBe(false);
  });

  it.each([['2026-12-27T12:00:00', '2026'], ['2027-01-01T00:30:00', '2027']])('years run from the catalog\'s first to the current one (on %s: %s)', async (now, newest) => {
    vi.setSystemTime(new Date(now));
    await open('/search', { desktop: true });
    await press('Show filters');
    const years = within(screen.getByLabelText('To')).getAllByRole('option').map((o) => o.textContent);
    expect([years[0], years[1], years.at(-1)]).toEqual(['Any', newest, '1955']);
    await press('2020s');
    expect(screen.getByLabelText('To')).toHaveValue(newest);
  });

  it('genres: the top few first, then all of them with styles, suggested as you type', async () => {
    const { last } = await open('/search', { desktop: true });
    await press('Show filters');
    const genre = screen.getByRole('group', { name: 'Genre' });
    expect(within(genre).getAllByRole('button').map((b) => b.textContent)).toEqual(
      ['Rock', 'Brass & Military', 'Jazz', 'Funk / Soul', 'Hip Hop', 'All genres and styles']);  // the catalog's own first
    await press('All genres and styles');
    expect(within(genre).getByRole('button', { name: 'Stage & Screen' })).toBeVisible();
    fireEvent.change(screen.getByLabelText('Add a genre or style'), { target: { value: 'gaze' } });
    expect(screen.getByText('1 suggestion')).toBeInTheDocument();
    await press('Add Shoegaze');
    expect(screen.getByLabelText('Add a genre or style')).toHaveValue('');
    fireEvent.change(screen.getByLabelText('Add a genre or style'), { target: { value: 'jaz' } });
    fireEvent.keyDown(screen.getByLabelText('Add a genre or style'), { key: 'Enter' }); await advance();
    expect(last().getAll('genre')).toEqual(['Shoegaze', 'Jazz']);
    await press('Fewer genres');
    expect(within(genre).getByRole('button', { name: 'Shoegaze' })).toHaveAttribute('aria-pressed', 'true');  // a picked style stays in view
  });

  it('two quick picks both count, before the address has caught up', async () => {
    await open('/search', { desktop: true });
    await press('Show filters');
    fireEvent.click(screen.getByLabelText('LP'));
    expect(screen.getByLabelText('LP')).toBeChecked();  // at once, no flicker
    fireEvent.click(screen.getByLabelText('Used'));
    fireEvent.click(screen.getByRole('button', { name: 'Rock' }));
    await advance();
    expect(where()).toBe('/search?genre=Rock&lp=true&used=true');
    expect(screen.getByRole('button', { name: 'Clear all (3)' })).toBeVisible();
  });

  it('sort, words and saved location all reach the API together', async () => {
    localStorage.setItem('binhopper.location', JSON.stringify({ zip: '06010', radius: 50 }));
    const { last } = await open('/search?q=ru&new=true', { desktop: true });
    await press('In stock near me');
    type('rumours'); await advance(300);
    expect(['q', 'new', 'sort', 'zip', 'radius'].map((k) => last().get(k))).toEqual(['rumours', 'true', 'near', '06010', '50']);
    fireEvent.submit(screen.getByRole('search')); await advance();
    expect(where()).toBe('/search?q=rumours&new=true&sort=near');  // Enter doesn't drop the filters
  });
});

describe('AC-50 artists and empty results', () => {
  const artists = Array.from({ length: 6 }, (_, i) => ({ id: i + 1, name: `Artist ${i + 1}`, image_url: null }));
  it('matching artists show above the albums, and the rest on request', async () => {
    const { last } = await open('/search?q=art', { answer: (p) => p.get('type') === 'artists'
      ? { albums: [], artists: [...artists, { id: 7, name: 'Artist 7', image_url: null }] } : { albums: [album], artists } });
    expect(screen.getByText('6+ artists, 1 album')).toBeVisible();
    const [first, second] = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect([first, second]).toEqual(['Artists', 'Albums']);
    expect(screen.getByRole('link', { name: /Artist 1/ })).toHaveAttribute('href', '/artists/1');
    await press('Show all matching artists');
    expect(last().get('type')).toBe('artists');
    expect(screen.getByRole('link', { name: /Artist 7/ })).toBeVisible();
  });

  it('nothing found gives one next step: clear the filters, or browse by genre', async () => {
    await open('/search?q=zzzz&lp=true', { answer: { albums: [], artists: [] } });
    expect(screen.getByRole('heading', { name: 'No records found' })).toBeVisible();
    await press('Clear all filters');
    expect(where()).toBe('/search?q=zzzz');
    expect(screen.getByText('Check your spelling or try another artist, album or label.')).toBeVisible();
    await press('Browse by genre');
    expect(where()).toBe('/search');
    expect(screen.getByRole('dialog', { name: 'Filters' })).toBeVisible();
  });

  it('says so when no shop nearby has records, with a way to change location', async () => {
    await open('/search', { answer: { albums: [], artists: [] } });
    const empty = screen.getByRole('heading', { name: 'Nothing in stock nearby yet' }).parentElement!;
    expect(within(empty).getByRole('link', { name: 'Change location' })).toHaveAttribute('href', '/nearby');
  });

  it('Search rule 1: a search naming a genre or style offers to browse it', async () => {
    await open('/search?q=shoegaze', { answer: { albums: [], artists: [], genres: [{ name: 'Shoegaze', genre: 'Rock' }] } });
    expect(screen.getByRole('link', { name: 'Browse Shoegaze →' })).toHaveAttribute('href', '/search?genre=Shoegaze');
    expect(screen.queryByText('No records found')).toBeNull();
  });
});

describe('AC-51 old links', () => {
  it.each([
    ['/genres', '/search', true], ['/years?decade=1970', '/search?year_from=1970&year_to=1979', true],
    ['/browse?genre=Rock&decade=1970&year=1977&sort=near', '/search?genre=Rock&year_from=1977&year_to=1977&sort=near', false],
    ['/genres/Rock/years?style=Shoegaze&decade=1990', '/search?genre=Shoegaze&year_from=1990&year_to=1999', false],
    ['/search?q=fleet&type=artists', '/search?q=fleet', false], ['/search?under_30=true', '/search?max_price=30', false],
  ])('%s opens %s', async (old, now, filtersOpen) => {
    await open(old, { desktop: true });
    expect(where()).toBe(now);
    expect(toggle()).toHaveAttribute('aria-expanded', String(filtersOpen));
    expect(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'Search' })).toHaveAttribute('aria-current', 'page');
  });
});

it('a search opened before shows at once while it refreshes', async () => {
  await open('/search?q=rumours');
  cleanup();
  vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => {}));
  render(<MemoryRouter initialEntries={['/search?q=rumours']}><AppShell /></MemoryRouter>);
  expect(screen.getByRole('link', { name: /Rumours.*Fleetwood Mac/ })).toBeVisible();
  expect(screen.getByText('1 album')).toBeVisible();
});

it('suggests nothing already picked, and starts-with matches first', () => {
  const genres = [{ name: 'Rock', albums: 1, styles: ['Punk', 'Post-Punk', 'Pop Punk'] }];
  expect(suggest('punk', genres, [])).toEqual(['Punk', 'Post-Punk', 'Pop Punk']);
  expect(suggest('punk', genres, ['punk'])).toEqual(['Post-Punk', 'Pop Punk']);
  expect(suggest('  ', genres, [])).toEqual([]);
});

it('keeps the starter genres when the catalog list cannot load', async () => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{}', { status: 500 }));
  render(<MemoryRouter initialEntries={['/genres']}><AppShell /></MemoryRouter>);
  await advance();
  expect(screen.getByRole('button', { name: 'Funk / Soul' })).toBeVisible();
});

it('shows the notice the Discogs API terms require on every screen', async () => {
  await open();
  expect(screen.getByRole('contentinfo')).toHaveTextContent(
    'This application uses Discogs’ API but is not affiliated with, sponsored or endorsed by Discogs. ‘Discogs’ is a trademark of Zink Media, LLC.');
});

it('keeps Appearance out of the header: it lives in You › Settings only', async () => {
  await open();
  expect(screen.getByRole('banner')).not.toHaveTextContent('Match system');
  expect(screen.queryByRole('group', { name: 'Appearance' })).toBeNull();
});

it('counts results in plain words (#180)', () => {
  const some = (albums: number, artists = 0) => ({ albums: Array(albums).fill(album), artists: Array(artists).fill({ id: 1, name: 'A', image_url: null }) });
  expect([resultCount(some(1)), resultCount(some(0)), resultCount(some(3, 1)), resultCount(some(50)), resultCount(some(37), 50)])
    .toEqual(['1 album', '0 albums', '1 artist, 3 albums', '50+ albums', 'Albums 51–87']);
});
