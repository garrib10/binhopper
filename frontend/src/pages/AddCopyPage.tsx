import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { fetchSearch, type SearchAlbum } from '../search';
import { loadLocation } from '../location';
import { ApiError } from '../api';
import { type AlbumDetail, getCatalog } from '../catalog';
import { addCopy, AlreadyOwned, ordinal, type CopyDetails } from '../collection';
import { Cover } from '../components/AlbumTile';
import { CopyForm } from '../components/CopyForm';
import type { JustAdded } from '../components/AddedNotice';
import { useWishlist } from '../WishlistContext';
import { describeLoadError, LoadError, type LoadProblem } from '../components/LoadError';
import { share, usePageData } from '../pageData';
import { PagePlaceholder } from '../components/PagePlaceholder';
import { NOT_LOOKING } from '../lastAlbum';

/** Add a copy of an album (SPEC.md › Collection rules 1–3). */
/** Same names as the API's copy page uses, so the handed-over copy matches what it fetches. */
const pressingChoices = (album: AlbumDetail) => album.pressings.map((p) => ({
  id: p.id, note: p.variant_note || p.label || p.format, detail: [p.label, p.format].filter(Boolean).join(' · ') }));

/** "Which record?": search the catalog without leaving "adding to my collection" (#187).
 *  Same rules as the main search: 2+ characters, a 300 ms pause. */
