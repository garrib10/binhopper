import { startTransition, useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useNavigationType, useParams } from 'react-router-dom';
import { ApiError, isValidZip, RADII, type Radius } from '../api';
import {
  deleteAccount, fetchSettings, saveSettings,
  type AccountSettings, type SettingsChange, type Visibility,
} from '../account';
import { useAuth } from '../AuthContext';
import { Avatar } from '../components/Avatar';
import { FormMessage } from '../components/AuthForm';
import { YouThemeSwitch } from '../components/ThemeSwitch';
import { FlashNotice } from '../components/FlashNotice';
import { PhotoEditor } from '../components/PhotoEditor';
import { photoProblem, removePhoto } from '../photo';
import { saveLocation } from '../location';
import type { ThemePreference } from '../theme';
import { useTheme } from '../ThemeContext';
import { PagePlaceholder } from '../components/PagePlaceholder';
import { peek, prefetch, share } from '../pageData';

const SECTIONS = [['profile', 'Profile'], ['settings', 'Settings'], ['notifications', 'Notifications'], ['privacy', 'Privacy'], ['account', 'Account']] as const;
type SectionKey = (typeof SECTIONS)[number][0];
const LOOKS: [ThemePreference, string][] = [['light', 'Light'], ['dark', 'Dark'], ['system', 'Match system']];
const AREAS = [['privacy_profile', 'My profile'], ['privacy_collection', 'My collection'], ['privacy_wishlist', 'My wishlist']] as const;
const WHO: [Visibility, string][] = [['public', 'Everyone'], ['private', 'Only me']];

/** You: every setting on one page, with links that jump to each section (#308; SPEC.md › Account
 *  settings; mockups in design/mockups/you/). Each section keeps its own address, /you/privacy. */
export function YouPage() {
  const { tab: param } = useParams();
  const { state: auth, setAccount } = useAuth();
  const target = SECTIONS.find(([key]) => key === param)?.[0];
  // Usually fetched already (the header's You link loads it early), so the page draws at once.
  const [settings, setSettings] = useState<AccountSettings | null>(() => peek<AccountSettings>('settings') ?? null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    prefetch('settings', () => fetchSettings()).then((fresh) => { if (active) setSettings(fresh); })
      .catch(() => { if (active && peek('settings') === undefined) setError("Can't reach Binhopper right now."); });
    return () => { active = false; };
  }, [attempt]);

  const current = useSections(target, settings !== null);

  if (!settings) return <main id="content" className="page shell-page"><h1 className="display">You</h1>
    {error ? <><p role="alert">{error}</p><button type="button" className="button" onClick={() => setAttempt((n) => n + 1)}>Try again</button></>
      : <PagePlaceholder label="Loading your settings…" />}</main>;
  const save = async (change: SettingsChange) => {
    const updated = await saveSettings(change);
    setSettings(updated);
    share('settings', updated);
    return updated;
  };
  // A new or removed photo shows here and in the header at once (#145).
  const setPhoto = (photo: number | null) => {
    const updated = { ...settings, photo };
    setSettings(updated);
    share('settings', updated);
    if (auth.status === 'signed-in') setAccount({ ...auth.account, photo });
  };
  return <main id="content" className="you-page">
    <aside className="you-nav">
      <div className="you-identity">
        <Avatar username={settings.username} photo={settings.photo} />
        <div><h1 className="display">You</h1><p className="muted">{settings.username}</p></div>
        <YouThemeSwitch />
      </div>
      <nav aria-label="On this page" className="you-jumps">
        {SECTIONS.map(([key, label]) => <Link key={key} to={`/you/${key}`} replace state={{ jump: true }}
          aria-current={current === key ? 'location' : undefined}>{label}</Link>)}
      </nav>
    </aside>
    <div className="you-sections">
      <ProfileSection settings={settings} save={save} setPhoto={setPhoto} />
      <SettingsSection settings={settings} save={save} />
      <NotificationsSection settings={settings} save={save} />
      <PrivacySection settings={settings} save={save} />
      <AccountSection settings={settings} />
    </div>
  </main>;
}

const heading = (key: SectionKey) => document.getElementById(`you-${key}`);

