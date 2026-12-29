import '../styles/search.css';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ApiError } from '../api';
import { DropDayCard } from '../components/DropDayCard';
import { HeartButton } from '../components/HeartButton';
import { ListPlaceholder } from '../components/ListPlaceholder';
import { FilterSheet, SearchFilters } from '../components/SearchFilters';
import { loadLocation } from '../location';
import { peek, share } from '../pageData';
import { activeFilters, cleanSearch, fetchSearch, movedSearch, sameSearch, searchTitle, withoutFilters, type SearchAlbum, type SearchResult } from '../search';
import { useMediaQuery } from '../useMediaQuery';

const PAGE = 50;
const ARTISTS_SHOWN = 6;  // how many the API sends with the albums

const some = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
/** "1 artist, 3 albums", "6 albums", "50+ albums", "Albums 51–87". */
export function resultCount(result: SearchResult, offset = 0) {
  const albums = result.albums.length;
  if (offset) return albums ? `Albums ${offset + 1}–${offset + albums}` : '0 albums';
  const found = albums === PAGE ? `${PAGE}+ albums` : some(albums, 'album');
  const artists = result.artists.length;
  return artists ? `${artists === ARTISTS_SHOWN ? `${artists}+ artists` : some(artists, 'artist')}, ${found}` : found;
}

function ResultRow({ album, radius, grid }: { album: SearchAlbum; radius: number; grid: boolean }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [album.cover_url]);
  const stock = album.store_count ? `${some(album.store_count, 'store')} within ${radius} mi${album.lowest_price !== null ? ` · from $${album.lowest_price.toFixed(2)}` : ''}`
    : album.nearest_outside_mi !== null ? `Nearest copy is ${album.nearest_outside_mi} mi away` : 'Not in stock nearby';
  return <article className="search-result"><Link className={`search-album${grid ? ' search-album--grid' : ''}`} to={`/albums/${album.id}`}>
    <span className="search-cover">{album.cover_url && !failed ? <img src={album.cover_url} alt={`${album.title} cover`} onError={() => setFailed(true)} /> : <span className="search-vinyl" aria-hidden="true"><span /></span>}</span>
    <span className="search-album__info"><strong>{album.title}</strong><span className="muted">{album.artist.name}{album.year ? ` · ${album.year}` : ''} · {album.format}</span><span className={album.store_count ? 'search-stock' : 'muted'}>{stock}</span></span>
  </Link><HeartButton albumId={album.id} title={album.title} /><a className="search-attribution" href={album.discogs_url} target="_blank" rel="noopener noreferrer">Data provided by Discogs.</a></article>;
}

