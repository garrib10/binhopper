import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../AuthContext';
import { forgetPageData } from '../pageData';
import { ScanPage } from './ScanPage';

// The in-page reader (#233), standing in for ZXing: what it reads and whether it loads.
const inPage = vi.hoisted(() => ({ prepare: vi.fn(), detect: vi.fn() }));
vi.mock('barcode-detector/ponyfill', () => ({
  prepareZXingModule: inPage.prepare,
  BarcodeDetector: class { detect = inPage.detect; },
}));
vi.mock('zxing-wasm/reader/zxing_reader.wasm?url', () => ({ default: '/assets/zxing_reader.wasm' }));

const account = { id: 1, username: 'collector-1', email: 'a@example.com', email_verified: true, sign_in_methods: ['password'] };
const match = (extra: Record<string, unknown> = {}) => ({
  album: { id: 1, title: 'Rumours', year: 1977, artist: 'Fleetwood Mac', cover_url: null },
  pressing: { id: 12, note: '180g reissue', label: 'Warner Bros.', format: 'LP', catalog_no: null },
  owned: [], on_wishlist: false, ...extra });

afterEach(() => { cleanup(); forgetPageData(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function api(barcode: (code: string) => unknown, signedIn = true) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input);
    if (url === '/api/auth/me') return new Response(JSON.stringify(signedIn ? account : {}), { status: signedIn ? 200 : 401 });
    const m = url.match(/^\/api\/barcode\/(.+)$/);
    if (m) return new Response(JSON.stringify(barcode(decodeURIComponent(m[1]))));
    return new Response('{}', { status: 404 });
  });
}

function Where() { const l = useLocation(); return <output data-testid="where">{l.pathname + l.search}</output>; }
function renderPage(path = '/scan') {
  render(<MemoryRouter initialEntries={[path]}><AuthProvider><Routes><Route path="/scan" element={<><ScanPage /><Where /></>} /></Routes></AuthProvider></MemoryRouter>);
}

