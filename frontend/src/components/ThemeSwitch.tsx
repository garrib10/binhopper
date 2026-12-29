import { useEffect, useRef, useState } from 'react';
import { saveSettings } from '../account';
import { useAuth } from '../AuthContext';
import { share } from '../pageData';
import { resolveTheme } from '../theme';
import { useTheme } from '../ThemeContext';
import { useMediaQuery } from '../useMediaQuery';
import { FlashNotice } from './FlashNotice';

// One save at a time, so quick flips reach the account in the order they were made.
let saving: Promise<unknown> = Promise.resolve();

/** Dark or light, starting from what's showing (so also on "Match system"), and a flip between
 *  them. Signed in, it's the same setting as You › Settings › Appearance; signed out, it's kept
 *  on this device (SPEC › Account settings rule 4, #309). */
export function useThemeSwitch() {
  const { theme, setTheme } = useTheme();
  const { state } = useAuth();
  const dark = resolveTheme(theme, useMediaQuery('(prefers-color-scheme: dark)')) === 'dark';
  const [failed, setFailed] = useState(0);  // which failed flip to show, or 0
  const nth = useRef(0);
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  function flip() {
    const next = dark ? 'light' : 'dark';
    const mine = ++nth.current;
    setFailed(0);
    setTheme(next);
    if (state.status !== 'signed-in') return;
    saving = saving.then(() => saveSettings({ theme: next })).then((updated) => share('settings', updated))
      .catch(() => { if (here.current && nth.current === mine) setFailed(mine); });
  }
  const notice = failed > 0 && <FlashNotice key={failed} tone="error" onClose={() => setFailed(0)}>
    Changed on this device, but couldn't save it to your account.</FlashNotice>;
  return { dark, flip, notice };
}

/** The switch's picture: a track with the knob on the side that's on. */
export function SwitchTrack() {
  return <span className="switch-track" aria-hidden="true"><span /></span>;
}

function ThemeIcon({ dark }: { dark: boolean }) {
  return <svg className="main-nav__icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{dark
      ? <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" />
      : <><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" /></>}</svg>;
}

/** Signed out: a small round switch in the phone header, or a row above "Sign in" in the sidebar. */
export function VisitorThemeSwitch({ sidebar = false }: { sidebar?: boolean }) {
  const { state } = useAuth();
  const { dark, flip } = useThemeSwitch();
  if (state.status !== 'signed-out') return null;
  return <button type="button" role="switch" aria-checked={dark} className={sidebar ? 'sidebar__item' : 'theme-button'}
    aria-label="Dark mode" data-label={sidebar ? 'Dark mode' : undefined} onClick={flip}>
    <ThemeIcon dark={dark} />
    {sidebar && <><span className="sidebar__label" aria-hidden="true">Dark mode</span><SwitchTrack /></>}</button>;
}

/** Signed in on a phone: at the top of You, since the header's round button opens You, not a menu. */
export function YouThemeSwitch() {
  const { dark, flip, notice } = useThemeSwitch();
  return <div className="you-theme">
    <button type="button" role="switch" aria-checked={dark} aria-label="Dark mode" className="you-theme__switch" onClick={flip}>
      <span aria-hidden="true">Dark mode</span><SwitchTrack /></button>
    {notice}</div>;
}
