import { Link, useLocation } from 'react-router-dom';
import { AuthLayout, FormMessage } from '../../components/AuthForm';
import { useResend } from './useResend';

export function CheckEmailPage() {
  const email: string | undefined = useLocation().state?.email;
  const { message, busy, resend } = useResend();

  return <AuthLayout title="Check your email"
    intro={<>We sent a link to {email ? <strong>{email}</strong> : 'your email'}. Open it to finish signing up. It works for 24 hours.</>}>
    <p className="muted">Nothing there? Check your spam folder.</p>
    {message && <FormMessage tone={message.tone}>{message.text}</FormMessage>}
    <p className="auth-links">
      {email && <button type="button" className="text-button" disabled={busy} onClick={() => void resend(email)}>Resend email</button>}
      <Link to="/create-account">Use a different email</Link>
    </p>
  </AuthLayout>;
}
