import { useState, type ReactElement } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { isAuthScreen } from '../auth';
import { useMediaQuery } from '../useMediaQuery';
import { SidebarAccount } from './Account';
import { VisitorThemeSwitch } from './ThemeSwitch';

const STORAGE_KEY = 'binhopper.sidebar';

/** The desktop sidebar's labels: shown unless the person collapsed it (remembered per browser). */
export function loadSidebarExpanded() {
  try { return localStorage.getItem(STORAGE_KEY) !== 'collapsed'; } catch { return true; }
}

function saveSidebarExpanded(expanded: boolean) {
  try { localStorage.setItem(STORAGE_KEY, expanded ? 'expanded' : 'collapsed'); } catch { /* private mode: not remembered */ }
}

type IconName = 'search' | 'wishlist' | 'nearby' | 'collection' | 'expand' | 'collapse';

const PATHS: Record<IconName, ReactElement> = {
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>,
  wishlist: <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" />,
  nearby: <><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" /><circle cx="12" cy="10" r="2.4" /></>,
  collection: <><rect x="3.5" y="10.5" width="17" height="9.5" rx="2" /><path d="M7 10.5V5.5M10.5 10.5V4M14 10.5V5M17.5 10.5V6.5" /></>,
  expand: <><rect x="3.5" y="4.5" width="17" height="15" rx="2.5" /><path d="M9.5 4.5v15M13.5 9.5 16 12l-2.5 2.5" /></>,
  collapse: <><rect x="3.5" y="4.5" width="17" height="15" rx="2.5" /><path d="M9.5 4.5v15M16 9.5 13.5 12l2.5 2.5" /></>,
};

/** Line icons for the main sections (#174). Decorative: each link's text names it. */
export function NavIcon({ name }: { name: IconName }) {
  return <svg className="main-nav__icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{PATHS[name]}</svg>;
}

/** The record beside (or instead of) the name. Decorative: the link or button around it is named. */
export function BrandMark() {
  return <svg className="brand-mark" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    aria-hidden="true"><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="2.5" /></svg>;
}

/** The four main sections (#174): the phone's bottom bar, or the middle of the desktop sidebar. */
export function MainNav() {
  // Browse by genre and year is part of search, so "Search" stays highlighted there too.
  const { pathname, search } = useLocation();
  const searching = /^\/(search|record-store-day)(\/|$)/.test(pathname);
  const nearby = /^\/(nearby|albums\/\d+\/stores)\/?$/.test(pathname);  // any album's nearby stock (#258)
  // Signed out, Wishlist and Collection open Sign in: keep showing where you were going (#250).
  const goingTo = isAuthScreen(pathname) ? new URLSearchParams(search).get('return_to') ?? '' : '';
  const toWishlist = /^\/wishlist([/?]|$)/.test(goingTo);
  const toCollection = /^\/collection([/?]|$)/.test(goingTo);
  const item = (name: IconName, label: string) => <><NavIcon name={name} /><span className="main-nav__label sidebar__label">{label}</span></>;
  return <nav aria-label="Main" className="main-nav">
    <Link to="/search" data-label="Search" aria-current={searching ? 'page' : undefined}>{item('search', 'Search')}</Link>
    {toWishlist ? <Link to="/wishlist" data-label="Wishlist" aria-current="page">{item('wishlist', 'Wishlist')}</Link>
      : <NavLink to="/wishlist" data-label="Wishlist">{item('wishlist', 'Wishlist')}</NavLink>}
    <Link to="/nearby" data-label="Nearby" aria-current={nearby ? 'page' : undefined}>{item('nearby', 'Nearby')}</Link>
    {toCollection ? <Link to="/collection" data-label="Collection" aria-current="page">{item('collection', 'Collection')}</Link>
      : <NavLink to="/collection" end data-label="Collection">{item('collection', 'Collection')}</NavLink>}
  </nav>;
}

/**
 * The desktop sidebar (#239): BINHOPPER and the collapse button, the main sections, then the
 * account. Collapsed, it shows icons only; names stay for screen readers and as tooltips.
 * Collapsed, the record mark turns into the expand button on hover or focus (always, on touch).
 */
export function Sidebar({ layout, onToggle }: { layout: 'expanded' | 'collapsed' | 'rail'; onToggle: (expanded: boolean) => void }) {
  const expanded = layout === 'expanded';
  const label = expanded ? 'Collapse sidebar' : 'Expand sidebar';
  return <aside className="sidebar" id="sidebar" aria-label="Sidebar">
    <div className="sidebar__top">
      {layout !== 'collapsed' && <Link key="brand" className="app-header__brand" to="/search"><BrandMark /><span className="sidebar__label">Binhopper</span></Link>}
      {layout !== 'rail' && <button key="toggle" type="button" className="sidebar__toggle" aria-controls="sidebar" aria-label={label} data-label={label}
        onClick={() => { saveSidebarExpanded(!expanded); onToggle(!expanded); }}>
        {!expanded && <BrandMark />}<NavIcon name={expanded ? 'collapse' : 'expand'} /></button>}
    </div>
    <MainNav />
    <VisitorThemeSwitch sidebar />
    <SidebarAccount />
  </aside>;
}

/** Which navigation fits the window, with the remembered choice: a bottom bar, or a sidebar. */
export function useSidebar() {
  const [expanded, setExpanded] = useState(loadSidebarExpanded);
  const sidebar = useMediaQuery('(min-width: 900px), (max-height: 479px)');
  // Narrow desktops and phones on their side: always icons only, no expand button.
  const rail = useMediaQuery('(min-width: 900px) and (max-width: 1199px), (max-height: 479px)');
  const layout = !sidebar ? 'bottom-bar' as const : rail ? 'rail' as const : expanded ? 'expanded' as const : 'collapsed' as const;
  return [layout, setExpanded] as const;
}
