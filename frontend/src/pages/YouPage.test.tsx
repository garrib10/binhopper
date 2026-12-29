import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { initials, type AccountSettings } from '../account';
import { AuthProvider } from '../AuthContext';
import { ThemeContext } from '../ThemeContext';
import { YouPage } from './YouPage';

const settings: AccountSettings = { username: 'crate_digger', email: 'collector@example.com', photo: null, sign_in_methods: ['password'],
  home_zip: '10011', default_radius_mi: 25, theme: 'system', use_current_location: false, privacy_profile: 'private',
  privacy_collection: 'private', privacy_wishlist: 'private', favorite_genres: ['Rock'], genres: ['Rock', 'Jazz', 'Folk'],
  notify_frequency: 'instant', notify_stock: true, notify_price: true, notify_stores: true, notify_holds: true };
const account = { id: 1, username: 'crate_digger', email: 'collector@example.com', email_verified: true, sign_in_methods: ['password'], photo: null };

function api(patch?: (body: Record<string, unknown>) => { status?: number; body?: unknown }) {
  let current = { ...settings };
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const key = `${init?.method ?? 'GET'} ${String(input)}`;
    if (key === 'GET /api/auth/me') return new Response(JSON.stringify(account));
    if (key === 'GET /api/me/settings') return new Response(JSON.stringify(current));
    if (key === 'PATCH /api/me/settings') {
      const body = JSON.parse(String(init?.body));
      const reply = patch?.(body);
      if (reply?.status) return new Response(JSON.stringify(reply.body), { status: reply.status });
      current = { ...current, ...body };
      return new Response(JSON.stringify(current));
    }
    if (key === 'DELETE /api/me') return new Response(null, { status: 204 });
    return new Response('{}', { status: 404 });
  });
}

function renderAt(path: string, setTheme = vi.fn()) {
  render(<MemoryRouter initialEntries={[path]}><AuthProvider><ThemeContext.Provider value={{ theme: 'system', setTheme }}>
    <Routes><Route path="/you/:tab" element={<YouPage />} /><Route path="/you" element={<YouPage />} /><Route path="/search" element={<p>Search page</p>} /></Routes>
  </ThemeContext.Provider></AuthProvider></MemoryRouter>);
  return setTheme;
}

