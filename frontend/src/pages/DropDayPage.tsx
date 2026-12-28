import '../styles/drop-day.css';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ApiError, RADII, type Radius } from '../api';
import { useAuth } from '../AuthContext';
import { FlashNotice } from '../components/FlashNotice';
import { ListPlaceholder } from '../components/ListPlaceholder';
import { LocationControls } from '../components/LocationControls';
import { countdown, dayLabel, daysTo, expectsLine, fetchDropPlan, findReleases, isOn, savePick, type DropPlan, type DropReleaseView, type DropShopView } from '../dropDay';
import { loadLocation, saveLocation } from '../location';
import { forgetPageData, peek, share } from '../pageData';
import { mapsUrl, titles } from '../route';
import { useMediaQuery } from '../useMediaQuery';
import { describeStockError } from './NearbyStockPage';

type Show = 'releases' | 'shops' | 'list';
const some = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
const about = (r: DropReleaseView) => [r.format, r.details].filter(Boolean).join(' · ');

/** Record Store Day: releases, shops taking part, your own list (SPEC › Record Store Day; mockups design/mockups/rsd/; #57). */
export function DropDayPage() {
  const { state: auth } = useAuth();
  const account = auth.status === 'signed-in' ? auth.account.id : 0;
  const [{ zip, radius }, setLocation] = useState(loadLocation);
  const [params, setParams] = useSearchParams();
  const wide = useMediaQuery('(min-width: 960px)');  // releases and shops side by side
  const asked = params.get('show');
  const show: Show = asked === 'list' ? 'list' : asked === 'shops' && !wide ? 'shops' : 'releases';
  const key = `drop:${account}:${zip}:${radius}`;
  const [data, setData] = useState<DropPlan | null>(() => peek<DropPlan>(key) ?? null);
  const [picks, setPicks] = useState<number[]>(() => peek<DropPlan>(key)?.picks ?? []);
  const [error, setError] = useState<{ message: string; canRetry: boolean } | null>(null);
  const [busy, setBusy] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');
  const [saveFailed, setSaveFailed] = useState<string | null>(null);
  // Changes still being saved: they win over a list that was read before they landed.
  const saving = useRef(new Map<number, { on: boolean; last: Promise<void> }>());

  const checking = auth.status === 'loading';
  useEffect(() => {
    if (checking) return;  // whose list it is isn't known yet
    const controller = new AbortController();
    setBusy(true); setError(null);
    fetchDropPlan(zip, radius, controller.signal).then((fresh) => {
      if (controller.signal.aborted) return;
      let mine = fresh.picks;
      for (const [id, { on }] of saving.current) mine = on ? (mine.includes(id) ? mine : [id, ...mine]) : mine.filter((p) => p !== id);
      setData(fresh); setPicks(mine); share(key, { ...fresh, picks: mine }); setBusy(false);
    }).catch((err: unknown) => {
      if (!controller.signal.aborted) { setData(null); setError(describeStockError(err)); setBusy(false); }
    });
    return () => controller.abort();
  }, [checking, key, zip, radius, attempt]);
  useEffect(() => { saveLocation(zip, radius); }, [zip, radius]);

  function toggle(release: DropReleaseView) {
    const on = !picks.includes(release.id);
    setPicks((now) => on ? [release.id, ...now] : now.filter((id) => id !== release.id));
    setSaveFailed(null);
    // Quick taps on the same record are saved one after the other, so the last one wins.
    const before = saving.current.get(release.id)?.last ?? Promise.resolve();
    const last = before.catch(() => {}).then(() => savePick(release.id, on));
    const entry = { on, last };
    saving.current.set(release.id, entry);
    last.catch((err: unknown) => {
      if (saving.current.get(release.id) !== entry) return;
      setPicks((now) => on ? now.filter((id) => id !== release.id) : [release.id, ...now.filter((id) => id !== release.id)]);
      setSaveFailed(err instanceof ApiError && err.status === 404 ? `${release.title} isn't on the release list any more.` : "Couldn't update your list. Try again.");
    }).finally(() => {
      forgetPageData('drop');  // remembered pages have the old list
      if (saving.current.get(release.id) === entry) saving.current.delete(release.id);
    });
  }

  const setShow = (next: Show) => { const p = new URLSearchParams(params); if (next === 'releases') p.delete('show'); else p.set('show', next); setParams(p, { replace: true }); };
  const day = data && isOn(data.drop_day) ? data.drop_day : null;
  if (data && !day) return <main id="content" className="page drop-page"><h1 className="display">Drop day plan</h1><div className="empty">
    <h2 className="section-title">No Record Store Day coming up</h2>
    <p>This page opens about six weeks before the next one.</p>
    <Link className="button button--primary" to="/search">Search records</Link></div></main>;

  const signedIn = auth.status === 'signed-in';
  const listOut = !!data && data.releases.length > 0;
  const mine = picks.map((id) => data?.releases.find((r) => r.id === id)).filter((r): r is DropReleaseView => !!r);
  const found = data ? findReleases(data.releases, query) : [];
  const row = (release: DropReleaseView) => <ReleaseRow key={release.id} release={release} on={picks.includes(release.id)} signedIn={signedIn} onToggle={() => toggle(release)} />;
  const options: [Show, string][] = [['releases', wide ? 'All releases' : 'Releases'], ...(wide ? [] : [['shops', 'Shops'] as [Show, string]]), ['list', `My list (${mine.length})`]];
  const controls = <LocationControls zip={zip} radius={radius} onZip={(next) => setLocation((l) => ({ ...l, zip: next }))}
    onRadius={(next) => setLocation((l) => ({ ...l, radius: next }))} />;
  const routeLink = data && data.shops.length > 0 && <Link className="button button--primary drop-route" to="/record-store-day/route">Plan my drop-day route</Link>;
  const warning = <p className="notice drop-warning">Nothing is guaranteed until the day. Expected stock is what a shop has told us, so call before you line up.</p>;

  const shops = data && <section className="drop-shops" aria-labelledby="drop-shops-heading" aria-busy={busy}>
    <h2 id="drop-shops-heading" className={wide ? 'section-title' : 'sr-only'}>Shops taking part</h2>
    {!wide && controls}
    {data.shops.length > 0 ? <>
      {warning}
      <ul className="drop-list">{data.shops.map((shop) => <ShopCard key={shop.store_id} shop={shop} picks={mine.map((r) => r.id)} />)}</ul>
      {routeLink}
    </> : <NoShops data={data} onRadius={(next) => setLocation((l) => ({ ...l, radius: next }))} />}
  </section>;

  return <main id="content" className="page drop-page">
    <div className="drop-top"><header>
      <p className="eyebrow">{day ? `${day.name} · ${dayLabel(day.day)}` : 'Record Store Day'}</p>
      <h1 className="display">Drop day plan</h1>
      <p className="drop-summary" role="status">{day ? [countdown(daysTo(day.day)), ...(listOut ? [`${mine.length} on your list`] : []), `${some(data!.shops.length, 'shop')} near you`].join(' · ')
        : error ? '' : 'Loading the day…'}</p></header>
      {wide && controls}</div>
    {saveFailed && <FlashNotice tone="error" onClose={() => setSaveFailed(null)}>{saveFailed}</FlashNotice>}
    {error && <div className="error-state"><p role="alert" className="notice notice--danger">{error.message}</p>
      {error.canRetry && <button type="button" className="button button--primary" onClick={() => setAttempt((n) => n + 1)}>Try again</button>}
      {!wide && !error.canRetry && controls}</div>}
    {!data && !error && <ListPlaceholder label="Loading releases…" layout="cards" />}
    {data && <div className="drop-layout">
      {(wide || show !== 'shops' || listOut) && <section className="drop-releases" aria-label={show === 'list' ? 'My list' : 'Releases'}>
        {listOut && <div className="segmented" role="group" aria-label="Show">{options.map(([value, label]) =>
          <button key={value} type="button" className="segmented__option" aria-pressed={show === value} onClick={() => setShow(value)}>{label}</button>)}</div>}
        {!listOut && show !== 'shops' && <div className="empty"><h2 className="section-title">The release list isn't out yet</h2>
          <p>We'll show it here once it's announced. Until then, see which shops near you are taking part.</p>
          {!wide && <button type="button" className="button button--primary" onClick={() => setShow('shops')}>See shops near you</button>}</div>}
        {listOut && show === 'releases' && <>
          <div className="drop-find"><label htmlFor="find-release">Find a release</label>
            <input id="find-release" type="search" value={query} placeholder="Artist or title" autoComplete="off" onChange={(e) => setQuery(e.target.value)} /></div>
          <p className="sr-only" role="status">{query.trim() ? `${some(found.length, 'release')} found` : ''}</p>
          {found.length > 0 ? <ul className="drop-list drop-list--releases">{found.map(row)}</ul>
            : <div className="empty"><h2 className="section-title">No release matches “{query.trim()}”</h2><p>Check the spelling, or try just the artist.</p>
              <button type="button" className="button" onClick={() => setQuery('')}>Show all releases</button></div>}</>}
        {listOut && show === 'list' && (!signedIn ? <div className="empty"><h2 className="section-title">Sign in to keep a list</h2>
          <p>Your list is private, and it's on every device you sign in on.</p><Link className="button button--primary" to={signIn('/record-store-day?show=list')}>Sign in</Link></div>
          : mine.length === 0 ? <div className="empty"><h2 className="section-title">Nothing on your list yet</h2><p>Add the releases you want, and see which shops expect them.</p>
            <button type="button" className="button button--primary" onClick={() => setShow('releases')}>See the releases</button></div>
            : <>{!wide && warning}<ul className="drop-list">{mine.map((release) => <li key={release.id} className="drop-pick">
              <div><strong>{release.title}</strong><span>{release.artist}{about(release) && ` · ${about(release)}`}</span>
                <span className="drop-pick__at">{expectedAt(release.id, data.shops)}</span></div>
              <button type="button" className="text-button" aria-label={`Remove ${release.title} from my list`} onClick={() => toggle(release)}>Remove</button></li>)}</ul>{!wide && routeLink}</>)}
      </section>}
      {(wide || show === 'shops') && shops}
    </div>}
  </main>;
}

