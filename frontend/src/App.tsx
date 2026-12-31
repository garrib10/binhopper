import { useEffect, useState, type ReactElement } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { MovedSearch, SearchPage } from './pages/SearchPage';
import { ArtistPage } from './pages/ArtistPage';
import { AlbumPage } from './pages/AlbumPage';
import { NearbyStockPage } from './pages/NearbyStockPage';
import { NearbyShopsPage } from './pages/NearbyShopsPage';
import { forgetLastAlbum, isNotLooking, loadLastAlbum, saveLastAlbum } from './lastAlbum';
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
import { RoutePage } from './pages/RoutePage';
import { DropDayPage } from './pages/DropDayPage';
import { DropRoutePage } from './pages/DropRoutePage';
import { WishlistPage } from './pages/WishlistPage';
import { CollectionPage } from './pages/CollectionPage';
import { OwnedPage } from './pages/OwnedPage';
import { AddCopyPage } from './pages/AddCopyPage';
import { ReportPage } from './pages/ReportPage';
import { SightingPage } from './pages/SightingPage';
import { WishlistProvider } from './WishlistContext';
import { fetchSettings } from './account';
import { prefetch } from './pageData';
import { StorePage } from './pages/StorePage';
import { InboxLink } from './components/InboxLink';
import { AlertPage } from './pages/AlertPage';
import { HoldPage } from './pages/HoldPage';
import { HoldsPage } from './pages/HoldsPage';
import { InboxPage } from './pages/InboxPage';
import { ScanPage } from './pages/ScanPage';
import { AddressBanner } from './components/AddressBanner';
import { ProfileLink } from './components/Account';
import { VisitorThemeSwitch } from './components/ThemeSwitch';
import { ScrollToTop } from './components/ScrollToTop';
import { BrandMark, MainNav, Sidebar, useSidebar } from './components/MainNav';

export function App() { return <BrowserRouter><AuthProvider><WishlistProvider><AppShell /></WishlistProvider></AuthProvider></BrowserRouter>; }

export function Placeholder({ title }: { title: string }) {
  return <main id="content" className="page shell-page"><h1 className="display">{title}</h1>
    <p className="muted">This part of Binhopper is coming soon.</p>
    <nav aria-label="Explore Binhopper" className="explore-links">
      <Link to="/search">Search records</Link><Link to="/search" state={{ filters: true }}>Browse genres and years</Link>
      <Link to="/albums/1">Sample album</Link><Link to="/artists/1">Sample artist</Link>
      <Link to="/nearby">Find nearby stock</Link><Link to="/import">Import from Discogs</Link>
      <Link to="/collection/1">Your copy</Link><Link to="/records/1">Locate, hold or buy</Link>
      <Link to="/onboarding">Get started</Link><Link to="/stock/1/report">Report stock</Link>
    </nav></main>;
}

function StockRoute() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { state: arrived } = useLocation();
  const fromTab = (arrived as { nearbyTab?: boolean } | null)?.nearbyTab === true;
  const [saved] = useState(loadLocation);
  const [last] = useState(loadLastAlbum);
  if (!/^[1-9]\d*$/.test(id)) return <NotFound />;
  const albumId = Number(id);
  const known = last?.id === albumId ? last : null;  // its name shows at once, while the API answers
  return <NearbyStockPage key={id} albumId={albumId} albumTitle={known?.title ?? 'Nearby stock'}
    artistName={known?.artist ?? ''} initialZip={saved.zip} initialRadius={saved.radius} onLocationChange={saveLocation}
    onAlbum={(title, artist) => { if (!isNotLooking(arrived)) saveLastAlbum({ id: albumId, title, artist }); }}
    onAlbumGone={() => {
      if (loadLastAlbum()?.id === albumId) forgetLastAlbum();
      if (fromTab) navigate('/nearby', { replace: true });  // the tab never ends on an error for an old album
    }} />;
}

/** The Nearby tab: the last album opened on this device, or the shops near you (#258). */
function NearbyEntry() {
  const [last] = useState(loadLastAlbum);
  return last ? <Navigate to={`/albums/${last.id}/stores`} state={{ nearbyTab: true }} replace /> : <NearbyShopsPage />;
}

function NotFound() {
  return <main id="content" className="page shell-page"><h1 className="display">Page not found</h1>
    <p>That record may have skipped. <Link to="/search">Back to search</Link>.</p></main>;
}

const signedIn = (element: ReactElement) => <RequireAuth>{element}</RequireAuth>;

function SearchEntry() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [query, setQuery] = useState(params.get('q') ?? '');
  useEffect(() => { setQuery(params.get('q') ?? ''); }, [params]);
  return <form className="header-search" role="search" onSubmit={(event) => {
    event.preventDefault();
    if (location.pathname !== '/search') navigate(`/search?q=${encodeURIComponent(query)}`);  // on Search, typing already searched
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

export function AppShell() {
  const [theme, setTheme] = useState<ThemePreference>(loadThemePreference);
  const [layout, setSidebarExpanded] = useSidebar();
  const phone = layout === 'bottom-bar';
  const { state } = useAuth();
  // Signed in: have the You page's settings ready (one small read), so it opens without a jump.
  const signedInId = state.status === 'signed-in' ? state.account.id : null;
  useEffect(() => { if (signedInId !== null) void prefetch('settings', () => fetchSettings()); }, [signedInId]);
  useEffect(() => { applyTheme(theme); saveThemePreference(theme); }, [theme]);
  // Beside the sidebar, the header keeps search and the inbox; BINHOPPER and the account are in the sidebar (#239).
  const header = <header key="header" className="app-header"><AddressBanner /><div className="shell-header">
    {phone && <Link className="app-header__brand" to="/search"><BrandMark />Binhopper</Link>}
    <SearchEntry />
    <InboxLink />
    {phone && <VisitorThemeSwitch />}
    {phone && <ProfileLink />}
  </div></header>;
  return <ThemeContext.Provider value={{ theme, setTheme }}>
    <ScrollToTop />
    <a className="skip-link" href="#content">Skip to content</a>
    <div className={`shell-layout shell-layout--${layout}`}>
    {phone ? [header, <MainNav key="nav" />] : [<Sidebar key="sidebar" layout={layout} onToggle={setSidebarExpanded} />, header]}
    <div className="shell-main">
    <Routes>
      <Route path="/" element={<Navigate to="/search" replace />} />
      <Route path="/search" element={<SearchPage />} />
      <Route path="/genres" element={<MovedSearch filters />} />
      <Route path="/genres/:genre/years" element={<MovedSearch />} />
      <Route path="/years" element={<MovedSearch filters />} />
      <Route path="/browse" element={<MovedSearch />} />
      <Route path="/artists/:id" element={<ArtistPage />} />
      <Route path="/albums/:id" element={<AlbumPage />} />
      <Route path="/albums/:id/stores" element={<StockRoute />} />
      <Route path="/nearby" element={<NearbyEntry />} />
      <Route path="/records/:id" element={<RecordPage />} />
      <Route path="/wishlist" element={signedIn(<WishlistPage />)} />
      <Route path="/wishlist/route" element={signedIn(<RoutePage />)} />
      <Route path="/wishlist/:itemId/alert" element={signedIn(<AlertPage />)} />
      <Route path="/record-store-day" element={<DropDayPage />} />
      <Route path="/record-store-day/route" element={<DropRoutePage />} />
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
