import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '../App';
import { resultCount, suggest } from './SearchPage';

const album = { id: 1, title: 'Rumours', artist: { id: 1, name: 'Fleetwood Mac' }, year: 1977,
  format: 'LP', cover_url: null, label: 'Warner Bros.', store_count: 3, lowest_price: 26, nearest_outside_mi: null,
  discogs_url: 'https://www.discogs.com/master/1' };
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); localStorage.clear(); });
function setup(path = '/search') {
  vi.useFakeTimers();
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({ albums: [album], artists: [] })));
  render(<MemoryRouter initialEntries={[path]}><AppShell /></MemoryRouter>);
  return fetch;
}
async function advance(ms: number) { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); }

it('AC-12 sends nothing below 2 characters and debounces until typing pauses', async () => {
  const fetch = setup();
  fireEvent.change(screen.getByLabelText('Search records'), { target: { value: 'R' } });
  await advance(500);
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Search records'), { target: { value: 'Ru' } });
  await advance(299);
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Search records'), { target: { value: 'Rum' } });
  await advance(300);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(String(fetch.mock.calls[0][0])).toContain('q=Rum');
  expect(screen.getByText('Rumours')).toBeVisible();
});

it('preserves filters when query changes and serializes saved location', async () => {
  localStorage.setItem('binhopper.location', JSON.stringify({ zip: '06010', radius: 50 }));
  const fetch = setup('/search?q=Ru&new=true');
  fireEvent.change(screen.getByLabelText('Search records'), { target: { value: 'Rumours' } });
  await advance(300);
  const request = new URL(String(fetch.mock.calls[0][0]), 'http://test');
  expect(request.searchParams.get('new')).toBe('true');
  expect(request.searchParams.get('zip')).toBe('06010');
  expect(request.searchParams.get('radius')).toBe('50');
});

it('Search rule 5: Genre and Year work together; nothing loads until "Show"', async () => {
  const fetch = setup('/genres');
  fireEvent.click(screen.getByRole('button', { name: /^Rock$/ }));
  await advance(0);
  fireEvent.click(screen.getByRole('link', { name: 'Year' }));
  await advance(0);
  fireEvent.click(screen.getByRole('button', { name: '1970s' }));
  await advance(0);
  fireEvent.click(screen.getByRole('button', { name: '1977' }));
  await advance(0);
  expect(screen.getByText(/With Rock\./)).toBeVisible();
  expect(fetch.mock.calls.map(([url]) => String(url))).toEqual(['/api/genres']);  // no results until "Show"
  fireEvent.click(screen.getByRole('link', { name: 'Show Rock · 1977' }));
  await advance(0);
  expect(screen.getByRole('heading', { level: 1, name: 'Rock · 1977' })).toBeVisible();
  const request = new URL(String(fetch.mock.calls.at(-1)![0]), 'http://test');
  expect(request.pathname).toBe('/api/browse');
  expect([request.searchParams.getAll('genre'), request.searchParams.get('decade'), request.searchParams.get('year')]).toEqual([['Rock'], '1970', '1977']);
  expect(screen.getByRole('link', { name: 'Genre' })).toHaveAttribute('aria-current', 'page');
});

it('Search rule 5: the Year tab works alone', async () => {
  const fetch = setup('/years');
  fireEvent.click(screen.getByRole('button', { name: '1980s' }));
  await advance(0);
  fireEvent.click(screen.getByRole('link', { name: 'Show 1980s' }));
  await advance(0);
  const request = new URL(String(fetch.mock.calls.at(-1)![0]), 'http://test');
  expect([request.pathname, request.searchParams.has('genre'), request.searchParams.get('decade')]).toEqual(['/api/browse', false, '1980']);
  expect(screen.getByRole('link', { name: 'Year' })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByRole('link', { name: 'Add a genre' })).toHaveAttribute('href', '/genres?decade=1980');
});

it('shows the notice the Discogs API terms require on every screen', () => {
  setup();
  expect(screen.getByRole('contentinfo')).toHaveTextContent(
    'This application uses Discogs’ API but is not affiliated with, sponsored or endorsed by Discogs. ‘Discogs’ is a trademark of Zink Media, LLC.');
});

it('keeps "Search" highlighted in the header while browsing by genre and year', () => {
  setup('/genres');
  expect(screen.getByRole('link', { name: 'Search' })).toHaveAttribute('aria-current', 'page');
});

const catalog = { genres: [{ name: 'Rock', albums: 9, styles: ['Shoegaze', 'Pop Rock'] }, { name: 'Brass & Military', albums: 1, styles: [] }] };
function setupWith(path: string, routes: Record<string, unknown>) {
  vi.useFakeTimers();
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = new URL(String(input), 'http://test');
    return new Response(JSON.stringify(routes[url.pathname] ?? { albums: [], artists: [] }));
  });
  render(<MemoryRouter initialEntries={[path]}><AppShell /></MemoryRouter>);
  return fetch;
}

