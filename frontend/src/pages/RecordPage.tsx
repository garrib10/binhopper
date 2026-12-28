import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Cover } from '../components/AlbumTile';
import { GotItPrompt } from '../components/GotItPrompt';
import { describeLoadError, LoadError, type LoadProblem } from '../components/LoadError';
import { HeartButton } from '../components/HeartButton';
import { HoldForm } from '../components/HoldForm';
import { freshnessLine, StockPrice } from '../components/StoreCard';
import { fetchListing, pendingHandoffs, recordHandoff, type HandoffListing } from '../handoff';
import { usePageData } from '../pageData';
import '../styles/handoff.css';
import { PagePlaceholder } from '../components/PagePlaceholder';

const STEPS = ['Find', 'Locate', 'Buy', 'Collect'];

/** Locate, hold or buy one copy (SPEC.md › Locate, hold, buy; mockup Record.dc.html). */
export function RecordPage() {
  const { id = '' } = useParams();
  const [attempt, setAttempt] = useState(0);
  // Usually already fetched from Nearby, so the page draws complete at once.
  const { data: record, error: failed } = usePageData<HandoffListing>(`listing:${id}`, () => fetchListing(Number(id)), attempt);
  const error: LoadProblem | null = failed ? describeLoadError(failed, 'This copy is no longer listed. It may have sold.') : null;
  const [asking, setAsking] = useState(() => pendingHandoffs().find((h) => h.listingId === Number(id)) ?? null);
  if (!record) return <main id="content" className="page"><h1 className="display">Locate, hold or buy</h1>
    {error ? <LoadError problem={error} onRetry={() => setAttempt((n) => n + 1)} back={{ to: '/search', label: 'Back to search' }} />
      : <PagePlaceholder label="Loading this copy…" />}</main>;
  const { album, store, pressing } = record;
  const handedOff = () => {
    recordHandoff({ listingId: record.listing_id, albumId: album.id, albumTitle: album.title, storeName: store.name });
    setAsking(pendingHandoffs().find((h) => h.listingId === record.listing_id) ?? null);
  };
  const stale = record.freshness === 'out_of_date';
  const phone = store.phone?.replace(/[^+\d]/g, '');
  const step = asking ? 2 : 1;  // Find ✓ → Locate → Buy (handed off) → Collect
  return <main id="content" className="page record-page">
    <div className="record-page__top">
      <Link className="back-link" to={`/albums/${album.id}/stores`}>← Nearby stock</Link>
      <HeartButton albumId={album.id} title={album.title} />
    </div>
    <header className="record-header">
      <div className="record-header__cover"><Cover url={album.cover_url} title={album.title} /></div>
      <div><h1 className="display">{album.title}</h1><p>{album.artist}</p>
        <p className="muted">{[album.year, pressing.label, [pressing.format, pressing.note].filter(Boolean).join(', ')].filter(Boolean).join(' · ')}</p></div>
    </header>
    <ol className="record-steps" aria-label="Progress">{STEPS.map((label, i) =>
      <li key={label} aria-current={i === step ? 'step' : undefined} data-done={i < step}>{label}</li>)}</ol>
    <section className={`record-shop${stale ? ' record-shop--stale' : ''}`} aria-labelledby="shop-name">
      <div className="record-shop__row">
        <div><h2 id="shop-name" className="record-shop__name">{store.name}</h2>
          <p className="muted">{[store.area, store.address].filter(Boolean).join(' · ')}</p>
          <p>{record.condition}{pressing.note ? ` · ${pressing.note}` : ''} · {record.quantity} in stock</p>
          <p className="record-shop__freshness">{freshnessLine(record)}</p></div>
        <span className="record-shop__price"><StockPrice value={record.price} stale={stale} /></span>
      </div>
      <div className="record-shop__actions">
        <a className="button" href={`https://www.google.com/maps/dir/?api=1&destination=${store.lat},${store.lng}`} onClick={handedOff}>Directions</a>
        {phone && <a className="button" href={`tel:${phone}`} onClick={handedOff}>{stale ? 'Call to confirm' : 'Call store'}</a>}
        {store.website && <a className="button" href={store.website} target="_blank" rel="noopener noreferrer" onClick={handedOff}>Shop website</a>}
        {record.discogs_url && <a className="button button--primary" href={record.discogs_url} target="_blank" rel="noopener noreferrer" onClick={handedOff}>Buy on Discogs</a>}
      </div>
      <HoldForm listingId={record.listing_id} storeName={store.name} />
    </section>
    {asking && <GotItPrompt handoff={asking} onDone={() => setAsking(null)} />}
    <Link className="text-link" to={`/albums/${album.id}/stores`}>Compare other stores in range</Link>
  </main>;
}