describe('Barcode scan (#50)', () => {
  it('AC-33 typing the barcode finds the record, with compare and add links', async () => {
    const fetch = api((code) => ({ code, matches: [match({ on_wishlist: true })] }));
    renderPage();
    expect(screen.getByText("This browser can't use a camera here. Type the numbers under the bars instead.")).toBeVisible();
    await userEvent.type(screen.getByLabelText('Barcode'), '0 12345-67890 5');
    await userEvent.click(screen.getByRole('button', { name: 'Look up' }));
    expect(await screen.findByText('Match found')).toBeVisible();
    expect(fetch).toHaveBeenCalledWith('/api/barcode/012345678905', expect.anything());
    const card = screen.getByRole('article', { name: 'Rumours' });
    expect(within(card).getByText('Fleetwood Mac · 180g reissue · Warner Bros.')).toBeVisible();
    expect(within(card).getByText('Not in your collection · on your wishlist')).toBeVisible();
    expect(within(card).getByRole('link', { name: 'Compare prices' })).toHaveAttribute('href', '/albums/1/stores');
    expect(within(card).getByRole('link', { name: 'Add to collection' })).toHaveAttribute('href', '/collection/add/1?pressing=12');
  });

  it('AC-33 says when you already own the pressing, and offers a second copy', async () => {
    api((code) => ({ code, matches: [match({ owned: [{ id: 5, media_grade: 'VG+', sleeve_grade: 'VG' }] })] }));
    renderPage();
    await userEvent.type(screen.getByLabelText('Barcode'), '012345678905{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('You already own this pressing Your copy: VG+ media, VG sleeve.');
    expect(screen.getByRole('link', { name: 'View my copy' })).toHaveAttribute('href', '/collection/5');
    expect(screen.getByRole('link', { name: 'Add as 2nd copy' })).toHaveAttribute('href', '/collection/add/1?pressing=12');
  });

  it('AC-34 no match offers text search, and Scan another starts over', async () => {
    api((code) => ({ code, matches: [] }));
    renderPage();
    await userEvent.type(screen.getByLabelText('Barcode'), '000000000000{Enter}');
    expect(await screen.findByRole('heading', { name: 'No match for that barcode' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Search by text' })).toHaveAttribute('href', '/search');
    expect(screen.getByRole('link', { name: 'Add it by hand' })).toHaveAttribute('href', '/collection/add?from=collection');
    await userEvent.click(screen.getByRole('button', { name: 'Scan another' }));
    expect(screen.queryByRole('heading', { name: 'No match for that barcode' })).toBeNull();
    expect(screen.getByLabelText('Barcode')).toHaveFocus();
  });

  it('AC-43 when Discogs has none either, it says so', async () => {
    api((code) => ({ code, matches: [], discogs: 'none' }));
    renderPage();
    await userEvent.type(screen.getByLabelText('Barcode'), '000000000000{Enter}');
    expect(await screen.findByRole('heading', { name: 'No match for that barcode' })).toBeVisible();
    expect(screen.getByText("Discogs has no official vinyl for it either.")).toBeVisible();
  });

  it("AC-44 when Discogs couldn't be asked, it says so, and Try again asks again", async () => {
    let tries = 0;
    const fetch = api((code) => (++tries === 1 ? { code, matches: [], discogs: 'unavailable' } : { code, matches: [match()], discogs: null }));
    renderPage();
    await userEvent.type(screen.getByLabelText('Barcode'), '093624979357{Enter}');
    expect(await screen.findByText("Couldn't check Discogs right now. Try again, or search by text.")).toBeVisible();
    expect(screen.queryByText(/either/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Match found')).toBeVisible();
    expect(fetch.mock.calls.filter(([url]) => url === '/api/barcode/093624979357')).toHaveLength(2);
  });

  it('AC-42 signed out, it offers to sign in and come back with the barcode', async () => {
    api((code) => ({ code, matches: [], discogs: 'sign_in' }), false);
    renderPage();
    await userEvent.type(screen.getByLabelText('Barcode'), '0 93624 97935 7{Enter}');
    expect(await screen.findByRole('link', { name: 'Sign in to look it up on Discogs' }))
      .toHaveAttribute('href', '/sign-in?return_to=%2Fscan%3Fcode%3D093624979357');
  });

  it('AC-42 back from signing in, it looks the barcode up by itself, once', async () => {
    const fetch = api((code) => ({ code, matches: [match()], discogs: null }));
    renderPage('/scan?code=093624979357');
    expect(await screen.findByText('Match found')).toBeVisible();
    expect(screen.getByLabelText('Barcode')).toHaveValue('093624979357');
    expect(screen.getByTestId('where')).toHaveTextContent('/scan');
    expect(screen.getByTestId('where')).not.toHaveTextContent('code');
    expect(fetch.mock.calls.filter(([url]) => String(url).startsWith('/api/barcode/'))).toHaveLength(1);
  });

  describe('coming back to a result (rule 3, #301)', () => {
    function Elsewhere() { const go = useNavigate(); return <><button onClick={() => go(-1)}>Back</button><Link to="/scan">Scan a barcode</Link></>; }
    function renderApp() {
      render(<MemoryRouter initialEntries={['/scan']}><AuthProvider><Routes>
        <Route path="/scan" element={<ScanPage />} /><Route path="*" element={<Elsewhere />} /></Routes></AuthProvider></MemoryRouter>);
    }
    const lookups = (fetch: ReturnType<typeof api>) => fetch.mock.calls.filter(([url]) => String(url).startsWith('/api/barcode/')).length;

    it.each(['Compare prices', 'Add to collection', 'Rumours'])('Back from %s shows the same result at once', async (link) => {
      api((code) => ({ code, matches: [match()] }));
      renderApp();
      await userEvent.type(screen.getByLabelText('Barcode'), '012345678905{Enter}');
      await userEvent.click(await screen.findByRole('link', { name: link }));
      await userEvent.click(screen.getByRole('button', { name: 'Back' }));
      expect(screen.getByText('Match found')).toBeVisible();  // no wait: nothing is looked up first
      expect(screen.getByLabelText('Barcode')).toHaveValue('012345678905');
    });

    it('then says so if you own it by now', async () => {
      let owned: unknown[] = [];
      api((code) => ({ code, matches: [match({ owned })] }));
      renderApp();
      await userEvent.type(screen.getByLabelText('Barcode'), '012345678905{Enter}');
      await userEvent.click(await screen.findByRole('link', { name: 'Add to collection' }));
      owned = [{ id: 5, media_grade: 'NM', sleeve_grade: null }];
      await userEvent.click(screen.getByRole('button', { name: 'Back' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('You already own this pressing');
    });

    it('keeps the result when that check fails or finds nothing', async () => {
      let asked = 0;
      const fetch = api((code) => { if (++asked === 1) return { code, matches: [match()] }; if (asked === 2) throw new Error('offline'); return { code, matches: [] }; });
      renderApp();
      await userEvent.type(screen.getByLabelText('Barcode'), '012345678905{Enter}');
      for (const checks of [2, 3]) {
        await userEvent.click(await screen.findByRole('link', { name: 'Compare prices' }));
        await userEvent.click(screen.getByRole('button', { name: 'Back' }));
        await waitFor(() => expect(lookups(fetch)).toBe(checks));
        expect(screen.getByText('Match found')).toBeVisible();
      }
    });

    it("a miss isn't looked up again on Back", async () => {
      const fetch = api((code) => ({ code, matches: [], discogs: 'unavailable' }));
      renderApp();
      await userEvent.type(screen.getByLabelText('Barcode'), '000000000000{Enter}');
      await userEvent.click(await screen.findByRole('link', { name: 'Search by text' }));
      await userEvent.click(screen.getByRole('button', { name: 'Back' }));
      expect(screen.getByRole('heading', { name: 'No match for that barcode' })).toBeVisible();
      expect(lookups(fetch)).toBe(1);
    });

    it('starts empty after Scan another, on a new visit, and after signing out', async () => {
      api((code) => ({ code, matches: [match()] }));
      renderApp();
      const scan = async () => { await userEvent.type(screen.getByLabelText('Barcode'), '012345678905{Enter}'); return screen.findByRole('link', { name: 'Compare prices' }); };
      await userEvent.click(await scan());
      await userEvent.click(screen.getByRole('link', { name: 'Scan a barcode' }));  // a new visit
      expect(screen.queryByText('Match found')).toBeNull();
      await userEvent.click(await scan());
      forgetPageData();  // what signing out does
      await userEvent.click(screen.getByRole('button', { name: 'Back' }));
      expect(screen.queryByText('Match found')).toBeNull();
      await scan();
      await userEvent.click(screen.getByRole('button', { name: 'Scan another' }));
      expect(screen.queryByText('Match found')).toBeNull();
      expect(screen.getByLabelText('Barcode')).toHaveValue('');
    });
  });

  it('checks the length before asking', async () => {
    const fetch = api(() => ({ matches: [] }));
    renderPage();
    await userEvent.type(screen.getByLabelText('Barcode'), '1234{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('A barcode has 8 to 14 digits.');
    expect(fetch.mock.calls.some(([url]) => String(url).startsWith('/api/barcode'))).toBe(false);
  });

  it('AC-33 with a camera: reads the barcode from the picture, then stops the camera', async () => {
    const stop = vi.fn();
    vi.stubGlobal('BarcodeDetector', class { detect = vi.fn().mockResolvedValue([{ rawValue: '012345678905' }]); });
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true,
      value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop }] }) } });
    Object.defineProperty(HTMLMediaElement.prototype, 'readyState', { configurable: true, get: () => 4 });
    HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined);
    const fetch = api((code) => ({ code, matches: [match()] }));
    renderPage();
    expect(screen.getByLabelText('Or type the barcode')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Start camera' }));
    expect(await screen.findByText('Match found', {}, { timeout: 2000 })).toBeVisible();
    expect(fetch).toHaveBeenCalledWith('/api/barcode/012345678905', expect.anything());
    expect(stop).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Start camera' })).toBeVisible();
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined });
  });

  it('says what to do when the camera is blocked', async () => {
    vi.stubGlobal('BarcodeDetector', class { detect = vi.fn(); });
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true,
      value: { getUserMedia: vi.fn().mockRejectedValue(new Error('NotAllowedError')) } });
    api(() => ({ matches: [] }));
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Start camera' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Binhopper can't use the camera.");
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined });
  });

  describe('Safari, iPhone and Firefox: the in-page reader (#233)', () => {
    function camera() {
      const stop = vi.fn();
      const getUserMedia = vi.fn().mockResolvedValue({ getTracks: () => [{ stop }] });
      Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
      Object.defineProperty(HTMLMediaElement.prototype, 'readyState', { configurable: true, get: () => 4 });
      HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined);
      return { stop, getUserMedia };
    }
    afterEach(() => { Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined }); });

    it('AC-39 with no built-in reader, Start camera still shows, and the in-page reader reads the barcode', async () => {
      const { stop } = camera();
      inPage.prepare.mockReset().mockResolvedValue({});
      inPage.detect.mockReset().mockResolvedValue([{ rawValue: '012345678905' }]);
      const fetch = api((code) => ({ code, matches: [match()] }));
      renderPage();
      expect(screen.queryByText(/can't use a camera here/)).toBeNull();
      await userEvent.click(screen.getByRole('button', { name: 'Start camera' }));
      expect(await screen.findByText('Match found', {}, { timeout: 2000 })).toBeVisible();
      expect(fetch).toHaveBeenCalledWith('/api/barcode/012345678905', expect.anything());
      expect(inPage.prepare).toHaveBeenCalledTimes(1);
      expect(stop).toHaveBeenCalled();
    });

    it('AC-40 a frame with no barcode keeps looking, sends nothing, and Stop camera stops', async () => {
      const { stop } = camera();
      inPage.prepare.mockReset().mockResolvedValue({});
      inPage.detect.mockReset().mockResolvedValue([]);
      const fetch = api(() => ({ matches: [] }));
      renderPage();
      await userEvent.click(screen.getByRole('button', { name: 'Start camera' }));
      expect(await screen.findByText("Hold your phone 6 to 8 inches away. The barcode doesn't need to fill the box.")).toBeVisible();
      await new Promise((r) => setTimeout(r, 600));  // two or three frames
      expect(inPage.detect.mock.calls.length).toBeGreaterThan(1);
      expect(fetch.mock.calls.some(([u]) => String(u).startsWith('/api/barcode/'))).toBe(false);
      await userEvent.click(screen.getByRole('button', { name: 'Stop camera' }));
      expect(stop).toHaveBeenCalled();
      expect(screen.getByRole('button', { name: 'Start camera' })).toBeVisible();
    });

    it("AC-40 a reader that won't load turns the camera off, says so, and typing still works", async () => {
      const { stop } = camera();
      inPage.prepare.mockReset().mockRejectedValue(new Error('wasm fetch failed'));
      api((code) => ({ code, matches: [match()] }));
      renderPage();
      await userEvent.click(screen.getByRole('button', { name: 'Start camera' }));
      expect(await screen.findByRole('alert')).toHaveTextContent("The barcode reader didn't load.");
      expect(stop).toHaveBeenCalled();  // the camera isn't left on
      expect(screen.getByRole('button', { name: 'Start camera' })).toBeEnabled();  // can try again
      await userEvent.type(screen.getByLabelText('Or type the barcode'), '012345678905');
      await userEvent.click(screen.getByRole('button', { name: 'Look up' }));
      expect(await screen.findByText('Match found')).toBeVisible();
    });

    it('AC-40 permission refused: says how to allow it', async () => {
      camera().getUserMedia.mockRejectedValue(new DOMException('denied', 'NotAllowedError'));
      inPage.prepare.mockReset().mockResolvedValue({});
      api(() => ({ matches: [] }));
      renderPage();
      await userEvent.click(screen.getByRole('button', { name: 'Start camera' }));
      expect(await screen.findByRole('alert')).toHaveTextContent("Binhopper can't use the camera. Allow it in your browser's settings");
    });

    it('AC-40 with no camera at all (no camera API, or not HTTPS): typing only, and it says why', () => {
      Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined });
      api(() => ({ matches: [] }));
      renderPage();
      expect(screen.queryByRole('button', { name: 'Start camera' })).toBeNull();
      expect(screen.getByText("This browser can't use a camera here. Type the numbers under the bars instead.")).toBeVisible();
      expect(screen.getByLabelText('Barcode')).toBeVisible();
    });
  });
});
