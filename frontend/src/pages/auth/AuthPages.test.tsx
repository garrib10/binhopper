import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AppShell } from '../../App';
import { AuthProvider } from '../../AuthContext';
import { SignInPage } from './SignInPage';
import { CreateAccountPage } from './CreateAccountPage';
import { VerifyPage } from './VerifyPage';
import { ResetPasswordPage } from './ResetPasswordPage';
import { ForgotPasswordPage } from './ForgotPasswordPage';
import { CheckEmailPage } from './CheckEmailPage';

const account = { id: 1, username: 'collector-abc123', email: 'a@example.com', email_verified: true,
  sign_in_methods: ['password'] };

type Reply = { status: number; body?: unknown };
/** Fake API: answers by path; GET /api/auth/me is signed out unless given. */
function api(replies: Record<string, Reply>) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const path = String(input).split('?')[0];
    const reply = replies[path] ?? (path === '/api/auth/me' ? { status: 401, body: {} }
      : path === '/api/auth/providers' ? { status: 200, body: { google: false } } : { status: 404, body: {} });
    return new Response(reply.status === 204 ? null : JSON.stringify(reply.body ?? {}), { status: reply.status });
  });
}

function Where() { const l = useLocation(); return <p data-testid="where">{l.pathname + l.search}</p>; }

function renderAt(path: string, element: React.ReactNode, route = path.split(/[?#]/)[0]) {
  return render(<MemoryRouter initialEntries={[path]}><AuthProvider>
    <Routes><Route path={route} element={element} /><Route path="*" element={<Where />} /></Routes>
  </AuthProvider></MemoryRouter>);
}

describe('Sign in', () => {
  it('signs in and returns to where the user was', async () => {
    const fetch = api({ '/api/auth/sign-in': { status: 200, body: account } });
    renderAt('/sign-in?return_to=%2Fwishlist', <SignInPage />);
    await userEvent.type(screen.getByLabelText('Email'), 'a@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'long-enough-1');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByTestId('where')).toHaveTextContent('/wishlist');
    expect(fetch).toHaveBeenCalledWith('/api/auth/sign-in', expect.objectContaining({
      body: JSON.stringify({ email: 'a@example.com', password: 'long-enough-1' }) }));
  });

  it('AC-20 shows one message for a wrong email or password', async () => {
    api({ '/api/auth/sign-in': { status: 401, body: { detail: 'Email or password is incorrect' } } });
    renderAt('/sign-in', <SignInPage />);
    await userEvent.type(screen.getByLabelText('Email'), 'a@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'wrong-password');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Email or password is incorrect');
  });

  it('offers a new link when the email is not confirmed yet', async () => {
    const fetch = api({
      '/api/auth/sign-in': { status: 403, body: { detail: 'verify_email' } },
      '/api/auth/resend-verification': { status: 202, body: { detail: "If that email is waiting to be confirmed, we've sent a new link." } },
    });
    renderAt('/sign-in', <SignInPage />);
    await userEvent.type(screen.getByLabelText('Email'), 'a@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'long-enough-1');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Send a new link' }));
    expect(await screen.findByRole('status')).toHaveTextContent('sent a new link');
    expect(fetch).toHaveBeenCalledWith('/api/auth/resend-verification', expect.anything());
  });

  it('shows the Google button only when Google sign-in is set up', async () => {
    api({ '/api/auth/providers': { status: 200, body: { google: true } } });
    renderAt('/sign-in?return_to=%2Fcollection', <SignInPage />);
    expect(await screen.findByRole('link', { name: 'Continue with Google' }))
      .toHaveAttribute('href', '/api/auth/google/start?return_to=%2Fcollection');
  });

  it('explains a Google sign-in that did not finish', () => {
    api({});
    renderAt('/sign-in?error=google', <SignInPage />);
    expect(screen.getByRole('alert')).toHaveTextContent("Google sign-in didn't finish");
  });
});

describe('Create account', () => {
  it('checks the password length before sending anything', async () => {
    const fetch = api({});
    renderAt('/create-account', <CreateAccountPage />);
    await userEvent.type(screen.getByLabelText('Email'), 'a@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'short');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Use at least 10 characters');
    expect(fetch).not.toHaveBeenCalledWith('/api/auth/register', expect.anything());
  });

  it('goes to "Check your email" after signing up', async () => {
    api({ '/api/auth/register': { status: 202, body: { detail: 'Check your email' } } });
    renderAt('/create-account', <CreateAccountPage />);
    expect(screen.getByLabelText('Password')).toHaveAccessibleDescription(/At least 10 characters/);
    await userEvent.type(screen.getByLabelText('Email'), 'a@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'long-enough-1');
    await userEvent.click(screen.getByRole('button', { name: 'Show password' }));
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'text');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByTestId('where')).toHaveTextContent('/check-email');
  });
});

