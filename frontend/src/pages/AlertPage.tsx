import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { saveAlert, type AlertChange } from '../alerts';
import { ApiError } from '../api';
import { fetchSettings } from '../account';
import { LoadError, describeLoadError, type LoadProblem } from '../components/LoadError';
import { PagePlaceholder } from '../components/PagePlaceholder';
import { dropLists } from '../listCache';
import { loadLocation } from '../location';
import { fetchWishlist, type WishlistItem } from '../wishlist';

const PRICES = [20, 30, 40, 60, 100];
const RADII = [10, 25, 50, 100] as const;
const CONDITIONS = ['NM', 'VG+', 'VG'];

/** Alert me (SPEC.md › Alerts and notifications rule 1; mockup Alert.dc.html; #51). */
export function AlertPage() {
  const { itemId = '' } = useParams();
  const [data, setData] = useState<{ item: WishlistItem; zip: string | null } | null>(null);
  const [problem, setProblem] = useState<LoadProblem | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setProblem(null);
    const { zip, radius } = loadLocation();
    Promise.all([fetchWishlist(zip, radius, controller.signal), fetchSettings(controller.signal)]).then(([list, settings]) => {
      const item = list.items.find((i) => i.id === Number(itemId));
      if (!item) throw new ApiError(404, 'Not on your wishlist');
      setData({ item, zip: settings.home_zip });
    }).catch((err) => { if (!controller.signal.aborted) setProblem(describeLoadError(err, "That record isn't on your wishlist.")); });
    return () => controller.abort();
  }, [itemId, attempt]);
  if (!data) return <main id="content" className="page"><h1 className="display">Alert me</h1>
    {problem ? <LoadError problem={problem} onRetry={() => setAttempt((n) => n + 1)} back={{ to: '/wishlist', label: 'Back to wishlist' }} />
      : <PagePlaceholder label="Loading…" />}</main>;
  return <AlertForm item={data.item} zip={data.zip} />;
}

function Chips<T extends string | number | null>({ label, options, value, onPick, name }: {
  label: string; options: T[]; value: T; onPick: (v: T) => void; name: (v: T) => string;
}) {
  return <fieldset className="alert-group"><legend>{label}</legend>
    <div className="alert-chips">{options.map((o) => <button key={String(o)} type="button" className="alert-chip"
      aria-pressed={o === value} onClick={() => onPick(o)}>{name(o)}</button>)}</div></fieldset>;
}

function AlertForm({ item, zip }: { item: WishlistItem; zip: string | null }) {
  const navigate = useNavigate();
  const [price, setPrice] = useState<number | null>(item.max_price ?? 30);
  const [radius, setRadius] = useState<AlertChange['radius_mi']>(item.alert_on ? (item.alert_radius_mi as AlertChange['radius_mi']) : 25);
  const [condition, setCondition] = useState<string | null>(item.min_condition ?? (item.alert_on ? null : 'VG+'));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const edit = <T,>(set: (value: T) => void) => (value: T) => { set(value); setError(null); };  // an error about the last try goes
  const prices = [...new Set([...PRICES, ...(item.max_price ? [item.max_price] : [])])].sort((a, b) => a - b);
  const title = item.album.title;
  async function save(on: boolean) {
    setBusy(true); setError(null);
    try {
      await saveAlert(item.id, { on, max_price: price, radius_mi: radius, min_condition: condition });
      dropLists('wishlist');  // the "Wants:" line and stock counts use the same price and condition
      navigate('/wishlist', { state: { alert: on ? `Alert on for ${title}` : `Alert off for ${title}` } });
    } catch (err) {
      setError(err instanceof ApiError && err.status < 500 ? err.message : "Couldn't save. Try again.");
    } finally { setBusy(false); }
  }
  return <main id="content" className="page alert-page">
    <Link className="back-link" to="/wishlist">← Wishlist</Link>
    <header><h1 className="display">Alert me</h1><p className="muted">{title} · {item.album.artist.name}</p></header>
    {!zip ? <div className="notice notice--warn"><p>Alerts measure distance from your home ZIP.</p>
      <Link className="button button--primary" to="/you/settings">Set your home ZIP</Link></div> : <>
      <p className="alert-sentence">Tell me when <strong>{title}</strong> is in stock within <strong>{radius ? `${radius} mi` : 'any distance'}</strong> of {zip}
        {' '}for <strong>{price ? `under $${price}` : 'any price'}</strong>, in <strong>{condition ? `${condition} or better` : 'any condition'}</strong>.</p>
      <Chips label="Max price" options={[...prices, null]} value={price} onPick={edit(setPrice)} name={(p) => (p ? `$${p}` : 'Any')} />
      <Chips label="Distance" options={[...RADII, null] as AlertChange['radius_mi'][]} value={radius} onPick={edit(setRadius)} name={(r) => (r ? `${r} mi` : 'Any')} />
      <Chips label="Minimum condition" options={[...CONDITIONS, null]} value={condition} onPick={edit(setCondition)} name={(c) => c ?? 'Any'} />
      <p className="muted">Price and condition also set what your wishlist counts as a match.</p>
      {error && <p role="alert" className="notice notice--danger">{error}</p>}
      <button type="button" className="button button--primary button--block" disabled={busy} onClick={() => save(true)}>Save alert</button>
      {item.alert_on && <button type="button" className="button button--secondary button--block" disabled={busy} onClick={() => save(false)}>Turn off alert</button>}
    </>}
  </main>;
}