/** Goes to the section in the address, and says which one you're looking at. */
function useSections(target: SectionKey | undefined, ready: boolean): SectionKey {
  const location = useLocation();
  const how = useNavigationType();
  const [current, setCurrent] = useState<SectionKey>(target ?? 'profile');
  const jumpedTo = useRef<number | null>(null);  // where the last jump left the page
  const jump = useCallback((key: SectionKey, focus: boolean) => {
    const title = heading(key);
    if (!title) return;
    title.closest('section')?.scrollIntoView?.();
    if (focus) title.focus({ preventScroll: true });  // the keyboard and screen readers go on from there
    jumpedTo.current = window.scrollY;
    setCurrent(key);
  }, []);
  useEffect(() => {
    // Back and reload keep the browser's own place on the page (SPEC › Navigation rule 5).
    if (!ready || !target || (how === 'POP' && window.scrollY > 0)) return;
    jump(target, Boolean((location.state as { jump?: boolean } | null)?.jump) && how !== 'POP');
    // location.key: choosing the same section again goes back to it.
  }, [ready, target, how, location.key, location.state, jump]);
  useEffect(() => {
    if (!ready) return;
    const look = () => {
      if (jumpedTo.current !== null && Math.abs(window.scrollY - jumpedTo.current) < 2) return;  // the jump itself
      jumpedTo.current = null;
      const line = window.innerHeight / 3;
      const atEnd = window.scrollY > 0 && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      const passed = SECTIONS.filter(([key]) => (heading(key)?.getBoundingClientRect().top ?? Infinity) <= line);
      setCurrent(atEnd ? 'account' : passed.at(-1)?.[0] ?? 'profile');
    };
    window.addEventListener('scroll', look, { passive: true });
    return () => window.removeEventListener('scroll', look);
  }, [ready]);
  return current;
}

type Save = (change: SettingsChange) => Promise<AccountSettings>;

/** Saves a change right away and says so, or says why it couldn't. */
function useSaver(save: Save) {
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string; form: boolean; nth: number } | null>(null);
  const nth = useRef(0);  // a new message starts its own time, even with the same words
  const run = async (change: SettingsChange, done = 'Saved', form = false) => {
    const say = (tone: 'ok' | 'error', text: string) => setMessage({ tone, text, form, nth: ++nth.current });
    try { await save(change); say('ok', done); return true; } catch (err) {
      say('error', err instanceof ApiError && err.status < 500 ? err.message : "Couldn't save. Try again.");
      return false;
    }
  };
  // SPEC › Messages: a one-tap change's message is timed; a typed form's error stays until it's edited.
  const view = message && (message.tone === 'error' && message.form ? <FormMessage tone="error">{message.text}</FormMessage>
    : <FlashNotice key={message.nth} tone={message.tone}>{message.text}</FlashNotice>);
  const edited = () => setMessage((m) => (m?.tone === 'error' ? null : m));
  return [run, view, edited] as const;
}

function Section({ name, children }: { name: SectionKey; children: ReactNode }) {
  const id = `you-${name}`;
  return <section className="you-section" aria-labelledby={id}>
    <h2 id={id} tabIndex={-1} className="section-title">{SECTIONS.find(([key]) => key === name)![1]}</h2>{children}</section>;
}

/** A labelled group of choices inside a section. */
function Field({ label, children }: { label: string; children: (labelId: string) => ReactNode }) {
  const id = useId();
  return <div className="you-field"><h3 id={id} className="you-field__label">{label}</h3>{children(id)}</div>;
}

