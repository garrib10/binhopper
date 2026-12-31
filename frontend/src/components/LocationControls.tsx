import { useState, type FormEvent } from 'react';
import { isValidZip, type Radius } from '../api';
import { RadiusPicker } from './RadiusPicker';

/** ZIP and radius (mockup: Stores.dc.html). An invalid ZIP shows an error and changes nothing (AC-04). */
export function LocationControls({ zip, radius, onZip, onRadius, zipLabel = 'ZIP code' }: {
  zip: string; radius: Radius; onZip: (zip: string) => void; onRadius: (radius: Radius) => void; zipLabel?: string;
}) {
  const [input, setInput] = useState(zip);
  const [error, setError] = useState<string | null>(null);
  function use() {
    if (!isValidZip(input)) { setError('Enter a 5-digit ZIP code'); return; }
    setError(null);
    onZip(input);
  }
  const submit = (event: FormEvent) => { event.preventDefault(); use(); };
  // A phone's number pad has no Enter key: its ✓, or tapping away, only leaves the field.
  const leave = () => { if (input !== zip) use(); else setError(null); };
  return <div className="controls">
    <form className="zip-field" onSubmit={submit} noValidate>
      <label htmlFor="zip">{zipLabel}</label>
      <input id="zip" inputMode="numeric" autoComplete="postal-code" maxLength={5} value={input}
        aria-invalid={error ? true : undefined} aria-describedby={error ? 'zip-error' : undefined}
        onChange={(e) => setInput(e.target.value)} onBlur={leave} />
      {error && <p id="zip-error" role="alert" className="field-error">{error}</p>}
    </form>
    <RadiusPicker value={radius} onChange={onRadius} />
  </div>;
}
