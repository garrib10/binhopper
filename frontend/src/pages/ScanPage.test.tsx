import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../AuthContext';
import { ScanPage } from './ScanPage';

const account = { id: 1, username: 'collector-1', email: 'a@example.com', email_verified: true, sign_in_methods: ['password'] };
const match = (extra: Record<string, unknown> = {}) => ({
  album: { id: 1, title: 'Rumours', year: 1977, artist: 'Fleetwood Mac', cover_url: null },
  pressing: { id: 12, note: '180g reissue', label: 'Warner Bros.', format: 'LP', catalog_no: null },
  owned: [], on_wishlist: false, ...extra });

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function api(barcode: (code: string) => unknown, signedIn = true) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input);
    if (url === '/api/auth/me') return new Response(JSON.stringify(signedIn ? account : {}), { status: signedIn ? 200 : 401 });
    const m = url.match(/^\/api\/barcode\/(.+)$/);
    if (m) return new Response(JSON.stringify(barcode(decodeURIComponent(m[1]))));
    return new Response('{}', { status: 404 });
  });
}

function renderPage() {
  render(<MemoryRouter initialEntries={['/scan']}><AuthProvider><Routes><Route path="/scan" element={<ScanPage />} /></Routes></AuthProvider></MemoryRouter>);
}

describe('Barcode scan (#50)', () => {
  it('AC-33 typing the barcode finds the record, with compare and add links', async () => {
    const fetch = api((code) => ({ code, matches: [match({ on_wishlist: true })] }));
    renderPage();
    expect(screen.getByText("This browser can't read barcodes with the camera. Type the numbers under the bars instead.")).toBeVisible();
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
});