/** Upload, change or remove the profile photo (SPEC.md › Account settings rule 3; AC-35 to AC-38). */
function ProfilePhoto({ settings, setPhoto }: { settings: AccountSettings; setPhoto: (photo: number | null) => void }) {
  const [file, setFile] = useState<File | null>(null);
  // `form`: the chosen file was refused, which stays until another is chosen (SPEC › Messages).
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string; form?: boolean } | null>(null);
  const [removing, setRemoving] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const chooseRef = useRef<HTMLButtonElement>(null);
  const has = (settings.photo ?? null) !== null;
  // Back to the photo button once the crop panel has closed (it's disabled while that's open).
  const [returnFocus, setReturnFocus] = useState(0);
  useEffect(() => { if (returnFocus) chooseRef.current?.focus(); }, [returnFocus]);
  const refocus = () => setReturnFocus((n) => n + 1);
  function chosen(picked: File | undefined) {
    if (input.current) input.current.value = '';  // choosing the same file again still counts
    if (!picked) return;
    const problem = photoProblem(picked);
    setMessage(problem ? { tone: 'error', text: problem, form: true } : null);
    setFile(problem ? null : picked);
  }
  async function remove() {
    setRemoving(true); setMessage(null);
    try { await removePhoto(); setPhoto(null); setMessage({ tone: 'ok', text: 'Photo removed. Your initials show instead.' }); }
    catch { setMessage({ tone: 'error', text: "Couldn't remove your photo. Try again." }); }
    setRemoving(false);
    refocus();
  }
  return <>
    <div className="you-photo">
      <Avatar className="avatar--large" username={settings.username} photo={settings.photo} />
      <div className="you-photo__text">
        <div className="you-photo__buttons">
          <button ref={chooseRef} type="button" className="button button--secondary" disabled={file !== null}
            onClick={() => input.current?.click()}>{has ? 'Change photo' : 'Upload photo'}</button>
          {has && !file && <button type="button" className="button button--secondary" disabled={removing} onClick={remove}>Remove photo</button>}
        </div>
        <p className="muted">JPEG, PNG or WebP, up to 10 MB. Only you can see it.</p>
      </div>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden aria-label="Choose a photo"
        onChange={(e) => chosen(e.target.files?.[0])} />
    </div>
    {file && <PhotoEditor key={`${file.name}:${file.lastModified}:${file.size}`} file={file}
      onCancel={() => { setFile(null); refocus(); }}
      onSaved={(version) => {
        setFile(null);
        setPhoto(version);
        setMessage({ tone: 'ok', text: 'Photo saved' });
        refocus();
      }} />}
    {message && (message.form ? <FormMessage tone="error">{message.text}</FormMessage>
      : <FlashNotice key={message.text} tone={message.tone} onClose={() => setMessage(null)}>{message.text}</FlashNotice>)}
  </>;
}

function ProfileSection({ settings, save, setPhoto }: { settings: AccountSettings; save: Save; setPhoto: (photo: number | null) => void }) {
  const [username, setUsername] = useState(settings.username);
  const [run, message, edited] = useSaver(save);
  const [genreRun, genreMessage] = useSaver(save);
  const usernameId = useId();
  const toggle = (genre: string) => {
    const has = settings.favorite_genres.includes(genre);
    genreRun({ favorite_genres: has ? settings.favorite_genres.filter((g) => g !== genre) : [...settings.favorite_genres, genre] });
  };
  return <Section name="profile">
    <div className="you-pair">
      <div className="you-stack"><ProfilePhoto settings={settings} setPhoto={setPhoto} /></div>
      <div className="you-stack">
        <form className="you-inline-form" onSubmit={(e: FormEvent) => { e.preventDefault(); run({ username }, 'Username saved', true); }}>
          <label htmlFor={usernameId}>Username</label>
          <input id={usernameId} value={username} autoComplete="username" maxLength={30}
            aria-describedby={`${usernameId}-hint`} onChange={(e) => { setUsername(e.target.value); edited(); }} />
          <button type="submit" className="button button--secondary" aria-label="Save username">Save</button>
          <p id={`${usernameId}-hint`} className="text-field__hint">3–30 lowercase letters, numbers, _ or -</p>
        </form>
        {message}
      </div>
    </div>
    <Field label="Favorite genres">{(labelId) => <>
      <div className="genre-pills" role="group" aria-labelledby={labelId}>{settings.genres.map((g) =>
        <button key={g} type="button" className="pill" aria-pressed={settings.favorite_genres.includes(g)} onClick={() => toggle(g)}>{g}</button>)}</div>
      {genreMessage}</>}</Field>
    <div className="you-row"><span><strong>Discogs</strong><span className="muted">Import your collection and wantlist</span></span>
      <Link className="button button--secondary" to="/import" aria-label="Connect Discogs">Connect</Link></div>
  </Section>;
}