function RecordPicker() {
  const [params, setParams] = useSearchParams();
  const query = params.get('record') ?? '';
  const [text, setText] = useState(query);
  const [albums, setAlbums] = useState<SearchAlbum[]>([]);
  const [state, setState] = useState<'idle' | 'loading' | 'loaded' | 'error'>('idle');
  const [attempt, setAttempt] = useState(0);
  const [saved] = useState(loadLocation);
  useEffect(() => {
    setAlbums([]);
    if (text.trim().length < 2) { setState('idle'); return; }
    setState('loading');
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetchSearch('search', new URLSearchParams({ q: text.trim(), type: 'albums', zip: saved.zip, radius: String(saved.radius) }), controller.signal)
        .then((data) => { if (!controller.signal.aborted) { setAlbums(data.albums); setState('loaded'); } })
        .catch(() => { if (!controller.signal.aborted) setState('error'); });
    }, 300);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [text, attempt, saved]);
  const pick = (id: number) => `/collection/add/${id}?${new URLSearchParams({ from: 'collection', record: text.trim() })}`;
  return <main id="content" className="page copy-page">
    <Link className="back-link" to="/collection">← Collection</Link>
    <h1 className="display">Add a record</h1>
    <div className="record-picker">
      <label htmlFor="which-record" className="record-picker__label">Which record?</label>
      {/* The page exists to find a record, so the field starts focused. */}
      <input id="which-record" type="search" autoFocus autoComplete="off" value={text} placeholder="Artist, album, label…"
        aria-describedby="which-record-hint" onChange={(e) => {
          setText(e.target.value);
          // Kept in the address so the pencil (and Back) bring this search back.
          const next = new URLSearchParams(params); next.set('record', e.target.value); setParams(next, { replace: true });
        }} />
      <p id="which-record-hint" className="muted">Search artist, album or label, then pick the record.</p>
    </div>
    <section aria-label="Records to add" aria-live="polite" aria-busy={state === 'loading'}>
      {state === 'loading' && <p role="status">Searching records…</p>}
      {state === 'error' && <><p role="alert">Can't reach Binhopper right now.</p><button type="button" className="button" onClick={() => setAttempt((n) => n + 1)}>Try again</button></>}
      {state === 'loaded' && !albums.length && <p>No records found. Check your spelling or try the artist's name.</p>}
      {albums.length > 0 && <ul className="record-picker__results">{albums.map((album) => <li key={album.id}>
        <Link to={pick(album.id)}><span className="record-picker__cover"><Cover url={album.cover_url} title={album.title} /></span>
          <span><strong>{album.title}</strong><span className="muted">{album.artist.name}{album.year ? ` · ${album.year}` : ''} · {album.format}</span></span></Link>
      </li>)}</ul>}
    </section>
  </main>;
}

/** Collection › Add a record (no album yet) asks "Which record?"; an album page goes straight to the form. */
export function AddCopyPage() {
  const { albumId } = useParams();
  return albumId ? <AddCopyForm albumId={albumId} /> : <RecordPicker />;
}

function AddCopyForm({ albumId }: { albumId: string }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { forget } = useWishlist();
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  // The album page already has this album, so the form draws at once (#186).
  const { data: album, error: failed } = usePageData<AlbumDetail>(`album:${albumId}`, () => getCatalog<AlbumDetail>(`/albums/${albumId}`), attempt);
  const loadProblem: LoadProblem | null = failed ? describeLoadError(failed, "That album isn't in Binhopper.") : null;
  const [duplicate, setDuplicate] = useState<{ copies: number; pressingId: number; details: CopyDetails } | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(pressingId: number, details: CopyDetails, anotherCopy = false) {
    setBusy(true); setError(null);
    try {
      const copy = await addCopy(pressingId, details, anotherCopy);
      if (!copy.album_on_wishlist) forget(Number(albumId));  // keep the hearts in step (rule 6)
      if (album) share(`copy:${copy.id}`, { ...copy, pressings: pressingChoices(album) });  // the copy page draws at once
      // Back to where you started (rule 1, #180 B2): Collection marks the new record, the album
      // page shows "In your collection". Either way a notice links to the copy to edit it.
      const added: JustAdded = { added: copy.id, title: album?.title ?? 'The record',
        leftWishlist: copy.removed_from_wishlist, stillWanted: copy.album_on_wishlist, needsCondition: !details.media_grade && !details.sleeve_grade };
      navigate(params.get('from') === 'collection' ? '/collection' : `/albums/${albumId}`, { replace: true, state: { ...added, ...NOT_LOOKING } });
    } catch (err) {
      if (err instanceof AlreadyOwned) setDuplicate({ copies: err.copies, pressingId, details });
      else setError(err instanceof ApiError && err.status < 500 ? err.message : "Couldn't save. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!album) return <main id="content" className="page"><h1 className="display">Add to collection</h1>
    {loadProblem ? <LoadError problem={loadProblem} onRetry={() => setAttempt((n) => n + 1)} back={{ to: '/search', label: 'Back to search' }} />
      : <PagePlaceholder label="Loading this album…" />}</main>;
  const fromCollection = params.get('from') === 'collection';
  const change = `/collection/add?${new URLSearchParams({ from: 'collection', ...(params.get('record') ? { record: params.get('record')! } : {}) })}`;
  return <main id="content" className="page copy-page">
    {fromCollection ? <Link className="back-link" to="/collection">← Collection</Link>
      : <Link className="back-link" to={`/albums/${album.id}`} state={NOT_LOOKING}>← {album.title}</Link>}
    <header className="copy-header">
      <div className="copy-header__cover"><Cover url={album.cover_url} title={album.title} /></div>
      <div><h1 className="display">Add to collection</h1>
        <p className="change-record-line"><span>{album.title} · {album.artist.name}</span>
          <Link className="change-record" to={change} aria-label={`Change record (now ${album.title})`}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 20h4L19 9l-4-4L4 16v4z" /><path d="m13.5 6.5 4 4" /></svg>
          </Link></p></div>
    </header>
    <CopyForm submitLabel="Add to collection" busy={busy} onEdit={() => setError(null)} initialPressing={Number(params.get('pressing')) || null}
      pressings={pressingChoices(album)}
      onSubmit={(pressingId, details) => { setDuplicate(null); save(pressingId, details); }}>
      {duplicate && <div className="notice notice--warn duplicate-warning" role="alert">
        <p><strong>You already own this pressing</strong> ({duplicate.copies} {duplicate.copies === 1 ? 'copy' : 'copies'}).</p>
        <button type="button" className="button button--primary" disabled={busy}
          onClick={() => save(duplicate.pressingId, duplicate.details, true)}>Add as {ordinal(duplicate.copies + 1)} copy</button>
      </div>}
      {error && <p role="alert" className="notice notice--danger">{error}</p>}
    </CopyForm>
  </main>;
}
