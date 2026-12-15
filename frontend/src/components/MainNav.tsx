import { useState, type ReactElement } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';

const STORAGE_KEY = 'binhopper.sidebar';

/** The desktop sidebar's labels: shown unless the person collapsed it (remembered per browser). */
export function loadSidebarExpanded() {
  try { return localStorage.getItem(STORAGE_KEY) !== 'collapsed'; } catch { return true; }
}

function saveSidebarExpanded(expanded: boolean) {
  try { localStorage.setItem(STORAGE_KEY, expanded ? 'expanded' : 'collapsed'); } catch { /* private mode: not remembered */ }
}

type IconName = 'search' | 'wishlist' | 'nearby' | 'collection' | 'sidebar';

const PATHS: Record<IconName, ReactElement> = {
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>,
  wishlist: <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" />,
  nearby: <><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" /><circle cx="12" cy="10" r="2.4" /></>,
  collection: <><rect x="3.5" y="10.5" width="17" height="9.5" rx="2" /><path d="M7 10.5V5.5M10.5 10.5V4M14 10.5V5M17.5 10.5V6.5" /></>,
  sidebar: <><rect x="3.5" y="4.5" width="17" height="15" rx="2.5" /><path d="M9.5 4.5v15" /></>,
};

/** Line icons for the main sections (#174). Decorative: each link's text names it. */
export function NavIcon({ name }: { name: IconName }) {
  return <svg className="main-nav__icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{PATHS[name]}</svg>;
}

/**
 * Main navigation (#174): a bottom bar with icons and labels on phones and tablets, a left
 * sidebar on desktop. The sidebar collapses to icons only; the names stay for screen readers
 * and show as tooltips on hover and focus.
 */
export function MainNav({ expanded, onToggle }: { expanded: boolean; onToggle: (expanded: boolean) => void }) {
  // Browse by genre and year is part of search, so "Search" stays highlighted there too.
  const searching = /^\/(search|genres|years|browse)(\/|$)/.test(useLocation().pathname);
  const item = (name: IconName, label: string) => <><NavIcon name={name} /><span className="main-nav__label">{label}</span></>;
  return <nav aria-label="Main" className="main-nav" id="main-nav">
    <Link to="/search" data-label="Search" aria-current={searching ? 'page' : undefined}>{item('search', 'Search')}</Link>
    <NavLink to="/wishlist" data-label="Wishlist">{item('wishlist', 'Wishlist')}</NavLink>
    <NavLink to="/albums/1/stores" data-label="Nearby">{item('nearby', 'Nearby')}</NavLink>
    <NavLink to="/collection" end data-label="Collection">{item('collection', 'Collection')}</NavLink>
    <button type="button" className="main-nav__toggle" aria-controls="main-nav"
      data-label={expanded ? 'Collapse sidebar' : 'Expand sidebar'}
      onClick={() => { saveSidebarExpanded(!expanded); onToggle(!expanded); }}>
      <NavIcon name="sidebar" /><span className="main-nav__label">{expanded ? 'Collapse sidebar' : 'Expand sidebar'}</span>
    </button>
  </nav>;
}

/** Holds the remembered sidebar choice for the shell. */
export function useSidebar() {
  const [expanded, setExpanded] = useState(loadSidebarExpanded);
  return [expanded, setExpanded] as const;
}