function SettingsSection({ settings, save }: { settings: AccountSettings; save: Save }) {
  const { theme, setTheme } = useTheme();
  const [zip, setZip] = useState(settings.home_zip ?? '');
  const [zipError, setZipError] = useState<string | null>(null);
  const [run, message, edited] = useSaver(save);
  const [radiusRun, radiusMessage] = useSaver(save);
  const [locationRun, locationMessage] = useSaver(save);
  const [lookRun, lookMessage] = useSaver(save);
  const zipId = useId();
  const radius = settings.default_radius_mi as Radius;
  const remember = (z: string | null, r: Radius) => { if (z) saveLocation(z, r); };  // search, nearby and wishlist use it
  return <Section name="settings">
    <div className="you-pair">
      <div className="you-stack">
        <form className="you-inline-form" noValidate onSubmit={async (e: FormEvent) => {
          e.preventDefault();
          if (!isValidZip(zip)) { setZipError('Enter a 5-digit ZIP code'); return; }
          setZipError(null);
          if (await run({ home_zip: zip }, 'Home ZIP saved', true)) remember(zip, radius);
        }}>
          <label htmlFor={zipId}>Home ZIP</label>
          <input id={zipId} inputMode="numeric" autoComplete="postal-code" maxLength={5} value={zip}
            aria-invalid={zipError ? true : undefined} aria-describedby={zipError ? `${zipId}-error` : undefined}
            onChange={(e) => { setZip(e.target.value); setZipError(null); edited(); }} />
          <button type="submit" className="button button--secondary" aria-label="Save ZIP">Save</button>
          {zipError && <p id={`${zipId}-error`} role="alert" className="field-error">{zipError}</p>}
        </form>
        {message}
      </div>
      <Field label="Default radius">{(labelId) => <>
        <div className="segmented" role="group" aria-labelledby={labelId}>{RADII.map((r) =>
          <button key={r} type="button" className="segmented__option" aria-pressed={radius === r}
            onClick={async () => { if (await radiusRun({ default_radius_mi: r }, 'Radius saved')) remember(settings.home_zip, r); }}>{r} mi</button>)}</div>
        {radiusMessage}</>}</Field>
    </div>
    <div className="you-stack">
      <label className="you-toggle"><span><strong>Use current location</strong>
        <span className="muted">Only while the app is open. Off means we use your home ZIP.</span></span>
        <input type="checkbox" checked={settings.use_current_location}
          onChange={(e) => locationRun({ use_current_location: e.target.checked })} /></label>
      {locationMessage}
    </div>
    <Field label="Appearance">{(labelId) => <>
      <div className="segmented you-choice" role="group" aria-labelledby={labelId}>{LOOKS.map(([key, label]) =>
        <button key={key} type="button" className="segmented__option" aria-pressed={theme === key}
          onClick={() => { setTheme(key); lookRun({ theme: key }, 'Appearance saved'); }}>{label}</button>)}</div>
      {lookMessage}</>}</Field>
  </Section>;
}

const FREQUENCIES = [['instant', 'Instantly', 'Best for in-demand records'], ['digest', 'Daily digest', 'One summary each evening'],
  ['weekly', 'Weekly', 'Sunday roundup']] as const;
const KINDS = [['notify_stock', 'Wishlist in stock', 'Within your alert distance'], ['notify_price', 'Price drops', 'Below your alert price'],
  ['notify_stores', 'Followed shops', 'New arrivals'], ['notify_holds', 'Holds', 'The day before a hold ends, and when it has']] as const;

/** Alerts and notifications rule 4 (mockup NotifySettings.dc.html). In-app only for now. */
function NotificationsSection({ settings, save }: { settings: AccountSettings; save: Save }) {
  const [run, message] = useSaver(save);
  const [kindRun, kindMessage] = useSaver(save);
  const note = FREQUENCIES.find(([key]) => key === settings.notify_frequency)?.[2];
  return <Section name="notifications">
    <Field label="How often">{(labelId) => <>
      <div className="segmented you-choice" role="group" aria-labelledby={labelId}>{FREQUENCIES.map(([key, label]) =>
        <button key={key} type="button" className="segmented__option" aria-pressed={settings.notify_frequency === key}
          onClick={() => run({ notify_frequency: key }, `Notifications: ${label}`)}>{label}</button>)}</div>
      <p className="muted">{note && `${note}. `}Notifications show in your inbox in the app.</p>
      {message}</>}</Field>
    <div className="you-stack">
      <div className="you-pair you-pair--rows" role="group" aria-label="Notify me about">
        {KINDS.map(([field, label, about]) => <label key={field} className="you-toggle"><span><strong>{label}</strong>
          <span className="muted">{about}</span></span>
          <input type="checkbox" checked={settings[field]} onChange={(e) => kindRun({ [field]: e.target.checked }, `${label}: ${e.target.checked ? 'on' : 'off'}`)} /></label>)}
      </div>
      {kindMessage}
    </div>
  </Section>;
}

