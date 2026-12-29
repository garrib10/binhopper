import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../AuthContext';
import type { ThemePreference } from '../theme';
import { ThemeContext } from '../ThemeContext';
import { SidebarAccount } from './Account';
import { VisitorThemeSwitch, YouThemeSwitch } from './ThemeSwitch';

const account = { id: 1, username: 'crate_digger', email: 'a@example.com', email_verified: true, sign_in_methods: ['password'], photo: null };
type Save = (body: { theme: string }) => Response | Promise<Response>;

function show({ start = 'light' as ThemePreference, signedIn = true, deviceDark = false, save = (() => Response.json({})) as Save } = {}) {
  const saved: string[] = [];
  vi.stubGlobal('matchMedia', (media: string) => ({ matches: deviceDark && media.includes('dark'), media, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/auth/me')) return signedIn ? Response.json(account) : Response.json({}, { status: 401 });
    if (url.endsWith('/me/settings') && init?.method === 'PATCH') { const body = JSON.parse(String(init.body)); saved.push(body.theme); return save(body); }
    return Response.json({});
  }));
  function Shell() {
    const [theme, setTheme] = useState<ThemePreference>(start);
    return <ThemeContext.Provider value={{ theme, setTheme }}><VisitorThemeSwitch /><SidebarAccount /><output>{theme}</output></ThemeContext.Provider>;
  }
  render(<MemoryRouter><AuthProvider><Shell /></AuthProvider></MemoryRouter>);
  return saved;
}
const theme = () => screen.getByRole('status').textContent;
async function openMenu() {
  await userEvent.click(await screen.findByRole('button', { name: 'Account menu: crate_digger' }));
  return screen.getByRole('menuitemcheckbox', { name: 'Dark mode' });
}

afterEach(() => vi.unstubAllGlobals());

describe('Dark mode switch (#309)', () => {
  it('flips both ways from the account menu, which stays open, and saves each one', async () => {
    const saved = show();
    const item = await openMenu();
    expect(item).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(item);
    expect(theme()).toBe('dark');
    expect(item).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(item);
    expect(theme()).toBe('light');
    await waitFor(() => expect(saved).toEqual(['dark', 'light']));
  });

  it.each([[true, 'light'], [false, 'dark']] as const)('on Match system, starts from what shows (device dark: %s)', async (deviceDark, next) => {
    const saved = show({ start: 'system', deviceDark });
    const item = await openMenu();
    expect(item).toHaveAttribute('aria-checked', String(deviceDark));
    await userEvent.click(item);
    expect(theme()).toBe(next);
    await waitFor(() => expect(saved).toEqual([next]));
  });

  it('a failed save keeps the look on this device and says so; flipping again clears it', async () => {
    let up = false;
    show({ save: () => (up ? Response.json({}) : Response.json({}, { status: 500 })) });
    const item = await openMenu();
    await userEvent.click(item);
    expect(await screen.findByText("Changed on this device, but couldn't save it to your account.")).toBeVisible();
    expect(theme()).toBe('dark');
    up = true;
    await userEvent.click(item);
    await waitFor(() => expect(screen.queryByText(/couldn't save it/)).toBeNull());
    expect(theme()).toBe('light');
  });

  it('quick flips are saved in order, and only the last one can complain', async () => {
    const replies: ((r: Response) => void)[] = [];
    const saved = show({ save: () => new Promise((resolve) => { replies.push(resolve); }) });
    const item = await openMenu();
    await userEvent.click(item);
    await userEvent.click(item);
    await waitFor(() => expect(saved).toEqual(['dark']));  // the second waits for the first
    replies[0](Response.json({}, { status: 500 }));
    await waitFor(() => expect(saved).toEqual(['dark', 'light']));
    replies[1](Response.json({}));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByText(/couldn't save it/)).toBeNull();
  });

  it('works by keyboard in the menu', async () => {
    show();
    (await screen.findByRole('button', { name: 'Account menu: crate_digger' })).focus();
    await userEvent.keyboard('{Enter}{ArrowDown}{ArrowDown}');
    expect(screen.getByRole('menuitemcheckbox', { name: 'Dark mode' })).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(theme()).toBe('dark');
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Sign out' })).toHaveFocus();
  });

  it('signed out: a switch of its own that never calls the account', async () => {
    const saved = show({ signedIn: false });
    const button = await screen.findByRole('switch', { name: 'Dark mode' });
    await userEvent.click(button);
    expect(theme()).toBe('dark');
    expect(button).toHaveAttribute('aria-checked', 'true');
    expect(saved).toEqual([]);
  });

  it("signed in: no visitor switch in the header", async () => {
    show();
    await screen.findByRole('button', { name: 'Account menu: crate_digger' });
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('on You: the same switch', async () => {
    const setTheme = vi.fn();
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({}, { status: 401 })));
    render(<ThemeContext.Provider value={{ theme: 'dark', setTheme }}><YouThemeSwitch /></ThemeContext.Provider>);
    await userEvent.click(screen.getByRole('switch', { name: 'Dark mode', checked: true }));
    expect(setTheme).toHaveBeenCalledWith('light');
  });
});