const signIn = (back: string) => `/sign-in?return_to=${encodeURIComponent(back)}`;

function expectedAt(id: number, shops: DropShopView[]): string {
  const at = shops.filter((s) => s.expects?.includes(id)).map((s) => s.name);
  return at.length ? `Expected at ${titles(at)}` : 'No shop near you has said it expects this yet';
}

function ReleaseRow({ release, on, signedIn, onToggle }: { release: DropReleaseView; on: boolean; signedIn: boolean; onToggle: () => void }) {
  return <li className="drop-release">
    <span className="drop-disc" aria-hidden="true" />
    <div><strong>{release.title}</strong><span>{release.artist}</span>{about(release) && <span className="muted">{about(release)}</span>}</div>
    {signedIn ? <button type="button" className="drop-toggle" aria-pressed={on} aria-label={on ? `On list: ${release.title}` : `Add ${release.title}`} onClick={onToggle}>{on ? 'On list' : '+ Add'}</button>
      : <Link className="drop-toggle" to={signIn('/record-store-day')} aria-label={`Sign in to add ${release.title} to your list`}>+ Add</Link>}
  </li>;
}

function ShopCard({ shop, picks }: { shop: DropShopView; picks: number[] }) {
  const digits = shop.phone?.replace(/[^+\d]/g, '');
  const yours = shop.expects?.some((id) => picks.includes(id));
  return <li className="drop-shop">
    <div className="drop-shop__name"><h3><Link to={`/stores/${shop.store_id}`}>{shop.name}</Link></h3><span className="muted">{shop.distance_mi} mi</span></div>
    <p>{shop.doors ?? 'Door time not shared yet'}</p>
    <p className={yours ? 'drop-shop__yours' : undefined}>{expectsLine(shop, picks)}</p>
    <div className="drop-shop__links">{digits && <a className="text-button" href={`tel:${digits}`} aria-label={`Call shop: ${shop.name}`}>Call shop</a>}
      <a className="text-button" href={mapsUrl([shop])} aria-label={`Directions: ${shop.name}`}>Directions</a></div>
  </li>;
}

/** No shop taking part in range: the nearest one, and the radius that really reaches it. */
export function NoShops({ data, onRadius }: { data: Pick<DropPlan, 'nearest' | 'radius_mi'>; onRadius: (radius: Radius) => void }) {
  const wider = RADII.find((r) => r === data.nearest?.radius_mi);
  return <div className="empty"><h2 className="section-title">No shop taking part within {data.radius_mi} mi</h2>
    <p>{data.nearest ? `The nearest we know of is ${data.nearest.name}, ${data.nearest.distance_mi} mi away.` : "We don't know of any shop taking part yet. Ask your local shop."}</p>
    {wider && <button type="button" className="button button--primary" onClick={() => onRadius(wider)}>Search within {wider} mi</button>}</div>;
}