describe('Password eye toggle (#180)', () => {
  it('is an icon button that says what it does and whether it is on', async () => {
    renderAt('/create-account', <CreateAccountPage />);
    const show = screen.getByRole('button', { name: 'Show password' });
    expect(show).toHaveAttribute('aria-pressed', 'false');
    expect(show).toHaveTextContent('');
    expect(show.querySelector('svg')).not.toBeNull();
    await userEvent.click(show);
    const hide = screen.getByRole('button', { name: 'Hide password' });
    expect(hide).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'text');
    await userEvent.click(hide);
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'password');
  });
});

describe('Emailed links', () => {
  it('AC-19 verifies the link once and signs in', async () => {
    window.history.replaceState(null, '', '/verify#token=tok-1');
    const fetch = api({ '/api/auth/verify': { status: 200, body: account } });
    renderAt('/verify', <VerifyPage />);
    expect(await screen.findByRole('heading', { name: "You're signed in" })).toBeVisible();
    const verifies = fetch.mock.calls.filter(([url]) => url === '/api/auth/verify');
    expect(verifies).toHaveLength(1);
    expect(verifies[0][1]?.body).toBe(JSON.stringify({ token: 'tok-1' }));
    expect(window.location.hash).toBe('');
  });

  it('AC-19 explains a used or expired link and offers a new one', async () => {
    window.history.replaceState(null, '', '/verify#token=old');
    api({ '/api/auth/verify': { status: 400, body: { detail: 'This link has expired or was already used' } } });
    renderAt('/verify', <VerifyPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('expired or was already used');
    expect(screen.getByRole('button', { name: 'Send a new link' })).toBeVisible();
  });

  it('AC-21 sets a new password from the reset link', async () => {
    window.history.replaceState(null, '', '/reset-password#token=reset-1');
    const fetch = api({ '/api/auth/reset-password': { status: 200, body: account } });
    renderAt('/reset-password', <ResetPasswordPage />);
    await userEvent.type(screen.getByLabelText('New password'), 'a-brand-new-pass');
    await userEvent.click(screen.getByRole('button', { name: 'Save password' }));
    expect(await screen.findByRole('heading', { name: 'Password changed' })).toBeVisible();
    expect(fetch).toHaveBeenCalledWith('/api/auth/reset-password', expect.objectContaining({
      body: JSON.stringify({ token: 'reset-1', password: 'a-brand-new-pass' }) }));
  });
});

describe('Emailed links that go wrong (#305)', () => {
  const offline = "Can't reach Binhopper right now.";
  it.each([['/verify', <VerifyPage />], ['/reset-password', <ResetPasswordPage />]])('%s without its code says so and asks the server nothing', async (path, page) => {
    window.history.replaceState(null, '', path);
    const fetch = api({});
    renderAt(path, page);
    expect(await screen.findByRole('alert')).toHaveTextContent('This link is incomplete. Open it straight from the email.');
    expect(fetch.mock.calls.filter(([url]) => /verify|reset-password/.test(String(url)))).toEqual([]);
  });

  it('AC-19 "Send a new link" sends one to the address typed', async () => {
    window.history.replaceState(null, '', '/verify#token=old');
    const fetch = api({ '/api/auth/verify': { status: 400, body: { detail: 'This link has expired or was already used' } },
      '/api/auth/resend-verification': { status: 202, body: { detail: 'We sent a new link.' } } });
    renderAt('/verify', <VerifyPage />);
    await userEvent.type(await screen.findByLabelText('Email'), 'a@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Send a new link' }));
    expect(await screen.findByText('We sent a new link.')).toBeVisible();
    expect(fetch).toHaveBeenCalledWith('/api/auth/resend-verification', expect.objectContaining({ body: JSON.stringify({ email: 'a@example.com' }) }));
  });

  // #321: every page that sends the link again, and the button that does it.
  const expired = { '/api/auth/verify': { status: 400, body: { detail: 'This link has expired or was already used' } } };
  const RESEND: [string, () => Promise<HTMLElement>][] = [
    ['Link didn\'t work', async () => {
      window.history.replaceState(null, '', '/verify#token=old');
      renderAt('/verify', <VerifyPage />);
      await userEvent.type(await screen.findByLabelText('Email'), 'a@example.com');
      return screen.getByRole('button', { name: 'Send a new link' });
    }],
    ['Sign in', async () => {
      renderAt('/sign-in', <SignInPage />);
      await userEvent.type(screen.getByLabelText('Email'), 'a@example.com');
      await userEvent.type(screen.getByLabelText('Password'), 'long-enough-1');
      await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
      return screen.findByRole('button', { name: 'Send a new link' });
    }],
    ['Check your email', async () => {
      render(<MemoryRouter initialEntries={[{ pathname: '/check-email', state: { email: 'a@example.com' } }]}><CheckEmailPage /></MemoryRouter>);
      return screen.getByRole('button', { name: 'Resend email' });
    }],
  ];
  const unverified = { '/api/auth/sign-in': { status: 403, body: { detail: 'verify_email' } } };
  const answers = (resend: () => Response | Promise<Response>) => {
    const others = api({ ...expired, ...unverified }).getMockImplementation()!;
    vi.mocked(globalThis.fetch).mockImplementation((input, init) => String(input).includes('resend-verification') ? Promise.resolve().then(resend) : others(input, init));
  };
  const reply = (status: number, detail: string) => new Response(JSON.stringify({ detail }), { status });

  it.each(RESEND)('#321 %s: a refusal is an error, never green', async (_, open) => {
    answers(() => reply(429, 'Too many tries. Wait a minute.'));
    await userEvent.click(await open());
    const said = await screen.findByText('Too many tries. Wait a minute.');
    expect(said).toHaveAttribute('role', 'alert');
    expect(said).toHaveClass('notice--danger');
    expect(document.querySelector('.notice--ok')).toBeNull();
  });
  it.each(RESEND)('#321 %s: no connection, or a server fault, says so as an error', async (_, open) => {
    let down = true;
    answers(() => { if (down) throw new TypeError('Failed to fetch'); return reply(500, 'stack trace'); });
    const button = await open();
    await userEvent.click(button);
    expect(await screen.findByText("Can't reach Binhopper right now.")).toHaveClass('notice--danger');
    down = false;
    await userEvent.click(button);
    expect(await screen.findByText("Can't reach Binhopper right now.")).toHaveClass('notice--danger');
    expect(screen.queryByText('stack trace')).toBeNull();
  });
  it.each(RESEND)('#321 %s: an error then a success, and back, never show together', async (_, open) => {
    let refused = true;
    answers(() => refused ? reply(429, 'Too many tries. Wait a minute.') : reply(202, 'We sent a new link.'));
    const button = await open();
    await userEvent.click(button);
    await screen.findByText('Too many tries. Wait a minute.');
    refused = false;
    await userEvent.click(button);
    const sent = await screen.findByText('We sent a new link.');
    expect(sent).toHaveAttribute('role', 'status');
    expect(sent).toHaveClass('notice--ok');
    expect(screen.queryByText('Too many tries. Wait a minute.')).toBeNull();
    refused = true;
    await userEvent.click(button);
    await screen.findByText('Too many tries. Wait a minute.');
    expect(screen.queryByText('We sent a new link.')).toBeNull();
  });
  it('#321 the old message goes, and the button waits, while a new link is on its way', async () => {
    let answer!: (r: Response) => void;
    const replies = [Promise.resolve(reply(429, 'Too many tries. Wait a minute.')), new Promise<Response>((r) => { answer = r; })];
    answers(() => replies.shift()!);
    const button = await RESEND[0][1]();
    await userEvent.click(button);
    await screen.findByText('Too many tries. Wait a minute.');
    await userEvent.click(button);
    expect(screen.queryByText('Too many tries. Wait a minute.')).toBeNull();
    expect(button).toBeDisabled();
    answer(reply(202, 'We sent a new link.'));
    expect(await screen.findByText('We sent a new link.')).toBeVisible();
    expect(button).toBeEnabled();
  });

  it('AC-19 a server fault while confirming is not blamed on the link', async () => {
    window.history.replaceState(null, '', '/verify#token=tok-2');
    api({ '/api/auth/verify': { status: 500, body: { detail: 'stack trace' } } });
    renderAt('/verify', <VerifyPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent(offline);
  });

  const openReset = async (reply: Reply, password: string) => {
    window.history.replaceState(null, '', '/reset-password#token=reset-2');
    const fetch = api({ '/api/auth/reset-password': reply });
    renderAt('/reset-password', <ResetPasswordPage />);
    await userEvent.type(screen.getByLabelText('New password'), password);
    await userEvent.click(screen.getByRole('button', { name: 'Save password' }));
    return fetch.mock.calls.filter(([url]) => url === '/api/auth/reset-password');
  };
  it('AC-21 a short new password is refused before anything is sent', async () => {
    const sent = await openReset({ status: 200, body: account }, 'short');
    expect(await screen.findByRole('alert')).toHaveTextContent('Use at least 10 characters');
    expect(sent).toEqual([]);
  });
  it('AC-21 a used reset link offers a new one instead of the form', async () => {
    await openReset({ status: 400, body: { detail: 'This link has expired or was already used' } }, 'a-brand-new-pass');
    expect(await screen.findByRole('alert')).toHaveTextContent('expired or was already used');
    expect(screen.getByRole('link', { name: 'Send a new link' })).toHaveAttribute('href', '/forgot-password');
    expect(screen.queryByLabelText('New password')).toBeNull();
  });
  it('AC-21 a server fault keeps the form and what was typed, to try again', async () => {
    await openReset({ status: 500 }, 'a-brand-new-pass');
    expect(await screen.findByRole('alert')).toHaveTextContent(offline);
    expect(screen.getByLabelText('New password')).toHaveValue('a-brand-new-pass');
    expect(screen.getByRole('button', { name: 'Save password' })).toBeEnabled();
  });
});

