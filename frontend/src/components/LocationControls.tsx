import { useState, type FormEvent } from 'react';
import { isValidZip, type Radius } from '../api';
import { RadiusPicker } from './RadiusPicker';

/** ZIP and radius (mockup: Stores.dc.html). An invalid ZIP shows an error and changes nothing (AC-04). */
export function LocationControls({ zip, radius, onZip, onRadius, zipLabel = 'ZIP code' }: {
  zip: string; radius: Radius; onZip: (zip: string) => void; onRadius: (radius: Radius) => void; zipLabel?: string;
}) {
  const [input, setInput] = useState(zip);
  const [error, setError] = useState<string | null>(null);
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!isValidZip(input)) { setError('Enter a 5-digit ZIP code'); return; }
    setError(null);
    onZip(input);
  }
  return <div className="controls">
    <form className="zip-field" onSubmit={submit} noValidate>
      <label htmlFor="zip">{zipLabel}</label>
      <input id="zip" inputMode="numeric" autoComplete="postal-code" maxLength={5} value={input}
        aria-invalid={error ? true : undefined} aria-describedby={error ? 'zip-error' : undefined}
        onChange={(e) => setInput(e.target.value)} />
      {error && <p id="zip-error" role="alert" className="field-error">{error}</p>}
    </form>
    <RadiusPicker value={radius} onChange={onRadius} />
  </div>;
}
