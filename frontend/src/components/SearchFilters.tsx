import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { fetchCatalog, CONDITIONS, decadeYears, MAX_GENRES, pickedYears, PRICES, TICKS, type Catalog, type Genre } from '../search';
import { usePageData } from '../pageData';

// Shown until the catalog's own list loads (and if it can't): Discogs' main genres.
const STARTERS: Genre[] = ['Rock', 'Jazz', 'Funk / Soul', 'Hip Hop', 'Electronic', 'Folk, World, & Country', 'Reggae', 'Classical',
  'Pop', 'Blues', 'Latin', 'Stage & Screen'].map((name) => ({ name, albums: 0, styles: [] }));
const QUICK_GENRES = 5;
const DECADES = [1950, 1960, 1970, 1980, 1990, 2000, 2010, 2020];

/** Genres and styles that match what's typed, best first, leaving out ones already picked. */
export function suggest(text: string, genres: Genre[], picked: string[], limit = 8) {
  const q = text.trim().toLowerCase();
  if (!q) return [];
  const names = [...new Set(genres.flatMap((g) => [g.name, ...g.styles]))]
    .filter((n) => n.toLowerCase().includes(q) && !picked.some((p) => p.toLowerCase() === n.toLowerCase()));
  return names.sort((a, b) => Number(!a.toLowerCase().startsWith(q)) - Number(!b.toLowerCase().startsWith(q))).slice(0, limit);
}

function Pills({ names, picked, onToggle }: { names: string[]; picked: string[]; onToggle: (name: string) => void }) {
  const full = picked.length >= MAX_GENRES;
  return <div className="filter-pills">{names.map((name) => <button type="button" key={name} aria-pressed={picked.includes(name)}
    disabled={full && !picked.includes(name)} onClick={() => onToggle(name)}>{name}</button>)}</div>;
}

function GenreFilter({ genres, picked, onPick }: { genres: Genre[]; picked: string[]; onPick: (names: string[]) => void }) {
  const [all, setAll] = useState(false);
  const [text, setText] = useState('');
  const toggle = (name: string) => onPick(picked.includes(name) ? picked.filter((p) => p !== name) : [...picked, name]);
  const add = (name: string) => { onPick([...picked, name]); setText(''); };
  const names = genres.map((g) => g.name);
  const matches = picked.length < MAX_GENRES ? suggest(text, genres, picked) : [];
  const quick = names.slice(0, QUICK_GENRES);
  const extra = picked.filter((name) => !(all ? names : quick).includes(name));  // picked styles stay in view
  const styles = [...new Set(genres.filter((g) => picked.includes(g.name)).flatMap((g) => g.styles))].filter((s) => !extra.includes(s));
  return <section role="group" aria-labelledby="filter-genre" className="filter-group"><h2 id="filter-genre">Genre</h2>
    <Pills names={[...extra, ...(all ? names : quick)]} picked={picked} onToggle={toggle} />
    {picked.length >= MAX_GENRES && <p className="muted" role="status">That's the most you can pick: {MAX_GENRES}.</p>}
    <button type="button" className="text-button" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Fewer genres' : 'All genres and styles'}</button>
    {all && <>
      <div className="filter-add"><label htmlFor="genre-add">Add a genre or style</label>
        <input id="genre-add" type="search" autoComplete="off" value={text} placeholder="Punk, Metal, Shoegaze…" aria-describedby="genre-add-count"
          onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && matches[0]) { e.preventDefault(); add(matches[0]); } }} />
        <p id="genre-add-count" className="sr-only" aria-live="polite">{text.trim() ? `${matches.length} ${matches.length === 1 ? 'suggestion' : 'suggestions'}` : ''}</p>
        {matches.length > 0 && <ul className="filter-suggestions" aria-label="Suggestions">{matches.map((name) => <li key={name}><button type="button" aria-label={`Add ${name}`} onClick={() => add(name)}><span aria-hidden="true">+ </span>{name}</button></li>)}</ul>}
        {text.trim() && !matches.length && <p className="muted">No genre or style called “{text.trim()}” in the catalog yet.</p>}
      </div>
      {styles.length > 0 && <div role="group" aria-labelledby="filter-style"><h3 id="filter-style">Styles</h3><Pills names={styles} picked={picked} onToggle={toggle} /></div>}
    </>}
  </section>;
}

