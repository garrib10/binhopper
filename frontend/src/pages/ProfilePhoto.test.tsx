import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AccountSettings } from '../account';
import { AuthProvider } from '../AuthContext';
import { ThemeContext } from '../ThemeContext';
import { YouPage } from './YouPage';

// Profile photo upload on You › Profile (#145; SPEC.md › Account settings rule 3; AC-35 to AC-38).
const base: AccountSettings = { username: 'crate_digger', email: 'collector@example.com', photo: null, sign_in_methods: ['password'],
  home_zip: '10011', default_radius_mi: 25, theme: 'system', use_current_location: false, privacy_profile: 'private',
  privacy_collection: 'private', privacy_wishlist: 'private', favorite_genres: [], genres: ['Rock'],
  notify_frequency: 'instant', notify_stock: true, notify_price: true, notify_stores: true, notify_holds: true };

function api({ photo = null as number | null, put = { status: 200, body: { photo: 9 } as unknown }, remove = 204 } = {}) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    if (url === '/api/auth/me') return new Response(JSON.stringify({ id: 1, username: 'crate_digger', email: 'collector@example.com',
      email_verified: true, sign_in_methods: ['password'], photo }));
    if (url === '/api/me/settings') return new Response(JSON.stringify({ ...base, photo }));
    if (url.startsWith('/api/me/photo') && method === 'PUT') return new Response(JSON.stringify(put.body), { status: put.status });
    if (url === '/api/me/photo' && method === 'DELETE') return new Response(remove === 204 ? null : '{}', { status: remove });
    return new Response('{}', { status: 404 });
  });
}

const user = () => userEvent.setup({ applyAccept: false });  // let a wrong type through, as a determined user could
const png = (name = 'shop-day.png', type = 'image/png') => new File(['png bytes'], name, { type });

function renderProfile() {
  render(<MemoryRouter initialEntries={['/you/profile']}><AuthProvider><ThemeContext.Provider value={{ theme: 'system', setTheme: vi.fn() }}>
    <Routes><Route path="/you/:tab" element={<YouPage />} /></Routes>
  </ThemeContext.Provider></AuthProvider></MemoryRouter>);
}

/** jsdom doesn't decode images: say what the chosen file decodes to. */
let decoded: { width: number; height: number; close: ReturnType<typeof vi.fn> } | 'broken';
const decodesAs = (width: number, height: number) => { decoded = { width, height, close: vi.fn() }; };

/** Wait until the chosen photo is ready to position. */
const photoLoads = () => waitFor(() => expect(screen.getByRole('button', { name: 'Save photo' })).toBeEnabled());

beforeEach(() => {
  decodesAs(600, 400);
  globalThis.createImageBitmap = vi.fn(async () => {
    if (decoded === 'broken') throw new DOMException('The source image could not be decoded.', 'InvalidStateError');
    return decoded as unknown as ImageBitmap;
  });
});
afterEach(() => vi.restoreAllMocks());

