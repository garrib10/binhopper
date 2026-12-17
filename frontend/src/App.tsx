import { useEffect, useState, type ReactElement } from 'react';
import { BrowserRouter, Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { SearchPage } from './pages/SearchPage';
import { ArtistPage } from './pages/ArtistPage';
import { AlbumPage } from './pages/AlbumPage';
import { NearbyStockPage } from './pages/NearbyStockPage';
import { applyTheme, loadThemePreference, saveThemePreference, type ThemePreference } from './theme';
import { loadLocation, saveLocation } from './location';
import { AuthProvider, RequireAuth, useAuth } from './AuthContext';
import { SignInPage } from './pages/auth/SignInPage';
import { CreateAccountPage } from './pages/auth/CreateAccountPage';
import { PrivacyPage } from './pages/legal/PrivacyPage';
import { TermsPage } from './pages/legal/TermsPage';
import { CheckEmailPage } from './pages/auth/CheckEmailPage';
import { VerifyPage } from './pages/auth/VerifyPage';
import { ForgotPasswordPage } from './pages/auth/ForgotPasswordPage';
import { ResetPasswordPage } from './pages/auth/ResetPasswordPage';
import { YouPage } from './pages/YouPage';
import { OnboardingPage } from './pages/OnboardingPage';
import { RecordPage } from './pages/RecordPage';
import { ImportPage } from './pages/ImportPage';
import { ThemeContext } from './ThemeContext';
import { WishlistPage } from './pages/WishlistPage';
import { CollectionPage } from './pages/CollectionPage';
import { OwnedPage } from './pages/OwnedPage';
import { AddCopyPage } from './pages/AddCopyPage';
import { ReportPage } from './pages/ReportPage';
import { SightingPage } from './pages/SightingPage';
import { WishlistProvider } from './WishlistContext';
import { fetchSettings } from './account';
import { loadsOnIntent, prefetch } from './pageData';
import { StorePage } from './pages/StorePage';
import { InboxLink } from './components/InboxLink';
import { AlertPage } from './pages/AlertPage';
import { HoldPage } from './pages/HoldPage';
import { HoldsPage } from './pages/HoldsPage';
import { InboxPage } from './pages/InboxPage';
import { ScanPage } from './pages/ScanPage';
import { AddressBanner } from './components/AddressBanner';
import { MainNav, useSidebar } from './components/MainNav';
import { photoUrl } from './photo';

export function App() { return <BrowserRouter><AuthProvider><WishlistProvider><AppShell /></WishlistProvider></AuthProvider></BrowserRouter>; }

export function Placeholder({ title }: { title: string }) {
  return <main id="content" className="page shell-page"><h1 className="display">{title}</h1>
    <p className="muted">This part of Binhopper is coming soon.</p>
    <nav aria-label="Explore Binhopper" className="explore-links">
      <Link to="/search">Search records</Link><Link to="/genres">Browse genres</Link>
      <Link to="/years">Browse years</Link><Link to="/albums/1">Sample album</Link><Link to="/artists/1">Sample artist</Link>
      <Link to="/albums/1/stores">Find nearby stock</Link><Link to="/import">Import from Discogs</Link>
      <Link to="/collection/1">Your copy</Link><Link to="/records/1">Locate, hold or buy</Link>
      <Link to="/onboarding">Get started</Link><Link to="/stock/1/report">Report stock</Link>
    </nav></main>;
}

function NearbyRoute() {
  const { id = '' } = useParams();
  const [saved] = useState(loadLocation);
  if (!/^[1-9]\d*$/.test(id)) return <NotFound />;
  return <NearbyStockPage key={id} albumId={Number(id)} albumTitle={id === '1' ? 'Rumours' : 'Nearby stock'}
    artistName={id === '1' ? 'Fleetwood Mac' : ''} initialZip={saved.zip} initialRadius={saved.radius}
    onLocationChange={saveLocation} />;
}

function NotFound() {
  return <main id="content" className="page shell-page"><h1 className="display">Page not found</h1>
    <p>That record may have skipped. <Link to="/search">Back to search</Link>.</p></main>;
}

/** Signed out: "Sign in". Signed in: the "You" button (account and settings). */
function ProfileLink() {
  const { state } = useAuth();
  // Signed in: have the You page's settings ready (one small read), so it opens without a jump.
  const signedInId = state.status === 'signed-in' ? state.account.id : null;
  useEffect(() => { if (signedInId !== null) void prefetch('settings', () => fetchSettings()); }, [signedInId]);
  const location = useLocation();
  // The profile photo when there is one (#145); "You" otherwise, or if it won't load.
  const [failed, setFailed] = useState<number | null>(null);
  const photo = state.status === 'signed-in' ? state.account.photo ?? null : null;
  const showPhoto = photo !== null && failed !== photo;
  if (state.status === 'loading') return <span className="profile-link profile-link--pending" aria-hidden="true" />;
  if (state.status === 'signed-out') {
    const here = location.pathname + location.search;
    const authScreen = /^\/(sign-in|create-account|check-email|verify|forgot-password|reset-password)/.test(location.pathname);
    return <Link className="profile-link profile-link--text"
      to={authScreen ? '/sign-in' : `/sign-in?return_to=${encodeURIComponent(here)}`}>Sign in</Link>;
  }
  return <NavLink className={`profile-link${showPhoto ? ' profile-link--photo' : ''}`} to="/you"
    aria-label="You: account and settings" {...youPage}>
    {showPhoto && photo !== null ? <img src={photoUrl(photo)} alt="" onError={() => setFailed(photo)} /> : 'You'}</NavLink>;
}

const signedIn = (element: ReactElement) => <RequireAuth>{element}</RequireAuth>;

function SearchEntry() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [query, setQuery] = useState(params.get('q') ?? '');
  useEffect(() => { setQuery(params.get('q') ?? ''); }, [params]);
  return <form className="header-search" role="search" onSubmit={(event) => {
    event.preventDefault(); navigate(`/search?q=${encodeURIComponent(query)}`);
  }}><label htmlFor="global-search" className="sr-only">Search records</label>
    <input id="global-search" type="search" value={query} placeholder="Artist, album, label…"
      onChange={(event) => {
        setQuery(event.target.value);
        if (location.pathname === '/search') {
          const next = new URLSearchParams(params); next.set('q', event.target.value); next.delete('offset');
          navigate(`/search?${next}`, { replace: true });
        }
      }} /><button type="submit" aria-label="Search">↗</button></form>;
}

