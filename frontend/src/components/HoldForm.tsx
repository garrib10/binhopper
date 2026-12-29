import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ApiError } from '../api';
import { useAuth } from '../AuthContext';
import { createHold, fetchHoldCount, HOLD_LENGTHS, type HoldHours } from '../holds';
import '../styles/holds.css';

/** Holds rule 1: the shop holds it by phone; the collector notes it here (Record.dc.html). */
export function HoldForm({ listingId, storeName, onHeld }: { listingId: number; storeName: string; onHeld?: () => void }) {
  const { state: auth } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [hours, setHours] = useState<HoldHours>(48);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (auth.status !== 'signed-in') return <p className="muted">Shops hold records by phone. <Link
    to={`/sign-in?return_to=${encodeURIComponent(location.pathname)}`}>Sign in</Link> to keep track of a hold and get a reminder.</p>;
  if (!open) return <div className="hold-form">
    <p className="muted">Shops hold records by phone. Once {storeName} says yes, note it here and we'll remind you before it ends.</p>
    <button type="button" className="button button--secondary" onClick={() => setOpen(true)}>I asked them to hold it</button>
  </div>;
  const save = async () => {
    setBusy(true); setError(null);
    try {
      const hold = await createHold(listingId, hours);
      onHeld?.();
      navigate('/holds', { state: { saved: hold.id } });
    } catch (err) {
      setError(err instanceof ApiError && err.status < 500 ? err.message : "Couldn't save. Try again.");
      setBusy(false);
    }
  };
  return <div className="hold-form">
    <fieldset className="alert-group"><legend>How long will {storeName} hold it?</legend>
      <div className="alert-chips">{HOLD_LENGTHS.map(([value, label]) =>
        <button key={value} type="button" className="alert-chip" aria-pressed={hours === value} onClick={() => { setHours(value); setError(null); }}>{label}</button>)}</div>
    </fieldset>
    {error && <p role="alert" className="notice notice--danger">{error}{error.includes('already') && <> <Link to="/holds">See your holds</Link></>}</p>}
    <div className="got-it__buttons">
      <button type="button" className="button button--primary" disabled={busy} onClick={save}>Save hold</button>
      <button type="button" className="button button--secondary" onClick={() => setOpen(false)}>Not yet</button>
    </div>
  </div>;
}

/** Collection's way into Holds: "2 holds waiting for pickup", or just "Holds". */
export function HoldsLink() {
  const { state: auth } = useAuth();
  const [waiting, setWaiting] = useState<number | null>(null);
  const signedIn = auth.status === 'signed-in';
  useEffect(() => {
    if (!signedIn) return;
    const controller = new AbortController();
    fetchHoldCount(controller.signal).then((c) => setWaiting(c.waiting)).catch(() => {});
    return () => controller.abort();
  }, [signedIn]);
  if (!signedIn) return null;
  return <Link className="holds-link" to="/holds">{waiting
    ? `${waiting} ${waiting === 1 ? 'hold' : 'holds'} waiting for pickup`
    : 'Holds'}</Link>;
}