describe('Profile photo', () => {
  it('AC-35 without a photo: initials, "Upload photo", and no Remove', async () => {
    api();
    renderProfile();
    expect(await screen.findByRole('button', { name: 'Upload photo' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Remove photo' })).toBeNull();
    expect(screen.getByText('JPEG, PNG or WebP, up to 10 MB. Only you can see it.')).toBeInTheDocument();
    expect(document.querySelector('.you-photo .avatar')).toHaveTextContent('CD');
  });

  it('AC-35 choose, zoom, save: uploads the file with the crop, then shows the photo', async () => {
    const fetch = api();
    renderProfile();
    await screen.findByRole('button', { name: 'Upload photo' });
    await user().upload(screen.getByLabelText('Choose a photo'), png());
    const crop = screen.getByRole('region', { name: 'Position your photo' });
    await photoLoads();
    expect(within(crop).getByRole('group', { name: 'Photo position' })).toHaveFocus();
    fireEvent.change(within(crop).getByLabelText('Zoom'), { target: { value: '2' } });
    await user().keyboard('{ArrowLeft}');
    await user().click(within(crop).getByRole('button', { name: 'Save photo' }));

    expect(await screen.findByText('Photo saved')).toBeInTheDocument();
    const [url, init] = fetch.mock.calls.find(([, i]) => i?.method === 'PUT')!;
    const params = new URL(String(url), 'http://x').searchParams;
    expect(Number(params.get('size'))).toBeCloseTo(0.5);
    expect(init?.headers).toMatchObject({ 'X-Binhopper-CSRF': '1', 'Content-Type': 'image/png' });
    expect(init?.body).toBeInstanceOf(File);
    expect(screen.queryByRole('region', { name: 'Position your photo' })).toBeNull();
    expect(document.querySelector('.you-photo .avatar img')).toHaveAttribute('src', '/api/me/photo?v=9');
    expect(screen.getByRole('button', { name: 'Change photo' })).toHaveFocus();
    expect(globalThis.createImageBitmap).toHaveBeenCalledWith(expect.any(File), { imageOrientation: 'from-image' });
    expect(typeof decoded === 'object' && decoded.close).toHaveBeenCalled();  // the decoded photo is freed
  });

  it('AC-35 arrow keys and dragging move the photo, never past its edge (#305)', async () => {
    const fetch = api();
    renderProfile();
    await screen.findByRole('button', { name: 'Upload photo' });
    await user().upload(screen.getByLabelText('Choose a photo'), png());
    await photoLoads();
    const frame = screen.getByRole('group', { name: 'Photo position' });
    const crop = async () => {
      fetch.mockClear();
      await userEvent.click(screen.getByRole('button', { name: 'Save photo' }));
      await waitFor(() => expect(fetch.mock.calls.some(([, i]) => i?.method === 'PUT')).toBe(true));
      return new URL(String(fetch.mock.calls.find(([, i]) => i?.method === 'PUT')![0]), 'http://x').searchParams;
    };
    for (let i = 0; i < 40; i++) fireEvent.keyDown(frame, { key: 'ArrowLeft' });  // far past the left edge
    fireEvent.keyDown(frame, { key: 'a' });  // any other key does nothing
    fireEvent.pointerDown(frame, { clientX: 160, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(frame, { clientX: 100, clientY: 100, pointerId: 1 });  // 60 px back
    fireEvent.pointerUp(frame, { pointerId: 1 });
    fireEvent.pointerMove(frame, { clientX: 0, clientY: 0, pointerId: 1 });  // let go: no longer moves
    const sent = Object.fromEntries(await crop());
    expect(sent).toEqual({ x: '0.1667', y: '0.0000', size: '1.0000' });  // 60 of the 360 px it's drawn at
  });

  it('AC-36 a GIF is refused before uploading, with the reason', async () => {
    const fetch = api();
    renderProfile();
    await screen.findByRole('button', { name: 'Upload photo' });
    await user().upload(screen.getByLabelText('Choose a photo'), png('dance.gif', 'image/gif'));
    expect(screen.getByRole('alert')).toHaveTextContent('Choose a JPEG, PNG or WebP photo.');
    expect(screen.queryByRole('region', { name: 'Position your photo' })).toBeNull();
    expect(fetch.mock.calls.some(([, i]) => i?.method === 'PUT')).toBe(false);
  });

  it('AC-36 over 10 MB is refused before uploading', async () => {
    api();
    renderProfile();
    await screen.findByRole('button', { name: 'Upload photo' });
    const big = png();
    Object.defineProperty(big, 'size', { value: 10 * 1024 * 1024 + 1 });
    await user().upload(screen.getByLabelText('Choose a photo'), big);
    expect(screen.getByRole('alert')).toHaveTextContent('That photo is over 10 MB. Choose a smaller one.');
  });

  it('AC-36 a photo under 64 px is refused once it opens', async () => {
    api();
    renderProfile();
    await screen.findByRole('button', { name: 'Upload photo' });
    decodesAs(40, 40);
    await user().upload(screen.getByLabelText('Choose a photo'), png());
    expect(await screen.findByRole('alert')).toHaveTextContent('That photo is too small');
    expect(screen.getByRole('button', { name: 'Save photo' })).toBeDisabled();
  });

  it('AC-36 a file that will not open says so', async () => {
    api();
    renderProfile();
    await screen.findByRole('button', { name: 'Upload photo' });
    decoded = 'broken';
    await user().upload(screen.getByLabelText('Choose a photo'), png());
    expect(await screen.findByRole('alert')).toHaveTextContent("We can't open that file.");
    expect(screen.getByRole('button', { name: 'Save photo' })).toBeDisabled();
  });

  it("AC-36 the server's reason shows, the crop stays open to try again, and the photo doesn't change", async () => {
    api({ put: { status: 422, body: { detail: "That file isn't a photo we can use. Choose a JPEG, PNG or WebP." } } });
    renderProfile();
    await screen.findByRole('button', { name: 'Upload photo' });
    await user().upload(screen.getByLabelText('Choose a photo'), png());
    await photoLoads();
    await user().click(screen.getByRole('button', { name: 'Save photo' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("That file isn't a photo we can use.");
    expect(screen.getByRole('button', { name: 'Save photo' })).toBeEnabled();
    expect(document.querySelector('.you-photo .avatar')).toHaveTextContent('CD');
  });

  it('a server failure gives a plain "try again", not a stack of jargon', async () => {
    api({ put: { status: 500, body: { detail: 'Internal Server Error' } } });
    renderProfile();
    await screen.findByRole('button', { name: 'Upload photo' });
    await user().upload(screen.getByLabelText('Choose a photo'), png());
    await photoLoads();
    await user().click(screen.getByRole('button', { name: 'Save photo' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't save your photo. Try again.");
  });

  it('Cancel closes the crop without uploading', async () => {
    const fetch = api();
    renderProfile();
    await screen.findByRole('button', { name: 'Upload photo' });
    await user().upload(screen.getByLabelText('Choose a photo'), png());
    await user().click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('region', { name: 'Position your photo' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Upload photo' })).toHaveFocus();
    expect(fetch.mock.calls.some(([, i]) => i?.method === 'PUT')).toBe(false);
  });

  it('AC-38 with a photo: Change and Remove; Remove brings the initials back', async () => {
    api({ photo: 4 });
    renderProfile();
    expect(await screen.findByRole('button', { name: 'Change photo' })).toBeInTheDocument();
    expect(document.querySelector('.you-photo .avatar img')).toHaveAttribute('src', '/api/me/photo?v=4');
    await user().click(screen.getByRole('button', { name: 'Remove photo' }));
    expect(await screen.findByText('Photo removed. Your initials show instead.')).toBeInTheDocument();
    expect(document.querySelector('.you-photo .avatar')).toHaveTextContent('CD');
    expect(screen.queryByRole('button', { name: 'Remove photo' })).toBeNull();
  });

  it('AC-38 if removing fails, the photo stays and it says so', async () => {
    api({ photo: 4, remove: 500 });
    renderProfile();
    await user().click(await screen.findByRole('button', { name: 'Remove photo' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't remove your photo. Try again.");
    expect(document.querySelector('.you-photo .avatar img')).toHaveAttribute('src', '/api/me/photo?v=4');
  });

  it("falls back to initials if the photo won't load", async () => {
    api({ photo: 4 });
    renderProfile();
    await screen.findByRole('button', { name: 'Change photo' });
    fireEvent.error(document.querySelector('.you-photo .avatar img')!);
    expect(document.querySelector('.you-photo .avatar')).toHaveTextContent('CD');
  });
});
