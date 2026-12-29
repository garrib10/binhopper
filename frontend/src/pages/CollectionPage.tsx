import { useAuth } from '../AuthContext';
import { Link, useSearchParams } from 'react-router-dom';
import { AddedNotice, useJustAdded } from '../components/AddedNotice';
import { fetchCollection, fetchCopy, gradePair, type CollectionResponse, type CollectionSort } from '../collection';
import { Cover } from '../components/AlbumTile';
import { HoldsLink } from '../components/HoldForm';
import { ListPlaceholder } from '../components/ListPlaceholder';
import { useCachedList } from '../listCache';
import { loadsOnIntent } from '../pageData';
import { useMediaQuery } from '../useMediaQuery';

/** A copy's page starts loading on hover, focus or touch, so it opens complete. */
const opensCopy = (id: number) => loadsOnIntent(`copy:${id}`, () => fetchCopy(id));

const SORTS: [CollectionSort, string][] = [['recent', 'Recently added'], ['artist', 'Artist A–Z'], ['genre', 'Genre'], ['year', 'Year']];
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const added = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

const NO_NUMBER = <><span aria-hidden="true">–</span><span className="sr-only">Not loaded</span></>;

/** Collection (SPEC.md › Collection; mockups Collection.dc.html + DesktopCollection.dc.html). */
export function CollectionPage() {
  const [params, setParams] = useSearchParams();
  const sort = (SORTS.find(([key]) => key === params.get('sort'))?.[0] ?? 'recent') as CollectionSort;
  const view = params.get('view') === 'list' ? 'list' : 'grid';
  const roomy = useMediaQuery('(min-width: 600px)');  // the list is a table here, simple rows on phones (rule 4)
  const { state: auth } = useAuth();
  // A return visit shows the last list at once while it refreshes.
  const { state, reload } = useCachedList<CollectionResponse>(auth.status === 'signed-in' ? auth.account.id : null,
    `collection:${sort}`, (signal) => fetchCollection(sort, signal));
  const stats = state.kind === 'loaded' ? state.data.stats : null;
  const justAdded = useJustAdded();  // back from Add a record (rule 1)
  const set = (name: string, value: string) => { const next = new URLSearchParams(params); next.set(name, value); setParams(next, { replace: true }); };

  return <main id="content" className="page collection-page">
    <header className="collection-header">
      <h1 className="display">Collection</h1>
      <nav aria-label="Collection actions" className="collection-actions">
        {/* Phones show Scan and Add as round icons (Collection.dc.html); their names stay. */}
        <Link className="button button--secondary collection-scan" to="/scan">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2M8 8v8M11 8v8M14 8v8M17 8v8" /></svg>
          <span className="collection-add__label">Scan a barcode</span></Link>
        <Link className="button button--secondary collection-actions__import" to="/import">Import from Discogs</Link>
        {/* Phones show a round "+" (Collection.dc.html); the name stays "Add a record". */}
        <Link className="button button--primary collection-add" to="/collection/add">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
          <span className="collection-add__label">Add a record</span></Link>
      </nav>
    </header>
    {justAdded && <AddedNotice added={justAdded} />}
    <HoldsLink />
    {/* Always here, with a dash until the numbers arrive, so the buttons below never move (#300). */}
    <dl className="collection-stats" aria-busy={state.kind === 'loading'}>
      <div><dt>Records</dt><dd>{stats ? stats.records : NO_NUMBER}</dd></div>
      <div><dt>Artists</dt><dd>{stats ? stats.artists : NO_NUMBER}</dd></div>
      <div><dt>Wishlist</dt><dd>{stats ? stats.wishlist : NO_NUMBER}</dd></div>
      {stats && stats.duplicates > 0 && <div><dt>Duplicates</dt><dd>{stats.duplicates}</dd></div>}
    </dl>
    <div className="collection-controls">
      <div className="segmented" role="group" aria-label="Sort">{SORTS.map(([key, label]) =>
        <button key={key} type="button" className="segmented__option" aria-pressed={sort === key} onClick={() => set('sort', key)}>{label}</button>)}</div>
      <div className="segmented segmented--compact" role="group" aria-label="View">
        <button type="button" className="segmented__option" aria-pressed={view === 'grid'} onClick={() => set('view', 'grid')}>Grid</button>
        <button type="button" className="segmented__option" aria-pressed={view === 'list'} onClick={() => set('view', 'list')}>List</button>
      </div>
    </div>
    {/* Phones: the import offer is a banner above the records instead of a header button. */}
    <Link className="import-banner" to="/import"><span><strong>Import from Discogs</strong>
      <span>Collection and wantlist in one step</span></span><span aria-hidden="true">→</span></Link>
    {/* Below the buttons: it's one line, two or none, so above them it would push them down. */}
    {!!stats?.paid_copies && <p className="collection-paid">
      You paid <strong>{money.format(stats.paid_total ?? 0)}</strong> for {stats.paid_copies === stats.records
        ? (stats.records === 1 ? 'your record' : `all ${stats.records} records`)
        : `${stats.paid_copies} of ${stats.records} records`}. Only you can see this.</p>}
    {state.kind === 'loading' && <ListPlaceholder label="Loading your collection…" layout={view} />}
    {state.kind === 'error' && <div className="error-state">
      <p role="alert" className="notice notice--danger">Can't reach Binhopper right now.</p>
      <button type="button" className="button button--primary" onClick={reload}>Try again</button>
    </div>}
    {state.kind === 'loaded' && state.data.items.length === 0 && <div className="empty">
      <h2 className="section-title">No records yet</h2>
      <p>Find an album and choose "Add to collection", or import your Discogs collection.</p>
    </div>}
    {state.kind === 'loaded' && state.data.items.length > 0 && (view === 'grid'
      ? <ul className="collection-grid" aria-busy={state.refreshing}>{state.data.items.map((copy) => <li key={copy.id}>
        <Link className="collection-tile" to={`/collection/${copy.id}`} {...opensCopy(copy.id)}>
          <Cover url={copy.album.cover_url} title={copy.album.title} />
          {justAdded?.added === copy.id && <span className="collection-tile__new">Just added</span>}
          {/* No condition yet: a nudge, since only the pressing is required (rule 2). */}
          <span className={`collection-tile__grade${gradePair(copy) ? '' : ' collection-tile__grade--missing'}`}>{gradePair(copy) ?? 'Add condition'}</span>
          <strong>{copy.album.title}</strong>
          <span className="muted">{copy.album.artist.name} · {copy.pressing.note}{copy.copy_number > 1 ? ` · copy ${copy.copy_number}` : ''}</span>
        </Link></li>)}</ul>
      : !roomy ? <ul className="collection-list" aria-busy={state.refreshing}>{state.data.items.map((copy) => <li key={copy.id}>
        <Link className="collection-row" to={`/collection/${copy.id}`} {...opensCopy(copy.id)}>
          <span className="collection-row__title"><strong>{copy.album.title}</strong>
            {justAdded?.added === copy.id && <span className="tag tag--ok">Just added</span>}</span>
          <span className={`collection-row__grade${gradePair(copy) ? '' : ' collection-row__grade--missing'}`}>{gradePair(copy) ?? 'Add condition'}</span>
          <span className="collection-row__detail">{copy.album.artist.name} · {copy.pressing.note}{copy.copy_number > 1 ? ` · copy ${copy.copy_number}` : ''}</span>
          <span className="collection-row__detail">Added {added.format(new Date(copy.added_at))}</span>
        </Link></li>)}</ul>
      : <div className="collection-table-wrap"><table className="collection-table" aria-busy={state.refreshing}>
        <thead><tr><th scope="col">Album</th><th scope="col">Artist</th><th scope="col">Pressing</th><th scope="col">Media / Sleeve</th><th scope="col">Added</th></tr></thead>
        <tbody>{state.data.items.map((copy) => <tr key={copy.id}>
          <td><Link to={`/collection/${copy.id}`} {...opensCopy(copy.id)}>{copy.album.title}</Link>
            {justAdded?.added === copy.id && <span className="tag tag--ok">Just added</span>}</td>
          <td>{copy.album.artist.name}</td>
          <td>{copy.pressing.note}{copy.copy_number > 1 ? ` (copy ${copy.copy_number})` : ''}</td>
          <td>{gradePair(copy) ?? <Link to={`/collection/${copy.id}`} aria-label={`Add condition: ${copy.album.title}`}>Add condition</Link>}</td>
          <td>{added.format(new Date(copy.added_at))}</td>
        </tr>)}</tbody></table></div>)}
  </main>;
}
