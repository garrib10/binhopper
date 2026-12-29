import { useState } from 'react';
import { ApiError } from '../../api';
import { resendVerification } from '../../auth';

/** Sends the sign-up link again, for every page that offers it. One message at a time: green only if it worked (#321). */
export function useResend() {
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function resend(email: string) {
    setMessage(null);
    setBusy(true);
    try { setMessage({ tone: 'ok', text: (await resendVerification(email)).detail }); } catch (err) {
      setMessage({ tone: 'error', text: err instanceof ApiError && err.status < 500 ? err.message : "Can't reach Binhopper right now." });
    } finally {
      setBusy(false);
    }
  }
  return { message, busy, resend, clear: () => setMessage(null) };
}