const youPage = loadsOnIntent('settings', () => fetchSettings());

export function AppShell() {
  const [theme, setTheme] = useState<ThemePreference>(loadThemePreference);
  const [sidebarExpanded, setSidebarExpanded] = useSidebar();
  useEffect(() => { applyTheme(theme); saveThemePreference(theme); }, [theme]);
  return <ThemeContext.Provider value={{ theme, setTheme }}>
    <a className="skip-link" href="#content">Skip to content</a>
    <header className="app-header"><AddressBanner /><div className="shell-header">
      <Link className="app-header__brand" to="/search"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="2.5" /></svg>Binhopper</Link>
      <SearchEntry />
      <InboxLink />
      <ProfileLink />
    </div></header>
    <div className={`shell-layout${sidebarExpanded ? '' : ' shell-layout--collapsed'}`}>
    <MainNav expanded={sidebarExpanded} onToggle={setSidebarExpanded} />
    <div className="shell-main">
    <Routes>
      <Route path="/" element={<Navigate to="/search" replace />} />
      <Route path="/search" element={<SearchPage />} />
      <Route path="/genres" element={<SearchPage />} />
      <Route path="/genres/:genre/years" element={<SearchPage />} />
      <Route path="/years" element={<SearchPage />} />
      <Route path="/browse" element={<SearchPage />} />
      <Route path="/artists/:id" element={<ArtistPage />} />
      <Route path="/albums/:id" element={<AlbumPage />} />
      <Route path="/albums/:id/stores" element={<NearbyRoute />} />
      <Route path="/records/:id" element={<RecordPage />} />
      <Route path="/wishlist" element={signedIn(<WishlistPage />)} />
      <Route path="/wishlist/:itemId/alert" element={signedIn(<AlertPage />)} />
      <Route path="/inbox" element={signedIn(<InboxPage />)} />
      <Route path="/scan" element={<ScanPage />} />
      <Route path="/holds" element={signedIn(<HoldsPage />)} />
      <Route path="/holds/:id" element={signedIn(<HoldPage />)} />
      <Route path="/collection" element={signedIn(<CollectionPage />)} />
      <Route path="/collection/add" element={signedIn(<AddCopyPage />)} />
      <Route path="/collection/add/:albumId" element={signedIn(<AddCopyPage />)} />
      <Route path="/collection/:id" element={signedIn(<OwnedPage />)} />
      <Route path="/import" element={signedIn(<ImportPage />)} />
      <Route path="/you" element={signedIn(<YouPage />)} />
      <Route path="/you/:tab" element={signedIn(<YouPage />)} />
      <Route path="/sign-in" element={<SignInPage />} />
      <Route path="/privacy" element={<PrivacyPage />} />
      <Route path="/terms" element={<TermsPage />} />
      <Route path="/create-account" element={<CreateAccountPage />} />
      <Route path="/check-email" element={<CheckEmailPage />} />
      <Route path="/verify" element={<VerifyPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/onboarding" element={signedIn(<OnboardingPage />)} />
      <Route path="/stock/:id/report" element={signedIn(<ReportPage />)} />
      <Route path="/stores/:id" element={<StorePage />} />
      <Route path="/stores/:id/report" element={signedIn(<SightingPage />)} />
      <Route path="*" element={<NotFound />} />
    </Routes>
    <footer className="app-data-credit">
      <p>Shop locations and map data © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>.</p>
      {/* Required wording, Discogs API Terms of Use › Discogs Intellectual Property. */}
      <p>This application uses Discogs’ API but is not affiliated with, sponsored or endorsed by Discogs. ‘Discogs’ is a trademark of Zink Media, LLC.</p>
      <nav aria-label="Legal" className="app-legal-links"><Link to="/privacy">Privacy Policy</Link><Link to="/terms">Terms of Use</Link></nav>
    </footer>
    </div></div>
  </ThemeContext.Provider>;
}
