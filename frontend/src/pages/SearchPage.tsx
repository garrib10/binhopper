import '../styles/search.css';
import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ApiError } from '../api';
import { HeartButton } from '../components/HeartButton';
import { loadLocation } from '../location';
import { browseParams, browsePath, browseTitle, fetchGenres, fetchSearch, type Genre, type SearchAlbum, type SearchResult } from '../search';

// Shown until the catalog's own list loads (and if it can't): Discogs' main genres.
export const GENRES = ['Rock', 'Jazz', 'Funk / Soul', 'Hip Hop', 'Electronic', 'Folk, World, & Country', 'Reggae', 'Classical', 'Pop', 'Blues', 'Latin', 'Stage & Screen'];
const DECADES = [1950, 1960, 1970, 1980, 1990, 2000, 2010, 2020];
const FILTERS = [['in_stock_nearby', 'In stock nearby'], ['lp', 'LP'], ['new', 'New'], ['used', 'Used'], ['under_30', 'Under $30']];
const EMPTY: SearchResult = { albums: [], artists: [] };
const FALLBACK: Genre[] = GENRES.map((name) => ({ name, albums: 0, styles: [] }));
/** The catalog's genres first (most albums, with their styles), then the rest of the starter list,
 *  so a small catalog never shrinks the picker to a few buttons. */
const withStarters = (catalog: Genre[]) => [...catalog, ...FALLBACK.filter((g) => !catalog.some((c) => c.name === g.name))];

/** "1 result", "12 results" (#180). */
export function resultCount(n: number) { return `${n} ${n === 1 ? 'result' : 'results'}`; }

function ResultRow({ album, radius, grid }: { album: SearchAlbum; radius: number; grid: boolean }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [album.cover_url]);
  const stock = album.store_count ? `${album.store_count} ${album.store_count === 1 ? 'store' : 'stores'} within ${radius} mi${album.lowest_price !== null ? ` · from $${album.lowest_price.toFixed(2)}` : ''}`
    : album.nearest_outside_mi !== null ? `Nearest copy is ${album.nearest_outside_mi} mi away` : 'Not in stock nearby';
  return <article className="search-result"><Link className={`search-album${grid ? ' search-album--grid' : ''}`} to={`/albums/${album.id}`}>
    <span className="search-cover">{album.cover_url && !failed ? <img src={album.cover_url} alt={`${album.title} cover`} onError={() => setFailed(true)} /> : <span className="search-vinyl" aria-hidden="true"><span /></span>}</span>
    <span className="search-album__info"><strong>{album.title}</strong><span className="muted">{album.artist.name}{album.year ? ` · ${album.year}` : ''} · {album.format}</span><span className={album.store_count ? 'search-stock' : 'muted'}>{stock}</span></span>
  </Link><HeartButton albumId={album.id} title={album.title} /><a className="search-attribution" href={album.discogs_url} target="_blank" rel="noopener noreferrer">Data provided by Discogs.</a></article>;
}

/** Genres and styles that match what's typed, best first, leaving out ones already picked. */
export function suggest(text: string, genres: Genre[], picked: string[], limit = 8) {
  const q = text.trim().toLowerCase();
  if (!q) return [];
  const names = [...new Set(genres.flatMap((g) => [g.name, ...g.styles]))]
    .filter((n) => n.toLowerCase().includes(q) && !picked.some((p) => p.toLowerCase() === n.toLowerCase()));
  return names.sort((a, b) => Number(!a.toLowerCase().startsWith(q)) - Number(!b.toLowerCase().startsWith(q))).slice(0, limit);
}

/** Old "/genres/Rock/years?style=Shoegaze&decade=1970" links still land on their results. */
function LegacyBrowse({ name }: { name: string }) {
  const [params] = useSearchParams();
  return <Navigate replace to={browsePath([params.get('style') ?? name], params)} />;
}

