import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { fetchSettings } from '../account';
import { isAuthScreen } from '../auth';
import { useAuth } from '../AuthContext';
import { loadsOnIntent } from '../pageData';
import { photoUrl } from '../photo';
import { Avatar } from './Avatar';
import { FlashNotice } from './FlashNotice';
import { SwitchTrack, useThemeSwitch } from './ThemeSwitch';

const youPage = loadsOnIntent('settings', () => fetchSettings());

/** Sign in, then come back here. Null on the sign-in screens, which have their own button (#250). */
function useSignInPath() {
  const { pathname, search } = useLocation();
  return isAuthScreen(pathname) ? null : `/sign-in?return_to=${encodeURIComponent(pathname + search)}`;
}

/** The phone header's account button. Signed out: "Sign in", or nothing on the sign-in screens. Signed in: "You". */
export function ProfileLink() {
  const { state } = useAuth();
  const signIn = useSignInPath();
  // The profile photo when there is one (#145); "You" otherwise, or if it won't load.
  const [failed, setFailed] = useState<number | null>(null);
  const photo = state.status === 'signed-in' ? state.account.photo ?? null : null;
  const showPhoto = photo !== null && failed !== photo;
  if (state.status !== 'signed-in' && !signIn) return null;
  if (state.status === 'loading') return <span className="profile-link profile-link--pending" aria-hidden="true" />;
  if (state.status === 'signed-out') return <Link className="profile-link profile-link--text" to={signIn!}>Sign in</Link>;
  return <NavLink className={`profile-link${showPhoto ? ' profile-link--photo' : ''}`} to="/you"
    aria-label="You: account and settings" {...youPage}>
    {showPhoto && photo !== null ? <img src={photoUrl(photo)} alt="" onError={() => setFailed(photo)} /> : 'You'}</NavLink>;
}

/** The bottom of the desktop sidebar (#239): who is signed in, with a menu. Signed out: "Sign in",
    or an empty space of the same height on the sign-in screens, so nothing jumps (#250). */
export function SidebarAccount() {
  const { state } = useAuth();
  const signIn = useSignInPath();
  if (state.status !== 'signed-in' && !signIn) return <div className="sidebar__account sidebar__account--empty" aria-hidden="true" />;
  if (state.status === 'loading') return <div className="sidebar__account" aria-hidden="true"><span className="avatar avatar--small profile-link--pending" /></div>;
  if (state.status === 'signed-out') return <div className="sidebar__account">
    <Link className="sidebar__item sidebar__sign-in" to={signIn!} data-label="Sign in">
      <svg className="main-nav__icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4.5 20a7.5 7.5 0 0 1 15 0" /></svg>
      <span className="sidebar__label">Sign in</span></Link></div>;
  return <AccountMenu username={state.account.username} photo={state.account.photo} />;
}

function AccountMenu({ username, photo }: { username: string; photo: number | null }) {
  const { signOut } = useAuth();
  const theme = useThemeSwitch();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const startAt = useRef<'first' | 'last'>('first');
  const id = useId();

  const items = () => [...(menu.current?.querySelectorAll<HTMLElement>('[role^=menuitem]') ?? [])];
  const show = (from: 'first' | 'last' = 'first') => { startAt.current = from; setError(null); setOpen(true); };
  const close = () => { setOpen(false); button.current?.focus(); };

  useEffect(() => {
    if (!open) return;
    items().at(startAt.current === 'first' ? 0 : -1)?.focus();
    const outside = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  function menuKeys(event: KeyboardEvent) {  // WAI-ARIA menu button
    const all = items();
    const at = all.indexOf(document.activeElement as HTMLElement);
    const to: Record<string, number> = { ArrowDown: (at + 1) % all.length, ArrowUp: (at - 1 + all.length) % all.length, Home: 0, End: all.length - 1 };
    if (event.key in to) { event.preventDefault(); all[to[event.key]]?.focus(); }
    else if (event.key === 'Escape') { event.preventDefault(); close(); }
    else if (event.key === 'Tab') setOpen(false);
  }

  async function leave() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await signOut(() => navigate('/search'));
    } catch {
      setError("Couldn't sign out. Try again.");
      setBusy(false);
    }
  }

  return <div className="sidebar__account" ref={box}>
    {open && <div className="account-menu">
      {error && <FlashNotice tone="error" onClose={() => setError(null)}>{error}</FlashNotice>}
      {!error && theme.notice}
      <div role="menu" id={id} aria-label="Account" ref={menu} onKeyDown={menuKeys}>
        <Link role="menuitem" tabIndex={-1} to="/you" onClick={close} {...youPage}>You</Link>
        <Link role="menuitem" tabIndex={-1} to="/you/settings" onClick={close}>Settings</Link>
        {/* The menu stays open, so you see the change and can flip back. */}
        <button type="button" role="menuitemcheckbox" aria-checked={theme.dark} tabIndex={-1} onClick={theme.flip}>Dark mode<SwitchTrack /></button>
        <button type="button" role="menuitem" tabIndex={-1} aria-disabled={busy} onClick={leave}>Sign out</button>
      </div>
    </div>}
    <button type="button" className="sidebar__item" ref={button} aria-haspopup="menu" aria-expanded={open}
      aria-controls={open ? id : undefined} data-label={open ? undefined : username}
      onClick={() => (open ? close() : show())}
      onKeyDown={(event) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); show(event.key === 'ArrowDown' ? 'first' : 'last'); }
      }} {...youPage}>
      <Avatar username={username} photo={photo} className="avatar--small" />
      <span className="sidebar__label"><span className="sr-only">Account menu:</span> {username}</span>
      <svg className="sidebar__chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 15 6-6 6 6" /></svg>
    </button>
  </div>;
}