/** Artists named like the search, above the albums. The API sends the first few; the rest load on request. */
function ArtistMatches({ words, first }: { words: string; first: SearchResult['artists'] }) {
  const [all, setAll] = useState<SearchResult['artists'] | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'error'>('idle');
  function showAll() {
    setState('loading');
    fetchSearch('search', new URLSearchParams({ q: words, type: 'artists', limit: '100' }))
      .then((result) => { setAll(result.artists); setState('idle'); }).catch(() => setState('error'));
  }
  return <section aria-labelledby="artists-heading"><h2 id="artists-heading" className="search-heading">Artists</h2>
    <ul className="search-artists">{(all ?? first).map((artist) => <li key={artist.id}><Link className="search-artist" to={`/artists/${artist.id}`}>
      <strong>{artist.name}</strong><span>Artist page</span></Link></li>)}</ul>
    {first.length === ARTISTS_SHOWN && !all && <button type="button" className="text-button" disabled={state === 'loading'} onClick={showAll}>Show all matching artists</button>}
    {state === 'error' && <p role="alert">Couldn't load the other artists. Try again.</p>}
  </section>;
}

/** Old Genre, Year and results links open the same search on the one page (#277). */
export function MovedSearch({ filters = false }: { filters?: boolean }) {
  const [params] = useSearchParams();
  const { genre } = useParams();
  return <Navigate replace to={movedSearch(params, new Date().getFullYear(), genre)} state={filters ? { filters: true } : null} />;
}

export function SearchPage() {
  const [raw, setParams] = useSearchParams();
  const thisYear = new Date().getFullYear();
  const fromUrl = useMemo(() => cleanSearch(raw, thisYear), [raw, thisYear]);
  // The router applies a new address a moment later. Until then the page follows what was just
  // picked, so a ticked box stays ticked and a second quick tap builds on the first.
  const [picked, setPicked] = useState<{ on: URLSearchParams; params: URLSearchParams } | null>(null);
  const params = picked?.on === raw ? picked.params : fromUrl;
  const latest = useRef(params);
  latest.current = params;
  const go = (edited: URLSearchParams) => {
    const next = cleanSearch(edited, thisYear);  // one order, so the same search always has the same link
    latest.current = next; setPicked({ on: raw, params: next }); setParams(next);
  };
  useEffect(() => {  // Back or Forward right after a pick: the address wins
    const drop = () => setPicked(null);
    window.addEventListener('popstate', drop);
    return () => window.removeEventListener('popstate', drop);
  }, []);
  const navigate = useNavigate();
  const openAtFirst = (useLocation().state as { filters?: boolean } | null)?.filters === true;
  // An older link's address is rewritten once, quietly; what's on screen already follows it.
  useEffect(() => { if (!sameSearch(raw, fromUrl)) setParams(fromUrl, { replace: true }); }, [raw, fromUrl, setParams]);

  const words = (params.get('q') ?? '').trim();
  const offset = Number(params.get('offset')) || 0;
  const wide = useMediaQuery('(min-width: 900px)');
  const [open, setOpen] = useState(openAtFirst);  // hidden on every new visit, unless a link asks for them
  const toggle = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const [saved] = useState(loadLocation);

  // What the API is asked, which is also what a remembered answer is filed under.
  const request = useMemo(() => {
    const next = new URLSearchParams(params);
    if (words) next.set('q', words); else next.delete('q');
    next.set('type', 'all'); next.set('zip', saved.zip); next.set('radius', String(saved.radius));
    return next.toString();
  }, [params, words, saved]);
  const ready = words.length !== 1;
  const [shown, setShown] = useState<{ request: string; result: SearchResult } | null>(() => {
    const seen = ready ? peek<SearchResult>(`search:${request}`) : undefined;
    return seen ? { request, result: seen } : null;
  });
  const [busy, setBusy] = useState(ready);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const lastWords = useRef(words);
  useEffect(() => {
    setError('');
    if (!ready) { lastWords.current = words; setShown(null); setBusy(false); return; }
    const controller = new AbortController();
    // Seen before in this tab: show it at once. Otherwise the last results stay until the new ones come.
    const seen = peek<SearchResult>(`search:${request}`);
    if (seen) setShown({ request, result: seen });
    setBusy(true);
    const typing = words !== lastWords.current;
    const timer = window.setTimeout(() => {
      lastWords.current = words;
      fetchSearch('search', new URLSearchParams(request), controller.signal)
        .then((data) => { if (!controller.signal.aborted) { share(`search:${request}`, data); setShown({ request, result: data }); setBusy(false); } })
        .catch((cause) => { if (!controller.signal.aborted) {
          setShown(null); setBusy(false);
          setError(cause instanceof ApiError && cause.status < 500 ? cause.message : "Can't reach Binhopper right now.");
        } });
    }, typing ? 300 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [request, words, ready, attempt]);

  const result = shown?.result ?? null;
  const current = shown?.request === request;  // false while the last results wait for the new ones

  const active = activeFilters(params, thisYear);
  function change(edit: (next: URLSearchParams) => void) {
    const next = new URLSearchParams(latest.current); next.delete('offset'); edit(next); go(next);
  }
  const keepFocus = () => { if (wide || !open) toggle.current?.focus(); };  // the pressed control is about to go
  const clearAll = active.length > 0 && <button type="button" className="text-button"
    onClick={() => { go(withoutFilters(params)); keepFocus(); }}>Clear all ({active.length})</button>;
  const near = params.get('sort') === 'near';
  const sort = <div className="segmented segmented--compact" role="group" aria-label="Sort">
    <button type="button" className="segmented__option" aria-pressed={!near} onClick={() => change((next) => next.delete('sort'))}>Most popular</button>
    <button type="button" className="segmented__option" aria-pressed={near} onClick={() => change((next) => next.set('sort', 'near'))}>In stock near me</button></div>;
  const opening = !words && !active.length;  // no words, no filters: popular records in stock nearby
  const count = result && (opening && !offset ? 'Popular and in stock near you' : resultCount(result, offset));
  const filters = <SearchFilters params={params} thisYear={thisYear} change={change} />;
  const none = result && current && !result.albums.length && !result.artists.length && !result.genres?.length;

  /** Nothing found: one next step. */
  const noRecords = () => {
    if (active.length) return <div className="empty"><h2 className="section-title">No records found</h2><p>Nothing matches all of these filters.</p>
      <button type="button" className="button button--primary" onClick={() => { go(withoutFilters(params)); keepFocus(); }}>Clear all filters</button></div>;
    if (words) return <div className="empty"><h2 className="section-title">No records found</h2><p>Check your spelling or try another artist, album or label.</p>
      <button type="button" className="button button--primary" onClick={() => { navigate('/search'); setOpen(true); }}>Browse by genre</button></div>;
    return <div className="empty"><h2 className="section-title">Nothing in stock nearby yet</h2>
      <p>No shop within {saved.radius} mi of {saved.zip} has listed records. You can still search every album.</p><Link to="/nearby">Change location</Link></div>;
  };

  return <main id="content" className="search-page">
    <div className="search-top"><h1 className="display search-title">{searchTitle(params, thisYear)}</h1>
      <p className="muted search-location">{saved.radius} mi of {saved.zip} · <Link to="/nearby">Change location</Link></p></div>
    {opening && !offset && <DropDayCard />}
    <div className="search-bar">
      <button type="button" ref={toggle} className="search-toggle" aria-expanded={open} aria-controls={open ? panelId : undefined}
        onClick={() => setOpen(!open)}>{open && wide ? 'Hide filters' : `Show filters${active.length ? ` (${active.length})` : ''}`}</button>
      {(wide ? open : true) && clearAll}
      <p role="status" className="muted search-count">{result && !current ? 'Searching records…' : count}</p>
      {wide && sort}
    </div>
    {!open && active.length > 0 && <ul className="filter-chips" aria-label="Filters that are on">{active.map(({ label, without }) => <li key={label}>
      <button type="button" aria-label={`Remove ${label}`} onClick={() => { go(without); keepFocus(); }}>{label}<span aria-hidden="true"> ×</span></button></li>)}
      {wide && <li>{clearAll}</li>}</ul>}
    <div className={`search-body${open && wide ? ' search-body--filters' : ''}`}>
      {open && wide && <aside id={panelId} className="filter-panel" aria-label="Filters">{filters}</aside>}
      {open && !wide && <FilterSheet id={panelId} opener={toggle} onClose={() => setOpen(false)} clear={clearAll}
        footer={<button type="button" className="button button--primary button--block" onClick={() => setOpen(false)}>
          {!result || !current ? 'Show albums' : `Show ${result.albums.length === PAGE ? `${PAGE}+ albums` : some(result.albums.length, 'album')}`}</button>}>
        <section role="group" aria-labelledby="filter-sort" className="filter-group"><h2 id="filter-sort">Sort by</h2>{sort}</section>{filters}</FilterSheet>}
      <section className={`search-results${result && !current ? ' search-results--waiting' : ''}`} aria-label="Search results" aria-busy={busy}>
        {!ready && <p className="muted">Type at least 2 characters to search artist, album or label.</p>}
        {error && <><p role="alert">{error}</p><button type="button" className="button" onClick={() => setAttempt(attempt + 1)}>Try again</button></>}
        {busy && !result && <ListPlaceholder label="Searching records…" layout={wide ? 'grid' : 'list'} />}
        {result && <>
          {!!result.genres?.length && <nav className="search-genres" aria-label="Matching genres and styles">
            {result.genres.map((g) => <Link key={g.name} to={`/search?${new URLSearchParams({ genre: g.name })}`}>Browse {g.name} →</Link>)}</nav>}
          {result.artists.length > 0 && <ArtistMatches key={words} words={words} first={result.artists} />}
          {result.albums.length > 0 && <section aria-labelledby="albums-heading">
            <h2 id="albums-heading" className={result.artists.length ? 'search-heading' : 'sr-only'}>Albums</h2>
            <div className={wide ? 'search-grid' : 'search-list'}>{result.albums.map((album) => <ResultRow key={album.id} album={album} radius={saved.radius} grid={wide} />)}</div></section>}
          {none && noRecords()}
          {(offset > 0 || result.albums.length === PAGE) && <nav className="search-pagination" aria-label="Search pages">
            {offset > 0 && <button type="button" className="button" onClick={() => change((next) => { if (offset > PAGE) next.set('offset', String(offset - PAGE)); })}>Previous results</button>}
            {result.albums.length === PAGE && <button type="button" className="button" onClick={() => change((next) => next.set('offset', String(offset + PAGE)))}>More results</button>}
          </nav>}
        </>}
      </section>
    </div>
  </main>;
}
