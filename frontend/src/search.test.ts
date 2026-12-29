import { describe, expect, it } from 'vitest';
import { activeFilters, cleanSearch, movedSearch, sameSearch, searchTitle, withoutFilters, yearsLabel } from './search';

const clean = (query: string, year = 2026) => decodeURIComponent(cleanSearch(new URLSearchParams(query), year).toString());

describe('Old search links (AC-51)', () => {
  it.each([
    ['decade=1990', 'year_from=1990&year_to=1999'],
    ['decade=2020', 'year_from=2020&year_to=2026'],           // no years that haven't come yet
    ['decade=1970&year=1977', 'year_from=1977&year_to=1977'],
    ['decade=2020&year=2029', 'year_from=2020&year_to=2026'],  // a future year falls back to its decade
    ['year=2029', 'year_from=2020&year_to=2026'],
    ['decade=2030', ''],
    ['under_30=true', 'max_price=30'],
    ['type=artists&q=fleet', 'q=fleet'],
    ['genre=Rock&genre=Rock&genre=Jazz&sort=near&lp=true', 'genre=Rock&genre=Jazz&lp=true&sort=near'],
  ])('%s becomes %s', (old, now) => { expect(clean(old)).toBe(now); });

  it('carries genres, years, filters and sort to the new page', () => {
    expect(movedSearch(new URLSearchParams('genre=Rock&style=Shoegaze&decade=1990'), 2026, 'Rock'))
      .toBe('/search?genre=Shoegaze&year_from=1990&year_to=1999');
    expect(movedSearch(new URLSearchParams(), 2026)).toBe('/search');
  });
});

describe('Filters in the URL (AC-49)', () => {
  it('swaps years picked backwards and drops values the page does not have', () => {
    expect(clean('year_from=1995&year_to=1991')).toBe('year_from=1991&year_to=1995');
    expect(clean('year_from=1899&year_to=2031&max_price=31&min_condition=Bad&sort=price&lp=yes&offset=-1')).toBe('');
  });
  it('2027 appears on January 1, 2027, with no release', () => {
    expect(clean('year_to=2027', 2026)).toBe('');
    expect(clean('year_to=2027', 2027)).toBe('year_to=2027');
    expect(clean('decade=2020', 2027)).toBe('year_from=2020&year_to=2027');
  });
  it('leaves a search it already understands alone, whatever the order', () => {
    const typed = new URLSearchParams('lp=true&q=rum ours&genre=Rock');
    expect(sameSearch(typed, cleanSearch(typed, 2026))).toBe(true);
  });
  it.each([[1977, 1977, '1977'], [1970, 1979, '1970s'], [2020, 2026, '2020s'], [1991, 1995, '1991–1995'],
    [1991, null, '1991 and later'], [null, 1995, 'Up to 1995'], [null, null, '']] as const)('%s to %s reads "%s"', (from, to, label) => {
    expect(yearsLabel(from, to, 2026)).toBe(label);
  });
});

describe('Active filters (AC-49)', () => {
  const params = new URLSearchParams({ q: 'love', year_from: '1970', year_to: '1979', in_stock_nearby: 'true', max_price: '30', min_condition: 'VG+', sort: 'near', offset: '50' });
  params.append('genre', 'Rock'); params.append('genre', 'Jazz');
  it('names each one and can take it off alone', () => {
    const active = activeFilters(params, 2026);
    expect(active.map((f) => f.label)).toEqual(['Rock', 'Jazz', '1970s', 'In stock nearby', 'Up to $30', 'Used: VG+ or better']);
    expect(active[0].without.getAll('genre')).toEqual(['Jazz']);
    expect(active[2].without.has('year_from') || active[2].without.has('year_to') || active[2].without.has('offset')).toBe(false);
  });
  it('Clear all takes off genres and years too, and keeps the words and the sort', () => {
    expect(withoutFilters(params).toString()).toBe('q=love&sort=near');
  });
  it('titles the page after the words, or the genres and years', () => {
    expect(searchTitle(params, 2026)).toBe('Results for “love”');
    params.delete('q');
    expect(searchTitle(params, 2026)).toBe('Rock + Jazz · 1970s');
    expect(searchTitle(new URLSearchParams('lp=true'), 2026)).toBe('Find a record');
  });
});