function PrivacySection({ settings, save }: { settings: AccountSettings; save: Save }) {
  const [run, message] = useSaver(save);
  return <Section name="privacy">
    <div className="you-pair">
      <div className="you-stack">
        <div>{AREAS.map(([field, label]) => <div key={field} className="you-row">
          <strong id={`${field}-label`}>{label}</strong>
          <div className="segmented" role="group" aria-labelledby={`${field}-label`}>{WHO.map(([value, name]) =>
            <button key={value} type="button" className="segmented__option" aria-pressed={settings[field] === value}
              onClick={() => run({ [field]: value }, `${label}: ${name}`)}>{name}</button>)}</div></div>)}</div>
        {message}
      </div>
      <div className="you-stack">
        <p className="muted">Everything starts private. Share when you're ready. Your exact location, what you paid and your collection's value are never shown to anyone.</p>
        <div>
          <a className="you-row you-row--link" href="/api/me/export" download><span><strong>Export my collection</strong><span className="muted">CSV file</span></span></a>
          <a className="you-row you-row--link" href="/api/me/data" download><span><strong>Download all my data</strong><span className="muted">Everything we store about you (JSON)</span></span></a>
        </div>
      </div>
    </div>
  </Section>;
}

function AccountSection({ settings }: { settings: AccountSettings }) {
  const { signOut, setAccount } = useAuth();
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  // Shows under the button it's about, and only the latest one (#299).
  const [failed, setFailed] = useState<{ what: 'sign-out' | 'delete'; nth: number } | null>(null);
  const nth = useRef(0);
  const fail = (what: 'sign-out' | 'delete') => setFailed({ what, nth: ++nth.current });
  const problem = (what: 'sign-out' | 'delete', text: string) => failed?.what === what
    && <FlashNotice key={failed.nth} tone="error" onClose={() => setFailed(null)}>{text}</FlashNotice>;
  const [busy, setBusy] = useState(false);
  async function leave() {
    if (busy) return;
    setBusy(true); setFailed(null);
    try {
      await signOut(() => navigate('/search'));
    } catch { fail('sign-out'); setBusy(false); }
  }
  async function remove() {
    if (busy) return;
    setBusy(true); setFailed(null);
    try {
      await deleteAccount();
      // Same transition as the navigation, so this signed-in page doesn't bounce to Sign in.
      navigate('/search', { replace: true });
      startTransition(() => setAccount(null));
    } catch { fail('delete'); setBusy(false); }
  }
  const methods = settings.sign_in_methods.map((m) => (m === 'google' ? 'Google' : 'Email and password')).join(' · ') || '—';
  return <Section name="account">
    <div className="you-pair">
      <div className="you-stack">
        <div>
          <dl className="you-facts">
            <div><dt>Email</dt><dd>{settings.email}</dd></div>
            <div><dt>Sign-in method</dt><dd>{methods}</dd></div>
          </dl>
          <Link className="you-row you-row--link" to="/forgot-password"><span><strong>Password</strong>
            <span className="muted">{settings.sign_in_methods.includes('password') ? 'Reset it by email' : 'You sign in with Google'}</span></span></Link>
        </div>
        <button type="button" className="button button--secondary you-sign-out" aria-disabled={busy} onClick={leave}>Sign out</button>
        {problem('sign-out', "Couldn't sign out. Try again.")}
      </div>
      <div>
        <Link className="you-row you-row--link" to="/privacy"><span><strong>Privacy Policy</strong>
          <span className="muted">What we store, who helps run the app, your rights</span></span></Link>
        <Link className="you-row you-row--link" to="/terms"><span><strong>Terms of Use</strong>
          <span className="muted">The rules for using Binhopper</span></span></Link>
      </div>
    </div>
    {!confirming ? <div className="you-delete">
      <span><strong>Delete account</strong><span className="muted">Permanently remove your account and everything in it.</span></span>
      <button type="button" className="button button--danger-outline" onClick={() => { setFailed(null); setConfirming(true); }}>Delete account…</button>
    </div> : <div role="alertdialog" aria-labelledby="delete-heading" aria-describedby="delete-text" className="danger-zone">
      <h3 id="delete-heading">Delete your account?</h3>
      <p id="delete-text">This permanently removes your collection, wishlist and settings. Export your collection first if you want to keep it.</p>
      <div className="danger-zone__buttons">
        <Link className="button button--secondary" to="/you/privacy" replace state={{ jump: true }}>Export collection first</Link>
        <button type="button" className="button button--secondary" autoFocus onClick={() => { setFailed(null); setConfirming(false); }}>Keep account</button>
        <button type="button" className="button button--danger" aria-disabled={busy} onClick={remove}>Delete forever</button>
      </div>
      {problem('delete', "Couldn't delete your account. Try again.")}
    </div>}
  </Section>;
}