function YearFilter({ from, to, firstYear, thisYear, onPick }: {
  from: number | null; to: number | null; firstYear: number; thisYear: number; onPick: (from: number | null, to: number | null) => void;
}) {
  const start = Math.min(firstYear, from ?? thisYear, to ?? thisYear);
  const years = Array.from({ length: thisYear - start + 1 }, (_, i) => thisYear - i);
  const pick = (a: number | null, b: number | null) => a !== null && b !== null && a > b ? onPick(b, a) : onPick(a, b);
  const list = (id: string, label: string, value: number | null, set: (year: number | null) => void) => <div><label htmlFor={id}>{label}</label>
    <select id={id} value={value ?? ''} onChange={(e) => set(e.target.value ? Number(e.target.value) : null)}>
      <option value="">Any</option>{years.map((y) => <option key={y} value={y}>{y}</option>)}</select></div>;
  return <section role="group" aria-labelledby="filter-years" className="filter-group"><h2 id="filter-years">Years</h2>
    <div className="filter-pair">{list('year-from', 'From', from, (y) => pick(y, to))}{list('year-to', 'To', to, (y) => pick(from, y))}</div>
    <div className="filter-pills">{DECADES.map((decade) => {
      const [a, b] = decadeYears(decade, thisYear);
      const on = from === a && to === b;
      return <button type="button" key={decade} aria-pressed={on} onClick={() => on ? onPick(null, null) : onPick(a, b)}>{decade}s</button>;
    })}</div>
  </section>;
}

/** Search's filters (SPEC.md › Search rule 3). `change` gets a function that edits a copy of the URL's search. */
export function SearchFilters({ params, thisYear, change }: {
  params: URLSearchParams; thisYear: number; change: (edit: (next: URLSearchParams) => void) => void;
}) {
  const { data } = usePageData<Catalog | null>('genres', fetchCatalog);
  // The catalog's genres first (most albums, with their styles), then the rest of the starter list,
  // so a small catalog never shrinks the choice to a few buttons.
  const catalog = data?.genres ?? [];
  const genres = [...catalog, ...STARTERS.filter((g) => !catalog.some((c) => c.name === g.name))];
  const [from, to] = pickedYears(params);
  const set = (name: string, value: string | null) => change((next) => { if (value) next.set(name, value); else next.delete(name); });
  return <>
    <GenreFilter genres={genres} picked={params.getAll('genre')} onPick={(names) => change((next) => {
      next.delete('genre'); for (const name of names) next.append('genre', name);
    })} />
    <YearFilter from={from} to={to} firstYear={data?.first_year ?? DECADES[0]} thisYear={thisYear} onPick={(a, b) => change((next) => {
      next.delete('year_from'); next.delete('year_to');
      if (a !== null) next.set('year_from', String(a));
      if (b !== null) next.set('year_to', String(b));
    })} />
    <section role="group" aria-labelledby="filter-only" className="filter-group"><h2 id="filter-only">Show only</h2>
      <div className="filter-ticks">{TICKS.map(([name, label]) => <label key={name}><input type="checkbox" checked={params.has(name)}
        onChange={(e) => set(name, e.target.checked ? 'true' : null)} />{label}</label>)}</div>
      <div className="filter-pair">
        <div><label htmlFor="max-price">Highest price</label><select id="max-price" value={params.get('max_price') ?? ''} onChange={(e) => set('max_price', e.target.value)}>
          <option value="">Any</option>{PRICES.map((p) => <option key={p} value={p}>${p}</option>)}</select></div>
        <div><label htmlFor="min-condition">Used condition</label><select id="min-condition" value={params.get('min_condition') ?? ''} onChange={(e) => set('min_condition', e.target.value)}>
          <option value="">Any</option>{CONDITIONS.map((c) => <option key={c} value={c}>{c} or better</option>)}</select></div>
      </div>
    </section>
  </>;
}

/** On phones the filters open in a sheet from the bottom: a real modal dialog, so focus stays inside,
 *  Escape closes it, and focus goes back to the button that opened it. */
export function FilterSheet({ id, opener, onClose, clear, children, footer }: {
  id: string; opener: RefObject<HTMLElement | null>; onClose: () => void; clear: ReactNode; children: ReactNode; footer: ReactNode;
}) {
  const sheet = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = sheet.current!;
    const back = opener.current;  // not document.activeElement: Safari doesn't focus a tapped button
    if (dialog.showModal) dialog.showModal(); else dialog.setAttribute('open', '');
    return () => { if (dialog.open && dialog.close) dialog.close(); back?.focus(); };
  }, [opener]);
  // A tap on the dimmed page lands on the dialog itself, not on anything in it.
  return <dialog ref={sheet} id={id} className="filter-sheet" aria-labelledby="filter-sheet-title"
    onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => { if (e.target === sheet.current) onClose(); }}>
    <div className="filter-sheet__body">
      <header className="filter-sheet__header"><h1 id="filter-sheet-title" className="display">Filters</h1>{clear}
        <button type="button" className="text-button" onClick={onClose}>Hide</button></header>
      <div className="filter-sheet__groups">{children}</div>
      <footer className="filter-sheet__footer">{footer}</footer>
    </div>
  </dialog>;
}
