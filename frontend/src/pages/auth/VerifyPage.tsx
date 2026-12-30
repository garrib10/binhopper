import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ApiError } from '../../api';
import { takeLinkToken, verifyEmail } from '../../auth';
import { useAuth } from '../../AuthContext';
import { AuthLayout, FormMessage, TextField } from '../../components/AuthForm';
import { useResend } from './useResend';

type State = { kind: 'checking' } | { kind: 'done' } | { kind: 'failed'; message: string };

/** The emailed sign-up link lands here: /verify#token=… (AC-19). */
export function VerifyPage() {
  const { setAccount } = useAuth();
  const [state, setState] = useState<State>({ kind: 'checking' });
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return; // a link works once: never send it twice
    started.current = true;
    const token = takeLinkToken();
    if (!token) { setState({ kind: 'failed', message: 'This link is incomplete. Open it straight from the email.' }); return; }
    verifyEmail(token)
      .then((account) => { setAccount(account); setState({ kind: 'done' }); })
      .catch((err) => setState({ kind: 'failed', message: err instanceof ApiError && err.status < 500
        ? err.message : "Can't reach Binhopper right now." }));
  }, [setAccount]);

  if (state.kind === 'checking') return <AuthLayout title="Confirming your email"><p className="muted" role="status">One moment…</p></AuthLayout>;
  if (state.kind === 'done') return <AuthLayout title="You're signed in" intro="Your email is confirmed. Next: tell us where you dig.">
    <Link className="button button--primary button--block" to="/onboarding">Get started</Link>
  </AuthLayout>;
  return <AuthLayout title="Link didn't work">
    <FormMessage tone="error">{state.message}</FormMessage>
    <ResendForm />
  </AuthLayout>;
}

function ResendForm() {
  const [email, setEmail] = useState('');
  const { message, busy, resend } = useResend();
  return <form className="auth-form" onSubmit={(event: FormEvent) => { event.preventDefault(); void resend(email); }}>
    <TextField label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
    {message && <FormMessage tone={message.tone}>{message.text}</FormMessage>}
    <button className="button button--primary button--block" type="submit" disabled={busy}>Send a new link</button>
  </form>;
}