describe('Asking for an email (#305)', () => {
  const ask = async (reply: Reply) => {
    const fetch = api({ '/api/auth/forgot-password': reply });
    renderAt('/forgot-password', <ForgotPasswordPage />);
    await userEvent.type(screen.getByLabelText('Email'), 'a@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Send reset link' }));
    return fetch;
  };
  it('AC-21 Forgot password sends the address and shows the server\'s one answer', async () => {
    const fetch = await ask({ status: 202, body: { detail: 'If that email has an account, we sent a link.' } });
    expect(await screen.findByRole('status')).toHaveTextContent('If that email has an account, we sent a link.');
    expect(fetch).toHaveBeenCalledWith('/api/auth/forgot-password', expect.objectContaining({ body: JSON.stringify({ email: 'a@example.com' }) }));
  });
  it.each([[429, 'Too many tries. Wait a minute.', 'Too many tries. Wait a minute.'], [500, 'stack trace', "Can't reach Binhopper right now."]])(
    'Forgot password, server answers %i: says why, and you can try again', async (status, detail, shown) => {
      await ask({ status, body: { detail } });
      expect(await screen.findByRole('alert')).toHaveTextContent(shown);
      expect(screen.getByRole('button', { name: 'Send reset link' })).toBeEnabled();
    });

  const checkEmail = (state?: object) => render(<MemoryRouter initialEntries={[{ pathname: '/check-email', state }]}><CheckEmailPage /></MemoryRouter>);
  it('AC-19 Check your email names the address and sends again', async () => {
    const fetch = api({ '/api/auth/resend-verification': { status: 202, body: { detail: 'We sent a new link.' } } });
    checkEmail({ email: 'a@example.com' });
    expect(screen.getByText('a@example.com')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Resend email' }));
    expect(await screen.findByRole('status')).toHaveTextContent('We sent a new link.');
    expect(fetch).toHaveBeenCalledWith('/api/auth/resend-verification', expect.objectContaining({ body: JSON.stringify({ email: 'a@example.com' }) }));
  });
  it('says so when sending again fails', async () => {
    api({ '/api/auth/resend-verification': { status: 429, body: { detail: 'Too many tries. Wait a minute.' } } });
    checkEmail({ email: 'a@example.com' });
    await userEvent.click(screen.getByRole('button', { name: 'Resend email' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many tries');
  });
  it('opened directly, with no address known, it offers no Resend', () => {
    checkEmail();
    expect(screen.getByText(/We sent a link to your email/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Resend email' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Use a different email' })).toBeVisible();
  });
});

describe('Header and signed-in screens', () => {
  it('#250 protected pages send you to sign in, without a second Sign in button, showing where you were going', async () => {
    api({});
    render(<MemoryRouter initialEntries={['/wishlist']}><AuthProvider><AppShell /></AuthProvider></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'Sign in' }, { timeout: 5000 })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Sign in' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Wishlist' })).toHaveAttribute('aria-current', 'page');
  });

  it('shows "You" when signed in and signs out from the You page', async () => {
    const fetch = api({ '/api/auth/me': { status: 200, body: account }, '/api/auth/sign-out': { status: 204 },
      '/api/me/settings': { status: 200, body: { username: 'collector-abc123', email: 'a@example.com', sign_in_methods: ['password'], home_zip: null, default_radius_mi: 25, theme: 'system', use_current_location: false, privacy_profile: 'private', privacy_collection: 'private', privacy_wishlist: 'private', favorite_genres: [], genres: ['Rock'] } } });
    render(<MemoryRouter initialEntries={['/you/account']}><AuthProvider><AppShell /></AuthProvider></MemoryRouter>);
    expect(await screen.findByText('a@example.com')).toBeVisible();
    expect(screen.getByRole('link', { name: 'You: account and settings' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(screen.getByRole('link', { name: 'Sign in' })).toBeVisible());
    expect(fetch).toHaveBeenCalledWith('/api/auth/sign-out', expect.objectContaining({ method: 'POST' }));
  });
});