it('Search rule 5: lists every catalog genre, suggests styles as you type, and browses several at once', async () => {
  const fetch = setupWith('/genres', { '/api/genres': catalog });
  await advance(0);
  expect(screen.getByRole('button', { name: 'Brass & Military' })).toBeVisible();  // beyond the starter list
  expect(screen.getByRole('button', { name: 'Jazz' })).toBeVisible();  // the starter list stays, even with a small catalog
  expect(screen.getAllByRole('button').filter((b) => b.closest('.genre-picker')).map((b) => b.textContent).slice(0, 3))
    .toEqual(['Rock', 'Brass & Military', 'Jazz']);  // catalog genres first
  fireEvent.change(screen.getByLabelText('Add a genre or style'), { target: { value: 'gaze' } });
  expect(screen.getByText('1 suggestion')).toBeInTheDocument();
  fireEvent.click(within(screen.getByRole('list', { name: 'Suggestions' })).getByRole('button', { name: 'Add Shoegaze' }));
  await advance(0);
  expect(screen.getByRole('button', { name: 'Remove Shoegaze' })).toBeVisible();
  expect(screen.getByLabelText('Add a genre or style')).toHaveValue('');
  fireEvent.change(screen.getByLabelText('Add a genre or style'), { target: { value: 'jaz' } });
  fireEvent.keyDown(screen.getByLabelText('Add a genre or style'), { key: 'Enter' });  // Enter adds the first suggestion
  await advance(0);
  expect(screen.getByRole('button', { name: 'Jazz' })).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(screen.getByRole('link', { name: 'Show Shoegaze + Jazz' }));
  await advance(0);
  expect(screen.getByRole('heading', { level: 1, name: 'Shoegaze + Jazz' })).toBeVisible();
  const request = new URL(String(fetch.mock.calls.at(-1)![0]), 'http://test');
  expect([request.pathname, request.searchParams.getAll('genre')]).toEqual(['/api/browse', ['Shoegaze', 'Jazz']]);
  expect(screen.getByRole('link', { name: 'Change genres' })).toHaveAttribute('href', '/genres?genre=Shoegaze&genre=Jazz');
});

it('suggests nothing already picked, and starts-with matches first', () => {
  const genres = [{ name: 'Rock', albums: 1, styles: ['Punk', 'Post-Punk', 'Pop Punk'] }];
  expect(suggest('punk', genres, [])).toEqual(['Punk', 'Post-Punk', 'Pop Punk']);
  expect(suggest('punk', genres, ['punk'])).toEqual(['Post-Punk', 'Pop Punk']);
  expect(suggest('  ', genres, [])).toEqual([]);
});

it('old genre links still land on their results', async () => {
  const fetch = setup('/genres/Shoegaze/years?genre=Rock&style=Shoegaze&decade=1990');
  await advance(0);
  const request = new URL(String(fetch.mock.calls.at(-1)![0]), 'http://test');
  expect([request.pathname, request.searchParams.getAll('genre'), request.searchParams.get('decade')]).toEqual(['/api/browse', ['Shoegaze'], '1990']);
});

it('keeps the starter genres when the catalog list cannot load', async () => {
  vi.useFakeTimers();
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{}', { status: 500 }));
  render(<MemoryRouter initialEntries={['/genres']}><AppShell /></MemoryRouter>);
  await advance(0);
  expect(screen.getByRole('button', { name: 'Funk / Soul' })).toBeVisible();
});

it('Search rule 1: a search naming a genre or style offers to browse it', async () => {
  setupWith('/search?q=shoegaze', { '/api/search': { albums: [], artists: [], genres: [{ name: 'Shoegaze', genre: 'Rock' }] } });
  await advance(300);
  expect(screen.getByRole('link', { name: 'Browse Shoegaze →' })).toHaveAttribute('href', '/browse?genre=Shoegaze');
  expect(screen.queryByText('No records found')).toBeNull();
});

it('keeps Appearance out of the header: it lives in You › Settings only', () => {
  setup();
  expect(screen.getByRole('banner')).not.toHaveTextContent('Match system');
  expect(screen.queryByRole('group', { name: 'Appearance' })).toBeNull();
});

describe('Result count (#180)', () => {
  it('says "1 result" and "2 results"', () => {
    expect(resultCount(1)).toBe('1 result');
    expect(resultCount(0)).toBe('0 results');
    expect(resultCount(2)).toBe('2 results');
  });
});
