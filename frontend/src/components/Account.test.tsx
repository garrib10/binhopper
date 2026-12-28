import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../AuthContext';
import { ProfileLink, SidebarAccount } from './Account';

const account = { id: 1, username: 'crate_digger', email: 'a@example.com', email_verified: true, sign_in_methods: ['password'], photo: null as number | null };

function show({ me = account as typeof account | null, signOut = () => new Response(null, { status: 204 }), path = '/collection' } = {}) {
  const fetch = vi.fn(async (url: string) => {
    if (url.endsWith('/auth/me')) return me ? Response.json(me) : Response.json({}, { status: 401 });
    if (url.endsWith('/auth/sign-out')) return signOut();
    return Response.json({});
  });
  vi.stubGlobal('fetch', fetch);
  const Where = () => <output>{useLocation().pathname}</output>;
  render(<MemoryRouter initialEntries={[path]}><AuthProvider><SidebarAccount /><button type="button">Elsewhere</button><Where /></AuthProvider></MemoryRouter>);
  return fetch;
}
const menuButton = () => screen.findByRole('button', { name: 'Account menu: crate_digger' });

afterEach(() => vi.unstubAllGlobals());

describe('Account menu in the sidebar (#239)', () => {
  it('shows who is signed in, and opens You, Settings and Sign out', async () => {
    show();
    const button = await menuButton();
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveTextContent('crate_digger');
    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['You', 'Settings', 'Sign out']);
    await userEvent.click(screen.getByRole('menuitem', { name: 'Settings' }));
    expect(screen.getByRole('status')).toHaveTextContent('/you/settings');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('works by keyboard: arrows wrap, Home and End jump, Escape closes and goes back to the button', async () => {
    show();
    (await menuButton()).focus();
    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('menuitem', { name: 'You' })).toHaveFocus();
    await userEvent.keyboard('{ArrowUp}');
    expect(screen.getByRole('menuitem', { name: 'Sign out' })).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Settings' })).toHaveFocus();
    await userEvent.keyboard('{End}');
    expect(screen.getByRole('menuitem', { name: 'Sign out' })).toHaveFocus();
    await userEvent.keyboard('{Home}{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(await menuButton()).toHaveFocus();
    await userEvent.keyboard('{ArrowUp}');  // opens at the end
    expect(screen.getByRole('menuitem', { name: 'Sign out' })).toHaveFocus();
  });

  it('closes when you click somewhere else, or on the button again', async () => {
    show();
    await userEvent.click(await menuButton());
    await userEvent.click(screen.getByRole('button', { name: 'Elsewhere' }));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    await userEvent.click(await menuButton());
    await userEvent.click(await menuButton());
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('Sign out signs you out', async () => {
    const fetch = show();
    await userEvent.click(await menuButton());
    await userEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }));
    expect(await screen.findByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/sign-in?return_to=%2Fsearch');
    expect(fetch).toHaveBeenCalledWith('/api/auth/sign-out', expect.objectContaining({ method: 'POST' }));
  });

  it('when signing out fails, it says so, you stay signed in, and trying again works', async () => {
    let tries = 0;
    show({ signOut: () => { tries += 1; if (tries === 1) throw new TypeError('offline'); return new Response(null, { status: 204 }); } });
    await userEvent.click(await menuButton());
    await userEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't sign out. Try again.");
    expect(await menuButton()).toBeInTheDocument();
    await userEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }));
    expect(await screen.findByRole('link', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('signed out: Sign in comes back to this page, with no menu', async () => {
    show({ me: null, path: '/albums/1' });
    expect(await screen.findByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/sign-in?return_to=%2Falbums%2F1');
    expect(screen.queryByRole('button', { name: /Account menu/ })).not.toBeInTheDocument();
  });

  it.each(['/sign-in?return_to=%2Fwishlist', '/create-account', '/check-email', '/verify', '/forgot-password', '/reset-password'])(
    '#250 signed out, no Sign in button on %s; the sidebar keeps its divider', async (path) => {
      vi.stubGlobal('fetch', vi.fn(async () => Response.json({}, { status: 401 })));
      const { container } = render(<MemoryRouter initialEntries={[path]}><AuthProvider><SidebarAccount /><ProfileLink /></AuthProvider></MemoryRouter>);
      const nothing = () => {
        expect(screen.queryByRole('link')).not.toBeInTheDocument();
        expect(container.querySelector('.profile-link')).not.toBeInTheDocument();
        expect(container.querySelector('.sidebar__account')).toBeInTheDocument();
      };
      nothing();  // while asking who is signed in, too: no flash
      await waitFor(() => expect(fetch).toHaveBeenCalled());
      await new Promise((r) => setTimeout(r));
      nothing();
    });

  it('#250 signed in, the account still shows on those screens', async () => {
    show({ path: '/verify' });
    expect(await menuButton()).toBeInTheDocument();
  });

  it('shows the profile photo, and the initials if it will not load', async () => {
    show({ me: { ...account, photo: 7 } });
    const img = (await menuButton()).querySelector('img')!;
    expect(img).toHaveAttribute('src', '/api/me/photo?v=7');
    fireEvent.error(img);
    await waitFor(async () => expect((await menuButton()).querySelector('.avatar')).toHaveTextContent('CD'));
  });
});