function GenrePicker({ genres, picked, params }: { genres: Genre[]; picked: string[]; params: URLSearchParams }) {
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const set = (names: string[]) => navigate(`/genres?${new URLSearchParams([...[...browseParams(params)].filter(([k]) => k !== 'genre'), ...names.map((n) => ['genre', n])])}`, { replace: true });
  const toggle = (name: string) => set(picked.includes(name) ? picked.filter((p) => p !== name) : [...picked, name]);
  const add = (name: string) => { if (!picked.includes(name)) set([...picked, name]); setText(''); };
  const matches = suggest(text, genres, picked);
  const styles = [...new Set(genres.filter((g) => picked.includes(g.name)).flatMap((g) => g.styles))];
  const decade = Number(params.get('decade')) || null;
  const year = Number(params.get('year')) || null;
  return <div className="browse-steps">
    <section aria-labelledby="picked-heading"><h2 id="picked-heading" className="eyebrow">Your genres</h2>
      {picked.length ? <ul className="browse-chips">{picked.map((name) => <li key={name}><button type="button" aria-label={`Remove ${name}`} onClick={() => toggle(name)}>{name}<span aria-hidden="true"> ×</span></button></li>)}</ul>
        : <p className="muted">None yet. Pick one or more below, or type to find a style like Punk or Shoegaze.</p>}
    </section>
    <section aria-labelledby="add-heading" className="browse-add"><h2 id="add-heading" className="eyebrow">Add a genre</h2>
      <label htmlFor="genre-add" className="sr-only">Add a genre or style</label>
      <input id="genre-add" type="search" autoComplete="off" value={text} placeholder="Punk, Metal, Shoegaze…" aria-describedby="genre-add-count"
        onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && matches[0]) { e.preventDefault(); add(matches[0]); } }} />
      <p id="genre-add-count" className="sr-only" aria-live="polite">{text.trim() ? `${matches.length} ${matches.length === 1 ? 'suggestion' : 'suggestions'}` : ''}</p>
      {matches.length > 0 && <ul className="browse-suggestions" aria-label="Suggestions">{matches.map((name) => <li key={name}><button type="button" aria-label={`Add ${name}`} onClick={() => add(name)}><span aria-hidden="true">+ </span>{name}</button></li>)}</ul>}
      {text.trim() && !matches.length && <p className="muted">No genre or style called “{text.trim()}” in the catalog yet.</p>}
    </section>
    <section aria-labelledby="genre-heading"><h2 id="genre-heading" className="eyebrow">Genres</h2>
      <div className="genre-picker">{genres.map(({ name }) => <button type="button" aria-pressed={picked.includes(name)} key={name} onClick={() => toggle(name)}>{name}</button>)}</div></section>
    {styles.length > 0 && <section aria-labelledby="style-heading"><h2 id="style-heading" className="eyebrow">Styles</h2>
      <div className="browse-pills">{styles.map((name) => <button type="button" key={name} aria-pressed={picked.includes(name)} onClick={() => toggle(name)}>{name}</button>)}</div></section>}
    {picked.length > 0 && <Link className="browse-cta" to={browsePath(picked, params)}>Show {browseTitle(picked, decade, year)}</Link>}
    {!picked.length && (decade || year) && <Link className="browse-cta" to={browsePath([], params)}>Show {browseTitle([], decade, year)}</Link>}
  </div>;
}

function YearPicker({ picked, params }: { picked: string[]; params: URLSearchParams }) {
  const navigate = useNavigate();
  const decade = Number(params.get('decade')) || null;
  const year = Number(params.get('year')) || null;
  const set = (d: number | null, y: number | null) => {
    const next = browseParams(params); next.delete('decade'); next.delete('year');
    if (d) next.set('decade', String(d)); if (y) next.set('year', String(y));
    navigate(`/years?${next}`, { replace: true });
  };
  return <div className="browse-steps">
    <section aria-labelledby="decade-heading"><h2 id="decade-heading" className="eyebrow">Decade</h2>
      <div className="browse-pills">{DECADES.map((d) => <button type="button" key={d} aria-pressed={decade === d} onClick={() => set(decade === d ? null : d, null)}>{d}s</button>)}</div></section>
    {decade && <section aria-labelledby="year-heading"><h2 id="year-heading" className="eyebrow">Year (optional)</h2>
      <div className="browse-pills"><button type="button" aria-pressed={year === null} onClick={() => set(decade, null)}>Any year</button>{Array.from({ length: 10 }, (_, i) => decade + i).map((y) => <button type="button" key={y} aria-pressed={year === y} onClick={() => set(decade, year === y ? null : y)}>{y}</button>)}</div></section>}
    {picked.length > 0 && <p className="muted">With {picked.join(' + ')}. <Link to={`/genres?${browseParams(params)}`}>Change genres</Link></p>}
    {decade && <Link className="browse-cta" to={browsePath(picked, params)}>Show {browseTitle(picked, decade, year)}</Link>}
  </div>;
}

