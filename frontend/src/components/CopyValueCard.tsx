import { useEffect, useState } from 'react';
import { fetchCopyValue, type CopyDetail, type CopyValue } from '../collection';

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

/** Discogs' prices may not be shown more than six hours old, so a page left open asks again before that. */
const ASK_AGAIN = 5 * 60 * 60 * 1000;

/** What this copy might sell for (SPEC › Collection rule 5; #55, mockup Owned.dc.html). For the copy
 *  as it's saved, not for changes still in the form below. */
export function CopyValueCard({ copy }: { copy: CopyDetail }) {
  const [value, setValue] = useState<CopyValue | 'failed' | null>(null);
  const [attempt, setAttempt] = useState(0);
  const { id, media_grade: grade, price_paid: paid } = copy;
  const pressing = copy.pressing.id;

  useEffect(() => {
    setValue(null);
    if (!grade) return;
    const request = new AbortController();
    fetchCopyValue(id, request.signal).then((fresh) => { if (!request.signal.aborted) setValue(fresh); })
      .catch(() => { if (!request.signal.aborted) setValue('failed'); });
    const later = setTimeout(() => setAttempt((n) => n + 1), ASK_AGAIN);
    return () => { request.abort(); clearTimeout(later); };
  }, [id, grade, pressing, attempt]);

  if (value !== 'failed' && value?.status === 'off') return null;
  return <section className="copy-value" aria-labelledby="copy-value-title">
    <h2 id="copy-value-title">Estimated value</h2>
    <div role="status">{!grade || (value !== 'failed' && value?.status === 'no_condition') ? <p>Add the media condition below and save to see an estimate.</p>
      : value === null ? <p>Checking Discogs…</p>
        : value === 'failed' || value.status === 'unavailable' || (value.status === 'ok' && value.amount === null) ? <p>Couldn't get an estimate right now.</p>
          : value.status === 'none' ? <p>Discogs has no estimate for this pressing in {grade}.</p>
            : <><p className="copy-value__amount">{money.format(value.amount!)}</p>
              <p>Suggested price for the {value.pressing_note} in {value.media_grade}.{paid !== null && ` You paid ${money.format(paid)}.`} Only you can see this.</p></>}</div>
    {value !== null && (value === 'failed' || value.status === 'unavailable') &&
      <button type="button" onClick={() => setAttempt((n) => n + 1)}>Try again</button>}
    {value !== null && value !== 'failed' && value.status === 'ok' && value.discogs_url &&
      <a href={value.discogs_url} target="_blank" rel="noopener noreferrer">Data provided by Discogs.</a>}
  </section>;
}
