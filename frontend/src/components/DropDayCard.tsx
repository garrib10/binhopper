import '../styles/drop-day.css';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { daysTo, fetchDropDay, isOn, rememberDropDay, rememberedDropDay } from '../dropDay';

/** On top of Search from six weeks before Record Store Day until it's over (SPEC › Record Store Day rule 1). */
export function DropDayCard() {
  const [day, setDay] = useState(rememberedDropDay);
  useEffect(() => {
    const request = new AbortController();
    fetchDropDay(request.signal).then(({ drop_day }) => {
      if (request.signal.aborted) return;
      setDay(isOn(drop_day) ? drop_day : null); rememberDropDay(drop_day);
    }).catch(() => {});  // Search works without it
    return () => request.abort();
  }, []);
  if (!day) return null;
  const days = daysTo(day.day);
  return <section className="drop-card" aria-labelledby="drop-card-title">
    <div><h2 id="drop-card-title">{day.name} is {days <= 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`}</h2>
      <p>{day.releases ? 'See the releases and the shops taking part near you.' : 'See the shops taking part near you.'}</p></div>
    <Link className="button" to="/record-store-day">Plan your day</Link>
  </section>;
}