export function SearchPage() {
  const [params, setParams] = useSearchParams();
  const path = useLocation().pathname;
  const { genre: legacyGenre } = useParams();
  const mode = path === '/genres' ? 'genres' : path === '/years' ? 'years' : path === '/browse' ? 'browse' : 'search';
  const picker = mode === 'genres' || mode === 'years';
  const browse = mode !== 'search';
  const picked = [...new Set(params.getAll('genre').filter(Boolean))];
  const query = params.get('q') ?? '';
  const type = params.get('type') === 'artists' ? 'artists' : 'albums';
  const decade = Number(params.get('decade')) || null;
  const year = Number(params.get('year')) || null;
  const [saved] = useState(loadLocation);
  const [result, setResult] = useState<SearchResult>(EMPTY);
  const [state, setState] = useState<'idle' | 'loading' | 'loaded' | 'error'>('idle');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [genres, setGenres] = useState<Genre[]>(FALLBACK);
  useEffect(() => {
    if (mode !== 'genres') return;
    const controller = new AbortController();
    fetchGenres(controller.signal).then((list) => { if (list) setGenres(withStarters(list)); });
    return () => controller.abort();
  }, [mode]);
  const requestKey = params.toString();
  const ready = mode === 'browse' ? picked.length > 0 || decade !== null : mode === 'search' && query.trim().length >= 2;
  useEffect(() => {
    setResult(EMPTY); setError('');
    if (!ready) { setState('idle'); return; }
    const controller = new AbortController();
    // Mark loading immediately so stale results never survive a new query/filter.
    setState('loading');
    const timer = window.setTimeout(() => {
      const request = browse ? browseParams(new URLSearchParams(requestKey)) : new URLSearchParams(requestKey);
      request.set('zip', saved.zip); request.set('radius', String(saved.radius));
      if (!browse) { request.set('q', query.trim()); request.set('type', type); }
      fetchSearch(browse ? 'browse' : 'search', request, controller.signal)
        .then((data) => { if (!controller.signal.aborted) { setResult(data); setState('loaded'); } })
        .catch((cause) => { if (!controller.signal.aborted) { setError(cause instanceof ApiError && cause.status < 500 ? cause.message : "Can't reach Binhopper right now."); setState('error'); } });
    }, browse ? 0 : 300);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [requestKey, query, browse, ready, type, saved, attempt]);

  if (legacyGenre !== undefined) return <LegacyBrowse name={legacyGenre} />;

  function change(name: string, value: string | null) {
    const next = new URLSearchParams(params);
    if (value === null) next.delete(name); else next.set(name, value);
    if (name !== 'offset') next.delete('offset');
    setParams(next);
  }
  const carried = browseParams(params).toString();
  const genreTab = mode === 'genres' || (mode === 'browse' && picked.length > 0);
  const yearTab = mode === 'years' || (mode === 'browse' && !picked.length);
  const title = mode === 'genres' ? 'Browse genres' : mode === 'years' ? 'Browse years'
    : mode === 'browse' ? (browseTitle(picked, decade, year) || 'Browse') : 'Find a record';
  return <main id="content" className={`search-page${picker ? ' search-page--picker' : ''}`}>
    <h1 className="display search-title">{title}</h1>
    <aside className="search-controls">
    <nav aria-label="Search by" className="search-types"><Link aria-current={!browse && type === 'albums' ? 'page' : undefined} to={`/search?${new URLSearchParams({ ...Object.fromEntries(browse ? [] : params), type: 'albums' })}`}>Albums</Link>
      <Link aria-current={!browse && type === 'artists' ? 'page' : undefined} to={`/search?${new URLSearchParams({ ...Object.fromEntries(browse ? [] : params), type: 'artists' })}`}>Artists</Link>
      <Link aria-current={genreTab ? 'page' : undefined} to={`/genres${carried ? `?${carried}` : ''}`}>Genre</Link>
      <Link aria-current={yearTab ? 'page' : undefined} to={`/years${carried ? `?${carried}` : ''}`}>Year</Link></nav>
    <p className="muted search-location">{saved.radius} mi of {saved.zip} · <Link to="/albums/1/stores">Change location</Link></p>
    {!picker && (browse || type === 'albums') && <fieldset className="search-filters"><legend className="sr-only">Filter records</legend>{FILTERS.map(([name, label]) => <label key={name}><input type="checkbox" checked={params.get(name) === 'true'} onChange={(e) => change(name, e.target.checked ? 'true' : null)} />{label}</label>)}</fieldset>}
    {mode === 'browse' && <div className="browse-back"><Link to={`/genres?${carried}`}>{picked.length ? 'Change genres' : 'Add a genre'}</Link><Link to={`/years?${carried}`}>{decade ? 'Change year' : 'Add a year'}</Link></div>}
  </aside>
    {mode === 'genres' && <GenrePicker genres={genres} picked={picked} params={params} />}
    {mode === 'years' && <YearPicker picked={picked} params={params} />}
    <section className="search-results" aria-label="Search results" aria-live="polite" aria-busy={state === 'loading'}>
    {mode === 'browse' && ready && <div className="segmented" role="group" aria-label="Sort"><button className="segmented__option" aria-pressed={params.get('sort') !== 'near'} onClick={() => change('sort', 'popular')}>Most popular</button><button className="segmented__option" aria-pressed={params.get('sort') === 'near'} onClick={() => change('sort', 'near')}>In stock near me</button></div>}
    {!picker && state === 'idle' && <p className="muted">{browse ? 'Pick a genre or a year to explore vinyl.' : 'Type at least 2 characters to search artist, album or label, or browse by genre.'}</p>}
    {state === 'loading' && <p role="status">Searching records…</p>}
    {state === 'error' && <><p role="alert">{error}</p><button className="button" onClick={() => setAttempt(attempt + 1)}>Try again</button></>}
    {state === 'loaded' && !browse && !!result.genres?.length && <nav className="search-genres" aria-label="Matching genres and styles">
      {result.genres.map((g) => <Link key={g.name} to={browsePath([g.name])}>Browse {g.name} →</Link>)}</nav>}
    {state === 'loaded' && <><p className="eyebrow">{resultCount(result.albums.length + result.artists.length)}</p>
      {result.albums.length + result.artists.length === 0 ? result.genres?.length ? null : <div className="empty"><h2 className="section-title">No records found</h2><p>{browse ? 'Try another genre or year.' : 'Check your spelling or try another artist, album or label.'}</p><Link to="/genres">Browse by genre</Link></div>
        : <div className={browse ? 'search-grid' : 'search-list'}>{result.albums.map((album) => <ResultRow key={album.id} album={album} radius={saved.radius} grid={browse} />)}{result.artists.map((artist) => <Link className="search-artist" key={artist.id} to={`/artists/${artist.id}`}><strong>{artist.name}</strong><span className="muted">View artist and discography →</span></Link>)}</div>}
      {(Number(params.get('offset')) > 0 || result.albums.length + result.artists.length === 50) && <nav className="search-pagination" aria-label="Search pages">
        {Number(params.get('offset')) > 0 && <button className="button" onClick={() => change('offset', String(Math.max(0, Number(params.get('offset')) - 50)))}>Previous results</button>}
        {result.albums.length + result.artists.length === 50 && <button className="button" onClick={() => change('offset', String(Number(params.get('offset') ?? 0) + 50))}>More results</button>}
      </nav>}
    </>}
  </section></main>;
}
