import { startTransition, useEffect, useLayoutEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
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

// Notifications (desktop's fifth tab) arrives with alerts in v1.1.
const TABS = [['profile', 'Profile'], ['settings', 'Settings'], ['notifications', 'Notifications'], ['privacy', 'Privacy'], ['account', 'Account']] as const;
type Tab = (typeof TABS)[number][0];
const LOOKS: [ThemePreference, string][] = [['light', 'Light'], ['dark', 'Dark'], ['system', 'Match system']];
const AREAS = [['privacy_profile', 'My profile'], ['privacy_collection', 'My collection'], ['privacy_wishlist', 'My wishlist']] as const;
const WHO: [Visibility, string][] = [['public', 'Everyone'], ['private', 'Only me']];

/** You: account and settings (SPEC.md › Account settings; mockups You.dc.html, DesktopYou.dc.html). */
export function YouPage() {
  const { tab: param } = useParams();
  const navigate = useNavigate();
  const { state: auth, setAccount } = useAuth();
  const tab: Tab = TABS.some(([key]) => key === param) ? (param as Tab) : 'profile';
  // Usually fetched already (the header's You link loads it early), so the page draws at once.
  const [settings, setSettings] = useState<AccountSettings | null>(() => peek<AccountSettings>('settings') ?? null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const tabRefs = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({});
  useEffect(() => {
    let active = true;
    prefetch('settings', () => fetchSettings()).then((fresh) => { if (active) setSettings(fresh); })
      .catch(() => { if (active && peek('settings') === undefined) setError("Can't reach Binhopper right now."); });
    return () => { active = false; };
  }, [attempt]);

  // On a phone the tabs are wider than the screen: bring the current one into view (#238).
  const loaded = settings !== null;
  useLayoutEffect(() => {
    const button = tabRefs.current[tab];
    const row = button?.parentElement;
    if (!button || !row) return;
    const [b, r] = [button.getBoundingClientRect(), row.getBoundingClientRect()];
    row.scrollLeft += b.left + b.width / 2 - (r.left + r.width / 2);
  }, [tab, loaded]);

  const go = (next: Tab) => navigate(`/you/${next}`, { replace: true });
  function arrows(event: KeyboardEvent) {  // WAI-ARIA tabs: arrows move between tabs
    const keys: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
    if (!(event.key in keys)) return;
    event.preventDefault();
    const index = (TABS.findIndex(([key]) => key === tab) + keys[event.key] + TABS.length) % TABS.length;
    go(TABS[index][0]);
    tabRefs.current[TABS[index][0]]?.focus();
  }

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
      <div role="tablist" aria-label="Settings sections" className="you-tabs" onKeyDown={arrows}>
        {TABS.map(([key, label]) => <button key={key} ref={(el) => { tabRefs.current[key] = el; }} type="button" role="tab"
          id={`tab-${key}`} aria-selected={tab === key} aria-controls={`panel-${key}`} tabIndex={tab === key ? 0 : -1}
          className="you-tab" onClick={() => go(key)}>{label}</button>)}
      </div>
    </aside>
    <section role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="you-panel">
      {tab === 'profile' && <ProfileTab settings={settings} save={save} setPhoto={setPhoto} />}
      {tab === 'settings' && <SettingsTab settings={settings} save={save} />}
      {tab === 'notifications' && <NotificationsTab settings={settings} save={save} />}
      {tab === 'privacy' && <PrivacyTab settings={settings} save={save} />}
      {tab === 'account' && <AccountTab settings={settings} onExportFirst={() => go('privacy')} />}
    </section>
  </main>;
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

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return <section className="you-section" aria-labelledby={id}><h2 id={id} className="section-title">{title}</h2>{children}</section>;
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

function ProfileTab({ settings, save, setPhoto }: { settings: AccountSettings; save: Save; setPhoto: (photo: number | null) => void }) {
  const [username, setUsername] = useState(settings.username);
  const [run, message, edited] = useSaver(save);
  const [genreRun, genreMessage] = useSaver(save);
  const usernameId = useId();
  const toggle = (genre: string) => {
    const has = settings.favorite_genres.includes(genre);
    genreRun({ favorite_genres: has ? settings.favorite_genres.filter((g) => g !== genre) : [...settings.favorite_genres, genre] });
  };
  return <>
    <Section title="Profile">
      <ProfilePhoto settings={settings} setPhoto={setPhoto} />
      <form className="you-inline-form" onSubmit={(e: FormEvent) => { e.preventDefault(); run({ username }, 'Username saved', true); }}>
        <div className="text-field"><label htmlFor={usernameId}>Username</label>
          <input id={usernameId} value={username} autoComplete="username" maxLength={30}
            aria-describedby={`${usernameId}-hint`} onChange={(e) => { setUsername(e.target.value); edited(); }} />
          <p id={`${usernameId}-hint`} className="text-field__hint">3–30 lowercase letters, numbers, _ or -</p></div>
        <button type="submit" className="button button--secondary">Save username</button>
      </form>
      {message}
    </Section>
    <Section title="Favorite genres">
      <div className="genre-pills" role="group" aria-label="Favorite genres">{settings.genres.map((g) =>
        <button key={g} type="button" className="pill" aria-pressed={settings.favorite_genres.includes(g)} onClick={() => toggle(g)}>{g}</button>)}</div>
      {genreMessage}
    </Section>
    <Section title="Connected accounts">
      <div className="you-row"><span><strong>Discogs</strong><span className="muted">Import your collection and wantlist</span></span>
        <Link className="button button--secondary" to="/import">Connect</Link></div>
    </Section>
  </>;
}

function SettingsTab({ settings, save }: { settings: AccountSettings; save: Save }) {
  const { theme, setTheme } = useTheme();
  const [zip, setZip] = useState(settings.home_zip ?? '');
  const [zipError, setZipError] = useState<string | null>(null);
  const [run, message, edited] = useSaver(save);
  const zipId = useId();
  const radius = settings.default_radius_mi as Radius;
  const remember = (z: string | null, r: Radius) => { if (z) saveLocation(z, r); };  // search, nearby and wishlist use it
  return <>
    <Section title="Location">
      <form className="you-inline-form" noValidate onSubmit={async (e: FormEvent) => {
        e.preventDefault();
        if (!isValidZip(zip)) { setZipError('Enter a 5-digit ZIP code'); return; }
        setZipError(null);
        if (await run({ home_zip: zip }, 'Home ZIP saved', true)) remember(zip, radius);
      }}>
        <div className="text-field"><label htmlFor={zipId}>Home ZIP</label>
          <input id={zipId} inputMode="numeric" autoComplete="postal-code" maxLength={5} value={zip}
            aria-invalid={zipError ? true : undefined} aria-describedby={zipError ? `${zipId}-error` : undefined}
            onChange={(e) => { setZip(e.target.value); setZipError(null); edited(); }} />
          {zipError && <p id={`${zipId}-error`} role="alert" className="field-error">{zipError}</p>}</div>
        <button type="submit" className="button button--secondary">Save ZIP</button>
      </form>
      <div className="you-field"><span id="radius-label" className="you-field__label">Default radius</span>
        <div className="segmented" role="group" aria-labelledby="radius-label">{RADII.map((r) =>
          <button key={r} type="button" className="segmented__option" aria-pressed={radius === r}
            onClick={async () => { if (await run({ default_radius_mi: r }, 'Radius saved')) remember(settings.home_zip, r); }}>{r} mi</button>)}</div></div>
      <label className="you-toggle"><span><strong>Use current location</strong>
        <span className="muted">Only while the app is open. Off means we use your home ZIP.</span></span>
        <input type="checkbox" checked={settings.use_current_location}
          onChange={(e) => run({ use_current_location: e.target.checked })} /></label>
      {message}
    </Section>
    <Section title="Appearance">
      <div className="segmented" role="group" aria-label="Appearance">{LOOKS.map(([key, label]) =>
        <button key={key} type="button" className="segmented__option" aria-pressed={theme === key}
          onClick={() => { setTheme(key); run({ theme: key }, 'Appearance saved'); }}>{label}</button>)}</div>
    </Section>
  </>;
}

const FREQUENCIES = [['instant', 'Instantly', 'Best for in-demand records'], ['digest', 'Daily digest', 'One summary each evening'],
  ['weekly', 'Weekly', 'Sunday roundup']] as const;
const KINDS = [['notify_stock', 'Wishlist in stock', 'Within your alert distance'], ['notify_price', 'Price drops', 'Below your alert price'],
  ['notify_stores', 'Followed shops', 'New arrivals'], ['notify_holds', 'Holds', 'The day before a hold ends, and when it has']] as const;

/** Alerts and notifications rule 4 (mockup NotifySettings.dc.html). In-app only for now. */
function NotificationsTab({ settings, save }: { settings: AccountSettings; save: Save }) {
  const [run, message] = useSaver(save);
  return <>
    <Section title="How often">
      <div className="you-choices" role="group" aria-label="How often">{FREQUENCIES.map(([key, label, note]) =>
        <button key={key} type="button" className="pressing-choice" aria-pressed={settings.notify_frequency === key}
          onClick={() => run({ notify_frequency: key }, `Notifications: ${label}`)}>
          <span className="pressing-choice__dot" aria-hidden="true" />
          <span><strong>{label}</strong><span className="muted">{note}</span></span></button>)}</div>
    </Section>
    <Section title="Notify me about">
      {KINDS.map(([field, label, note]) => <label key={field} className="you-toggle"><span><strong>{label}</strong>
        <span className="muted">{note}</span></span>
        <input type="checkbox" checked={settings[field]} onChange={(e) => run({ [field]: e.target.checked }, `${label}: ${e.target.checked ? 'on' : 'off'}`)} /></label>)}
      <p className="muted">Notifications show in your inbox in the app.</p>
      {message}
    </Section>
  </>;
}

function PrivacyTab({ settings, save }: { settings: AccountSettings; save: Save }) {
  const [run, message] = useSaver(save);
  return <>
    <Section title="Who can see">
      {AREAS.map(([field, label]) => <div key={field} className="you-field">
        <span id={`${field}-label`} className="you-field__label">{label}</span>
        <div className="segmented" role="group" aria-labelledby={`${field}-label`}>{WHO.map(([value, name]) =>
          <button key={value} type="button" className="segmented__option" aria-pressed={settings[field] === value}
            onClick={() => run({ [field]: value }, `${label}: ${name}`)}>{name}</button>)}</div></div>)}
      <p className="muted">Everything starts private. Share when you're ready. Your exact location, what you paid and your collection's value are never shown to anyone.</p>
      {message}
    </Section>
    <Section title="Your data">
      <a className="you-row you-row--link" href="/api/me/export" download><span><strong>Export my collection</strong><span className="muted">CSV file</span></span></a>
      <a className="you-row you-row--link" href="/api/me/data" download><span><strong>Download all my data</strong><span className="muted">Everything we store about you (JSON)</span></span></a>
    </Section>
  </>;
}

function AccountTab({ settings, onExportFirst }: { settings: AccountSettings; onExportFirst: () => void }) {
  const { signOut, setAccount } = useAuth();
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  async function leave() {
    if (leaving) return;
    setLeaving(true);
    setError(null);
    try {
      await signOut(() => navigate('/search'));
    } catch {
      setError("Couldn't sign out. Try again.");
      setLeaving(false);
    }
  }
  const methods = settings.sign_in_methods.map((m) => (m === 'google' ? 'Google' : 'Email and password')).join(' · ') || '—';
  return <>
    <Section title="Sign-in">
      <dl className="you-facts">
        <div><dt>Email</dt><dd>{settings.email}</dd></div>
        <div><dt>Sign-in method</dt><dd>{methods}</dd></div>
      </dl>
      <Link className="you-row you-row--link" to="/forgot-password"><span><strong>Password</strong>
        <span className="muted">{settings.sign_in_methods.includes('password') ? 'Reset it by email' : 'You sign in with Google'}</span></span></Link>
      <button type="button" className="button button--secondary" aria-disabled={leaving} onClick={leave}>Sign out</button>
    </Section>
    <Section title="Policies">
      <Link className="you-row you-row--link" to="/privacy"><span><strong>Privacy Policy</strong>
        <span className="muted">What we store, who helps run the app, your rights</span></span></Link>
      <Link className="you-row you-row--link" to="/terms"><span><strong>Terms of Use</strong>
        <span className="muted">The rules for using Binhopper</span></span></Link>
    </Section>
    <Section title="Delete account">
      {!confirming ? <>
        <p className="muted">Permanently remove your account and everything in it.</p>
        <button type="button" className="button button--danger-outline" onClick={() => setConfirming(true)}>Delete account…</button>
      </> : <div role="alertdialog" aria-labelledby="delete-heading" aria-describedby="delete-text" className="danger-zone">
        <h3 id="delete-heading">Delete your account?</h3>
        <p id="delete-text">This permanently removes your collection, wishlist and settings. Export your collection first if you want to keep it.</p>
        <div className="danger-zone__buttons">
          <button type="button" className="button button--secondary" onClick={onExportFirst}>Export collection first</button>
          <button type="button" className="button button--secondary" autoFocus onClick={() => setConfirming(false)}>Keep account</button>
          <button type="button" className="button button--danger" onClick={async () => {
            try {
              await deleteAccount();
              // Same transition as the navigation, so this signed-in page doesn't bounce to Sign in.
              navigate('/search', { replace: true });
              startTransition(() => setAccount(null));
            } catch { setError("Couldn't delete your account. Try again."); }
          }}>Delete forever</button>
        </div>
      </div>}
    </Section>
    {error && <FlashNotice tone="error" onClose={() => setError(null)}>{error}</FlashNotice>}
  </>;
}