describe('You', () => {
  it('#308 shows all five sections on one page, with a link to each', async () => {
    api();
    renderAt('/you');
    const jumps = within(await screen.findByRole('navigation', { name: 'On this page' })).getAllByRole('link');
    expect(jumps.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([['Profile', '/you/profile'], ['Settings', '/you/settings'],
      ['Notifications', '/you/notifications'], ['Privacy', '/you/privacy'], ['Account', '/you/account']]);
    expect(jumps[0]).toHaveAttribute('aria-current', 'location');
    for (const name of ['Profile', 'Settings', 'Notifications', 'Privacy', 'Account']) expect(screen.getByRole('region', { name })).toBeVisible();
    await userEvent.click(jumps[3]);
    expect(jumps[3]).toHaveAttribute('aria-current', 'location');
    expect(jumps[0]).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('heading', { name: 'Privacy' })).toHaveFocus();  // the keyboard goes on from there
  });

  it('#308 an old link to a tab opens that section; one that never existed opens the top', async () => {
    api();
    const into = vi.fn();
    Element.prototype.scrollIntoView = into;
    try {
      renderAt('/you/privacy');
      expect(await screen.findByRole('link', { name: 'Privacy' })).toHaveAttribute('aria-current', 'location');
      expect(into.mock.contexts).toEqual([screen.getByRole('region', { name: 'Privacy' })]);
      cleanup(); into.mockClear();
      renderAt('/you/billing');
      expect(await screen.findByRole('link', { name: 'Profile' })).toHaveAttribute('aria-current', 'location');
      expect(into).not.toHaveBeenCalled();
    } finally { delete (Element.prototype as Partial<Element>).scrollIntoView; }
  });

  it('#308 every message shows with its own setting, whether it saved or not', async () => {
    let up = true;
    api(() => (up ? {} : { status: 500, body: {} }));
    renderAt('/you');
    const near = async (control: HTMLElement, box: string) => { await userEvent.click(control); return within(control.closest<HTMLElement>(box)!); };
    const group = (name: string) => within(screen.getByRole('group', { name }));
    await screen.findByRole('heading', { name: 'You' });
    for (up of [true, false]) {
      const role = up ? 'status' : 'alert';
      expect(await (await near(screen.getByRole('button', { name: 'Jazz' }), '.you-field')).findByRole(role)).toBeVisible();
      expect(await (await near(group('Default radius').getByRole('button', { name: '50 mi' }), '.you-field')).findByRole(role)).toBeVisible();
      expect(await (await near(screen.getByRole('checkbox', { name: /Use current location/ }), '.you-stack')).findByRole(role)).toBeVisible();
      expect(await (await near(group('Appearance').getByRole('button', { name: 'Light' }), '.you-field')).findByRole(role)).toBeVisible();
      expect(await (await near(group('How often').getByRole('button', { name: 'Weekly' }), '.you-field')).findByRole(role)).toBeVisible();
      expect(await (await near(screen.getByRole('checkbox', { name: /Holds/ }), '.you-stack')).findByRole(role)).toBeVisible();
      expect(await (await near(group('My wishlist').getByRole('button', { name: 'Everyone' }), '.you-stack')).findByRole(role)).toBeVisible();
    }
  });

  it('#299 a failed sign-out and a failed delete each show under their own button, only the latest', async () => {
    api();
    const answer = vi.mocked(globalThis.fetch).getMockImplementation()!;
    vi.mocked(globalThis.fetch).mockImplementation(async (input, init) => {
      if (String(input) === '/api/auth/sign-out' || (String(input) === '/api/me' && init?.method === 'DELETE')) throw new TypeError('offline');
      return answer(input, init);
    });
    renderAt('/you/account');
    const signOut = await screen.findByRole('button', { name: 'Sign out' });
    await userEvent.click(signOut);
    const first = await screen.findByRole('alert');
    expect(first).toHaveTextContent("Couldn't sign out. Try again.");
    expect(signOut.nextElementSibling).toContainElement(first);
    await userEvent.click(screen.getByRole('button', { name: 'Delete account…' }));
    expect(screen.queryByRole('alert')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Delete forever' }));
    expect(await within(screen.getByRole('alertdialog')).findByRole('alert')).toHaveTextContent("Couldn't delete your account. Try again.");
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    await userEvent.click(signOut);
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent("Couldn't sign out. Try again."));
    expect(screen.queryByText('Search page')).toBeNull();
  });

  it("#268 when signing out fails, it says so and stays here, signed in; trying again works", async () => {
    let tries = 0;
    api();
    const answer = vi.mocked(globalThis.fetch).getMockImplementation()!;
    vi.mocked(globalThis.fetch).mockImplementation(async (input, init) => {
      if (String(input) !== '/api/auth/sign-out') return answer(input, init);
      tries += 1;
      if (tries === 1) throw new TypeError('offline');
      return new Response(null, { status: 204 });
    });
    renderAt('/you/account');
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't sign out. Try again.");
    expect(screen.queryByText('Search page')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByText('Search page')).toBeVisible();
    expect(tries).toBe(2);
  });

  it('AC-28 Notifications: how often and which kinds, saved as you change them (#51)', async () => {
    const fetch = api();
    renderAt('/you/notifications');
    expect(await screen.findByRole('button', { name: /Instantly/ })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: /Daily digest/ }));
    await userEvent.click(screen.getByRole('checkbox', { name: /Price drops/ }));
    const patches = fetch.mock.calls.filter(([, init]) => init?.method === 'PATCH').map(([, init]) => JSON.parse(String(init?.body)));
    expect(patches).toEqual([{ notify_frequency: 'digest' }, { notify_price: false }]);
  });

  it('AC-13 privacy starts at "Only me" and offers Everyone or Only me', async () => {
    const fetch = api();
    renderAt('/you/privacy');
    const collection = await screen.findByRole('group', { name: 'My collection' });
    expect(within(collection).getByRole('button', { name: 'Only me' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(collection).queryByRole('button', { name: 'Friends' })).toBeNull();
    await userEvent.click(within(collection).getByRole('button', { name: 'Everyone' }));
    expect(await screen.findByRole('status')).toHaveTextContent('My collection: Everyone');
    expect(fetch).toHaveBeenCalledWith('/api/me/settings', expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ privacy_collection: 'public' }) }));
    expect(screen.getByRole('link', { name: /Export my collection/ })).toHaveAttribute('href', '/api/me/export');
    expect(screen.getByRole('link', { name: /Download all my data/ })).toHaveAttribute('href', '/api/me/data');
  });

  it('AC-14 Appearance sets the theme and saves it', async () => {
    const fetch = api();
    const setTheme = renderAt('/you/settings');
    await userEvent.click(within(await screen.findByRole('group', { name: 'Appearance' })).getByRole('button', { name: 'Dark' }));
    expect(setTheme).toHaveBeenCalledWith('dark');
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/me/settings', expect.objectContaining({ body: JSON.stringify({ theme: 'dark' }) })));
  });

  it('saves home ZIP and radius, and remembers them for search and nearby stock', async () => {
    api();
    renderAt('/you/settings');
    const zip = await screen.findByLabelText('Home ZIP');
    await userEvent.clear(zip);
    await userEvent.type(zip, '0603');
    await userEvent.click(screen.getByRole('button', { name: 'Save ZIP' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a 5-digit ZIP code');
    await userEvent.type(zip, '7');
    await userEvent.click(screen.getByRole('button', { name: 'Save ZIP' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Home ZIP saved');
    await userEvent.click(screen.getByRole('button', { name: '50 mi' }));
    await waitFor(() => expect(JSON.parse(localStorage.getItem('binhopper.location')!)).toEqual({ zip: '06037', radius: 50 }));
  });

  it('shows why a username was not saved', async () => {
    api(() => ({ status: 409, body: { detail: 'That username is taken' } }));
    renderAt('/you/profile');
    await userEvent.click(await screen.findByRole('button', { name: 'Save username' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('That username is taken');
  });

  it('AC-41 clears a "Saved" confirmation after 8 seconds, but keeps a form error until the form is edited (#180, #248)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let fail = false;
      api(() => (fail ? { status: 409, body: { detail: 'That username is taken' } } : {}));
      renderAt('/you/profile');
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      await user.click(await screen.findByRole('button', { name: 'Save username' }));
      expect(await screen.findByRole('status')).toHaveTextContent(/saved/i);
      act(() => { vi.advanceTimersByTime(7500); });
      expect(screen.getByRole('status')).toBeInTheDocument();
      act(() => { vi.advanceTimersByTime(600); });
      act(() => { vi.advanceTimersByTime(300); });  // the fade
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
      fail = true;
      await user.click(screen.getByRole('button', { name: 'Save username' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('That username is taken');
      act(() => { vi.advanceTimersByTime(15_000); });
      expect(screen.getByRole('alert')).toBeInTheDocument();
      await user.type(screen.getByLabelText('Username'), 'x');
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    } finally { vi.useRealTimers(); }
  });

  it('links the Privacy Policy and Terms of Use from You › Account (#85)', async () => {
    api();
    renderAt('/you/account');
    expect(await screen.findByRole('link', { name: /Privacy Policy/ })).toHaveAttribute('href', '/privacy');
    expect(screen.getByRole('link', { name: /Terms of Use/ })).toHaveAttribute('href', '/terms');
  });

  it('AC-15 delete asks first, then deletes and signs out', async () => {
    const fetch = api();
    renderAt('/you/account');
    expect(await screen.findByText('collector@example.com')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Delete account…' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Delete your account?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep account' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Delete account…' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete forever' }));
    expect(await screen.findByText('Search page')).toBeVisible();
    expect(fetch).toHaveBeenCalledWith('/api/me', expect.objectContaining({ method: 'DELETE' }));
  });
});

it('makes initials from usernames', () => {
  expect(['crate_digger', 'collector-ab12cd', 'jo'].map(initials)).toEqual(['CD', 'CA', 'JO']);
});
