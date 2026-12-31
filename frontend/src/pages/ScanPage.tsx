import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { ApiError } from '../api';
import { useAuth } from '../AuthContext';
import { ordinal } from '../collection';
import { Cover } from '../components/AlbumTile';
import { NOT_LOOKING } from '../lastAlbum';
import { forgetPageData, peek, share } from '../pageData';
import { BACK_CAMERA, cameraAvailable, chooseReader, grades, keepFocusing, lookupBarcode, type Detector, type ScanMatch, type ScanResult } from '../scan';
import '../styles/scan.css';

// blocked: camera permission refused or no camera; no-reader: the barcode reader couldn't load (#233).
type Camera = 'off' | 'starting' | 'on' | 'blocked' | 'no-reader';
type Result = { kind: 'none' } | { kind: 'looking'; code: string } | { kind: 'done'; result: ScanResult } | { kind: 'error'; message: string };

/** Barcode scan (SPEC.md › Barcode scan; mockups Scan.dc.html + ScanNoMatch.dc.html; #50). */
export function ScanPage() {
  const [hasCamera] = useState(cameraAvailable);
  const detector = useRef<Detector | null>(null);
  const [camera, setCamera] = useState<Camera>('off');
  // Back from Compare prices, the album or Add to collection: the same result (rule 3, #301).
  // Kept for this visit to the page only (its place in the browser's history), in memory.
  const visit = useRef('');
  visit.current = `scan:${useLocation().key}`;
  const [kept] = useState(() => peek<ScanResult>(visit.current));
  const [typed, setTyped] = useState(kept?.code ?? '');
  const [result, setResult] = useState<Result>(kept ? { kind: 'done', result: kept } : { kind: 'none' });
  const turn = useRef(0);  // only the latest lookup may change what's shown
  const startOver = () => { forgetPageData(visit.current); return ++turn.current; };
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const stopCamera = () => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    setCamera((c) => c === 'blocked' || c === 'no-reader' ? c : 'off');
  };
  useEffect(() => () => stream.current?.getTracks().forEach((t) => t.stop()), []);

  async function look(code: string) {
    const mine = startOver();
    setResult({ kind: 'looking', code });
    try {
      const found = await lookupBarcode(code);
      if (turn.current !== mine) return;
      share(visit.current, found);
      setResult({ kind: 'done', result: found });
    } catch (err) {
      if (turn.current !== mine) return;
      setResult({ kind: 'error', message: err instanceof ApiError && err.status < 500 ? err.message : "Can't reach Binhopper right now." });
    }
  }

  // Back from signing in to look it up on Discogs: carry on with the same barcode (rule 5), once.
  const [params, setParams] = useSearchParams();
  const waiting = useRef(params.get('code')?.replace(/\D/g, '') ?? '');
  useEffect(() => {
    if (params.has('code')) setParams({}, { replace: true });
    const code = waiting.current;
    waiting.current = '';
    if (code.length >= 8 && code.length <= 14) { setTyped(code); look(code); }
  }, []);

  // The kept result may be old news by now (you just added the record, or signed in): check it
  // quietly. A match is in the catalog already, so this doesn't ask Discogs again.
  useEffect(() => {
    if (!kept || !(kept.matches.length || kept.discogs === 'sign_in')) return;
    const mine = turn.current;
    lookupBarcode(kept.code).then((fresh) => {
      if (turn.current !== mine || (kept.matches.length && !fresh.matches.length)) return;
      share(visit.current, fresh);
      setResult({ kind: 'done', result: fresh });
    }).catch(() => {});  // what's shown still stands
  }, []);

  async function startCamera() {
    if (!hasCamera) return;
    startOver();
    setCamera('starting'); setResult({ kind: 'none' });
    // Ask for the camera straight away (Safari wants that right after the tap), and get the
    // reader ready meanwhile: the browser's own, or the in-page one (loaded once, then kept).
    const reader = detector.current ? Promise.resolve(detector.current) : chooseReader().then((r) => r.detector);
    reader.catch(() => {});  // handled below, once the camera has answered
    let media: MediaStream;
    try {
      media = await navigator.mediaDevices.getUserMedia(BACK_CAMERA);
    } catch {
      setCamera('blocked');
      return;
    }
    try {
      detector.current = await reader;
    } catch {
      media.getTracks().forEach((t) => t.stop());
      setCamera('no-reader');
      return;
    }
    stream.current = media;
    void keepFocusing(media);
    setCamera('on');
  }

  // While the camera runs, read a frame a few times a second until a barcode shows up.
  useEffect(() => {
    const reader = detector.current;
    if (camera !== 'on' || !reader || !video.current || !stream.current) return;
    const el = video.current;
    el.srcObject = stream.current;
    el.play?.().catch(() => {});
    let busy = false;
    const timer = window.setInterval(async () => {
      if (busy || el.readyState < 2) return;
      busy = true;
      try {
        const [code] = await reader.detect(el);
        if (code?.rawValue) { window.clearInterval(timer); stopCamera(); look(code.rawValue); }
      } catch { /* a frame it couldn't read: try the next */ } finally { busy = false; }
    }, 250);
    return () => window.clearInterval(timer);
  }, [camera]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const digits = typed.replace(/\D/g, '');
    if (digits.length < 8 || digits.length > 14) { setResult({ kind: 'error', message: 'A barcode has 8 to 14 digits. Type the numbers under the bars.' }); return; }
    look(digits);
  };
  const again = () => { startOver(); setResult({ kind: 'none' }); setTyped(''); input.current?.focus(); };

  return <main id="content" className="page scan-page">
    <Link className="back-link" to="/collection">← Collection</Link>
    <h1 className="display">Scan a barcode</h1>
    {hasCamera ? <section className="scan-camera" aria-label="Camera">
      <div className={`scan-viewfinder${camera === 'on' ? ' scan-viewfinder--on' : ''}`}>
        <video ref={video} muted playsInline aria-hidden="true" />
        <span className="scan-frame" aria-hidden="true" />
        <p className="scan-hint">{camera === 'on' ? "Hold your phone 6 to 8 inches away. The barcode doesn't need to fill the box."
          : camera === 'starting' ? 'Starting the camera…' : 'The camera is off'}</p>
      </div>
      {camera === 'blocked' && <p role="alert" className="notice notice--warn">Binhopper can't use the camera. Allow it in your browser's settings, or type the number below.</p>}
      {camera === 'no-reader' && <p role="alert" className="notice notice--warn">The barcode reader didn't load. Check your connection and try again, or type the number below.</p>}
      {camera === 'on'
        ? <button type="button" className="button button--secondary" onClick={stopCamera}>Stop camera</button>
        : <button type="button" className="button button--primary" disabled={camera === 'starting'} onClick={startCamera}>Start camera</button>}
    </section>
      : <p className="notice notice--warn">This browser can't use a camera here. Type the numbers under the bars instead.</p>}
    <form className="scan-type" onSubmit={submit}>
      <label htmlFor="barcode">{hasCamera ? 'Or type the barcode' : 'Barcode'}</label>
      <div className="scan-type__row">
        <input id="barcode" ref={input} inputMode="numeric" autoComplete="off" maxLength={20} placeholder="0 12345 67890 5"
          value={typed} onChange={(e) => { setTyped(e.target.value); setResult((r) => r.kind === 'error' ? { kind: 'none' } : r); }} />
        <button type="submit" className="button button--primary">Look up</button>
      </div>
    </form>
    <div aria-live="polite">
      {result.kind === 'looking' && <p className="muted">Looking up {result.code}…</p>}
      {result.kind === 'error' && <p role="alert" className="notice notice--danger">{result.message}</p>}
      {result.kind === 'done' && (result.result.matches.length
        ? <section className="scan-results" aria-labelledby="scan-found">
          <p id="scan-found" className="scan-eyebrow">{result.result.matches.length === 1 ? 'Match found' : `${result.result.matches.length} matches`}</p>
          {result.result.matches.map((m) => <MatchCard key={m.pressing.id} match={m} />)}
          <button type="button" className="button button--secondary button--block" onClick={again}>Scan another</button>
        </section>
        : <NoMatch result={result.result} onAgain={again} onRetry={() => look(result.result.code)} />)}
    </div>
  </main>;
}

function MatchCard({ match }: { match: ScanMatch }) {
  const { state: auth } = useAuth();
  const { album, pressing, owned } = match;
  const meta = [album.artist, pressing.note, pressing.label].filter(Boolean).join(' · ');
  const add = `/collection/add/${album.id}?pressing=${pressing.id}`;
  const mine = owned[0];
  return <article className="scan-match" aria-labelledby={`match-${pressing.id}`}>
    <div className="scan-match__head">
      <div className="scan-match__cover"><Cover url={album.cover_url} title={album.title} /></div>
      <div><h2 id={`match-${pressing.id}`} className="scan-match__title"><Link to={`/albums/${album.id}`} state={NOT_LOOKING}>{album.title}</Link></h2>
        <p className="muted">{meta}</p></div>
    </div>
    {mine ? <>
      <div role="alert" className="notice notice--warn"><strong>You already own this pressing</strong>
        {grades(mine) && <> Your copy: {grades(mine)}.</>}</div>
      <div className="scan-match__actions">
        <Link className="button button--secondary" to={`/collection/${mine.id}`}>View my copy</Link>
        <Link className="button button--primary" to={add}>Add as {ordinal(owned.length + 1)} copy</Link>
      </div>
    </> : <>
      {auth.status === 'signed-in' && <p className="scan-match__status">Not in your collection{match.on_wishlist ? ' · on your wishlist' : ''}</p>}
      <div className="scan-match__actions">
        <Link className="button button--secondary" to={`/albums/${album.id}/stores`} state={NOT_LOOKING}>Compare prices</Link>
        <Link className="button button--primary" to={add}>Add to collection</Link>
      </div>
    </>}
  </article>;
}

function NoMatch({ result, onAgain, onRetry }: { result: ScanResult; onAgain: () => void; onRetry: () => void }) {
  return <section className="scan-nomatch" aria-labelledby="nomatch-h">
    <h2 id="nomatch-h" className="scan-nomatch__title">No match for that barcode</h2>
    {result.discogs === 'unavailable' && <div className="notice notice--warn scan-nomatch__discogs">
      <p>Couldn't check Discogs right now. Try again, or search by text.</p>
      <button type="button" className="button button--secondary" onClick={onRetry}>Try again</button></div>}
    {result.discogs === 'sign_in' && <div className="scan-nomatch__discogs">
      <p>It isn't in our catalog yet, but Discogs may have it.</p>
      <Link className="button button--primary" to={`/sign-in?return_to=${encodeURIComponent(`/scan?code=${result.code}`)}`}>Sign in to look it up on Discogs</Link></div>}
    {result.discogs === 'none' && <p>Discogs has no official vinyl for it either.</p>}
    <p>Older pressings often have no barcode, or one we haven't seen. A few things to try:</p>
    <ul>
      <li>Search the catalog number on the spine or label</li>
      <li>Search the artist or album title</li>
    </ul>
    <div className="scan-match__actions">
      <Link className={`button ${result.discogs === 'sign_in' ? 'button--secondary' : 'button--primary'}`} to="/search">Search by text</Link>
      <button type="button" className="button button--secondary" onClick={onAgain}>Scan another</button>
    </div>
    <Link className="text-link" to="/collection/add?from=collection">Add it by hand</Link>
  </section>;
}
