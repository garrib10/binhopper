import { ApiError } from './api';

export interface SearchAlbum {
  id: number; title: string; artist: { id: number; name: string }; year: number | null;
  format: string; cover_url: string | null; label: string | null; store_count: number;
  lowest_price: number | null; nearest_outside_mi: number | null; discogs_url: string;
}
/** A genre or style named like the search; `genre` is the one it's filed under (itself for a genre). */
export interface GenreMatch { name: string; genre: string }
export interface SearchResult {
  albums: SearchAlbum[]; artists: { id: number; name: string; image_url: string | null }[]; genres?: GenreMatch[];
}
export interface Genre { name: string; albums: number; styles: string[] }
export async function fetchSearch(path: string, params: URLSearchParams, signal?: AbortSignal): Promise<SearchResult> {
  const response = await fetch(`/api/${path}?${params}`, { signal });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new ApiError(response.status, typeof body.detail === 'string' ? body.detail : 'Unable to search right now');
  }
  return response.json();
}

/** The catalog's genres with their common styles, and its earliest album year; null when it can't be reached. */
export interface Catalog { genres: Genre[]; first_year?: number | null }
export async function fetchCatalog(): Promise<Catalog | null> {
  const response = await fetch('/api/genres').catch(() => null);
  if (!response?.ok) return null;
  const body = await response.json().catch(() => ({}));
  return Array.isArray(body.genres) && body.genres.length ? body : null;
}

/* ---- Filters (SPEC.md › Search rule 3). The URL holds them, so Back and shared links keep them. ---- */

export const TICKS = [['in_stock_nearby', 'In stock nearby'], ['lp', 'LP'], ['new', 'New'], ['used', 'Used']] as const;
export const PRICES = [20, 30, 50, 100];
export const CONDITIONS = ['VG', 'VG+', 'NM'];
export const MAX_GENRES = 10;
const FIRST_YEAR = 1900;

/** Years in a decade, up to the current one: 2020 is 2020–2026 in 2026. */
export function decadeYears(decade: number, thisYear: number): [number, number] {
  return [decade, Math.min(decade + 9, thisYear)];
}

const wholeNumber = (value: string | null) => value && /^\d{1,5}$/.test(value) ? Number(value) : null;

/** The same search written the one way this page uses. Older links are translated (a decade, a year,
 *  "Under $30", the Artists tab), and values the page doesn't have are left out. */
export function cleanSearch(raw: URLSearchParams, thisYear: number): URLSearchParams {
  const next = new URLSearchParams();
  if (raw.get('q')) next.set('q', raw.get('q')!);
  const genres = [...new Set(raw.getAll('genre').map((g) => g.trim()).filter((g) => g && g.length <= 60))];
  for (const genre of genres.slice(0, MAX_GENRES)) next.append('genre', genre);

  const real = (year: number | null) => year !== null && year >= FIRST_YEAR && year <= thisYear ? year : null;
  let from = real(wholeNumber(raw.get('year_from')));
  let to = real(wholeNumber(raw.get('year_to')));
  if (from === null && to === null) {
    const year = wholeNumber(raw.get('year'));
    const decade = wholeNumber(raw.get('decade')) ?? (year !== null && real(year) === null ? Math.floor(year / 10) * 10 : null);
    if (real(year) !== null) from = to = year;  // a year that hasn't come yet falls back to its decade
    else if (decade !== null && decade % 10 === 0 && real(decade) !== null) [from, to] = decadeYears(decade, thisYear);
  }
  if (from !== null && to !== null && from > to) [from, to] = [to, from];
  if (from !== null) next.set('year_from', String(from));
  if (to !== null) next.set('year_to', String(to));

  for (const [name] of TICKS) if (raw.get(name) === 'true') next.set(name, 'true');
  const price = wholeNumber(raw.get('max_price')) ?? (raw.get('under_30') === 'true' ? 30 : null);
  if (price !== null && PRICES.includes(price)) next.set('max_price', String(price));
  if (CONDITIONS.includes(raw.get('min_condition') ?? '')) next.set('min_condition', raw.get('min_condition')!);
  if (raw.get('sort') === 'near') next.set('sort', 'near');
  const offset = wholeNumber(raw.get('offset'));
  if (offset) next.set('offset', String(offset));
  return next;
}

export function sameSearch(a: URLSearchParams, b: URLSearchParams) {
  const flat = (p: URLSearchParams) => JSON.stringify([...p].sort((x, y) => x[0].localeCompare(y[0])));
  return flat(a) === flat(b);
}

/** "1977", "1970s", "1991–1995", "1991 and later", "Up to 1995". */
export function yearsLabel(from: number | null, to: number | null, thisYear: number) {
  if (from === null && to === null) return '';
  if (to === null) return `${from} and later`;
  if (from === null) return `Up to ${to}`;
  if (from === to) return String(from);
  if (from % 10 === 0 && to === decadeYears(from, thisYear)[1]) return `${from}s`;
  return `${from}–${to}`;
}

export function pickedYears(params: URLSearchParams): [number | null, number | null] {
  return [wholeNumber(params.get('year_from')), wholeNumber(params.get('year_to'))];
}

/** Every filter that's on, with the search that's left when it's taken off. */
export function activeFilters(params: URLSearchParams, thisYear: number): { label: string; without: URLSearchParams }[] {
  const minus = (change: (next: URLSearchParams) => void) => {
    const next = new URLSearchParams(params); next.delete('offset'); change(next); return next;
  };
  const [from, to] = pickedYears(params);
  const years = yearsLabel(from, to, thisYear);
  return [
    ...params.getAll('genre').map((name) => ({ label: name, without: minus((p) => {
      p.delete('genre'); for (const g of params.getAll('genre')) if (g !== name) p.append('genre', g);
    }) })),
    ...(years ? [{ label: years, without: minus((p) => { p.delete('year_from'); p.delete('year_to'); }) }] : []),
    ...TICKS.filter(([name]) => params.has(name)).map(([name, label]) => ({ label, without: minus((p) => p.delete(name)) })),
    ...(params.has('max_price') ? [{ label: `Up to $${params.get('max_price')}`, without: minus((p) => p.delete('max_price')) }] : []),
    ...(params.has('min_condition') ? [{ label: `Used: ${params.get('min_condition')} or better`, without: minus((p) => p.delete('min_condition')) }] : []),
  ];
}

/** Clear all: no filters, but the words and the sort stay. */
export function withoutFilters(params: URLSearchParams) {
  const next = new URLSearchParams();
  for (const name of ['q', 'sort']) if (params.has(name)) next.set(name, params.get(name)!);
  return next;
}

/** "Results for “fleetwood”", "Rock + Jazz · 1970s", "Find a record". */
export function searchTitle(params: URLSearchParams, thisYear: number) {
  const words = (params.get('q') ?? '').trim();
  if (words) return `Results for “${words}”`;
  const picked = [params.getAll('genre').join(' + '), yearsLabel(...pickedYears(params), thisYear)].filter(Boolean);
  return picked.join(' · ') || 'Find a record';
}

/** Where an old Genre, Year or results link goes now. */
export function movedSearch(raw: URLSearchParams, thisYear: number, legacyGenre?: string) {
  const params = new URLSearchParams(raw);
  if (legacyGenre !== undefined) params.set('genre', params.get('style') ?? legacyGenre);
  const query = cleanSearch(params, thisYear).toString();
  return query ? `/search?${query}` : '/search';
}
