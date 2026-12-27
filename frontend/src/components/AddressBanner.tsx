import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import type { AppAddress } from '../api-types';

/** The app's real origin when the page is open somewhere else, or null. */
export function otherAddress(appUrl: string, here: string): string | null {
  try {
    const real = new URL(appUrl).origin;
    return real !== new URL(here).origin ? real : null;
  } catch {
    return null;
  }
}

/**
 * #180 B1: the API accepts changes only from the app's real address. Opened from a Vercel
 * preview or per-deployment address, signing in and saving would fail with a bare "Forbidden",
 * so say so up front and link to the same page at the real address.
 */
export function AddressBanner({ here = window.location.href }: { here?: string }) {
  const [real, setReal] = useState<string | null>(null);
  const { pathname, search } = useLocation();
  useEffect(() => {
    // On this computer (dev, tests) the address is always the real one; previews are never local.
    if (/^(localhost|127\.0\.0\.1)$/.test(new URL(here).hostname)) return;
    const controller = new AbortController();
    fetch('/api/app-address', { signal: controller.signal })
      .then((res) => (res.ok ? res.json() as Promise<AppAddress> : null))
      .then((body) => { if (body) setReal(otherAddress(body.app_url, here)); })
      .catch(() => {});  // no answer, no banner: never block the app over this
    return () => controller.abort();
  }, [here]);
  if (!real) return null;
  return <p className="address-banner">
    This is a preview address, so signing in and saving won't work here.{' '}
    <a href={real + pathname + search}>Open Binhopper</a>
  </p>;
}
